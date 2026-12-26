import { NextResponse, type NextRequest } from "next/server";
import Groq from "groq-sdk";
import { GoogleGenAI } from "@google/genai";
import { createClient } from "@/lib/supabase/server";

interface TranscriptEntry {
  speaker: "interviewer" | "candidate";
  text: string;
  timestamp?: string;
}

interface KnowledgeBreakdownItem {
  topic: string;
  question_asked: string;
  expected_answer_points: string[];
  resume_claim: string;
  interview_performance: string;
  score: number;
  feedback: string;
}

interface EvaluationResult {
  interview_score: number;
  summary: string;
  knowledge_breakdown: KnowledgeBreakdownItem[];
  strengths: string[];
  red_flags: string[];
  improvement_plan: string[];
}

function clampScore(value: unknown): number {
  const num = Number(value);
  if (!Number.isFinite(num)) return 0;
  return Math.max(0, Math.min(100, Math.round(num)));
}

function normalizeEvaluation(raw: Partial<EvaluationResult>): EvaluationResult {
  const interview_score = clampScore(raw.interview_score);

  const knowledge_breakdown: KnowledgeBreakdownItem[] = Array.isArray(
    raw.knowledge_breakdown
  )
    ? raw.knowledge_breakdown.map((item) => ({
        topic: String(item?.topic ?? "General").trim() || "General",
        question_asked:
          String(item?.question_asked ?? "").trim() ||
          "Technical follow-up question",
        expected_answer_points: Array.isArray(item?.expected_answer_points)
          ? item.expected_answer_points
              .map((p) => String(p).trim())
              .filter(Boolean)
          : [],
        resume_claim:
          String(item?.resume_claim ?? "Not specified on resume").trim() ||
          "Not specified on resume",
        interview_performance:
          String(item?.interview_performance ?? "No response recorded").trim() ||
          "No response recorded",
        score: clampScore(item?.score),
        feedback: String(item?.feedback ?? "").trim(),
      }))
    : [];

  const toStringList = (val: unknown): string[] =>
    Array.isArray(val)
      ? val.map((v) => String(v).trim()).filter(Boolean)
      : [];

  const summary =
    typeof raw.summary === "string" && raw.summary.trim()
      ? raw.summary.trim()
      : "Interview evaluation completed.";

  return {
    interview_score,
    summary,
    knowledge_breakdown,
    strengths: toStringList(raw.strengths),
    red_flags: toStringList(raw.red_flags),
    improvement_plan: toStringList(raw.improvement_plan),
  };
}

function buildEvaluationPrompt(params: {
  targetRole: string;
  candidateName: string;
  resumeScore: number;
  resumeText: string;
  plannedQuestions: string[];
  transcriptText: string;
}): string {
  const questionsBlock =
    params.plannedQuestions.length > 0
      ? params.plannedQuestions.map((q, i) => `${i + 1}. ${q}`).join("\n")
      : "Derived dynamically from resume.";

  return `You are a rigorous principal engineer and technical hiring bar-raiser.
Provide an in-depth, fair, evidence-based evaluation of the candidate's live interview performance against their resume claims for the target role: "${params.targetRole}".

Candidate: ${params.candidateName}
Resume Score: ${params.resumeScore}/100

Planned Technical Questions:
${questionsBlock}

Candidate Resume:
"""
${params.resumeText.slice(0, 10000)}
"""

Interview Transcript:
"""
${params.transcriptText.slice(0, 14000)}
"""

Return ONLY valid JSON matching this exact schema:
{
  "interview_score": <integer 0-100 evaluating technical accuracy, depth of understanding, problem-solving clarity, and whether their spoken answers backed up claims on their resume>,
  "summary": "<3-4 sentence in-depth executive summary of overall performance, technical depth, and hiring readiness>",
  "knowledge_breakdown": [
    {
      "topic": "<skill or technical area>",
      "question_asked": "<the specific question asked or evaluated>",
      "expected_answer_points": [
        "<key technical concept, trade-off, or concrete detail the candidate MUST cover for a strong answer>",
        "<second key concept or implementation detail expected>"
      ],
      "resume_claim": "<what the resume claimed about this topic>",
      "interview_performance": "<what the candidate actually answered in the transcript>",
      "score": <integer 0-100>,
      "feedback": "<detailed constructive feedback explaining what was strong, what was missed, and how to improve>"
    }
  ],
  "strengths": ["<specific strength backed by transcript>", "<strength 2>"],
  "red_flags": ["<specific gap, inaccuracy, or unsubstantiated resume claim>"],
  "improvement_plan": ["<concrete study/practice action item 1>", "<action item 2>", "<action item 3>"]
}

Rules:
- Score fairly and accurately: reward genuine technical depth, concrete examples, and trade-offs; penalize vague hand-waving, skipped questions, or contradictions with the resume.
- NEVER mention a specific total number of questions (like "six questions") in the summary.
- For every topic in "knowledge_breakdown", clearly state in "expected_answer_points" what the candidate MUST answer and explain to demonstrate mastery.
- Cover all topics discussed in the interview (typically 4 to 6 items in "knowledge_breakdown").`;
}

