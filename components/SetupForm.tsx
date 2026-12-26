"use client";

import { useState, type ChangeEvent, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import {
  ArrowRight,
  Briefcase,
  FileText,
  Loader2,
  UploadCloud,
  User,
} from "lucide-react";

export default function SetupForm() {
  const router = useRouter();
  const [candidateName, setCandidateName] = useState("");
  const [targetRole, setTargetRole] = useState("");
  const [resumeFile, setResumeFile] = useState<File | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function handleFileChange(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0] ?? null;
    setError(null);

    if (!file) {
      setResumeFile(null);
      return;
    }

    const isPdf =
      file.type === "application/pdf" ||
      file.name.toLowerCase().endsWith(".pdf");

    if (!isPdf) {
      setResumeFile(null);
      setError("Please upload a valid PDF file (.pdf).");
      return;
    }

    if (file.size > 10 * 1024 * 1024) {
      setResumeFile(null);
      setError("Resume PDF must be smaller than 10 MB.");
      return;
    }

    setResumeFile(file);
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);

    if (!candidateName.trim() || !targetRole.trim()) {
      setError("Please enter your full name and target role.");
      return;
    }

    if (!resumeFile) {
      setError("Please upload your resume PDF.");
      return;
    }

    setLoading(true);

    try {
      const formData = new FormData();
      formData.append("candidateName", candidateName.trim());
      formData.append("targetRole", targetRole.trim());
      formData.append("resume", resumeFile);

      const response = await fetch("/api/analyze-resume", {
        method: "POST",
        headers: {
          Accept: "application/json",
        },
        body: formData,
      });

      const data = await response.json();

      if (!response.ok) {
        setError(data.error || "Failed to analyze resume. Please try again.");
        return;
      }

      router.push(data.redirectUrl || `/interview/${data.id}`);
    } catch {
      setError("Network error while analyzing your resume. Please try again.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <form
      onSubmit={handleSubmit}
      className="space-y-6 rounded-2xl border border-slate-800 bg-slate-900/70 p-6 shadow-xl sm:p-8"
    >
      <div>
        <label
          htmlFor="candidateName"
          className="mb-2 block text-sm font-medium text-slate-300"
        >
          Full Name
        </label>
        <div className="relative">
          <User className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" />
          <input
            id="candidateName"
            name="candidateName"
            type="text"
            required
            value={candidateName}
            onChange={(e) => setCandidateName(e.target.value)}
            placeholder="Alex Johnson"
            className="w-full rounded-xl border border-slate-700 bg-slate-950 py-2.5 pl-10 pr-4 text-sm text-white placeholder:text-slate-500 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
          />
        </div>
      </div>

      <div>
        <label
          htmlFor="targetRole"
          className="mb-2 block text-sm font-medium text-slate-300"
        >
          Target Role
        </label>
        <div className="relative">
          <Briefcase className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" />
          <input
            id="targetRole"
            name="targetRole"
            type="text"
            required
            value={targetRole}
            onChange={(e) => setTargetRole(e.target.value)}
            placeholder="Senior Full-Stack Engineer"
            className="w-full rounded-xl border border-slate-700 bg-slate-950 py-2.5 pl-10 pr-4 text-sm text-white placeholder:text-slate-500 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
          />
        </div>
      </div>

      <div>
        <label
          htmlFor="resume"
          className="mb-2 block text-sm font-medium text-slate-300"
        >
          Resume (PDF)
        </label>
        <label
          htmlFor="resume"
          className="flex cursor-pointer flex-col items-center justify-center rounded-2xl border-2 border-dashed border-slate-700 bg-slate-950/70 px-6 py-8 text-center transition-colors hover:border-indigo-500/60 hover:bg-slate-950"
        >
          {resumeFile ? (
            <div className="flex items-center gap-3 text-emerald-400">
              <FileText className="h-6 w-6 shrink-0" />
              <div className="text-left">
                <p className="text-sm font-medium text-white">
                  {resumeFile.name}
                </p>
                <p className="text-xs text-slate-400">
                  {(resumeFile.size / 1024).toFixed(1)} KB &middot; Click to
                  replace
                </p>
              </div>
            </div>
          ) : (
            <>
              <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-indigo-500/10 text-indigo-400">
                <UploadCloud className="h-5 w-5" />
              </div>
              <p className="mt-3 text-sm font-medium text-slate-200">
                Click to upload your Resume PDF
              </p>
              <p className="mt-1 text-xs text-slate-500">
                PDF only, up to 10 MB
              </p>
            </>
          )}
          <input
            id="resume"
            name="resume"
            type="file"
            accept="application/pdf,.pdf"
            onChange={handleFileChange}
            className="sr-only"
          />
        </label>
      </div>

      {error && (
        <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-sm text-rose-300">
          {error}
        </div>
      )}

      <button
        type="submit"
        disabled={loading}
        className="flex w-full items-center justify-center gap-2 rounded-xl bg-indigo-600 px-5 py-3 text-sm font-semibold text-white shadow-lg shadow-indigo-600/20 transition-colors hover:bg-indigo-500 disabled:cursor-not-allowed disabled:opacity-60"
      >
        {loading ? (
          <>
            <Loader2 className="h-4 w-4 animate-spin" />
            Analyzing resume &amp; generating questions...
          </>
        ) : (
          <>
            Analyze Resume &amp; Start Interview
            <ArrowRight className="h-4 w-4" />
          </>
        )}
      </button>
    </form>
  );
}
