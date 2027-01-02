import { useRef, useState } from "react";
import {
  ArrowDown,
  ArrowUp,
  Crop,
  Download,
  FileArchive,
  ImagePlus,
  Layers,
  Scissors,
  Sparkles,
  Trash2,
  Upload,
} from "lucide-react";
import {
  importChapterFiles,
  loadDemoChapter,
  slicePageIntoScenes,
  splitSceneHorizontally,
} from "../lib/chapterImport";
import type {
  ChapterPage,
  SceneCropRect,
  SceneItem,
  StudioProject,
} from "../types/studio";
import { SceneCropModal } from "./SceneCropModal";
import { ToggleSwitch } from "./ToggleSwitch";

interface ChapterStageProps {
  project: StudioProject;
  onUpdateProject: (updater: (prev: StudioProject) => StudioProject) => void;
  onSelectSceneForClean: (sceneId: string) => void;
  onBackupExport: () => void;
  onBackupImport: (file: File) => void;
  onToast: (msg: string, type?: "ok" | "err" | "info") => void;
  onBusyChange: (label: string | null) => void;
}

export function ChapterStage({
  project,
  onUpdateProject,
  onSelectSceneForClean,
  onBackupExport,
  onBackupImport,
  onToast,
  onBusyChange,
}: ChapterStageProps) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const backupInputRef = useRef<HTMLInputElement>(null);
  const replaceInputRef = useRef<HTMLInputElement>(null);
  const replaceTargetRef = useRef<string | null>(null);

  const [dragActive, setDragActive] = useState(false);
  const [sensitivity, setSensitivity] = useState(10);
  const [minGapPct, setMinGapPct] = useState(8);
  const [minHeightPct, setMinHeightPct] = useState(45);
  const [cropSceneId, setCropSceneId] = useState<string | null>(null);

  const activeCount = project.scenes.filter((s) => s.use).length;
  const cleanedCount = project.scenes.filter((s) => s.isCleaned).length;
  const cropSceneIndex = cropSceneId
    ? project.scenes.findIndex((s) => s.id === cropSceneId)
    : -1;
  const cropScene = cropSceneIndex >= 0 ? project.scenes[cropSceneIndex] : null;

  async function handleFiles(files: FileList | File[]) {
    try {
      onBusyChange("Importando capítulo...");
      const pages = await importChapterFiles(files, (m) => onBusyChange(m));
      if (pages.length === 0) {
        onToast("Nenhuma imagem válida encontrada.", "err");
        return;
      }

      const newScenes: SceneItem[] = [];
      for (let i = 0; i < pages.length; i++) {
        onBusyChange(`Recortando cenas da página ${i + 1}/${pages.length}...`);
        const sliced = await slicePageIntoScenes(pages[i], {
          sensitivity,
          minGapRatio: minGapPct / 100,
          minHeightRatio: minHeightPct / 100,
          startOrder: newScenes.length,
        });
        newScenes.push(...sliced);
      }

      onUpdateProject((prev) => {
        const shouldReplace = prev.pages.length === 0;
        const mergedPages: ChapterPage[] = shouldReplace ? pages : [...prev.pages, ...pages];
        const mergedScenes: SceneItem[] = shouldReplace
          ? newScenes
          : [...prev.scenes, ...newScenes].map((s, idx) => ({ ...s, order: idx + 1 }));
        const firstName =
          shouldReplace && pages[0]
            ? pages[0].name.replace(/\.[^.]+$/, "")
            : prev.name;
        return {
          ...prev,
          name: prev.name === "Novo Capítulo" ? firstName : prev.name,
          pages: mergedPages,
          scenes: mergedScenes,
          timeline: {
            ...prev.timeline,
            clips: shouldReplace ? [] : prev.timeline.clips,
          },
        };
      });

      onToast(`${pages.length} página(s) importada(s) e ${newScenes.length} cena(s) recortada(s).`, "ok");
    } catch (err) {
      onToast(err instanceof Error ? err.message : "Erro ao importar capítulo.", "err");
    } finally {
      onBusyChange(null);
    }
  }

  async function handleLoadDemo() {
    try {
      onBusyChange("Carregando capítulo de demonstração...");
      const demo = await loadDemoChapter();
      onUpdateProject((prev) => ({
        ...prev,
        name: "Neo-Seul — Episódio 01",
        pages: demo.pages,
        scenes: demo.scenes,
        bible: {
          personagens: ["Ji-hoon (detetive)", "Irmão desaparecido"],
          glossario: {
            "Neo-Seul": "Metrópole chuvosa onde se passa a investigação.",
            "03:17": "Hora em que o relógio de bolso travou e o irmão sumiu.",
          },
          resumo:
            "Ji-hoon examina o relógio parado do irmão em um telhado chuvoso quando é surpreendido por um sedã preto em um beco.",
          duvidas: ["Quem está dirigindo o sedã preto?"],
          paginasLidas: demo.pages.map((p) => p.name),
        },
        audios: {},
        timeline: { clips: [], extras: [] },
      }));
      onToast("Capítulo demo carregado com 3 cenas prontas para testar!", "ok");
    } catch (err) {
      onToast(err instanceof Error ? err.message : "Falha ao carregar demo.", "err");
    } finally {
      onBusyChange(null);
    }
  }

  async function handleResliceAll() {
    if (project.pages.length === 0) return;
    try {
      onBusyChange("Re-fatiando páginas com nova sensibilidade...");
      const nextScenes: SceneItem[] = [];
      for (let i = 0; i < project.pages.length; i++) {
        const sliced = await slicePageIntoScenes(project.pages[i], {
          sensitivity,
          minGapRatio: minGapPct / 100,
          minHeightRatio: minHeightPct / 100,
          startOrder: nextScenes.length,
        });
        nextScenes.push(...sliced);
      }
      onUpdateProject((prev) => ({
        ...prev,
        scenes: nextScenes,
        timeline: { ...prev.timeline, clips: [] },
      }));
      onToast(`Corte atualizado: ${nextScenes.length} cenas geradas.`, "ok");
    } catch (err) {
      onToast(err instanceof Error ? err.message : "Erro ao recortar cenas.", "err");
    } finally {
      onBusyChange(null);
    }
  }

  async function handleSplitScene(scene: SceneItem) {
    try {
      const [top, bottom] = await splitSceneHorizontally(scene, 0.5);
      onUpdateProject((prev) => {
        const idx = prev.scenes.findIndex((s) => s.id === scene.id);
        if (idx < 0) return prev;
        const copy = [...prev.scenes];
        copy.splice(idx, 1, top, bottom);
        return {
          ...prev,
          scenes: copy.map((s, i) => ({ ...s, order: i + 1 })),
        };
      });
      onToast("Cena dividida em duas.", "ok");
    } catch (err) {
      onToast(err instanceof Error ? err.message : "Erro ao dividir cena.", "err");
    }
  }

  function handleMoveScene(idx: number, delta: -1 | 1) {
    const target = idx + delta;
    if (target < 0 || target >= project.scenes.length) return;
    onUpdateProject((prev) => {
      const copy = [...prev.scenes];
      [copy[idx], copy[target]] = [copy[target], copy[idx]];
      return {
        ...prev,
        scenes: copy.map((s, i) => ({ ...s, order: i + 1 })),
      };
    });
  }

  function handleDeleteScene(sceneId: string) {
    onUpdateProject((prev) => ({
      ...prev,
      scenes: prev.scenes
        .filter((s) => s.id !== sceneId)
        .map((s, i) => ({ ...s, order: i + 1 })),
      timeline: {
        ...prev.timeline,
        clips: prev.timeline.clips.filter((c) => c.sceneId !== sceneId),
      },
    }));
  }

  async function handleReplaceImage(file: File) {
    const sceneId = replaceTargetRef.current;
    if (!sceneId) return;
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = String(reader.result || "");
      const img = new Image();
      img.onload = () => {
        onUpdateProject((prev) => ({
          ...prev,
          scenes: prev.scenes.map((s) =>
            s.id === sceneId
              ? {
                  ...s,
                  originalUrl: dataUrl,
                  cleanedUrl: dataUrl,
                  isCleaned: false,
                  width: img.naturalWidth,
                  height: img.naturalHeight,
                }
              : s
          ),
        }));
        onToast("Imagem da cena substituída.", "ok");
      };
      img.src = dataUrl;
    };
    reader.readAsDataURL(file);
  }

  function handleApplyCrop(
    sceneId: string,
    payload: {
      pageId: string;
      pageName: string;
      originalUrl: string;
      width: number;
      height: number;
      sourceCrop: SceneCropRect;
    }
  ) {
    onUpdateProject((prev) => ({
      ...prev,
      scenes: prev.scenes.map((s) =>
        s.id === sceneId
          ? {
              ...s,
              pageId: payload.pageId,
              pageName: payload.pageName,
              originalUrl: payload.originalUrl,
              cleanedUrl: payload.originalUrl,
              isCleaned: false,
              detectedBubbles: undefined,
              width: payload.width,
              height: payload.height,
              sourceCrop: payload.sourceCrop,
            }
          : s
      ),
    }));
    onToast("Corte atualizado somente nesta cena.", "ok");
  }

  function handleDuplicateAsNewScene(
    afterSceneId: string,
    payload: {
      pageId: string;
      pageName: string;
      originalUrl: string;
      width: number;
      height: number;
      sourceCrop: SceneCropRect;
    }
  ) {
    const newScene: SceneItem = {
      id: `${payload.pageId}_m${Date.now().toString(36)}`,
      pageId: payload.pageId,
      pageName: payload.pageName,
      order: 0,
      originalUrl: payload.originalUrl,
      cleanedUrl: payload.originalUrl,
      isCleaned: false,
      width: payload.width,
      height: payload.height,
      use: true,
      scripts: {},
      sourceHashes: {},
      sourceCrop: payload.sourceCrop,
    };
    onUpdateProject((prev) => {
      const idx = prev.scenes.findIndex((s) => s.id === afterSceneId);
      const copy = [...prev.scenes];
      if (idx >= 0) {
        copy.splice(idx + 1, 0, newScene);
      } else {
        copy.push(newScene);
      }
      return {
        ...prev,
        scenes: copy.map((s, i) => ({ ...s, order: i + 1 })),
      };
    });
    onToast("Nova cena criada a partir da página original.", "ok");
  }

  return (
    <div className="space-y-5">
      {/* Cabeçalho do projeto + ações de backup */}
      <div className="studio-panel p-5 flex flex-wrap items-center justify-between gap-4">
        <div className="flex flex-col gap-1.5 min-w-[240px] flex-1">
          <label
            htmlFor="projectNameInput"
            className="text-xs font-semibold text-[#5a606a]"
          >
            Nome do projeto / capítulo
          </label>
          <input
            id="projectNameInput"
            type="text"
            value={project.name}
            onChange={(e) =>
              onUpdateProject((prev) => ({ ...prev, name: e.target.value }))
            }
            className="studio-input px-3 py-2 text-sm font-display font-semibold max-w-md"
          />
        </div>

        <div className="flex items-center gap-4 text-xs text-[#5a606a] font-mono-num">
          <span>{project.pages.length} págs</span>
          <span aria-hidden="true">·</span>
          <span>
            {activeCount}/{project.scenes.length} cenas ativas
          </span>
          <span aria-hidden="true">·</span>
          <span>{cleanedCount} limpas</span>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            className="studio-btn px-3.5 py-2 text-xs inline-flex items-center gap-1.5 whitespace-nowrap"
            onClick={onBackupExport}
            disabled={project.scenes.length === 0}
          >
            <Download className="w-3.5 h-3.5" />
            Backup
          </button>
          <button
            type="button"
            className="studio-btn px-3.5 py-2 text-xs inline-flex items-center gap-1.5 whitespace-nowrap"
            onClick={() => backupInputRef.current?.click()}
          >
            <Upload className="w-3.5 h-3.5" />
            Restaurar
          </button>
          <input
            ref={backupInputRef}
            type="file"
            accept=".json"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) onBackupImport(f);
              e.target.value = "";
            }}
          />
        </div>
      </div>

      {/* Área de importação ZIP / CBZ / PDF / Imagens */}
      <div
        onDragOver={(e) => {
          e.preventDefault();
          setDragActive(true);
        }}
        onDragLeave={() => setDragActive(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDragActive(false);
          if (e.dataTransfer.files?.length) {
            void handleFiles(e.dataTransfer.files);
          }
        }}
        className={`rounded-2xl border-2 border-dashed p-7 text-center transition-colors ${
          dragActive
            ? "border-[#ee6d00] bg-[#fff5eb]"
            : "border-[#bec4cd] bg-[#f4f5f7] hover:border-[#9fa7b2]"
        }`}
      >
        <div className="max-w-xl mx-auto flex flex-col items-center gap-3">
          <div className="w-12 h-12 rounded-xl bg-[#e4e7ec] border border-[#c9cfd8] flex items-center justify-center text-[#3a3f46]">
            <FileArchive className="w-6 h-6" />
          </div>
          <div>
            <h2 className="font-display text-lg font-bold text-[#202327]">
              Importe um capítulo de manhwa
            </h2>
            <p className="text-sm text-[#5a606a] mt-1">
              Arraste arquivos ZIP, CBZ, PDF ou múltiplas imagens (JPG, PNG, WEBP, AVIF).
              O corte automático separa cada cena pelos vãos lisos.
            </p>
          </div>
          <div className="flex flex-wrap items-center justify-center gap-2.5 pt-1">
            <button
              type="button"
              className="studio-btn-accent px-5 py-2.5 text-sm inline-flex items-center gap-2 whitespace-nowrap"
              onClick={() => fileInputRef.current?.click()}
            >
              <ImagePlus className="w-4 h-4" />
              Selecionar arquivos
            </button>
            <button
              type="button"
              className="studio-btn px-4 py-2.5 text-sm inline-flex items-center gap-2 whitespace-nowrap"
              onClick={handleLoadDemo}
            >
              <Sparkles className="w-4 h-4 text-[#ee6d00]" />
              Carregar capítulo demo
            </button>
          </div>
          <input
            ref={fileInputRef}
            type="file"
            accept=".zip,.cbz,.pdf,image/*"
            multiple
            className="hidden"
            onChange={(e) => {
              if (e.target.files?.length) void handleFiles(e.target.files);
              e.target.value = "";
            }}
          />
          <input
            ref={replaceInputRef}
            type="file"
            accept="image/*"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) void handleReplaceImage(f);
              e.target.value = "";
            }}
          />
        </div>
      </div>

      {/* Controles de corte automático */}
      {project.pages.length > 0 && (
        <div className="studio-panel p-4 flex flex-wrap items-end gap-5">
          <div className="flex-1 min-w-[160px]">
            <div className="flex items-center justify-between text-xs mb-1.5">
              <span className="font-semibold text-[#3f444b]">Sensibilidade ao vão</span>
              <span className="font-mono-num text-[#5a606a]">{sensitivity}</span>
            </div>
            <input
              type="range"
              min={4}
              max={28}
              value={sensitivity}
              onChange={(e) => setSensitivity(Number(e.target.value))}
              className="w-full accent-[#ee6d00]"
            />
          </div>
          <div className="flex-1 min-w-[160px]">
            <div className="flex items-center justify-between text-xs mb-1.5">
              <span className="font-semibold text-[#3f444b]">Vão mínimo (% largura)</span>
              <span className="font-mono-num text-[#5a606a]">{minGapPct}%</span>
            </div>
            <input
              type="range"
              min={3}
              max={20}
              value={minGapPct}
              onChange={(e) => setMinGapPct(Number(e.target.value))}
              className="w-full accent-[#ee6d00]"
            />
          </div>
          <div className="flex-1 min-w-[160px]">
            <div className="flex items-center justify-between text-xs mb-1.5">
              <span className="font-semibold text-[#3f444b]">Altura mín. da cena</span>
              <span className="font-mono-num text-[#5a606a]">{minHeightPct}%</span>
            </div>
            <input
              type="range"
              min={20}
              max={90}
              value={minHeightPct}
              onChange={(e) => setMinHeightPct(Number(e.target.value))}
              className="w-full accent-[#ee6d00]"
            />
          </div>
          <button
            type="button"
            className="studio-btn px-4 py-2 text-xs inline-flex items-center gap-1.5 whitespace-nowrap"
            onClick={handleResliceAll}
          >
            <Scissors className="w-3.5 h-3.5" />
            Recortar novamente
          </button>
        </div>
      )}

      {/* Grade de cenas recortadas */}
      {project.scenes.length > 0 && (
        <div className="space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="font-display text-base font-bold text-[#202327] flex items-center gap-2">
              <Layers className="w-4 h-4 text-[#ee6d00]" />
              Cenas do capítulo
            </h3>
            <span className="text-xs text-[#5a606a]">
              Clique em Ajustar corte para corrigir uma cena pela página original sem alterar as demais.
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
            {project.scenes.map((scene, idx) => (
              <div
                key={scene.id}
                className={`studio-panel overflow-hidden flex flex-col transition-opacity ${
                  scene.use ? "opacity-100" : "opacity-65"
                }`}
              >
                <div className="relative bg-[#1d1f23] aspect-[3/4] overflow-hidden">
                  <img
                    src={scene.cleanedUrl}
                    alt={`Cena ${idx + 1} (${scene.pageName})`}
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-contain"
                  />
                  <div className="absolute inset-x-0 bottom-0 h-14 bg-gradient-to-t from-black/80 via-black/40 to-transparent flex items-end justify-between px-3 pb-2.5 text-white text-xs font-mono-num">
                    <span>Cena {String(idx + 1).padStart(2, "0")}</span>
                    <span>{scene.isCleaned ? "Limpa" : "Original"}</span>
                  </div>
                </div>

                <div className="p-3.5 flex flex-col gap-3 flex-1 justify-between">
                  <div className="flex items-center justify-between gap-2">
                    <div className="text-xs text-[#5a606a] truncate" title={`Origem: ${scene.pageName}`}>
                      {scene.pageName} · <span className="font-mono-num">{scene.width}×{scene.height}</span>
                      {scene.sourceCrop && scene.sourceCrop.h < scene.sourceCrop.pageHeight ? (
                        <span className="block font-mono-num text-[10px] text-[#7a818c]">
                          Origem y: {scene.sourceCrop.y}–{scene.sourceCrop.y + scene.sourceCrop.h}px
                        </span>
                      ) : null}
                    </div>
                    <ToggleSwitch
                      checked={scene.use}
                      onChange={(next) =>
                        onUpdateProject((prev) => ({
                          ...prev,
                          scenes: prev.scenes.map((s) =>
                            s.id === scene.id ? { ...s, use: next } : s
                          ),
                        }))
                      }
                      title={scene.use ? "Cena ativa (clique para pular)" : "Cena pulada"}
                    />
                  </div>

                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      className="studio-btn-accent flex-1 py-1.5 px-2.5 text-xs whitespace-nowrap"
                      onClick={() => onSelectSceneForClean(scene.id)}
                    >
                      Limpar balões
                    </button>
                    <button
                      type="button"
                      className="studio-btn p-1.5"
                      title="Ajustar corte na página original"
                      aria-label="Ajustar corte na página original"
                      disabled={project.pages.length === 0}
                      onClick={() => setCropSceneId(scene.id)}
                    >
                      <Crop className="w-3.5 h-3.5 text-[#ee6d00]" />
                    </button>
                    <button
                      type="button"
                      className="studio-btn p-1.5"
                      title="Dividir cena ao meio"
                      onClick={() => handleSplitScene(scene)}
                    >
                      <Scissors className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      className="studio-btn p-1.5"
                      title="Trocar imagem"
                      onClick={() => {
                        replaceTargetRef.current = scene.id;
                        replaceInputRef.current?.click();
                      }}
                    >
                      <Upload className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      className="studio-btn p-1.5"
                      title="Mover para cima"
                      disabled={idx === 0}
                      onClick={() => handleMoveScene(idx, -1)}
                    >
                      <ArrowUp className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      className="studio-btn p-1.5"
                      title="Mover para baixo"
                      disabled={idx === project.scenes.length - 1}
                      onClick={() => handleMoveScene(idx, 1)}
                    >
                      <ArrowDown className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      className="studio-btn p-1.5 text-[#dc2626]"
                      title="Remover cena"
                      onClick={() => handleDeleteScene(scene.id)}
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {cropScene && project.pages.length > 0 && (
        <SceneCropModal
          scene={cropScene}
          sceneIndex={cropSceneIndex}
          pages={project.pages}
          allScenes={project.scenes}
          onClose={() => setCropSceneId(null)}
          onApplyCrop={handleApplyCrop}
          onDuplicateAsNewScene={handleDuplicateAsNewScene}
          onToast={onToast}
        />
      )}
    </div>
  );
}