async function evaluateWithGroq(prompt: string): Promise<EvaluationResult> {
  const apiKey = process.env.GROQ_API_KEY;
  if (!apiKey) {
    throw new Error("GROQ_API_KEY is not configured.");
  }

  const groq = new Groq({ apiKey });
  const preferredModel = process.env.GROQ_MODEL || "llama-3.3-70b-versatile";

  const callGroq = async (model: string) => {
    const completion = await groq.chat.completions.create({
      model,
      temperature: 0.2,
      response_format: { type: "json_object" },
      messages: [
        {
          role: "system",
          content:
            "You are an expert technical interview grader. Respond strictly in valid JSON.",
        },
        { role: "user", content: prompt },
      ],
    });

    const content = completion.choices[0]?.message?.content;
    if (!content) {
      throw new Error(`Groq (${model}) returned an empty grading response.`);
    }

    return normalizeEvaluation(
      JSON.parse(content) as Partial<EvaluationResult>
    );
  };

  try {
    return await callGroq(preferredModel);
  } catch (err) {
    const status = (err as { status?: number })?.status;
    if (status !== 404) throw err;

    const modelsPage = await groq.models.list();
    const candidates = (modelsPage.data ?? [])
      .map((m) => m.id)
      .filter(
        (id) =>
          id !== preferredModel &&
          !/(whisper|guard|tts|playai|orpheus|safeguard|prompt-guard)/i.test(id)
      );

    const ordered = [
      ...candidates.filter((id) => /llama-3\.3|llama-4|70b|120b/i.test(id)),
      ...candidates.filter((id) => !/llama-3\.3|llama-4|70b|120b/i.test(id)),
    ];

    for (const fallbackModel of ordered.slice(0, 3)) {
      try {
        return await callGroq(fallbackModel);
      } catch {
        // try next available Groq model
      }
    }
    throw err;
  }
}

async function evaluateWithGeminiFallback(
  prompt: string
): Promise<EvaluationResult> {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error("GEMINI_API_KEY is not configured.");
  }

  const ai = new GoogleGenAI({ apiKey });
  const models = ["gemini-3.8-flash", "gemini-2.5-flash", "gemini-2.0-flash"];
  let lastError: unknown;

  for (const model of models) {
    try {
      const response = await ai.models.generateContent({
        model,
        contents: prompt,
        config: {
          responseMimeType: "application/json",
        },
      });

      const text = response.text;
      if (!text) {
        throw new Error(`Gemini (${model}) returned an empty grading response.`);
      }

      return normalizeEvaluation(
        JSON.parse(text) as Partial<EvaluationResult>
      );
    } catch (err) {
      lastError = err;
    }
  }

  throw lastError instanceof Error
    ? lastError
    : new Error("All Gemini fallback models failed.");
}

export async function POST(request: NextRequest) {
  try {
    const supabase = await createClient();
    const {
      data: { user },
      error: authError,
    } = await supabase.auth.getUser();

    if (authError || !user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const body = (await request.json().catch(() => ({}))) as {
      interviewId?: string;
      transcript?: TranscriptEntry[];
    };

    const interviewId = String(body.interviewId ?? "").trim();
    const transcript = Array.isArray(body.transcript) ? body.transcript : [];

    if (!interviewId) {
      return NextResponse.json(
        { error: "interviewId is required." },
        { status: 400 }
      );
    }

    const { data: interview, error: fetchError } = await supabase
      .from("interviews")
      .select(
        "id, user_id, candidate_name, target_role, resume_text, resume_score, resume_feedback"
      )
      .eq("id", interviewId)
      .single();

    if (fetchError || !interview) {
      return NextResponse.json(
        { error: "Interview not found." },
        { status: 404 }
      );
    }

    if (interview.user_id !== user.id) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }

    const transcriptText =
      transcript.length > 0
        ? transcript
            .map(
              (entry) =>
                `${entry.speaker === "interviewer" ? "Interviewer" : "Candidate"}: ${entry.text}`
            )
            .join("\n")
        : "No spoken responses were recorded during the session.";

    const resumeScore =
      typeof interview.resume_score === "number" ? interview.resume_score : 0;

    const feedbackObj = (interview.resume_feedback ?? {}) as {
      questions?: unknown;
    };
    const plannedQuestions = Array.isArray(feedbackObj.questions)
      ? feedbackObj.questions.map((q) => String(q).trim()).filter(Boolean)
      : [];

    const prompt = buildEvaluationPrompt({
      targetRole: interview.target_role,
      candidateName: interview.candidate_name,
      resumeScore,
      resumeText: interview.resume_text ?? "",
      plannedQuestions,
      transcriptText,
    });

    let evaluation: EvaluationResult;
    try {
      evaluation = await evaluateWithGroq(prompt);
    } catch (groqError) {
      console.warn(
        "Groq interview evaluation failed, falling back to Gemini:",
        groqError
      );
      evaluation = await evaluateWithGeminiFallback(prompt);
    }

    const composite_score = Math.round(
      0.35 * resumeScore + 0.65 * evaluation.interview_score
    );

    const final_report = {
      composite_score,
      summary: evaluation.summary,
      knowledge_breakdown: evaluation.knowledge_breakdown,
      strengths: evaluation.strengths,
      red_flags: evaluation.red_flags,
      improvement_plan: evaluation.improvement_plan,
    };

    const { error: updateError } = await supabase
      .from("interviews")
      .update({
        interview_score: evaluation.interview_score,
        transcript,
        final_report,
      })
      .eq("id", interviewId)
      .eq("user_id", user.id);

    if (updateError) {
      return NextResponse.json(
        { error: `Failed to save evaluation: ${updateError.message}` },
        { status: 500 }
      );
    }

    return NextResponse.json({
      success: true,
      interviewId,
      interview_score: evaluation.interview_score,
      composite_score,
      final_report,
    });
  } catch (error) {
    console.error("Evaluate interview error:", error);
    const message =
      error instanceof Error ? error.message : "Failed to evaluate interview";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
