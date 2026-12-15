
const modeConfig = {
  tutor: {
    title: "AI Tutor",
    description: "Understand concepts, not just answers.",
    pageTitle: "What are we learning",
    pageAccent: "today?",
    subtitle: "Your personal AI tutor is ready. Bring a question, a tricky topic, or just your curiosity.",
    icon: "✳"
  },
  homework: {
    title: "Homework helper",
    description: "Work through questions, one step at a time.",
    pageTitle: "Let's tackle that",
    pageAccent: "homework.",
    subtitle: "Share the question you're working on and we'll figure it out together.",
    icon: "⌘"
  },
  summarize: {
    title: "Smart summaries",
    description: "Turn class material into clear revision notes.",
    pageTitle: "Make your notes",
    pageAccent: "make sense.",
    subtitle: "Paste your material and turn it into clear, useful study notes.",
    icon: "▤"
  },
  quiz: {
    title: "Quiz generator",
    description: "Practise actively and build confidence.",
    pageTitle: "Ready to test",
    pageAccent: "yourself?",
    subtitle: "Choose a topic and get practice questions at your level.",
    icon: "◈"
  },
  planner: {
    title: "Study planner",
    description: "Make a realistic plan you can actually follow.",
    pageTitle: "Let's plan your",
    pageAccent: "next study session.",
    subtitle: "Tell me what you need to study and when it's due.",
    icon: "▦"
  }
};

const state = {
  mode: "tutor",
  messages: [],
  busy: false
};

const $ = (id) => document.getElementById(id);
const chatBody = $("chatBody");
const messagesEl = $("messages");
const introPanel = $("introPanel");
const input = $("messageInput");
const sendBtn = $("sendBtn");

function showToast(message) {
  const toast = $("toast");
  toast.textContent = message;
  toast.classList.add("show");

  window.clearTimeout(showToast.timer);

  showToast.timer = window.setTimeout(() => {
    toast.classList.remove("show");
  }, 2600);
}

function setMode(mode) {
  if (!modeConfig[mode]) return;

  state.mode = mode;

  const config = modeConfig[mode];

  document.querySelectorAll(".nav-item").forEach((button) => {
    button.classList.toggle("active", button.dataset.mode === mode);

    const arrow = button.querySelector(".nav-arrow");
    if (arrow) arrow.remove();

    if (button.dataset.mode === mode) {
      button.insertAdjacentHTML(
        "beforeend",
        '<span class="nav-arrow">›</span>'
      );
    }
  });

  $("breadcrumbMode").textContent = config.title;
  $("pageTitle").innerHTML =
    `${config.pageTitle} <span>${config.pageAccent}</span>`;

  $("pageSubtitle").textContent = config.subtitle;
  $("chatModeTitle").textContent = config.title;
  $("chatModeDescription").textContent = config.description;
  $("modeIcon").textContent = config.icon;

  clearChat(false);

  if (window.innerWidth <= 680) {
    $("sidebar").classList.remove("open");
  }
}

function clearChat(showMessage = true) {
  state.messages = [];
  messagesEl.innerHTML = "";
  introPanel.hidden = false;

  if (showMessage) {
    showToast("Started a fresh study chat.");
  }

  input.focus();
}

// Keep only the latest four messages.
// Avoid starting the request with an orphaned assistant answer.
function getRecentMessages() {
  let recent = state.messages.slice(-4);

  if (recent.length && recent[0].role === "assistant") {
    recent = recent.slice(1);
  }

  return recent;
}

function escapeHtml(text) {
  return text.replace(/[&<>"']/g, (char) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#039;"
  })[char]);
}

function linkify(text) {
  const urlRegex = /https?:\/\/[^\s<>"']+/gi;

  return text.replace(urlRegex, (matchedUrl) => {
    let url = matchedUrl;
    let trailing = "";

    while (/[.,!?;:)\]}]$/.test(url)) {
      trailing = url.slice(-1) + trailing;
      url = url.slice(0, -1);
    }

    try {
      const parsed = new URL(url);

      if (!["http:", "https:"].includes(parsed.protocol)) {
        return matchedUrl;
      }

      return `<a href="${escapeHtml(parsed.href)}" target="_blank" rel="noopener noreferrer" class="chat-link">${escapeHtml(url)}</a>${trailing}`;
    } catch {
      return matchedUrl;
    }
  });
}

