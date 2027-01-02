import { useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  Check,
  Crop,
  Maximize2,
  PlusSquare,
  X,
} from "lucide-react";
import { cropPageToDataUrl } from "../lib/chapterImport";
import type { ChapterPage, SceneCropRect, SceneItem } from "../types/studio";

interface SceneCropModalProps {
  scene: SceneItem;
  sceneIndex: number;
  pages: ChapterPage[];
  allScenes: SceneItem[];
  onClose: () => void;
  onApplyCrop: (
    sceneId: string,
    payload: {
      pageId: string;
      pageName: string;
      originalUrl: string;
      width: number;
      height: number;
      sourceCrop: SceneCropRect;
    }
  ) => void;
  onDuplicateAsNewScene: (
    afterSceneId: string,
    payload: {
      pageId: string;
      pageName: string;
      originalUrl: string;
      width: number;
      height: number;
      sourceCrop: SceneCropRect;
    }
  ) => void;
  onToast: (msg: string, type?: "ok" | "err" | "info") => void;
}

type DragMode =
  | "move"
  | "n"
  | "s"
  | "e"
  | "w"
  | "nw"
  | "ne"
  | "sw"
  | "se";

const MIN_PX = 24;

function clampRect(
  r: { x: number; y: number; w: number; h: number },
  pw: number,
  ph: number
): { x: number; y: number; w: number; h: number } {
  const w = Math.max(MIN_PX, Math.min(pw, Math.round(r.w)));
  const h = Math.max(MIN_PX, Math.min(ph, Math.round(r.h)));
  const x = Math.max(0, Math.min(pw - w, Math.round(r.x)));
  const y = Math.max(0, Math.min(ph - h, Math.round(r.y)));
  return { x, y, w, h };
}

