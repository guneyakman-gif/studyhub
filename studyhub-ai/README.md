# StudyHub AI

A responsive all-in-one AI study companion with five modes:

- **AI Tutor** — explain concepts step by step.
- **Homework helper** — work through school questions with explanations.
- **Smart summaries** — turn pasted material into revision notes.
- **Quiz generator** — practise with questions and feedback.
- **Study planner** — organise study sessions realistically.

## What is included

- Responsive web interface in `public/`.
- Node.js + Express backend in `server.js`.
- OpenAI Responses API integration.
- Server-side API key handling through `.env`.
- Basic request validation, rate limiting, and security headers.

## Run it on your computer

You need Node.js 20 or newer.

1. Open this project folder in a terminal.
2. Install packages:

   ```bash
   npm install
   ```

3. Copy `.env.example` to a new file named `.env`.
4. Add your API key to `.env` as `OPENAI_API_KEY=...`.
5. Start the app:

   ```bash
   npm run dev
   ```

6. Open <http://localhost:3000> in your browser.

The model can be changed with `OPENAI_MODEL` in `.env`. The default is `gpt-6-luna`.

## Important: keep your key private

- Never put the API key in `public/app.js`, HTML, or any other browser-side file.
- Never commit `.env` to GitHub. It is excluded by `.gitignore`.
- Do not share screenshots that show your key.
- API use may cost money. Review the current provider pricing and ask a parent or guardian to help with any account or billing setup.

## Deploying

This project needs a Node-capable host because the AI key must stay on the server. GitHub is where you store the code; **GitHub Pages by itself cannot run `server.js`**. You can deploy the repository to a Node hosting provider and add `OPENAI_API_KEY` as a private environment variable in that provider's settings. Do not add the key to the repository.

## Current prototype limits

- Chat history stays in page memory and clears when the page is refreshed or a new chat is started.
- Notes are pasted into the chat; direct file uploads are not included yet.
- This is a learning prototype, not a school account or student-record system. Do not enter sensitive personal information.
