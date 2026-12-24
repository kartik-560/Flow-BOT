# Desk Bot Voice Gateway ("Hey Flow")

Standalone, production-ready Node.js 20+ voice gateway backend for the ESP32-S3 **"Hey Flow"** desk bot.  
It receives raw 16kHz 16-bit mono PCM WAV audio from the ESP32-S3, transcribes it via Groq Whisper (`whisper-large-v3-turbo`), queries the upstream SaafAI (`Daily-Dash-Backend-Development`) API using IST (`Asia/Kolkata`) dates, builds a concise spoken reply under 195 characters, and synthesizes a WAV response via Groq Orpheus TTS (`canopylabs/orpheus-v1-english`).

## Tech Stack

- **Runtime:** Node.js 20+ (ES Modules, native `fetch`, `FormData`, `Blob`, `AbortSignal.timeout()`)
- **Server:** Express.js + `dotenv`
- **STT:** Groq `whisper-large-v3-turbo`
- **TTS:** Groq `canopylabs/orpheus-v1-english` (voices: `autumn`, `diana`, `hannah`, `austin`, `daniel`, `troy`)

## Project Structure

```text
├── src/
│   ├── index.js                  # Env validation, Express bootstrap, listens on 0.0.0.0:PORT
│   ├── middleware/
│   │   └── deviceAuth.js         # Constant-time validation of x-device-key header
│   ├── routes/
│   │   └── voiceRoutes.js        # /api/health, /api/test-command, /api/voice-command
│   └── services/
│       ├── groqService.js        # Groq Whisper STT & Orpheus TTS clients
│       ├── saafApiService.js     # SaafAI HTTP GET client (IST dates, 8s timeout)
│       └── commandRouter.js      # Intent matching + <195-char spoken response builder
├── .env.example
├── package.json
└── README.md
```

## Setup

1. Install dependencies:
   ```powershell
   npm install
   ```

2. Create `.env` from `.env.example` and fill in your credentials:
   ```powershell
   Copy-Item .env.example .env
   ```

   | Variable | Description |
   | --- | --- |
   | `PORT` | Port to listen on (default `5050`) |
   | `DEVICE_API_KEY` | Shared secret sent by ESP32-S3 in `x-device-key` header |
   | `GROQ_API_KEY` | Groq API key for STT and TTS |
   | `GROQ_TTS_VOICE` | Orpheus English voice (`autumn`, `diana`, `hannah`, `austin`, `daniel`, `troy`) |
   | `BACKEND_BASE_URL` | Base URL of SaafAI API (no trailing slash) |
   | `BACKEND_API_TOKEN` | JWT Bearer token for a `role_id: 2` Company Admin |
   | `BACKEND_COMPANY_ID` | Target tenant/company ID |

3. Start the server:
   ```powershell
   npm start
   ```

## Endpoints

- `GET /api/health` *(public)* — Returns `{ ok: true, service: "desk-bot-voice-gateway", timestamp }`.
- `GET /api/test-command?q=<text>` *(requires `x-device-key`)* — Runs `q` through `commandRouter` without calling Groq STT/TTS. Returns `{ query, replyText, charCount }`.
- `POST /api/voice-command` *(requires `x-device-key`)* — Accepts `Content-Type: audio/wav` raw binary body (up to 2MB, >= 100 bytes) and returns `audio/wav` spoken audio.

## Testing with PowerShell & curl

### 1. Health Check (`GET /api/health`)

**PowerShell:**
```powershell
Invoke-RestMethod -Uri "http://localhost:5050/api/health" -Method Get
```

**curl:**
```bash
curl -s http://localhost:5050/api/health
```

### 2. Text Command Test (`GET /api/test-command`)

Verifies intent routing and upstream SaafAI API calls without spending Groq STT/TTS quota:

**PowerShell:**
```powershell
$headers = @{ "x-device-key" = "YOUR_DEVICE_API_KEY" }
Invoke-RestMethod -Uri "http://localhost:5050/api/test-command?q=what%20is%20today%27s%20average%20score" -Method Get -Headers $headers
```

**curl:**
```bash
curl -s -G "http://localhost:5050/api/test-command" \
  -H "x-device-key: YOUR_DEVICE_API_KEY" \
  --data-urlencode "q=not cleaned washrooms today"
```

### 3. Full Voice Pipeline (`POST /api/voice-command`)

Sends a 16kHz 16-bit mono WAV file (`sample.wav`) and saves the spoken response to `reply.wav`:

**PowerShell:**
```powershell
$headers = @{ "x-device-key" = "YOUR_DEVICE_API_KEY" }
Invoke-WebRequest -Uri "http://localhost:5050/api/voice-command" `
  -Method Post `
  -Headers $headers `
  -ContentType "audio/wav" `
  -InFile ".\sample.wav" `
  -OutFile ".\reply.wav"
```

**curl:**
```bash
curl -s -X POST "http://localhost:5050/api/voice-command" \
  -H "x-device-key: YOUR_DEVICE_API_KEY" \
  -H "Content-Type: audio/wav" \
  --data-binary "@sample.wav" \
  --output reply.wav
```