export function SceneCropModal({
  scene,
  sceneIndex,
  pages,
  allScenes,
  onClose,
  onApplyCrop,
  onDuplicateAsNewScene,
  onToast,
}: SceneCropModalProps) {
  const initialPage =
    pages.find((p) => p.id === scene.pageId) || pages[0] || null;

  const [selectedPageId, setSelectedPageId] = useState<string>(
    initialPage?.id || ""
  );
  const activePage = useMemo(
    () => pages.find((p) => p.id === selectedPageId) || initialPage,
    [pages, selectedPageId, initialPage]
  );

  const [rect, setRect] = useState<{ x: number; y: number; w: number; h: number }>(() => {
    if (!activePage) return { x: 0, y: 0, w: 100, h: 100 };
    if (scene.sourceCrop && scene.pageId === activePage.id) {
      return clampRect(scene.sourceCrop, activePage.width, activePage.height);
    }
    return { x: 0, y: 0, w: activePage.width, h: activePage.height };
  });

  const [applying, setApplying] = useState(false);
  const [previewUrl, setPreviewUrl] = useState<string>("");
  const stageRef = useRef<HTMLDivElement>(null);
  const dragRef = useRef<{
    mode: DragMode;
    startClientX: number;
    startClientY: number;
    startRect: { x: number; y: number; w: number; h: number };
    scaleX: number;
    scaleY: number;
  } | null>(null);

  // Outras cenas vindas da mesma página original (apenas referência visual)
  const siblingRefs = useMemo(() => {
    if (!activePage) return [];
    return allScenes
      .map((s, idx) => ({ scene: s, idx }))
      .filter(
        ({ scene: s }) =>
          s.id !== scene.id &&
          s.pageId === activePage.id &&
          Boolean(s.sourceCrop)
      );
  }, [allScenes, activePage, scene.id]);

  // Atualiza recorte quando o usuário troca a página original de referência
  function handleChangeSourcePage(nextPageId: string) {
    setSelectedPageId(nextPageId);
    const pg = pages.find((p) => p.id === nextPageId);
    if (!pg) return;
    if (scene.sourceCrop && scene.pageId === nextPageId) {
      setRect(clampRect(scene.sourceCrop, pg.width, pg.height));
    } else {
      setRect({ x: 0, y: 0, w: pg.width, h: pg.height });
    }
  }

  // Prévia ao vivo com pequeno debounce para manter o arraste liso
  useEffect(() => {
    if (!activePage) return;
    let cancelled = false;
    const timer = window.setTimeout(() => {
      cropPageToDataUrl(activePage, rect)
        .then((res) => {
          if (!cancelled) setPreviewUrl(res.dataUrl);
        })
        .catch(() => {});
    }, 80);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [activePage, rect]);

  if (!activePage) return null;

  const pw = activePage.width;
  const ph = activePage.height;

  function beginDrag(e: React.PointerEvent, mode: DragMode) {
    e.preventDefault();
    e.stopPropagation();
    const box = stageRef.current?.getBoundingClientRect();
    if (!box || box.width <= 0 || box.height <= 0) return;

    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    dragRef.current = {
      mode,
      startClientX: e.clientX,
      startClientY: e.clientY,
      startRect: { ...rect },
      scaleX: pw / box.width,
      scaleY: ph / box.height,
    };
  }

  function onDragMove(e: React.PointerEvent) {
    const drag = dragRef.current;
    if (!drag) return;
    e.preventDefault();

    const dx = (e.clientX - drag.startClientX) * drag.scaleX;
    const dy = (e.clientY - drag.startClientY) * drag.scaleY;
    const s = drag.startRect;

    let x = s.x;
    let y = s.y;
    let w = s.w;
    let h = s.h;

    if (drag.mode === "move") {
      x = Math.max(0, Math.min(pw - w, s.x + dx));
      y = Math.max(0, Math.min(ph - h, s.y + dy));
    } else {
      if (drag.mode.includes("w")) {
        const nextX = Math.max(0, Math.min(s.x + s.w - MIN_PX, s.x + dx));
        w = s.x + s.w - nextX;
        x = nextX;
      }
      if (drag.mode.includes("e")) {
        w = Math.max(MIN_PX, Math.min(pw - s.x, s.w + dx));
      }
      if (drag.mode.includes("n")) {
        const nextY = Math.max(0, Math.min(s.y + s.h - MIN_PX, s.y + dy));
        h = s.y + s.h - nextY;
        y = nextY;
      }
      if (drag.mode.includes("s")) {
        h = Math.max(MIN_PX, Math.min(ph - s.y, s.h + dy));
      }
    }

    setRect({
      x: Math.round(x),
      y: Math.round(y),
      w: Math.round(w),
      h: Math.round(h),
    });
  }

  function endDrag() {
    dragRef.current = null;
  }

  async function commitCrop(asNew: boolean) {
    if (!activePage) return;
    setApplying(true);
    try {
      const result = await cropPageToDataUrl(activePage, rect);
      const payload = {
        pageId: activePage.id,
        pageName: activePage.name,
        originalUrl: result.dataUrl,
        width: result.width,
        height: result.height,
        sourceCrop: result.sourceCrop,
      };
      if (asNew) {
        onDuplicateAsNewScene(scene.id, payload);
      } else {
        onApplyCrop(scene.id, payload);
      }
      onClose();
    } catch (err) {
      onToast(
        err instanceof Error ? err.message : "Erro ao aplicar recorte.",
        "err"
      );
    } finally {
      setApplying(false);
    }
  }

  const pctLeft = (rect.x / pw) * 100;
  const pctTop = (rect.y / ph) * 100;
  const pctWidth = (rect.w / pw) * 100;
  const pctHeight = (rect.h / ph) * 100;

  return (
    <div
      className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-3 sm:p-5"
      role="dialog"
      aria-modal="true"
      aria-labelledby="crop-modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="studio-panel w-full max-w-5xl max-h-[92vh] flex flex-col overflow-hidden">
        {/* Cabeçalho */}
        <div className="px-5 py-3.5 bg-[#e6e9ee] border-b border-[#c5cbd3] flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <Crop className="w-4 h-4 text-[#ee6d00] shrink-0" />
            <h2
              id="crop-modal-title"
              className="font-display text-sm sm:text-base font-bold text-[#202327] whitespace-nowrap"
            >
              Ajustar corte — Cena {String(sceneIndex + 1).padStart(2, "0")}
            </h2>
          </div>

          <div className="flex items-center gap-2.5 flex-1 justify-end min-w-[220px]">
            <label
              htmlFor="cropSourcePage"
              className="text-xs font-semibold text-[#484e57] whitespace-nowrap hidden sm:inline"
            >
              Página original:
            </label>
            <select
              id="cropSourcePage"
              value={activePage.id}
              onChange={(e) => handleChangeSourcePage(e.target.value)}
              className="studio-input px-2.5 py-1.5 text-xs max-w-[240px] flex-1"
            >
              {pages.map((p, idx) => (
                <option key={p.id} value={p.id}>
                  #{idx + 1} · {p.name} ({p.width}×{p.height})
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={onClose}
              className="studio-btn p-1.5 text-[#484e57]"
              aria-label="Fechar ajuste de corte"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Área principal: página inteira à esquerda + controles/prévia à direita */}
        <div className="flex-1 overflow-hidden grid grid-cols-1 lg:grid-cols-[1fr_300px]">
          {/* Palco rolável com a página original sem corte */}
          <div className="bg-[#1b1e24] overflow-auto p-5 flex items-start justify-center min-h-[300px]">
            <div
              ref={stageRef}
              onPointerMove={onDragMove}
              onPointerUp={endDrag}
              onPointerCancel={endDrag}
              className="relative select-none overflow-hidden shadow-2xl touch-none"
              style={{ width: "min(100%, 540px)" }}
            >
              <img
                src={activePage.dataUrl}
                alt={`Página original ${activePage.name}`}
                draggable={false}
                className="w-full h-auto block pointer-events-none"
              />

              {/* Contornos discretos das outras cenas vindas da mesma página */}
              {siblingRefs.map(({ scene: sib, idx }) => {
                const sc = sib.sourceCrop!;
                return (
                  <div
                    key={sib.id}
                    className="absolute border border-dashed border-white/55 pointer-events-none"
                    style={{
                      left: `${(sc.x / pw) * 100}%`,
                      top: `${(sc.y / ph) * 100}%`,
                      width: `${(sc.w / pw) * 100}%`,
                      height: `${(sc.h / ph) * 100}%`,
                    }}
                  >
                    <span className="inline-block bg-black/70 text-white/90 text-[10px] font-mono-num px-1.5 py-0.5">
                      Cena {String(idx + 1).padStart(2, "0")}
                    </span>
                  </div>
                );
              })}

              {/* Retângulo ativo de corte (escurece o entorno via box-shadow) */}
              <div
                onPointerDown={(e) => beginDrag(e, "move")}
                className="absolute border-2 border-[#ee6d00] cursor-move"
                style={{
                  left: `${pctLeft}%`,
                  top: `${pctTop}%`,
                  width: `${pctWidth}%`,
                  height: `${pctHeight}%`,
                  boxShadow: "0 0 0 9999px rgba(14, 16, 20, 0.62)",
                }}
              >
                {/* Etiqueta compacta do tamanho atual */}
                <div className="pointer-events-none absolute top-1 left-1 bg-[#ee6d00] text-white text-[10px] font-mono-num font-semibold px-1.5 py-0.5 rounded-sm shadow">
                  {rect.w}×{rect.h}
                </div>

                {/* Alças nas bordas */}
                <div
                  onPointerDown={(e) => beginDrag(e, "n")}
                  className="absolute -top-1.5 left-1/2 -translate-x-1/2 w-12 h-3 bg-[#ee6d00] border border-white rounded-full cursor-ns-resize"
                  title="Ajustar topo"
                />
                <div
                  onPointerDown={(e) => beginDrag(e, "s")}
                  className="absolute -bottom-1.5 left-1/2 -translate-x-1/2 w-12 h-3 bg-[#ee6d00] border border-white rounded-full cursor-ns-resize"
                  title="Ajustar base"
                />
                <div
                  onPointerDown={(e) => beginDrag(e, "w")}
                  className="absolute -left-1.5 top-1/2 -translate-y-1/2 w-3 h-12 bg-[#ee6d00] border border-white rounded-full cursor-ew-resize"
                  title="Ajustar esquerda"
                />
                <div
                  onPointerDown={(e) => beginDrag(e, "e")}
                  className="absolute -right-1.5 top-1/2 -translate-y-1/2 w-3 h-12 bg-[#ee6d00] border border-white rounded-full cursor-ew-resize"
                  title="Ajustar direita"
                />

                {/* Alças nos cantos */}
                <div
                  onPointerDown={(e) => beginDrag(e, "nw")}
                  className="absolute -top-2 -left-2 w-4 h-4 bg-white border-2 border-[#ee6d00] rounded-sm cursor-nwse-resize"
                />
                <div
                  onPointerDown={(e) => beginDrag(e, "ne")}
                  className="absolute -top-2 -right-2 w-4 h-4 bg-white border-2 border-[#ee6d00] rounded-sm cursor-nesw-resize"
                />
                <div
                  onPointerDown={(e) => beginDrag(e, "sw")}
                  className="absolute -bottom-2 -left-2 w-4 h-4 bg-white border-2 border-[#ee6d00] rounded-sm cursor-nesw-resize"
                />
                <div
                  onPointerDown={(e) => beginDrag(e, "se")}
                  className="absolute -bottom-2 -right-2 w-4 h-4 bg-white border-2 border-[#ee6d00] rounded-sm cursor-nwse-resize"
                />
              </div>
            </div>
          </div>

          {/* Barra lateral com prévia, coordenadas exatas e ações */}
          <aside className="bg-[#f4f5f7] border-t lg:border-t-0 lg:border-l border-[#c5cbd3] p-4 flex flex-col gap-4 overflow-y-auto">
            <div className="space-y-1.5">
              <div className="text-xs font-semibold text-[#3f444b]">
                Prévia do recorte
              </div>
              <div className="bg-[#1b1e24] rounded-lg aspect-[3/4] max-h-56 overflow-hidden flex items-center justify-center border border-[#c5cbd3]">
                {previewUrl ? (
                  <img
                    src={previewUrl}
                    alt="Prévia do novo corte"
                    className="w-full h-full object-contain"
                  />
                ) : (
                  <span className="text-[11px] text-[#9aa3af]">
                    Gerando prévia...
                  </span>
                )}
              </div>
            </div>

            {/* Ajuste numérico fino */}
            <div className="space-y-2">
              <div className="flex items-center justify-between text-xs">
                <span className="font-semibold text-[#3f444b]">
                  Coordenadas (px)
                </span>
                <span className="font-mono-num text-[11px] text-[#5a606a]">
                  Página {pw}×{ph}
                </span>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <label className="text-[11px] text-[#5a606a] space-y-1">
                  <span>Início X</span>
                  <input
                    type="number"
                    min={0}
                    max={Math.max(0, pw - MIN_PX)}
                    value={rect.x}
                    onChange={(e) =>
                      setRect((prev) =>
                        clampRect({ ...prev, x: Number(e.target.value) || 0 }, pw, ph)
                      )
                    }
                    className="studio-input w-full px-2 py-1 text-xs font-mono-num"
                  />
                </label>
                <label className="text-[11px] text-[#5a606a] space-y-1">
                  <span>Início Y</span>
                  <input
                    type="number"
                    min={0}
                    max={Math.max(0, ph - MIN_PX)}
                    value={rect.y}
                    onChange={(e) =>
                      setRect((prev) =>
                        clampRect({ ...prev, y: Number(e.target.value) || 0 }, pw, ph)
                      )
                    }
                    className="studio-input w-full px-2 py-1 text-xs font-mono-num"
                  />
                </label>
                <label className="text-[11px] text-[#5a606a] space-y-1">
                  <span>Largura</span>
                  <input
                    type="number"
                    min={MIN_PX}
                    max={pw}
                    value={rect.w}
                    onChange={(e) =>
                      setRect((prev) =>
                        clampRect({ ...prev, w: Number(e.target.value) || MIN_PX }, pw, ph)
                      )
                    }
                    className="studio-input w-full px-2 py-1 text-xs font-mono-num"
                  />
                </label>
                <label className="text-[11px] text-[#5a606a] space-y-1">
                  <span>Altura</span>
                  <input
                    type="number"
                    min={MIN_PX}
                    max={ph}
                    value={rect.h}
                    onChange={(e) =>
                      setRect((prev) =>
                        clampRect({ ...prev, h: Number(e.target.value) || MIN_PX }, pw, ph)
                      )
                    }
                    className="studio-input w-full px-2 py-1 text-xs font-mono-num"
                  />
                </label>
              </div>

              <div className="flex items-center gap-1.5 pt-1">
                <button
                  type="button"
                  onClick={() =>
                    setRect((prev) => clampRect({ ...prev, x: 0, w: pw }, pw, ph))
                  }
                  className="studio-btn flex-1 px-2 py-1.5 text-[11px]"
                >
                  Largura total
                </button>
                <button
                  type="button"
                  onClick={() => setRect({ x: 0, y: 0, w: pw, h: ph })}
                  className="studio-btn flex-1 px-2 py-1.5 text-[11px] inline-flex items-center justify-center gap-1"
                >
                  <Maximize2 className="w-3 h-3" />
                  Página inteira
                </button>
              </div>
            </div>

            {scene.isCleaned && (
              <div className="rounded-lg border border-[#e5c07b] bg-[#fff8eb] p-2.5 text-[11px] text-[#7a4b00] flex items-start gap-2 leading-snug">
                <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                <span>
                  Esta cena já estava limpa. Ao aplicar um novo recorte, ela usará a imagem original sem limpeza.
                </span>
              </div>
            )}

            <p className="text-[11px] text-[#5a606a] leading-snug">
              As demais cenas, o roteiro, os áudios e a ordem da timeline permanecem intactos.
            </p>

            <div className="space-y-2 mt-auto pt-1">
              <button
                type="button"
                disabled={applying}
                onClick={() => void commitCrop(false)}
                className="studio-btn-accent w-full py-2.5 px-3 text-xs inline-flex items-center justify-center gap-1.5"
              >
                <Check className="w-3.5 h-3.5" />
                Aplicar só nesta cena
              </button>
              <button
                type="button"
                disabled={applying}
                onClick={() => void commitCrop(true)}
                className="studio-btn w-full py-2 px-3 text-xs inline-flex items-center justify-center gap-1.5"
              >
                <PlusSquare className="w-3.5 h-3.5 text-[#ee6d00]" />
                Criar nova cena daqui
              </button>
            </div>
          </aside>
        </div>
      </div>
    </div>
  );
}
