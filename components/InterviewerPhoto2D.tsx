"use client";

import { useEffect, useRef, useState } from "react";
import { Mic, Sparkles } from "lucide-react";

interface InterviewerPhoto2DProps {
  analyserNode: AnalyserNode | null;
  isSpeaking: boolean;
  caption?: string;
}

interface Point {
  x: number;
  y: number;
}

interface EyeBox {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  centerX: number;
  width: number;
  height: number;
  lidColor: string;
}

interface DetectedRig {
  upperInnerLip: Point[];
  lowerInnerLip: Point[];
  mouthCenterX: number;
  mouthCenterY: number;
  mouthWidth: number;
  upperInnerY: number;
  lowerLipY: number;
  chinY: number;
  leftJawX: number;
  rightJawX: number;
  faceHeight: number;
  leftEye: EyeBox;
  rightEye: EyeBox;
}

const UPPER_INNER_LIP_IDX = [78, 191, 80, 81, 82, 13, 312, 311, 310, 415, 308];
const LOWER_INNER_LIP_IDX = [78, 95, 88, 178, 87, 14, 317, 402, 318, 324, 308];
const LEFT_EYE_IDX = [33, 160, 158, 133, 153, 144];
const RIGHT_EYE_IDX = [362, 385, 387, 263, 373, 380];

const CANVAS_W = 640;
const CANVAS_H = 480;

function sampleSkinColor(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number
): string {
  const px = Math.max(0, Math.min(CANVAS_W - 1, Math.round(x)));
  const py = Math.max(0, Math.min(CANVAS_H - 1, Math.round(y)));
  const d = ctx.getImageData(px, py, 1, 1).data;
  return `rgb(${d[0]}, ${d[1]}, ${d[2]})`;
}

function computeEyeBox(pts: Point[], lidColor: string): EyeBox {
  const xs = pts.map((p) => p.x);
  const ys = pts.map((p) => p.y);
  const minX = Math.min(...xs);
  const maxX = Math.max(...xs);
  const minY = Math.min(...ys);
  const maxY = Math.max(...ys);
  return {
    minX,
    maxX,
    minY,
    maxY,
    centerX: (minX + maxX) / 2,
    width: Math.max(8, maxX - minX),
    height: Math.max(4, maxY - minY),
    lidColor,
  };
}

function traceSmoothPolygon(ctx: CanvasRenderingContext2D, pts: Point[]) {
  if (pts.length < 3) return;
  ctx.beginPath();
  ctx.moveTo(pts[0].x, pts[0].y);
  for (let i = 1; i < pts.length; i++) {
    const prev = pts[i - 1];
    const curr = pts[i];
    const midX = (prev.x + curr.x) / 2;
    const midY = (prev.y + curr.y) / 2;
    ctx.quadraticCurveTo(prev.x, prev.y, midX, midY);
  }
  ctx.closePath();
}

