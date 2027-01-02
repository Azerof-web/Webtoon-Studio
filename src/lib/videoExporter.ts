import type {
  CameraMode,
  ExtraAudioTrack,
  LangCode,
  SceneAudio,
  SceneItem,
  TimelineClip,
  TransitionMode,
  VideoFormat,
} from "../types/studio";
import { loadImageElement } from "./chapterImport";

export const TRANSITION_SEC = 0.4;

export function getClipStarts(clips: TimelineClip[]): number[] {
  const starts: number[] = [];
  let acc = 0;
  for (const c of clips) {
    starts.push(acc);
    acc += Math.max(0.5, c.dur);
  }
  return starts;
}

export function getSceneFirstStartMap(clips: TimelineClip[]): Record<string, number> {
  const map: Record<string, number> = {};
  let acc = 0;
  for (const c of clips) {
    if (!(c.sceneId in map)) {
      map[c.sceneId] = acc;
    }
    acc += Math.max(0.5, c.dur);
  }
  return map;
}

export function getTotalTimelineDuration(clips: TimelineClip[]): number {
  return clips.reduce((sum, c) => sum + Math.max(0.5, c.dur), 0);
}

/** Resolve o instante de início de cada narração (usa posição manual se existir; senão usa início do clipe). */
export function resolveNarrationStart(
  sceneId: string,
  firstStarts: Record<string, number>,
  manualStarts?: Record<string, number>
): number | null {
  if (manualStarts && typeof manualStarts[sceneId] === "number" && Number.isFinite(manualStarts[sceneId])) {
    return Math.max(0, manualStarts[sceneId]);
  }
  if (sceneId in firstStarts) {
    return firstStarts[sceneId];
  }
  return null;
}

export interface NarrationOverlap {
  prevSceneId: string;
  nextSceneId: string;
  overlapSec: number;
}

/** Detecta quaisquer clipes de narração que estejam se sobrepondo no tempo. */
export function findNarrationOverlaps(
  items: Array<{ sceneId: string; start: number; dur: number }>
): NarrationOverlap[] {
  const sorted = [...items].sort((a, b) => a.start - b.start);
  const overlaps: NarrationOverlap[] = [];
  for (let i = 1; i < sorted.length; i++) {
    const prev = sorted[i - 1];
    const curr = sorted[i];
    const prevEnd = prev.start + prev.dur;
    if (curr.start < prevEnd - 0.02) {
      overlaps.push({
        prevSceneId: prev.sceneId,
        nextSceneId: curr.sceneId,
        overlapSec: Math.round((prevEnd - curr.start) * 100) / 100,
      });
    }
  }
  return overlaps;
}

function easeCosine(t: number): number {
  const clamped = Math.max(0, Math.min(1, t));
  return 0.5 - 0.5 * Math.cos(Math.PI * clamped);
}

/**
 * Desenha uma única cena com fundo espelhado desfocado, enquadramento inteligente
 * (scroll vertical para tiras longas ou zoom Ken Burns suave para painéis padrão).
 */
