import "dotenv/config";
import express from "express";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { GoogleGenAI } from "@google/genai";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const isProduction = process.env.NODE_ENV === "production";

let cachedGeminiKey = "";
let cachedAi: GoogleGenAI | null = null;
let cachedAudioAi: GoogleGenAI | null = null;

function getAi(): GoogleGenAI {
  const key = process.env.GEMINI_API_KEY || "";
  if (!cachedAi || key !== cachedGeminiKey) {
    cachedGeminiKey = key;
    cachedAi = new GoogleGenAI({
      apiKey: key,
      httpOptions: { headers: { "User-Agent": "aistudio-build" } },
    });
    cachedAudioAi = new GoogleGenAI({
      apiKey: key,
      apiVersion: "v1beta",
      httpOptions: { headers: { "User-Agent": "aistudio-build" } },
    });
  }
  return cachedAi;
}

// Gemini TTS exige apiVersion: "v1beta"
function getAudioAi(): GoogleGenAI {
  const key = process.env.GEMINI_API_KEY || "";
  if (!cachedAudioAi || key !== cachedGeminiKey) {
    getAi();
  }
  return cachedAudioAi!;
}

const ELEVEN_BASE = "https://api.elevenlabs.io";

const LANG_NAMES: Record<string, string> = {
  pt: "português do Brasil",
  en: "inglês americano (EUA)",
  es: "espanhol latino",
  fr: "francês",
  it: "italiano",
  de: "alemão",
  ja: "japonês",
};

const TTS_LANG_CODES: Record<string, string> = {
  pt: "pt-BR",
  en: "en-US",
  es: "es-MX",
  fr: "fr-FR",
  it: "it-IT",
  de: "de-DE",
  ja: "ja-JP",
};

function stripDataUrlPrefix(input: string): { data: string; mimeType: string } {
  const match = /^data:([^;]+);base64,(.+)$/s.exec(input || "");
  if (match) {
    return { mimeType: match[1] || "image/jpeg", data: match[2] };
  }
  return { mimeType: "image/jpeg", data: input || "" };
}

interface ApiErrorInfo {
  status: number;
  message: string;
  quotaType?: "daily" | "minute";
  retryAfterSec?: number;
}

function extractRetryAfterSeconds(raw: string): number | undefined {
  const matchRetryIn = /retry\s+in\s+([\d.]+)\s*s/i.exec(raw);
  if (matchRetryIn) {
    const secs = Math.ceil(Number(matchRetryIn[1]));
    if (Number.isFinite(secs) && secs > 0) return Math.min(secs, 120);
  }
  const matchDelay = /"retryDelay"\s*:\s*"(\d+(?:\.\d+)?)s"/i.exec(raw);
  if (matchDelay) {
    const secs = Math.ceil(Number(matchDelay[1]));
    if (Number.isFinite(secs) && secs > 0) return Math.min(secs, 120);
  }
  return undefined;
}

function isDailyQuotaError(raw: string): boolean {
  return /PerDay|per\s*day|daily|limit["']?\s*[:=]\s*0\b|GenerateRequestsPerDay/i.test(raw);
}

function sanitizeErrorDetail(raw: string): string {
  return raw
    .replace(/AIza[0-9A-Za-z\-_]{10,}/g, "[chave-oculta]")
    .replace(/sk-[0-9A-Za-z\-_]{10,}/g, "[chave-oculta]")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 240);
}

