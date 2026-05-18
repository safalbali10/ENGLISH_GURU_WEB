/* =======================================================================
   English Guru AI — frontend JavaScript
   Handles: tab switching, MediaRecorder audio capture, API calls,
            quiz logic, progress tracking via localStorage.
   ======================================================================= */

// ── LocalStorage key for all progress data ──────────────────────────────
const STORAGE_KEY = "englishguru_progress";

// Helper: load progress object from localStorage
function loadProgress() {
  try {
    return JSON.parse(localStorage.getItem(STORAGE_KEY)) || {};
  } catch { return {}; }
}

// Helper: save progress object to localStorage
function saveProgress(data) {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
}

// Helper: get today's date string (YYYY-MM-DD)
function todayStr() {
  return new Date().toISOString().slice(0, 10);
}

// ── Tab navigation ───────────────────────────────────────────────────────
document.querySelectorAll(".tab-btn").forEach(btn => {
  btn.addEventListener("click", () => {
    document.querySelectorAll(".tab-btn").forEach(b => b.classList.remove("active"));
    document.querySelectorAll(".tab-content").forEach(s => s.classList.remove("active"));
    btn.classList.add("active");
    document.getElementById("tab-" + btn.dataset.tab).classList.add("active");
    if (btn.dataset.tab === "progress") renderProgress();
    if (btn.dataset.tab === "prompts") loadDailyPrompts();
  });
});

// =======================================================================
// SECTION 1 & 2 — Shared recorder logic
// =======================================================================

/**
 * Creates a recorder controller for a given set of DOM elements.
 * Returns { start, stop } functions.
 */
function createRecorder({ recordBtn, recordStatus, timerDisplay, onResult }) {
  let mediaRecorder = null;
  let chunks = [];
  let timerInterval = null;
  let seconds = 0;
  let recording = false;

  function formatTime(s) {
    return Math.floor(s / 60) + ":" + String(s % 60).padStart(2, "0");
  }

  recordBtn.addEventListener("click", async () => {
    if (!recording) {
      // ── HTTPS check — Safari blocks getUserMedia on plain HTTP ──
      if (location.protocol === "http:" && location.hostname !== "localhost" && location.hostname !== "127.0.0.1") {
        showError(recordBtn, "⚠️ Microphone requires HTTPS. Please open this app via https://");
        return;
      }

      // ── MediaRecorder / getUserMedia availability check ──
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        showError(recordBtn, "⚠️ Your browser does not support microphone recording. Please use Chrome, Firefox, or Safari 14+.");
        return;
      }

      try {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        chunks = [];

        // Pick the best supported MIME type.
        // Safari supports audio/mp4; Chrome/Firefox support audio/webm.
        const preferredTypes = [
          "audio/webm;codecs=opus",
          "audio/webm",
          "audio/mp4",
          "audio/ogg;codecs=opus",
          "audio/ogg",
        ];
        const chosenMime = preferredTypes.find(t => MediaRecorder.isTypeSupported(t)) || "";
        const options = chosenMime ? { mimeType: chosenMime } : {};

        mediaRecorder = new MediaRecorder(stream, options);
        mediaRecorder.ondataavailable = e => { if (e.data.size > 0) chunks.push(e.data); };
        mediaRecorder.onstop = () => {
          stream.getTracks().forEach(t => t.stop());
          // Use the actual mimeType the recorder chose — critical for Safari (mp4)
          const mime = mediaRecorder.mimeType || chosenMime || "audio/webm";
          const blob = new Blob(chunks, { type: mime });
          onResult(blob);
        };
        mediaRecorder.start(250); // collect data every 250ms
        recording = true;
        seconds = 0;
        recordBtn.classList.add("recording");
        recordBtn.querySelector(".btn-label").textContent = "Stop";
        recordStatus.classList.remove("hidden");
        timerInterval = setInterval(() => {
          seconds++;
          timerDisplay.textContent = formatTime(seconds);
          if (seconds >= 90) stopRecording(); // auto-stop at 90s
        }, 1000);
      } catch (err) {
        // Show a human-readable message for common mic permission errors
        let msg = "Microphone error: " + err.message;
        if (err.name === "NotAllowedError" || err.name === "PermissionDeniedError") {
          msg = "⚠️ Microphone permission denied. Please allow mic access in your browser settings and try again.";
        } else if (err.name === "NotFoundError") {
          msg = "⚠️ No microphone found. Please connect a microphone and try again.";
        }
        showError(recordBtn, msg);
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
    recordBtn.querySelector(".btn-label").textContent = "Record Again";
    recordStatus.classList.add("hidden");
  }
}

// ── Upload audio blob → /api/transcribe ─────────────────────────────────
async function transcribeAudio(blob) {
  // Give the file the right extension so Whisper can detect the format.
  // Safari records audio/mp4 → .mp4; Chrome records audio/webm → .webm.
  const extMap = {
    "audio/mp4":  "mp4",
    "audio/webm": "webm",
    "audio/ogg":  "ogg",
    "audio/wav":  "wav",
  };
  const baseType = blob.type.split(";")[0]; // strip codec params
  const ext = extMap[baseType] || "webm";
  const filename = `recording.${ext}`;

  const formData = new FormData();
  formData.append("audio", blob, filename);
  const res = await fetch("/api/transcribe", { method: "POST", body: formData });
  if (!res.ok) {
    let errMsg = "Transcription failed";
    try {
      const err = await res.json();
      errMsg = err.error || errMsg;
    } catch (_) {}
    throw new Error(errMsg);
  }
  return (await res.json()).transcript;
}

// ── Send transcript → /api/feedback ─────────────────────────────────────
async function getFeedback(transcript, scenario = "") {
  const res = await fetch("/api/feedback", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ transcript, scenario }),
  });
  if (!res.ok) {
    const err = await res.json();
    throw new Error(err.error || "Feedback failed");
  }
  return res.json();
}

