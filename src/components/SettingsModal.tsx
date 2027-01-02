import { useState } from "react";
import {
  Check,
  Copy,
  Download,
  FileText,
  Film,
  RefreshCw,
  Sliders,
  Sparkles,
  Volume2,
  X,
  KeyRound,
  Clapperboard,
} from "lucide-react";
import { VoicePreviewButton } from "./VoicePreviewButton";
import {
  DEFAULT_API_PREFS,
  DEFAULT_DIRECTOR_NAME,
  GEMINI_VOICES,
  type ApiPreferences,
  type Capabilities,
  type StudioProject,
  type ThinkingLevel,
  type VideoFormat,
  type VoiceProvider,
} from "../types/studio";

interface SettingsModalProps {
  open: boolean;
  onClose: () => void;
  project: StudioProject;
  capabilities: Capabilities;
  onUpdateProject: (updater: (prev: StudioProject) => StudioProject) => void;
  onRefreshCapabilities: () => Promise<void>;
  onOpenDirector: () => void;
  onToast: (msg: string, type?: "ok" | "err" | "info") => void;
}

declare global {
  interface Window {
    webtoonDesktop?: {
      isDesktop: boolean;
      platform: string;
      openApiKeysFile?: () => Promise<{ ok: boolean; path?: string; error?: string }>;
      reloadApiKeysFile?: () => Promise<{ ok: boolean }>;
    };
  }
}

const KEYS_TXT_TEMPLATE = `# Webtoon Studio - Chaves de API (Uso Local e Pessoal)
GEMINI_API_KEY=
ELEVENLABS_API_KEY=
OPENAI_API_KEY=`;

const OPENAI_DEFAULT_VOICES = [
  { id: "openai:onyx", label: "Onyx — Grave e cinematográfica" },
  { id: "openai:alloy", label: "Alloy — Neutra e clara" },
  { id: "openai:echo", label: "Echo — Suave masculina" },
  { id: "openai:fable", label: "Fable — Narrativa expressiva" },
  { id: "openai:nova", label: "Nova — Energética feminina" },
  { id: "openai:shimmer", label: "Shimmer — Calma feminina" },
];