function formatMessage(text) {
  let safe = escapeHtml(text);

  const codeBlocks = [];

  safe = safe.replace(/```([\s\S]*?)```/g, (_match, code) => {
    const placeholder = `%%CODEBLOCK${codeBlocks.length}%%`;

    codeBlocks.push(
      `<pre><code>${code.trim()}</code></pre>`
    );

    return placeholder;
  });

  safe = linkify(safe);

  safe = safe.replace(/\*\*(.*?)\*\*/g, "<strong>$1</strong>");
  safe = safe.replace(/^### (.*)$/gm, "<strong>$1</strong>");
  safe = safe.replace(/^[-*] (.*)$/gm, "• $1");

  safe = safe.split(/\n{2,}/)
    .map((part) => `<p>${part.replace(/\n/g, "<br>")}</p>`)
    .join("");

  safe = safe.replace(/%%CODEBLOCK(\d+)%%/g, (_match, index) => {
    return codeBlocks[Number(index)];
  });

  return safe;
}

function renderMessage(role, content) {
  const article = document.createElement("article");

  article.className = `message ${role}`;

  const avatar = role === "assistant" ? "✳" : "S";

  article.innerHTML = `
    <div class="message-avatar">${avatar}</div>
    <div class="message-content">${formatMessage(content)}</div>
  `;

  messagesEl.appendChild(article);
  chatBody.scrollTop = chatBody.scrollHeight;
}

function showTyping() {
  const article = document.createElement("article");

  article.className = "message assistant";
  article.id = "typingIndicator";

  article.innerHTML = `
    <div class="message-avatar">✳</div>
    <div class="message-content">
      <div class="typing-dots"><i></i><i></i><i></i></div>
    </div>
  `;

  messagesEl.appendChild(article);
  chatBody.scrollTop = chatBody.scrollHeight;
}

function removeTyping() {
  $("typingIndicator")?.remove();
}

async function sendMessage(prefilledText) {
  const text = (prefilledText ?? input.value).trim();

  if (!text || state.busy) return;

  if (text.length > 4000) {
    return showToast("Please keep each message under 4,000 characters.");
  }

  input.value = "";
  input.style.height = "auto";

  introPanel.hidden = true;

  state.messages.push({
    role: "user",
    content: text
  });

  renderMessage("user", text);

  state.busy = true;
  sendBtn.disabled = true;

  showTyping();

  try {
    const response = await fetch("/api/chat", {
      method: "POST",
      headers: {
        "Content-Type": "application/json"
      },
      body: JSON.stringify({
        mode: state.mode,
        messages: getRecentMessages(),
        grade: $("gradeSelect").value,
        subject: $("subjectSelect").value
      })
    });

    const data = await response.json().catch(() => ({}));

    if (!response.ok) {
      throw new Error(
        data.error || "Something went wrong. Please try again."
      );
    }

    const answer = String(data.answer || "").trim();

    if (!answer) {
      throw new Error(
        "The AI returned an empty answer. Please try again."
      );
    }

    state.messages.push({
      role: "assistant",
      content: answer
    });

    removeTyping();
    renderMessage("assistant", answer);

  } catch (error) {
    removeTyping();

    const message = error instanceof TypeError
      ? "I can't reach the study server. Make sure the app is running and try again."
      : error.message;

    renderMessage(
      "assistant",
      `**A quick setup note:** ${message}`
    );

    state.messages.pop();

  } finally {
    state.busy = false;
    sendBtn.disabled = false;
    input.focus();
  }
}

// Navigation.
document.querySelectorAll(".nav-item").forEach((button) => {
  button.addEventListener("click", () => {
    setMode(button.dataset.mode);
  });
});

// Suggested prompts.
document.querySelectorAll(".prompt-card").forEach((button) => {
  button.addEventListener("click", () => {
    sendMessage(button.dataset.prompt);
  });
});

// Send button.
sendBtn.addEventListener("click", () => {
  sendMessage();
});

// Enter to send.
input.addEventListener("keydown", (event) => {
  if (event.key === "Enter" && !event.shiftKey) {
    event.preventDefault();
    sendMessage();
  }
});

// Automatically resize the input.
input.addEventListener("input", () => {
  input.style.height = "auto";

  input.style.height =
    `${Math.min(input.scrollHeight, 120)}px`;
});

// Chat controls.
$("newChatBtn").addEventListener("click", () => {
  clearChat();
});

$("clearChatBtn").addEventListener("click", () => {
  clearChat();
});

// Mobile menu.
$("mobileMenu").addEventListener("click", () => {
  $("sidebar").classList.toggle("open");
});

document.addEventListener("click", (event) => {
  if (
    window.innerWidth <= 680 &&
    $("sidebar").classList.contains("open") &&
    !$("sidebar").contains(event.target) &&
    !$("mobileMenu").contains(event.target)
  ) {
    $("sidebar").classList.remove("open");
  }
});
