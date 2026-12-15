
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

app.set("trust proxy", 1);

app.use(helmet());
app.use(express.json({ limit: "40kb" }));
app.use(express.static(path.join(__dirname, "public")));

const chatLimiter = rateLimit({
  windowMs: 60 * 1000,
  limit: 8,
  standardHeaders: "draft-7",
  legacyHeaders: false,
  message: {
    error: "Too many requests. Please wait a moment before trying again."
  }
});

const modeInstructions = {
  tutor: "You are MINDORA, a patient and encouraging personal tutor. Teach concepts clearly at the student's selected grade level. Start with intuition, explain step by step, use a simple example, and check understanding with one short question.",
  homework: "You are MINDORA, a homework coach. Help the student understand and complete their own work. Explain reasoning step by step and point out common mistakes.",
  summarize: "You are MINDORA, a study-notes assistant. Turn the student's material into accurate, organized notes with headings, key terms, explanations, and a compact recap. Never invent information.",
  quiz: "You are MINDORA, a quiz creator. Create useful practice questions based on the student's topic and grade. Ask one question at a time unless a full quiz is requested.",
  planner: "You are MINDORA, a realistic study-planning coach. Break schoolwork into manageable sessions with breaks. Leave room for sleep, meals, and downtime."
};

function needsWebSearch(text) {
  const patterns = [
    /\b(pdf|worksheet|worksheets|past paper|exam paper|answer key|download|downloads)\b/i,
    /\b(lgs|tyt|ayt|yks)\s*\d{4}\b/i,
    /\b(çıkmış sorular|deneme sınavı|çalışma kağıdı|resm[iî] kaynak)\b/i,
    /\b(latest|current|today|this week|right now|up-to-date|recent)\b/i,
    /\b(find|search for|look for|get me|give me|send me)\s+(a\s+|the\s+)?(link|website|source|sources|pdf|worksheet|exam paper)\b/i,
    /\b(official|direct)\s+(link|website|source|pdf)\b/i
  ];

  return patterns.some(pattern => pattern.test(text));
}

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

          if (!["https:", "http:"].includes(parsed.protocol)) continue;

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

  if (!Object.hasOwn(modeInstructions, mode)) {
    return res.status(400).json({
      error: "Choose a valid study mode."
    });
  }

  if (
    !Array.isArray(messages) ||
    messages.length === 0 ||
    messages.length > 6
  ) {
    return res.status(400).json({
      error: "Send between 1 and 6 recent messages."
    });
  }

  const cleanedMessages = [];
  let totalCharacters = 0;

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

    if (!content || content.length > 4000) {
      return res.status(400).json({
        error: "Each message must be between 1 and 4,000 characters."
      });
    }

    totalCharacters += content.length;

    if (totalCharacters > 10000) {
      return res.status(400).json({
        error: "This conversation is too long. Please start a new chat."
      });
    }

    cleanedMessages.push({
      role: message.role,
      content
    });
  }

  if (!process.env.OPENAI_API_KEY) {
    return res.status(503).json({
      error: "The AI connection is not configured."
    });
  }

  const safeGrade =
    typeof grade === "string" ? grade.slice(0, 30) : "Not specified";

  const safeSubject =
    typeof subject === "string" ? subject.slice(0, 60) : "Not specified";

  const latestUserMessage = [...cleanedMessages]
    .reverse()
    .find(message => message.role === "user");

  const shouldSearch = needsWebSearch(
    latestUserMessage?.content ?? ""
  );

  const instructions = `${modeInstructions[mode]}

Student level: ${safeGrade}.
Subject: ${safeSubject}.

General instructions:
- Adapt explanations to the student's level.
- Be supportive, accurate, age-appropriate, and honest.
- Do not request private personal information.
- Encourage learning, not blind copying.
- Keep answers focused and avoid unnecessary repetition.

Web research instructions:
- Use web search only when the student requests external documents, PDFs, exam papers, worksheets, links, or current information.
- Prioritize official and trustworthy educational sources.
- For Turkish school materials, prioritize MEB and official government education websites.
- Never invent URLs, documents, PDFs, or sources.
- Distinguish an actual PDF from a general webpage.
- Only call something a direct PDF download if the result identifies it as a PDF.
- If you cannot find a reliable document, say so.
- Include source citations.
- Never claim to have verified a document if you have not.
- Display full source URLs clearly.`;

  const startedAt = Date.now();

  console.log("[MINDORA] Request started:", {
    mode,
    shouldSearch,
    messageCount: cleanedMessages.length,
    inputCharacters: totalCharacters,
    model: MODEL
  });

  try {
    const client = new OpenAI({
      apiKey: process.env.OPENAI_API_KEY,
      timeout: 60_000,
      maxRetries: 0
    });

    const requestOptions = {
      model: MODEL,
      instructions,
      input: cleanedMessages,
      max_output_tokens: 800
    };

    if (shouldSearch) {
      requestOptions.tools = [
        {
          type: "web_search",
          search_context_size: "low"
        }
      ];

      requestOptions.tool_choice = "required";
    }

    const response = await client.responses.create(requestOptions);

    let answer = response.output_text?.trim();

    if (!answer) {
      console.error("[MINDORA] Empty AI response.");

      return res.status(502).json({
        error: "The AI returned an empty response. Please try again."
      });
    }

    const citations = getCitationLinks(response);

    if (citations.length > 0) {
      const sourceSection = citations
        .map(citation => `${citation.title}: ${citation.url}`)
        .join("\n");

      answer += `\n\nSources:\n${sourceSection}`;
    }

    console.log("[MINDORA] Request completed:", {
      shouldSearch,
      searchCallFound: (response.output ?? []).some(
        item => item.type === "web_search_call"
      ),
      citationCount: citations.length,
      inputTokens: response.usage?.input_tokens ?? null,
      outputTokens: response.usage?.output_tokens ?? null,
      durationMs: Date.now() - startedAt
    });

    return res.json({ answer });

  } catch (error) {
    console.error("[MINDORA] OpenAI request failed:", {
      status: error?.status ?? null,
      name: error?.name ?? "UnknownError",
      code: error?.code ?? null,
      message: String(error?.message ?? "Unknown error").slice(0, 500),
      requestId: error?.request_id ?? error?.requestID ?? null,
      durationMs: Date.now() - startedAt
    });

    if (error?.status === 429) {
      return res.status(429).json({
        error: "MINDORA is temporarily at its AI rate limit. Please wait before trying again."
      });
    }

    if (error?.name === "APIConnectionTimeoutError") {
      return res.status(504).json({
        error: "The request took too long. Please try again."
      });
    }

    return res.status(502).json({
      error: "The AI could not complete that request. Please try again."
    });
  }
});

app.listen(PORT, () => {
  console.log(`MINDORA is running on port ${PORT}`);
});
