import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import InterviewRoom from "@/components/InterviewRoom";

interface InterviewPageProps {
  params: Promise<{ id: string }>;
}

export default async function InterviewPage({ params }: InterviewPageProps) {
  const { id } = await params;

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    redirect("/");
  }

  const { data: interview } = await supabase
    .from("interviews")
    .select("id, user_id")
    .eq("id", id)
    .single();

  if (!interview || interview.user_id !== user.id) {
    redirect("/dashboard");
  }

  return <InterviewRoom interviewId={interview.id} />;
}
