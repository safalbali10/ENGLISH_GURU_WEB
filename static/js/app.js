/* =======================================================================
   English Guru AI — Frontend JavaScript
   Tab switching, MediaRecorder, API calls, quiz, progress, chart, badges
   ======================================================================= */

const STORAGE_KEY = "englishguru_progress";

function loadProgress() {
  try { return JSON.parse(localStorage.getItem(STORAGE_KEY)) || {}; }
  catch { return {}; }
}
function saveProgress(data) { localStorage.setItem(STORAGE_KEY, JSON.stringify(data)); }
function todayStr() { return new Date().toISOString().slice(0, 10); }
function getPreviousDay() {
  const d = new Date(); d.setDate(d.getDate() - 1); return d.toISOString().slice(0, 10);
}

// =======================================================================
// TOAST NOTIFICATIONS — replaces alert() and inline error divs
// =======================================================================
function showToast(message, type = "info") {
  const icons = { success: "✅", error: "❌", info: "ℹ️" };
  const container = document.getElementById("toastContainer");
  const toast = document.createElement("div");
  toast.className = `toast toast-${type}`;
  toast.innerHTML = `
    <span class="toast-icon">${icons[type] || "ℹ️"}</span>
    <span class="toast-msg">${escHtml(message)}</span>
    <button class="toast-close" aria-label="Close">×</button>`;
  toast.querySelector(".toast-close").addEventListener("click", () => toast.remove());
  container.appendChild(toast);
  requestAnimationFrame(() => toast.classList.add("toast-in"));
  setTimeout(() => { toast.classList.remove("toast-in"); setTimeout(() => toast.remove(), 350); }, 5000);
}

// =======================================================================
// CONFETTI — CSS-driven, triggered after a good quiz score
// =======================================================================
function launchConfetti() {
  const container = document.getElementById("confettiContainer");
  const colors = ["#6366f1", "#fbbf24", "#10b981", "#ef4444", "#ec4899", "#3b82f6"];
  for (let i = 0; i < 70; i++) {
    const p = document.createElement("div");
    p.className = "confetti-piece";
    const size = 6 + Math.random() * 8;
    p.style.cssText = `
      left:${Math.random() * 100}%;
      background:${colors[Math.floor(Math.random() * colors.length)]};
      width:${size}px; height:${size}px;
      border-radius:${Math.random() > 0.5 ? "50%" : "2px"};
      animation-duration:${1.2 + Math.random() * 1.2}s;
      animation-delay:${Math.random() * 0.6}s;
    `;
    container.appendChild(p);
  }
  setTimeout(() => { container.innerHTML = ""; }, 3500);
}

// =======================================================================
// SCORE RING — animates SVG stroke-dashoffset for confidence score
// =======================================================================
function animateScoreRing(circleId, score) {
  const circle = document.getElementById(circleId);
  if (!circle) return;
  const circumference = 2 * Math.PI * 50; // r=50 → ≈314
  circle.style.strokeDasharray = circumference;
  circle.style.strokeDashoffset = circumference; // start empty
  // Double rAF ensures transition fires after dashoffset reset
  requestAnimationFrame(() => requestAnimationFrame(() => {
    circle.style.strokeDashoffset = circumference * (1 - score / 10);
  }));
}

// =======================================================================
// TAB SWITCHING — syncs desktop pills + mobile bottom nav
// =======================================================================
function switchTab(tabName) {
  document.querySelectorAll(".tab-btn").forEach(b => b.classList.toggle("active", b.dataset.tab === tabName));
  document.querySelectorAll(".bnav-btn").forEach(b => b.classList.toggle("active", b.dataset.tab === tabName));
  document.querySelectorAll(".tab-content").forEach(s => s.classList.toggle("active", s.id === "tab-" + tabName));
  if (tabName === "progress") renderProgress();
  if (tabName === "prompts") loadDailyPrompts();
}

document.querySelectorAll(".tab-btn, .bnav-btn").forEach(btn => {
  btn.addEventListener("click", () => switchTab(btn.dataset.tab));
});

