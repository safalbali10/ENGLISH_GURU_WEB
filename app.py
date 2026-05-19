"""
English Guru AI — Flask backend
Handles speech transcription (OpenAI Whisper) and feedback (Claude).
"""

import os
import sys
import json
import logging
import random
import traceback
from datetime import datetime, date
from flask import Flask, request, jsonify, render_template
from dotenv import load_dotenv
import anthropic
from openai import OpenAI

# Send logs to stdout so Railway captures them.
# force=True re-configures if a handler was already attached.
logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s [%(levelname)s] %(message)s",
    stream=sys.stdout,
    force=True,
)

load_dotenv()

app = Flask(__name__)

# Clients are created on first use so a missing env var at import time
# doesn't crash gunicorn before it can even bind the port.
_claude_client = None
_openai_client = None

def get_claude():
    global _claude_client
    if _claude_client is None:
        _claude_client = anthropic.Anthropic(api_key=os.getenv("ANTHROPIC_API_KEY"))
    return _claude_client

def get_openai():
    global _openai_client
    if _openai_client is None:
        _openai_client = OpenAI(api_key=os.getenv("OPENAI_API_KEY"))
    return _openai_client

# ---------------------------------------------------------------------------
# Daily speaking prompts — 5 scenarios, refreshed by weekday so they rotate
# ---------------------------------------------------------------------------
PROMPT_BANK = {
    "job_interview": [
        "Tell me about yourself and why you want this job.",
        "What is your greatest strength and your biggest weakness?",
        "Where do you see yourself in 5 years?",
        "Describe a challenge you faced at work and how you solved it.",
        "Why should we hire you over other candidates?",
        "Tell me about a time you worked in a team.",
        "What do you know about our company?",
    ],
    "ordering_food": [
        "Order a meal at a restaurant and ask about the specials.",
        "Call a pizza place and customise your order.",
        "Ask the waiter to split the bill between three friends.",
        "Complain politely about a wrong order at a restaurant.",
        "Ask for a food recommendation from the menu.",
    ],
    "phone_call": [
        "Call your bank to report a suspicious transaction.",
        "Call a doctor's office to book an appointment.",
        "Leave a professional voicemail for a job application.",
        "Call customer support to return a product.",
        "Call a colleague to reschedule a meeting.",
    ],
    "meeting": [
        "Give a 1-minute project status update in a team meeting.",
        "Disagree politely with a colleague's idea in a meeting.",
        "Ask for clarification on a task given by your manager.",
        "Suggest a new idea to improve the team's workflow.",
        "Summarise the key decisions made at the end of a meeting.",
    ],
    "casual_chat": [
        "Talk about your favourite movie and why you recommend it.",
        "Describe your weekend plans to a friend.",
        "Give directions to a tourist who is lost in your city.",
        "Make small talk with a new colleague on their first day.",
        "Talk about a news story you read recently.",
    ],
}

SCENARIO_LABELS = {
    "job_interview": "Job Interview",
    "ordering_food": "Ordering Food",
    "phone_call": "Phone Call",
    "meeting": "Office Meeting",
    "casual_chat": "Casual Chat",
}

SCENARIO_ICONS = {
    "job_interview": "💼",
    "ordering_food": "🍽️",
    "phone_call": "📞",
    "meeting": "🤝",
    "casual_chat": "💬",
}


def get_daily_prompts():
    """Return one prompt per scenario, chosen by today's day-of-year so it
    changes daily but is consistent for all users on the same day."""
    day_index = date.today().timetuple().tm_yday
    prompts = []
    for key, bank in PROMPT_BANK.items():
        prompt_text = bank[day_index % len(bank)]
        prompts.append({
            "id": key,
            "label": SCENARIO_LABELS[key],
            "icon": SCENARIO_ICONS[key],
            "prompt": prompt_text,
        })
    return prompts


