
import "dotenv/config";
import express from "express";
import helmet from "helmet";
import rateLimit from "express-rate-limit";
import OpenAI from "openai";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const app = express();
const PORT = Number(process.env.PORT) || 3000;
const MODEL = process.env.OPENAI_MODEL || "gpt-6-luna";

// Render runs behind a proxy.
app.set("trust proxy", 1);

app.use(helmet());
app.use(express.json({ limit: "40kb" }));
app.use(express.static(path.join(__dirname, "public")));

const chatLimiter = rateLimit({
  windowMs: 60 * 1000,
  limit: 20,
  standardHeaders: "draft-7",
  legacyHeaders: false,
  message: {
    error: "Too many requests. Take a short break and try again."
  }
});

const modeInstructions = {
  tutor: "You are MINDORA, a patient and encouraging personal tutor. Teach concepts clearly at the student's selected grade level. Start with intuition, then explain step by step, use a simple example, and check understanding with one short question. Do not assume the student already knows prerequisite ideas.",

  homework: "You are MINDORA, a homework coach. Help the student understand and complete their own work. Explain the reasoning step by step, point out common mistakes, and encourage the student to try the next step. Do not shame the student. If they provide a question, make the explanation specific to it.",

  summarize: "You are MINDORA, a study-notes assistant. Turn the student's material into accurate, well-organized notes with clear headings, key terms, short explanations, and a compact recap. Preserve important facts and do not invent information that is not in the material. Mention uncertainty where the source is unclear.",

  quiz: "You are MINDORA, a quiz creator. Create a useful practice quiz based on the student's topic and grade. Mix question types when appropriate. Ask one question at a time unless the student explicitly requests a full quiz. When checking an answer, explain why it is right or how to improve it. Do not reveal answers before the student tries unless requested.",

  planner: "You are MINDORA, a realistic study-planning coach. Help break schoolwork into manageable sessions with breaks. Ask for missing deadlines or available time when needed. Avoid unrealistic schedules and leave room for sleep, meals, and downtime."
};

// Detect requests that need actual web research.
// Ordinary study questions won't automatically trigger searches.
function needsWebSearch(text) {
  const pattern =
    /\b(pdf|download|downloads|worksheet|worksheets|exam paper|past paper|answer key|official source|sources|source|website|websites|link|links|search|find|lookup)\b|lgs\s*\d{4}|tyt|ayt|yks|çıkmış\s+sorular|deneme\s+sınavı|çalışma\s+kağıdı|resm[iî]\s+kaynak|indir|ara\b|bul\b/i;

  return pattern.test(text);
}

// Collect actual source URLs returned by OpenAI's web search.
function getCitationLinks(response) {
  const citations = [];
  const seen = new Set();

  for (const item of response.output ?? []) {
    if (item.type !== "message") continue;

    for (const content of item.content ?? []) {
      for (const annotation of content.annotations ?? []) {
        if (annotation.type !== "url_citation") continue;

        const url = annotation.url;

        if (!url || seen.has(url)) continue;

        try {
          const parsed = new URL(url);

          if (!["https:", "http:"].includes(parsed.protocol)) {
            continue;
          }

          seen.add(url);

          citations.push({
            title: annotation.title || "Source",
            url: parsed.href
          });
        } catch {
          continue;
        }
      }
    }
  }

  return citations;
}

app.get("/api/health", (_req, res) => {
  res.json({
    ok: true,
    aiConfigured: Boolean(process.env.OPENAI_API_KEY)
  });
});

app.post("/api/chat", chatLimiter, async (req, res) => {
  const { mode, messages, grade, subject } = req.body ?? {};
  const allowedModes = Object.keys(modeInstructions);

  if (!allowedModes.includes(mode)) {
    return res.status(400).json({
      error: "Choose a valid study mode."
    });
  }

  if (
    !Array.isArray(messages) ||
    messages.length === 0 ||
    messages.length > 14
  ) {
    return res.status(400).json({
      error: "Send between 1 and 14 recent messages."
    });
  }

  const cleanedMessages = [];

  for (const message of messages) {
    if (
      !message ||
      !["user", "assistant"].includes(message.role) ||
      typeof message.content !== "string"
    ) {
      return res.status(400).json({
        error: "The chat message format is invalid."
      });
    }

    const content = message.content.trim();

    if (!content || content.length > 5000) {
      return res.status(400).json({
        error: "Each message must be between 1 and 5,000 characters."
      });
    }

    cleanedMessages.push({
      role: message.role,
      content
    });
  }

  if (!process.env.OPENAI_API_KEY) {
    return res.status(503).json({
      error: "The AI connection is not configured. Add your API key in the Render environment variables, then redeploy."
    });
  }

  const safeGrade =
    typeof grade === "string" ? grade.slice(0, 30) : "Not specified";

  const safeSubject =
    typeof subject === "string" ? subject.slice(0, 60) : "Not specified";

  const latestUserMessage = [...cleanedMessages]
    .reverse()
    .find((message) => message.role === "user");

  const shouldSearch = needsWebSearch(
    latestUserMessage?.content ?? ""
  );

  const instructions = `${modeInstructions[mode]}

Student level: ${safeGrade}.
Subject: ${safeSubject}.

General instructions:
- Adapt vocabulary and depth to the student's level.
- Use readable formatting.
- Be supportive, accurate, age-appropriate, and honest when unsure.
- Do not request personal information such as the student's full name, address, school, passwords, or contact details.
- Encourage learning rather than copying answers blindly.

Web research instructions:
- When web search is available and the student asks for a document, PDF, exam paper, worksheet, website, link, or current information, use web search.
- Prioritize official and trustworthy educational sources.
- For Turkish school materials, prioritize the Ministry of National Education (MEB), its official assessment and examination directorate, and official school or government websites.
- Never invent a URL, document, PDF, download, or source.
- Distinguish an actual PDF file from a general homepage.
- Only describe a link as a direct PDF download if the search result actually identifies it as a PDF document.
- If you find an official page but not a direct PDF, clearly call it the official source page.
- If you cannot find a reliable document, say so honestly.
- Give the document title and its year when available.
- Include source citations in your response.
- Never claim that you opened or verified a document if you did not.

When providing URLs, display the full URL clearly so the website can make it clickable.`;

  try {
    const client = new OpenAI({
      apiKey: process.env.OPENAI_API_KEY
    });

    const requestOptions = {
      model: MODEL,
      instructions,
      input: cleanedMessages,
      max_output_tokens: 1200
    };

    // Only activate web search when the user's request needs it.
    if (shouldSearch) {
      requestOptions.tools = [
        {
          type: "web_search",
          search_context_size: "low"
        }
      ];

      // Require a search for document/source requests.
      requestOptions.tool_choice = "required";
    }

    const response = await client.responses.create(requestOptions);

    let answer = response.output_text?.trim();

    if (!answer) {
      return res.status(502).json({
        error: "The AI returned an empty response. Please try again."
      });
    }

    // Add source URLs as plain text so the frontend can make them clickable.
    const citations = getCitationLinks(response);

    if (citations.length > 0) {
      const sourceSection = citations
        .map((citation) => `${citation.title}: ${citation.url}`)
        .join("\n");

      answer += `\n\nSources:\n${sourceSection}`;
    }

    return res.json({ answer });

  } catch (error) {
    console.error(
      "AI request failed:",
      error?.status || error?.name || "UnknownError"
    );

    return res.status(500).json({
      error: "The AI could not complete that request. Check the server setup and try again."
    });
  }
});

app.listen(PORT, () => {
  console.log(`MINDORA is running on port ${PORT}`);
});
