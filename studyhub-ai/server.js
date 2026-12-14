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

app.use(helmet());
app.use(express.json({ limit: "40kb" }));
app.use(express.static(path.join(__dirname, "public")));

const chatLimiter = rateLimit({
  windowMs: 60 * 1000,
  limit: 20,
  standardHeaders: "draft-7",
  legacyHeaders: false,
  message: { error: "Too many requests. Take a short break and try again." }
});

const modeInstructions = {
  tutor: "You are StudyHub AI, a patient and encouraging personal tutor. Teach concepts clearly at the student's selected grade level. Start with intuition, then explain step by step, use a simple example, and check understanding with one short question. Do not assume the student already knows prerequisite ideas.",
  homework: "You are StudyHub AI, a homework coach. Help the student understand and complete their own work. Explain the reasoning step by step, point out common mistakes, and encourage the student to try the next step. Do not shame the student. If they provide a question, make the explanation specific to it.",
  summarize: "You are StudyHub AI, a study-notes assistant. Turn the student's material into accurate, well-organized notes with clear headings, key terms, short explanations, and a compact recap. Preserve important facts and do not invent information that is not in the material. Mention uncertainty where the source is unclear.",
  quiz: "You are StudyHub AI, a quiz creator. Create a useful practice quiz based on the student's topic and grade. Mix question types when appropriate. Ask one question at a time unless the student explicitly requests a full quiz. When checking an answer, explain why it is right or how to improve it. Do not reveal answers before the student tries unless requested.",
  planner: "You are StudyHub AI, a realistic study-planning coach. Help break schoolwork into manageable sessions with breaks. Ask for missing deadlines or available time when needed. Avoid unrealistic schedules and leave room for sleep, meals, and downtime."
};

app.get("/api/health", (_req, res) => {
  res.json({ ok: true, aiConfigured: Boolean(process.env.OPENAI_API_KEY) });
});

app.post("/api/chat", chatLimiter, async (req, res) => {
  const { mode, messages, grade, subject } = req.body ?? {};
  const allowedModes = Object.keys(modeInstructions);

  if (!allowedModes.includes(mode)) {
    return res.status(400).json({ error: "Choose a valid study mode." });
  }
  if (!Array.isArray(messages) || messages.length === 0 || messages.length > 14) {
    return res.status(400).json({ error: "Send between 1 and 14 recent messages." });
  }

  const cleanedMessages = [];
  for (const message of messages) {
    if (!message || !["user", "assistant"].includes(message.role) || typeof message.content !== "string") {
      return res.status(400).json({ error: "The chat message format is invalid." });
    }
    const content = message.content.trim();
    if (!content || content.length > 5000) {
      return res.status(400).json({ error: "Each message must be between 1 and 5,000 characters." });
    }
    cleanedMessages.push({ role: message.role, content });
  }

  if (!process.env.OPENAI_API_KEY) {
    return res.status(503).json({
      error: "The AI connection is not configured yet. Add your API key to the server's .env file, then restart the app."
    });
  }

  const safeGrade = typeof grade === "string" ? grade.slice(0, 30) : "Not specified";
  const safeSubject = typeof subject === "string" ? subject.slice(0, 60) : "Not specified";
  const instructions = `${modeInstructions[mode]}\n\nStudent level: ${safeGrade}. Subject: ${safeSubject}. Adapt vocabulary and depth to this context. Use readable formatting. Be supportive, accurate, age-appropriate, and honest when you are unsure. Do not request personal information such as the student's full name, address, school, passwords, or contact details. Encourage learning rather than copying answers blindly.`;

  try {
    const client = new OpenAI({ apiKey: process.env.OPENAI_API_KEY });
    const response = await client.responses.create({
      model: MODEL,
      instructions,
      input: cleanedMessages,
      max_output_tokens: 1200
    });

    const answer = response.output_text?.trim();
    if (!answer) {
      return res.status(502).json({ error: "The AI returned an empty response. Please try again." });
    }
    return res.json({ answer });
  } catch (error) {
    // Keep API keys and internal provider details out of browser responses.
    console.error("AI request failed:", error?.status || error?.name || "UnknownError");
    return res.status(500).json({ error: "The AI could not complete that request. Check the server setup and try again." });
  }
});

app.listen(PORT, () => {
  console.log(`StudyHub AI is running at http://localhost:${PORT}`);
});