// =======================================================================
// RECORDER — shared between Practice and Prompts sections
// =======================================================================
function createRecorder({ recordBtn, timerDisplay, stateLabel, micWrapper, onResult }) {
  let mediaRecorder = null;
  let chunks = [];
  let timerInterval = null;
  let seconds = 0;
  let recording = false;

  function formatTime(s) { return Math.floor(s / 60) + ":" + String(s % 60).padStart(2, "0"); }

  recordBtn.addEventListener("click", async () => {
    if (!recording) {
      // HTTPS guard — Safari blocks getUserMedia on plain HTTP (non-localhost)
      if (location.protocol === "http:" && location.hostname !== "localhost" && location.hostname !== "127.0.0.1") {
        showToast("Microphone requires HTTPS. Please open the app via https://", "error");
        return;
      }
      if (!navigator.mediaDevices?.getUserMedia) {
        showToast("Your browser doesn't support microphone recording. Try Chrome or Safari 14+.", "error");
        return;
      }
      try {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        chunks = [];

        // Pick best MIME type: webm for Chrome, mp4 for Safari
        const types = ["audio/webm;codecs=opus", "audio/webm", "audio/mp4", "audio/ogg;codecs=opus", "audio/ogg"];
        const chosenMime = types.find(t => MediaRecorder.isTypeSupported(t)) || "";
        mediaRecorder = new MediaRecorder(stream, chosenMime ? { mimeType: chosenMime } : {});

        mediaRecorder.ondataavailable = e => { if (e.data.size > 0) chunks.push(e.data); };
        mediaRecorder.onstop = () => {
          stream.getTracks().forEach(t => t.stop());
          const mime = mediaRecorder.mimeType || chosenMime || "audio/webm";
          onResult(new Blob(chunks, { type: mime }));
        };

        mediaRecorder.start(250);
        recording = true;
        seconds = 0;
        recordBtn.classList.add("recording");
        recordBtn.querySelector(".btn-label").textContent = "Stop";
        micWrapper.classList.add("recording");
        timerDisplay.classList.remove("hidden");
        stateLabel.textContent = "🔴 Recording — speak clearly…";

        timerInterval = setInterval(() => {
          seconds++;
          timerDisplay.textContent = formatTime(seconds);
          if (seconds >= 90) stopRecording();
        }, 1000);
      } catch (err) {
        const msgs = {
          NotAllowedError:       "Microphone permission denied. Please allow mic access in browser settings.",
          PermissionDeniedError: "Microphone permission denied. Please allow mic access in browser settings.",
          NotFoundError:         "No microphone found. Please connect a microphone and try again.",
        };
        showToast(msgs[err.name] || "Microphone error: " + err.message, "error");
        console.error(err);
      }
    } else {
      stopRecording();
    }
  });

  function stopRecording() {
    if (!recording) return;
    recording = false;
    clearInterval(timerInterval);
    mediaRecorder.stop();
    recordBtn.classList.remove("recording");
    recordBtn.querySelector(".btn-label").textContent = "Record";
    micWrapper.classList.remove("recording");
    timerDisplay.classList.add("hidden");
    stateLabel.textContent = "Processing your audio…";
  }
}

// =======================================================================
// API HELPERS
// =======================================================================
async function transcribeAudio(blob) {
  const extMap = { "audio/mp4": "mp4", "audio/webm": "webm", "audio/ogg": "ogg", "audio/wav": "wav" };
  const baseType = blob.type.split(";")[0];
  const ext = extMap[baseType] || "webm";
  const formData = new FormData();
  formData.append("audio", blob, `recording.${ext}`);
  const res = await fetch("/api/transcribe", { method: "POST", body: formData });
  if (!res.ok) {
    let msg = "Transcription failed";
    try { msg = (await res.json()).error || msg; } catch {}
    throw new Error(msg);
  }
  return (await res.json()).transcript;
}

async function getFeedback(transcript, scenario = "") {
  const res = await fetch("/api/feedback", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ transcript, scenario }),
  });
  if (!res.ok) {
    let msg = "Feedback failed";
    try { msg = (await res.json()).error || msg; } catch {}
    throw new Error(msg);
  }
  return res.json();
}

// =======================================================================
// RENDER HELPERS
// =======================================================================
function escHtml(str) {
  return String(str).replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;").replace(/"/g,"&quot;");
}

function renderGrammar(container, mistakes) {
  if (!mistakes?.length) { container.innerHTML = '<p class="no-mistakes">✅ No grammar mistakes found!</p>'; return; }
  container.innerHTML = mistakes.map(m => `
    <div class="mistake-item">
      <div><span class="mistake-wrong">${escHtml(m.mistake)}</span>
           <span class="mistake-arrow">→</span>
           <span class="mistake-right">${escHtml(m.correction)}</span></div>
      <div class="mistake-explain">${escHtml(m.explanation)}</div>
    </div>`).join("");
}

