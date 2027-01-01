import { useEffect, useRef, useState } from "react";
import {
  BookOpen,
  Clapperboard,
  Download,
  Globe,
  RefreshCw,
  Save,
  Sparkles,
  Upload,
} from "lucide-react";
import { resizeDataUrlForAi } from "../lib/chapterImport";
import {
  DEFAULT_API_PREFS,
  DEFAULT_DIRECTOR_NAME,
  DEFAULT_STYLE_GUIDE,
  DEFAULT_VOICE_DIRECTION,
  DIRECTOR_PRESETS,
  EMOTION_TAGS,
  LANGUAGES,
  estimateSpeechDuration,
  formatTimecode,
  sha1Hex,
  type LangCode,
  type StoryBible,
  type StudioProject,
} from "../types/studio";
import { ToggleSwitch } from "./ToggleSwitch";

interface ScriptStageProps {
  project: StudioProject;
  activeLang: LangCode;
  onLangChange: (lang: LangCode) => void;
  onUpdateProject: (updater: (prev: StudioProject) => StudioProject) => void;
  onToast: (msg: string, type?: "ok" | "err" | "info") => void;
  onBusyChange: (label: string | null) => void;
  geminiReady: boolean;
  directorOpenSignal?: number;
}

export function ScriptStage({
  project,
  activeLang,
  onLangChange,
  onUpdateProject,
  onToast,
  onBusyChange,
  geminiReady,
  directorOpenSignal = 0,
}: ScriptStageProps) {
  const [selectedId, setSelectedId] = useState<string | null>(
    project.scenes[0]?.id || null
  );
  const [rewritePrompt, setRewritePrompt] = useState("");
  const [showBible, setShowBible] = useState(false);
  const [showStyle, setShowStyle] = useState(false);
  const [draftText, setDraftText] = useState<string>(
    project.scenes[0]?.scripts[activeLang] || ""
  );
  const styleUploadRef = useRef<HTMLInputElement>(null);
  const directorPanelRef = useRef<HTMLDivElement>(null);

  const prefs = { ...DEFAULT_API_PREFS, ...(project.apiPrefs || {}) };
  const activeDirectorName = project.directorName || DEFAULT_DIRECTOR_NAME;
  const voiceDirectionValue = project.voiceDirection ?? DEFAULT_VOICE_DIRECTION;

  useEffect(() => {
    if (directorOpenSignal > 0) {
      setShowStyle(true);
      window.setTimeout(() => {
        directorPanelRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
      }, 60);
    }
  }, [directorOpenSignal]);

  const selectedScene =
    project.scenes.find((s) => s.id === selectedId) || project.scenes[0] || null;

  function selectScene(id: string, lang = activeLang) {
    setSelectedId(id);
    const sc = project.scenes.find((s) => s.id === id);
    setDraftText(sc?.scripts[lang] || "");
  }

  function handleSwitchLang(lang: LangCode) {
    onLangChange(lang);
    const sc = selectedScene;
    setDraftText(sc?.scripts[lang] || "");
  }

  // Calcula tempo acumulado de cada cena
  let runningTime = 0;
  const rows = project.scenes.map((scene) => {
    const text = scene.scripts[activeLang] || "";
    const audio = project.audios[`${scene.id}:${activeLang}`];
    const dur = audio
      ? audio.duration + project.pauseBetweenScenes
      : estimateSpeechDuration(text) + project.pauseBetweenScenes;
    const start = runningTime;
    if (scene.use) runningTime += dur;
    return { scene, text, audio, dur, start };
  });

  function handleSaveCurrentText() {
    if (!selectedScene) return;
    onUpdateProject((prev) => ({
      ...prev,
      scenes: prev.scenes.map((s) =>
        s.id === selectedScene.id
          ? {
              ...s,
              scripts: { ...s.scripts, [activeLang]: draftText },
            }
          : s
      ),
    }));
    onToast("Texto da cena salvo.", "ok");
  }

  function insertEmotionTag(tag: string) {
    setDraftText((prev) => {
      const trimmed = prev.trimStart();
      if (tag.includes("pause")) {
        return `${prev}${prev && !prev.endsWith(" ") ? " " : ""}${tag} `;
      }
      return `${tag} ${trimmed}`;
    });
  }

  async function handleGenerateBibleAndScript() {
    if (!geminiReady) {
      onToast("GEMINI_API_KEY não configurada no servidor.", "err");
      return;
    }
    if (project.scenes.length === 0) {
      onToast("Importe um capítulo primeiro.", "err");
      return;
    }

    try {
      // Passada 1: Ficha da obra (personagens, glossário, resumo, dúvidas)
      let currentBible: StoryBible = { ...project.bible };
      const pagesToRead =
        project.pages.length > 0
          ? project.pages
          : project.scenes.map((s) => ({
              id: s.id,
              name: s.pageName,
              dataUrl: s.originalUrl,
              width: s.width,
              height: s.height,
            }));

      for (let i = 0; i < pagesToRead.length; i++) {
        const pg = pagesToRead[i];
        onBusyChange(`Passada 1/2 — Lendo ${pg.name} (${i + 1}/${pagesToRead.length})...`);
        const aiImg = await resizeDataUrlForAi(pg.dataUrl, prefs.aiImageMaxSize);
        const res = await fetch("/api/story-bible", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            currentBible,
            images: [aiImg],
            thinkingLevel: prefs.thinkingLevel,
          }),
        });
        const data = (await res.json()) as { ficha?: Omit<StoryBible, "paginasLidas">; error?: string };
        if (!res.ok) throw new Error(data.error || "Falha ao atualizar ficha.");
        if (data.ficha) {
          currentBible = {
            ...data.ficha,
            paginasLidas: Array.from(new Set([...currentBible.paginasLidas, pg.name])),
          };
          onUpdateProject((prev) => ({ ...prev, bible: currentBible }));
        }
      }

      // Passada 2: Roteiro agrupado por página
      const groups = new Map<string, typeof project.scenes>();
      for (const sc of project.scenes) {
        const list = groups.get(sc.pageId) || [];
        list.push(sc);
        groups.set(sc.pageId, list);
      }

      const previousLines: string[] = [];
      let pageIndex = 0;
      for (const [pageId, scList] of groups.entries()) {
        pageIndex++;
        onBusyChange(
          `Passada 2/2 — Escrevendo narração da página ${pageIndex}/${groups.size}...`
        );
        const pageObj = project.pages.find((p) => p.id === pageId);
        const pageImages = pageObj
          ? [await resizeDataUrlForAi(pageObj.dataUrl, Math.min(prefs.aiImageMaxSize, 960))]
          : [];
        const sceneImages = await Promise.all(
          scList.map((s) => resizeDataUrlForAi(s.originalUrl, prefs.aiImageMaxSize))
        );

        const res = await fetch("/api/generate-script", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            pageImages,
            sceneImages,
            bible: currentBible,
            styleGuide: project.styleGuide,
            previousLines,
            thinkingLevel: prefs.thinkingLevel,
          }),
        });
        const data = (await res.json()) as { falas?: string[]; error?: string };
        if (!res.ok) throw new Error(data.error || "Falha ao gerar roteiro.");

        const falas = data.falas || [];
        const map = new Map<string, string>();
        scList.forEach((sc, idx) => {
          const line = falas[idx] || "";
          map.set(sc.id, line);
          if (line) previousLines.push(line);
        });

        onUpdateProject((prev) => ({
          ...prev,
          scenes: prev.scenes.map((s) =>
            map.has(s.id)
              ? { ...s, scripts: { ...s.scripts, pt: map.get(s.id) } }
              : s
          ),
        }));

        if (selectedScene && map.has(selectedScene.id) && activeLang === "pt") {
          setDraftText(map.get(selectedScene.id) || "");
        }
      }

      onToast("Ficha da história e roteiro em português gerados com sucesso!", "ok");
    } catch (err) {
      onToast(err instanceof Error ? err.message : "Erro ao gerar roteiro.", "err");
    } finally {
      onBusyChange(null);
    }
  }

  async function handleTranslateIncremental() {
    if (activeLang === "pt") {
      onToast("Escolha um idioma diferente do português para traduzir.", "info");
      return;
    }
    if (!geminiReady) {
      onToast("GEMINI_API_KEY não configurada no servidor.", "err");
      return;
    }

    const targets: Array<{ id: string; ptText: string; hash: string }> = [];
    for (const sc of project.scenes) {
      const ptText = (sc.scripts.pt || "").trim();
      if (!ptText) continue;
      const hash = await sha1Hex(ptText);
      const alreadyTranslated = Boolean(sc.scripts[activeLang]?.trim());
      if (!alreadyTranslated || sc.sourceHashes[activeLang] !== hash) {
        targets.push({ id: sc.id, ptText, hash });
      }
    }

    if (targets.length === 0) {
      onToast("Todas as falas já estão traduzidas e atualizadas.", "info");
      return;
    }

    try {
      const batchSize = 8;
      const translatedMap = new Map<string, { text: string; hash: string }>();
      for (let i = 0; i < targets.length; i += batchSize) {
        const chunk = targets.slice(i, i + batchSize);
        onBusyChange(
          `Traduzindo lote ${Math.floor(i / batchSize) + 1}/${Math.ceil(targets.length / batchSize)} (${activeLang.toUpperCase()})...`
        );
        const res = await fetch("/api/translate", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            lines: chunk.map((c) => c.ptText),
            targetLang: activeLang,
            glossary: project.bible.glossario,
          }),
        });
        const data = (await res.json()) as { falas?: string[]; error?: string };
        if (!res.ok) throw new Error(data.error || "Erro ao traduzir.");
        chunk.forEach((c, idx) => {
          translatedMap.set(c.id, { text: data.falas?.[idx] || "", hash: c.hash });
        });
      }

      onUpdateProject((prev) => ({
        ...prev,
        scenes: prev.scenes.map((s) => {
          const t = translatedMap.get(s.id);
          if (!t) return s;
          return {
            ...s,
            scripts: { ...s.scripts, [activeLang]: t.text },
            sourceHashes: { ...s.sourceHashes, [activeLang]: t.hash },
          };
        }),
      }));

      if (selectedScene && translatedMap.has(selectedScene.id)) {
        setDraftText(translatedMap.get(selectedScene.id)!.text);
      }

      onToast(
        `${translatedMap.size} fala(s) traduzida(s) para ${activeLang.toUpperCase()}.`,
        "ok"
      );
    } catch (err) {
      onToast(err instanceof Error ? err.message : "Falha na tradução.", "err");
    } finally {
      onBusyChange(null);
    }
  }

  async function handleRewriteScene() {
    if (!selectedScene) return;
    if (!rewritePrompt.trim()) {
      onToast("Digite um pedido para a IA reescrever.", "info");
      return;
    }
    try {
      onBusyChange("Reescrevendo cena com IA...");
      const img = await resizeDataUrlForAi(
        selectedScene.originalUrl,
        Math.min(prefs.aiImageMaxSize, 900)
      );
      const res = await fetch("/api/rewrite-scene", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          image: img,
          text: draftText,
          instruction: rewritePrompt.trim(),
          language: activeLang,
          styleGuide: project.styleGuide,
          thinkingLevel: prefs.thinkingLevel,
        }),
      });
      const data = (await res.json()) as { fala?: string; error?: string };
      if (!res.ok) throw new Error(data.error || "Erro ao reescrever.");
      setDraftText(data.fala || draftText);
      setRewritePrompt("");
      onToast("Sugestão aplicada no editor. Clique em Salvar texto para confirmar.", "ok");
    } catch (err) {
      onToast(err instanceof Error ? err.message : "Falha ao reescrever cena.", "err");
    } finally {
      onBusyChange(null);
    }
  }

  function handleStyleFileUpload(file: File) {
    const reader = new FileReader();
    reader.onload = () => {
      const content = String(reader.result || "").slice(0, 12000);
      const cleanName = file.name.replace(/\.(txt|md)$/i, "").slice(0, 40) || "Diretor importado";
      onUpdateProject((prev) => ({
        ...prev,
        styleGuide: content,
        directorName: cleanName,
      }));
      onToast(`Instruções do Diretor carregadas: ${file.name}`, "ok");
    };
    reader.readAsText(file, "utf-8");
  }

  function handleDownloadDirector() {
    const content = [
      `# ${activeDirectorName}`,
      "",
      "## INSTRUCOES DE ROTEIRO",
      project.styleGuide,
      "",
      "## DIRECAO DE VOZ",
      voiceDirectionValue,
    ].join("\n");
    const blob = new Blob([content], { type: "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `diretor-${activeDirectorName.toLowerCase().replace(/[^a-z0-9]+/g, "-")}.txt`;
    a.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  if (project.scenes.length === 0) {
    return (
      <div className="studio-panel p-12 text-center">
        <p className="font-display text-lg font-bold text-[#202327]">
          Importe um capítulo antes de gerar o roteiro
        </p>
        <p className="text-sm text-[#5a606a] mt-1">
          As cenas recortadas aparecerão aqui prontas para a análise em duas passadas e tradução.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {/* Barra superior: geração de roteiro + tradução + ficha/estilo */}
      <div className="studio-panel p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            className="studio-btn-accent px-4 py-2 text-xs inline-flex items-center gap-2 whitespace-nowrap"
            onClick={handleGenerateBibleAndScript}
          >
            <Sparkles className="w-3.5 h-3.5" />
            Gerar ficha e roteiro (PT-BR)
          </button>

          <button
            type="button"
            className={`studio-btn px-3 py-2 text-xs inline-flex items-center gap-1.5 whitespace-nowrap ${
              showBible ? "ring-1 ring-[#ee6d00] text-[#b84c00]" : ""
            }`}
            onClick={() => setShowBible((v) => !v)}
          >
            <BookOpen className="w-3.5 h-3.5" />
            Ficha ({project.bible.personagens.length})
          </button>

          <button
            type="button"
            className={`studio-btn px-3 py-2 text-xs inline-flex items-center gap-1.5 whitespace-nowrap ${
              showStyle ? "ring-1 ring-[#ee6d00] text-[#b84c00]" : ""
            }`}
            onClick={() => setShowStyle((v) => !v)}
          >
            <Clapperboard className="w-3.5 h-3.5 text-[#ee6d00]" />
            Diretor: {activeDirectorName}
          </button>
        </div>

        {/* Seletor de idioma + tradução incremental */}
        <div className="flex flex-wrap items-center gap-2">
          <div className="tab-track inline-flex items-center gap-0.5">
            {LANGUAGES.map((l) => (
              <button
                key={l.code}
                type="button"
                onClick={() => handleSwitchLang(l.code)}
                className={`px-2.5 py-1 rounded-md text-xs font-mono-num font-semibold transition-colors whitespace-nowrap ${
                  activeLang === l.code
                    ? "bg-white text-[#ee6d00] shadow-sm"
                    : "text-[#585e68] hover:text-[#202327]"
                }`}
              >
                {l.short}
              </button>
            ))}
          </div>

          {activeLang !== "pt" && (
            <button
              type="button"
              className="studio-btn px-3.5 py-2 text-xs inline-flex items-center gap-1.5 whitespace-nowrap"
              onClick={handleTranslateIncremental}
            >
              <Globe className="w-3.5 h-3.5 text-[#ee6d00]" />
              Traduzir pendentes
            </button>
          )}
        </div>
      </div>

      {/* Painel retrátil da Ficha da História */}
      {showBible && (
        <div className="studio-panel p-5 grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="space-y-2">
            <label className="text-xs font-semibold text-[#3e434a]">
              Personagens (um por linha)
            </label>
            <textarea
              rows={4}
              value={project.bible.personagens.join("\n")}
              onChange={(e) =>
                onUpdateProject((prev) => ({
                  ...prev,
                  bible: {
                    ...prev.bible,
                    personagens: e.target.value.split("\n").map((l) => l.trim()).filter(Boolean),
                  },
                }))
              }
              className="studio-input w-full p-2.5 text-xs leading-relaxed"
            />
            <label className="block text-xs font-semibold text-[#3e434a] pt-1">
              Resumo acumulado
            </label>
            <textarea
              rows={3}
              value={project.bible.resumo}
              onChange={(e) =>
                onUpdateProject((prev) => ({
                  ...prev,
                  bible: { ...prev.bible, resumo: e.target.value },
                }))
              }
              className="studio-input w-full p-2.5 text-xs leading-relaxed"
            />
          </div>

          <div className="space-y-2">
            <label className="text-xs font-semibold text-[#3e434a]">
              Glossário de termos (Termo: definição)
            </label>
            <textarea
              rows={8}
              value={Object.entries(project.bible.glossario)
                .map(([k, v]) => `${k}: ${v}`)
                .join("\n")}
              onChange={(e) => {
                const next: Record<string, string> = {};
                e.target.value.split("\n").forEach((line) => {
                  const idx = line.indexOf(":");
                  if (idx > 0) {
                    const key = line.slice(0, idx).trim();
                    const val = line.slice(idx + 1).trim();
                    if (key) next[key] = val;
                  }
                });
                onUpdateProject((prev) => ({
                  ...prev,
                  bible: { ...prev.bible, glossario: next },
                }));
              }}
              className="studio-input w-full p-2.5 text-xs leading-relaxed font-mono-num"
            />
          </div>
        </div>
      )}

      {/* Painel retrátil do Diretor de Narração */}
      {showStyle && (
        <div ref={directorPanelRef} className="studio-panel p-5 space-y-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="space-y-0.5">
              <h3 className="font-display text-sm font-bold text-[#202327] flex items-center gap-2">
                <Clapperboard className="w-4 h-4 text-[#ee6d00]" />
                Diretor de Narração
              </h3>
              <p className="text-[11px] text-[#5a606a]">
                Escreva exatamente como quer que a IA roteirize e interprete as cenas, escolha um estilo pronto ou suba seu próprio arquivo `.txt`.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                className="studio-btn px-3 py-1.5 text-xs inline-flex items-center gap-1.5"
                onClick={() => styleUploadRef.current?.click()}
              >
                <Upload className="w-3.5 h-3.5" />
                Importar .txt / .md
              </button>
              <button
                type="button"
                className="studio-btn px-3 py-1.5 text-xs inline-flex items-center gap-1.5"
                onClick={handleDownloadDirector}
              >
                <Download className="w-3.5 h-3.5" />
                Baixar .txt
              </button>
              <button
                type="button"
                className="studio-btn px-3 py-1.5 text-xs"
                onClick={() => {
                  onUpdateProject((prev) => ({
                    ...prev,
                    directorName: DEFAULT_DIRECTOR_NAME,
                    styleGuide: DEFAULT_STYLE_GUIDE,
                    voiceDirection: DEFAULT_VOICE_DIRECTION,
                  }));
                  onToast("Diretor restaurado para Cronista de Impacto.", "ok");
                }}
              >
                Restaurar padrão
              </button>
              <input
                ref={styleUploadRef}
                type="file"
                accept=".txt,.md,text/plain"
                className="hidden"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) handleStyleFileUpload(f);
                  e.target.value = "";
                }}
              />
            </div>
          </div>

          {/* Perfis rápidos de Diretor */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5">
            {DIRECTOR_PRESETS.map((preset) => {
              const active = activeDirectorName === preset.name;
              return (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() => {
                    onUpdateProject((prev) => ({
                      ...prev,
                      directorName: preset.name,
                      styleGuide: preset.styleGuide,
                      voiceDirection: preset.voiceDirection,
                    }));
                    onToast(`Perfil "${preset.name}" aplicado.`, "ok");
                  }}
                  className={`text-left p-3 rounded-lg border transition-colors cursor-pointer ${
                    active
                      ? "bg-[#fff3e8] border-[#ee6d00]"
                      : "bg-[#f4f6f9] border-[#cfd5dd] hover:border-[#9aa3af]"
                  }`}
                >
                  <div className="text-xs font-bold text-[#202327]">{preset.name}</div>
                  <div className="text-[11px] text-[#5a606a] leading-snug mt-0.5">
                    {preset.tagline}
                  </div>
                </button>
              );
            })}
          </div>

          {/* Instruções principais de roteiro */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <label className="text-xs font-semibold text-[#3e434a]">
                Instruções do Diretor (como contar o capítulo)
              </label>
              <input
                type="text"
                value={activeDirectorName}
                onChange={(e) =>
                  onUpdateProject((prev) => ({
                    ...prev,
                    directorName: e.target.value.slice(0, 48),
                  }))
                }
                placeholder="Nome do perfil"
                className="studio-input px-2.5 py-1 text-[11px] w-44"
              />
            </div>
            <textarea
              rows={9}
              value={project.styleGuide}
              onChange={(e) =>
                onUpdateProject((prev) => ({
                  ...prev,
                  styleGuide: e.target.value,
                }))
              }
              placeholder="Descreva o ritmo, tom, tipo de humor, como abrir e fechar cenas e o que evitar..."
              className="studio-input w-full p-3 text-xs leading-relaxed font-mono-num"
            />
          </div>

          {/* Direção vocal (aplicada diretamente na síntese de áudio) */}
          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-[#3e434a]">
              Direção de voz (como o narrador deve interpretar no áudio)
            </label>
            <textarea
              rows={2}
              value={voiceDirectionValue}
              onChange={(e) =>
                onUpdateProject((prev) => ({
                  ...prev,
                  voiceDirection: e.target.value.slice(0, 500),
                }))
              }
              placeholder="Ex: ritmo acelerado na luta, voz mais baixa nos momentos tensos e leve ironia seca em cenas absurdas."
              className="studio-input w-full p-2.5 text-xs leading-relaxed"
            />
          </div>
        </div>
      )}

      {/* Tabela principal de cenas + editor lateral */}
      <div className="grid grid-cols-1 xl:grid-cols-[1fr_380px] gap-4 items-stretch">
        {/* Tabela */}
        <div className="studio-panel overflow-hidden">
          <div className="overflow-x-auto max-h-[540px] overflow-y-auto">
            <table className="w-full text-left border-collapse min-w-[540px]">
              <thead className="sticky top-0 z-10 bg-[#e6e9ee] border-b border-[#c5cbd3] text-[11px] font-semibold text-[#474d56]">
                <tr>
                  <th className="py-2.5 px-3 w-36">Cena</th>
                  <th className="py-2.5 px-3 w-20 text-center">Usar</th>
                  <th className="py-2.5 px-3">
                    Narração ({LANGUAGES.find((l) => l.code === activeLang)?.label})
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#d8dde4] text-sm">
                {rows.map(({ scene, text, audio, dur, start }, idx) => {
                  const isSel = selectedScene?.id === scene.id;
                  return (
                    <tr
                      key={scene.id}
                      onClick={() => selectScene(scene.id)}
                      className={`cursor-pointer transition-colors ${
                        isSel ? "bg-[#fff3e8]" : "hover:bg-[#eef0f4]"
                      }`}
                    >
                      <td className="py-2.5 px-3 align-top">
                        <div className="flex items-center gap-2.5">
                          <img
                            src={scene.cleanedUrl}
                            alt={`Cena ${idx + 1}`}
                            referrerPolicy="no-referrer"
                            className="w-11 h-14 object-cover rounded bg-[#1d1f23] shrink-0"
                          />
                          <div className="font-mono-num text-[11px] leading-snug text-[#4d535c]">
                            <div className="font-bold text-[#202327]">
                              Cena {String(idx + 1).padStart(2, "0")}
                            </div>
                            <div>
                              {scene.use ? `${formatTimecode(start)}` : "pulada"}
                            </div>
                            <div>
                              {audio ? "" : "≈"}
                              {dur.toFixed(1)}s
                              {audio ? ` · ${audio.source}` : ""}
                            </div>
                          </div>
                        </div>
                      </td>
                      <td className="py-2.5 px-3 text-center align-middle">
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
                        />
                      </td>
                      <td
                        className={`py-2.5 px-3 align-top text-xs leading-relaxed ${
                          scene.use ? "text-[#25282e]" : "text-[#808690] line-through"
                        }`}
                      >
                        {text || (
                          <span className="italic text-[#7e848f]">
                            Sem texto ainda. Clique em Gerar ficha e roteiro ou escreva no editor.
                          </span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>

        {/* Editor da cena selecionada */}
        {selectedScene && (
          <div className="studio-panel p-4 flex flex-col gap-3">
            <div className="flex items-center justify-between text-xs">
              <span className="font-display font-bold text-sm text-[#202327]">
                Cena {String(project.scenes.findIndex((s) => s.id === selectedScene.id) + 1).padStart(2, "0")}
              </span>
              <span className="font-mono-num text-[#5a606a]">
                {draftText.length} caracteres
              </span>
            </div>

            <div className="bg-[#1c1e22] rounded-lg overflow-hidden aspect-[4/3] flex items-center justify-center">
              <img
                src={selectedScene.cleanedUrl}
                alt="Prévia da cena selecionada"
                referrerPolicy="no-referrer"
                className="w-full h-full object-contain"
              />
            </div>

            {/* Etiquetas rápidas de entonação */}
            <div className="flex flex-wrap gap-1.5">
              {EMOTION_TAGS.map((tag) => (
                <button
                  key={tag}
                  type="button"
                  onClick={() => insertEmotionTag(tag)}
                  className="studio-btn px-2 py-1 text-[11px] font-mono-num text-[#3d424a]"
                >
                  {tag}
                </button>
              ))}
            </div>

            <textarea
              rows={5}
              value={draftText}
              onChange={(e) => setDraftText(e.target.value)}
              placeholder="Escreva a narração desta cena..."
              className="studio-input w-full p-3 text-xs leading-relaxed resize-y"
            />

            <button
              type="button"
              className="studio-btn-accent w-full py-2 text-xs inline-flex items-center justify-center gap-2"
              onClick={handleSaveCurrentText}
            >
              <Save className="w-3.5 h-3.5" />
              Salvar texto
            </button>

            <div className="pt-2 border-t border-[#d6dbe2] space-y-2">
              <label className="block text-xs font-semibold text-[#474d56]">
                Reescrever com IA
              </label>
              <div className="flex items-center gap-2">
                <input
                  type="text"
                  value={rewritePrompt}
                  onChange={(e) => setRewritePrompt(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") void handleRewriteScene();
                  }}
                  placeholder="Ex: deixar mais tenso e curto"
                  className="studio-input flex-1 px-2.5 py-2 text-xs"
                />
                <button
                  type="button"
                  className="studio-btn px-3 py-2 text-xs inline-flex items-center gap-1.5 whitespace-nowrap"
                  onClick={handleRewriteScene}
                >
                  <RefreshCw className="w-3.5 h-3.5 text-[#ee6d00]" />
                  Aplicar
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