export function drawSceneFrame(
  ctx: CanvasRenderingContext2D,
  img: HTMLImageElement,
  w: number,
  h: number,
  localProgress: number,
  camera: CameraMode,
  clipIndex: number,
  alpha = 1
): void {
  if (alpha <= 0) return;
  ctx.save();
  ctx.globalAlpha = Math.max(0, Math.min(1, alpha));

  const iw = img.naturalWidth || 1;
  const ih = img.naturalHeight || 1;

  // Fundo espelhado desfocado e levemente escurecido
  ctx.save();
  ctx.filter = "blur(18px) brightness(0.72)";
  const bgScale = Math.max(w / iw, h / ih) * 1.12;
  const bw = iw * bgScale;
  const bh = ih * bgScale;
  ctx.translate(w / 2, h / 2);
  ctx.scale(-1, 1);
  ctx.drawImage(img, -bw / 2, -bh / 2, bw, bh);
  ctx.restore();

  // Sutil vinheta de contraste
  ctx.fillStyle = "rgba(12, 14, 18, 0.24)";
  ctx.fillRect(0, 0, w, h);

  const p = easeCosine(localProgress);
  const fw = Math.min(w, h);
  const isTallStrip = ih * (fw / iw) > h * 1.15;

  if (isTallStrip) {
    // Scroll vertical suave em tiras compridas
    const scale = fw / iw;
    const drawnH = ih * scale;
    const maxOffset = Math.max(0, drawnH - h);
    const offsetY = camera === "parada" ? maxOffset / 2 : maxOffset * p;
    ctx.drawImage(img, (w - fw) / 2, -offsetY, fw, drawnH);
  } else {
    // Enquadramento central + zoom Ken Burns suave alternado
    const baseScale = Math.min((w * 0.92) / iw, (h * 0.92) / ih);
    const z =
      camera === "parada"
        ? 0
        : camera === "zoom"
        ? p
        : clipIndex % 2 === 0
        ? p
        : 1 - p;
    const zoomFactor = 1 + 0.08 * z;
    const dw = iw * baseScale * zoomFactor;
    const dh = ih * baseScale * zoomFactor;
    const dx = (w - dw) / 2;
    const dy = (h - dh) / 2;

    ctx.save();
    ctx.shadowColor = "rgba(0,0,0,0.45)";
    ctx.shadowBlur = 24;
    ctx.drawImage(img, dx, dy, dw, dh);
    ctx.restore();
  }

  ctx.restore();
}

/** Renderiza o quadro composto no tempo `t`, aplicando a transição entre clipes. */
export function renderTimelineAt(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  t: number,
  clips: TimelineClip[],
  imageMap: Record<string, HTMLImageElement>,
  camera: CameraMode,
  transition: TransitionMode
): void {
  ctx.fillStyle = "#0b0d10";
  ctx.fillRect(0, 0, w, h);

  if (clips.length === 0) return;

  const starts = getClipStarts(clips);
  let idx = clips.findIndex((c, i) => t < starts[i] + c.dur);
  if (idx < 0) idx = clips.length - 1;

  const clip = clips[idx];
  const img = imageMap[clip.sceneId];
  const start = starts[idx];
  const localT = t - start;
  const localP = localT / Math.max(0.5, clip.dur);

  const transDur = transition === "corte" ? 0.02 : TRANSITION_SEC;
  if (idx > 0 && localT < transDur && transition !== "corte") {
    const prevClip = clips[idx - 1];
    const prevImg = imageMap[prevClip.sceneId];
    const fade = easeCosine(localT / transDur);

    if (prevImg) {
      drawSceneFrame(ctx, prevImg, w, h, 1, camera, idx - 1, 1);
    }

    if (img) {
      const effect =
        transition === "suave"
          ? "fade"
          : ["fade", "slideLeft", "circleOpen", "slideUp"][(idx - 1) % 4];

      if (effect === "fade") {
        drawSceneFrame(ctx, img, w, h, localP, camera, idx, fade);
      } else if (effect === "slideLeft") {
        ctx.save();
        ctx.translate((1 - fade) * w, 0);
        drawSceneFrame(ctx, img, w, h, localP, camera, idx, 1);
        ctx.restore();
      } else if (effect === "slideUp") {
        ctx.save();
        ctx.translate(0, (1 - fade) * h);
        drawSceneFrame(ctx, img, w, h, localP, camera, idx, 1);
        ctx.restore();
      } else if (effect === "circleOpen") {
        const radius = fade * Math.hypot(w, h) * 0.6;
        ctx.save();
        ctx.beginPath();
        ctx.arc(w / 2, h / 2, Math.max(1, radius), 0, Math.PI * 2);
        ctx.clip();
        drawSceneFrame(ctx, img, w, h, localP, camera, idx, 1);
        ctx.restore();
      }
    }
    return;
  }

  if (img) {
    drawSceneFrame(ctx, img, w, h, localP, camera, idx, 1);
  }
}

async function decodeDataUrlAudio(
  audioCtx: AudioContext,
  dataUrl: string
): Promise<AudioBuffer> {
  const res = await fetch(dataUrl);
  const buf = await res.arrayBuffer();
  return audioCtx.decodeAudioData(buf);
}