function renderVocab(container, suggestions) {
  if (!suggestions?.length) { container.innerHTML = '<p class="no-mistakes">✅ Vocabulary looks great!</p>'; return; }
  container.innerHTML = suggestions.map(v => `
    <div class="vocab-item">
      <div class="vocab-original">"${escHtml(v.original)}"</div>
      <div class="vocab-better">→ "${escHtml(v.better)}"</div>
      <div class="vocab-reason">${escHtml(v.reason)}</div>
    </div>`).join("");
}

function renderBetterSentence(container, data) {
  if (!data?.original) { container.innerHTML = '<p class="no-mistakes">✅ All sentences were excellent!</p>'; return; }
  container.innerHTML = `
    <div class="better-original">"${escHtml(data.original)}"</div>
    <div class="better-improved">✅ "${escHtml(data.improved)}"</div>
    <div class="better-tip">💡 ${escHtml(data.tip)}</div>`;
}

function renderFeedback(prefix, fb) {
  const score = fb.confidence_score;
  document.getElementById(prefix + "ScoreNumber").textContent = score;
  animateScoreRing(prefix + "ScoreRingFill", score);
  renderGrammar(document.getElementById(prefix + "GrammarList"), fb.grammar_mistakes);
  renderVocab(document.getElementById(prefix + "VocabList"), fb.vocabulary_suggestions);
  renderBetterSentence(document.getElementById(prefix + "BetterSentence"), fb.better_sentence);
  document.getElementById(prefix + "EncourageText").textContent = fb.encouragement;
}

// Save session data + update streak
function saveSession(score, grammarMistakes) {
  const progress = loadProgress();
  const today = todayStr();
  if (!progress.sessions) progress.sessions = [];
  progress.sessions.push({ date: today, score });
  if (progress.lastPracticeDate === today) {
    // streak unchanged
  } else if (progress.lastPracticeDate === getPreviousDay()) {
    progress.streak = (progress.streak || 0) + 1;
  } else {
    progress.streak = 1;
  }
  progress.lastPracticeDate = today;
  if (!progress.mistakeCounts) progress.mistakeCounts = {};
  (grammarMistakes || []).forEach(m => {
    const k = m.mistake || "unknown";
    progress.mistakeCounts[k] = (progress.mistakeCounts[k] || 0) + 1;
  });
  saveProgress(progress);
}

// =======================================================================
// SECTION 1 — Speaking Practice
// =======================================================================
(function initPracticeSection() {
  const recordBtn      = document.getElementById("recordBtn");
  const timerDisplay   = document.getElementById("timerDisplay");
  const stateLabel     = document.getElementById("stateLabel");
  const micWrapper     = document.getElementById("micWrapper");
  const transcriptSec  = document.getElementById("transcriptSection");
  const transcriptText = document.getElementById("transcriptText");
  const feedbackSec    = document.getElementById("feedbackSection");
  const loader         = document.getElementById("practiceLoader");

  createRecorder({ recordBtn, timerDisplay, stateLabel, micWrapper, onResult: handleResult });

  // Upload file — treated identically to a recorded blob
  document.getElementById("audioUploadPractice").addEventListener("change", function () {
    const file = this.files[0];
    if (!file) return;
    this.value = "";
    handleResult(file);
  });

  async function handleResult(blob) {
    transcriptSec.classList.add("hidden");
    feedbackSec.classList.add("hidden");
    loader.classList.remove("hidden");
    stateLabel.textContent = "✨ Analysing your speech…";

    try {
      const transcript = await transcribeAudio(blob);
      transcriptText.textContent = transcript;
      transcriptSec.classList.remove("hidden");

      const fb = await getFeedback(transcript);
      renderFeedback("score", fb);
      feedbackSec.classList.remove("hidden");
      saveSession(fb.confidence_score, fb.grammar_mistakes);
      feedbackSec.scrollIntoView({ behavior: "smooth", block: "start" });
      showToast("Feedback ready! 🎉", "success");
      stateLabel.textContent = "Tap the mic to record again";
    } catch (err) {
      showToast(err.message, "error");
      stateLabel.textContent = "Tap the mic to try again";
      console.error(err);
    } finally {
      loader.classList.add("hidden");
    }
  }

  // Share Score button — WhatsApp share with current score
  document.getElementById("shareScoreBtn").addEventListener("click", () => {
    const score = document.getElementById("scoreNumber").textContent;
    if (score === "—") { showToast("Record something first to get a score!", "info"); return; }
    const text = encodeURIComponent(`I scored ${score}/10 on English Guru AI! 🎓 Practice English speaking with instant AI feedback. Try it free → ${location.href}`);
    window.open(`https://api.whatsapp.com/send?text=${text}`, "_blank");
  });
})();

