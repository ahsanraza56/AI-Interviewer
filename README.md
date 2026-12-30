# InterviewAI

AI-powered resume analyzer and live video mock interviewer built with Next.js 15, TypeScript, Tailwind CSS, Supabase, Three.js, Groq, and Gemini Live.

## Launch Demo

[Watch the InterviewAI Launch Video](brag-output/brag.mp4)

<video src="brag-output/brag.mp4" controls width="100%"></video>

## Features

- **Authentication & Dashboard:** Email/password sign-up and login with Supabase Auth, plus a candidate dashboard tracking past interviews and scores.
- **Resume Analysis (`/setup`):** Upload a PDF resume and target role to receive an instant 0–100 fit score, matched/missing skills, and 6 tailored interview questions.
- **Live Video Interview Room (`/interview/[id]`):** Split-screen video call with an audio-reactive 3D GLB interviewer (`passport photo.glb`), live captions, webcam/mic streaming, and automatic silence progression.
- **Shareable Scorecard (`/results/[id]`):** Composite score (35% Resume + 65% Interview Knowledge), topic-by-topic breakdown of resume claims vs. live answers, key concepts expected, and a public shareable link.

## Getting Started

1. Copy `.env.local.example` to `.env.local` and fill in your Supabase, Gemini, and Groq API keys.
2. Run `supabase/schema.sql` in your Supabase SQL Editor to create the `interviews` table, RLS policies, and `resumes` storage bucket.
3. Install dependencies and start the development server:

```bash
npm install
npm run dev
```

Open [http://localhost:3000](http://localhost:3000) in your browser.
