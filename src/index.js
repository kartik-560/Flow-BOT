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

  if (!req.get("x-keep-alive")) {
    resetInactivityTimer();
  }

  next();
});

// Root health alias for Render health checks
app.get("/health", (_req, res) => {
  res.json({
    ok: true,
    service: "desk-bot-voice-gateway",
    timestamp: new Date().toISOString(),
  });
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

const KEEP_ALIVE_INACTIVITY_MS =
  Number(process.env.KEEP_ALIVE_INTERVAL_MS) || 14 * 60 * 1000;
const keepAliveBaseUrl = (
  process.env.RENDER_EXTERNAL_URL ||
  process.env.KEEP_ALIVE_URL ||
  ""
)
  .trim()
  .replace(/\/+$/, "");

let inactivityTimer = null;

function resetInactivityTimer() {
  if (!keepAliveBaseUrl) return;
  if (inactivityTimer) clearTimeout(inactivityTimer);

  inactivityTimer = setTimeout(async () => {
    const targetUrl = `${keepAliveBaseUrl}/api/health`;
    try {
      console.log(
        `[keep-alive] 14m inactivity reached, pinging ${targetUrl}`
      );
      const res = await fetch(targetUrl, {
        method: "GET",
        headers: { "x-keep-alive": "1" },
        signal: AbortSignal.timeout(10000),
      });
      console.log(`[keep-alive] Self-ping status=${res.status}`);
    } catch (err) {
      console.error("[keep-alive] Self-ping failed:", err?.message || err);
    } finally {
      resetInactivityTimer();
    }
  }, KEEP_ALIVE_INACTIVITY_MS);

  inactivityTimer.unref();
}

app.listen(PORT, "0.0.0.0", () => {
  console.log(
    `[desk-bot-voice-gateway] Listening on http://0.0.0.0:${PORT} (voice=${process.env.GROQ_TTS_VOICE})`
  );
  if (keepAliveBaseUrl) {
    console.log(
      `[keep-alive] Enabled: will ping ${keepAliveBaseUrl}/api/health after ${Math.round(
        KEEP_ALIVE_INACTIVITY_MS / 60000
      )}m of inactivity`
    );
    resetInactivityTimer();
  } else {
    console.log(
      "[keep-alive] Disabled locally (set RENDER_EXTERNAL_URL or KEEP_ALIVE_URL to enable)"
    );
  }
});
