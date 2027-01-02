import { useCallback, useEffect, useRef, useState } from "react";
import { CheckCircle2, AlertCircle, Info, Loader2, Settings } from "lucide-react";
import { ChapterStage } from "./components/ChapterStage";
import { EditorStage } from "./components/EditorStage";
import { InpaintStage } from "./components/InpaintStage";
import { NarrationStage } from "./components/NarrationStage";
import { ScriptStage } from "./components/ScriptStage";
import { SettingsModal } from "./components/SettingsModal";
import {
  exportProjectToJsonFile,
  importProjectFromJsonFile,
  loadProject,
  saveProject,
} from "./lib/storage";
import {
  createEmptyProject,
  type Capabilities,
  type LangCode,
  type StudioProject,
  type StudioTab,
} from "./types/studio";

interface ToastItem {
  id: number;
  message: string;
  type: "ok" | "err" | "info";
}

const TABS: Array<{ id: StudioTab; label: string }> = [
  { id: "capitulo", label: "Capítulo" },
  { id: "limpar", label: "Limpar" },
  { id: "roteiro", label: "Roteiro" },
  { id: "narracao", label: "Narração" },
  { id: "editor", label: "Editor" },
];

export default function App() {
  const [project, setProject] = useState<StudioProject>(() => createEmptyProject());
  const [hydrated, setHydrated] = useState(false);
  const [activeTab, setActiveTab] = useState<StudioTab>("capitulo");
  const [activeLang, setActiveLang] = useState<LangCode>("pt");
  const [selectedCleanId, setSelectedCleanId] = useState<string | null>(null);
  const [busyLabel, setBusyLabel] = useState<string | null>(null);
  const [busyCancel, setBusyCancel] = useState<(() => void) | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [directorSignal, setDirectorSignal] = useState(0);
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const [capabilities, setCapabilities] = useState<Capabilities>({
    geminiReady: false,
    elevenLabsReady: false,
    openAiReady: false,
    ttsEngine: "gemini-3.8-flash-lite-tts",
    visionEngine: "gemini-helium",
    inpaintMode: "vision-assisted-local-diffusion",
  });

  const saveTimerRef = useRef<number | null>(null);

  const pushToast = useCallback(
    (message: string, type: "ok" | "err" | "info" = "info") => {
      const id = Date.now() + Math.floor(Math.random() * 1000);
      setToasts((prev) => [...prev.slice(-3), { id, message, type }]);
      if (type !== "err") {
        window.setTimeout(() => {
          setToasts((prev) => prev.filter((t) => t.id !== id));
        }, 4500);
      }
    },
    []
  );

  const refreshCapabilities = useCallback(async () => {
    const res = await fetch("/api/capabilities");
    if (!res.ok) throw new Error("Falha ao verificar provedores");
    const data = (await res.json()) as Capabilities;
    setCapabilities(data);
  }, []);

  // Carrega capacidades do servidor + projeto salvo no IndexedDB
  useEffect(() => {
    refreshCapabilities().catch(() => {});

    loadProject()
      .then((saved) => {
        if (saved) {
          setProject(saved);
          if (saved.scenes[0]) setSelectedCleanId(saved.scenes[0].id);
        }
      })
      .finally(() => setHydrated(true));
  }, [refreshCapabilities]);

  // Auto-save silencioso no IndexedDB
  useEffect(() => {
    if (!hydrated) return;
    if (saveTimerRef.current) window.clearTimeout(saveTimerRef.current);
    saveTimerRef.current = window.setTimeout(() => {
      saveProject(project).catch(() => {});
    }, 350);
    return () => {
      if (saveTimerRef.current) window.clearTimeout(saveTimerRef.current);
    };
  }, [project, hydrated]);

  const updateProject = useCallback(
    (updater: (prev: StudioProject) => StudioProject) => {
      setProject((prev) => updater(prev));
    },
    []
  );

  const handleBusyCancelChange = useCallback((fn: (() => void) | null) => {
    setBusyCancel(() => fn);
  }, []);

  const handleSelectSceneForClean = useCallback((sceneId: string) => {
    setSelectedCleanId(sceneId);
    setActiveTab("limpar");
  }, []);

  const handleOpenDirector = useCallback(() => {
    setActiveTab("roteiro");
    setDirectorSignal((n) => n + 1);
  }, []);

  const handleBackupImport = useCallback(
    async (file: File) => {
      try {
        setBusyLabel("Restaurando backup do projeto...");
        const restored = await importProjectFromJsonFile(file);
        setProject(restored);
        setSelectedCleanId(restored.scenes[0]?.id || null);
        pushToast(`Projeto "${restored.name}" restaurado.`, "ok");
      } catch (err) {
        pushToast(
          err instanceof Error ? err.message : "Erro ao importar backup.",
          "err"
        );
      } finally {
        setBusyLabel(null);
      }
    },
    [pushToast]
  );

  return (
    <div className="min-h-screen flex flex-col">
      {/* Barra superior única com 3 zonas: Marca | 5 etapas | 1 ação principal */}
      <header className="studio-bar sticky top-0 z-30 h-16 px-4 sm:px-6 flex items-center justify-between gap-4 lg:gap-8">
        <a
          href="#top"
          onClick={(e) => {
            e.preventDefault();
            setActiveTab("capitulo");
          }}
          className="flex items-center gap-2.5 font-display text-base sm:text-lg font-extrabold tracking-tight text-[#202327] whitespace-nowrap shrink-0"
        >
          <img
            src="/icon.png"
            alt=""
            className="w-8 h-8 shrink-0 object-contain"
          />
          <span>Webtoon Studio</span>
        </a>

        <nav
          className="flex h-full items-stretch gap-3 sm:gap-6 shrink-0"
          aria-label="Etapas do estúdio"
        >
          {TABS.map((tab) => {
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`relative flex items-center h-full px-1 text-xs sm:text-sm font-semibold whitespace-nowrap shrink-0 transition-colors cursor-pointer border-b-2 ${
                  active
                    ? "text-[#ee6d00] border-[#ee6d00]"
                    : "text-[#4c525c] border-transparent hover:text-[#202327]"
                }`}
              >
                {tab.label}
              </button>
            );
          })}
        </nav>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setSettingsOpen(true)}
            className="studio-btn px-2.5 sm:px-3 py-2 text-xs sm:text-sm inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
            title="Configurações de API, voz e geração"
            aria-label="Configurações"
          >
            <Settings className="w-4 h-4 text-[#4c525c]" />
            <span className="hidden lg:inline">Configurações</span>
          </button>

          <button
            type="button"
            className="studio-btn-accent px-4 py-2 text-xs sm:text-sm whitespace-nowrap shrink-0"
            onClick={() => setActiveTab("editor")}
          >
            Exportar vídeo
          </button>
        </div>
      </header>

      {/* Conteúdo principal */}
      <main className="flex-1 w-full max-w-[1440px] mx-auto px-4 sm:px-6 py-6">
        {!hydrated ? (
          <div className="studio-panel p-12 flex items-center justify-center gap-3 text-sm text-[#5a606a]">
            <Loader2 className="w-4 h-4 animate-spin text-[#ee6d00]" />
            Carregando workspace local...
          </div>
        ) : (
          <>
            {activeTab === "capitulo" && (
              <ChapterStage
                project={project}
                onUpdateProject={updateProject}
                onSelectSceneForClean={handleSelectSceneForClean}
                onBackupExport={() => exportProjectToJsonFile(project)}
                onBackupImport={(f) => void handleBackupImport(f)}
                onToast={pushToast}
                onBusyChange={setBusyLabel}
              />
            )}
            {activeTab === "limpar" && (
              <InpaintStage
                project={project}
                selectedSceneId={selectedCleanId}
                onSelectScene={setSelectedCleanId}
                onUpdateProject={updateProject}
                onToast={pushToast}
                onBusyChange={setBusyLabel}
                geminiReady={capabilities.geminiReady}
              />
            )}
            {activeTab === "roteiro" && (
              <ScriptStage
                project={project}
                activeLang={activeLang}
                onLangChange={setActiveLang}
                onUpdateProject={updateProject}
                onToast={pushToast}
                onBusyChange={setBusyLabel}
                onBusyCancelChange={handleBusyCancelChange}
                geminiReady={capabilities.geminiReady}
                directorOpenSignal={directorSignal}
              />
            )}
            {activeTab === "narracao" && (
              <NarrationStage
                project={project}
                activeLang={activeLang}
                onLangChange={setActiveLang}
                onUpdateProject={updateProject}
                onToast={pushToast}
                onBusyChange={setBusyLabel}
                geminiReady={capabilities.geminiReady}
                elevenLabsReady={capabilities.elevenLabsReady}
                openAiReady={capabilities.openAiReady}
                onOpenSettings={() => setSettingsOpen(true)}
                onOpenDirector={handleOpenDirector}
              />
            )}
            {activeTab === "editor" && (
              <EditorStage
                project={project}
                activeLang={activeLang}
                onLangChange={setActiveLang}
                onUpdateProject={updateProject}
                onToast={pushToast}
              />
            )}
          </>
        )}
      </main>

      {/* Modal de Configurações */}
      <SettingsModal
        open={settingsOpen}
        onClose={() => setSettingsOpen(false)}
        project={project}
        capabilities={capabilities}
        onUpdateProject={updateProject}
        onRefreshCapabilities={refreshCapabilities}
        onOpenDirector={handleOpenDirector}
        onToast={pushToast}
      />

      {/* Overlay de processamento assíncrono */}
      {busyLabel && (
        <div className="fixed inset-0 z-50 bg-black/45 flex items-center justify-center p-4">
          <div className="studio-panel px-7 py-6 max-w-sm w-full text-center space-y-3">
            <Loader2 className="w-7 h-7 animate-spin text-[#ee6d00] mx-auto" />
            <p className="text-sm font-semibold text-[#202327]">{busyLabel}</p>
            {busyCancel && (
              <button
                type="button"
                onClick={busyCancel}
                className="studio-btn px-4 py-1.5 text-xs"
              >
                Cancelar
              </button>
            )}
          </div>
        </div>
      )}

      {/* Notificações Toast */}
      {toasts.length > 0 && (
        <div className="fixed right-5 bottom-5 z-50 flex flex-col gap-2 max-w-md">
          {toasts.map((t) => {
            const Icon =
              t.type === "ok"
                ? CheckCircle2
                : t.type === "err"
                ? AlertCircle
                : Info;
            const bg =
              t.type === "ok"
                ? "bg-[#166534] text-white"
                : t.type === "err"
                ? "bg-[#b91c1c] text-white"
                : "bg-[#24282e] text-white";
            return (
              <button
                key={t.id}
                type="button"
                onClick={() =>
                  setToasts((prev) => prev.filter((item) => item.id !== t.id))
                }
                className={`${bg} px-4 py-3 rounded-xl shadow-xl text-left text-xs font-medium flex items-start gap-2.5 cursor-pointer`}
              >
                <Icon className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{t.message}</span>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