// Normalise ID prefix — HTML uses "score" for practice, "promptScore" for prompts
// but renderFeedback builds IDs like "scoreRingFill", "scoreGrammarList" etc.
// For the practice section we call renderFeedback("score", fb)
// For the prompts section we call renderFeedback("prompt", fb) — IDs must match.

// =======================================================================
// SECTION 2 — Daily Prompts
// =======================================================================
let selectedPrompt = null;

const DIFFICULTY = {
  job_interview: { label: "Hard",   cls: "diff-hard" },
  ordering_food: { label: "Easy",   cls: "diff-easy" },
  phone_call:    { label: "Medium", cls: "diff-medium" },
  meeting:       { label: "Hard",   cls: "diff-hard" },
  casual_chat:   { label: "Easy",   cls: "diff-easy" },
};

async function loadDailyPrompts() {
  const grid = document.getElementById("promptsGrid");
  if (grid.dataset.loaded) return;
  try {
    const res = await fetch("/api/daily-prompts");
    const prompts = await res.json();
    const diff = id => DIFFICULTY[id] || { label: "Medium", cls: "diff-medium" };
    grid.innerHTML = prompts.map(p => `
      <div class="prompt-card" data-id="${p.id}" data-prompt="${escHtml(p.prompt)}" data-label="${escHtml(p.label)}">
        <div class="prompt-top">
          <span class="prompt-icon-big">${p.icon}</span>
          <span class="difficulty-pill ${diff(p.id).cls}">${diff(p.id).label}</span>
        </div>
        <div class="prompt-label">${escHtml(p.label)}</div>
        <div class="prompt-preview">${escHtml(p.prompt)}</div>
      </div>`).join("");
    grid.querySelectorAll(".prompt-card").forEach(card => {
      card.addEventListener("click", () => {
        grid.querySelectorAll(".prompt-card").forEach(c => c.classList.remove("selected"));
        card.classList.add("selected");
        selectedPrompt = { id: card.dataset.id, prompt: card.dataset.prompt, label: card.dataset.label };
        showPromptRecorder(selectedPrompt);
      });
    });
    grid.dataset.loaded = "1";
  } catch (err) {
    grid.innerHTML = '<p style="color:var(--text-muted)">Failed to load prompts. Please refresh.</p>';
    console.error(err);
  }
}

function showPromptRecorder({ label, prompt }) {
  document.getElementById("selectedScenarioLabel").textContent = label;
  document.getElementById("selectedPromptText").textContent = prompt;
  const sec = document.getElementById("promptRecorderSection");
  sec.classList.remove("hidden");
  document.getElementById("promptTranscriptSection").classList.add("hidden");
  document.getElementById("promptFeedbackSection").classList.add("hidden");
  document.getElementById("promptStateLabel").textContent = "Tap to record your response";
  sec.scrollIntoView({ behavior: "smooth", block: "start" });
}

(function initPromptRecorder() {
  const recordBtn     = document.getElementById("promptRecordBtn");
  const timerDisplay  = document.getElementById("promptTimerDisplay");
  const stateLabel    = document.getElementById("promptStateLabel");
  const micWrapper    = document.getElementById("promptMicWrapper");
  const transcriptSec = document.getElementById("promptTranscriptSection");
  const transcriptTxt = document.getElementById("promptTranscriptText");
  const feedbackSec   = document.getElementById("promptFeedbackSection");
  const loader        = document.getElementById("promptLoader");

  createRecorder({ recordBtn, timerDisplay, stateLabel, micWrapper, onResult: async (blob) => {
    transcriptSec.classList.add("hidden");
    feedbackSec.classList.add("hidden");
    loader.classList.remove("hidden");
    stateLabel.textContent = "✨ Analysing your speech…";
    try {
      const transcript = await transcribeAudio(blob);
      transcriptTxt.textContent = transcript;
      transcriptSec.classList.remove("hidden");
      const fb = await getFeedback(transcript, selectedPrompt?.prompt || "");
      renderFeedback("prompt", fb);
      feedbackSec.classList.remove("hidden");
      saveSession(fb.confidence_score, fb.grammar_mistakes);
      feedbackSec.scrollIntoView({ behavior: "smooth", block: "start" });
      showToast("Feedback ready! 🎉", "success");
      stateLabel.textContent = "Tap to record again";
    } catch (err) {
      showToast(err.message, "error");
      stateLabel.textContent = "Tap to try again";
      console.error(err);
    } finally {
      loader.classList.add("hidden");
    }
  }});
})();

