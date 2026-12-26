"use client";

import { useEffect, useRef, useState } from "react";
import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { Mic, Sparkles } from "lucide-react";

interface InterviewerAvatar3DProps {
  analyserNode: AnalyserNode | null;
  isSpeaking: boolean;
  caption?: string;
}

interface MorphBinding {
  mesh: THREE.Mesh;
  index: number;
  weight: number;
}

const MOUTH_MORPH_CANDIDATES: Array<[RegExp, number]> = [
  [/^jawopen$/i, 0.85],
  [/^mouthopen$/i, 0.85],
  [/^viseme_aa$/i, 0.75],
  [/^viseme_o$/i, 0.55],
  [/^mouthfunnel$/i, 0.35],
  [/jaw.*open/i, 0.8],
  [/mouth.*open/i, 0.8],
];

const BLINK_MORPH_CANDIDATES = [
  /^eyeblinkleft$/i,
  /^eyeblinkright$/i,
  /^blink$/i,
  /^eyesclosed$/i,
  /eye.*blink/i,
];

export default function InterviewerAvatar3D({
  analyserNode,
  isSpeaking,
  caption,
}: InterviewerAvatar3DProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const analyserRef = useRef<AnalyserNode | null>(analyserNode);
  const isSpeakingRef = useRef<boolean>(isSpeaking);

  const [modelReady, setModelReady] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  useEffect(() => {
    analyserRef.current = analyserNode;
  }, [analyserNode]);

  useEffect(() => {
    isSpeakingRef.current = isSpeaking;
  }, [isSpeaking]);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    let cancelled = false;
    let rafId = 0;

    const width = container.clientWidth || 640;
    const height = container.clientHeight || 480;

    const scene = new THREE.Scene();
    scene.background = new THREE.Color("#0f172a");

    const camera = new THREE.PerspectiveCamera(32, width / height, 0.05, 100);
    camera.position.set(0, 0, 2.2);

    const renderer = new THREE.WebGLRenderer({
      antialias: true,
      powerPreference: "high-performance",
    });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.setSize(width, height);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.08;

    renderer.domElement.className = "h-full w-full block";
    container.innerHTML = "";
    container.appendChild(renderer.domElement);

    // Studio three-point lighting
    const ambientLight = new THREE.AmbientLight(0xffffff, 1.15);
    scene.add(ambientLight);

    const keyLight = new THREE.DirectionalLight(0xfff8f0, 1.65);
    keyLight.position.set(1.5, 2.0, 2.5);
    scene.add(keyLight);

    const fillLight = new THREE.DirectionalLight(0xc7d2fe, 0.75);
    fillLight.position.set(-2.0, 0.8, 1.5);
    scene.add(fillLight);

    const rimLight = new THREE.DirectionalLight(0x818cf8, 0.65);
    rimLight.position.set(0, 1.5, -2.5);
    scene.add(rimLight);

    const mouthBindings: MorphBinding[] = [];
    const blinkBindings: MorphBinding[] = [];
    let jawBone: THREE.Object3D | null = null;
    let jawBaseRotX = 0;
    let headBone: THREE.Object3D | null = null;
    let headBaseRotY = 0;
    let headBaseRotX = 0;
    let rootGroup: THREE.Group | null = null;
    let baseRootY = 0;

    const loader = new GLTFLoader();
    loader.load(
      "/passport%20photo.glb",
      (gltf) => {
        if (cancelled) return;

        const model = gltf.scene;
        const wrapper = new THREE.Group();
        wrapper.add(model);

        // Normalize model scale & center it nicely in the video call frame
        const box = new THREE.Box3().setFromObject(model);
        const size = new THREE.Vector3();
        const center = new THREE.Vector3();
        box.getSize(size);
        box.getCenter(center);

        const maxDim = Math.max(size.x, size.y, size.z, 0.001);
        const targetHeight = 1.35;
        const scale = targetHeight / maxDim;
        model.scale.setScalar(scale);

        // Recompute bounds after scaling
        const scaledBox = new THREE.Box3().setFromObject(model);
        const scaledCenter = new THREE.Vector3();
        const scaledSize = new THREE.Vector3();
        scaledBox.getCenter(scaledCenter);
        scaledBox.getSize(scaledSize);

        model.position.x -= scaledCenter.x;
        model.position.y -= scaledCenter.y;
        model.position.z -= scaledCenter.z;

        // Position camera to frame upper body/head naturally
        const frameOffsetY = scaledSize.y * 0.08;
        camera.position.set(0, frameOffsetY, 2.25);
        camera.lookAt(0, frameOffsetY, 0);

        // Inspect meshes & bones for facial animation targets
        model.traverse((obj) => {
          if (obj instanceof THREE.Mesh && obj.morphTargetDictionary && obj.morphTargetInfluences) {
            for (const [name, index] of Object.entries(obj.morphTargetDictionary)) {
              for (const [pattern, weight] of MOUTH_MORPH_CANDIDATES) {
                if (pattern.test(name)) {
                  mouthBindings.push({ mesh: obj, index, weight });
                  break;
                }
              }
              if (BLINK_MORPH_CANDIDATES.some((pat) => pat.test(name))) {
                blinkBindings.push({ mesh: obj, index, weight: 1 });
              }
            }
          }

          if (!jawBone && /^(mixamorig)?jaw$/i.test(obj.name)) {
            jawBone = obj;
            jawBaseRotX = obj.rotation.x;
          }
          if (!headBone && /^(mixamorig)?head$/i.test(obj.name)) {
            headBone = obj;
            headBaseRotY = obj.rotation.y;
            headBaseRotX = obj.rotation.x;
          }
        });

        baseRootY = wrapper.position.y;
        rootGroup = wrapper;
        scene.add(wrapper);
        setModelReady(true);
      },
      undefined,
      (err) => {
        console.error("Failed to load passport photo.glb:", err);
        if (!cancelled) {
          setLoadError("Could not load 3D interviewer model.");
        }
      }
    );

    const handleResize = () => {
      if (!container) return;
      const w = container.clientWidth || 640;
      const h = container.clientHeight || 480;
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
    };
    window.addEventListener("resize", handleResize);

    const timeBuffer = new Uint8Array(256);
    let smoothedOpen = 0;
    let nextBlinkAt = performance.now() + 2800;
    let blinkStart = -1;

    const animate = (now: number) => {
      rafId = requestAnimationFrame(animate);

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
        rawEnergy = Math.min(1, Math.max(0, (rms - 0.008) * 10.5));
      }

      const alpha = rawEnergy > smoothedOpen ? 0.45 : 0.22;
      smoothedOpen = smoothedOpen * (1 - alpha) + rawEnergy * alpha;

      // Drive mouth morph targets or jaw bone
      for (const binding of mouthBindings) {
        if (binding.mesh.morphTargetInfluences) {
          binding.mesh.morphTargetInfluences[binding.index] =
            smoothedOpen * binding.weight;
        }
      }
      if (jawBone) {
        jawBone.rotation.x = jawBaseRotX + smoothedOpen * 0.22;
      }

      // Drive eye blink morph targets
      let blinkVal = 0;
      if (now >= nextBlinkAt && blinkStart < 0) {
        blinkStart = now;
      }
      if (blinkStart >= 0) {
        const elapsed = now - blinkStart;
        const duration = 140;
        if (elapsed >= duration) {
          blinkStart = -1;
          nextBlinkAt = now + 3000 + Math.random() * 2800;
        } else {
          blinkVal = Math.sin((elapsed / duration) * Math.PI);
        }
      }
      for (const binding of blinkBindings) {
        if (binding.mesh.morphTargetInfluences) {
          binding.mesh.morphTargetInfluences[binding.index] = blinkVal;
        }
      }

      // Subtle natural breathing & idle/speaking presence
      const t = now * 0.001;
      if (headBone) {
        headBone.rotation.y = headBaseRotY + Math.sin(t * 0.65) * 0.03;
        headBone.rotation.x =
          headBaseRotX +
          Math.sin(t * 0.9) * 0.015 +
          (isSpeakingRef.current ? smoothedOpen * 0.03 : 0);
      } else if (rootGroup) {
        rootGroup.position.y = baseRootY + Math.sin(t * 1.1) * 0.006;
        rootGroup.rotation.y = Math.sin(t * 0.6) * 0.035;
        rootGroup.rotation.x = isSpeakingRef.current
          ? Math.sin(t * 2.2) * smoothedOpen * 0.025
          : Math.sin(t * 0.8) * 0.008;
      }

      rimLight.intensity = isSpeakingRef.current ? 0.65 + smoothedOpen * 0.9 : 0.65;

      renderer.render(scene, camera);
    };

    rafId = requestAnimationFrame(animate);

    return () => {
      cancelled = true;
      cancelAnimationFrame(rafId);
      window.removeEventListener("resize", handleResize);
      scene.traverse((obj) => {
        if (obj instanceof THREE.Mesh) {
          obj.geometry.dispose();
          if (Array.isArray(obj.material)) {
            obj.material.forEach((m) => m.dispose());
          } else {
            obj.material.dispose();
          }
        }
      });
      renderer.dispose();
    };
  }, []);

  return (
    <div className="relative flex flex-col overflow-hidden rounded-2xl border border-slate-800 bg-slate-900 shadow-2xl">
      <div className="relative aspect-[4/3] w-full overflow-hidden bg-slate-950">
        <div ref={containerRef} className="h-full w-full" />

        {!modelReady && !loadError && (
          <div className="absolute inset-0 flex items-center justify-center bg-slate-950 text-sm text-slate-400">
            Loading 3D interviewer...
          </div>
        )}

        {loadError && (
          <div className="absolute inset-0 flex items-center justify-center bg-slate-950 px-6 text-center text-sm text-rose-300">
            {loadError}
          </div>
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