function getApiErrorMessage(err: unknown): ApiErrorInfo {
  const raw = err instanceof Error ? err.message : String(err);
  const detail = sanitizeErrorDetail(raw);
  if (/API_KEY_INVALID/i.test(raw) || (/\b400\b/.test(raw) && raw.toLowerCase().includes("api key"))) {
    return {
      status: 401,
      message: `Chave da API inválida. Verifique GEMINI_API_KEY em chaves_api.txt (desktop) ou em Settings > Secrets (web). Detalhe: ${detail}`,
    };
  }
  if (/PERMISSION_DENIED/i.test(raw) || /\b403\b/.test(raw)) {
    return {
      status: 403,
      message: `Permissão negada pela API Gemini (403). Detalhe: ${detail}`,
    };
  }
  if (/NOT_FOUND/i.test(raw) || /\b404\b/.test(raw)) {
    return {
      status: 404,
      message: `Modelo ou endpoint não encontrado (404). Detalhe: ${detail}`,
    };
  }
  if (/RESOURCE_EXHAUSTED/i.test(raw) || /\b429\b/.test(raw) || /TooManyRequests/i.test(raw)) {
    if (isDailyQuotaError(raw)) {
      return {
        status: 429,
        quotaType: "daily",
        message:
          "Cota diária gratuita da API Gemini atingida. Aguarde a renovação diária ou use uma chave com faturamento ativo.",
      };
    }
    const retryAfterSec = extractRetryAfterSeconds(raw) ?? 25;
    return {
      status: 429,
      quotaType: "minute",
      retryAfterSec,
      message: `Limite por minuto da API Gemini atingido (429). Aguarde cerca de ${retryAfterSec}s e tente novamente.`,
    };
  }
  if (/\b503\b/.test(raw) || /UNAVAILABLE|overloaded/i.test(raw)) {
    return {
      status: 503,
      message: "Servidores do Gemini temporariamente sobrecarregados (503). Aguarde alguns segundos e tente novamente.",
    };
  }
  return { status: 500, message: detail || "Erro interno ao processar requisição." };
}

function sendApiError(res: express.Response, err: unknown) {
  const info = getApiErrorMessage(err);
  return res.status(info.status).json({
    error: info.message,
    quotaType: info.quotaType,
    retryAfterSec: info.retryAfterSec,
  });
}

// Não faz retry automático em 429 para evitar multiplicar chamadas e estourar ainda mais a cota gratuita.
// Apenas 1 tentativa extra em erros transitórios de servidor (500/502/503/504).
async function withRetry<T>(fn: () => Promise<T>, retries = 1): Promise<T> {
  let lastErr: unknown;
  for (let i = 0; i <= retries; i++) {
    try {
      return await fn();
    } catch (err) {
      lastErr = err;
      const msg = err instanceof Error ? err.message : String(err);
      const isRateLimit = /429|RESOURCE_EXHAUSTED|TooManyRequests/i.test(msg);
      const transientServer = /500|502|503|504|temporarily|overloaded|UNAVAILABLE/i.test(msg);
      if (isRateLimit || !transientServer || i === retries) throw err;
      await new Promise((r) => setTimeout(r, 3000 * (i + 1)));
    }
  }
  throw lastErr;
}

function parseJsonSafe<T>(raw: string | undefined, fallback: T): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    const start = raw.indexOf("{");
    const end = raw.lastIndexOf("}");
    if (start !== -1 && end > start) {
      try {
        return JSON.parse(raw.slice(start, end + 1)) as T;
      } catch {
        return fallback;
      }
    }
    return fallback;
  }
}

function normalizeThinkingLevel(val: unknown): "minimal" | "low" {
  return val === "minimal" ? "minimal" : "low";
}

function clampNumber(val: unknown, min: number, max: number, fallback: number): number {
  const num = Number(val);
  if (!Number.isFinite(num)) return fallback;
  return Math.max(min, Math.min(max, num));
}

function stripEmotionTagsForSpeech(
  text: string,
  voiceDirection?: string
): { cleanText: string; styleHint: string } {
  const tags: string[] = [];
  const cleanText = text
    .replace(/\[([^\]]+)\]/g, (_m, tag: string) => {
      const t = tag.trim().toLowerCase();
      if (t.includes("long pause")) return " ... ... ";
      if (t.includes("pause")) return " ... ";
      tags.push(t);
      return "";
    })
    .replace(/\s+/g, " ")
    .trim();

  const baseDirection = (voiceDirection || "").trim().slice(0, 500);
  const tagPart = tags.length > 0 ? ` Scene tone cues: ${tags.slice(0, 3).join(", ")}.` : "";
  const styleHint = baseDirection
    ? `${baseDirection}${tagPart}`
    : tags.length > 0
    ? `Dramatic manhwa recap narrator. Tone: ${tags.slice(0, 3).join(", ")}. Natural expressive pacing.`
    : "Engaging, cinematic manhwa recap narrator. Clear, expressive storytelling pacing.";

  return { cleanText, styleHint };
}

