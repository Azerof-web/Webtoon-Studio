import { useEffect, useRef, useState } from "react";
import { Loader2, Play, Square } from "lucide-react";
import type { LangCode } from "../types/studio";

const SAMPLE_LINES: Record<LangCode, string> = {
  pt: "O salão silenciou no instante em que ele desembainhou a lâmina. Ninguém imaginava o que viria a seguir.",
  en: "The hall fell silent the instant he drew his blade. Nobody imagined what would happen next.",
  es: "El salón quedó en silencio en el instante en que desenvainó la espada. Nadie imaginaba lo que vendría después.",
  fr: "La salle s'est tue à l'instant où il a dégainé sa lame. Personne n'imaginait ce qui allait suivre.",
  it: "La sala cadde nel silenzio nell'istante in cui sguainò la lama. Nessuno immaginava cosa sarebbe successo dopo.",
  de: "Der Saal verstummte in dem Moment, als er seine Klinge zog. Niemand ahnte, was als Nächstes geschah.",
  ja: "彼が刃を抜いた瞬間、広間は静まり返った。次に何が起こるのか、誰も想像していなかった。",
};

// Cache em memória para ouvir a mesma voz de novo instantaneamente sem gastar novas requisições
const previewCache = new Map<string, string>();

interface VoicePreviewButtonProps {
  voiceId: string;
  voiceName: string;
  provider: "gemini" | "openai" | "elevenlabs";
  language?: LangCode;
  voiceDirection?: string;
  previewUrl?: string;
  elevenStability?: number;
  elevenSeed?: number;
  disabled?: boolean;
  disabledReason?: string;
  onToast: (msg: string, type?: "ok" | "err" | "info") => void;
  compact?: boolean;
}

export function VoicePreviewButton({
  voiceId,
  voiceName,
  provider,
  language = "pt",
  voiceDirection = "",
  previewUrl,
  elevenStability = 0.5,
  elevenSeed = 7,
  disabled = false,
  disabledReason,
  onToast,
  compact = false,
}: VoicePreviewButtonProps) {
  const [status, setStatus] = useState<"idle" | "loading" | "playing">("idle");
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const reqIdRef = useRef(0);

  const stop = () => {
    reqIdRef.current += 1;
    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current = null;
    }
    setStatus("idle");
  };

  // Interrompe a prévia automaticamente ao trocar a voz ou sair da tela
  useEffect(() => {
    return () => {
      reqIdRef.current += 1;
      if (audioRef.current) {
        audioRef.current.pause();
        audioRef.current = null;
      }
    };
  }, []);

  useEffect(() => {
    stop();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [voiceId, provider, language]);

  async function handleToggle() {
    if (status === "playing" || status === "loading") {
      stop();
      return;
    }

    if (disabled) {
      onToast(
        disabledReason || "Configure a chave deste provedor antes de ouvir a prévia.",
        "info"
      );
      return;
    }

    const thisReq = ++reqIdRef.current;
    const playDataUrl = (url: string) => {
      if (reqIdRef.current !== thisReq) return;
      const el = new Audio(url);
      audioRef.current = el;
      setStatus("playing");
      el.onended = () => {
        if (audioRef.current === el) {
          audioRef.current = null;
          setStatus("idle");
        }
      };
      el.onerror = () => {
        if (audioRef.current === el) {
          audioRef.current = null;
          setStatus("idle");
          onToast("Não foi possível reproduzir a prévia desta voz.", "err");
        }
      };
      el.play().catch(() => {
        if (audioRef.current === el) {
          audioRef.current = null;
          setStatus("idle");
          onToast("Clique novamente para liberar reprodução no navegador.", "info");
        }
      });
    };

    // ElevenLabs traz uma prévia oficial pronta (instantânea e gratuita)
    if (provider === "elevenlabs" && previewUrl) {
      playDataUrl(previewUrl);
      return;
    }

    const sampleText = SAMPLE_LINES[language] || SAMPLE_LINES.pt;
    const trimmedDir = voiceDirection.trim();
    const cacheKey = `${provider}|${voiceId}|${language}|${trimmedDir.slice(0, 120)}`;
    const cached = previewCache.get(cacheKey);
    if (cached) {
      playDataUrl(cached);
      return;
    }

    setStatus("loading");
    try {
      const endpoint =
        provider === "elevenlabs"
          ? "/api/elevenlabs/tts"
          : provider === "openai"
          ? "/api/openai/tts"
          : "/api/tts";
      const body =
        provider === "elevenlabs"
          ? {
              text: sampleText,
              voiceId,
              stability: elevenStability,
              seed: elevenSeed,
            }
          : provider === "openai"
          ? { text: sampleText, voiceId, voiceDirection: trimmedDir }
          : { text: sampleText, voice: voiceId, language, voiceDirection: trimmedDir };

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
      if (reqIdRef.current !== thisReq) return;
      if (!res.ok || !data.audioBase64) {
        throw new Error(data.error || "Não foi possível gerar a prévia desta voz.");
      }

      const dataUrl = `data:${data.mimeType || "audio/wav"};base64,${data.audioBase64}`;
      previewCache.set(cacheKey, dataUrl);
      playDataUrl(dataUrl);
    } catch (err) {
      if (reqIdRef.current !== thisReq) return;
      setStatus("idle");
      onToast(
        err instanceof Error ? err.message : `Erro ao testar a voz ${voiceName}.`,
        "err"
      );
    }
  }

  const label =
    status === "loading"
      ? "Gerando..."
      : status === "playing"
      ? "Parar"
      : compact
      ? "Prévia"
      : "Ouvir prévia";

  return (
    <button
      type="button"
      onClick={() => void handleToggle()}
      title={
        disabled && disabledReason
          ? disabledReason
          : `Ouvir exemplo da voz ${voiceName}`
      }
      className={`studio-btn ${
        compact ? "px-3 py-2 text-xs" : "px-3.5 py-2 text-sm"
      } inline-flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0 ${
        status === "playing" ? "ring-1 ring-[#ee6d00] text-[#b84c00]" : ""
      } ${disabled && status === "idle" ? "opacity-60" : ""}`}
    >
      {status === "loading" ? (
        <Loader2 className="w-3.5 h-3.5 animate-spin text-[#ee6d00]" />
      ) : status === "playing" ? (
        <Square className="w-3.5 h-3.5 fill-current text-[#ee6d00]" />
      ) : (
        <Play className="w-3.5 h-3.5 fill-current text-[#ee6d00]" />
      )}
      {label}
    </button>
  );
}
