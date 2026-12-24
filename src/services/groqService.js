const GROQ_STT_URL = "https://api.groq.com/openai/v1/audio/transcriptions";
const GROQ_TTS_URL = "https://api.groq.com/openai/v1/audio/speech";

export const STT_MODEL = "whisper-large-v3-turbo";
export const TTS_MODEL = "canopylabs/orpheus-v1-english";
export const VALID_ORPHEUS_VOICES = new Set([
  "autumn",
  "diana",
  "hannah",
  "austin",
  "daniel",
  "troy",
]);

const MAX_TTS_CHARS = 195;

export class GroqRateLimitError extends Error {
  constructor(model, message) {
    super(message);
    this.name = "GroqRateLimitError";
    this.status = 429;
    this.model = model;
  }
}

export class GroqApiError extends Error {
  constructor(model, status, message) {
    super(message);
    this.name = "GroqApiError";
    this.status = status;
    this.model = model;
  }
}

/**
 * Transcribes a 16kHz 16-bit mono PCM WAV buffer via Groq Whisper.
 * @param {Buffer} wavBuffer
 * @returns {Promise<string>}
 */
export async function transcribeAudio(wavBuffer) {
  const formData = new FormData();
  const audioBlob = new Blob([wavBuffer], { type: "audio/wav" });
  formData.append("file", audioBlob, "audio.wav");
  formData.append("model", STT_MODEL);
  formData.append("language", "en");
  formData.append("response_format", "json");

  const response = await fetch(GROQ_STT_URL, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${process.env.GROQ_API_KEY}`,
    },
    body: formData,
    signal: AbortSignal.timeout(15000),
  });

  if (response.status === 429) {
    const detail = await response.text().catch(() => "Rate limit exceeded");
    console.error(`[Groq 429] Rate limited on model ${STT_MODEL}: ${detail}`);
    throw new GroqRateLimitError(
      STT_MODEL,
      `Groq STT rate limit exceeded (${STT_MODEL})`
    );
  }

  if (!response.ok) {
    const detail = await response.text().catch(() => "");
    throw new GroqApiError(
      STT_MODEL,
      response.status,
      `Groq STT failed (${response.status}): ${detail}`
    );
  }

  const data = await response.json();
  return typeof data?.text === "string" ? data.text.trim() : "";
}

/**
 * Synthesizes spoken WAV audio from text using Groq Orpheus TTS.
 * Hard-truncates input to 195 characters before calling Groq.
 * @param {string} text
 * @returns {Promise<Buffer>}
 */
export async function synthesizeSpeech(text) {
  const safeInput = String(text ?? "").trim().slice(0, MAX_TTS_CHARS);
  const configuredVoice = (process.env.GROQ_TTS_VOICE || "troy").toLowerCase();
  const voice = VALID_ORPHEUS_VOICES.has(configuredVoice)
    ? configuredVoice
    : "troy";

  const response = await fetch(GROQ_TTS_URL, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${process.env.GROQ_API_KEY}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      model: TTS_MODEL,
      input: safeInput,
      voice,
      response_format: "wav",
    }),
    signal: AbortSignal.timeout(15000),
  });

  if (response.status === 429) {
    const detail = await response.text().catch(() => "Rate limit exceeded");
    console.error(`[Groq 429] Rate limited on model ${TTS_MODEL}: ${detail}`);
    throw new GroqRateLimitError(
      TTS_MODEL,
      `Groq TTS rate limit exceeded (${TTS_MODEL})`
    );
  }

  if (!response.ok) {
    const detail = await response.text().catch(() => "");
    throw new GroqApiError(
      TTS_MODEL,
      response.status,
      `Groq TTS failed (${response.status}): ${detail}`
    );
  }

  const arrayBuffer = await response.arrayBuffer();
  return Buffer.from(arrayBuffer);
}
