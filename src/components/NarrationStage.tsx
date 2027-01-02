import { useEffect, useRef, useState } from "react";
import {
  Clapperboard,
  Play,
  Sliders,
  Square,
  Trash2,
  Upload,
  Volume2,
  Wand2,
} from "lucide-react";
import { measureAudioDuration } from "../lib/videoExporter";
import { VoicePreviewButton } from "./VoicePreviewButton";
import {
  DEFAULT_API_PREFS,
  DEFAULT_DIRECTOR_NAME,
  GEMINI_VOICES,
  LANGUAGES,
  sha1Hex,
  type LangCode,
  type SceneAudio,
  type SceneItem,
  type StudioProject,
  type VoiceOption,
} from "../types/studio";

const OPENAI_VOICES: Array<{ id: string; name: string; provider: "openai"; tone: string }> = [
  { id: "openai:onyx", name: "Onyx", provider: "openai", tone: "Grave e cinematográfica" },
  { id: "openai:alloy", name: "Alloy", provider: "openai", tone: "Neutra e clara" },
  { id: "openai:echo", name: "Echo", provider: "openai", tone: "Suave masculina" },
  { id: "openai:fable", name: "Fable", provider: "openai", tone: "Narrativa expressiva" },
  { id: "openai:nova", name: "Nova", provider: "openai", tone: "Energética feminina" },
  { id: "openai:shimmer", name: "Shimmer", provider: "openai", tone: "Calma feminina" },
];

type AnyVoice = VoiceOption | { id: string; name: string; provider: "openai"; tone: string };

interface NarrationStageProps {
  project: StudioProject;
  activeLang: LangCode;
  onLangChange: (lang: LangCode) => void;
  onUpdateProject: (updater: (prev: StudioProject) => StudioProject) => void;
  onToast: (msg: string, type?: "ok" | "err" | "info") => void;
  onBusyChange: (label: string | null) => void;
  geminiReady: boolean;
  elevenLabsReady: boolean;
  openAiReady?: boolean;
  onOpenSettings: () => void;
  onOpenDirector: () => void;
}