/**
 * Exporta o vídeo final sincronizado com todas as faixas de narração + músicas extras
 * passando por um compressor/limiter suave (DynamicsCompressorNode) para evitar distorção.
 */
export async function exportTimelineVideo(params: {
  clips: TimelineClip[];
  scenes: SceneItem[];
  audios: Record<string, SceneAudio>;
  extras: ExtraAudioTrack[];
  narrationStarts?: Record<string, number>;
  lang: LangCode;
  format: VideoFormat;
  camera: CameraMode;
  transition: TransitionMode;
  onProgress: (pct: number, label: string) => void;
  signal?: AbortSignal;
}): Promise<{ blob: Blob; filename: string; mimeType: string }> {
  const {
    clips,
    scenes,
    audios,
    extras,
    narrationStarts,
    lang,
    format,
    camera,
    transition,
    onProgress,
    signal,
  } = params;

  if (clips.length === 0) {
    throw new Error("Adicione pelo menos um clipe à linha do tempo.");
  }

  const w = format === "9:16" ? 720 : 1280;
  const h = format === "9:16" ? 1280 : 720;
  const baseTotalDur = getTotalTimelineDuration(clips);
  const firstStartsForBounds = getSceneFirstStartMap(clips);
  let maxAudioEnd = baseTotalDur;
  for (const sid of Object.keys(firstStartsForBounds)) {
    const a = audios[`${sid}:${lang}`];
    if (!a) continue;
    const st = resolveNarrationStart(sid, firstStartsForBounds, narrationStarts);
    if (st !== null) {
      maxAudioEnd = Math.max(maxAudioEnd, st + a.duration + 0.15);
    }
  }
  for (const ex of extras) {
    maxAudioEnd = Math.max(maxAudioEnd, ex.inicio + ex.dur);
  }
  const totalDur = Math.max(baseTotalDur, maxAudioEnd);

  onProgress(2, "Carregando imagens das cenas...");
  const sceneMap = new Map(scenes.map((s) => [s.id, s]));
  const imageMap: Record<string, HTMLImageElement> = {};
  const uniqueSceneIds = Array.from(new Set(clips.map((c) => c.sceneId)));
  for (const sid of uniqueSceneIds) {
    const scene = sceneMap.get(sid);
    if (!scene) continue;
    imageMap[sid] = await loadImageElement(scene.cleanedUrl || scene.originalUrl);
  }

  onProgress(6, "Preparando mixagem de áudio com limiter suave...");
  const audioCtx = new AudioContext({ sampleRate: 48000 });
  const destination = audioCtx.createMediaStreamDestination();

  // Limiter suave para impedir clipping digital quando narração + trilha tocam juntas
  const limiter = audioCtx.createDynamicsCompressor();
  limiter.threshold.value = -2.0;
  limiter.knee.value = 6.0;
  limiter.ratio.value = 12.0;
  limiter.attack.value = 0.003;
  limiter.release.value = 0.15;
  limiter.connect(destination);

  const firstStarts = getSceneFirstStartMap(clips);
  const scheduledSources: AudioBufferSourceNode[] = [];

  for (const sid of Object.keys(firstStarts)) {
    const a = audios[`${sid}:${lang}`];
    if (!a) continue;
    const startSec = resolveNarrationStart(sid, firstStarts, narrationStarts);
    if (startSec === null) continue;
    try {
      const buffer = await decodeDataUrlAudio(audioCtx, a.dataUrl);
      const src = audioCtx.createBufferSource();
      src.buffer = buffer;
      const gain = audioCtx.createGain();
      gain.gain.value = 1.0;
      src.connect(gain);
      gain.connect(limiter);
      scheduledSources.push(src);
      (src as unknown as { __startAt: number }).__startAt = startSec;
    } catch {
      // ignora faixa corrompida sem abortar todo o vídeo
    }
  }

  for (const ex of extras) {
    try {
      const buffer = await decodeDataUrlAudio(audioCtx, ex.dataUrl);
      const src = audioCtx.createBufferSource();
      src.buffer = buffer;
      const gain = audioCtx.createGain();
      gain.gain.value = Math.max(0, Math.min(1.5, ex.volume));
      src.connect(gain);
      gain.connect(limiter);
      scheduledSources.push(src);
      (src as unknown as { __startAt: number }).__startAt = Math.max(0, ex.inicio);
    } catch {
      // ignora extra inválida
    }
  }

  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d")!;

  const videoStream = canvas.captureStream(30);
  const combinedStream = new MediaStream([
    ...videoStream.getVideoTracks(),
    ...destination.stream.getAudioTracks(),
  ]);

  const mimeCandidates = [
    "video/mp4;codecs=avc1,mp4a.40.2",
    "video/webm;codecs=vp9,opus",
    "video/webm;codecs=vp8,opus",
    "video/webm",
  ];
  const chosenMime =
    mimeCandidates.find((m) => MediaRecorder.isTypeSupported(m)) || "video/webm";
  const ext = chosenMime.includes("mp4") ? "mp4" : "webm";

  const recorder = new MediaRecorder(combinedStream, {
    mimeType: chosenMime,
    videoBitsPerSecond: 4_500_000,
    audioBitsPerSecond: 192_000,
  });

  const chunks: BlobPart[] = [];
  recorder.ondataavailable = (ev) => {
    if (ev.data && ev.data.size > 0) chunks.push(ev.data);
  };

  return new Promise((resolve, reject) => {
    let rafId = 0;
    let finished = false;

    const cleanup = () => {
      cancelAnimationFrame(rafId);
      scheduledSources.forEach((s) => {
        try {
          s.stop();
        } catch {
          // ignore
        }
      });
      audioCtx.close().catch(() => {});
    };

    const onAbort = () => {
      if (finished) return;
      finished = true;
      if (recorder.state !== "inactive") {
        recorder.stop();
      }
      cleanup();
      reject(new Error("Exportação cancelada."));
    };
    signal?.addEventListener("abort", onAbort, { once: true });

    recorder.onstop = () => {
      if (finished) return;
      finished = true;
      signal?.removeEventListener("abort", onAbort);
      cleanup();
      const blob = new Blob(chunks, { type: chosenMime });
      resolve({
        blob,
        mimeType: chosenMime,
        filename: `webtoon_${lang}_${format.replace(":", "x")}.${ext}`,
      });
    };

    recorder.onerror = () => {
      if (finished) return;
      finished = true;
      signal?.removeEventListener("abort", onAbort);
      cleanup();
      reject(new Error("Erro durante a gravação do vídeo."));
    };

    const audioStartAt = audioCtx.currentTime + 0.08;
    scheduledSources.forEach((src) => {
      const offset = (src as unknown as { __startAt: number }).__startAt || 0;
      src.start(audioStartAt + offset);
    });

    const t0 = performance.now();
    renderTimelineAt(ctx, w, h, 0, clips, imageMap, camera, transition);
    recorder.start(250);

    const tick = (now: number) => {
      if (finished) return;
      const elapsed = (now - t0) / 1000;
      const t = Math.min(totalDur, elapsed);
      renderTimelineAt(ctx, w, h, t, clips, imageMap, camera, transition);
      const pct = Math.min(99, Math.max(8, Math.round((t / Math.max(0.1, totalDur)) * 92) + 8));
      onProgress(pct, `Renderizando vídeo... ${t.toFixed(1)}s / ${totalDur.toFixed(1)}s`);

      if (elapsed >= totalDur + 0.1) {
        recorder.stop();
        return;
      }
      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
  });
}

export async function measureAudioDuration(dataUrl: string): Promise<number> {
  return new Promise((resolve) => {
    const audio = new Audio(dataUrl);
    audio.onloadedmetadata = () => {
      if (Number.isFinite(audio.duration) && audio.duration > 0) {
        resolve(Math.round(audio.duration * 100) / 100);
      } else {
        resolve(3.0);
      }
    };
    audio.onerror = () => resolve(3.0);
  });
}