# ---------------------------------------------------------------------------
# Quiz questions — common Indian English mistakes
# ---------------------------------------------------------------------------
QUIZ_QUESTIONS = [
    {
        "question": "Which sentence is correct?",
        "options": ["I am having hunger.", "I am hungry.", "I have hunger.", "I am feeling hunger."],
        "answer": 1,
        "explanation": "Sahi jawab hai 'I am hungry.' — 'Having hunger' Hinglish style hai. English mein feelings ke liye 'be' verb use hoti hai, jaise 'I am hungry / thirsty / tired.'"
    },
    {
        "question": "Choose the correct sentence:",
        "options": ["We will discuss about the plan.", "We will discuss on the plan.", "We will discuss the plan.", "We will discuss for the plan."],
        "answer": 2,
        "explanation": "'Discuss' ke baad 'about' ya 'on' nahi lagate — yeh ek bahut common Indian English mistake hai. Seedha bolein: 'discuss the plan.'"
    },
    {
        "question": "Which is correct?",
        "options": ["Please do the needful.", "Please do what is needed.", "Please do the needed.", "Please do needful thing."],
        "answer": 1,
        "explanation": "'Do the needful' ek purana British/Indian phrase hai jo modern English mein nahi use hota. Kehna chahiye 'Please do what is needed' ya 'Please take the necessary action.'"
    },
    {
        "question": "Pick the correct option:",
        "options": ["I am coming from Mumbai.", "I come from Mumbai.", "I have come from Mumbai.", "I was from Mumbai."],
        "answer": 1,
        "explanation": "Jab apna permanent hometown batana ho to 'I come from Mumbai' use karo. 'I am coming' present continuous hai — iska matlab hai abhi aa raha/rahi hoon."
    },
    {
        "question": "Which sentence is correct?",
        "options": ["He is my cousin brother.", "He is my cousin.", "He is my brother cousin.", "He is my cousins brother."],
        "answer": 1,
        "explanation": "English mein 'cousin brother' ya 'cousin sister' nahi hota — sirf 'cousin' bolte hain. 'Brother' ya 'sister' add karna Hinglish influence hai."
    },
    {
        "question": "Choose the correct sentence:",
        "options": ["I have a doubt.", "I have a question.", "I am having doubt.", "I am doubting."],
        "answer": 1,
        "explanation": "Indians often say 'I have a doubt' when they mean 'I have a question.' Agar genuinely kuch suspicious hai tabhi 'doubt' use hota hai. Warna 'I have a question' bolein."
    },
    {
        "question": "Which is the correct way to say this?",
        "options": ["She gave me an advice.", "She gave me advice.", "She gave me advices.", "She gave me a advice."],
        "answer": 1,
        "explanation": "'Advice' ek uncountable noun hai — uske saath 'an' ya plural 's' nahi lagate. Sahi hai: 'She gave me advice' ya 'She gave me a piece of advice.'"
    },
    {
        "question": "Pick the correct option:",
        "options": ["Kindly revert back to me.", "Kindly revert to me.", "Kindly reply back to me.", "Kindly give reply."],
        "answer": 1,
        "explanation": "'Revert' ka matlab already 'to go back' hai — isliye 'revert back' redundant hai. Aur emails mein 'revert' ka use professional nahi lagta; 'reply' ya 'respond' better hai."
    },
    {
        "question": "Which sentence is correct?",
        "options": ["I am not understanding.", "I don't understand.", "I am not understand.", "I not understand."],
        "answer": 1,
        "explanation": "'Understand' ek stative verb hai — isko continuous tense (-ing) mein use nahi karte. Sahi hai: 'I don't understand' ya 'I didn't understand.'"
    },
    {
        "question": "Choose the correct sentence:",
        "options": ["I will be there by evening, isn't it?", "I will be there by evening, won't I?", "I will be there by evening, right?", "I will be there by evening, no?"],
        "answer": 2,
        "explanation": "'Isn't it' as a universal question tag (jo Indians bahut use karte hain) grammatically galat hai. 'Won't I' correct tag hai. Lekin casual conversation mein 'right?' bhi perfectly acceptable hai."
    },
]


# ---------------------------------------------------------------------------
# Routes
# ---------------------------------------------------------------------------

@app.route("/")
def landing():
    """Serve the marketing landing page."""
    return render_template("landing.html")


@app.route("/app")
def index():
    """Serve the main single-page app."""
    return render_template("index.html")


@app.route("/debug")
def debug():
    """Shows whether required API keys are loaded (values are never exposed)."""
    anthropic_key = os.getenv("ANTHROPIC_API_KEY")
    openai_key    = os.getenv("OPENAI_API_KEY")
    return jsonify({
        "ANTHROPIC_API_KEY": "set" if anthropic_key else "MISSING",
        "OPENAI_API_KEY":    "set" if openai_key    else "MISSING",
    })


