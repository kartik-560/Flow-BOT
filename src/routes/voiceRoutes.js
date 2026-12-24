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

const deviceLogJsonParser = express.json({ limit: "64kb" });
const deviceLogTextParser = express.text({ type: "text/plain", limit: "64kb" });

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

/**
 * Protected endpoint for ESP32-S3 to stream/post device-side logs to the server console.
 * Accepts JSON ({ level, tag, message, ... } or { logs: [...] } or [...]) or text/plain.
 */
router.post(
  "/device-logs",
  deviceAuth,
  deviceLogJsonParser,
  deviceLogTextParser,
  (req, res) => {
    const deviceId =
      req.get("x-device-id") || req.ip || req.socket?.remoteAddress || "esp32";
    const ts = new Date().toISOString();

    if (typeof req.body === "string") {
      const lines = req.body
        .split(/\r?\n/)
        .map((l) => l.trim())
        .filter(Boolean);
      if (lines.length === 0) {
        return res.status(400).json({ ok: false, error: "Empty log payload" });
      }
      for (const line of lines) {
        console.log(`[${ts}] [DEVICE ${deviceId}] ${line}`);
      }
      return res.status(200).json({ ok: true, received: lines.length });
    }

    const entries = Array.isArray(req.body)
      ? req.body
      : Array.isArray(req.body?.logs)
        ? req.body.logs
        : req.body && typeof req.body === "object"
          ? [req.body]
          : [];

    if (entries.length === 0) {
      return res.status(400).json({ ok: false, error: "Empty or invalid log payload" });
    }

    for (const entry of entries) {
      if (typeof entry === "string") {
        console.log(`[${ts}] [DEVICE ${deviceId}] ${entry}`);
        continue;
      }
      const level = String(entry?.level || "INFO").toUpperCase();
      const tag = entry?.tag ? `[${entry.tag}] ` : "";
      const message = entry?.message ?? entry?.msg ?? JSON.stringify(entry);
      const { level: _l, tag: _t, message: _m, msg: _msg, ...rest } = entry || {};
      const extra = Object.keys(rest).length > 0 ? ` ${JSON.stringify(rest)}` : "";
      const logFn = level === "ERROR" || level === "ERR" ? console.error : console.log;
      logFn(`[${ts}] [DEVICE ${deviceId}] [${level}] ${tag}${message}${extra}`);
    }

    return res.status(200).json({ ok: true, received: entries.length });
  }
);

export default router;