// =======================================================================
// SECTION 3 — Quiz
// =======================================================================
(function initQuiz() {
  let questions = [], currentQ = 0, score = 0, answered = false;

  const startBtn  = document.getElementById("startQuizBtn");
  const retryBtn  = document.getElementById("retryQuizBtn");
  const nextBtn   = document.getElementById("quizNextBtn");
  const quizStart  = document.getElementById("quizStart");
  const quizActive = document.getElementById("quizActive");
  const quizResult = document.getElementById("quizResult");

  async function startQuiz() {
    try {
      questions = await (await fetch("/api/quiz")).json();
    } catch {
      showToast("Could not load quiz. Please try again.", "error"); return;
    }
    currentQ = 0; score = 0;
    quizStart.classList.add("hidden");
    quizResult.classList.add("hidden");
    quizActive.classList.remove("hidden");
    document.getElementById("quizTotalNum").textContent = questions.length;
    updateLiveScore();
    showQuestion();
  }

  function updateLiveScore() {
    document.getElementById("quizLiveScore").textContent = score;
  }

  function showQuestion() {
    answered = false;
    nextBtn.classList.add("hidden");
    document.getElementById("quizExplanation").classList.add("hidden");

    const q = questions[currentQ];
    document.getElementById("quizCurrentNum").textContent = currentQ + 1;
    document.getElementById("quizProgressFill").style.width = ((currentQ + 1) / questions.length * 100) + "%";
    document.getElementById("quizQuestion").textContent = q.question;

    const optContainer = document.getElementById("quizOptions");
    optContainer.innerHTML = q.options.map((opt, i) =>
      `<button class="quiz-option" data-index="${i}">${escHtml(opt)}</button>`
    ).join("");

    optContainer.querySelectorAll(".quiz-option").forEach(btn => {
      btn.addEventListener("click", () => {
        if (answered) return;
        answered = true;
        const chosen = parseInt(btn.dataset.index);
        optContainer.querySelectorAll(".quiz-option").forEach(b => {
          b.disabled = true;
          if (parseInt(b.dataset.index) === q.answer) b.classList.add("correct");
        });
        if (chosen !== q.answer) btn.classList.add("wrong");
        else { score++; updateLiveScore(); }
        document.getElementById("quizExplanation").textContent = q.explanation;
        document.getElementById("quizExplanation").classList.remove("hidden");
        nextBtn.classList.remove("hidden");
        nextBtn.textContent = currentQ < questions.length - 1 ? "Next →" : "See Results";
      });
    });
  }

  nextBtn.addEventListener("click", () => {
    currentQ++;
    currentQ < questions.length ? showQuestion() : showResult();
  });

  function showResult() {
    quizActive.classList.add("hidden");
    quizResult.classList.remove("hidden");
    document.getElementById("finalScore").textContent = score;
    const msgs = [
      [10, "Perfect score! Aap toh English Guru ban gaye! 🏆"],
      [8,  "Bahut badhiya! Almost perfect. Keep it up! 🌟"],
      [6,  "Accha kiya! Thodi aur practice karein — aap kar sakte hain! 💪"],
      [4,  "Theek hai, shuru toh hua! Regular practice se improve karenge. 📚"],
      [0,  "Koi baat nahi! Every expert was once a beginner. Jari rakho! 🚀"],
    ];
    document.getElementById("resultMessage").textContent = (msgs.find(([min]) => score >= min) || msgs[msgs.length - 1])[1];
    if (score >= 8) launchConfetti();
    // Save quiz result as a session
    saveSession(score, []);
  }

  startBtn.addEventListener("click", startQuiz);
  retryBtn.addEventListener("click", startQuiz);
})();

// =======================================================================
// SECTION 4 — Progress Tracker
// =======================================================================
let progressChartInstance = null;