@app.route("/api/transcribe", methods=["POST"])
def transcribe():
    """
    Receive an audio blob from the browser, send it to OpenAI Whisper,
    and return the transcript text.
    """
    # Outer try/except catches anything — even unexpected errors before the
    # inner try — and guarantees a JSON response with the real error text.
    try:
        if "audio" not in request.files:
            logging.warning("transcribe: no audio field in request.files")
            sys.stdout.flush()
            return jsonify({"error": "No audio file received"}), 400

        audio_file = request.files["audio"]
        audio_bytes = audio_file.read()
        mime = audio_file.mimetype or "audio/webm"
        logging.info("transcribe: received audio — size=%d bytes, mimetype=%s", len(audio_bytes), mime)
        sys.stdout.flush()

        if len(audio_bytes) == 0:
            print("ERROR transcribe: audio file is empty (0 bytes)", flush=True)
            return jsonify({"error": "Audio file is empty — recording may not have captured anything"}), 400

        # Map MIME type → file extension so Whisper knows the format.
        # Safari sends audio/mp4; Chrome sends audio/webm.
        ext_map = {
            "audio/mp4":   "mp4",
            "audio/webm":  "webm",
            "audio/ogg":   "ogg",
            "audio/wav":   "wav",
            "audio/x-m4a": "m4a",
        }
        base_mime = mime.split(";")[0].strip()  # strip codec params
        ext = ext_map.get(base_mime, "webm")
        filename = f"recording.{ext}"

        # OpenAI SDK doesn't accept Flask's FileStorage directly — wrap as a
        # (filename, bytes, mimetype) tuple so the SDK can handle it correctly.
        audio_tuple = (filename, audio_bytes, base_mime)
        logging.info("transcribe: sending %d bytes to Whisper API as %s", len(audio_bytes), filename)
        sys.stdout.flush()

        response = get_openai().audio.transcriptions.create(
            model="whisper-1",
            file=audio_tuple,
            language="en",
        )
        logging.info("transcribe: Whisper returned transcript of %d chars", len(response.text))
        sys.stdout.flush()
        return jsonify({"transcript": response.text})

    except Exception as e:
        tb = traceback.format_exc()
        # Print to both stdout and stderr so Railway captures it regardless
        # of which stream gunicorn forwards.
        print(f"ERROR transcribe: {e}\n{tb}", flush=True)
        print(f"ERROR transcribe: {e}\n{tb}", file=sys.stderr, flush=True)
        return jsonify({"error": str(e), "traceback": tb}), 500


@app.route("/api/feedback", methods=["POST"])
def feedback():
    """
    Receive a transcript + optional scenario context, send to Claude,
    and return structured feedback in Hinglish.
    """
    data = request.get_json()
    transcript = data.get("transcript", "").strip()
    scenario = data.get("scenario", "")  # optional scenario prompt

    if not transcript:
        return jsonify({"error": "No transcript provided"}), 400

    scenario_line = f"\nContext / Speaking scenario: {scenario}" if scenario else ""

    prompt = f"""You are English Guru, a friendly English speaking coach for Indian learners.
A student has spoken the following in English:{scenario_line}

--- TRANSCRIPT START ---
{transcript}
--- TRANSCRIPT END ---

Give feedback EXACTLY in this JSON format (no extra text outside JSON):
{{
  "grammar_mistakes": [
    {{"mistake": "exact wrong phrase", "correction": "corrected version", "explanation": "short Hinglish explanation"}}
  ],
  "vocabulary_suggestions": [
    {{"original": "word used", "better": "better word/phrase", "reason": "why it sounds better"}}
  ],
  "confidence_score": <number 1-10>,
  "better_sentence": {{
    "original": "one sentence from transcript that could be improved",
    "improved": "how it should be said",
    "tip": "short tip in Hinglish"
  }},
  "encouragement": "2-3 sentences of encouragement in Hinglish mixing Hindi and English naturally"
}}

Rules:
- grammar_mistakes: list up to 4 real mistakes. If none, return empty list.
- vocabulary_suggestions: list up to 3 suggestions. If none, return empty list.
- confidence_score: 1 (very hesitant) to 10 (fluent & confident). Be fair but encouraging.
- encouragement: warm, motivating, in Hinglish (mix of Hindi words + English). Like a dost talking.
- Keep all text concise and friendly.
"""

    logging.info("feedback: sending transcript (%d chars) to Claude", len(transcript))
    try:
        message = get_claude().messages.create(
            model="claude-sonnet-4-6",
            max_tokens=1024,
            messages=[{"role": "user", "content": prompt}],
        )
        raw = message.content[0].text.strip()
        logging.info("feedback: Claude responded (%d chars)", len(raw))

        # Strip markdown code fences if Claude wraps in them
        if raw.startswith("```"):
            raw = raw.split("```")[1]
            if raw.startswith("json"):
                raw = raw[4:]
        raw = raw.strip()

        feedback_data = json.loads(raw)
        return jsonify(feedback_data)
    except json.JSONDecodeError:
        logging.error("feedback: JSON parse failed — raw response: %s", raw)
        return jsonify({"error": "Claude returned unexpected format", "raw": raw}), 500
    except Exception as e:
        logging.error("feedback: Claude API error — %s\n%s", str(e), traceback.format_exc())
        return jsonify({"error": str(e), "detail": traceback.format_exc()}), 500


@app.route("/api/daily-prompts")
def daily_prompts():
    """Return today's 5 speaking scenario prompts."""
    return jsonify(get_daily_prompts())


@app.route("/api/quiz")
def quiz():
    """Return the quiz questions (shuffled)."""
    questions = QUIZ_QUESTIONS.copy()
    random.shuffle(questions)
    return jsonify(questions)


if __name__ == "__main__":
    app.run(debug=True, port=5000)
