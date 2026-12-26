# Project Rules: AI 2D Photo Video Interviewer
- **Stack:** Next.js 15 (App Router, TypeScript, Tailwind CSS) — single-tier app deployed on Vercel Hobby (no separate Python backend).
- **Auth & DB:** Supabase (`@supabase/ssr`, `@supabase/supabase-js`).
- **2D Talking Avatar (Method A):** Always render `/public/interviewer.jpg` on an HTML5 `<canvas>` animated via `@mediapipe/tasks-vision` (`FaceLandmarker` WASM) + Web Audio API `AnalyserNode` real-time jaw/lower-lip mesh warp. Never ask users to upload an avatar.
- **AI Routing:**
  - Resume parsing & final grading -> Groq API (`llama-3.3-70b-versatile`) with JSON mode (fallback to `gemini-3.8-flash`).
  - Live Video/Audio Interview -> Direct browser WebSocket (`v1beta`) to `gemini-3.8-live` using short-lived Ephemeral Tokens minted by `/api/gemini-token`.
- **Audio & Quota Rules:**
  - Always gate/mute outgoing microphone PCM chunks while the avatar's audio is playing so the AI never hears itself.
  - Send candidate webcam frames at 1 JPEG frame every 3 seconds to stay well within free-tier rate limits.