// No site web público, bloqueia o uso de chaves injetadas no servidor para impedir consumo indevido.
// No aplicativo desktop local (.exe via Electron), chaves_api.txt é liberado automaticamente.
function isApiKeysEnabled(): boolean {
  return process.env.WEBTOON_DESKTOP_MODE === "1" || process.env.ALLOW_WEB_API_KEYS === "true";
}

function getEffectiveGeminiKey(): string {
  if (!isApiKeysEnabled()) return "";
  const key = process.env.GEMINI_API_KEY || "";
  return key && key !== "MY_GEMINI_API_KEY" ? key : "";
}

function getEffectiveElevenKey(): string {
  return isApiKeysEnabled() ? process.env.ELEVENLABS_API_KEY || "" : "";
}

function getEffectiveOpenAiKey(): string {
  return isApiKeysEnabled() ? process.env.OPENAI_API_KEY || "" : "";
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: "60mb" }));

  // Capacidades ativas no servidor (sem expor chaves)
  app.get("/api/capabilities", (_req, res) => {
    res.json({
      geminiReady: Boolean(getEffectiveGeminiKey()),
      elevenLabsReady: Boolean(getEffectiveElevenKey()),
      openAiReady: Boolean(getEffectiveOpenAiKey()),
      ttsEngine: "gemini-3.8-flash-lite-tts",
      visionEngine: "gemini-helium",
      inpaintMode: "vision-assisted-local-diffusion",
    });
  });

  // Bloqueia todas as rotas de IA/TTS no modo web público sem liberação explícita
  app.use("/api", (req, res, next) => {
    if (req.path === "/capabilities") return next();
    if (!isApiKeysEnabled()) {
      if (req.path === "/elevenlabs/voices" && req.method === "GET") {
        return res.json({ voices: [], configured: false });
      }
      return res.status(403).json({
        error:
          "Os recursos de IA online estão desativados neste site público para proteger as chaves do autor. Baixe o Webtoon Studio (.exe) para usar suas próprias chaves em chaves_api.txt.",
      });
    }
    return next();
  });

  // Passada 1: Ler páginas e construir/atualizar a Ficha da Obra (personagens, glossário, resumo, dúvidas)
  app.post("/api/story-bible", async (req, res) => {
    try {
      const { currentBible, images } = req.body as {
        currentBible?: {
          personagens: string[];
          glossario: Record<string, string>;
          resumo: string;
          duvidas: string[];
        };
        images: string[];
      };

      if (!process.env.GEMINI_API_KEY) {
        return res.status(400).json({ error: "GEMINI_API_KEY não configurada no servidor." });
      }
      if (!Array.isArray(images) || images.length === 0) {
        return res.status(400).json({ error: "Nenhuma imagem enviada para análise." });
      }

      const contentBlocks: Array<
        { type: "image"; mime_type: string; data: string } | { type: "text"; text: string }
      > = images.map((img) => {
        const parsed = stripDataUrlPrefix(img);
        return { type: "image", mime_type: parsed.mimeType, data: parsed.data };
      });

      contentBlocks.push({
        type: "text",
        text:
          "Você lê um quadrinho/manhwa em ordem. Atualize a ficha da história em português do Brasil, " +
          "preservando o que já existe e sem inventar fatos não mostrados. " +
          "Identifique nomes de personagens, termos importantes do mundo (glossário com tradução/explicação curta), " +
          "resumo acumulado e dúvidas em aberto.\n" +
          `FICHA ATUAL:\n${JSON.stringify(currentBible ?? { personagens: [], glossario: {}, resumo: "", duvidas: [] })}`,
      });

      const interaction = await withRetry(() =>
        getAi().interactions.create({
          model: "gemini-helium",
          input: contentBlocks,
          generation_config: { thinking_level: "minimal" },
          response_format: {
            type: "text",
            mime_type: "application/json",
            schema: {
              type: "object",
              properties: {
                personagens: { type: "array", items: { type: "string" } },
                glossario: {
                  type: "array",
                  items: {
                    type: "object",
                    properties: {
                      termo: { type: "string" },
                      definicao: { type: "string" },
                    },
                    required: ["termo", "definicao"],
                  },
                },
                resumo: { type: "string" },
                duvidas: { type: "array", items: { type: "string" } },
              },
              required: ["personagens", "glossario", "resumo", "duvidas"],
            },
          },
          store: false,
        })
      );

      const parsed = parseJsonSafe<{
        personagens: string[];
        glossario: Array<{ termo: string; definicao: string }>;
        resumo: string;
        duvidas: string[];
      }>(interaction.output_text, {
        personagens: currentBible?.personagens ?? [],
        glossario: [],
        resumo: currentBible?.resumo ?? "",
        duvidas: currentBible?.duvidas ?? [],
      });

      const glossarioObj: Record<string, string> = { ...(currentBible?.glossario ?? {}) };
      for (const item of parsed.glossario ?? []) {
        if (item.termo && item.definicao) {
          glossarioObj[item.termo] = item.definicao;
        }
      }

      res.json({
        ficha: {
          personagens: parsed.personagens ?? [],
          glossario: glossarioObj,
          resumo: parsed.resumo ?? "",
          duvidas: parsed.duvidas ?? [],
        },
      });
    } catch (err) {
      sendApiError(res, err);
    }
  });

  // Passada 2: Escrever roteiro narrado por cena usando a Ficha + Guia de Estilo + cenas recortadas
  app.post("/api/generate-script", async (req, res) => {
    try {
      const { pageImages, sceneImages, bible, styleGuide, previousLines, thinkingLevel } = req.body as {
        pageImages: string[];
        sceneImages: string[];
        bible: unknown;
        styleGuide: string;
        previousLines: string[];
        thinkingLevel?: "minimal" | "low";
      };

      if (!process.env.GEMINI_API_KEY) {
        return res.status(400).json({ error: "GEMINI_API_KEY não configurada no servidor." });
      }
      if (!Array.isArray(sceneImages) || sceneImages.length === 0) {
        return res.status(400).json({ error: "Nenhuma cena enviada." });
      }

      const pages = Array.isArray(pageImages) ? pageImages : [];
      const contentBlocks: Array<
        { type: "image"; mime_type: string; data: string } | { type: "text"; text: string }
      > = [];

      for (const img of [...pages, ...sceneImages]) {
        const parsed = stripDataUrlPrefix(img);
        contentBlocks.push({ type: "image", mime_type: parsed.mimeType, data: parsed.data });
      }

      const directorInstructions = (styleGuide || "").trim().slice(0, 12000);
      contentBlocks.push({
        type: "text",
        text:
          "Você é o narrador e roteirista oficial de um canal de recapitulação de webtoons/manhwas. " +
          (pages.length > 0
            ? `As primeiras ${pages.length} imagens são a página inteira; as últimas ${sceneImages.length} são as cenas recortadas. `
            : `As ${sceneImages.length} imagens são as cenas recortadas em ordem. `) +
          `Escreva exatamente ${sceneImages.length} trechos em português do Brasil, um por cena. ` +
          "Transforme a sequência em história contínua e viva, pronta para locução em voz alta. " +
          "Marque a entonação com etiquetas em inglês entre colchetes, como [serious], [low voice], [tense], [whispering], [dramatic], [surprised], [short pause] e [long pause]. " +
          "Comece cada trecho com uma etiqueta de tom e use poucas etiquetas. O texto narrado deve estar em português.\n\n" +
          "PRIORIDADE MÁXIMA — OBEDEÇA INTEGRALMENTE ÀS INSTRUÇÕES DO DIRETOR ABAIXO:\n" +
          `${directorInstructions || "Terceira pessoa no presente, ritmo envolvente, natural e direto."}\n\n` +
          "LIMITES FIXOS: não descreva a imagem mecanicamente ('vemos', 'a imagem mostra', 'silhuetas'), não invente fatos não mostrados e ignore créditos de scan.\n" +
          `FICHA DA HISTÓRIA:\n${JSON.stringify(bible ?? {})}\n` +
          `TRECHOS ANTERIORES:\n${JSON.stringify((previousLines ?? []).slice(-8))}`,
      });

      const interaction = await withRetry(() =>
        getAi().interactions.create({
          model: "gemini-helium",
          input: contentBlocks,
          generation_config: { thinking_level: normalizeThinkingLevel(thinkingLevel) },
          response_format: {
            type: "text",
            mime_type: "application/json",
            schema: {
              type: "object",
              properties: {
                falas: {
                  type: "array",
                  items: { type: "string" },
                },
              },
              required: ["falas"],
            },
          },
          store: false,
        })
      );

      const parsed = parseJsonSafe<{ falas: string[] }>(interaction.output_text, { falas: [] });
      res.json({ falas: parsed.falas ?? [] });
    } catch (err) {
      sendApiError(res, err);
    }
  });

  // Reescrever uma única cena com pedido personalizado
  app.post("/api/rewrite-scene", async (req, res) => {
    try {
      const { image, text, instruction, language, styleGuide, thinkingLevel } = req.body as {
        image?: string;
        text: string;
        instruction: string;
        language?: string;
        styleGuide?: string;
        thinkingLevel?: "minimal" | "low";
      };

      if (!process.env.GEMINI_API_KEY) {
        return res.status(400).json({ error: "GEMINI_API_KEY não configurada no servidor." });
      }
      if (!instruction?.trim()) {
        return res.status(400).json({ error: "Escreva um pedido para reescrever." });
      }

      const contentBlocks: Array<
        { type: "image"; mime_type: string; data: string } | { type: "text"; text: string }
      > = [];

      if (image) {
        const parsed = stripDataUrlPrefix(image);
        contentBlocks.push({ type: "image", mime_type: parsed.mimeType, data: parsed.data });
      }

      const directorSnippet = (styleGuide || "").trim().slice(0, 6000);
      contentBlocks.push({
        type: "text",
        text:
          `Reescreva esta narração de manhwa em ${LANG_NAMES[language || "pt"] || "português do Brasil"}, ` +
          "seguindo exatamente o pedido do editor e mantendo a identidade do Diretor. " +
          "Mantenha os fatos da cena e preserve as etiquetas de entonação em inglês entre colchetes (ex: [serious], [short pause]).\n" +
          (directorSnippet ? `INSTRUÇÕES DO DIRETOR:\n${directorSnippet}\n` : "") +
          `PEDIDO: ${instruction.trim().slice(0, 1000)}\n` +
          `NARRAÇÃO ATUAL: ${text}`,
      });

      const interaction = await withRetry(() =>
        getAi().interactions.create({
          model: "gemini-helium",
          input: contentBlocks,
          generation_config: { thinking_level: normalizeThinkingLevel(thinkingLevel) },
          response_format: {
            type: "text",
            mime_type: "application/json",
            schema: {
              type: "object",
              properties: { fala: { type: "string" } },
              required: ["fala"],
            },
          },
          store: false,
        })
      );

      const parsed = parseJsonSafe<{ fala: string }>(interaction.output_text, { fala: text });
      res.json({ fala: parsed.fala || text });
    } catch (err) {
      sendApiError(res, err);
    }
  });

  // Tradução incremental respeitando glossário e tags entre colchetes
  app.post("/api/translate", async (req, res) => {
    try {
      const { lines, targetLang, glossary } = req.body as {
        lines: string[];
        targetLang: string;
        glossary?: Record<string, string>;
      };

      if (!process.env.GEMINI_API_KEY) {
        return res.status(400).json({ error: "GEMINI_API_KEY não configurada no servidor." });
      }
      if (!Array.isArray(lines) || lines.length === 0) {
        return res.status(400).json({ error: "Nenhuma fala enviada para tradução." });
      }
      const langName = LANG_NAMES[targetLang];
      if (!langName) {
        return res.status(400).json({ error: "Idioma inválido." });
      }

      const interaction = await withRetry(() =>
        getAi().interactions.create({
          model: "gemini-helium",
          input:
            `Traduza estas narrações de vídeo de manhwa para ${langName}, com linguagem falada natural e envolvente. ` +
            "Mantenha SEM TRADUZIR as etiquetas entre colchetes (como [serious], [low voice], [short pause]). " +
            "Use sempre os mesmos nomes e termos do glossário. Devolva EXATAMENTE a mesma quantidade de falas, na mesma ordem.\n" +
            `GLOSSÁRIO: ${JSON.stringify(glossary ?? {})}\n` +
            `NARRAÇÕES: ${JSON.stringify(lines)}`,
          generation_config: { thinking_level: "minimal" },
          response_format: {
            type: "text",
            mime_type: "application/json",
            schema: {
              type: "object",
              properties: {
                falas: { type: "array", items: { type: "string" } },
              },
              required: ["falas"],
            },
          },
          store: false,
        })
      );

      const parsed = parseJsonSafe<{ falas: string[] }>(interaction.output_text, { falas: [] });
      if (!Array.isArray(parsed.falas) || parsed.falas.length !== lines.length) {
        return res.status(502).json({
          error: `A IA retornou ${parsed.falas?.length ?? 0} de ${lines.length} falas. Tente novamente.`,
        });
      }
      res.json({ falas: parsed.falas });
    } catch (err) {
      sendApiError(res, err);
    }
  });

  // Detector de balões de fala e caixas de texto com IA Vision (100% no plano gratuito!)
  // Retorna coordenadas normalizadas (0..1000) para alimentar o motor local de inpainting por difusão.
  app.post("/api/detect-bubbles", async (req, res) => {
    try {
      const { image } = req.body as { image: string };
      if (!process.env.GEMINI_API_KEY) {
        return res.status(400).json({ error: "GEMINI_API_KEY não configurada no servidor." });
      }
      if (!image) {
        return res.status(400).json({ error: "Imagem não enviada." });
      }

      const parsedImg = stripDataUrlPrefix(image);
      const interaction = await withRetry(() =>
        getAi().interactions.create({
          model: "gemini-helium",
          input: [
            { type: "image", mime_type: parsedImg.mimeType, data: parsedImg.data },
            {
              type: "text",
              text:
                "Detecte APENAS textos de diálogo claramente dentro de balões de fala, balões de pensamento ou caixas retangulares de narração/legenda neste painel de manhwa. " +
                "NÃO inclua onomatopeias/SFX estilizados, NÃO inclua placas ou letreiros do cenário, NÃO inclua rostos, olhos, cabelos, roupas, efeitos de luz ou qualquer parte da arte. " +
                "Se um texto estiver diretamente sobre um rosto ou cenário muito detalhado sem fundo sólido, NÃO o inclua. " +
                "Para cada bloco de texto válido, devolva a caixa MUITO justa ao redor APENAS DAS LETRAS (sem pegar a borda preta do balão nem a arte em volta!) em coordenadas normalizadas de 0 a 1000 (ymin, xmin, ymax, xmax), " +
                "o tipo ('light_bubble', 'dark_bubble', 'caption_box' ou 'floating_text') e a transcrição curta do texto encontrado. " +
                "Se não houver balão de diálogo real, devolva boxes vazio.",
            },
          ],
          generation_config: { thinking_level: "low" },
          response_format: {
            type: "text",
            mime_type: "application/json",
            schema: {
              type: "object",
              properties: {
                boxes: {
                  type: "array",
                  items: {
                    type: "object",
                    properties: {
                      ymin: { type: "number" },
                      xmin: { type: "number" },
                      ymax: { type: "number" },
                      xmax: { type: "number" },
                      kind: {
                        type: "string",
                        enum: ["light_bubble", "dark_bubble", "caption_box", "floating_text"],
                      },
                      text: { type: "string" },
                    },
                    required: ["ymin", "xmin", "ymax", "xmax", "kind"],
                  },
                },
              },
              required: ["boxes"],
            },
          },
          store: false,
        })
      );

      const result = parseJsonSafe<{
        boxes: Array<{
          ymin: number;
          xmin: number;
          ymax: number;
          xmax: number;
          kind: "light_bubble" | "dark_bubble" | "caption_box" | "floating_text";
          text?: string;
        }>;
      }>(interaction.output_text, { boxes: [] });

      const clamp = (v: number) => Math.max(0, Math.min(1000, Number(v) || 0));
      const safeBoxes = (result.boxes ?? [])
        .map((b) => {
          const xmin = clamp(b.xmin);
          const ymin = clamp(b.ymin);
          const xmax = clamp(b.xmax);
          const ymax = clamp(b.ymax);
          return { ...b, xmin, ymin, xmax, ymax };
        })
        .filter((b) => {
          const bw = b.xmax - b.xmin;
          const bh = b.ymax - b.ymin;
          if (bw < 14 || bh < 12) return false;
          // Rejeita caixas gigantes que quase sempre pegam rosto/painel inteiro em vez de texto
          const areaRatio = (bw * bh) / 1_000_000;
          if (areaRatio > 0.28) return false;
          if (bw > 880 && bh > 450) return false;
          if (b.kind === "floating_text" && (!b.text || b.text.trim().length < 2)) return false;
          return true;
        });

      res.json({ boxes: safeBoxes });
    } catch (err) {
      sendApiError(res, err);
    }
  });

  // Narração gratuita nativa via Gemini TTS (gemini-3.8-flash-lite-tts, v1beta, retorna WAV completo)
  app.post("/api/tts", async (req, res) => {
    try {
      const { text, voice, language, voiceDirection } = req.body as {
        text: string;
        voice?: string;
        language?: string;
        voiceDirection?: string;
      };
      if (!process.env.GEMINI_API_KEY) {
        return res.status(400).json({ error: "GEMINI_API_KEY não configurada no servidor." });
      }
      if (!text?.trim()) {
        return res.status(400).json({ error: "Texto vazio para narrar." });
      }

      const { cleanText, styleHint } = stripEmotionTagsForSpeech(text, voiceDirection);
      if (!cleanText) {
        return res.status(400).json({ error: "Nenhum texto narrável após remover etiquetas." });
      }

      const selectedVoice = voice || "Kore";
      const langCode = TTS_LANG_CODES[language || "pt"] || "pt-BR";

      const interaction = await withRetry(() =>
        getAudioAi().interactions.create({
          model: "gemini-3.8-flash-lite-tts",
          input: [
            {
              type: "text",
              text: cleanText,
              annotations: [{ type: "speech_metadata", style: styleHint }],
            },
          ],
          response_format: { type: "audio" },
          generation_config: {
            speech_config: [{ language: langCode, voice: selectedVoice }],
          },
          store: false,
        })
      );

      const audio = interaction.output_audio;
      if (!audio?.data) {
        return res.status(502).json({ error: "O serviço de voz não retornou áudio." });
      }

      res.json({
        audioBase64: audio.data,
        mimeType: audio.mime_type || "audio/wav",
      });
    } catch (err) {
      sendApiError(res, err);
    }
  });

  // Integração ElevenLabs opcional (quando ELEVENLABS_API_KEY estiver configurada no servidor)
  app.get("/api/elevenlabs/voices", async (_req, res) => {
    const key = process.env.ELEVENLABS_API_KEY;
    if (!key) {
      return res.json({ voices: [], configured: false });
    }
    try {
      const response = await fetch(`${ELEVEN_BASE}/v2/voices?page_size=100`, {
        headers: { "xi-api-key": key },
      });
      if (!response.ok) {
        const body = await response.text();
        return res.status(response.status).json({ error: `ElevenLabs (${response.status}): ${body.slice(0, 200)}` });
      }
      const data = (await response.json()) as {
        voices?: Array<{
          voice_id: string;
          name: string;
          preview_url?: string;
          labels?: Record<string, string>;
        }>;
      };
      const voices = (data.voices ?? []).map((v) => ({
        id: `eleven:${v.voice_id}`,
        name: v.name,
        label: v.labels?.accent || v.labels?.gender || "ElevenLabs",
        previewUrl: v.preview_url || undefined,
      }));
      res.json({ voices, configured: true });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      res.status(500).json({ error: `Erro ao consultar ElevenLabs: ${msg}` });
    }
  });

  app.post("/api/elevenlabs/tts", async (req, res) => {
    const key = process.env.ELEVENLABS_API_KEY;
    if (!key) {
      return res.status(400).json({
        error: "ElevenLabs não configurada. Defina ELEVENLABS_API_KEY em chaves_api.txt (desktop) ou em Settings > Secrets (web).",
      });
    }
    try {
      const { text, voiceId, stability, seed } = req.body as {
        text: string;
        voiceId: string;
        stability?: number;
        seed?: number;
      };
      const cleanId = (voiceId || "").replace(/^eleven:/, "");
      if (!cleanId || !text?.trim()) {
        return res.status(400).json({ error: "Voz ou texto inválido." });
      }
      const safeStability = clampNumber(stability, 0, 1, 0.5);
      const safeSeed = Math.floor(clampNumber(seed, 0, 4294967295, 7));
      const response = await fetch(
        `${ELEVEN_BASE}/v1/text-to-speech/${encodeURIComponent(cleanId)}?output_format=mp3_44100_128`,
        {
          method: "POST",
          headers: {
            "xi-api-key": key,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            text,
            model_id: "eleven_v3",
            seed: safeSeed,
            voice_settings: { stability: safeStability },
          }),
        }
      );
      if (!response.ok) {
        const body = await response.text();
        return res.status(response.status).json({ error: `ElevenLabs (${response.status}): ${body.slice(0, 220)}` });
      }
      const buf = Buffer.from(await response.arrayBuffer());
      res.json({
        audioBase64: buf.toString("base64"),
        mimeType: "audio/mpeg",
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      res.status(500).json({ error: `Falha na ElevenLabs: ${msg}` });
    }
  });

  // Integração OpenAI TTS opcional (quando OPENAI_API_KEY estiver configurada no servidor ou .env)
  app.post("/api/openai/tts", async (req, res) => {
    const key = process.env.OPENAI_API_KEY;
    if (!key) {
      return res.status(400).json({
        error: "OpenAI TTS não configurada. Defina OPENAI_API_KEY em chaves_api.txt (desktop) ou em Settings > Secrets (web).",
      });
    }
    try {
      const { text, voiceId, voiceDirection } = req.body as {
        text: string;
        voiceId?: string;
        voiceDirection?: string;
      };
      const cleanVoice = (voiceId || "onyx").replace(/^openai:/, "");
      const { cleanText, styleHint } = stripEmotionTagsForSpeech(text || "", voiceDirection);
      if (!cleanText) {
        return res.status(400).json({ error: "Texto vazio para narrar." });
      }
      const response = await fetch("https://api.openai.com/v1/audio/speech", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${key}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          model: "gpt-4o-mini-tts",
          voice: cleanVoice,
          input: cleanText,
          instructions: styleHint,
          response_format: "mp3",
        }),
      });
      if (!response.ok) {
        const body = await response.text();
        return res.status(response.status).json({ error: `OpenAI TTS (${response.status}): ${body.slice(0, 220)}` });
      }
      const buf = Buffer.from(await response.arrayBuffer());
      res.json({
        audioBase64: buf.toString("base64"),
        mimeType: "audio/mpeg",
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      res.status(500).json({ error: `Falha na OpenAI TTS: ${msg}` });
    }
  });

  // Vite middleware em dev / arquivos estáticos em produção
  if (!isProduction) {
    const { createServer: createViteServer } = await import("vite");
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    const distCandidates = [
      process.env.WEBTOON_DIST_DIR,
      path.resolve(__dirname, "dist"),
      path.resolve(__dirname, "..", "dist"),
    ].filter((p): p is string => Boolean(p));
    const distPath =
      distCandidates.find((p) => fs.existsSync(path.join(p, "index.html"))) ||
      path.resolve(__dirname, "dist");
    if (fs.existsSync(distPath)) {
      app.use(express.static(distPath));
      app.get("*", (_req, res) => {
        res.sendFile(path.join(distPath, "index.html"));
      });
    }
  }

  app.listen(PORT, "0.0.0.0", () => {
    console.log(`Webtoon Studio server running at http://127.0.0.1:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error("Failed to start server:", err);
  process.exit(1);
});
