"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import InterviewerAvatar3D from "@/components/InterviewerAvatar3D";
import {
  CheckCircle2,
  Loader2,
  Mic,
  MicOff,
  PhoneOff,
  Radio,
  SkipForward,
  Video,
  VideoOff,
} from "lucide-react";

interface InterviewRoomProps {
  interviewId: string;
}

interface TokenPayload {
  token: string;
  model: string;
  apiVersion: string;
  candidate: {
    id: string;
    name: string;
    targetRole: string;
    resumeScore: number | null;
  };
  resumeSummary: string;
  matchedSkills: string[];
  missingSkills: string[];
  questions: string[];
}

interface TranscriptEntry {
  speaker: "interviewer" | "candidate";
  text: string;
  timestamp: string;
}

const SILENCE_AUTO_ADVANCE_SECONDS = 6;

function stripControlTokens(text: string): string {
  return text
    .replace(/\bINTERVIEW_COMPLETE\b/g, "")
    .replace(/\[END_INTERVIEW\]/g, "")
    .replace(/\s{2,}/g, " ")
    .trim();
}

function arrayBufferToBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  let binary = "";
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

function base64ToUint8Array(base64: string): Uint8Array {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function downsampleTo16kPcm(
  input: Float32Array,
  inputSampleRate: number
): Int16Array {
  if (inputSampleRate === 16000) {
    const out = new Int16Array(input.length);
    for (let i = 0; i < input.length; i++) {
      const s = Math.max(-1, Math.min(1, input[i]));
      out[i] = s < 0 ? s * 0x8000 : s * 0x7fff;
    }
    return out;
  }

  const ratio = inputSampleRate / 16000;
  const outputLength = Math.floor(input.length / ratio);
  const out = new Int16Array(outputLength);
  for (let i = 0; i < outputLength; i++) {
    const pos = i * ratio;
    const idx = Math.floor(pos);
    const frac = pos - idx;
    const s0 = input[idx] ?? 0;
    const s1 = input[Math.min(idx + 1, input.length - 1)] ?? s0;
    const sample = Math.max(-1, Math.min(1, s0 + (s1 - s0) * frac));
    out[i] = sample < 0 ? sample * 0x8000 : sample * 0x7fff;
  }
  return out;
}

export default function InterviewRoom({ interviewId }: InterviewRoomProps) {
  const router = useRouter();

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const wsRef = useRef<WebSocket | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const playbackCtxRef = useRef<AudioContext | null>(null);
  const analyserRef = useRef<AnalyserNode | null>(null);
  const captureCtxRef = useRef<AudioContext | null>(null);
  const nextPlayTimeRef = useRef<number>(0);
  const frameIntervalRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const silenceIntervalRef = useRef<ReturnType<typeof setInterval> | null>(
    null
  );
  const speakingTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const setupCompleteRef = useRef(false);
  const isInterviewerSpeakingRef = useRef(false);
  const isMutedRef = useRef(false);
  const isFinishingRef = useRef(false);
  const lastCandidateSpeechAtRef = useRef<number>(0);
  const candidateSpokeInTurnRef = useRef(false);
  const currentQuestionIndexRef = useRef(0);

  const transcriptRef = useRef<TranscriptEntry[]>([]);
  const interviewerBufferRef = useRef("");
  const candidateBufferRef = useRef("");

  const [status, setStatus] = useState<
    "idle" | "connecting" | "live" | "finishing" | "error"
  >("idle");
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [meta, setMeta] = useState<TokenPayload | null>(null);
  const [analyserNode, setAnalyserNode] = useState<AnalyserNode | null>(null);
  const [isInterviewerSpeaking, setIsInterviewerSpeaking] = useState(false);
  const [liveCaption, setLiveCaption] = useState("");
  const [candidateCaption, setCandidateCaption] = useState("");
  const [micLevel, setMicLevel] = useState(0);
  const [isMuted, setIsMuted] = useState(false);
  const [isCameraOff, setIsCameraOff] = useState(false);
  const [silenceCountdown, setSilenceCountdown] = useState<number | null>(null);

  const cleanupResources = useCallback(() => {
    if (frameIntervalRef.current) {
      clearInterval(frameIntervalRef.current);
      frameIntervalRef.current = null;
    }
    if (silenceIntervalRef.current) {
      clearInterval(silenceIntervalRef.current);
      silenceIntervalRef.current = null;
    }
    if (speakingTimerRef.current) {
      clearTimeout(speakingTimerRef.current);
      speakingTimerRef.current = null;
    }
    if (wsRef.current) {
      try {
        wsRef.current.close();
      } catch {
        // ignore close errors
      }
      wsRef.current = null;
    }
    if (mediaStreamRef.current) {
      mediaStreamRef.current.getTracks().forEach((track) => track.stop());
      mediaStreamRef.current = null;
    }
    if (captureCtxRef.current) {
      captureCtxRef.current.close().catch(() => undefined);
      captureCtxRef.current = null;
    }
    if (playbackCtxRef.current) {
      playbackCtxRef.current.close().catch(() => undefined);
      playbackCtxRef.current = null;
    }
    analyserRef.current = null;
    setupCompleteRef.current = false;
  }, []);

  useEffect(() => {
    return () => {
      cleanupResources();
    };
  }, [cleanupResources]);

  const flushTranscriptBuffers = useCallback(() => {
    const interviewerText = stripControlTokens(interviewerBufferRef.current);
    if (interviewerText) {
      transcriptRef.current.push({
        speaker: "interviewer",
        text: interviewerText,
        timestamp: new Date().toISOString(),
      });
    }
    interviewerBufferRef.current = "";

    const candidateText = candidateBufferRef.current.trim();
    if (candidateText) {
      transcriptRef.current.push({
        speaker: "candidate",
        text: candidateText,
        timestamp: new Date().toISOString(),
      });
    }
    candidateBufferRef.current = "";
  }, []);

  const finishAndGrade = useCallback(async () => {
    if (isFinishingRef.current) return;
    isFinishingRef.current = true;
    setStatus("finishing");
    setSilenceCountdown(null);
    flushTranscriptBuffers();
    cleanupResources();

    try {
      const response = await fetch("/api/evaluate-interview", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          interviewId,
          transcript: transcriptRef.current,
        }),
      });

      if (!response.ok) {
        const data = (await response.json().catch(() => ({}))) as {
          error?: string;
        };
        throw new Error(data.error || "Failed to grade interview.");
      }

      router.push(`/results/${interviewId}`);
    } catch (err) {
      isFinishingRef.current = false;
      setStatus("error");
      setErrorMsg(
        err instanceof Error
          ? err.message
          : "Could not submit interview for grading."
      );
    }
  }, [cleanupResources, flushTranscriptBuffers, interviewId, router]);

  const advanceToNextQuestion = useCallback(() => {
    const ws = wsRef.current;
    if (!ws || ws.readyState !== WebSocket.OPEN || isFinishingRef.current) {
      return;
    }

    candidateSpokeInTurnRef.current = false;
    setSilenceCountdown(null);
    flushTranscriptBuffers();

    // Signal end of candidate audio stream
    ws.send(JSON.stringify({ realtimeInput: { audioStreamEnd: true } }));

    const nextIdx = currentQuestionIndexRef.current + 1;
    if (nextIdx >= 6) {
      ws.send(
        JSON.stringify({
          clientContent: {
            turns: [
              {
                role: "user",
                parts: [
                  {
                    text: "The candidate has finished answering Question 6 (the final question). Please thank them briefly and conclude by saying INTERVIEW_COMPLETE.",
                  },
                ],
              },
            ],
            turnComplete: true,
          },
        })
      );
      return;
    }

    currentQuestionIndexRef.current = nextIdx;

    ws.send(
      JSON.stringify({
        clientContent: {
          turns: [
            {
              role: "user",
              parts: [
                {
                  text: "The candidate has finished answering. Move straight to the next question without filler praise.",
                },
              ],
            },
          ],
          turnComplete: true,
        },
      })
    );
  }, [flushTranscriptBuffers]);

  const schedulePcmAudio = useCallback(
    (base64Pcm: string, mimeType?: string) => {
      const ctx = playbackCtxRef.current;
      const analyser = analyserRef.current;
      if (!ctx) return;

      const rateMatch = mimeType?.match(/rate=(\d+)/);
      const sampleRate = rateMatch ? Number(rateMatch[1]) : 24000;

      const bytes = base64ToUint8Array(base64Pcm);
      const int16 = new Int16Array(
        bytes.buffer,
        bytes.byteOffset,
        Math.floor(bytes.byteLength / 2)
      );
      const float32 = new Float32Array(int16.length);
      for (let i = 0; i < int16.length; i++) {
        float32[i] = int16[i] / 32768;
      }

      const audioBuffer = ctx.createBuffer(1, float32.length, sampleRate);
      audioBuffer.copyToChannel(float32, 0);

    const source = ctx.createBufferSource();
    source.buffer = audioBuffer;

    if (analyser) {
      source.connect(analyser);
    } else {
      source.connect(ctx.destination);
    }

      const startAt =
        nextPlayTimeRef.current > ctx.currentTime
          ? nextPlayTimeRef.current
          : ctx.currentTime + 0.04;
      source.start(startAt);
      nextPlayTimeRef.current = startAt + audioBuffer.duration;

    isInterviewerSpeakingRef.current = true;
    setIsInterviewerSpeaking(true);
    setSilenceCountdown(null);
    setCandidateCaption("");

    if (speakingTimerRef.current) {
      clearTimeout(speakingTimerRef.current);
    }
    const msUntilEnd = Math.max(
      120,
      (nextPlayTimeRef.current - ctx.currentTime) * 1000 + 200
    );
    speakingTimerRef.current = setTimeout(() => {
      isInterviewerSpeakingRef.current = false;
      setIsInterviewerSpeaking(false);
    }, msUntilEnd);
  }, []);

  const startInterviewSession = useCallback(async () => {
    setErrorMsg(null);
    setStatus("connecting");
    setupCompleteRef.current = false;
    candidateSpokeInTurnRef.current = false;
    currentQuestionIndexRef.current = 0;
    setSilenceCountdown(null);

    try {
      // 1. Request webcam + mic
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { width: { ideal: 640 }, height: { ideal: 480 } },
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
          channelCount: 1,
        },
      });
      mediaStreamRef.current = stream;

      if (videoRef.current) {
        videoRef.current.srcObject = stream;
      }

      // 2. Setup playback AudioContext + AnalyserNode for 2D lip-sync
      const playbackCtx = new AudioContext({ sampleRate: 24000 });
      if (playbackCtx.state === "suspended") {
        await playbackCtx.resume();
      }
      const analyser = playbackCtx.createAnalyser();
      analyser.fftSize = 256;
      analyser.smoothingTimeConstant = 0.25;
      analyser.connect(playbackCtx.destination);

      playbackCtxRef.current = playbackCtx;
      analyserRef.current = analyser;
      nextPlayTimeRef.current = playbackCtx.currentTime;
      setAnalyserNode(analyser);

      // 3. Mint ephemeral token & load interview context
      const tokenRes = await fetch("/api/gemini-token", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ interviewId }),
      });
      const tokenData = (await tokenRes.json()) as TokenPayload & {
        error?: string;
      };

      if (!tokenRes.ok || !tokenData.token) {
        throw new Error(
          tokenData.error || "Failed to initialize interview session."
        );
      }

      setMeta(tokenData);

      // 4. Connect WebSocket to Gemini Live API (v1beta, gemini-3.8-live)
      const wsUrl = `wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.${tokenData.apiVersion}.GenerativeService.BidiGenerateContentConstrained?access_token=${encodeURIComponent(
        tokenData.token
      )}`;

      const ws = new WebSocket(wsUrl);
      wsRef.current = ws;

      let contextSent = false;
      const sendInitialContext = () => {
        if (contextSent || ws.readyState !== WebSocket.OPEN) return;
        contextSent = true;

        const formattedQuestions = tokenData.questions
          .map((q, idx) => `${idx + 1}. ${q}`)
          .join("\n");

        const contextMessage = `Candidate Name: ${tokenData.candidate.name}
Target Role: ${tokenData.candidate.targetRole}
Resume Summary: ${tokenData.resumeSummary}
Matched Skills: ${tokenData.matchedSkills.join(", ") || "N/A"}
Missing/Gap Skills: ${tokenData.missingSkills.join(", ") || "N/A"}

Prepared Interview Questions (ask these one at a time in order, without telling the candidate how many questions there are):
${formattedQuestions}

Remember: You must ALWAYS speak ONLY in English, even if the candidate speaks in another language. Please greet ${tokenData.candidate.name} briefly in English and ask the first question directly.`;

        ws.send(
          JSON.stringify({
            clientContent: {
              turns: [
                {
                  role: "user",
                  parts: [{ text: contextMessage }],
                },
              ],
              turnComplete: true,
            },
          })
        );
      };

      ws.onopen = () => {
        ws.send(
          JSON.stringify({
            setup: {
              model: `models/${tokenData.model}`,
              generationConfig: {
                responseModalities: ["AUDIO"],
                speechConfig: {
                  voiceConfig: {
                    prebuiltVoiceConfig: {
                      voiceName: "Puck",
                    },
                  },
                },
              },
              realtimeInputConfig: {
                automaticActivityDetection: {
                  silenceDurationMs: 5000,
                  endOfSpeechSensitivity: "END_SENSITIVITY_LOW",
                },
              },
              outputAudioTranscription: {},
              inputAudioTranscription: {},
              systemInstruction: {
                parts: [
                  {
                    text: "You are an expert male technical interviewer. LANGUAGE RULE: Always speak and respond strictly in English, even if the candidate speaks in another language—never lecture them about the language rule, just reply naturally in English. Ask one question at a time in order from the prepared list. Rules: (1) NEVER tell the candidate how many questions there are and NEVER say question numbers. (2) NEVER say filler praise like 'Thank you for explaining this topic' or 'Great answer'; move straight to the next question. (3) Do NOT interrupt or advance if the candidate pauses briefly mid-thought (like 'Okay, so...' or 'Um...'); wait patiently for a complete answer. (4) Do NOT end the interview early—ask all prepared questions before concluding. Only after the final question is answered, say a brief closing and append the token INTERVIEW_COMPLETE.",
                  },
                ],
              },
            },
          })
        );
        setStatus("live");
      };

      ws.onmessage = async (event) => {
        try {
          const rawText =
            typeof event.data === "string"
              ? event.data
              : await (event.data as Blob).text();
          const msg = JSON.parse(rawText);

          if (msg.setupComplete) {
            setupCompleteRef.current = true;
            sendInitialContext();
            return;
          }

          const serverContent = msg.serverContent;
          if (!serverContent) return;

          // Candidate speech transcription
          const inputTranscript = serverContent.inputTranscription?.text;
          if (typeof inputTranscript === "string" && inputTranscript.trim()) {
            candidateBufferRef.current += `${inputTranscript} `;
            setCandidateCaption(candidateBufferRef.current.trim());
            candidateSpokeInTurnRef.current = true;
            lastCandidateSpeechAtRef.current = Date.now();
          }

          // Interviewer audio transcription
          const outputTranscript = serverContent.outputTranscription?.text;
          if (typeof outputTranscript === "string" && outputTranscript.trim()) {
            interviewerBufferRef.current += outputTranscript;
            const rawCaption = interviewerBufferRef.current.trim();
            setLiveCaption(stripControlTokens(rawCaption));

            const qMatch = rawCaption.match(
              /question\s*(?:number\s*)?([1-6])\b/i
            );
            if (qMatch) {
              const qNum = Number(qMatch[1]) - 1;
              if (qNum > currentQuestionIndexRef.current) {
                currentQuestionIndexRef.current = qNum;
                candidateSpokeInTurnRef.current = false;
                setSilenceCountdown(null);
              }
            }

            if (rawCaption.includes("INTERVIEW_COMPLETE")) {
              currentQuestionIndexRef.current = 5;
              setTimeout(() => {
                finishAndGrade();
              }, 2600);
            }
          }

          // Model turn parts (audio & optional text)
          const parts = serverContent.modelTurn?.parts;
          if (Array.isArray(parts)) {
            for (const part of parts) {
              if (
                part.inlineData?.data &&
                typeof part.inlineData.mimeType === "string" &&
                part.inlineData.mimeType.startsWith("audio/pcm")
              ) {
                schedulePcmAudio(part.inlineData.data, part.inlineData.mimeType);
              }
              if (typeof part.text === "string" && part.text.trim()) {
                interviewerBufferRef.current += part.text;
                setLiveCaption(stripControlTokens(interviewerBufferRef.current));
                if (part.text.includes("INTERVIEW_COMPLETE")) {
                  currentQuestionIndexRef.current = 5;
                  setTimeout(() => {
                    finishAndGrade();
                  }, 2600);
                }
              }
            }
          }

          if (serverContent.turnComplete) {
            flushTranscriptBuffers();
          }
        } catch (err) {
          console.warn("Error parsing Gemini Live message:", err);
        }
      };

      ws.onerror = () => {
        setErrorMsg("Connection error with the AI interviewer.");
        setStatus("error");
      };

      ws.onclose = () => {
        if (!isFinishingRef.current) {
          flushTranscriptBuffers();
        }
      };

      // 5. Setup 16kHz mono PCM microphone capture (ensure AudioContext is resumed!)
      const captureCtx = new AudioContext();
      if (captureCtx.state === "suspended") {
        await captureCtx.resume();
      }
      captureCtxRef.current = captureCtx;

      const micSource = captureCtx.createMediaStreamSource(stream);
      const processor = captureCtx.createScriptProcessor(4096, 1, 1);

      processor.onaudioprocess = (e) => {
        const inputData = e.inputBuffer.getChannelData(0);

        let sumSq = 0;
        for (let i = 0; i < inputData.length; i++) {
          sumSq += inputData[i] * inputData[i];
        }
        const rms = Math.sqrt(sumSq / inputData.length);
        setMicLevel(Math.min(1, rms * 5));

        if (
          isInterviewerSpeakingRef.current ||
          isMutedRef.current ||
          !setupCompleteRef.current ||
          !wsRef.current ||
          wsRef.current.readyState !== WebSocket.OPEN
        ) {
          return;
        }

        // Detect candidate speech activity for silence auto-advance
        if (rms > 0.015) {
          candidateSpokeInTurnRef.current = true;
          lastCandidateSpeechAtRef.current = Date.now();
          setSilenceCountdown(null);
        }

        const pcm16 = downsampleTo16kPcm(inputData, captureCtx.sampleRate);
        const base64Pcm = arrayBufferToBase64(pcm16.buffer as ArrayBuffer);

        wsRef.current.send(
          JSON.stringify({
            realtimeInput: {
              audio: {
                mimeType: "audio/pcm;rate=16000",
                data: base64Pcm,
              },
            },
          })
        );
      };

      const silentGain = captureCtx.createGain();
      silentGain.gain.value = 0;
      micSource.connect(processor);
      processor.connect(silentGain);
      silentGain.connect(captureCtx.destination);

      // 6. Send 1 low-res JPEG webcam frame every 3 seconds
      const frameCanvas = document.createElement("canvas");
      frameCanvas.width = 320;
      frameCanvas.height = 240;
      const frameCtx = frameCanvas.getContext("2d");

      frameIntervalRef.current = setInterval(() => {
        if (
          !setupCompleteRef.current ||
          !videoRef.current ||
          !frameCtx ||
          !wsRef.current ||
          wsRef.current.readyState !== WebSocket.OPEN
        ) {
          return;
        }
        const videoTrack = stream.getVideoTracks()[0];
        if (!videoTrack || !videoTrack.enabled) return;

        frameCtx.drawImage(videoRef.current, 0, 0, 320, 240);
        const dataUrl = frameCanvas.toDataURL("image/jpeg", 0.6);
        const base64Jpeg = dataUrl.split(",")[1];
        if (!base64Jpeg) return;

        wsRef.current.send(
          JSON.stringify({
            realtimeInput: {
              video: {
                mimeType: "image/jpeg",
                data: base64Jpeg,
              },
            },
          })
        );
      }, 3000);

      // 7. Auto-advance after 12 seconds of silence once candidate finishes speaking
      silenceIntervalRef.current = setInterval(() => {
        if (
          isFinishingRef.current ||
          isInterviewerSpeakingRef.current ||
          !setupCompleteRef.current ||
          !candidateSpokeInTurnRef.current
        ) {
          return;
        }

        const silentSec = Math.floor(
          (Date.now() - lastCandidateSpeechAtRef.current) / 1000
        );
        const hasSubstantiveAnswer =
          candidateBufferRef.current.trim().length >= 20;

        if (!hasSubstantiveAnswer) {
          setSilenceCountdown(null);
          return;
        }

        if (silentSec >= SILENCE_AUTO_ADVANCE_SECONDS) {
          advanceToNextQuestion();
        } else if (silentSec >= 2) {
          setSilenceCountdown(SILENCE_AUTO_ADVANCE_SECONDS - silentSec);
        } else {
          setSilenceCountdown(null);
        }
      }, 1000);
    } catch (err) {
      cleanupResources();
      setStatus("error");
      setErrorMsg(
        err instanceof Error
          ? err.message
          : "Could not access camera/microphone or start interview."
      );
    }
  }, [
    advanceToNextQuestion,
    cleanupResources,
    finishAndGrade,
    flushTranscriptBuffers,
    interviewId,
    schedulePcmAudio,
  ]);

  function toggleMute() {
    const next = !isMuted;
    isMutedRef.current = next;
    setIsMuted(next);
    if (mediaStreamRef.current) {
      mediaStreamRef.current
        .getAudioTracks()
        .forEach((track) => (track.enabled = !next));
    }
  }

  function toggleCamera() {
    const next = !isCameraOff;
    setIsCameraOff(next);
    if (mediaStreamRef.current) {
      mediaStreamRef.current
        .getVideoTracks()
        .forEach((track) => (track.enabled = !next));
    }
  }

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100">
      <header className="border-b border-slate-800/80 bg-slate-900/60 backdrop-blur">
        <div className="mx-auto flex max-w-7xl items-center justify-between px-6 py-3.5">
          <div className="flex items-center gap-3">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-indigo-600 text-xs font-bold text-white">
              AI
            </div>
            <div>
              <h1 className="text-sm font-semibold text-white">
                {meta?.candidate.targetRole || "Live Technical Interview"}
              </h1>
              <p className="text-xs text-slate-400">
                {meta?.candidate.name
                  ? `Candidate: ${meta.candidate.name}`
                  : "Preparing interview room..."}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-3">
            <span
              className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-medium ${
                status === "live"
                  ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-300"
                  : status === "connecting" || status === "finishing"
                  ? "border-amber-500/30 bg-amber-500/10 text-amber-300"
                  : status === "error"
                  ? "border-rose-500/30 bg-rose-500/10 text-rose-300"
                  : "border-slate-700 bg-slate-800 text-slate-300"
              }`}
            >
              <Radio className="h-3.5 w-3.5" />
              {status === "live"
                ? "Live Session"
                : status === "connecting"
                ? "Connecting..."
                : status === "finishing"
                ? "Grading Interview..."
                : status === "error"
                ? "Connection Issue"
                : "Ready to Join"}
            </span>

            {status === "live" && (
              <button
                type="button"
                onClick={finishAndGrade}
                className="inline-flex items-center gap-2 rounded-xl bg-rose-600 px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-rose-500"
              >
                <PhoneOff className="h-3.5 w-3.5" />
                Finish &amp; Grade Interview
              </button>
            )}
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-7xl px-6 py-6">
        {errorMsg && (
          <div className="mb-6 rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-sm text-rose-300">
            {errorMsg}
          </div>
        )}

        <div className="grid gap-6 lg:grid-cols-12">
          {/* Left Pane: 3D AI Interviewer */}
          <div className="lg:col-span-7">
            <InterviewerAvatar3D
              analyserNode={analyserNode}
              isSpeaking={isInterviewerSpeaking}
              caption={liveCaption}
            />
          </div>

          {/* Right Pane: Candidate Webcam + Mic Meter + Question Progress */}
          <div className="flex flex-col gap-5 lg:col-span-5">
            <div className="relative overflow-hidden rounded-2xl border border-slate-800 bg-slate-900 shadow-xl">
              <div className="relative aspect-[4/3] w-full bg-slate-950">
                <video
                  ref={videoRef}
                  autoPlay
                  muted
                  playsInline
                  className={`h-full w-full -scale-x-100 object-cover ${
                    isCameraOff ? "opacity-0" : "opacity-100"
                  }`}
                />
                {isCameraOff && (
                  <div className="absolute inset-0 flex items-center justify-center text-sm text-slate-400">
                    Camera is turned off
                  </div>
                )}

                <div className="absolute left-3.5 top-3.5 rounded-full border border-slate-700/80 bg-slate-950/75 px-3 py-1 text-xs font-medium text-slate-200 backdrop-blur">
                  You ({meta?.candidate.name || "Candidate"})
                </div>

                {silenceCountdown !== null && (
                  <div className="absolute bottom-3.5 left-3.5 rounded-full border border-amber-500/40 bg-slate-950/85 px-3 py-1 text-xs font-medium text-amber-300 backdrop-blur">
                    Next question in {silenceCountdown}s...
                  </div>
                )}
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-800 bg-slate-950/80 px-4 py-3">
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={toggleMute}
                    disabled={status !== "live"}
                    className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-medium transition-colors disabled:opacity-50 ${
                      isMuted
                        ? "border-rose-500/40 bg-rose-500/15 text-rose-300"
                        : "border-slate-700 bg-slate-900 text-slate-200 hover:bg-slate-800"
                    }`}
                  >
                    {isMuted ? (
                      <MicOff className="h-3.5 w-3.5" />
                    ) : (
                      <Mic className="h-3.5 w-3.5" />
                    )}
                    {isMuted ? "Muted" : "Mic On"}
                  </button>

                  <button
                    type="button"
                    onClick={toggleCamera}
                    disabled={status !== "live"}
                    className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-medium transition-colors disabled:opacity-50 ${
                      isCameraOff
                        ? "border-rose-500/40 bg-rose-500/15 text-rose-300"
                        : "border-slate-700 bg-slate-900 text-slate-200 hover:bg-slate-800"
                    }`}
                  >
                    {isCameraOff ? (
                      <VideoOff className="h-3.5 w-3.5" />
                    ) : (
                      <Video className="h-3.5 w-3.5" />
                    )}
                    {isCameraOff ? "Cam Off" : "Cam On"}
                  </button>

                  {status === "live" && (
                    <button
                      type="button"
                      onClick={advanceToNextQuestion}
                      disabled={isInterviewerSpeaking}
                      className="inline-flex items-center gap-1 rounded-xl border border-indigo-500/40 bg-indigo-500/15 px-3 py-1.5 text-xs font-medium text-indigo-200 transition-colors hover:bg-indigo-500/25 disabled:opacity-40"
                    >
                      <SkipForward className="h-3.5 w-3.5" />
                      Next
                    </button>
                  )}
                </div>

                <div className="flex items-center gap-2">
                  <span className="text-[11px] font-medium text-slate-400">
                    {isInterviewerSpeaking ? "Mic gated" : "Mic"}
                  </span>
                  <div className="h-2 w-20 overflow-hidden rounded-full bg-slate-800">
                    <div
                      className="h-full rounded-full bg-emerald-400 transition-all duration-75"
                      style={{
                        width: `${
                          isMuted || isInterviewerSpeaking
                            ? 0
                            : Math.round(micLevel * 100)
                        }%`,
                      }}
                    />
                  </div>
                </div>
              </div>

              {candidateCaption && (
                <div className="border-t border-slate-800/80 bg-slate-950/60 px-4 py-2 text-xs text-slate-400">
                  <span className="font-semibold text-emerald-400">Heard:</span>{" "}
                  {candidateCaption}
                </div>
              )}
            </div>

            {status === "idle" || status === "error" ? (
              <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-5">
                <h2 className="text-base font-semibold text-white">
                  Ready to begin your interview?
                </h2>
                <p className="mt-1 text-xs leading-relaxed text-slate-400">
                  Clicking below will enable your camera and microphone and
                  connect you to the AI Technical Interviewer for your live
                  session.
                </p>
                <button
                  type="button"
                  onClick={startInterviewSession}
                  className="mt-4 flex w-full items-center justify-center gap-2 rounded-xl bg-indigo-600 px-4 py-3 text-sm font-semibold text-white shadow-lg shadow-indigo-600/20 transition-colors hover:bg-indigo-500"
                >
                  Join Live Interview
                </button>
              </div>
            ) : status === "connecting" || status === "finishing" ? (
              <div className="flex items-center justify-center gap-3 rounded-2xl border border-slate-800 bg-slate-900/70 p-6 text-sm text-slate-300">
                <Loader2 className="h-5 w-5 animate-spin text-indigo-400" />
                {status === "connecting"
                  ? "Initializing camera, microphone & AI interviewer..."
                  : "Submitting transcript and generating final grade..."}
              </div>
            ) : null}

            {/* Session Status Card (never reveals total question count) */}
            <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-5">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-semibold text-white">
                  Interview Session
                </h2>
                <span className="inline-flex items-center gap-1.5 text-xs font-medium text-indigo-400">
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  {status === "live"
                    ? "In Progress"
                    : status === "finishing"
                    ? "Evaluating..."
                    : "Waiting to Start"}
                </span>
              </div>
              <p className="mt-2 text-xs leading-relaxed text-slate-400">
                Take your time when thinking through each response. If you pause
                for 5 seconds after finishing an answer, the interviewer will
                automatically move to the next topic.
              </p>
            </div>
          </div>
        </div>
      </main>
    </div>
  );
}