/**
 * Render grammar mistakes list into the given container element.
 */
function renderGrammar(container, mistakes) {
  if (!mistakes || mistakes.length === 0) {
    container.innerHTML = '<p class="no-mistakes">✅ No grammar mistakes found! Great job!</p>';
    return;
  }
  container.innerHTML = mistakes.map(m => `
    <div class="mistake-item">
      <div><span class="mistake-wrong">${escHtml(m.mistake)}</span> → <span class="mistake-right">${escHtml(m.correction)}</span></div>
      <div class="mistake-explain">${escHtml(m.explanation)}</div>
    </div>`).join("");
}

/**
 * Render vocabulary suggestions into the given container element.
 */
function renderVocab(container, suggestions) {
  if (!suggestions || suggestions.length === 0) {
    container.innerHTML = '<p class="no-mistakes">✅ Vocabulary looks good!</p>';
    return;
  }
  container.innerHTML = suggestions.map(v => `
    <div class="vocab-item">
      <div class="vocab-original">"${escHtml(v.original)}"</div>
      <div class="vocab-better">→ "${escHtml(v.better)}"</div>
      <div class="vocab-reason">${escHtml(v.reason)}</div>
    </div>`).join("");
}

/**
 * Render the "better sentence" block.
 */
function renderBetterSentence(container, data) {
  if (!data || !data.original) {
    container.innerHTML = '<p class="no-mistakes">✅ All sentences were great!</p>';
    return;
  }
  container.innerHTML = `
    <div class="better-original">"${escHtml(data.original)}"</div>
    <div class="better-improved">✅ "${escHtml(data.improved)}"</div>
    <div class="better-tip">💡 ${escHtml(data.tip)}</div>`;
}

// Show an error message below the record button instead of an alert popup.
// Removes itself after 8 seconds.
function showError(nearEl, message) {
  const existing = nearEl.parentElement.querySelector(".inline-error");
  if (existing) existing.remove();
  const div = document.createElement("div");
  div.className = "inline-error";
  div.style.cssText = "color:#ef4444;background:rgba(239,68,68,0.1);border:1px solid #ef4444;border-radius:8px;padding:0.7rem 1rem;margin-top:1rem;font-size:0.88rem;line-height:1.5;";
  div.textContent = message;
  nearEl.parentElement.appendChild(div);
  setTimeout(() => div.remove(), 8000);
}