const ACHIEVEMENTS = [
  { id: "first_session",  icon: "🎯", label: "First Session",  check: p => (p.sessions?.length || 0) >= 1 },
  { id: "five_sessions",  icon: "📚", label: "5 Sessions",     check: p => (p.sessions?.length || 0) >= 5 },
  { id: "ten_sessions",   icon: "🎓", label: "10 Sessions",    check: p => (p.sessions?.length || 0) >= 10 },
  { id: "streak_3",       icon: "🔥", label: "3-Day Streak",   check: p => (p.streak || 0) >= 3 },
  { id: "streak_7",       icon: "💎", label: "7-Day Streak",   check: p => (p.streak || 0) >= 7 },
  { id: "perfect_score",  icon: "🏆", label: "Perfect Score",  check: p => p.sessions?.some(s => s.score === 10) },
  { id: "avg_8",          icon: "⭐", label: "Avg Score 8+",   check: p => {
    const s = p.sessions || []; return s.length >= 3 && s.reduce((a, b) => a + b.score, 0) / s.length >= 8;
  }},
];

function renderProgress() {
  const progress = loadProgress();
  const today    = todayStr();
  const sessions = progress.sessions || [];

  // Stats
  document.getElementById("statSessionsToday").textContent = sessions.filter(s => s.date === today).length;
  document.getElementById("statTotalSessions").textContent = sessions.length;
  document.getElementById("statStreak").textContent        = progress.streak || 0;
  document.getElementById("statAvgScore").textContent      = sessions.length
    ? (sessions.reduce((s, x) => s + (x.score || 0), 0) / sessions.length).toFixed(1)
    : "—";

  // Chart
  const canvas = document.getElementById("progressChart");
  const emptyMsg = document.getElementById("chartEmptyMsg");
  const recent = sessions.slice(-15);
  if (recent.length < 2) {
    canvas.classList.add("hidden");
    emptyMsg.classList.remove("hidden");
  } else {
    canvas.classList.remove("hidden");
    emptyMsg.classList.add("hidden");
    if (progressChartInstance) progressChartInstance.destroy();
    progressChartInstance = new Chart(canvas, {
      type: "line",
      data: {
        labels: recent.map(s => s.date.slice(5)), // MM-DD
        datasets: [{
          label: "Score",
          data: recent.map(s => s.score),
          borderColor: "#6366f1",
          backgroundColor: "rgba(99,102,241,0.1)",
          pointBackgroundColor: "#fbbf24",
          pointRadius: 5,
          tension: 0.35,
          fill: true,
        }],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        scales: {
          y: { min: 0, max: 10, ticks: { color: "#94a3b8", stepSize: 2 }, grid: { color: "rgba(255,255,255,0.05)" } },
          x: { ticks: { color: "#94a3b8" }, grid: { display: false } },
        },
        plugins: { legend: { display: false } },
      },
    });
  }

  // Achievement badges
  const badgesEl = document.getElementById("achievementBadges");
  badgesEl.innerHTML = ACHIEVEMENTS.map(a => {
    const unlocked = a.check(progress);
    return `<div class="badge ${unlocked ? "badge-unlocked" : "badge-locked"}">
      <span class="badge-icon">${a.icon}</span>
      <span>${escHtml(a.label)}</span>
    </div>`;
  }).join("");

  // Common mistakes
  const mistakeCounts = progress.mistakeCounts || {};
  const sorted = Object.entries(mistakeCounts).sort((a, b) => b[1] - a[1]).slice(0, 10);
  const mistakesEl = document.getElementById("commonMistakesList");
  mistakesEl.innerHTML = sorted.length
    ? sorted.map(([k, v]) => `<span class="mistake-tag">${escHtml(k)} (${v}×)</span>`).join("")
    : '<p class="empty-state">Start practising to see your common mistakes!</p>';

  // Recent sessions
  const recentEl = document.getElementById("recentScoresList");
  const recentSessions = sessions.slice(-10).reverse();
  recentEl.innerHTML = recentSessions.length
    ? recentSessions.map(s => `
        <div class="score-entry">
          <span>${s.date}</span>
          <span class="score-badge">${s.score}/10</span>
        </div>`).join("")
    : '<p class="empty-state">No sessions yet.</p>';
}

document.getElementById("clearProgressBtn").addEventListener("click", () => {
  if (confirm("Clear all progress? This cannot be undone.")) {
    localStorage.removeItem(STORAGE_KEY);
    if (progressChartInstance) { progressChartInstance.destroy(); progressChartInstance = null; }
    renderProgress();
    showToast("Progress cleared.", "info");
  }
});
