import { NextResponse, type NextRequest } from "next/server";
import { GoogleGenAI } from "@google/genai";
import { createClient } from "@/lib/supabase/server";

interface ResumeFeedback {
  summary?: string;
  matched_skills?: string[];
  missing_skills?: string[];
  questions?: string[];
}

async function handleTokenRequest(interviewId: string) {
  if (!interviewId) {
    return NextResponse.json(
      { error: "Interview id is required." },
      { status: 400 }
    );
  }

  const supabase = await createClient();
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();

  if (authError || !user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { data: interview, error: dbError } = await supabase
    .from("interviews")
    .select(
      "id, user_id, candidate_name, target_role, resume_score, resume_feedback"
    )
    .eq("id", interviewId)
    .single();

  if (dbError || !interview) {
    return NextResponse.json(
      { error: "Interview not found." },
      { status: 404 }
    );
  }

  if (interview.user_id !== user.id) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const geminiApiKey = process.env.GEMINI_API_KEY;
  if (!geminiApiKey) {
    return NextResponse.json(
      { error: "GEMINI_API_KEY is not configured on the server." },
      { status: 500 }
    );
  }

  const ai = new GoogleGenAI({
    apiKey: geminiApiKey,
    httpOptions: { apiVersion: "v1beta" },
  });

  const now = Date.now();
  const expireTime = new Date(now + 30 * 60 * 1000).toISOString();
  const newSessionExpireTime = new Date(now + 2 * 60 * 1000).toISOString();

  const authToken = await ai.authTokens.create({
    config: {
      uses: 1,
      expireTime,
      newSessionExpireTime,
    },
  });

  if (!authToken.name) {
    return NextResponse.json(
      { error: "Failed to mint Gemini ephemeral token." },
      { status: 502 }
    );
  }

  const feedback = (interview.resume_feedback ?? {}) as ResumeFeedback;

  return NextResponse.json({
    token: authToken.name,
    model: "gemini-3.8-live",
    apiVersion: "v1beta",
    expiresAt: authToken.expireTime ?? expireTime,
    candidate: {
      id: interview.id,
      name: interview.candidate_name,
      targetRole: interview.target_role,
      resumeScore: interview.resume_score,
    },
    resumeSummary: feedback.summary ?? "",
    matchedSkills: Array.isArray(feedback.matched_skills)
      ? feedback.matched_skills
      : [],
    missingSkills: Array.isArray(feedback.missing_skills)
      ? feedback.missing_skills
      : [],
    questions: Array.isArray(feedback.questions) ? feedback.questions : [],
  });
}

export async function POST(request: NextRequest) {
  try {
    const body = (await request.json().catch(() => ({}))) as {
      interviewId?: string;
      id?: string;
    };
    const interviewId = String(body.interviewId ?? body.id ?? "").trim();
    return await handleTokenRequest(interviewId);
  } catch (error) {
    console.error("Gemini token error:", error);
    const message =
      error instanceof Error ? error.message : "Failed to create Gemini token";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function GET(request: NextRequest) {
  try {
    const interviewId = String(
      request.nextUrl.searchParams.get("id") ?? ""
    ).trim();
    return await handleTokenRequest(interviewId);
  } catch (error) {
    console.error("Gemini token error:", error);
    const message =
      error instanceof Error ? error.message : "Failed to create Gemini token";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