// Minimal HTML escaping to prevent XSS from API responses
function escHtml(str) {
  return String(str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

// Save a session to progress and record mistakes for the tracker
function saveSession(score, grammarMistakes) {
  const progress = loadProgress();
  const today = todayStr();

  // Sessions list
  if (!progress.sessions) progress.sessions = [];
  progress.sessions.push({ date: today, score });

  // Streak
  if (progress.lastPracticeDate === today) {
    // already practiced today — streak unchanged
  } else if (progress.lastPracticeDate === getPreviousDay()) {
    progress.streak = (progress.streak || 0) + 1;
  } else {
    progress.streak = 1;
  }
  progress.lastPracticeDate = today;

  // Common mistakes accumulator
  if (!progress.mistakeCounts) progress.mistakeCounts = {};
  (grammarMistakes || []).forEach(m => {
    const key = m.mistake || "unknown";
    progress.mistakeCounts[key] = (progress.mistakeCounts[key] || 0) + 1;
  });

  saveProgress(progress);
}

function getPreviousDay() {
  const d = new Date();
  d.setDate(d.getDate() - 1);
  return d.toISOString().slice(0, 10);
}

// =======================================================================
// SECTION 1 — Practice recorder wiring
// =======================================================================
(function initPracticeSection() {
  const recordBtn       = document.getElementById("recordBtn");
  const recordStatus    = document.getElementById("recordStatus");
  const timerDisplay    = document.getElementById("timerDisplay");
  const transcriptSec   = document.getElementById("transcriptSection");
  const transcriptText  = document.getElementById("transcriptText");
  const feedbackSec     = document.getElementById("feedbackSection");
  const loader          = document.getElementById("practiceLoader");

  createRecorder({
    recordBtn, recordStatus, timerDisplay,
    onResult: async (blob) => {
      // Hide old results
      transcriptSec.classList.add("hidden");
      feedbackSec.classList.add("hidden");
      loader.classList.remove("hidden");

      try {
        const transcript = await transcribeAudio(blob);

        // Show transcript
        transcriptText.textContent = transcript;
        transcriptSec.classList.remove("hidden");

        // Get feedback
        const fb = await getFeedback(transcript);

        // Populate feedback UI
        document.getElementById("scoreNumber").textContent = fb.confidence_score;
        renderGrammar(document.getElementById("grammarList"), fb.grammar_mistakes);
        renderVocab(document.getElementById("vocabList"), fb.vocabulary_suggestions);
        renderBetterSentence(document.getElementById("betterSentence"), fb.better_sentence);
        document.getElementById("encourageText").textContent = fb.encouragement;

        feedbackSec.classList.remove("hidden");
        saveSession(fb.confidence_score, fb.grammar_mistakes);
        feedbackSec.scrollIntoView({ behavior: "smooth", block: "start" });
      } catch (err) {
        showError(recordBtn, "❌ " + err.message);
        console.error(err);
      } finally {
        loader.classList.add("hidden");
      }
    }
  });
})();

// =======================================================================
// SECTION 2 — Daily Prompts
// =======================================================================
let selectedPrompt = null;

async function loadDailyPrompts() {
  const grid = document.getElementById("promptsGrid");
  if (grid.dataset.loaded) return; // already loaded

  try {
    const res = await fetch("/api/daily-prompts");
    const prompts = await res.json();
    grid.innerHTML = prompts.map(p => `
      <div class="prompt-card" data-id="${p.id}" data-prompt="${escHtml(p.prompt)}" data-label="${escHtml(p.label)}">
        <div class="prompt-icon">${p.icon}</div>
        <div class="prompt-label">${escHtml(p.label)}</div>
        <div class="prompt-preview">${escHtml(p.prompt)}</div>
      </div>`).join("");

    // Attach click handlers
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
    grid.innerHTML = "<p>Failed to load prompts. Please refresh.</p>";
    console.error(err);
  }
}

function showPromptRecorder({ label, prompt }) {
  document.getElementById("selectedScenarioLabel").textContent = label;
  document.getElementById("selectedPromptText").textContent = prompt;
  const sec = document.getElementById("promptRecorderSection");
  sec.classList.remove("hidden");
  sec.scrollIntoView({ behavior: "smooth", block: "start" });

  // Reset previous results
  document.getElementById("promptTranscriptSection").classList.add("hidden");
  document.getElementById("promptFeedbackSection").classList.add("hidden");
}

(function initPromptRecorder() {
  const recordBtn       = document.getElementById("promptRecordBtn");
  const recordStatus    = document.getElementById("promptRecordStatus");
  const timerDisplay    = document.getElementById("promptTimerDisplay");
  const transcriptSec   = document.getElementById("promptTranscriptSection");
  const transcriptText  = document.getElementById("promptTranscriptText");
  const feedbackSec     = document.getElementById("promptFeedbackSection");
  const loader          = document.getElementById("promptLoader");

  createRecorder({
    recordBtn, recordStatus, timerDisplay,
    onResult: async (blob) => {
      transcriptSec.classList.add("hidden");
      feedbackSec.classList.add("hidden");
      loader.classList.remove("hidden");

      try {
        const transcript = await transcribeAudio(blob);
        transcriptText.textContent = transcript;
        transcriptSec.classList.remove("hidden");

        const scenario = selectedPrompt ? selectedPrompt.prompt : "";
        const fb = await getFeedback(transcript, scenario);

        document.getElementById("promptScoreNumber").textContent = fb.confidence_score;
        renderGrammar(document.getElementById("promptGrammarList"), fb.grammar_mistakes);
        renderVocab(document.getElementById("promptVocabList"), fb.vocabulary_suggestions);
        renderBetterSentence(document.getElementById("promptBetterSentence"), fb.better_sentence);
        document.getElementById("promptEncourageText").textContent = fb.encouragement;

        feedbackSec.classList.remove("hidden");
        saveSession(fb.confidence_score, fb.grammar_mistakes);
        feedbackSec.scrollIntoView({ behavior: "smooth", block: "start" });
      } catch (err) {
        showError(recordBtn, "❌ " + err.message);
        console.error(err);
      } finally {
        loader.classList.add("hidden");
      }
    }
  });
})();

// =======================================================================
// SECTION 3 — Quiz
// =======================================================================
(function initQuiz() {
  let questions = [];
  let currentQ  = 0;
  let score     = 0;
  let answered  = false;

  const startBtn     = document.getElementById("startQuizBtn");
  const retryBtn     = document.getElementById("retryQuizBtn");
  const nextBtn      = document.getElementById("quizNextBtn");
  const quizStart    = document.getElementById("quizStart");
  const quizActive   = document.getElementById("quizActive");
  const quizResult   = document.getElementById("quizResult");

  async function startQuiz() {
    try {
      const res = await fetch("/api/quiz");
      questions = await res.json();
    } catch {
      alert("Could not load quiz. Please try again.");
      return;
    }
    currentQ = 0;
    score    = 0;
    quizStart.classList.add("hidden");
    quizResult.classList.add("hidden");
    quizActive.classList.remove("hidden");
    document.getElementById("quizTotalNum").textContent = questions.length;
    showQuestion();
  }

  function showQuestion() {
    answered = false;
    nextBtn.classList.add("hidden");
    document.getElementById("quizExplanation").classList.add("hidden");

    const q = questions[currentQ];
    document.getElementById("quizCurrentNum").textContent = currentQ + 1;
    document.getElementById("quizProgressFill").style.width =
      ((currentQ + 1) / questions.length * 100) + "%";
    document.getElementById("quizQuestion").textContent = q.question;

    const optContainer = document.getElementById("quizOptions");
    optContainer.innerHTML = q.options.map((opt, i) => `
      <button class="quiz-option" data-index="${i}">${escHtml(opt)}</button>`).join("");

    optContainer.querySelectorAll(".quiz-option").forEach(btn => {
      btn.addEventListener("click", () => {
        if (answered) return;
        answered = true;
        const chosen = parseInt(btn.dataset.index);
        const correct = q.answer;

        optContainer.querySelectorAll(".quiz-option").forEach(b => {
          b.disabled = true;
          if (parseInt(b.dataset.index) === correct) b.classList.add("correct");
        });
        if (chosen !== correct) btn.classList.add("wrong");
        else score++;

        document.getElementById("quizExplanation").textContent = q.explanation;
        document.getElementById("quizExplanation").classList.remove("hidden");
        nextBtn.classList.remove("hidden");
        nextBtn.textContent = currentQ < questions.length - 1 ? "Next →" : "See Results";
      });
    });
  }

  nextBtn.addEventListener("click", () => {
    currentQ++;
    if (currentQ < questions.length) {
      showQuestion();
    } else {
      showResult();
    }
  });

  function showResult() {
    quizActive.classList.add("hidden");
    quizResult.classList.remove("hidden");
    document.getElementById("finalScore").textContent = score;

    let msg;
    if (score === 10)      msg = "Perfect score! Aap toh English Guru ban gaye! 🏆";
    else if (score >= 8)   msg = "Bahut badhiya! Almost perfect. Keep it up! 🌟";
    else if (score >= 6)   msg = "Accha kiya! Thodi aur practice karein — aap kar sakte hain! 💪";
    else if (score >= 4)   msg = "Theek hai, shuru toh hua! Regular practice se aap zaroor improve karenge. 📚";
    else                   msg = "Koi baat nahi! Every expert was once a beginner. Practice jari rakho! 🚀";
    document.getElementById("resultMessage").textContent = msg;
  }

  startBtn.addEventListener("click", startQuiz);
  retryBtn.addEventListener("click", startQuiz);
})();

// =======================================================================
// SECTION 4 — Progress Tracker
// =======================================================================
function renderProgress() {
  const progress = loadProgress();
  const today    = todayStr();

  const sessions  = progress.sessions || [];
  const todaySess = sessions.filter(s => s.date === today);

  // Stats
  document.getElementById("statSessionsToday").textContent = todaySess.length;
  document.getElementById("statTotalSessions").textContent = sessions.length;
  document.getElementById("statStreak").textContent        = (progress.streak || 0) + " 🔥";

  if (sessions.length > 0) {
    const avg = sessions.reduce((sum, s) => sum + (s.score || 0), 0) / sessions.length;
    document.getElementById("statAvgScore").textContent = avg.toFixed(1);
  } else {
    document.getElementById("statAvgScore").textContent = "—";
  }

  // Common mistakes
  const mistakeCounts = progress.mistakeCounts || {};
  const sortedMistakes = Object.entries(mistakeCounts)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 10);
  const mistakesList = document.getElementById("commonMistakesList");
  if (sortedMistakes.length === 0) {
    mistakesList.innerHTML = '<p class="empty-state">No sessions yet — start practising to see your common mistakes!</p>';
  } else {
    mistakesList.innerHTML = sortedMistakes
      .map(([k, v]) => `<span class="mistake-tag">${escHtml(k)} (${v}×)</span>`)
      .join("");
  }

  // Recent scores (last 10)
  const recentList = document.getElementById("recentScoresList");
  const recent = sessions.slice(-10).reverse();
  if (recent.length === 0) {
    recentList.innerHTML = '<p class="empty-state">No sessions yet.</p>';
  } else {
    recentList.innerHTML = recent.map(s => `
      <div class="score-entry">
        <span>${s.date}</span>
        <span class="score-badge">${s.score}/10</span>
      </div>`).join("");
  }
}

document.getElementById("clearProgressBtn").addEventListener("click", () => {
  if (confirm("Are you sure you want to clear all progress? This cannot be undone.")) {
    localStorage.removeItem(STORAGE_KEY);
    renderProgress();
  }
});