export function NarrationStage({
  project,
  activeLang,
  onLangChange,
  onUpdateProject,
  onToast,
  onBusyChange,
  geminiReady,
  elevenLabsReady,
  openAiReady = false,
  onOpenSettings,
  onOpenDirector,
}: NarrationStageProps) {
  const prefs = { ...DEFAULT_API_PREFS, ...(project.apiPrefs || {}) };
  const [selectedVoice, setSelectedVoice] = useState<string>(prefs.defaultVoiceId || "Kore");
  const [elevenVoices, setElevenVoices] = useState<VoiceOption[]>([]);
  const [playingKey, setPlayingKey] = useState<string | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const uploadRef = useRef<HTMLInputElement>(null);
  const uploadTargetRef = useRef<string | null>(null);

  useEffect(() => {
    if (project.apiPrefs?.defaultVoiceId) {
      setSelectedVoice(project.apiPrefs.defaultVoiceId);
    }
  }, [project.apiPrefs?.defaultVoiceId]);

  useEffect(() => {
    if (!elevenLabsReady) return;
    fetch("/api/elevenlabs/voices")
      .then((r) => r.json())
      .then((data: { voices?: Array<{ id: string; name: string; label?: string; previewUrl?: string }> }) => {
        if (data.voices?.length) {
          setElevenVoices(
            data.voices.map((v) => ({
              id: v.id,
              name: v.name,
              provider: "elevenlabs",
              tone: v.label || "ElevenLabs",
              previewUrl: v.previewUrl,
            }))
          );
        }
      })
      .catch(() => {});
  }, [elevenLabsReady]);

  const allVoices: AnyVoice[] = [
    ...GEMINI_VOICES,
    ...(openAiReady ? OPENAI_VOICES : []),
    ...elevenVoices,
  ];
  const currentVoiceObj: AnyVoice =
    allVoices.find((v) => v.id === selectedVoice) || GEMINI_VOICES[0];

  function stopPlayback() {
    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current = null;
    }
    setPlayingKey(null);
  }

  function playAudio(audio: SceneAudio) {
    if (playingKey === audio.key) {
      stopPlayback();
      return;
    }
    stopPlayback();
    const el = new Audio(audio.dataUrl);
    audioRef.current = el;
    setPlayingKey(audio.key);
    el.onended = () => setPlayingKey(null);
    el.onerror = () => {
      setPlayingKey(null);
      onToast("Não foi possível reproduzir este áudio.", "err");
    };
    el.play().catch(() => {
      setPlayingKey(null);
      onToast("Clique novamente para liberar reprodução no navegador.", "info");
    });
  }

  async function synthesizeScene(scene: SceneItem, force = false): Promise<SceneAudio | null> {
    const text = (scene.scripts[activeLang] || "").trim();
    if (!text) return null;

    const key = `${scene.id}:${activeLang}`;
    const existing = project.audios[key];
    // Áudio importado manualmente sempre tem prioridade
    if (!force && existing?.source === "importado") return existing;

    const voiceDir = (project.voiceDirection || "").trim();
    const hash = await sha1Hex(`${currentVoiceObj.id}|${activeLang}|${voiceDir}|${text}`);
    if (!force && existing && existing.hash === hash) return existing;

    const endpoint =
      currentVoiceObj.provider === "elevenlabs"
        ? "/api/elevenlabs/tts"
        : currentVoiceObj.provider === "openai"
        ? "/api/openai/tts"
        : "/api/tts";
    const body =
      currentVoiceObj.provider === "elevenlabs"
        ? {
            text,
            voiceId: currentVoiceObj.id,
            stability: prefs.elevenStability,
            seed: prefs.elevenSeed,
          }
        : currentVoiceObj.provider === "openai"
        ? { text, voiceId: currentVoiceObj.id, voiceDirection: voiceDir }
        : { text, voice: currentVoiceObj.id, language: activeLang, voiceDirection: voiceDir };

    const res = await fetch(endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    const data = (await res.json()) as {
      audioBase64?: string;
      mimeType?: string;
      error?: string;
    };
    if (!res.ok || !data.audioBase64) {
      throw new Error(data.error || "Falha ao sintetizar áudio.");
    }

    const mimeType = data.mimeType || "audio/wav";
    const dataUrl = `data:${mimeType};base64,${data.audioBase64}`;
    const duration = await measureAudioDuration(dataUrl);

    return {
      key,
      sceneId: scene.id,
      lang: activeLang,
      dataUrl,
      mimeType,
      duration,
      source: "gerado",
      voice: currentVoiceObj.name,
      hash,
    };
  }

  function ensureVoiceProviderReady(): boolean {
    if (currentVoiceObj.provider === "elevenlabs" && !elevenLabsReady) {
      onToast("ElevenLabs não está configurada neste servidor. Você pode importar seu próprio áudio normalmente.", "info");
      return false;
    }
    if (currentVoiceObj.provider === "openai" && !openAiReady) {
      onToast("OpenAI TTS não está configurada neste servidor. Você pode importar seu próprio áudio normalmente.", "info");
      return false;
    }
    if (currentVoiceObj.provider === "gemini" && !geminiReady) {
      onToast("A API Gemini não está configurada neste site publicado. Você ainda pode importar seu próprio áudio em cada cena ou usar o app desktop com chaves_api.txt.", "info");
      return false;
    }
    return true;
  }

  async function handleGenerateOne(scene: SceneItem) {
    if (!ensureVoiceProviderReady()) return;
    try {
      onBusyChange(`Gerando narração (${currentVoiceObj.name})...`);
      const audio = await synthesizeScene(scene, true);
      if (!audio) {
        onToast("Escreva o roteiro desta cena antes de narrar.", "info");
        return;
      }
      onUpdateProject((prev) => ({
        ...prev,
        audios: { ...prev.audios, [audio.key]: audio },
      }));
      onToast(`Áudio gerado (${audio.duration.toFixed(1)}s).`, "ok");
    } catch (err) {
      onToast(err instanceof Error ? err.message : "Erro ao gerar narração.", "err");
    } finally {
      onBusyChange(null);
    }
  }

  async function handleGenerateAll() {
    if (!ensureVoiceProviderReady()) return;
    const active = project.scenes.filter(
      (s) => s.use && Boolean(s.scripts[activeLang]?.trim())
    );
    if (active.length === 0) {
      onToast(
        `Nenhuma cena ativa com roteiro em ${activeLang.toUpperCase()}.`,
        "info"
      );
      return;
    }

    try {
      let generated = 0;
      const newEntries: Record<string, SceneAudio> = {};
      for (let i = 0; i < active.length; i++) {
        const sc = active[i];
        onBusyChange(`Narrando cena ${i + 1}/${active.length}...`);
        const audio = await synthesizeScene(sc, false);
        if (audio) {
          newEntries[audio.key] = audio;
          generated++;
        }
      }
      onUpdateProject((prev) => ({
        ...prev,
        audios: { ...prev.audios, ...newEntries },
      }));
      onToast(`${generated} áudio(s) prontos em ${activeLang.toUpperCase()}.`, "ok");
    } catch (err) {
      onToast(err instanceof Error ? err.message : "Erro na geração em lote.", "err");
    } finally {
      onBusyChange(null);
    }
  }

  function handleUploadAudio(file: File) {
    const sceneId = uploadTargetRef.current;
    if (!sceneId) return;
    const reader = new FileReader();
    reader.onload = async () => {
      const dataUrl = String(reader.result || "");
      const duration = await measureAudioDuration(dataUrl);
      const key = `${sceneId}:${activeLang}`;
      const audio: SceneAudio = {
        key,
        sceneId,
        lang: activeLang,
        dataUrl,
        mimeType: file.type || "audio/mpeg",
        duration,
        source: "importado",
        voice: file.name,
        hash: `manual_${Date.now()}`,
      };
      onUpdateProject((prev) => ({
        ...prev,
        audios: { ...prev.audios, [key]: audio },
      }));
      onToast(`Áudio importado (${duration.toFixed(1)}s) com prioridade.`, "ok");
    };
    reader.readAsDataURL(file);
  }

  function handleDeleteAudio(key: string) {
    stopPlayback();
    onUpdateProject((prev) => {
      const copy = { ...prev.audios };
      delete copy[key];
      return { ...prev, audios: copy };
    });
  }

  const readyCount = project.scenes.filter(
    (s) => s.use && Boolean(project.audios[`${s.id}:${activeLang}`])
  ).length;
  const activeCount = project.scenes.filter((s) => s.use).length;

  return (
    <div className="space-y-4">
      <div className="studio-panel p-5 flex flex-wrap items-end justify-between gap-4">
        <div className="flex flex-wrap items-end gap-4 flex-1">
          <div className="min-w-[170px]">
            <label className="block text-xs font-semibold text-[#484e57] mb-1.5">
              Idioma das vozes
            </label>
            <select
              value={activeLang}
              onChange={(e) => onLangChange(e.target.value as LangCode)}
              className="studio-input w-full px-3 py-2 text-sm"
            >
              {LANGUAGES.map((l) => (
                <option key={l.code} value={l.code}>
                  {l.label}
                </option>
              ))}
            </select>
          </div>

          <div className="min-w-[260px] flex-1 max-w-lg">
            <label className="block text-xs font-semibold text-[#484e57] mb-1.5">
              Voz do narrador
            </label>
            <div className="flex items-center gap-2">
              <select
                value={selectedVoice}
                onChange={(e) => setSelectedVoice(e.target.value)}
                className="studio-input flex-1 min-w-0 px-3 py-2 text-sm"
              >
                <optgroup label="Vozes gratuitas integradas (Gemini TTS)">
                  {GEMINI_VOICES.map((v) => (
                    <option key={v.id} value={v.id}>
                      {v.name} — {v.tone}
                    </option>
                  ))}
                </optgroup>
                {openAiReady && (
                  <optgroup label="OpenAI TTS (configurada no servidor)">
                    {OPENAI_VOICES.map((v) => (
                      <option key={v.id} value={v.id}>
                        {v.name} — {v.tone}
                      </option>
                    ))}
                  </optgroup>
                )}
                {elevenVoices.length > 0 && (
                  <optgroup label="ElevenLabs (configurada no servidor)">
                    {elevenVoices.map((v) => (
                      <option key={v.id} value={v.id}>
                        {v.name} ({v.tone})
                      </option>
                    ))}
                  </optgroup>
                )}
              </select>
              <VoicePreviewButton
                voiceId={currentVoiceObj.id}
                voiceName={currentVoiceObj.name}
                provider={currentVoiceObj.provider}
                language={activeLang}
                voiceDirection={project.voiceDirection}
                previewUrl={"previewUrl" in currentVoiceObj ? currentVoiceObj.previewUrl : undefined}
                elevenStability={prefs.elevenStability}
                elevenSeed={prefs.elevenSeed}
                disabled={
                  (currentVoiceObj.provider === "gemini" && !geminiReady) ||
                  (currentVoiceObj.provider === "openai" && !openAiReady) ||
                  (currentVoiceObj.provider === "elevenlabs" && !elevenLabsReady)
                }
                disabledReason={
                  currentVoiceObj.provider === "gemini"
                    ? "Configure GEMINI_API_KEY em chaves_api.txt (desktop) ou Settings > Secrets (web) para ouvir a prévia."
                    : currentVoiceObj.provider === "openai"
                    ? "Configure OPENAI_API_KEY para ouvir a prévia."
                    : "Configure ELEVENLABS_API_KEY para ouvir a prévia."
                }
                onToast={onToast}
              />
            </div>
          </div>

          <div className="text-xs text-[#5a606a] pb-2 font-mono-num">
            {readyCount}/{activeCount} ativas com áudio
          </div>
        </div>

        <button
          type="button"
          className="studio-btn-accent px-5 py-2.5 text-sm inline-flex items-center gap-2 whitespace-nowrap"
          onClick={handleGenerateAll}
          disabled={!geminiReady && currentVoiceObj.provider === "gemini"}
        >
          <Wand2 className="w-4 h-4" />
          Narrar todas as cenas ativas
        </button>
      </div>

      {/* Barra de status dos provedores + atalhos para Diretor e Configurações */}
      <div className="studio-panel p-4 flex flex-wrap items-center justify-between gap-3 text-xs">
        <div className="flex flex-wrap items-center gap-3">
          <span className="font-semibold text-[#202327]">Motores:</span>
          <span className={geminiReady ? "text-[#166534] font-medium" : "text-[#b91c1c] font-medium"}>
            Gemini TTS {geminiReady ? "(ativo)" : "(pendente)"}
          </span>
          <span className="text-[#9ca3af]" aria-hidden="true">·</span>
          <span className={elevenLabsReady ? "text-[#166534] font-medium" : "text-[#5a606a]"}>
            ElevenLabs {elevenLabsReady ? "(ativa)" : "(opcional)"}
          </span>
          <span className="text-[#9ca3af]" aria-hidden="true">·</span>
          <span className={openAiReady ? "text-[#166534] font-medium" : "text-[#5a606a]"}>
            OpenAI TTS {openAiReady ? "(ativa)" : "(opcional)"}
          </span>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={onOpenDirector}
            className="studio-btn px-3 py-1.5 text-xs inline-flex items-center gap-1.5 whitespace-nowrap"
          >
            <Clapperboard className="w-3.5 h-3.5 text-[#ee6d00]" />
            Diretor: {project.directorName || DEFAULT_DIRECTOR_NAME}
          </button>
          <button
            type="button"
            onClick={onOpenSettings}
            className="studio-btn px-3 py-1.5 text-xs inline-flex items-center gap-1.5 whitespace-nowrap"
          >
            <Sliders className="w-3.5 h-3.5 text-[#ee6d00]" />
            Configurações
          </button>
        </div>
      </div>

      {project.scenes.length === 0 ? (
        <div className="studio-panel p-12 text-center">
          <p className="font-display text-lg font-bold text-[#202327]">
            Nenhuma cena para narrar
          </p>
          <p className="text-sm text-[#5a606a] mt-1">
            Importe um capítulo e escreva o roteiro antes de gerar os áudios.
          </p>
        </div>
      ) : (
        <div className="studio-panel overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse min-w-[680px]">
              <thead className="bg-[#e6e9ee] border-b border-[#c5cbd3] text-[11px] font-semibold text-[#474d56]">
                <tr>
                  <th className="py-2.5 px-4 w-28">Cena</th>
                  <th className="py-2.5 px-4">Texto</th>
                  <th className="py-2.5 px-4 w-44">Áudio</th>
                  <th className="py-2.5 px-4 w-56 text-right">Ações</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#d8dde4] text-sm">
                {project.scenes.map((scene, idx) => {
                  const key = `${scene.id}:${activeLang}`;
                  const audio = project.audios[key];
                  const text = scene.scripts[activeLang] || "";
                  const isPlaying = playingKey === key;

                  return (
                    <tr
                      key={scene.id}
                      className={scene.use ? "" : "opacity-55"}
                    >
                      <td className="py-3 px-4 font-mono-num font-semibold text-xs">
                        <div className="flex items-center gap-2">
                          <img
                            src={scene.cleanedUrl}
                            alt={`Cena ${idx + 1}`}
                            referrerPolicy="no-referrer"
                            className="w-9 h-12 rounded object-cover bg-[#1d1f23]"
                          />
                          <span>#{String(idx + 1).padStart(2, "0")}</span>
                        </div>
                      </td>
                      <td className="py-3 px-4 text-xs leading-relaxed text-[#2d3138]">
                        {text || (
                          <span className="italic text-[#7c828d]">
                            Sem roteiro neste idioma.
                          </span>
                        )}
                      </td>
                      <td className="py-3 px-4 text-xs font-mono-num">
                        {audio ? (
                          <div className="text-[#16a34a] font-medium flex items-center gap-1.5">
                            <Volume2 className="w-3.5 h-3.5 shrink-0" />
                            <span>
                              {audio.duration.toFixed(1)}s · {audio.source}
                            </span>
                          </div>
                        ) : (
                          <span className="text-[#7c828d]">Pendente</span>
                        )}
                      </td>
                      <td className="py-3 px-4">
                        <div className="flex items-center justify-end gap-1.5">
                          {audio && (
                            <button
                              type="button"
                              className="studio-btn px-2.5 py-1.5 text-xs inline-flex items-center gap-1"
                              onClick={() => playAudio(audio)}
                            >
                              {isPlaying ? (
                                <Square className="w-3 h-3 fill-current" />
                              ) : (
                                <Play className="w-3 h-3 fill-current" />
                              )}
                              {isPlaying ? "Parar" : "Ouvir"}
                            </button>
                          )}
                          <button
                            type="button"
                            className="studio-btn px-2.5 py-1.5 text-xs whitespace-nowrap"
                            disabled={!text.trim()}
                            onClick={() => void handleGenerateOne(scene)}
                          >
                            Gerar
                          </button>
                          <button
                            type="button"
                            className="studio-btn px-2.5 py-1.5 text-xs inline-flex items-center gap-1 whitespace-nowrap"
                            onClick={() => {
                              uploadTargetRef.current = scene.id;
                              uploadRef.current?.click();
                            }}
                          >
                            <Upload className="w-3 h-3" />
                            Importar
                          </button>
                          {audio && (
                            <button
                              type="button"
                              className="studio-btn p-1.5 text-[#dc2626]"
                              title="Remover áudio"
                              onClick={() => handleDeleteAudio(key)}
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <input
        ref={uploadRef}
        type="file"
        accept="audio/*"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) handleUploadAudio(f);
          e.target.value = "";
        }}
      />
    </div>
  );
}
