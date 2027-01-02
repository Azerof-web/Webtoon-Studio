import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  AlignLeft,
  ChevronLeft,
  ChevronRight,
  Download,
  Magnet,
  Music,
  Pause,
  Play,
  RefreshCw,
  Scissors,
  Trash2,
  Undo2,
  Volume2,
} from "lucide-react";
import { loadImageElement } from "../lib/chapterImport";
import {
  exportTimelineVideo,
  findNarrationOverlaps,
  getClipStarts,
  getSceneFirstStartMap,
  getTotalTimelineDuration,
  measureAudioDuration,
  renderTimelineAt,
  resolveNarrationStart,
} from "../lib/videoExporter";
import {
  LANGUAGES,
  estimateSpeechDuration,
  formatTimecode,
  type CameraMode,
  type ExtraAudioTrack,
  type LangCode,
  type StudioProject,
  type TimelineClip,
  type TransitionMode,
  type VideoFormat,
} from "../types/studio";

type SelectionKind =
  | { kind: "clip"; id: string }
  | { kind: "narration"; sceneId: string }
  | { kind: "extra"; id: string }
  | null;

interface EditorStageProps {
  project: StudioProject;
  activeLang: LangCode;
  onLangChange: (lang: LangCode) => void;
  onUpdateProject: (updater: (prev: StudioProject) => StudioProject) => void;
  onToast: (msg: string, type?: "ok" | "err" | "info") => void;
}

const SNAP_THRESHOLD_SEC = 0.25;