export function SettingsModal({
  open,
  onClose,
  project,
  capabilities,
  onUpdateProject,
  onRefreshCapabilities,
  onOpenDirector,
  onToast,
}: SettingsModalProps) {
  const [refreshing, setRefreshing] = useState(false);
  const [copiedEnv, setCopiedEnv] = useState(false);

  if (!open) return null;

  const prefs: ApiPreferences = {
    ...DEFAULT_API_PREFS,
    ...(project.apiPrefs || {}),
  };

  function updatePrefs(patch: Partial<ApiPreferences>) {
    onUpdateProject((prev) => ({
      ...prev,
      apiPrefs: {
        ...DEFAULT_API_PREFS,
        ...(prev.apiPrefs || {}),
        ...patch,
      },
    }));
  }

  const isDesktop = Boolean(typeof window !== "undefined" && window.webtoonDesktop?.isDesktop);

  async function handleRefresh() {
    setRefreshing(true);
    try {
      if (isDesktop && window.webtoonDesktop?.reloadApiKeysFile) {
        await window.webtoonDesktop.reloadApiKeysFile();
      }
      await onRefreshCapabilities();
      onToast("Status dos provedores atualizado.", "ok");
    } catch {
      onToast("Não foi possível consultar o servidor agora.", "err");
    } finally {
      setRefreshing(false);
    }
  }

  async function handleOpenKeysFile() {
    if (!window.webtoonDesktop?.openApiKeysFile) return;
    try {
      const res = await window.webtoonDesktop.openApiKeysFile();
      if (res.ok) {
        onToast(
          "chaves_api.txt aberto! Cole suas chaves, salve (Ctrl+S) e clique em Atualizar status.",
          "info"
        );
      } else {
        onToast(res.error || "Não foi possível abrir o arquivo chaves_api.txt.", "err");
      }
    } catch {
      onToast("Erro ao abrir o arquivo de chaves.", "err");
    }
  }

  async function handleCopyTemplate() {
    try {
      await navigator.clipboard.writeText(KEYS_TXT_TEMPLATE);
      setCopiedEnv(true);
      onToast("Modelo de chaves_api.txt copiado para a área de transferência.", "ok");
      window.setTimeout(() => setCopiedEnv(false), 2200);
    } catch {
      onToast("Não foi possível copiar automaticamente.", "info");
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 bg-black/45 flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="settings-modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="studio-panel w-full max-w-2xl max-h-[90vh] flex flex-col overflow-hidden">
        {/* Cabeçalho */}
        <div className="px-6 py-4 bg-[#e6e9ee] border-b border-[#c5cbd3] flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <Sliders className="w-4 h-4 text-[#ee6d00]" />
            <h2
              id="settings-modal-title"
              className="font-display text-base font-bold text-[#202327]"
            >
              Configurações do Estúdio
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="studio-btn p-1.5 text-[#484e57] hover:text-[#202327]"
            aria-label="Fechar configurações"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Corpo rolável */}
        <div className="p-6 overflow-y-auto space-y-6">
          {/* 1. Provedores de API e Chaves */}
          <section className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <KeyRound className="w-4 h-4 text-[#ee6d00]" />
                <h3 className="font-display text-sm font-bold text-[#202327]">
                  Provedores e chaves de API
                </h3>
              </div>
              <button
                type="button"
                onClick={() => void handleRefresh()}
                disabled={refreshing}
                className="studio-btn px-3 py-1.5 text-xs inline-flex items-center gap-1.5"
              >
                <RefreshCw
                  className={`w-3.5 h-3.5 text-[#ee6d00] ${refreshing ? "animate-spin" : ""}`}
                />
                Atualizar status
              </button>
            </div>

            <div className="divide-y divide-[#d5dbe2] rounded-lg border border-[#c5cbd3] bg-[#f7f8fa] text-xs">
              <div className="px-4 py-3 flex items-center justify-between gap-3">
                <div>
                  <div className="font-semibold text-[#202327]">
                    Gemini (Roteiro, Visão e TTS grátis)
                  </div>
                  <div className="font-mono-num text-[11px] text-[#5a606a]">
                    Variável: GEMINI_API_KEY
                  </div>
                </div>
                <span
                  className={`font-semibold whitespace-nowrap ${
                    capabilities.geminiReady ? "text-[#166534]" : "text-[#b91c1c]"
                  }`}
                >
                  {capabilities.geminiReady ? "Configurada" : "Não definida"}
                </span>
              </div>

              <div className="px-4 py-3 flex items-center justify-between gap-3">
                <div>
                  <div className="font-semibold text-[#202327]">
                    ElevenLabs (vozes premium opcionais)
                  </div>
                  <div className="font-mono-num text-[11px] text-[#5a606a]">
                    Variável: ELEVENLABS_API_KEY
                  </div>
                </div>
                <span
                  className={`font-semibold whitespace-nowrap ${
                    capabilities.elevenLabsReady ? "text-[#166534]" : "text-[#6b7280]"
                  }`}
                >
                  {capabilities.elevenLabsReady ? "Configurada" : "Opcional"}
                </span>
              </div>

              <div className="px-4 py-3 flex items-center justify-between gap-3">
                <div>
                  <div className="font-semibold text-[#202327]">
                    OpenAI TTS (vozes opcionais)
                  </div>
                  <div className="font-mono-num text-[11px] text-[#5a606a]">
                    Variável: OPENAI_API_KEY
                  </div>
                </div>
                <span
                  className={`font-semibold whitespace-nowrap ${
                    capabilities.openAiReady ? "text-[#166534]" : "text-[#6b7280]"
                  }`}
                >
                  {capabilities.openAiReady ? "Configurada" : "Opcional"}
                </span>
              </div>
            </div>

            <div className="rounded-lg border border-[#cfd5dd] bg-[#eef0f4] p-4 space-y-2.5 text-xs text-[#3b4048]">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="leading-relaxed">
                  Por segurança, as chaves nunca são digitadas nem salvas no navegador — ficam apenas no servidor local ou no arquivo de texto simples <b>chaves_api.txt</b>.
                </p>
                {isDesktop && window.webtoonDesktop?.openApiKeysFile && (
                  <button
                    type="button"
                    onClick={() => void handleOpenKeysFile()}
                    className="studio-btn-accent px-3.5 py-2 text-xs inline-flex items-center gap-1.5 whitespace-nowrap"
                  >
                    <FileText className="w-3.5 h-3.5" />
                    Abrir chaves_api.txt (Bloco de Notas)
                  </button>
                )}
              </div>
              <ul className="space-y-1 text-[11px] leading-relaxed list-disc list-inside text-[#474d56]">
                <li>
                  <b>No site publicado (sem chaves):</b> você pode importar capítulos, ajustar recortes, limpar balões localmente, escrever o roteiro manualmente, subir seus próprios áudios e exportar o vídeo completo sem nenhuma API.
                </li>
                <li>
                  <b>No executável Windows (.exe):</b> abra o arquivo comum <b>chaves_api.txt</b> (ao lado do <b>Webtoon Studio.exe</b>) no Bloco de Notas, cole suas chaves, salve (<b>Ctrl+S</b>) e clique em <b>Atualizar status</b> — sem precisar reiniciar nem mexer em <b>.env</b>.
                </li>
                <li>
                  <b>No app web (servidor próprio):</b> defina as variáveis acima em <b>Settings &gt; Secrets</b>.
                </li>
              </ul>
              <div className="pt-1 flex items-start justify-between gap-3">
                <pre className="flex-1 rounded bg-[#1e2126] text-[#e5e7eb] px-3 py-2 text-[11px] font-mono-num leading-relaxed overflow-x-auto">
                  {KEYS_TXT_TEMPLATE}
                </pre>
                <button
                  type="button"
                  onClick={() => void handleCopyTemplate()}
                  className="studio-btn px-3 py-2 text-xs inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
                >
                  {copiedEnv ? (
                    <Check className="w-3.5 h-3.5 text-[#166534]" />
                  ) : (
                    <Copy className="w-3.5 h-3.5" />
                  )}
                  {copiedEnv ? "Copiado" : "Copiar modelo"}
                </button>
              </div>
            </div>
          </section>

          {/* 2. Preferências de IA e Geração */}
          <section className="space-y-3 pt-1 border-t border-[#d6dbe2]">
            <div className="flex items-center gap-2 pt-3">
              <Sparkles className="w-4 h-4 text-[#ee6d00]" />
              <h3 className="font-display text-sm font-bold text-[#202327]">
                Parâmetros de IA e geração
              </h3>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-semibold text-[#484e57] mb-1.5">
                  Raciocínio do roteiro (Gemini)
                </label>
                <select
                  value={prefs.thinkingLevel}
                  onChange={(e) =>
                    updatePrefs({ thinkingLevel: e.target.value as ThinkingLevel })
                  }
                  className="studio-input w-full px-3 py-2 text-xs"
                >
                  <option value="low">Equilibrado (mais coeso e detalhado)</option>
                  <option value="minimal">Rápido (menor latência)</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#484e57] mb-1.5">
                  Resolução de análise de imagem
                </label>
                <select
                  value={prefs.aiImageMaxSize}
                  onChange={(e) =>
                    updatePrefs({
                      aiImageMaxSize: Number(e.target.value) as 720 | 900 | 1200,
                    })
                  }
                  className="studio-input w-full px-3 py-2 text-xs"
                >
                  <option value={720}>720px — Mais rápido</option>
                  <option value={900}>900px — Recomendado</option>
                  <option value={1200}>1200px — Textos pequenos</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#484e57] mb-1.5">
                  Formato padrão de vídeo
                </label>
                <select
                  value={project.format}
                  onChange={(e) =>
                    onUpdateProject((prev) => ({
                      ...prev,
                      format: e.target.value as VideoFormat,
                    }))
                  }
                  className="studio-input w-full px-3 py-2 text-xs"
                >
                  <option value="16:9">Horizontal 16:9 (YouTube)</option>
                  <option value="9:16">Vertical 9:16 (Shorts / Reels)</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#484e57] mb-1.5">
                  Pausa padrão entre cenas: {project.pauseBetweenScenes.toFixed(1)}s
                </label>
                <input
                  type="range"
                  min={0}
                  max={2}
                  step={0.1}
                  value={project.pauseBetweenScenes}
                  onChange={(e) =>
                    onUpdateProject((prev) => ({
                      ...prev,
                      pauseBetweenScenes: Number(e.target.value),
                    }))
                  }
                  className="w-full accent-[#ee6d00]"
                />
              </div>
            </div>
          </section>

          {/* 3. Preferências de Narração */}
          <section className="space-y-3 pt-1 border-t border-[#d6dbe2]">
            <div className="flex items-center gap-2 pt-3">
              <Volume2 className="w-4 h-4 text-[#ee6d00]" />
              <h3 className="font-display text-sm font-bold text-[#202327]">
                Preferências de voz
              </h3>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-semibold text-[#484e57] mb-1.5">
                  Provedor de voz padrão
                </label>
                <select
                  value={prefs.defaultVoiceProvider}
                  onChange={(e) => {
                    const provider = e.target.value as VoiceProvider;
                    const defaultVoiceId =
                      provider === "openai"
                        ? "openai:onyx"
                        : provider === "gemini"
                        ? "Kore"
                        : prefs.defaultVoiceId;
                    updatePrefs({ defaultVoiceProvider: provider, defaultVoiceId });
                  }}
                  className="studio-input w-full px-3 py-2 text-xs"
                >
                  <option value="gemini">Gemini TTS (grátis integrado)</option>
                  <option value="openai">
                    OpenAI TTS {capabilities.openAiReady ? "(ativa)" : "(pendente)"}
                  </option>
                  <option value="elevenlabs">
                    ElevenLabs {capabilities.elevenLabsReady ? "(ativa)" : "(pendente)"}
                  </option>
                </select>
              </div>

              {prefs.defaultVoiceProvider !== "elevenlabs" && (
                <div>
                  <label className="block text-xs font-semibold text-[#484e57] mb-1.5">
                    Voz padrão
                  </label>
                  <div className="flex items-center gap-2">
                    <select
                      value={prefs.defaultVoiceId}
                      onChange={(e) => updatePrefs({ defaultVoiceId: e.target.value })}
                      className="studio-input flex-1 min-w-0 px-3 py-2 text-xs"
                    >
                      {prefs.defaultVoiceProvider === "openai"
                        ? OPENAI_DEFAULT_VOICES.map((v) => (
                            <option key={v.id} value={v.id}>
                              {v.label}
                            </option>
                          ))
                        : GEMINI_VOICES.map((v) => (
                            <option key={v.id} value={v.id}>
                              {v.name} — {v.tone}
                            </option>
                          ))}
                    </select>
                    <VoicePreviewButton
                      voiceId={
                        prefs.defaultVoiceProvider === "openai"
                          ? prefs.defaultVoiceId.startsWith("openai:")
                            ? prefs.defaultVoiceId
                            : "openai:onyx"
                          : GEMINI_VOICES.some((v) => v.id === prefs.defaultVoiceId)
                          ? prefs.defaultVoiceId
                          : "Kore"
                      }
                      voiceName={
                        prefs.defaultVoiceProvider === "openai"
                          ? OPENAI_DEFAULT_VOICES.find((v) => v.id === prefs.defaultVoiceId)?.label ||
                            "Onyx"
                          : GEMINI_VOICES.find((v) => v.id === prefs.defaultVoiceId)?.name || "Kore"
                      }
                      provider={prefs.defaultVoiceProvider}
                      language="pt"
                      voiceDirection={project.voiceDirection}
                      disabled={
                        prefs.defaultVoiceProvider === "openai"
                          ? !capabilities.openAiReady
                          : !capabilities.geminiReady
                      }
                      disabledReason={
                        prefs.defaultVoiceProvider === "openai"
                          ? "Configure OPENAI_API_KEY em chaves_api.txt ou Settings > Secrets para ouvir a prévia."
                          : "Configure GEMINI_API_KEY em chaves_api.txt ou Settings > Secrets para ouvir a prévia."
                      }
                      onToast={onToast}
                      compact
                    />
                  </div>
                </div>
              )}

              <div>
                <label className="block text-xs font-semibold text-[#484e57] mb-1.5">
                  Estabilidade ElevenLabs: {prefs.elevenStability.toFixed(2)}
                </label>
                <input
                  type="range"
                  min={0}
                  max={1}
                  step={0.05}
                  value={prefs.elevenStability}
                  onChange={(e) =>
                    updatePrefs({ elevenStability: Number(e.target.value) })
                  }
                  className="w-full accent-[#ee6d00]"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#484e57] mb-1.5">
                  Seed fixa ElevenLabs
                </label>
                <input
                  type="number"
                  min={0}
                  max={999999}
                  value={prefs.elevenSeed}
                  onChange={(e) =>
                    updatePrefs({
                      elevenSeed: Math.max(0, Math.floor(Number(e.target.value) || 0)),
                    })
                  }
                  className="studio-input w-full px-3 py-2 text-xs font-mono-num"
                />
              </div>
            </div>
          </section>

          {/* 4. Atalho do Diretor */}
          <section className="pt-1 border-t border-[#d6dbe2]">
            <div className="pt-3 flex flex-wrap items-center justify-between gap-3">
              <div className="space-y-0.5 max-w-md">
                <div className="flex items-center gap-2 text-xs font-bold text-[#202327]">
                  <Clapperboard className="w-4 h-4 text-[#ee6d00]" />
                  Diretor ativo: {project.directorName || DEFAULT_DIRECTOR_NAME}
                </div>
                <p className="text-[11px] text-[#5a606a] leading-relaxed">
                  Defina manualmente a identidade da narração, suba um arquivo `.txt` e controle o tom da voz na aba Roteiro.
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onOpenDirector();
                }}
                className="studio-btn px-3.5 py-2 text-xs inline-flex items-center gap-1.5 whitespace-nowrap"
              >
                <Clapperboard className="w-3.5 h-3.5 text-[#ee6d00]" />
                Abrir Diretor
              </button>
            </div>
          </section>

          {/* 5. Vídeo comercial pronto (16:9 MP4) */}
          <section className="pt-1 border-t border-[#d6dbe2] space-y-3">
            <div className="pt-3 flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2 text-xs font-bold text-[#202327]">
                <Film className="w-4 h-4 text-[#ee6d00]" />
                Vídeo comercial pronto (16:9 · 45s)
              </div>
              <a
                href="/promo/webtoon-studio-comercial-16x9.mp4"
                download="webtoon-studio-comercial-16x9.mp4"
                className="studio-btn-accent px-3.5 py-2 text-xs inline-flex items-center gap-1.5 whitespace-nowrap"
              >
                <Download className="w-3.5 h-3.5" />
                Baixar MP4
              </a>
            </div>
            <div className="rounded-lg overflow-hidden border border-[#c5cbd3] bg-[#14161a]">
              <video
                src="/promo/webtoon-studio-comercial-16x9.mp4"
                controls
                preload="metadata"
                className="w-full aspect-video block"
              />
            </div>
          </section>
        </div>

        {/* Rodapé */}
        <div className="px-6 py-3.5 bg-[#e6e9ee] border-t border-[#c5cbd3] flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="studio-btn-accent px-5 py-2 text-xs"
          >
            Concluir
          </button>
        </div>
      </div>
    </div>
  );
}
