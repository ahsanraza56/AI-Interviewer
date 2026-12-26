import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import SignOutButton from "@/components/SignOutButton";
import {
  Award,
  Briefcase,
  Calendar,
  ExternalLink,
  FileText,
  Plus,
  Sparkles,
} from "lucide-react";

interface InterviewRow {
  id: string;
  candidate_name: string;
  target_role: string;
  resume_score: number | null;
  interview_score: number | null;
  created_at: string;
}

export default async function DashboardPage() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    redirect("/");
  }

  const { data: interviews, error } = await supabase
    .from("interviews")
    .select(
      "id, candidate_name, target_role, resume_score, interview_score, created_at"
    )
    .eq("user_id", user.id)
    .order("created_at", { ascending: false });

  const rows: InterviewRow[] = interviews ?? [];

  const resumeScores = rows
    .map((r) => r.resume_score)
    .filter((s): s is number => typeof s === "number");
  const interviewScores = rows
    .map((r) => r.interview_score)
    .filter((s): s is number => typeof s === "number");

  const avgResume =
    resumeScores.length > 0
      ? Math.round(
          resumeScores.reduce((sum, s) => sum + s, 0) / resumeScores.length
        )
      : null;

  const avgInterview =
    interviewScores.length > 0
      ? Math.round(
          interviewScores.reduce((sum, s) => sum + s, 0) /
            interviewScores.length
        )
      : null;

  return (
    <div className="min-h-screen bg-slate-950">
      <header className="border-b border-slate-800/80 bg-slate-900/50 backdrop-blur">
        <div className="mx-auto flex max-w-6xl items-center justify-between px-6 py-4">
          <Link href="/dashboard" className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-indigo-600 font-bold text-white">
              AI
            </div>
            <span className="text-lg font-semibold tracking-tight text-white">
              InterviewAI
            </span>
          </Link>

          <div className="flex items-center gap-3">
            <span className="hidden text-sm text-slate-400 sm:inline">
              {user.email}
            </span>
            <SignOutButton />
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-6xl px-6 py-10">
        <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
          <div>
            <h1 className="text-2xl font-bold tracking-tight text-white sm:text-3xl">
              Candidate Dashboard
            </h1>
            <p className="mt-1 text-sm text-slate-400">
              Track your resume analyses, mock interview scores, and past
              sessions.
            </p>
          </div>

          <Link
            href="/setup"
            className="inline-flex items-center justify-center gap-2 rounded-xl bg-indigo-600 px-5 py-3 text-sm font-semibold text-white shadow-lg shadow-indigo-600/20 transition-colors hover:bg-indigo-500"
          >
            <Plus className="h-4 w-4" />
            Start New Interview
          </Link>
        </div>

        <div className="mt-8 grid gap-4 sm:grid-cols-3">
          <div className="rounded-2xl border border-slate-800 bg-slate-900/60 p-5">
            <div className="flex items-center justify-between text-slate-400">
              <span className="text-sm font-medium">Total Interviews</span>
              <Briefcase className="h-4 w-4 text-indigo-400" />
            </div>
            <p className="mt-2 text-3xl font-bold text-white">{rows.length}</p>
          </div>

          <div className="rounded-2xl border border-slate-800 bg-slate-900/60 p-5">
            <div className="flex items-center justify-between text-slate-400">
              <span className="text-sm font-medium">Avg. Resume Score</span>
              <FileText className="h-4 w-4 text-emerald-400" />
            </div>
            <p className="mt-2 text-3xl font-bold text-white">
              {avgResume !== null ? `${avgResume}/100` : "—"}
            </p>
          </div>

          <div className="rounded-2xl border border-slate-800 bg-slate-900/60 p-5">
            <div className="flex items-center justify-between text-slate-400">
              <span className="text-sm font-medium">Avg. Interview Score</span>
              <Award className="h-4 w-4 text-amber-400" />
            </div>
            <p className="mt-2 text-3xl font-bold text-white">
              {avgInterview !== null ? `${avgInterview}/100` : "—"}
            </p>
          </div>
        </div>

        {error && (
          <div className="mt-6 rounded-xl border border-rose-500/30 bg-rose-500/10 p-4 text-sm text-rose-300">
            Could not load interviews: {error.message}
          </div>
        )}

        <section className="mt-10">
          <h2 className="text-lg font-semibold text-white">Past Interviews</h2>

          {rows.length === 0 ? (
            <div className="mt-4 flex flex-col items-center justify-center rounded-2xl border border-dashed border-slate-800 bg-slate-900/30 px-6 py-16 text-center">
              <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-indigo-500/10 text-indigo-400">
                <Sparkles className="h-6 w-6" />
              </div>
              <h3 className="mt-4 text-base font-semibold text-white">
                No interviews yet
              </h3>
              <p className="mt-1 max-w-sm text-sm text-slate-400">
                Upload your resume and select a target role to receive tailored
                questions and start your first AI video interview.
              </p>
              <Link
                href="/setup"
                className="mt-6 inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-indigo-500"
              >
                <Plus className="h-4 w-4" />
                Start New Interview
              </Link>
            </div>
          ) : (
            <div className="mt-4 grid gap-4 md:grid-cols-2">
              {rows.map((item) => (
                <div
                  key={item.id}
                  className="flex flex-col justify-between rounded-2xl border border-slate-800 bg-slate-900/70 p-5 transition-colors hover:border-slate-700"
                >
                  <div>
                    <div className="flex items-start justify-between gap-4">
                      <div>
                        <h3 className="text-base font-semibold text-white">
                          {item.target_role}
                        </h3>
                        <p className="mt-0.5 text-sm text-slate-400">
                          {item.candidate_name}
                        </p>
                      </div>
                      <span className="inline-flex items-center gap-1.5 rounded-lg border border-slate-800 bg-slate-950 px-2.5 py-1 text-xs text-slate-400">
                        <Calendar className="h-3.5 w-3.5" />
                        {new Date(item.created_at).toLocaleDateString()}
                      </span>
                    </div>

                    <div className="mt-5 grid grid-cols-2 gap-3">
                      <div className="rounded-xl border border-slate-800/80 bg-slate-950/70 p-3">
                        <span className="text-xs text-slate-400">
                          Resume Score
                        </span>
                        <p className="mt-1 text-lg font-bold text-emerald-400">
                          {item.resume_score !== null
                            ? `${item.resume_score}/100`
                            : "Pending"}
                        </p>
                      </div>
                      <div className="rounded-xl border border-slate-800/80 bg-slate-950/70 p-3">
                        <span className="text-xs text-slate-400">
                          Interview Score
                        </span>
                        <p className="mt-1 text-lg font-bold text-indigo-400">
                          {item.interview_score !== null
                            ? `${item.interview_score}/100`
                            : "Not completed"}
                        </p>
                      </div>
                    </div>
                  </div>

                  <div className="mt-5 flex justify-end">
                    <Link
                      href={
                        item.interview_score !== null
                          ? `/results/${item.id}`
                          : `/interview/${item.id}`
                      }
                      className="inline-flex items-center gap-1.5 text-sm font-medium text-indigo-400 transition-colors hover:text-indigo-300"
                    >
                      {item.interview_score !== null
                        ? "View Report"
                        : "Enter Interview"}
                      <ExternalLink className="h-3.5 w-3.5" />
                    </Link>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      </main>
    </div>
  );
}
