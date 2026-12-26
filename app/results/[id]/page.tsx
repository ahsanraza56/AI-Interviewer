import Link from "next/link";
import { notFound } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import CopyShareLinkButton from "@/components/CopyShareLinkButton";
import {
  AlertTriangle,
  ArrowLeft,
  Award,
  CheckCircle2,
  Compass,
  FileText,
  Layers,
  MessageSquare,
} from "lucide-react";

interface KnowledgeItem {
  topic: string;
  question_asked?: string;
  expected_answer_points?: string[];
  resume_claim: string;
  interview_performance: string;
  score: number;
  feedback: string;
}

interface FinalReport {
  composite_score?: number;
  summary?: string;
  knowledge_breakdown?: KnowledgeItem[];
  strengths?: string[];
  red_flags?: string[];
  improvement_plan?: string[];
}

interface TranscriptEntry {
  speaker: "interviewer" | "candidate";
  text: string;
  timestamp?: string;
}

interface ResultsPageProps {
  params: Promise<{ id: string }>;
}

export default async function ResultsPage({ params }: ResultsPageProps) {
  const { id } = await params;

  const supabase = await createClient();
  const { data: interview, error } = await supabase
    .from("interviews")
    .select(
      "id, candidate_name, target_role, resume_score, interview_score, final_report, transcript, is_public, created_at"
    )
    .eq("id", id)
    .single();

  if (error || !interview) {
    notFound();
  }

  const resumeScore =
    typeof interview.resume_score === "number" ? interview.resume_score : 0;
  const interviewScore =
    typeof interview.interview_score === "number"
      ? interview.interview_score
      : 0;

  const report = (interview.final_report ?? {}) as FinalReport;
  const compositeScore =
    typeof report.composite_score === "number"
      ? report.composite_score
      : Math.round(0.35 * resumeScore + 0.65 * interviewScore);

  const breakdown = Array.isArray(report.knowledge_breakdown)
    ? report.knowledge_breakdown
    : [];
  const strengths = Array.isArray(report.strengths) ? report.strengths : [];
  const redFlags = Array.isArray(report.red_flags) ? report.red_flags : [];
  const improvementPlan = Array.isArray(report.improvement_plan)
    ? report.improvement_plan
    : [];
  const transcript = Array.isArray(interview.transcript)
    ? (interview.transcript as TranscriptEntry[])
    : [];

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100">
      <header className="border-b border-slate-800/80 bg-slate-900/50 backdrop-blur">
        <div className="mx-auto flex max-w-6xl items-center justify-between px-6 py-4">
          <Link href="/" className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-indigo-600 font-bold text-white">
              AI
            </div>
            <span className="text-lg font-semibold tracking-tight text-white">
              InterviewAI
            </span>
          </Link>

          <div className="flex items-center gap-3">
            <CopyShareLinkButton />
            <Link
              href="/dashboard"
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-800 bg-slate-900 px-3.5 py-2.5 text-sm font-medium text-slate-300 transition-colors hover:bg-slate-800 hover:text-white"
            >
              <ArrowLeft className="h-4 w-4" />
              Dashboard
            </Link>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-6xl space-y-8 px-6 py-10">
        {/* Header Summary */}
        <section className="rounded-2xl border border-slate-800 bg-slate-900/70 p-6 sm:p-8">
          <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-start">
            <div>
              <span className="inline-flex items-center rounded-full border border-indigo-500/30 bg-indigo-500/10 px-3 py-1 text-xs font-medium text-indigo-300">
                Candidate Scorecard
              </span>
              <h1 className="mt-3 text-2xl font-bold tracking-tight text-white sm:text-3xl">
                {interview.candidate_name}
              </h1>
              <p className="mt-1 text-sm text-slate-400">
                Target Role:{" "}
                <span className="font-medium text-slate-200">
                  {interview.target_role}
                </span>{" "}
                &middot;{" "}
                {new Date(interview.created_at).toLocaleDateString()}
              </p>
            </div>
          </div>

          {report.summary && (
            <p className="mt-5 rounded-xl border border-slate-800 bg-slate-950/70 p-4 text-sm leading-relaxed text-slate-300">
              {report.summary}
            </p>
          )}

          {/* 3 Score Cards */}
          <div className="mt-6 grid gap-4 sm:grid-cols-3">
            <div className="rounded-2xl border border-slate-800 bg-slate-950/80 p-5">
              <div className="flex items-center justify-between text-slate-400">
                <span className="text-xs font-medium uppercase tracking-wider">
                  Resume Score (35%)
                </span>
                <FileText className="h-4 w-4 text-emerald-400" />
              </div>
              <p className="mt-2 text-3xl font-bold text-emerald-400">
                {resumeScore}
                <span className="text-base font-normal text-slate-500">
                  /100
                </span>
              </p>
            </div>

            <div className="rounded-2xl border border-slate-800 bg-slate-950/80 p-5">
              <div className="flex items-center justify-between text-slate-400">
                <span className="text-xs font-medium uppercase tracking-wider">
                  Interview Knowledge (65%)
                </span>
                <MessageSquare className="h-4 w-4 text-indigo-400" />
              </div>
              <p className="mt-2 text-3xl font-bold text-indigo-400">
                {interviewScore}
                <span className="text-base font-normal text-slate-500">
                  /100
                </span>
              </p>
            </div>

            <div className="rounded-2xl border border-indigo-500/30 bg-indigo-950/30 p-5">
              <div className="flex items-center justify-between text-indigo-300">
                <span className="text-xs font-medium uppercase tracking-wider">
                  Composite Score
                </span>
                <Award className="h-4 w-4 text-amber-400" />
              </div>
              <p className="mt-2 text-3xl font-bold text-white">
                {compositeScore}
                <span className="text-base font-normal text-indigo-300">
                  /100
                </span>
              </p>
            </div>
          </div>
        </section>

        {/* Topic-by-Topic Resume vs Interview Breakdown */}
        <section className="space-y-4">
          <div className="flex items-center gap-2">
            <Layers className="h-5 w-5 text-indigo-400" />
            <h2 className="text-lg font-semibold text-white">
              Topic-by-Topic Resume vs. Interview Breakdown
            </h2>
          </div>

          {breakdown.length === 0 ? (
            <div className="rounded-2xl border border-slate-800 bg-slate-900/50 p-6 text-sm text-slate-400">
              No topic breakdown available yet.
            </div>
          ) : (
            <div className="grid gap-4">
              {breakdown.map((item, idx) => (
                <div
                  key={idx}
                  className="rounded-2xl border border-slate-800 bg-slate-900/70 p-5"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 className="text-base font-semibold text-white">
                      {item.topic}
                    </h3>
                    <span className="rounded-full border border-indigo-500/30 bg-indigo-500/10 px-3 py-1 text-xs font-semibold text-indigo-300">
                      Score: {item.score}/100
                    </span>
                  </div>

                  {item.question_asked && (
                    <p className="mt-2 text-sm font-medium text-indigo-200">
                      Question: {item.question_asked}
                    </p>
                  )}

                  <div className="mt-4 grid gap-4 md:grid-cols-2">
                    <div className="rounded-xl border border-slate-800/80 bg-slate-950/70 p-3.5">
                      <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                        Resume Claim
                      </span>
                      <p className="mt-1 text-sm text-slate-200">
                        {item.resume_claim}
                      </p>
                    </div>
                    <div className="rounded-xl border border-slate-800/80 bg-slate-950/70 p-3.5">
                      <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                        Interview Performance
                      </span>
                      <p className="mt-1 text-sm text-slate-200">
                        {item.interview_performance}
                      </p>
                    </div>
                  </div>

                  {Array.isArray(item.expected_answer_points) &&
                    item.expected_answer_points.length > 0 && (
                      <div className="mt-4 rounded-xl border border-emerald-500/20 bg-emerald-950/20 p-3.5">
                        <span className="text-[11px] font-semibold uppercase tracking-wider text-emerald-400">
                          What You Must Cover (Expected Key Points)
                        </span>
                        <ul className="mt-1.5 space-y-1 text-sm text-slate-200">
                          {item.expected_answer_points.map((pt, pIdx) => (
                            <li key={pIdx} className="flex gap-2">
                              <span className="text-emerald-400">&bull;</span>
                              <span>{pt}</span>
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}

                  {item.feedback && (
                    <p className="mt-3 text-sm leading-relaxed text-slate-300">
                      <span className="font-medium text-slate-200">
                        In-Depth Feedback:
                      </span>{" "}
                      {item.feedback}
                    </p>
                  )}
                </div>
              ))}
            </div>
          )}
        </section>

        {/* Strengths, Red Flags, Improvement Plan */}
        <section className="grid gap-6 md:grid-cols-3">
          <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-5">
            <div className="flex items-center gap-2 text-emerald-400">
              <CheckCircle2 className="h-4 w-4" />
              <h2 className="text-sm font-semibold uppercase tracking-wider">
                Strengths
              </h2>
            </div>
            <ul className="mt-4 space-y-2.5 text-sm text-slate-300">
              {strengths.length > 0 ? (
                strengths.map((s, i) => (
                  <li key={i} className="flex gap-2">
                    <span className="text-emerald-400">&bull;</span>
                    <span>{s}</span>
                  </li>
                ))
              ) : (
                <li className="text-slate-500">None recorded.</li>
              )}
            </ul>
          </div>

          <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-5">
            <div className="flex items-center gap-2 text-rose-400">
              <AlertTriangle className="h-4 w-4" />
              <h2 className="text-sm font-semibold uppercase tracking-wider">
                Red Flags
              </h2>
            </div>
            <ul className="mt-4 space-y-2.5 text-sm text-slate-300">
              {redFlags.length > 0 ? (
                redFlags.map((r, i) => (
                  <li key={i} className="flex gap-2">
                    <span className="text-rose-400">&bull;</span>
                    <span>{r}</span>
                  </li>
                ))
              ) : (
                <li className="text-slate-500">No major red flags detected.</li>
              )}
            </ul>
          </div>

          <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-5">
            <div className="flex items-center gap-2 text-indigo-400">
              <Compass className="h-4 w-4" />
              <h2 className="text-sm font-semibold uppercase tracking-wider">
                Improvement Plan
              </h2>
            </div>
            <ul className="mt-4 space-y-2.5 text-sm text-slate-300">
              {improvementPlan.length > 0 ? (
                improvementPlan.map((step, i) => (
                  <li key={i} className="flex gap-2">
                    <span className="text-indigo-400">{i + 1}.</span>
                    <span>{step}</span>
                  </li>
                ))
              ) : (
                <li className="text-slate-500">No action items recorded.</li>
              )}
            </ul>
          </div>
        </section>

        {/* Transcript */}
        {transcript.length > 0 && (
          <section className="rounded-2xl border border-slate-800 bg-slate-900/60 p-6">
            <h2 className="text-base font-semibold text-white">
              Interview Transcript
            </h2>
            <div className="mt-4 max-h-96 space-y-3 overflow-y-auto pr-2">
              {transcript.map((entry, idx) => (
                <div
                  key={idx}
                  className={`rounded-xl border p-3 text-sm ${
                    entry.speaker === "interviewer"
                      ? "border-indigo-500/20 bg-indigo-950/20 text-slate-200"
                      : "border-slate-800 bg-slate-950/70 text-slate-300"
                  }`}
                >
                  <span className="text-xs font-semibold uppercase tracking-wider text-indigo-400">
                    {entry.speaker === "interviewer"
                      ? "AI Interviewer"
                      : interview.candidate_name}
                  </span>
                  <p className="mt-1 leading-relaxed">{entry.text}</p>
                </div>
              ))}
            </div>
          </section>
        )}
      </main>
    </div>
  );
}
