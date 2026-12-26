import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import AuthForm from "@/components/AuthForm";
import {
  CheckCircle2,
  FileText,
  Mail,
  Mic,
  UserCheck,
  Video,
} from "lucide-react";

export default async function HomePage() {
  const isSupabaseConfigured = Boolean(
    process.env.NEXT_PUBLIC_SUPABASE_URL &&
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
  );

  if (isSupabaseConfigured) {
    const supabase = await createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();

    if (user) {
      redirect("/dashboard");
    }
  }

  const highlights = [
    {
      icon: FileText,
      title: "Instant Resume Scoring",
      description:
        "Upload your PDF resume and get an AI fit score, matched & missing skills, and tailored questions.",
    },
    {
      icon: Video,
      title: "2D Talking Avatar Interviewer",
      description:
        "Practice face-to-face with a real-time lip-synced 2D interviewer in a realistic video call.",
    },
    {
      icon: Mic,
      title: "Actionable Performance Report",
      description:
        "Review your full transcript, communication feedback, and overall interview score.",
    },
  ];

  return (
    <div className="relative min-h-screen overflow-hidden bg-slate-950">
      <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_top_left,rgba(99,102,241,0.16),transparent_45%),radial-gradient(circle_at_bottom_right,rgba(16,185,129,0.10),transparent_45%)]" />

      <header className="relative mx-auto flex max-w-6xl items-center justify-between px-6 py-6">
        <div className="flex items-center gap-2.5">
          <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-indigo-600 font-bold text-white shadow-lg shadow-indigo-600/30">
            AI
          </div>
          <span className="text-lg font-semibold tracking-tight text-white">
            InterviewAI
          </span>
        </div>
        <div className="flex items-center gap-4">
          <a
            href="#about"
            className="text-sm font-medium text-slate-300 transition-colors hover:text-white"
          >
            About Us
          </a>
          <span className="rounded-full border border-slate-800 bg-slate-900/80 px-3 py-1 text-xs font-medium text-slate-400">
            2D Photo Video Interviewer
          </span>
        </div>
      </header>

      <main className="relative mx-auto grid max-w-6xl items-center gap-12 px-6 py-12 lg:grid-cols-12 lg:py-20">
        <div className="space-y-8 lg:col-span-7">
          <div className="inline-flex items-center gap-2 rounded-full border border-indigo-500/30 bg-indigo-500/10 px-3.5 py-1.5 text-xs font-medium text-indigo-300">
            <CheckCircle2 className="h-3.5 w-3.5" />
            Tailored to your resume &amp; target role
          </div>

          <div className="space-y-4">
            <h1 className="text-4xl font-bold tracking-tight text-white sm:text-5xl">
              Ace your next interview with a live{" "}
              <span className="bg-gradient-to-r from-indigo-400 to-emerald-400 bg-clip-text text-transparent">
                AI Video Interviewer
              </span>
            </h1>
            <p className="max-w-xl text-base leading-relaxed text-slate-400 sm:text-lg">
              Upload your resume, get instant ATS-style feedback and custom
              questions, and practice in a realistic two-way audio &amp; video
              interview session.
            </p>
          </div>

          <div className="grid gap-4 sm:grid-cols-3">
            {highlights.map((item) => {
              const Icon = item.icon;
              return (
                <div
                  key={item.title}
                  className="rounded-2xl border border-slate-800/80 bg-slate-900/50 p-4"
                >
                  <div className="mb-3 flex h-9 w-9 items-center justify-center rounded-lg bg-indigo-500/10 text-indigo-400">
                    <Icon className="h-4 w-4" />
                  </div>
                  <h3 className="text-sm font-semibold text-white">
                    {item.title}
                  </h3>
                  <p className="mt-1 text-xs leading-relaxed text-slate-400">
                    {item.description}
                  </p>
                </div>
              );
            })}
          </div>
        </div>

        <div className="flex flex-col items-center gap-4 lg:col-span-5 lg:items-end">
          {!isSupabaseConfigured && (
            <div className="w-full max-w-md rounded-xl border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-xs leading-relaxed text-amber-200">
              <strong className="font-semibold">Environment setup required:</strong>{" "}
              Copy <code className="rounded bg-slate-900 px-1 py-0.5">.env.local.example</code>{" "}
              to <code className="rounded bg-slate-900 px-1 py-0.5">.env.local</code>, add your
              required keys, and restart <code className="rounded bg-slate-900 px-1 py-0.5">npm run dev</code>.
            </div>
          )}
          <AuthForm />
        </div>
      </main>

      {/* About Us Section */}
      <section
        id="about"
        className="relative mx-auto max-w-6xl border-t border-slate-800/80 px-6 py-16"
      >
        <div className="grid gap-8 rounded-2xl border border-slate-800 bg-slate-900/60 p-8 md:grid-cols-12 md:items-center">
          <div className="space-y-4 md:col-span-7">
            <div className="inline-flex items-center gap-2 rounded-full border border-indigo-500/30 bg-indigo-500/10 px-3 py-1 text-xs font-medium text-indigo-300">
              <UserCheck className="h-3.5 w-3.5" />
              About Us
            </div>
            <h2 className="text-2xl font-bold tracking-tight text-white">
              Built to make technical interview prep realistic &amp; accessible
            </h2>
            <p className="text-sm leading-relaxed text-slate-400">
              InterviewAI was created by{" "}
              <span className="font-semibold text-slate-200">Ahsan Raza</span>{" "}
              to help engineers and job seekers practice realistic, resume-aware
              mock interviews with instant, actionable feedback and shareable
              scorecards.
            </p>
          </div>

          <div className="space-y-3 rounded-xl border border-slate-800 bg-slate-950/70 p-5 md:col-span-5">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-400">
              Creator &amp; Contact
            </h3>
            <p className="text-base font-semibold text-white">Ahsan Raza</p>
            <div className="space-y-2.5 text-sm">
              <a
                href="mailto:56ahsanraza@gmail.com"
                className="flex items-center gap-2.5 text-slate-300 transition-colors hover:text-indigo-400"
              >
                <Mail className="h-4 w-4 text-indigo-400" />
                56ahsanraza@gmail.com
              </a>
              <a
                href="https://github.com/ahsanraza56"
                target="_blank"
                rel="noopener noreferrer"
                className="flex items-center gap-2.5 text-slate-300 transition-colors hover:text-indigo-400"
              >
                <svg
                  viewBox="0 0 24 24"
                  fill="currentColor"
                  className="h-4 w-4 text-indigo-400"
                  aria-hidden="true"
                >
                  <path d="M12 .5C5.65.5.5 5.65.5 12c0 5.08 3.29 9.39 7.86 10.91.58.11.79-.25.79-.56 0-.28-.01-1.02-.02-2-3.2.7-3.88-1.54-3.88-1.54-.52-1.33-1.28-1.68-1.28-1.68-1.05-.72.08-.7.08-.7 1.16.08 1.77 1.19 1.77 1.19 1.03 1.77 2.71 1.26 3.37.96.1-.75.4-1.26.73-1.55-2.55-.29-5.24-1.28-5.24-5.68 0-1.25.45-2.28 1.19-3.08-.12-.29-.52-1.46.11-3.04 0 0 .97-.31 3.17 1.18a11.02 11.02 0 0 1 5.77 0c2.2-1.49 3.17-1.18 3.17-1.18.63 1.58.23 2.75.11 3.04.74.8 1.19 1.83 1.19 3.08 0 4.41-2.69 5.38-5.25 5.67.41.35.78 1.05.78 2.12 0 1.53-.01 2.77-.01 3.15 0 .31.21.68.8.56A11.51 11.51 0 0 0 23.5 12C23.5 5.65 18.35.5 12 .5Z" />
                </svg>
                github.com/ahsanraza56
              </a>
              <a
                href="https://www.linkedin.com/in/ahsanraza56"
                target="_blank"
                rel="noopener noreferrer"
                className="flex items-center gap-2.5 text-slate-300 transition-colors hover:text-indigo-400"
              >
                <svg
                  viewBox="0 0 24 24"
                  fill="currentColor"
                  className="h-4 w-4 text-indigo-400"
                  aria-hidden="true"
                >
                  <path d="M19 3a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h14m-.5 15.5v-5.3a3.26 3.26 0 0 0-3.26-3.26c-.85 0-1.84.52-2.28 1.3v-1.11h-2.79v8.37h2.79v-4.93c0-.77.62-1.4 1.39-1.4a1.4 1.4 0 0 1 1.4 1.4v4.93h2.75M6.88 8.56a1.68 1.68 0 0 0 1.68-1.68c0-.93-.75-1.69-1.68-1.69a1.69 1.69 0 0 0-1.69 1.69c0 .93.76 1.68 1.69 1.68m1.39 9.94v-8.37H5.5v8.37h2.77Z" />
                </svg>
                linkedin.com/in/ahsanraza56
              </a>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