export default function InterviewerPhoto2D({
  analyserNode,
  isSpeaking,
  caption,
}: InterviewerPhoto2DProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const sourceCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const rigRef = useRef<DetectedRig | null>(null);
  const analyserRef = useRef<AnalyserNode | null>(analyserNode);
  const isSpeakingRef = useRef<boolean>(isSpeaking);

  const [fallbackRing, setFallbackRing] = useState(false);
  const [energyLevel, setEnergyLevel] = useState(0);
  const [imageReady, setImageReady] = useState(false);

  useEffect(() => {
    analyserRef.current = analyserNode;
  }, [analyserNode]);

  useEffect(() => {
    isSpeakingRef.current = isSpeaking;
  }, [isSpeaking]);

  useEffect(() => {
    let cancelled = false;

    async function initPortraitAndLandmarks() {
      const img = new Image();
      img.crossOrigin = "anonymous";

      const loadImage = (src: string) =>
        new Promise<HTMLImageElement>((resolve, reject) => {
          img.onload = () => resolve(img);
          img.onerror = () => reject(new Error(`Failed to load ${src}`));
          img.src = src;
        });

      let loadedImg: HTMLImageElement;
      try {
        loadedImg = await loadImage("/interviewer.jpg");
      } catch {
        try {
          loadedImg = await loadImage("/interviewer.png");
        } catch {
          if (!cancelled) setFallbackRing(true);
          return;
        }
      }

      if (cancelled) return;

      const offscreen = document.createElement("canvas");
      offscreen.width = CANVAS_W;
      offscreen.height = CANVAS_H;
      const offCtx = offscreen.getContext("2d", { willReadFrequently: true });
      if (!offCtx) return;

      const bgGrad = offCtx.createLinearGradient(0, 0, 0, CANVAS_H);
      bgGrad.addColorStop(0, "#f8fafc");
      bgGrad.addColorStop(1, "#e2e8f0");
      offCtx.fillStyle = bgGrad;
      offCtx.fillRect(0, 0, CANVAS_W, CANVAS_H);

      const baseScale = Math.min(
        CANVAS_W / loadedImg.width,
        CANVAS_H / loadedImg.height
      );
      const scale = baseScale * 0.96;
      const drawW = loadedImg.width * scale;
      const drawH = loadedImg.height * scale;
      const offsetX = (CANVAS_W - drawW) / 2;
      const offsetY = CANVAS_H - drawH;

      offCtx.imageSmoothingEnabled = true;
      offCtx.imageSmoothingQuality = "high";
      offCtx.drawImage(loadedImg, offsetX, offsetY, drawW, drawH);

      sourceCanvasRef.current = offscreen;
      setImageReady(true);

      try {
        const vision = await import("@mediapipe/tasks-vision");
        const filesetResolver = await vision.FilesetResolver.forVisionTasks(
          "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@latest/wasm"
        );

        const modelAssetPath =
          "https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task";

        const origConsoleError = console.error;
        console.error = (...args: unknown[]) => {
          const first = typeof args[0] === "string" ? args[0] : "";
          if (
            first.includes("INFO: Created TensorFlow Lite") ||
            first.includes("TensorFlow Lite XNNPACK delegate")
          ) {
            return;
          }
          origConsoleError.apply(console, args);
        };

        let result;
        try {
          let landmarker;
          try {
            landmarker = await vision.FaceLandmarker.createFromOptions(
              filesetResolver,
              {
                baseOptions: { modelAssetPath, delegate: "GPU" },
                runningMode: "IMAGE",
                numFaces: 1,
              }
            );
          } catch {
            landmarker = await vision.FaceLandmarker.createFromOptions(
              filesetResolver,
              {
                baseOptions: { modelAssetPath, delegate: "CPU" },
                runningMode: "IMAGE",
                numFaces: 1,
              }
            );
          }

          result = landmarker.detect(offscreen);
          landmarker.close();
        } finally {
          console.error = origConsoleError;
        }

        if (cancelled) return;

        const landmarks = result.faceLandmarks?.[0];
        if (!landmarks || landmarks.length < 468) {
          setFallbackRing(true);
          return;
        }

        const toPt = (idx: number): Point => ({
          x: landmarks[idx].x * CANVAS_W,
          y: landmarks[idx].y * CANVAS_H,
        });

        const leftCorner = toPt(61);
        const rightCorner = toPt(291);
        const upperInner = toPt(13);
        const lowerInner = toPt(14);
        const lowerOuter = toPt(17);
        const chin = toPt(152);
        const forehead = toPt(10);
        const leftJaw = toPt(172);
        const rightJaw = toPt(397);

        const leftEyePts = LEFT_EYE_IDX.map(toPt);
        const rightEyePts = RIGHT_EYE_IDX.map(toPt);
        const leftEyeLidColor = sampleSkinColor(
          offCtx,
          (leftEyePts[0].x + leftEyePts[3].x) / 2,
          Math.min(...leftEyePts.map((p) => p.y)) - 2
        );
        const rightEyeLidColor = sampleSkinColor(
          offCtx,
          (rightEyePts[0].x + rightEyePts[3].x) / 2,
          Math.min(...rightEyePts.map((p) => p.y)) - 2
        );

        rigRef.current = {
          upperInnerLip: UPPER_INNER_LIP_IDX.map(toPt),
          lowerInnerLip: LOWER_INNER_LIP_IDX.map(toPt),
          mouthCenterX: (leftCorner.x + rightCorner.x) / 2,
          mouthCenterY: (upperInner.y + lowerInner.y) / 2,
          mouthWidth: Math.max(18, rightCorner.x - leftCorner.x),
          upperInnerY: upperInner.y,
          lowerLipY: lowerOuter.y,
          chinY: chin.y,
          leftJawX: Math.min(leftCorner.x - 16, leftJaw.x),
          rightJawX: Math.max(rightCorner.x + 16, rightJaw.x),
          faceHeight: Math.max(60, chin.y - forehead.y),
          leftEye: computeEyeBox(leftEyePts, leftEyeLidColor),
          rightEye: computeEyeBox(rightEyePts, rightEyeLidColor),
        };
        setFallbackRing(false);
      } catch (err) {
        console.warn("MediaPipe FaceLandmarker fallback activated:", err);
        if (!cancelled) setFallbackRing(true);
      }
    }

    initPortraitAndLandmarks();
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    let rafId = 0;
    let smoothedOpen = 0;
    let nextBlinkAt = performance.now() + 2600;
    let blinkStart = -1;
    let frameCounter = 0;

    const timeBuffer = new Uint8Array(256);

    const render = (now: number) => {
      rafId = requestAnimationFrame(render);

      const canvas = canvasRef.current;
      const src = sourceCanvasRef.current;
      if (!canvas || !src) return;
      const ctx = canvas.getContext("2d");
      if (!ctx) return;

      // 1. Instantaneous time-domain RMS for crisp syllable-accurate lip sync
      let rawEnergy = 0;
      const analyser = analyserRef.current;
      if (analyser && isSpeakingRef.current) {
        const len = Math.min(timeBuffer.length, analyser.fftSize);
        analyser.getByteTimeDomainData(timeBuffer);
        let sumSq = 0;
        for (let i = 0; i < len; i++) {
          const v = (timeBuffer[i] - 128) / 128;
          sumSq += v * v;
        }
        const rms = Math.sqrt(sumSq / len);
        rawEnergy = Math.min(1, Math.max(0, (rms - 0.008) * 11));
      }

      // Crisp attack on syllables, smooth release between words
      const alpha = rawEnergy > smoothedOpen ? 0.48 : 0.22;
      smoothedOpen = smoothedOpen * (1 - alpha) + rawEnergy * alpha;

      frameCounter++;
      if (frameCounter % 4 === 0) {
        setEnergyLevel(smoothedOpen);
      }

      // 2. Rock-steady portrait with only a subtle 0.4px breathing motion (no juggling)
      const t = now * 0.001;
      const breathY = Math.sin(t * 1.1) * 0.4;

      ctx.clearRect(0, 0, CANVAS_W, CANVAS_H);
      ctx.save();
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = "high";
      ctx.translate(0, breathY);

      ctx.drawImage(src, 0, 0);

      const rig = rigRef.current;
      if (rig) {
        // 3. Clearly visible, natural lower-lip & chin motion
        const jawDrop = Math.min(11, smoothedOpen * rig.faceHeight * 0.058);

        if (jawDrop > 0.5) {
          const regionLeft = Math.max(0, rig.leftJawX);
          const regionRight = Math.min(CANVAS_W, rig.rightJawX);
          const regionWidth = Math.max(20, regionRight - regionLeft);
          const startY = rig.upperInnerY + 1;
          const endY = Math.min(CANVAS_H - 2, rig.chinY + 18);
          const regionH = Math.max(12, endY - startY);

          ctx.save();
          ctx.beginPath();
          ctx.ellipse(
            rig.mouthCenterX,
            (startY + endY) / 2,
            regionWidth * 0.48,
            regionH * 0.5,
            0,
            0,
            Math.PI * 2
          );
          ctx.clip();

          const stripH = 2;
          for (let sy = startY; sy < endY; sy += stripH) {
            const v = Math.max(0, Math.min(1, (sy - startY) / regionH));
            const vertWeight = Math.pow(1 - v, 1.35);
            const dy = jawDrop * vertWeight;

            ctx.drawImage(
              src,
              regionLeft,
              sy,
              regionWidth,
              stripH + 1,
              regionLeft,
              sy + dy,
              regionWidth,
              stripH + 2
            );
          }
          ctx.restore();

          // Soft, subtle lip-parting shadow clipped to inner lip contour
          const shiftedLowerInner = rig.lowerInnerLip.map((p, idx) => {
            const tEdge = idx / Math.max(1, rig.lowerInnerLip.length - 1);
            const cornerWeight = Math.sin(Math.PI * tEdge);
            return {
              x: p.x,
              y: p.y + jawDrop * (0.25 + 0.75 * cornerWeight),
            };
          });
          const mouthPoly = [
            ...rig.upperInnerLip,
            ...[...shiftedLowerInner].reverse(),
          ];

          ctx.save();
          traceSmoothPolygon(ctx, mouthPoly);
          ctx.clip();

          const minY = Math.min(...rig.upperInnerLip.map((p) => p.y));
          const maxY = Math.max(...shiftedLowerInner.map((p) => p.y));
          const oralGrad = ctx.createLinearGradient(0, minY, 0, maxY);
          oralGrad.addColorStop(0, "rgba(30, 10, 14, 0.86)");
          oralGrad.addColorStop(0.55, "rgba(22, 6, 10, 0.90)");
          oralGrad.addColorStop(1, "rgba(76, 36, 42, 0.42)");
          ctx.fillStyle = oralGrad;
          ctx.fillRect(
            rig.mouthCenterX - rig.mouthWidth,
            minY - 2,
            rig.mouthWidth * 2,
            maxY - minY + 4
          );
          ctx.restore();
        }

        // 4. Natural periodic eye blink
        if (now >= nextBlinkAt && blinkStart < 0) {
          blinkStart = now;
        }
        if (blinkStart >= 0) {
          const elapsed = now - blinkStart;
          const blinkDuration = 120;
          if (elapsed >= blinkDuration) {
            blinkStart = -1;
            nextBlinkAt = now + 3000 + Math.random() * 2800;
          } else {
            const phase = Math.sin((elapsed / blinkDuration) * Math.PI);

            const drawNaturalBlink = (eye: EyeBox) => {
              const closeH = eye.height * phase * 0.96;
              if (closeH < 1) return;

              ctx.save();
              ctx.beginPath();
              ctx.ellipse(
                eye.centerX,
                (eye.minY + eye.maxY) / 2,
                eye.width * 0.53,
                eye.height * 0.53,
                0,
                0,
                Math.PI * 2
              );
              ctx.clip();

              const lidGrad = ctx.createLinearGradient(
                0,
                eye.minY - 1,
                0,
                eye.minY + closeH + 2
              );
              lidGrad.addColorStop(0, eye.lidColor);
              lidGrad.addColorStop(0.85, eye.lidColor);
              lidGrad.addColorStop(1, "rgba(38, 26, 22, 0.48)");

              ctx.globalAlpha = 0.84 * phase;
              ctx.fillStyle = lidGrad;
              ctx.fillRect(
                eye.minX - 2,
                eye.minY - 1,
                eye.width + 4,
                closeH + 2
              );
              ctx.restore();
            };

            drawNaturalBlink(rig.leftEye);
            drawNaturalBlink(rig.rightEye);
          }
        }
      }

      ctx.restore();
    };

    rafId = requestAnimationFrame(render);
    return () => cancelAnimationFrame(rafId);
  }, []);

  const ringGlow =
    fallbackRing && isSpeaking
      ? `0 0 ${16 + energyLevel * 28}px rgba(99, 102, 241, ${
          0.35 + energyLevel * 0.55
        })`
      : undefined;

  return (
    <div className="relative flex flex-col overflow-hidden rounded-2xl border border-slate-800 bg-slate-900 shadow-2xl">
      <div
        className="relative aspect-[4/3] w-full overflow-hidden bg-slate-950 transition-shadow duration-150"
        style={{
          boxShadow: ringGlow,
        }}
      >
        <canvas
          ref={canvasRef}
          width={CANVAS_W}
          height={CANVAS_H}
          className={`h-full w-full object-contain transition-transform duration-150 ${
            fallbackRing && isSpeaking ? "scale-[1.015]" : ""
          }`}
        />

        {!imageReady && (
          <div className="absolute inset-0 flex items-center justify-center bg-slate-950 text-sm text-slate-400">
            Loading interviewer avatar...
          </div>
        )}

        {fallbackRing && (
          <div
            className="pointer-events-none absolute inset-0 rounded-2xl border-2 transition-opacity duration-150"
            style={{
              borderColor: isSpeaking
                ? `rgba(129, 140, 248, ${0.4 + energyLevel * 0.6})`
                : "rgba(51, 65, 85, 0.4)",
            }}
          />
        )}

        <div className="absolute left-3.5 top-3.5 flex items-center gap-2 rounded-full border border-slate-700/80 bg-slate-950/75 px-3 py-1 text-xs font-medium text-slate-200 backdrop-blur">
          <span
            className={`h-2 w-2 rounded-full ${
              isSpeaking ? "animate-pulse bg-emerald-400" : "bg-indigo-400"
            }`}
          />
          AI Technical Interviewer
        </div>

        {isSpeaking && (
          <div className="absolute bottom-3.5 right-3.5 flex items-center gap-1.5 rounded-full border border-indigo-500/40 bg-indigo-600/80 px-2.5 py-1 text-xs font-medium text-white backdrop-blur">
            <Mic className="h-3.5 w-3.5 animate-pulse" />
            Speaking
          </div>
        )}
      </div>

      <div className="border-t border-slate-800 bg-slate-950/90 px-4 py-3">
        <div className="mb-1 flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-indigo-400">
          <Sparkles className="h-3 w-3" />
          Live Captions
        </div>
        <p className="min-h-[2.75rem] text-sm leading-relaxed text-slate-200">
          {caption?.trim()
            ? caption
            : "Waiting for the interviewer to begin..."}
        </p>
      </div>
    </div>
  );
}