export function EditorStage({
  project,
  activeLang,
  onLangChange,
  onUpdateProject,
  onToast,
}: EditorStageProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const extraInputRef = useRef<HTMLInputElement>(null);
  const imageMapRef = useRef<Record<string, HTMLImageElement>>({});
  const audioElsRef = useRef<Record<string, HTMLAudioElement>>({});
  const exportAbortRef = useRef<AbortController | null>(null);

  const [selection, setSelection] = useState<SelectionKind>(null);
  const [currentTime, setCurrentTime] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [zoom, setZoom] = useState(48); // pixels por segundo
  const [snapEnabled, setSnapEnabled] = useState(true);
  const [history, setHistory] = useState<string[]>([]);
  const [dragReorderIdx, setDragReorderIdx] = useState<number | null>(null);
  const [dragOverIdx, setDragOverIdx] = useState<number | null>(null);
  const [exportState, setExportState] = useState<{
    active: boolean;
    pct: number;
    label: string;
  }>({ active: false, pct: 0, label: "" });

  const playAnchorRef = useRef(0);
  const rafRef = useRef(0);

  const clips = project.timeline.clips;
  const extras = project.timeline.extras;
  const manualNarrationStarts = project.timeline.narrationStarts?.[activeLang];

  const starts = useMemo(() => getClipStarts(clips), [clips]);
  const firstStarts = useMemo(() => getSceneFirstStartMap(clips), [clips]);

  // Lista real de narrações posicionadas na timeline
  const narrationItems = useMemo(() => {
    const items: Array<{ sceneId: string; audioKey: string; start: number; dur: number }> = [];
    for (const sid of Object.keys(firstStarts)) {
      const audio = project.audios[`${sid}:${activeLang}`];
      if (!audio) continue;
      const start = resolveNarrationStart(sid, firstStarts, manualNarrationStarts);
      if (start === null) continue;
      items.push({
        sceneId: sid,
        audioKey: audio.key,
        start,
        dur: audio.duration,
      });
    }
    return items.sort((a, b) => a.start - b.start);
  }, [firstStarts, project.audios, activeLang, manualNarrationStarts]);

  // Detecção em tempo real de sobreposição entre narrações
  const overlaps = useMemo(
    () => findNarrationOverlaps(narrationItems),
    [narrationItems]
  );

  const overlappingSceneIds = useMemo(() => {
    const set = new Set<string>();
    for (const o of overlaps) {
      set.add(o.prevSceneId);
      set.add(o.nextSceneId);
    }
    return set;
  }, [overlaps]);

  const baseVideoDur = getTotalTimelineDuration(clips);
  const maxAudioEnd = Math.max(
    ...narrationItems.map((n) => n.start + n.dur),
    ...extras.map((x) => x.inicio + x.dur),
    0
  );
  const totalDur = Math.max(baseVideoDur, maxAudioEnd, 0.5);

  const selectedClip =
    selection?.kind === "clip"
      ? clips.find((c) => c.id === selection.id) || null
      : null;
  const selectedNarration =
    selection?.kind === "narration"
      ? narrationItems.find((n) => n.sceneId === selection.sceneId) || null
      : null;
  const selectedExtra =
    selection?.kind === "extra"
      ? extras.find((x) => x.id === selection.id) || null
      : null;

  // Calcula snap magnético para alinhar facilmente clipes/áudios sem sobreposição
  const applySnap = useCallback(
    (candidate: number, extraTargets: number[] = [], ignoreTime?: number) => {
      const clamped = Math.max(0, candidate);
      if (!snapEnabled) return Math.round(clamped * 100) / 100;
      const targets = [
        0,
        currentTime,
        ...starts,
        baseVideoDur,
        ...extraTargets,
      ];
      let best = clamped;
      let bestDiff = SNAP_THRESHOLD_SEC;
      for (const tgt of targets) {
        if (ignoreTime !== undefined && Math.abs(tgt - ignoreTime) < 0.001) continue;
        const diff = Math.abs(clamped - tgt);
        if (diff < bestDiff) {
          bestDiff = diff;
          best = tgt;
        }
      }
      return Math.round(best * 100) / 100;
    },
    [snapEnabled, currentTime, starts, baseVideoDur]
  );

  // Alinha todas as cenas e narrações sequencialmente com ZERO sobreposição
  const alignWithoutOverlap = useCallback(
    (notify = false) => {
      const activeScenes = project.scenes.filter((s) => s.use);
      const nextClips: TimelineClip[] = [];
      const nextStarts: Record<string, number> = {};
      let cursor = 0;

      for (let idx = 0; idx < activeScenes.length; idx++) {
        const sc = activeScenes[idx];
        const audio = project.audios[`${sc.id}:${activeLang}`];
        const allAudioDurs = Object.values(project.audios)
          .filter((a) => a.sceneId === sc.id)
          .map((a) => a.duration);
        const durBase = audio
          ? audio.duration
          : allAudioDurs.length > 0
          ? Math.max(...allAudioDurs)
          : estimateSpeechDuration(sc.scripts[activeLang] || sc.scripts.pt || "");
        const clipDur =
          Math.max(1.0, Math.round((durBase + project.pauseBetweenScenes) * 100) / 100);

        nextClips.push({
          id: `clip_${sc.id}_${idx}`,
          sceneId: sc.id,
          dur: clipDur,
        });
        if (audio) {
          nextStarts[sc.id] = Math.round(cursor * 100) / 100;
        }
        cursor += clipDur;
      }

      onUpdateProject((prev) => ({
        ...prev,
        timeline: {
          ...prev.timeline,
          clips: nextClips,
          narrationStarts: {
            ...(prev.timeline.narrationStarts || {}),
            [activeLang]: nextStarts,
          },
        },
      }));
      setCurrentTime(0);
      setSelection(nextClips[0] ? { kind: "clip", id: nextClips[0].id } : null);
      if (notify) {
        onToast("Cenas e narrações alinhadas sequencialmente sem sobreposição.", "ok");
      }
    },
    [
      project.scenes,
      project.audios,
      project.pauseBetweenScenes,
      activeLang,
      onUpdateProject,
      onToast,
    ]
  );

  // Inicializa clipes automaticamente se a timeline estiver vazia mas já houver cenas
  useEffect(() => {
    if (project.timeline.clips.length === 0 && project.scenes.length > 0) {
      alignWithoutOverlap(false);
    }
  }, [project.scenes.length, project.timeline.clips.length, alignWithoutOverlap]);

  const drawPreview = useCallback(
    (t: number) => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      const w = project.format === "9:16" ? 540 : 960;
      const h = project.format === "9:16" ? 960 : 540;
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w;
        canvas.height = h;
      }
      const ctx = canvas.getContext("2d")!;
      renderTimelineAt(
        ctx,
        w,
        h,
        t,
        clips,
        imageMapRef.current,
        project.camera,
        project.transition
      );
    },
    [clips, project.format, project.camera, project.transition]
  );

  const drawPreviewRef = useRef(drawPreview);
  drawPreviewRef.current = drawPreview;
  const currentTimeRef = useRef(currentTime);
  currentTimeRef.current = currentTime;

  // Pré-carrega imagens das cenas para renderização em tempo real
  useEffect(() => {
    let active = true;
    async function preload() {
      const map: Record<string, HTMLImageElement> = {};
      for (const sc of project.scenes) {
        try {
          map[sc.id] = await loadImageElement(sc.cleanedUrl || sc.originalUrl);
        } catch {
          // ignore
        }
      }
      if (active) {
        imageMapRef.current = map;
        drawPreviewRef.current(currentTimeRef.current);
      }
    }
    void preload();
    return () => {
      active = false;
    };
  }, [project.scenes]);

  useEffect(() => {
    drawPreview(currentTime);
  }, [currentTime, drawPreview]);

  const syncAudios = useCallback(
    (t: number, isPlaying: boolean) => {
      const activeKeys = new Set<string>();
      const tracks: Array<{
        key: string;
        url: string;
        start: number;
        dur: number;
        vol: number;
      }> = [];

      for (const n of narrationItems) {
        const audio = project.audios[n.audioKey];
        if (audio) {
          tracks.push({
            key: `n_${audio.key}`,
            url: audio.dataUrl,
            start: n.start,
            dur: n.dur,
            vol: 1,
          });
        }
      }
      for (const ex of extras) {
        tracks.push({
          key: `x_${ex.id}`,
          url: ex.dataUrl,
          start: ex.inicio,
          dur: ex.dur,
          vol: ex.volume,
        });
      }

      for (const tr of tracks) {
        if (!isPlaying || t < tr.start || t >= tr.start + tr.dur) continue;
        activeKeys.add(tr.key);
        let el = audioElsRef.current[tr.key];
        if (!el || el.dataset.src !== tr.url.slice(0, 64)) {
          el = new Audio(tr.url);
          el.dataset.src = tr.url.slice(0, 64);
          audioElsRef.current[tr.key] = el;
        }
        el.volume = Math.max(0, Math.min(1, tr.vol));
        const targetPos = t - tr.start;
        if (Math.abs(el.currentTime - targetPos) > 0.25) {
          el.currentTime = targetPos;
        }
        if (el.paused) {
          el.play().catch(() => {});
        }
      }

      for (const [k, el] of Object.entries(audioElsRef.current)) {
        if (!activeKeys.has(k)) {
          el.pause();
        }
      }
    },
    [narrationItems, project.audios, extras]
  );

  useEffect(() => {
    if (!playing) {
      cancelAnimationFrame(rafRef.current);
      syncAudios(currentTime, false);
      return;
    }

    playAnchorRef.current = performance.now() - currentTime * 1000;
    const loop = (now: number) => {
      const nextT = Math.min(totalDur, (now - playAnchorRef.current) / 1000);
      setCurrentTime(nextT);
      syncAudios(nextT, true);
      if (nextT >= totalDur) {
        setPlaying(false);
        return;
      }
      rafRef.current = requestAnimationFrame(loop);
    };
    rafRef.current = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(rafRef.current);
  }, [playing, totalDur, syncAudios]);

  useEffect(() => {
    return () => {
      Object.values(audioElsRef.current).forEach((el) => el.pause());
    };
  }, []);

  function pushHistory() {
    setHistory((h) => [...h.slice(-29), JSON.stringify(project.timeline)]);
  }

  function handleUndo() {
    if (history.length === 0) return;
    const last = history[history.length - 1];
    setHistory((h) => h.slice(0, -1));
    const parsed = JSON.parse(last) as StudioProject["timeline"];
    onUpdateProject((prev) => ({ ...prev, timeline: parsed }));
    setPlaying(false);
  }

  function togglePlay() {
    if (clips.length === 0) return;
    if (playing) {
      setPlaying(false);
      return;
    }
    if (currentTime >= totalDur) setCurrentTime(0);
    setPlaying(true);
  }

  function setNarrationStart(sceneId: string, nextStart: number) {
    const val = Math.max(0, Math.round(nextStart * 100) / 100);
    onUpdateProject((prev) => ({
      ...prev,
      timeline: {
        ...prev.timeline,
        narrationStarts: {
          ...(prev.timeline.narrationStarts || {}),
          [activeLang]: {
            ...(prev.timeline.narrationStarts?.[activeLang] || {}),
            [sceneId]: val,
          },
        },
      },
    }));
  }

  function handleSplit() {
    const idx = clips.findIndex(
      (c, i) => currentTime > starts[i] + 0.5 && currentTime < starts[i] + c.dur - 0.5
    );
    if (idx < 0) {
      onToast("Posicione a agulha no meio de um clipe para cortar.", "info");
      return;
    }
    pushHistory();
    const target = clips[idx];
    const firstLen = Math.round((currentTime - starts[idx]) * 100) / 100;
    const secondLen = Math.round((target.dur - firstLen) * 100) / 100;
    const copy = [...clips];
    copy.splice(
      idx,
      1,
      { ...target, dur: firstLen },
      { id: `clip_${Date.now()}`, sceneId: target.sceneId, dur: secondLen }
    );
    onUpdateProject((prev) => ({
      ...prev,
      timeline: { ...prev.timeline, clips: copy },
    }));
  }

  function handleDelete() {
    if (!selection) return;
    pushHistory();
    if (selection.kind === "clip") {
      onUpdateProject((prev) => ({
        ...prev,
        timeline: {
          ...prev.timeline,
          clips: prev.timeline.clips.filter((c) => c.id !== selection.id),
        },
      }));
      setSelection(null);
    } else if (selection.kind === "extra") {
      onUpdateProject((prev) => ({
        ...prev,
        timeline: {
          ...prev.timeline,
          extras: prev.timeline.extras.filter((x) => x.id !== selection.id),
        },
      }));
      setSelection(null);
    } else if (selection.kind === "narration") {
      // Remove o áudio da narração nesta língua
      const key = `${selection.sceneId}:${activeLang}`;
      onUpdateProject((prev) => {
        const audiosCopy = { ...prev.audios };
        delete audiosCopy[key];
        const langStarts = { ...(prev.timeline.narrationStarts?.[activeLang] || {}) };
        delete langStarts[selection.sceneId];
        return {
          ...prev,
          audios: audiosCopy,
          timeline: {
            ...prev.timeline,
            narrationStarts: {
              ...(prev.timeline.narrationStarts || {}),
              [activeLang]: langStarts,
            },
          },
        };
      });
      setSelection(null);
    }
  }

  function handleMoveClip(delta: -1 | 1) {
    if (!selectedClip) return;
    const idx = clips.findIndex((c) => c.id === selectedClip.id);
    const target = idx + delta;
    if (idx < 0 || target < 0 || target >= clips.length) return;
    pushHistory();
    const copy = [...clips];
    [copy[idx], copy[target]] = [copy[target], copy[idx]];
    onUpdateProject((prev) => ({
      ...prev,
      timeline: { ...prev.timeline, clips: copy },
    }));
  }

  // Arrastar e soltar para reordenar clipes de vídeo na timeline
  function handleReorderClips(fromIdx: number, toIdx: number) {
    if (fromIdx === toIdx || fromIdx < 0 || toIdx < 0 || toIdx >= clips.length) return;
    pushHistory();
    const copy = [...clips];
    const [moved] = copy.splice(fromIdx, 1);
    copy.splice(toIdx, 0, moved);
    onUpdateProject((prev) => ({
      ...prev,
      timeline: { ...prev.timeline, clips: copy },
    }));
  }

  // Arrastar borda direita para redimensionar duração do clipe de vídeo
  function startResizeClipRight(e: React.PointerEvent, clip: TimelineClip, clipStart: number) {
    e.stopPropagation();
    e.preventDefault();
    pushHistory();
    setPlaying(false);
    setSelection({ kind: "clip", id: clip.id });

    const startX = e.clientX;
    const initDur = clip.dur;
    const narrItem = narrationItems.find((n) => n.sceneId === clip.sceneId);
    const snapTargets = narrItem ? [narrItem.start + narrItem.dur] : [];

    const onMove = (mv: PointerEvent) => {
      const rawEnd = clipStart + Math.max(0.5, initDur + (mv.clientX - startX) / zoom);
      const snappedEnd = applySnap(rawEnd, snapTargets);
      const nextDur = Math.max(0.5, Math.round((snappedEnd - clipStart) * 100) / 100);
      onUpdateProject((prev) => ({
        ...prev,
        timeline: {
          ...prev.timeline,
          clips: prev.timeline.clips.map((c) =>
            c.id === clip.id ? { ...c, dur: nextDur } : c
          ),
        },
      }));
    };

    const onUp = () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
    };

    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
  }

  // Arrastar qualquer áudio de narração livremente pela timeline
  function startDragNarration(e: React.PointerEvent, sceneId: string, initStart: number, dur: number) {
    e.stopPropagation();
    e.preventDefault();
    pushHistory();
    setPlaying(false);
    setSelection({ kind: "narration", sceneId });

    const startX = e.clientX;
    const otherEdges: number[] = [];
    for (const item of narrationItems) {
      if (item.sceneId === sceneId) continue;
      otherEdges.push(item.start, item.start + item.dur);
    }

    const onMove = (mv: PointerEvent) => {
      const rawStart = Math.max(0, initStart + (mv.clientX - startX) / zoom);
      let snapped = applySnap(rawStart, otherEdges, initStart);
      // Também permite encaixar o FINAL do áudio em alguma borda
      if (snapEnabled) {
        const rawEnd = rawStart + dur;
        for (const edge of otherEdges) {
          if (Math.abs(rawEnd - edge) < SNAP_THRESHOLD_SEC) {
            snapped = Math.max(0, Math.round((edge - dur) * 100) / 100);
            break;
          }
        }
      }
      setNarrationStart(sceneId, snapped);
    };

    const onUp = () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
    };

    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
  }

  // Arrastar agulha/playhead pela régua
  function startScrubPlayhead(e: React.PointerEvent<HTMLDivElement>) {
    e.preventDefault();
    setPlaying(false);
    const rect = e.currentTarget.getBoundingClientRect();
    const updateFromClientX = (clientX: number) => {
      const t = (clientX - rect.left) / zoom;
      setCurrentTime(Math.max(0, Math.min(totalDur, t)));
    };
    updateFromClientX(e.clientX);

    const onMove = (mv: PointerEvent) => updateFromClientX(mv.clientX);
    const onUp = () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
  }

  // Atalhos de teclado do editor
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (/INPUT|TEXTAREA|SELECT/.test((e.target as HTMLElement)?.tagName)) return;
      if (e.code === "Space") {
        e.preventDefault();
        togglePlay();
      } else if (e.key.toLowerCase() === "s") {
        handleSplit();
      } else if (e.key === "Delete") {
        handleDelete();
      } else if (e.key === "ArrowLeft") {
        setPlaying(false);
        setCurrentTime((t) => Math.max(0, t - 0.1));
      } else if (e.key === "ArrowRight") {
        setPlaying(false);
        setCurrentTime((t) => Math.min(totalDur, t + 0.1));
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  function handleAddExtraAudio(file: File) {
    const reader = new FileReader();
    reader.onload = async () => {
      const dataUrl = String(reader.result || "");
      const dur = await measureAudioDuration(dataUrl);
      const track: ExtraAudioTrack = {
        id: `ext_${Date.now()}`,
        name: file.name,
        dataUrl,
        mimeType: file.type || "audio/mpeg",
        inicio: currentTime,
        dur,
        volume: 0.25,
      };
      pushHistory();
      onUpdateProject((prev) => ({
        ...prev,
        timeline: { ...prev.timeline, extras: [...prev.timeline.extras, track] },
      }));
      onToast(`Camada "${file.name}" adicionada (${dur.toFixed(1)}s).`, "ok");
    };
    reader.readAsDataURL(file);
  }

  async function handleExportVideo() {
    if (clips.length === 0) {
      onToast("Nenhum clipe na linha do tempo.", "info");
      return;
    }
    if (overlaps.length > 0) {
      onToast(
        `Atenção: há ${overlaps.length} sobreposição(ões) de áudio. Clique em "Alinhar sem sobrepor" se quiser corrigir antes.`,
        "info"
      );
    }
    setPlaying(false);
    const controller = new AbortController();
    exportAbortRef.current = controller;
    setExportState({ active: true, pct: 0, label: "Preparando exportação..." });

    try {
      const result = await exportTimelineVideo({
        clips,
        scenes: project.scenes,
        audios: project.audios,
        extras,
        narrationStarts: manualNarrationStarts,
        lang: activeLang,
        format: project.format,
        camera: project.camera,
        transition: project.transition,
        signal: controller.signal,
        onProgress: (pct, label) => setExportState({ active: true, pct, label }),
      });

      const url = URL.createObjectURL(result.blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = result.filename;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 5000);
      onToast(`Vídeo exportado: ${result.filename}`, "ok");
    } catch (err) {
      onToast(err instanceof Error ? err.message : "Erro ao exportar vídeo.", "err");
    } finally {
      setExportState({ active: false, pct: 0, label: "" });
      exportAbortRef.current = null;
    }
  }

  const sceneMap = new Map(project.scenes.map((s, i) => [s.id, { scene: s, index: i }]));
  const rulerStep = zoom > 70 ? 1 : zoom > 25 ? 5 : 10;

  if (project.scenes.length === 0) {
    return (
      <div className="studio-panel p-12 text-center">
        <p className="font-display text-lg font-bold text-[#202327]">
          Seu editor de vídeo está vazio
        </p>
        <p className="text-sm text-[#5a606a] mt-1">
          Importe um capítulo primeiro para montar e exportar seu vídeo narrado.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {/* Visor de preview + configurações */}
      <div className="grid grid-cols-1 lg:grid-cols-[1fr_300px] gap-4 items-stretch">
        <div className="bg-[#181a1e] rounded-2xl border border-[#34383f] p-4 flex items-center justify-center min-h-[340px]">
          <canvas
            ref={canvasRef}
            className="max-h-[400px] max-w-full rounded-lg shadow-2xl bg-black"
          />
        </div>

        <div className="studio-panel p-4 flex flex-col justify-between gap-4">
          <div className="space-y-3">
            <h3 className="font-display text-sm font-bold text-[#202327]">
              Configurações de vídeo
            </h3>

            <div>
              <label className="block text-xs font-semibold text-[#4d535c] mb-1">
                Formato
              </label>
              <select
                value={project.format}
                onChange={(e) =>
                  onUpdateProject((prev) => ({
                    ...prev,
                    format: e.target.value as VideoFormat,
                  }))
                }
                className="studio-input w-full px-3 py-2 text-xs font-mono-num"
              >
                <option value="16:9">16:9 Horizontal (YouTube)</option>
                <option value="9:16">9:16 Vertical (Reels / Shorts)</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#4d535c] mb-1">
                Movimento de câmera
              </label>
              <select
                value={project.camera}
                onChange={(e) =>
                  onUpdateProject((prev) => ({
                    ...prev,
                    camera: e.target.value as CameraMode,
                  }))
                }
                className="studio-input w-full px-3 py-2 text-xs"
              >
                <option value="auto">Automático (Ken Burns alternado)</option>
                <option value="zoom">Zoom suave progressivo</option>
                <option value="parada">Estático (sem movimento)</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#4d535c] mb-1">
                Transições
              </label>
              <select
                value={project.transition}
                onChange={(e) =>
                  onUpdateProject((prev) => ({
                    ...prev,
                    transition: e.target.value as TransitionMode,
                  }))
                }
                className="studio-input w-full px-3 py-2 text-xs"
              >
                <option value="variadas">Variadas (fade, slide, círculo)</option>
                <option value="suave">Apenas esmaecer (fade)</option>
                <option value="corte">Corte seco</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#4d535c] mb-1">
                Pausa entre cenas (s)
              </label>
              <input
                type="number"
                step={0.1}
                min={0}
                max={3}
                value={project.pauseBetweenScenes}
                onChange={(e) =>
                  onUpdateProject((prev) => ({
                    ...prev,
                    pauseBetweenScenes: Math.max(0, Math.min(3, Number(e.target.value) || 0)),
                  }))
                }
                className="studio-input w-full px-3 py-2 text-xs font-mono-num"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#4d535c] mb-1">
                Idioma do vídeo
              </label>
              <select
                value={activeLang}
                onChange={(e) => {
                  setPlaying(false);
                  onLangChange(e.target.value as LangCode);
                }}
                className="studio-input w-full px-3 py-2 text-xs"
              >
                {LANGUAGES.map((l) => (
                  <option key={l.code} value={l.code}>
                    {l.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="space-y-2 pt-3 border-t border-[#d6dbe2]">
            {exportState.active ? (
              <div className="space-y-2">
                <div className="text-xs font-mono-num text-[#202327]">
                  {exportState.label} ({exportState.pct}%)
                </div>
                <div className="w-full h-2.5 bg-[#d5dae1] rounded-full overflow-hidden">
                  <div
                    className="h-full bg-[#ee6d00] transition-all duration-150"
                    style={{ width: `${exportState.pct}%` }}
                  />
                </div>
                <button
                  type="button"
                  className="studio-btn w-full py-1.5 text-xs text-[#dc2626]"
                  onClick={() => exportAbortRef.current?.abort()}
                >
                  Cancelar exportação
                </button>
              </div>
            ) : (
              <button
                type="button"
                className="studio-btn-accent w-full py-2.5 text-sm inline-flex items-center justify-center gap-2"
                onClick={handleExportVideo}
              >
                <Download className="w-4 h-4" />
                Exportar vídeo ({activeLang.toUpperCase()})
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Aviso de sobreposição de áudio */}
      {overlaps.length > 0 && (
        <div className="studio-panel border-[#dc2626]/40 bg-[#fef2f2] px-4 py-2.5 flex flex-wrap items-center justify-between gap-3 text-xs text-[#991b1b]">
          <div className="flex items-center gap-2 font-medium">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>
              {overlaps.length} sobreposição(ões) detectada(s) na faixa de narração (até{" "}
              <span className="font-mono-num font-bold">
                {Math.max(...overlaps.map((o) => o.overlapSec)).toFixed(2)}s
              </span>
              ). Arraste os blocos verdes ou alinhe automaticamente.
            </span>
          </div>
          <button
            type="button"
            className="studio-btn-accent px-3 py-1.5 text-xs whitespace-nowrap inline-flex items-center gap-1.5"
            onClick={() => {
              pushHistory();
              alignWithoutOverlap(true);
            }}
          >
            <AlignLeft className="w-3.5 h-3.5" />
            Alinhar sem sobrepor
          </button>
        </div>
      )}

      {/* Barra de transporte e edição */}
      <div className="studio-panel p-3 flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            className="studio-btn-accent px-4 py-1.5 text-xs inline-flex items-center gap-1.5"
            onClick={togglePlay}
          >
            {playing ? (
              <Pause className="w-3.5 h-3.5 fill-current" />
            ) : (
              <Play className="w-3.5 h-3.5 fill-current" />
            )}
            {playing ? "Pausar" : "Play"}
          </button>

          <span className="font-mono-num text-xs font-semibold text-[#202327] px-2">
            {formatTimecode(currentTime)} / {formatTimecode(totalDur)}
          </span>

          <button
            type="button"
            className="studio-btn px-2.5 py-1.5 text-xs inline-flex items-center gap-1"
            onClick={handleSplit}
            title="Cortar clipe na agulha (S)"
          >
            <Scissors className="w-3.5 h-3.5" />
            Cortar (S)
          </button>
          <button
            type="button"
            className="studio-btn px-2.5 py-1.5 text-xs inline-flex items-center gap-1"
            disabled={!selection}
            onClick={handleDelete}
            title="Apagar item selecionado (Del)"
          >
            <Trash2 className="w-3.5 h-3.5" />
            Apagar
          </button>
          <button
            type="button"
            className="studio-btn p-1.5"
            disabled={!selectedClip}
            onClick={() => handleMoveClip(-1)}
            title="Mover clipe para esquerda"
          >
            <ChevronLeft className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            className="studio-btn p-1.5"
            disabled={!selectedClip}
            onClick={() => handleMoveClip(1)}
            title="Mover clipe para direita"
          >
            <ChevronRight className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            className={`studio-btn px-2.5 py-1.5 text-xs inline-flex items-center gap-1 ${
              snapEnabled ? "ring-1 ring-[#ee6d00] text-[#b84c00]" : ""
            }`}
            onClick={() => setSnapEnabled((v) => !v)}
            title="Encaixe magnético nas bordas ao arrastar"
          >
            <Magnet className="w-3.5 h-3.5" />
            Ímã
          </button>
          <button
            type="button"
            className="studio-btn p-1.5"
            disabled={history.length === 0}
            onClick={handleUndo}
            title="Desfazer"
          >
            <Undo2 className="w-3.5 h-3.5" />
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-3 text-xs">
          {selectedClip && (
            <label className="flex items-center gap-1.5 font-mono-num">
              <span className="text-[#5a606a]">Duração</span>
              <input
                type="number"
                step={0.1}
                min={0.5}
                value={selectedClip.dur}
                onChange={(e) => {
                  const val = Math.max(0.5, Number(e.target.value) || 0.5);
                  onUpdateProject((prev) => ({
                    ...prev,
                    timeline: {
                      ...prev.timeline,
                      clips: prev.timeline.clips.map((c) =>
                        c.id === selectedClip.id ? { ...c, dur: val } : c
                      ),
                    },
                  }));
                }}
                className="studio-input w-16 px-2 py-1 text-xs"
              />
              <span>s</span>
            </label>
          )}

          {selectedNarration && (
            <div className="flex items-center gap-2 font-mono-num">
              <label className="flex items-center gap-1">
                <span className="text-[#5a606a]">Início áudio</span>
                <input
                  type="number"
                  step={0.1}
                  min={0}
                  value={selectedNarration.start.toFixed(2)}
                  onChange={(e) =>
                    setNarrationStart(
                      selectedNarration.sceneId,
                      Math.max(0, Number(e.target.value) || 0)
                    )
                  }
                  className="studio-input w-16 px-2 py-1 text-xs"
                />
                <span>s</span>
              </label>
              <button
                type="button"
                className="studio-btn px-2 py-1 text-[11px]"
                onClick={() => {
                  const targetStart = firstStarts[selectedNarration.sceneId] ?? 0;
                  setNarrationStart(selectedNarration.sceneId, targetStart);
                }}
                title="Alinha o início desta narração ao início da cena"
              >
                Encaixar na cena
              </button>
            </div>
          )}

          {selectedExtra && (
            <div className="flex items-center gap-2 font-mono-num">
              <label className="flex items-center gap-1">
                <span className="text-[#5a606a]">Início</span>
                <input
                  type="number"
                  step={0.1}
                  min={0}
                  value={selectedExtra.inicio.toFixed(2)}
                  onChange={(e) => {
                    const nextStart = Math.max(0, Number(e.target.value) || 0);
                    onUpdateProject((prev) => ({
                      ...prev,
                      timeline: {
                        ...prev.timeline,
                        extras: prev.timeline.extras.map((x) =>
                          x.id === selectedExtra.id ? { ...x, inicio: nextStart } : x
                        ),
                      },
                    }));
                  }}
                  className="studio-input w-16 px-2 py-1 text-xs"
                />
                <span>s</span>
              </label>
              <label className="flex items-center gap-1.5">
                <Volume2 className="w-3.5 h-3.5 text-[#5a606a]" />
                <input
                  type="range"
                  min={0}
                  max={1}
                  step={0.05}
                  value={selectedExtra.volume}
                  onChange={(e) => {
                    const vol = Number(e.target.value);
                    onUpdateProject((prev) => ({
                      ...prev,
                      timeline: {
                        ...prev.timeline,
                        extras: prev.timeline.extras.map((x) =>
                          x.id === selectedExtra.id ? { ...x, volume: vol } : x
                        ),
                      },
                    }));
                  }}
                  className="w-20 accent-[#ee6d00]"
                />
                <span>{Math.round(selectedExtra.volume * 100)}%</span>
              </label>
            </div>
          )}

          <button
            type="button"
            className="studio-btn px-2.5 py-1.5 text-xs inline-flex items-center gap-1"
            onClick={() => extraInputRef.current?.click()}
          >
            <Music className="w-3.5 h-3.5 text-[#ee6d00]" />
            + Música/SFX
          </button>
          <button
            type="button"
            className="studio-btn px-2.5 py-1.5 text-xs inline-flex items-center gap-1"
            onClick={() => {
              pushHistory();
              alignWithoutOverlap(true);
            }}
            title="Alinha todas as cenas e narrações sem sobreposição"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            Alinhar tudo
          </button>
          <label className="flex items-center gap-1.5 text-[#5a606a]">
            <span>Zoom</span>
            <input
              type="range"
              min={16}
              max={140}
              value={zoom}
              onChange={(e) => setZoom(Number(e.target.value))}
              className="w-20 accent-[#ee6d00]"
            />
          </label>
        </div>
      </div>

      {/* Linha do tempo multi-faixa com etiquetas laterais fixas e arrasto total */}
      <div className="bg-[#181a1e] rounded-xl border border-[#34383f] flex overflow-hidden">
        {/* Cabeçalhos fixos das faixas */}
        <div className="w-24 shrink-0 border-r border-[#2e3239] bg-[#14161a] text-[10px] font-mono-num text-[#98a0ad] select-none">
          <div className="h-7 border-b border-[#2e3239] px-2.5 flex items-center">
            Tempo
          </div>
          <div className="h-16 border-b border-[#2e3239] px-2.5 flex items-center text-[#d2d6dd] font-semibold">
            Vídeo
          </div>
          <div className="h-12 border-b border-[#2e3239] px-2.5 flex items-center text-[#6ee7b7] font-semibold">
            Voz ({activeLang.toUpperCase()})
          </div>
          {extras.map((ex, i) => (
            <div
              key={ex.id}
              className="h-11 border-b border-[#2e3239] px-2.5 flex items-center text-[#93c5fd] truncate"
              title={ex.name}
            >
              Áudio {i + 1}
            </div>
          ))}
        </div>

        {/* Área rolável das trilhas */}
        <div className="flex-1 overflow-x-auto">
          <div
            className="relative select-none"
            style={{ width: `${Math.max(820, (totalDur + 6) * zoom)}px` }}
          >
            {/* Régua (clique ou arraste para mover a agulha) */}
            <div
              className="relative h-7 border-b border-[#2e3239] cursor-ew-resize"
              onPointerDown={startScrubPlayhead}
            >
              {Array.from(
                { length: Math.ceil((totalDur + 6) / rulerStep) + 1 },
                (_, i) => i * rulerStep
              ).map((sec) => (
                <div
                  key={sec}
                  className="pointer-events-none absolute top-0 bottom-0 border-l border-[#3e434c] pl-1 text-[10px] font-mono-num text-[#98a0ad] leading-7"
                  style={{ left: `${sec * zoom}px` }}
                >
                  {sec}s
                </div>
              ))}
            </div>

            {/* Faixa de vídeo (arraste para reordenar + alça direita para redimensionar duração) */}
            <div className="relative h-16 border-b border-[#2e3239] bg-[#1e2126]">
              {clips.map((clip, idx) => {
                const meta = sceneMap.get(clip.sceneId);
                if (!meta) return null;
                const isSel = selection?.kind === "clip" && selection.id === clip.id;
                const isDropTarget = dragOverIdx === idx && dragReorderIdx !== null && dragReorderIdx !== idx;

                return (
                  <div
                    key={clip.id}
                    draggable
                    onDragStart={(e) => {
                      setDragReorderIdx(idx);
                      e.dataTransfer.effectAllowed = "move";
                      e.dataTransfer.setData("text/plain", String(idx));
                    }}
                    onDragOver={(e) => {
                      e.preventDefault();
                      setDragOverIdx(idx);
                    }}
                    onDragLeave={() => setDragOverIdx(null)}
                    onDrop={(e) => {
                      e.preventDefault();
                      const from = dragReorderIdx ?? Number(e.dataTransfer.getData("text/plain"));
                      setDragReorderIdx(null);
                      setDragOverIdx(null);
                      if (Number.isFinite(from)) handleReorderClips(from, idx);
                    }}
                    onDragEnd={() => {
                      setDragReorderIdx(null);
                      setDragOverIdx(null);
                    }}
                    onClick={(e) => {
                      const rect = e.currentTarget.getBoundingClientRect();
                      const offset = (e.clientX - rect.left) / zoom;
                      setSelection({ kind: "clip", id: clip.id });
                      setPlaying(false);
                      setCurrentTime(Math.max(0, Math.min(totalDur, starts[idx] + offset)));
                    }}
                    className={`group absolute top-1.5 bottom-1.5 rounded-md overflow-hidden cursor-grab active:cursor-grabbing border text-[11px] font-mono-num text-white flex items-end p-1 pr-3 ${
                      isSel
                        ? "border-[#ee6d00] ring-2 ring-[#ee6d00]"
                        : isDropTarget
                        ? "border-[#f59e0b] ring-2 ring-[#f59e0b]"
                        : "border-[#4b5059]"
                    }`}
                    style={{
                      left: `${starts[idx] * zoom}px`,
                      width: `${Math.max(28, clip.dur * zoom)}px`,
                      backgroundImage: `linear-gradient(to top, rgba(0,0,0,0.78), rgba(0,0,0,0.12)), url("${meta.scene.cleanedUrl}")`,
                      backgroundSize: "cover",
                      backgroundPosition: "center",
                    }}
                    title="Arraste para reordenar · Puxe a borda direita para ajustar a duração"
                  >
                    <span className="truncate pointer-events-none">
                      C{String(meta.index + 1).padStart(2, "0")} · {clip.dur.toFixed(1)}s
                    </span>

                    {/* Alça de redimensionamento na borda direita */}
                    <div
                      onPointerDown={(e) => startResizeClipRight(e, clip, starts[idx])}
                      onClick={(e) => e.stopPropagation()}
                      draggable={false}
                      className="absolute right-0 top-0 bottom-0 w-2.5 cursor-col-resize bg-white/10 hover:bg-[#ee6d00]/80 transition-colors"
                      title="Arrastar para alterar duração"
                    />
                  </div>
                );
              })}
            </div>

            {/* Faixa de narração (arraste qualquer bloco para reposicionar livremente) */}
            <div className="relative h-12 border-b border-[#2e3239] bg-[#1a1d21]">
              {narrationItems.map((item) => {
                const meta = sceneMap.get(item.sceneId);
                const isSel =
                  selection?.kind === "narration" && selection.sceneId === item.sceneId;
                const hasOverlap = overlappingSceneIds.has(item.sceneId);

                return (
                  <div
                    key={item.audioKey}
                    onPointerDown={(e) =>
                      startDragNarration(e, item.sceneId, item.start, item.dur)
                    }
                    className={`absolute top-1.5 bottom-1.5 rounded border text-white text-[11px] font-mono-num px-2 flex items-center justify-between gap-1 truncate cursor-grab active:cursor-grabbing ${
                      hasOverlap
                        ? "bg-[#991b1b] border-[#ef4444] ring-1 ring-[#ef4444]"
                        : isSel
                        ? "bg-[#15803d] border-[#ee6d00] ring-2 ring-[#ee6d00]"
                        : "bg-[#1d6f45] border-[#2f9660]"
                    }`}
                    style={{
                      left: `${item.start * zoom}px`,
                      width: `${Math.max(32, item.dur * zoom)}px`,
                    }}
                    title={`Arraste para posicionar · Início: ${item.start.toFixed(2)}s · Duração: ${item.dur.toFixed(2)}s${hasOverlap ? " (SOBREPOE OUTRO ÁUDIO)" : ""}`}
                  >
                    <span className="truncate pointer-events-none">
                      {hasOverlap ? "⚠ " : ""}C{String((meta?.index ?? 0) + 1).padStart(2, "0")} ·{" "}
                      {item.dur.toFixed(1)}s
                    </span>
                  </div>
                );
              })}
            </div>

            {/* Faixas extras (música / efeitos sonoros) */}
            {extras.map((ex) => {
              const isSel = selection?.kind === "extra" && selection.id === ex.id;
              return (
                <div
                  key={ex.id}
                  className="relative h-11 border-b border-[#2e3239] bg-[#171a1e]"
                >
                  <div
                    onPointerDown={(e) => {
                      e.stopPropagation();
                      pushHistory();
                      setSelection({ kind: "extra", id: ex.id });
                      const startX = e.clientX;
                      const initStart = ex.inicio;
                      const onMove = (mv: PointerEvent) => {
                        const raw = Math.max(0, initStart + (mv.clientX - startX) / zoom);
                        const snapped = applySnap(raw, [], initStart);
                        onUpdateProject((prev) => ({
                          ...prev,
                          timeline: {
                            ...prev.timeline,
                            extras: prev.timeline.extras.map((item) =>
                              item.id === ex.id ? { ...item, inicio: snapped } : item
                            ),
                          },
                        }));
                      };
                      const onUp = () => {
                        window.removeEventListener("pointermove", onMove);
                        window.removeEventListener("pointerup", onUp);
                      };
                      window.addEventListener("pointermove", onMove);
                      window.addEventListener("pointerup", onUp);
                    }}
                    className={`absolute top-1.5 bottom-1.5 rounded bg-[#274f7d] border text-white text-[11px] font-mono-num px-2 flex items-center truncate cursor-grab active:cursor-grabbing ${
                      isSel
                        ? "border-[#ee6d00] ring-2 ring-[#ee6d00]"
                        : "border-[#3c6ea8]"
                    }`}
                    style={{
                      left: `${ex.inicio * zoom}px`,
                      width: `${Math.max(40, ex.dur * zoom)}px`,
                    }}
                    title={`Arraste para posicionar · Início: ${ex.inicio.toFixed(2)}s`}
                  >
                    {ex.name} ({Math.round(ex.volume * 100)}%)
                  </div>
                </div>
              );
            })}

            {/* Agulha / playhead */}
            <div
              className="pointer-events-none absolute top-0 bottom-0 w-0.5 bg-[#ee6d00] z-20"
              style={{ left: `${currentTime * zoom}px` }}
            >
              <div className="w-2.5 h-2.5 bg-[#ee6d00] rounded-full -ml-1 -mt-0.5 shadow" />
            </div>
          </div>
        </div>
      </div>

      <p className="text-xs text-[#5a606a] px-1">
        Dica: arraste os blocos de vídeo para reordenar, puxe a borda direita de um vídeo para mudar a duração e arraste qualquer bloco verde de narração para corrigir ou ajustar o tempo exato. Atalhos: <b>Espaço</b> play/pause, <b>S</b> cortar, <b>Del</b> apagar, <b>←/→</b> quadro a quadro.
      </p>

      <input
        ref={extraInputRef}
        type="file"
        accept="audio/*"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) handleAddExtraAudio(f);
          e.target.value = "";
        }}
      />
    </div>
  );
}
