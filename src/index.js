import "dotenv/config";
import express from "express";
import voiceRoutes from "./routes/voiceRoutes.js";
import { VALID_ORPHEUS_VOICES } from "./services/groqService.js";

const REQUIRED_ENV_VARS = [
  "DEVICE_API_KEY",
  "GROQ_API_KEY",
  "BACKEND_BASE_URL",
  "BACKEND_API_TOKEN",
  "BACKEND_COMPANY_ID",
];

function validateEnvironment() {
  const missing = REQUIRED_ENV_VARS.filter(
    (name) => !process.env[name] || process.env[name].trim() === ""
  );

  if (missing.length > 0) {
    console.error(
      `[Startup Error] Missing required environment variables: ${missing.join(", ")}`
    );
    process.exit(1);
  }

  // Normalize BACKEND_BASE_URL (strip trailing slashes)
  process.env.BACKEND_BASE_URL = process.env.BACKEND_BASE_URL.trim().replace(
    /\/+$/,
    ""
  );

  const voice = (process.env.GROQ_TTS_VOICE || "troy").trim().toLowerCase();
  if (!VALID_ORPHEUS_VOICES.has(voice)) {
    console.error(
      `[Startup Error] Invalid GROQ_TTS_VOICE="${process.env.GROQ_TTS_VOICE}". Valid voices: ${[
        ...VALID_ORPHEUS_VOICES,
      ].join(", ")}`
    );
    process.exit(1);
  }
  process.env.GROQ_TTS_VOICE = voice;

  const port = Number(process.env.PORT || 5050);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    console.error(`[Startup Error] Invalid PORT="${process.env.PORT}"`);
    process.exit(1);
  }

  return port;
}

const PORT = validateEnvironment();

const app = express();
app.disable("x-powered-by");

// Log every incoming HTTP request and its response status/duration
app.use((req, res, next) => {
  const startMs = performance.now();
  const timestamp = new Date().toISOString();
  const clientIp = req.ip || req.socket?.remoteAddress || "unknown";
  const deviceId = req.get("x-device-id");
  const contentLength = req.get("content-length");
  const userAgent = req.get("user-agent");

  const meta = [
    `from=${clientIp}`,
    deviceId ? `device=${deviceId}` : null,
    contentLength ? `bytes=${contentLength}` : null,
    userAgent ? `ua="${userAgent}"` : null,
  ]
    .filter(Boolean)
    .join(" ");

  console.log(`[${timestamp}] --> ${req.method} ${req.originalUrl} (${meta})`);

  res.on("finish", () => {
    const durationMs = Math.round(performance.now() - startMs);
    console.log(
      `[${new Date().toISOString()}] <-- ${req.method} ${req.originalUrl} ${res.statusCode} (${durationMs}ms)`
    );
  });

  next();
});

app.use("/api", voiceRoutes);

// Handle Express payload / raw body errors cleanly
app.use((err, _req, res, _next) => {
  if (err?.type === "entity.too.large") {
    return res.status(413).json({
      ok: false,
      error: "Audio payload exceeds 2MB limit",
    });
  }
  console.error("[Express Error]", err);
  return res.status(500).json({
    ok: false,
    error: "Internal server error",
  });
});

app.listen(PORT, "0.0.0.0", () => {
  console.log(
    `[desk-bot-voice-gateway] Listening on http://0.0.0.0:${PORT} (voice=${process.env.GROQ_TTS_VOICE})`
  );
});
