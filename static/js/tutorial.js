/* =======================================================================
   English Guru AI — Interactive Tutorial Walkthrough
   Pure JS + CSS, no external libraries.
   7 steps: welcome → 4 tab highlights → final celebration.
   ======================================================================= */

(function () {
  "use strict";

  // ── Storage keys ──────────────────────────────────────────────────────
  const SEEN_KEY = "hasSeenTutorial";

  // ── Tutorial steps definition ─────────────────────────────────────────
  // target:  CSS selector of element to spotlight (null = centered modal)
  // tab:     switch to this tab before highlighting (optional)
  // arrow:   which side of the tooltip the arrow appears on
  // tooltip position is auto-calculated from target rect
  const STEPS = [
    {
      target:    null,
      centered:  true,
      title:     "Welcome to English Guru AI! 👋",
      body:      "Main aapka personal English coach hoon. Aaiye 60 second mein dikhaata hoon kaise use karein.",
      nextLabel: "Let's Go →",
      showSkip:  true,
      showBack:  false,
    },
    {
      target:    "[data-tab='practice']",
      tab:       "practice",
      title:     "🎤 Speaking Practice",
      body:      "Yahan se start karo — Speaking Practice tab pe click karke apni English bolne ki practice karo.",
      nextLabel: "Next →",
      showSkip:  true,
      showBack:  true,
    },
    {
      target:    "#micWrapper",
      tab:       "practice",
      title:     "🎙️ Record Button",
      body:      "Yeh purple mic button daba ke 30–60 second English mein kuch bhi bolo — apne baare mein, kaam ke baare mein, ya koi story.",
      nextLabel: "Next →",
      showSkip:  true,
      showBack:  true,
    },
    {
      target:    "[data-tab='prompts']",
      tab:       "practice",
      title:     "📋 Daily Prompts",
      body:      "Agar samajh nahi aa raha kya bolein, toh Daily Prompts tab try karo — ready-made scenarios milenge jaise job interview, food ordering, etc.",
      nextLabel: "Next →",
      showSkip:  true,
      showBack:  true,
    },
    {
      target:    "[data-tab='quiz']",
      tab:       "practice",
      title:     "🧠 Quick Quiz",
      body:      "Quick Quiz mein 10 common Indian English mistakes ke MCQ hain — fun aur informative!",
      nextLabel: "Next →",
      showSkip:  true,
      showBack:  true,
    },
    {
      target:    "[data-tab='progress']",
      tab:       "practice",
      title:     "📈 Progress Tracker",
      body:      "Yahan tumhari progress track hoti hai — daily streak, average score, common mistakes — sab kuch ek jagah.",
      nextLabel: "Next →",
      showSkip:  true,
      showBack:  true,
    },
    {
      target:    null,
      centered:  true,
      confetti:  true,
      title:     "Bas! Tum ready ho! 🎉",
      body:      "Pehli speaking practice abhi karo. Roz 5 minute practice se 30 din mein noticeable difference dikhega. All the best!",
      nextLabel: "Start Practicing 🚀",
      showSkip:  false,
      showBack:  true,
    },
  ];

  // ── DOM elements created once ─────────────────────────────────────────
  let overlay, spotlight, tooltip;
  let currentStep = 0;
  let resizeObserver = null;
  let resizeTimer = null;

  // ── Build the overlay DOM ─────────────────────────────────────────────
  function buildDOM() {
    // Overlay (dark background)
    overlay = document.createElement("div");
    overlay.className = "tut-overlay";
    overlay.id = "tutOverlay";
    document.body.appendChild(overlay);

    // Spotlight box (glowing border around target)
    spotlight = document.createElement("div");
    spotlight.className = "tut-spotlight";
    spotlight.id = "tutSpotlight";
    document.body.appendChild(spotlight);

    // Tooltip card
    tooltip = document.createElement("div");
    tooltip.className = "tut-tooltip";
    tooltip.id = "tutTooltip";
    document.body.appendChild(tooltip);

    // ESC key skips tutorial
    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape" && overlay.classList.contains("tut-visible")) {
        endTutorial();
      }
    });
  }

  // ── Show a given step ─────────────────────────────────────────────────
  function showStep(index) {
    const step = STEPS[index];

    // Switch to the required tab silently
    if (step.tab) {
      // Call the app's switchTab function if available, else click the button
      if (typeof switchTab === "function") {
        switchTab(step.tab);
      } else {
        const btn = document.querySelector(`.tab-btn[data-tab="${step.tab}"]`);
        if (btn) btn.click();
      }
    }

    // Trigger confetti for final step
    if (step.confetti && typeof launchConfetti === "function") {
      launchConfetti();
    }

    // Build tooltip HTML
    const totalSteps = STEPS.length;
    const dotsHtml = STEPS.map((_, i) =>
      `<div class="tut-dot${i === index ? " active" : ""}"></div>`
    ).join("");

    let btnsHtml = "";
    if (step.showBack && index > 0) {
      btnsHtml += `<button class="tut-btn-back" id="tutBack">← Back</button>`;
    }
    btnsHtml += `<button class="tut-btn-next" id="tutNext">${step.nextLabel}</button>`;
    if (step.showSkip) {
      btnsHtml += `<button class="tut-btn-skip" id="tutSkip">Skip</button>`;
    }

    tooltip.innerHTML = `
      <div class="tut-step-counter">Step ${index + 1} of ${totalSteps}</div>
      <div class="tut-title">${step.title}</div>
      <div class="tut-body">${step.body}</div>
      <div class="tut-dots">${dotsHtml}</div>
      <div class="tut-btns">${btnsHtml}</div>
    `;

    // Wire button events
    tooltip.querySelector("#tutNext").addEventListener("click", () => advance(1));
    const backBtn = tooltip.querySelector("#tutBack");
    if (backBtn) backBtn.addEventListener("click", () => advance(-1));
    const skipBtn = tooltip.querySelector("#tutSkip");
    if (skipBtn) skipBtn.addEventListener("click", endTutorial);

    // Position tooltip and spotlight
    if (step.centered || !step.target) {
      positionCentered();
    } else {
      positionNextTo(step.target);
    }
  }

  function advance(direction) {
    const next = currentStep + direction;
    if (next < 0 || next >= STEPS.length) { endTutorial(); return; }
    // Fade out tooltip briefly, then show next step
    tooltip.classList.remove("tut-visible");
    spotlight.classList.remove("tut-visible");
    setTimeout(() => {
      currentStep = next;
      showStep(currentStep);
      // Re-show after brief pause so transition fires
      requestAnimationFrame(() => requestAnimationFrame(() => {
        tooltip.classList.add("tut-visible");
        if (!STEPS[currentStep].centered) spotlight.classList.add("tut-visible");
      }));
    }, 220);
  }

  // ── Positioning logic ─────────────────────────────────────────────────
  const PAD = 12; // gap between spotlight edge and tooltip

  function positionCentered() {
    spotlight.style.cssText = "opacity:0;pointer-events:none;";
    tooltip.className = "tut-tooltip tut-centered";
    // Remove any leftover arrow
    const arrow = tooltip.querySelector(".tut-arrow");
    if (arrow) arrow.remove();
  }

  function positionNextTo(selector) {
    tooltip.className = "tut-tooltip";

    // Find target — on mobile the bottom-nav button may be more visible
    let el = document.querySelector(selector);
    if (!el) { positionCentered(); return; }

    // If the target is a tab-btn and it's hidden (mobile), use the bottom-nav equivalent
    const isTabBtn = el.classList.contains("tab-btn");
    if (isTabBtn) {
      const tab = el.dataset.tab;
      const navStyle = window.getComputedStyle(document.getElementById("desktopNav") || el);
      if (navStyle.display === "none") {
        const mobileEl = document.querySelector(`.bnav-btn[data-tab="${tab}"]`);
        if (mobileEl) el = mobileEl;
      }
    }

    const rect = el.getBoundingClientRect();
    const vw = window.innerWidth;
    const vh = window.innerHeight;

    // Position spotlight
    spotlight.style.cssText = `
      top:    ${rect.top    - 6}px;
      left:   ${rect.left   - 6}px;
      width:  ${rect.width  + 12}px;
      height: ${rect.height + 12}px;
    `;

    // Measure tooltip size (render off-screen first)
    tooltip.style.cssText = "top:-9999px;left:-9999px;visibility:hidden;";
    const tw = tooltip.offsetWidth || 300;
    const th = tooltip.offsetHeight || 180;
    tooltip.style.visibility = "";

    // Remove old arrow
    const oldArrow = tooltip.querySelector(".tut-arrow");
    if (oldArrow) oldArrow.remove();

    // Prefer below → above → right → left
    let top, left, arrowClass;
    const below  = rect.bottom + PAD;
    const above  = rect.top - PAD - th;
    const toLeft = rect.left - PAD - tw;
    const toRight = rect.right + PAD;

    if (below + th < vh - 10) {
      // Place below
      top = below;
      left = clamp(rect.left + rect.width / 2 - tw / 2, 10, vw - tw - 10);
      arrowClass = "tut-arrow tut-arrow-top";
    } else if (above > 10) {
      // Place above
      top = above;
      left = clamp(rect.left + rect.width / 2 - tw / 2, 10, vw - tw - 10);
      arrowClass = "tut-arrow tut-arrow-bottom";
    } else if (toRight + tw < vw - 10) {
      // Place right
      left = toRight;
      top = clamp(rect.top + rect.height / 2 - th / 2, 10, vh - th - 10);
      arrowClass = "tut-arrow tut-arrow-left";
    } else {
      // Place left
      left = toLeft;
      top = clamp(rect.top + rect.height / 2 - th / 2, 10, vh - th - 10);
      arrowClass = "tut-arrow tut-arrow-right";
    }

    tooltip.style.top  = top  + "px";
    tooltip.style.left = left + "px";

    // Add arrow, position it relative to the spotlight
    const arrow = document.createElement("div");
    arrow.className = arrowClass;
    // Adjust arrow's left/top to actually point at the target
    if (arrowClass.includes("top") || arrowClass.includes("bottom")) {
      const arrowLeft = (rect.left + rect.width / 2) - left;
      arrow.style.left = clamp(arrowLeft, 16, tw - 24) + "px";
      arrow.style.marginLeft = "0";
    } else {
      const arrowTop = (rect.top + rect.height / 2) - top;
      arrow.style.top = clamp(arrowTop, 16, th - 24) + "px";
      arrow.style.marginTop = "0";
    }
    tooltip.appendChild(arrow);
  }

  function clamp(val, min, max) { return Math.max(min, Math.min(max, val)); }

  // Recalculate positions when window is resized during tutorial
  function onResize() {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(() => {
      if (overlay.classList.contains("tut-visible")) {
        showStep(currentStep);
        requestAnimationFrame(() => requestAnimationFrame(() => {
          tooltip.classList.add("tut-visible");
          if (!STEPS[currentStep].centered) spotlight.classList.add("tut-visible");
        }));
      }
    }, 100);
  }

  // ── Start / end ───────────────────────────────────────────────────────
  function startTutorial() {
    currentStep = 0;
    overlay.classList.add("tut-visible");
    showStep(0);
    requestAnimationFrame(() => requestAnimationFrame(() => {
      tooltip.classList.add("tut-visible");
      // Step 0 is centered — no spotlight
    }));
    window.addEventListener("resize", onResize);
  }

  function endTutorial() {
    overlay.classList.remove("tut-visible");
    tooltip.classList.remove("tut-visible");
    spotlight.classList.remove("tut-visible");
    window.removeEventListener("resize", onResize);
    localStorage.setItem(SEEN_KEY, "true");
    // Remove pulse from help button
    const helpBtn = document.getElementById("helpBtn");
    if (helpBtn) helpBtn.classList.remove("pulse");
    // If last step was "Start Practicing", switch to practice tab
    if (currentStep === STEPS.length - 1 && typeof switchTab === "function") {
      switchTab("practice");
    }
  }

  // ── Help (?) button ───────────────────────────────────────────────────
  function initHelpButton() {
    const helpBtn = document.getElementById("helpBtn");
    if (!helpBtn) return;
    helpBtn.addEventListener("click", startTutorial);
    // Pulse only if user hasn't seen tutorial yet
    if (!localStorage.getItem(SEEN_KEY)) {
      helpBtn.classList.add("pulse");
    }
  }

  // ── Init ──────────────────────────────────────────────────────────────
  function init() {
    buildDOM();
    initHelpButton();

    if (!localStorage.getItem(SEEN_KEY)) {
      // Auto-show after 1 second on first visit
      setTimeout(startTutorial, 1000);
    }
  }

  // Run after DOM is ready
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})();
