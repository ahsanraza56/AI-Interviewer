import { NextResponse, type NextRequest } from "next/server";
import Groq from "groq-sdk";
import { GoogleGenAI } from "@google/genai";
import { PDFParse } from "pdf-parse";
import { createClient } from "@/lib/supabase/server";

interface ResumeAnalysisResult {
  score: number;
  summary: string;
  matched_skills: string[];
  missing_skills: string[];
  questions: string[];
}

function buildAnalysisPrompt(targetRole: string, resumeText: string): string {
  return `You are an expert technical recruiter and hiring manager.
Evaluate the following candidate resume for the target role: "${targetRole}".

Return ONLY valid JSON with this exact schema:
{
  "score": <integer from 0 to 100>,
  "summary": "<2-3 sentence assessment of resume fit for the role>",
  "matched_skills": ["<skill 1>", "<skill 2>", ...],
  "missing_skills": ["<missing or weak skill 1>", "<missing or weak skill 2>", ...],
  "questions": [
    "<tailored interview question 1>",
    "<tailored interview question 2>",
    "<tailored interview question 3>",
    "<tailored interview question 4>",
    "<tailored interview question 5>",
    "<tailored interview question 6>"
  ]
}

Rules:
- "score" must be an integer between 0 and 100.
- "questions" must contain exactly 6 specific, role-relevant interview questions grounded in the candidate's resume and gaps.

Candidate Resume Text:
"""
${resumeText.slice(0, 15000)}
"""`;
}

function normalizeAnalysis(raw: Partial<ResumeAnalysisResult>): ResumeAnalysisResult {
  const numericScore = Number(raw.score);
  const score = Number.isFinite(numericScore)
    ? Math.max(0, Math.min(100, Math.round(numericScore)))
    : 0;

  const matched_skills = Array.isArray(raw.matched_skills)
    ? raw.matched_skills.map((s) => String(s).trim()).filter(Boolean)
    : [];

  const missing_skills = Array.isArray(raw.missing_skills)
    ? raw.missing_skills.map((s) => String(s).trim()).filter(Boolean)
    : [];

  const questions = Array.isArray(raw.questions)
    ? raw.questions.map((q) => String(q).trim()).filter(Boolean).slice(0, 6)
    : [];

  const summary =
    typeof raw.summary === "string" && raw.summary.trim()
      ? raw.summary.trim()
      : "Resume analyzed successfully.";

  return {
    score,
    summary,
    matched_skills,
    missing_skills,
    questions,
  };
}

async function analyzeWithGroq(prompt: string): Promise<ResumeAnalysisResult> {
  const apiKey = process.env.GROQ_API_KEY;
  if (!apiKey) {
    throw new Error("GROQ_API_KEY is not configured.");
  }

  const groq = new Groq({ apiKey });
  const preferredModel = process.env.GROQ_MODEL || "llama-3.3-70b-versatile";

  const callGroq = async (model: string) => {
    const completion = await groq.chat.completions.create({
      model,
      temperature: 0.3,
      response_format: { type: "json_object" },
      messages: [
        {
          role: "system",
          content:
            "You are a structured resume evaluator that responds strictly in JSON.",
        },
        { role: "user", content: prompt },
      ],
    });

    const content = completion.choices[0]?.message?.content;
    if (!content) {
      throw new Error(`Groq (${model}) returned an empty response.`);
    }
    return normalizeAnalysis(
      JSON.parse(content) as Partial<ResumeAnalysisResult>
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

async function analyzeWithGeminiFallback(
  prompt: string
): Promise<ResumeAnalysisResult> {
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
        throw new Error(`Gemini (${model}) returned an empty response.`);
      }

      return normalizeAnalysis(
        JSON.parse(text) as Partial<ResumeAnalysisResult>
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

    const formData = await request.formData();
    const candidateName = String(formData.get("candidateName") ?? "").trim();
    const targetRole = String(formData.get("targetRole") ?? "").trim();
    const resume = formData.get("resume");

    if (!candidateName || !targetRole) {
      return NextResponse.json(
        { error: "Full name and target role are required." },
        { status: 400 }
      );
    }

    if (!(resume instanceof File) || resume.size === 0) {
      return NextResponse.json(
        { error: "A valid PDF resume file is required." },
        { status: 400 }
      );
    }

    const isPdf =
      resume.type === "application/pdf" ||
      resume.name.toLowerCase().endsWith(".pdf");

    if (!isPdf) {
      return NextResponse.json(
        { error: "Only PDF files are supported." },
        { status: 400 }
      );
    }

    const arrayBuffer = await resume.arrayBuffer();
    const buffer = Buffer.from(arrayBuffer);

    // 1. Extract text from PDF using pdf-parse v2
    const parser = new PDFParse({ data: buffer });
    let resumeText = "";
    try {
      const parsed = await parser.getText();
      resumeText = parsed.text.trim();
    } finally {
      await parser.destroy();
    }

    if (!resumeText) {
      return NextResponse.json(
        {
          error:
            "Could not extract readable text from the PDF. Please upload a text-based PDF resume.",
        },
        { status: 400 }
      );
    }

    // 2. Upload PDF to Supabase Storage bucket 'resumes' under <user_id>/
    const safeFileName = resume.name.replace(/[^a-zA-Z0-9._-]/g, "_");
    const storagePath = `${user.id}/${Date.now()}-${safeFileName}`;

    const { error: uploadError } = await supabase.storage
      .from("resumes")
      .upload(storagePath, buffer, {
        contentType: "application/pdf",
        upsert: false,
      });

    if (uploadError) {
      return NextResponse.json(
        { error: `Failed to upload resume: ${uploadError.message}` },
        { status: 500 }
      );
    }

    // 3. Analyze resume with Groq (fallback to Gemini Flash)
    const prompt = buildAnalysisPrompt(targetRole, resumeText);
    let analysis: ResumeAnalysisResult;

    try {
      analysis = await analyzeWithGroq(prompt);
    } catch (groqError) {
      console.warn(
        "Groq resume analysis failed, falling back to Gemini:",
        groqError
      );
      analysis = await analyzeWithGeminiFallback(prompt);
    }

    // 4. Save interview record in Supabase
    const { data: inserted, error: insertError } = await supabase
      .from("interviews")
      .insert({
        user_id: user.id,
        candidate_name: candidateName,
        target_role: targetRole,
        resume_url: storagePath,
        resume_text: resumeText,
        resume_score: analysis.score,
        resume_feedback: {
          summary: analysis.summary,
          matched_skills: analysis.matched_skills,
          missing_skills: analysis.missing_skills,
          questions: analysis.questions,
        },
      })
      .select("id")
      .single();

    if (insertError || !inserted) {
      return NextResponse.json(
        {
          error: `Failed to save interview record: ${
            insertError?.message ?? "Unknown database error"
          }`,
        },
        { status: 500 }
      );
    }

    const redirectUrl = `/interview/${inserted.id}`;
    const acceptHeader = request.headers.get("accept") ?? "";

    if (acceptHeader.includes("application/json")) {
      return NextResponse.json({ id: inserted.id, redirectUrl }, { status: 201 });
    }

    return NextResponse.redirect(new URL(redirectUrl, request.url), 303);
  } catch (error) {
    console.error("Analyze resume error:", error);
    const message =
      error instanceof Error ? error.message : "Internal server error";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
