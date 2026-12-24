import express from "express";
import { deviceAuth } from "../middleware/deviceAuth.js";
import {
  transcribeAudio,
  synthesizeSpeech,
  GroqRateLimitError,
  GroqApiError,
} from "../services/groqService.js";
import { routeCommand } from "../services/commandRouter.js";

const router = express.Router();

const rawWavParser = express.raw({
  type: "audio/wav",
  limit: "2mb",
});

/**
 * Public healthcheck endpoint.
 */
router.get("/health", (_req, res) => {
  res.json({
    ok: true,
    service: "desk-bot-voice-gateway",
    timestamp: new Date().toISOString(),
  });
});

/**
 * Protected text-only command test endpoint (skips STT and TTS).
 */
router.get("/test-command", deviceAuth, async (req, res) => {
  const query = typeof req.query.q === "string" ? req.query.q.trim() : "";
  if (!query) {
    return res.status(400).json({
      ok: false,
      error: "Missing query parameter 'q'",
    });
  }

  const startMs = performance.now();
  const replyText = await routeCommand(query);
  const upstreamMs = Math.round(performance.now() - startMs);

  console.log(
    `[test-command] query="${query}" reply="${replyText}" chars=${replyText.length} upstreamMs=${upstreamMs}`
  );

  return res.json({
    query,
    replyText,
    charCount: replyText.length,
  });
});

/**
 * Protected ESP32-S3 voice command endpoint.
 * Accepts raw 16kHz 16-bit mono PCM WAV audio and returns spoken WAV audio.
 */
router.post("/voice-command", deviceAuth, rawWavParser, async (req, res) => {
  const totalStart = performance.now();
  const audioBuffer = req.body;

  if (!Buffer.isBuffer(audioBuffer) || audioBuffer.length < 100) {
    return res.status(400).json({
      ok: false,
      error: "Missing or empty WAV audio buffer (minimum 100 bytes required)",
    });
  }

  try {
    const sttStart = performance.now();
    const transcript = await transcribeAudio(audioBuffer);
    const sttMs = Math.round(performance.now() - sttStart);

    const upstreamStart = performance.now();
    const replyText = await routeCommand(transcript);
    const upstreamMs = Math.round(performance.now() - upstreamStart);

    const ttsStart = performance.now();
    const replyWav = await synthesizeSpeech(replyText);
    const ttsMs = Math.round(performance.now() - ttsStart);

    const totalMs = Math.round(performance.now() - totalStart);

    console.log(
      `[voice-command] sttMs=${sttMs} upstreamMs=${upstreamMs} ttsMs=${ttsMs} totalMs=${totalMs} | transcript="${transcript}" | reply="${replyText}"`
    );

    res.setHeader("Content-Type", "audio/wav");
    res.setHeader("Content-Length", replyWav.length);
    return res.status(200).send(replyWav);
  } catch (err) {
    if (err instanceof GroqRateLimitError) {
      return res.status(429).json({
        ok: false,
        error: err.message,
        model: err.model,
      });
    }

    if (err instanceof GroqApiError) {
      console.error(`[Groq Error] model=${err.model} status=${err.status}: ${err.message}`);
      return res.status(502).json({
        ok: false,
        error: err.message,
      });
    }

    console.error("[voice-command Error]", err);
    return res.status(500).json({
      ok: false,
      error: "Internal server error processing voice command",
    });
  }
});

export default router;
