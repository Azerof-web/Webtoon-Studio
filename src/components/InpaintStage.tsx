import { useCallback, useEffect, useRef, useState } from "react";
import {
  Crop,
  Eraser,
  Paintbrush,
  Pipette,
  Redo2,
  RotateCcw,
  ScanSearch,
  Square,
  Undo2,
  Wand2,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import { loadImageElement, resizeDataUrlForAi } from "../lib/chapterImport";
import {
  applyBubbleBoxes,
  applyPaintedMaskInpaint,
  cleanRegionBox,
  detectBubblesLocally,
  magicWandCleanBubble,
  trimEdgeBubbles,
} from "../lib/inpaintEngine";
import type { BubbleBox, SceneItem, StudioProject } from "../types/studio";

type ToolMode = "wand" | "rect" | "inpaintBrush" | "paintBrush" | "restore";

interface InpaintStageProps {
  project: StudioProject;
  selectedSceneId: string | null;
  onSelectScene: (id: string) => void;
  onUpdateProject: (updater: (prev: StudioProject) => StudioProject) => void;
  onToast: (msg: string, type?: "ok" | "err" | "info") => void;
  onBusyChange: (label: string | null) => void;
  geminiReady: boolean;
}

export function InpaintStage({
  project,
  selectedSceneId,
  onSelectScene,
  onUpdateProject,
  onToast,
  onBusyChange,
  geminiReady,
}: InpaintStageProps) {
  const scene =
    project.scenes.find((s) => s.id === selectedSceneId) || project.scenes[0] || null;

  const canvasRef = useRef<HTMLCanvasElement>(null);
  const maskCanvasRef = useRef<HTMLCanvasElement>(null);
  const origCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const viewportRef = useRef<HTMLDivElement>(null);

  const [tool, setTool] = useState<ToolMode>("wand");
  const [brushSize, setBrushSize] = useState(28);
  const [threshold, setThreshold] = useState(32);
  const [brushColor, setBrushColor] = useState("#ffffff");
  const [zoom, setZoom] = useState(1);
  const [showCompare, setShowCompare] = useState(false);
  const [comparePct, setComparePct] = useState(50);

  const [history, setHistory] = useState<string[]>([]);
  const [redoStack, setRedoStack] = useState<string[]>([]);
  const [detectedBoxes, setDetectedBoxes] = useState<BubbleBox[]>([]);

  const isDrawingRef = useRef(false);
  const rectStartRef = useRef<{ x: number; y: number } | null>(null);
  const [dragRect, setDragRect] = useState<{ x: number; y: number; w: number; h: number } | null>(
    null
  );

  // Carrega cena no canvas principal e guarda camada original intacta
  useEffect(() => {
    let cancelled = false;
    async function load() {
      if (!scene || !canvasRef.current || !maskCanvasRef.current) return;
      const [currentImg, origImg] = await Promise.all([
        loadImageElement(scene.cleanedUrl || scene.originalUrl),
        loadImageElement(scene.originalUrl),
      ]);
      if (cancelled || !canvasRef.current || !maskCanvasRef.current) return;

      const w = currentImg.naturalWidth;
      const h = currentImg.naturalHeight;
      canvasRef.current.width = w;
      canvasRef.current.height = h;
      canvasRef.current.getContext("2d")!.drawImage(currentImg, 0, 0, w, h);

      maskCanvasRef.current.width = w;
      maskCanvasRef.current.height = h;
      maskCanvasRef.current.getContext("2d")!.clearRect(0, 0, w, h);

      const oc = document.createElement("canvas");
      oc.width = w;
      oc.height = h;
      oc.getContext("2d")!.drawImage(origImg, 0, 0, w, h);
      origCanvasRef.current = oc;

      setDetectedBoxes(scene.detectedBubbles || []);
      setHistory([]);
      setRedoStack([]);
      setZoom(1);
    }
    void load();
    return () => {
      cancelled = true;
    };
  }, [scene?.id]);

  const commitCanvas = useCallback(
    (pushUndo = true) => {
      if (!scene || !canvasRef.current) return;
      const prevUrl = scene.cleanedUrl;
      const nextUrl = canvasRef.current.toDataURL("image/jpeg", 0.94);
      if (pushUndo) {
        setHistory((h) => [...h.slice(-24), prevUrl]);
        setRedoStack([]);
      }
      onUpdateProject((prev) => ({
        ...prev,
        scenes: prev.scenes.map((s) =>
          s.id === scene.id
            ? {
                ...s,
                cleanedUrl: nextUrl,
                isCleaned: nextUrl !== s.originalUrl,
              }
            : s
        ),
      }));
    },
    [scene, onUpdateProject]
  );

  const handleUndo = useCallback(async () => {
    if (!scene || history.length === 0 || !canvasRef.current) return;
    const prevUrl = history[history.length - 1];
    const currentUrl = canvasRef.current.toDataURL("image/jpeg", 0.94);
    const img = await loadImageElement(prevUrl);
    canvasRef.current.width = img.naturalWidth;
    canvasRef.current.height = img.naturalHeight;
    canvasRef.current.getContext("2d")!.drawImage(img, 0, 0);
    setHistory((h) => h.slice(0, -1));
    setRedoStack((r) => [...r, currentUrl]);
    onUpdateProject((prev) => ({
      ...prev,
      scenes: prev.scenes.map((s) =>
        s.id === scene.id ? { ...s, cleanedUrl: prevUrl } : s
      ),
    }));
  }, [scene, history, onUpdateProject]);

  const handleRedo = useCallback(async () => {
    if (!scene || redoStack.length === 0 || !canvasRef.current) return;
    const nextUrl = redoStack[redoStack.length - 1];
    const currentUrl = canvasRef.current.toDataURL("image/jpeg", 0.94);
    const img = await loadImageElement(nextUrl);
    canvasRef.current.width = img.naturalWidth;
    canvasRef.current.height = img.naturalHeight;
    canvasRef.current.getContext("2d")!.drawImage(img, 0, 0);
    setRedoStack((r) => r.slice(0, -1));
    setHistory((h) => [...h, currentUrl]);
    onUpdateProject((prev) => ({
      ...prev,
      scenes: prev.scenes.map((s) =>
        s.id === scene.id ? { ...s, cleanedUrl: nextUrl, isCleaned: true } : s
      ),
    }));
  }, [scene, redoStack, onUpdateProject]);

  // Atalhos Ctrl+Z / Ctrl+Y
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (/INPUT|TEXTAREA|SELECT/.test((e.target as HTMLElement)?.tagName)) return;
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z") {
        e.preventDefault();
        if (e.shiftKey) void handleRedo();
        else void handleUndo();
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "y") {
        e.preventDefault();
        void handleRedo();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [handleUndo, handleRedo]);

  function getCanvasCoords(e: React.PointerEvent<HTMLCanvasElement>) {
    const canvas = canvasRef.current!;
    const rect = canvas.getBoundingClientRect();
    const scaleX = canvas.width / rect.width;
    const scaleY = canvas.height / rect.height;
    return {
      x: (e.clientX - rect.left) * scaleX,
      y: (e.clientY - rect.top) * scaleY,
    };
  }

  function sampleColorAt(x: number, y: number) {
    const ctx = canvasRef.current?.getContext("2d");
    if (!ctx) return;
    const d = ctx.getImageData(Math.round(x), Math.round(y), 1, 1).data;
    const hex = `#${[d[0], d[1], d[2]].map((v) => v.toString(16).padStart(2, "0")).join("")}`;
    setBrushColor(hex);
    onToast(`Cor capturada: ${hex}`, "info");
  }

  function handlePointerDown(e: React.PointerEvent<HTMLCanvasElement>) {
    if (!canvasRef.current || !maskCanvasRef.current || !scene) return;
    const { x, y } = getCanvasCoords(e);

    // Alt + clique funciona como conta-gotas em qualquer ferramenta
    if (e.altKey) {
      sampleColorAt(x, y);
      return;
    }

    if (tool === "wand") {
      const ctx = canvasRef.current.getContext("2d")!;
      const cleaned = magicWandCleanBubble(ctx, x, y, threshold);
      if (cleaned) {
        commitCanvas(true);
        onToast("Balão limpo com preenchimento inteligente.", "ok");
      } else {
        onToast("Nenhum texto isolado encontrado aqui. Ajuste a tolerância ou use o Retângulo/Pincel.", "info");
      }
      return;
    }

    if (tool === "rect") {
      isDrawingRef.current = true;
      rectStartRef.current = { x, y };
      setDragRect({ x, y, w: 0, h: 0 });
      e.currentTarget.setPointerCapture(e.pointerId);
      return;
    }

    isDrawingRef.current = true;
    e.currentTarget.setPointerCapture(e.pointerId);
    applyBrushStroke(x, y);
  }

  function applyBrushStroke(x: number, y: number) {
    if (!canvasRef.current || !maskCanvasRef.current) return;
    const r = brushSize / 2;

    if (tool === "inpaintBrush") {
      const mCtx = maskCanvasRef.current.getContext("2d")!;
      mCtx.fillStyle = "rgba(238, 109, 0, 0.58)";
      mCtx.beginPath();
      mCtx.arc(x, y, r, 0, Math.PI * 2);
      mCtx.fill();
      return;
    }

    const ctx = canvasRef.current.getContext("2d")!;
    if (tool === "paintBrush") {
      ctx.save();
      ctx.fillStyle = brushColor;
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
      return;
    }

    if (tool === "restore" && origCanvasRef.current) {
      ctx.save();
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.clip();
      ctx.drawImage(origCanvasRef.current, 0, 0);
      ctx.restore();
    }
  }

  function handlePointerMove(e: React.PointerEvent<HTMLCanvasElement>) {
    if (!isDrawingRef.current || !canvasRef.current) return;
    const { x, y } = getCanvasCoords(e);

    if (tool === "rect" && rectStartRef.current) {
      const sx = rectStartRef.current.x;
      const sy = rectStartRef.current.y;
      setDragRect({
        x: Math.min(sx, x),
        y: Math.min(sy, y),
        w: Math.abs(x - sx),
        h: Math.abs(y - sy),
      });
      return;
    }

    applyBrushStroke(x, y);
  }

  function handlePointerUp() {
    if (!isDrawingRef.current || !canvasRef.current || !maskCanvasRef.current) return;
    isDrawingRef.current = false;

    if (tool === "rect" && dragRect && dragRect.w > 6 && dragRect.h > 6) {
      const ctx = canvasRef.current.getContext("2d")!;
      cleanRegionBox(ctx, dragRect.x, dragRect.y, dragRect.w, dragRect.h, {
        threshold,
        dilate: 3,
      });
      setDragRect(null);
      rectStartRef.current = null;
      commitCanvas(true);
      return;
    }

    if (tool === "inpaintBrush") {
      const ctx = canvasRef.current.getContext("2d")!;
      const changed = applyPaintedMaskInpaint(ctx, maskCanvasRef.current, 24);
      maskCanvasRef.current
        .getContext("2d")!
        .clearRect(0, 0, maskCanvasRef.current.width, maskCanvasRef.current.height);
      if (changed) commitCanvas(true);
      return;
    }

    if (tool === "paintBrush" || tool === "restore") {
      commitCanvas(true);
    }
  }

  async function detectAndCleanScene(targetScene: SceneItem, mode: "ai" | "local") {
    const img = await loadImageElement(targetScene.cleanedUrl || targetScene.originalUrl);
    const workCanvas = document.createElement("canvas");
    workCanvas.width = img.naturalWidth;
    workCanvas.height = img.naturalHeight;
    const wCtx = workCanvas.getContext("2d")!;
    wCtx.drawImage(img, 0, 0);

    let boxes: BubbleBox[] = [];
    if (mode === "ai") {
      const aiImage = await resizeDataUrlForAi(targetScene.cleanedUrl || targetScene.originalUrl, 960);
      const res = await fetch("/api/detect-bubbles", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ image: aiImage }),
      });
      const data = (await res.json()) as { boxes?: BubbleBox[]; error?: string };
      if (!res.ok) {
        throw new Error(data.error || "Falha ao detectar balões com IA.");
      }
      boxes = data.boxes || [];
    } else {
      boxes = detectBubblesLocally(wCtx, 236);
    }

    const stats =
      boxes.length > 0
        ? applyBubbleBoxes(wCtx, boxes, threshold, {
            strict: true,
            skipFloating: true,
          })
        : { applied: 0, skipped: 0 };

    return {
      boxes,
      applied: stats.applied,
      skipped: stats.skipped,
      cleanedUrl:
        stats.applied > 0
          ? workCanvas.toDataURL("image/jpeg", 0.94)
          : targetScene.cleanedUrl,
      canvas: workCanvas,
    };
  }

  async function handleAutoCleanCurrent(mode: "ai" | "local") {
    if (!scene || !canvasRef.current) return;
    try {
      onBusyChange(
        mode === "ai"
          ? "Detectando balões com IA Vision..."
          : "Detectando balões localmente..."
      );
      const result = await detectAndCleanScene(scene, mode);
      setDetectedBoxes(result.boxes);

      if (result.applied === 0) {
        const msg =
          result.skipped > 0
            ? `${result.skipped} área(s) ignorada(s) para não borrar rostos ou cenário. Use a Varinha ou Retângulo nessas áreas.`
            : "Nenhum balão de texto seguro detectado automaticamente. Tente a Varinha ou Retângulo.";
        onToast(msg, "info");
        return;
      }

      const ctx = canvasRef.current.getContext("2d")!;
      ctx.drawImage(result.canvas, 0, 0);
      setHistory((h) => [...h.slice(-24), scene.cleanedUrl]);
      setRedoStack([]);
      onUpdateProject((prev) => ({
        ...prev,
        scenes: prev.scenes.map((s) =>
          s.id === scene.id
            ? {
                ...s,
                cleanedUrl: result.cleanedUrl,
                isCleaned: true,
                detectedBubbles: result.boxes,
              }
            : s
        ),
      }));
      const skipNote =
        result.skipped > 0
          ? ` (${result.skipped} área(s) ignorada(s) para proteger a arte)`
          : "";
      onToast(`${result.applied} balão(ões) limpo(s) com segurança.${skipNote}`, "ok");
    } catch (err) {
      onToast(err instanceof Error ? err.message : "Erro na limpeza automática.", "err");
    } finally {
      onBusyChange(null);
    }
  }

  async function handleBatchClean() {
    const active = project.scenes.filter((s) => s.use);
    if (active.length === 0) return;

    // Preserva cenas que já foram limpas manualmente ou antes, evitando sobrescrever edições
    const targets = active.filter((s) => !s.isCleaned);
    const preserved = active.length - targets.length;
    if (targets.length === 0) {
      onToast(
        "Todas as cenas ativas já estão limpas. Para refazer uma cena específica, restaure o original dela primeiro.",
        "info"
      );
      return;
    }

    try {
      let totalApplied = 0;
      let totalSkipped = 0;
      const updates = new Map<string, { url: string; boxes: BubbleBox[]; applied: number }>();
      for (let i = 0; i < targets.length; i++) {
        const sc = targets[i];
        onBusyChange(`Limpando cena ${i + 1}/${targets.length}...`);
        const res = await detectAndCleanScene(sc, geminiReady ? "ai" : "local");
        totalApplied += res.applied;
        totalSkipped += res.skipped;
        updates.set(sc.id, { url: res.cleanedUrl, boxes: res.boxes, applied: res.applied });
      }
      if (scene && updates.has(scene.id) && updates.get(scene.id)!.applied > 0) {
        setHistory((h) => [...h.slice(-24), scene.cleanedUrl]);
        setRedoStack([]);
      }
      onUpdateProject((prev) => ({
        ...prev,
        scenes: prev.scenes.map((s) => {
          const upd = updates.get(s.id);
          if (!upd) return s;
          return {
            ...s,
            cleanedUrl: upd.url,
            isCleaned: upd.applied > 0 ? true : s.isCleaned,
            detectedBubbles: upd.boxes,
          };
        }),
      }));
      // Recarrega canvas da cena selecionada
      if (scene && updates.has(scene.id) && canvasRef.current) {
        const upd = updates.get(scene.id)!;
        setDetectedBoxes(upd.boxes);
        if (upd.applied > 0) {
          const img = await loadImageElement(upd.url);
          canvasRef.current.getContext("2d")!.drawImage(img, 0, 0);
        }
      }
      const extras: string[] = [];
      if (totalSkipped > 0) extras.push(`${totalSkipped} área(s) protegida(s)`);
      if (preserved > 0) extras.push(`${preserved} cena(s) já limpa(s) mantida(s)`);
      const extraText = extras.length > 0 ? ` · ${extras.join(" · ")}` : "";
      onToast(
        `Lote concluído: ${totalApplied} balão(ões) limpo(s) em ${targets.length} cena(s)${extraText}.`,
        "ok"
      );
    } catch (err) {
      onToast(err instanceof Error ? err.message : "Erro na limpeza em lote.", "err");
    } finally {
      onBusyChange(null);
    }
  }

  async function handleTrimEdges() {
    if (!scene || !canvasRef.current) return;
    const boxes =
      detectedBoxes.length > 0
        ? detectedBoxes
        : detectBubblesLocally(canvasRef.current.getContext("2d")!, 236);
    const trimmed = trimEdgeBubbles(canvasRef.current, boxes);
    if (!trimmed) {
      onToast("Nenhum balão isolado nas bordas superior/inferior.", "info");
      return;
    }
    const img = await loadImageElement(trimmed);
    canvasRef.current.width = img.naturalWidth;
    canvasRef.current.height = img.naturalHeight;
    canvasRef.current.getContext("2d")!.drawImage(img, 0, 0);
    commitCanvas(true);
    onToast("Bordas com balões recortadas.", "ok");
  }

  async function handleResetOriginal() {
    if (!scene || !canvasRef.current) return;
    const img = await loadImageElement(scene.originalUrl);
    canvasRef.current.width = img.naturalWidth;
    canvasRef.current.height = img.naturalHeight;
    canvasRef.current.getContext("2d")!.drawImage(img, 0, 0);
    setHistory((h) => [...h.slice(-24), scene.cleanedUrl]);
    onUpdateProject((prev) => ({
      ...prev,
      scenes: prev.scenes.map((s) =>
        s.id === scene.id ? { ...s, cleanedUrl: s.originalUrl, isCleaned: false } : s
      ),
    }));
    onToast("Imagem restaurada para o original.", "info");
  }

  if (!scene) {
    return (
      <div className="studio-panel p-12 text-center">
        <p className="font-display text-lg font-bold text-[#202327]">
          Nenhuma cena carregada ainda
        </p>
        <p className="text-sm text-[#5a606a] mt-1">
          Importe um capítulo ou carregue o capítulo demo na etapa Capítulo para limpar os balões.
        </p>
      </div>
    );
  }

  const tools: Array<{ id: ToolMode; label: string; hint: string; icon: typeof Wand2 }> = [
    {
      id: "wand",
      label: "Varinha",
      hint: "Clique dentro de qualquer balão para apagar o texto automaticamente",
      icon: Wand2,
    },
    {
      id: "rect",
      label: "Retângulo",
      hint: "Arraste sobre o texto para apagar preservando o fundo",
      icon: Square,
    },
    {
      id: "inpaintBrush",
      label: "Pincel IA",
      hint: "Pinte sobre áreas texturizadas para reconstruir por difusão",
      icon: Paintbrush,
    },
    {
      id: "paintBrush",
      label: "Cor",
      hint: "Pinte com cor sólida (Alt+clique captura cor da imagem)",
      icon: Pipette,
    },
    {
      id: "restore",
      label: "Restaurar",
      hint: "Traga de volta pixels da imagem original",
      icon: Eraser,
    },
  ];

  return (
    <div className="grid grid-cols-1 lg:grid-cols-[210px_1fr] gap-4 items-stretch min-h-[680px]">
      {/* Faixa lateral de cenas */}
      <aside className="studio-panel p-3 flex flex-col gap-2 max-h-[760px] overflow-y-auto">
        <div className="text-xs font-semibold text-[#5a606a] px-1 pb-1 border-b border-[#d5dae1]">
          Cenas ({project.scenes.length})
        </div>
        {project.scenes.map((s, idx) => {
          const active = s.id === scene.id;
          return (
            <button
              key={s.id}
              type="button"
              onClick={() => onSelectScene(s.id)}
              className={`flex items-center gap-2.5 p-2 rounded-lg text-left transition-colors ${
                active
                  ? "bg-[#fff2e6] ring-1 ring-[#ee6d00]"
                  : "hover:bg-[#e8ebf0]"
              }`}
            >
              <img
                src={s.cleanedUrl}
                alt={`Cena ${idx + 1}`}
                referrerPolicy="no-referrer"
                className="w-11 h-14 object-cover rounded bg-[#1d1f23] shrink-0"
              />
              <div className="min-w-0">
                <div className="font-mono-num text-xs font-semibold text-[#202327]">
                  Cena {String(idx + 1).padStart(2, "0")}
                </div>
                <div className="text-[11px] text-[#5a606a] truncate">
                  {s.isCleaned ? "Limpa" : "Original"}
                </div>
              </div>
            </button>
          );
        })}
      </aside>

      {/* Workspace principal de limpeza */}
      <div className="flex flex-col gap-3 min-w-0">
        {/* Barra superior de ações automáticas */}
        <div className="studio-panel p-3.5 flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              className="studio-btn-accent px-4 py-2 text-xs inline-flex items-center gap-1.5 whitespace-nowrap"
              onClick={() => void handleAutoCleanCurrent(geminiReady ? "ai" : "local")}
            >
              <ScanSearch className="w-3.5 h-3.5" />
              {geminiReady ? "Auto-limpar (IA + Difusão)" : "Auto-limpar local"}
            </button>
            {geminiReady && (
              <button
                type="button"
                className="studio-btn px-3 py-2 text-xs whitespace-nowrap"
                onClick={() => void handleAutoCleanCurrent("local")}
              >
                Detector rápido local
              </button>
            )}
            <button
              type="button"
              className="studio-btn px-3 py-2 text-xs whitespace-nowrap"
              onClick={handleBatchClean}
            >
              Limpar todas ativas
            </button>
            <button
              type="button"
              className="studio-btn px-3 py-2 text-xs inline-flex items-center gap-1.5 whitespace-nowrap"
              onClick={handleTrimEdges}
              title="Corta balões isolados nas bordas superior e inferior"
            >
              <Crop className="w-3.5 h-3.5" />
              Cortar bordas
            </button>
          </div>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              className="studio-btn p-2"
              disabled={history.length === 0}
              onClick={() => void handleUndo()}
              title="Desfazer (Ctrl+Z)"
            >
              <Undo2 className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              className="studio-btn p-2"
              disabled={redoStack.length === 0}
              onClick={() => void handleRedo()}
              title="Refazer (Ctrl+Y)"
            >
              <Redo2 className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              className="studio-btn p-2"
              onClick={() => void handleResetOriginal()}
              title="Restaurar imagem original"
            >
              <RotateCcw className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        {/* Barra de ferramentas manuais */}
        <div className="studio-panel p-3 flex flex-wrap items-center justify-between gap-3">
          <div className="tab-track inline-flex flex-wrap items-center gap-1">
            {tools.map((t) => {
              const Icon = t.icon;
              const active = tool === t.id;
              return (
                <button
                  key={t.id}
                  type="button"
                  title={t.hint}
                  onClick={() => setTool(t.id)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap ${
                    active
                      ? "bg-white text-[#202327] shadow-sm ring-1 ring-[#c2c8d1]"
                      : "text-[#545a64] hover:text-[#202327]"
                  }`}
                >
                  <Icon className={`w-3.5 h-3.5 ${active ? "text-[#ee6d00]" : ""}`} />
                  {t.label}
                </button>
              );
            })}
          </div>

          <div className="flex flex-wrap items-center gap-4 text-xs">
            {(tool === "inpaintBrush" || tool === "paintBrush" || tool === "restore") && (
              <label className="flex items-center gap-2">
                <span className="text-[#5a606a] font-medium">Pincel</span>
                <input
                  type="range"
                  min={6}
                  max={110}
                  value={brushSize}
                  onChange={(e) => setBrushSize(Number(e.target.value))}
                  className="w-24 accent-[#ee6d00]"
                />
                <span className="font-mono-num w-8">{brushSize}px</span>
              </label>
            )}

            {(tool === "wand" || tool === "rect") && (
              <label className="flex items-center gap-2">
                <span className="text-[#5a606a] font-medium">Tolerância</span>
                <input
                  type="range"
                  min={14}
                  max={72}
                  value={threshold}
                  onChange={(e) => setThreshold(Number(e.target.value))}
                  className="w-24 accent-[#ee6d00]"
                />
                <span className="font-mono-num w-6">{threshold}</span>
              </label>
            )}

            {tool === "paintBrush" && (
              <label className="flex items-center gap-1.5">
                <input
                  type="color"
                  value={brushColor}
                  onChange={(e) => setBrushColor(e.target.value)}
                  className="w-7 h-7 rounded cursor-pointer border border-[#b9c0c9]"
                />
                <span className="font-mono-num text-[#5a606a]">{brushColor}</span>
              </label>
            )}

            <button
              type="button"
              onClick={() => setShowCompare((v) => !v)}
              className={`studio-btn px-3 py-1.5 text-xs whitespace-nowrap ${
                showCompare ? "ring-1 ring-[#ee6d00] text-[#b84c00]" : ""
              }`}
            >
              {showCompare ? "Sair Antes/Depois" : "Antes / Depois"}
            </button>

            <div className="flex items-center gap-1">
              <button
                type="button"
                className="studio-btn p-1.5"
                onClick={() => setZoom((z) => Math.max(0.5, Math.round((z - 0.25) * 100) / 100))}
                title="Diminuir zoom"
              >
                <ZoomOut className="w-3.5 h-3.5" />
              </button>
              <span className="font-mono-num w-11 text-center text-[#3c4148]">
                {Math.round(zoom * 100)}%
              </span>
              <button
                type="button"
                className="studio-btn p-1.5"
                onClick={() => setZoom((z) => Math.min(2.5, Math.round((z + 0.25) * 100) / 100))}
                title="Aumentar zoom"
              >
                <ZoomIn className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        </div>

        {/* Visor de imagem em moldura grafite */}
        <div
          ref={viewportRef}
          className="canvas-stage flex-1 rounded-xl border border-[#3a3e44] overflow-auto flex items-start justify-center p-5 min-h-[500px] max-h-[640px]"
        >
          <div
            className="relative inline-block shadow-2xl"
            style={{
              width: `${Math.round(Math.min(720, scene.width) * zoom)}px`,
            }}
          >
            <canvas
              ref={canvasRef}
              onPointerDown={handlePointerDown}
              onPointerMove={handlePointerMove}
              onPointerUp={handlePointerUp}
              onPointerLeave={handlePointerUp}
              className="block w-full h-auto touch-none select-none rounded-sm"
              style={{
                cursor:
                  tool === "wand"
                    ? "crosshair"
                    : tool === "rect"
                    ? "crosshair"
                    : "cell",
              }}
            />

            {/* Camada visual da máscara pintada */}
            <canvas
              ref={maskCanvasRef}
              className="pointer-events-none absolute inset-0 w-full h-full"
            />

            {/* Seleção retangular em andamento */}
            {dragRect && canvasRef.current && (
              <div
                className="pointer-events-none absolute border-2 border-[#ee6d00] bg-[#ee6d00]/20"
                style={{
                  left: `${(dragRect.x / canvasRef.current.width) * 100}%`,
                  top: `${(dragRect.y / canvasRef.current.height) * 100}%`,
                  width: `${(dragRect.w / canvasRef.current.width) * 100}%`,
                  height: `${(dragRect.h / canvasRef.current.height) * 100}%`,
                }}
              />
            )}

            {/* Overlay comparador Antes / Depois */}
            {showCompare && (
              <div className="pointer-events-none absolute inset-0 overflow-hidden">
                <img
                  src={scene.originalUrl}
                  alt="Imagem original para comparação"
                  referrerPolicy="no-referrer"
                  className="absolute inset-0 w-full h-full object-fill"
                  style={{ clipPath: `inset(0 ${100 - comparePct}% 0 0)` }}
                />
                <div
                  className="absolute top-0 bottom-0 w-0.5 bg-[#ee6d00] shadow"
                  style={{ left: `${comparePct}%` }}
                />
                <div className="absolute top-2 left-2 bg-black/75 text-white text-[11px] px-2 py-0.5 rounded font-mono-num">
                  Antes
                </div>
                <div className="absolute top-2 right-2 bg-black/75 text-white text-[11px] px-2 py-0.5 rounded font-mono-num">
                  Depois
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Rodapé com controle do comparador ou dica da ferramenta ativa */}
        <div className="flex flex-wrap items-center justify-between gap-3 px-1 text-xs text-[#5a606a]">
          <span>
            {tools.find((t) => t.id === tool)?.hint} · Segure <b>Alt</b> e clique para capturar uma cor.
          </span>
          {showCompare && (
            <label className="flex items-center gap-2 font-mono-num">
              <span>Divisão</span>
              <input
                type="range"
                min={0}
                max={100}
                value={comparePct}
                onChange={(e) => setComparePct(Number(e.target.value))}
                className="w-40 accent-[#ee6d00]"
              />
              <span>{comparePct}%</span>
            </label>
          )}
        </div>
      </div>
    </div>
  );
}
