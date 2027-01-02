export type StudioTab = "capitulo" | "limpar" | "roteiro" | "narracao" | "editor";

export type LangCode = "pt" | "en" | "es" | "fr" | "it" | "de" | "ja";

export interface LangOption {
  code: LangCode;
  label: string;
  short: string;
}

export const LANGUAGES: LangOption[] = [
  { code: "pt", label: "Português (BR)", short: "PT" },
  { code: "en", label: "Inglês (EUA)", short: "EN" },
  { code: "es", label: "Espanhol", short: "ES" },
  { code: "fr", label: "Francês", short: "FR" },
  { code: "it", label: "Italiano", short: "IT" },
  { code: "de", label: "Alemão", short: "DE" },
  { code: "ja", label: "Japonês", short: "JA" },
];

export interface VoiceOption {
  id: string;
  name: string;
  provider: "gemini" | "elevenlabs";
  tone: string;
  previewUrl?: string;
}

export const GEMINI_VOICES: VoiceOption[] = [
  { id: "Kore", name: "Kore", provider: "gemini", tone: "Firme e cinematográfica" },
  { id: "Puck", name: "Puck", provider: "gemini", tone: "Ágil e expressiva" },
  { id: "Charon", name: "Charon", provider: "gemini", tone: "Grave e dramática" },
  { id: "Fenrir", name: "Fenrir", provider: "gemini", tone: "Intensa e épica" },
  { id: "Zephyr", name: "Zephyr", provider: "gemini", tone: "Suave e fluida" },
];

export const EMOTION_TAGS = [
  "[serious]",
  "[low voice]",
  "[tense]",
  "[whispering]",
  "[short pause]",
  "[long pause]",
  "[dramatic]",
  "[surprised]",
];

export type ThinkingLevel = "minimal" | "low";
export type VoiceProvider = "gemini" | "openai" | "elevenlabs";

export interface ApiPreferences {
  defaultVoiceProvider: VoiceProvider;
  defaultVoiceId: string;
  thinkingLevel: ThinkingLevel;
  aiImageMaxSize: 720 | 900 | 1200;
  elevenStability: number;
  elevenSeed: number;
}

export const DEFAULT_API_PREFS: ApiPreferences = {
  defaultVoiceProvider: "gemini",
  defaultVoiceId: "Kore",
  thinkingLevel: "low",
  aiImageMaxSize: 900,
  elevenStability: 0.5,
  elevenSeed: 7,
};

export interface DirectorPreset {
  id: string;
  name: string;
  tagline: string;
  styleGuide: string;
  voiceDirection: string;
}

export const DEFAULT_DIRECTOR_NAME = "Cronista de Impacto";

export const DEFAULT_VOICE_DIRECTION =
  "Narrador brasileiro envolvente e energético, com dicção clara e ritmo natural de quem conta uma história intensa. Acelere levemente nas sequências de ação e escalada, use pausas curtas antes de revelações, baixe o tom em momentos sombrios e dê um toque leve de ironia seca apenas em situações absurdas.";

export const DEFAULT_STYLE_GUIDE = `DIRETOR: CRONISTA DE IMPACTO (identidade própria do canal)

ESSÊNCIA DA NARRAÇÃO
- Conte a história como alguém vidrado na obra narrando um capítulo intenso e absurdo para um amigo: voz próxima, firme, energética e cheia de presença — nunca robótica, nunca acadêmica.
- Mantenha a narrativa sempre em movimento. Cada frase deve empurrar a próxima numa cadeia clara de ação, consequência e escalada.

VOZ E PESSOA
- Terceira pessoa, no tempo presente, do começo ao fim.
- Português do Brasil falado e natural, direto ao ponto, com verbos concretos e frases fáceis de falar em voz alta.
- O clima acompanha a cena: seco e tenso quando o perigo aperta; leve e irônico quando a situação é absurda ou a teimosia do personagem passa do limite.

RITMO E RESPIRAÇÃO
- Frases curtas e médias, alternando aceleração e pausa.
- Em luta, impacto, perda ou revelação, encurte as frases para aumentar o peso do momento.
- Evite repetir o mesmo conector em frases seguidas (corte o excesso de "e", "então", "aí", "nisso"). Varie as aberturas usando a própria ação ou mudança de estado.

CAMADAS QUE PRENDEM
- Traduza o que acontece por dentro: a frustração, o choque, o cálculo frio e a virada mental que muda o jeito de lutar ou agir.
- Valorize números, marcos e progressão quando a cena trouxer isso (tentativas, tempo, nível, distância e o detalhe mínimo que separa o fracasso do avanço).
- Quando um termo ou regra do mundo surgir pela primeira vez, explique rápido em uma frase integrada à ação.

MICRO-COMENTÁRIO (A ALMA DO CANAL)
- Nos momentos mais absurdos, tensos ou impressionantes, solte no máximo um comentário curto e afiado do narrador (uma frase rápida de reação, ironia seca ou respeito pela cena), sem travar o ritmo e sem quebrar o clima em cenas tristes ou brutais.
- Não use bordões prontos, piadas forçadas nem comparações repetitivas com outros animes ou jogos. A força vem da reação precisa à cena atual.

GANCHOS
- No começo da página ou capítulo, entre direto no conflito, no perigo ou na contradição mais forte — sem enrolação de apresentação.
- No fim de cada trecho, deixe a consequência, a dúvida ou a próxima escalada no ar.

DIÁLOGOS E O QUE EVITAR
- Transforme a maior parte dos balões em narração viva e indireta; guarde aspas só para falas curtas e decisivas.
- Proibido descrever o quadro mecanicamente ("vemos", "a imagem mostra", "no fundo há", "podemos notar").
- Proibido inventar fatos, nomes ou golpes que não estejam na cena.
- Sem cumprimentos de abertura ou encerramento de vídeo nem pedidos de inscrição dentro das cenas.`;

export const DIRECTOR_PRESETS: DirectorPreset[] = [
  {
    id: "cronista-impacto",
    name: DEFAULT_DIRECTOR_NAME,
    tagline: "Envolvente, acelerado na ação, ironia seca pontual e foco em virada mental.",
    styleGuide: DEFAULT_STYLE_GUIDE,
    voiceDirection: DEFAULT_VOICE_DIRECTION,
  },
  {
    id: "cinema-sombrio",
    name: "Cinema Sombrio",
    tagline: "Tom grave, pausas dramáticas, atmosfera densa e zero comentário bem-humorado.",
    styleGuide: `DIRETOR: CINEMA SOMBRIO

VOZ E CLIMA
- Terceira pessoa no presente, tom sério, contido e atmosférico.
- Evite qualquer piada, sarcasmo ou quebra de clima. Deixe o peso da cena respirar.
- Vocabulário preciso, visual e direto, sem exageros melodramáticos.

RITMO
- Frases curtas nas viradas e impactos; médias nas construções de tensão.
- Use [short pause] e [long pause] antes de revelações ou falas fatais.
- Evite começar frases seguidas com os mesmos conectores.

COMO CONTAR
- Valorize silêncios, olhares, perda e o custo emocional de cada decisão.
- Transforme diálogos em narração indireta, mantendo entre aspas apenas sentenças marcantes.
- Nunca descreva o desenho mecanicamente ("vemos", "a imagem mostra"). Não invente fatos.`,
    voiceDirection:
      "Narrador grave, calmo e cinematográfico. Fale com firmeza e economia de emoção, usando pausas marcadas antes de revelações e mantendo o tom baixo e tenso.",
  },
  {
    id: "agil-shorts",
    name: "Ágil para Shorts",
    tagline: "Frases curtíssimas, gancho instantâneo e ritmo rápido para retenção vertical.",
    styleGuide: `DIRETOR: ÁGIL PARA SHORTS

FOCO
- Ritmo veloz e direto para vídeos curtos (vertical 9:16 ou cortes rápidos).
- Cada cena deve entregar uma ideia clara em uma ou duas frases curtas.

GANCHO E RETENÇÃO
- Abra o primeiro segundo direto no conflito ou na frase mais chocante da cena.
- Elimine explicações longas, rodeios e repetições.
- Feche cada trecho já puxando a curiosidade do próximo.

VOZ E REGRAS
- Terceira pessoa no presente, português falado natural e incisivo.
- Use poucas pausas e prefira verbos de ação.
- Proibido "vemos", "a imagem mostra", introduções de canal ou fatos inventados.`,
    voiceDirection:
      "Narrador rápido, claro e incisivo, com energia constante de início ao fim. Evite pausas longas e dê ênfase firme na palavra-chave de cada frase.",
  },
];

export interface StoryBible {
  personagens: string[];
  glossario: Record<string, string>;
  resumo: string;
  duvidas: string[];
  paginasLidas: string[];
}

export interface ChapterPage {
  id: string;
  name: string;
  dataUrl: string;
  width: number;
  height: number;
}

export interface BubbleBox {
  ymin: number; // 0..1000
  xmin: number; // 0..1000
  ymax: number; // 0..1000
  xmax: number; // 0..1000
  kind: "light_bubble" | "dark_bubble" | "caption_box" | "floating_text";
  text?: string;
}

export interface SceneCropRect {
  x: number;
  y: number;
  w: number;
  h: number;
  pageWidth: number;
  pageHeight: number;
}

export interface SceneItem {
  id: string;
  pageId: string;
  pageName: string;
  order: number;
  originalUrl: string;
  cleanedUrl: string;
  isCleaned: boolean;
  width: number;
  height: number;
  use: boolean;
  scripts: Partial<Record<LangCode, string>>;
  sourceHashes: Partial<Record<LangCode, string>>;
  detectedBubbles?: BubbleBox[];
  sourceCrop?: SceneCropRect;
}

export interface SceneAudio {
  key: string; // `${sceneId}:${lang}`
  sceneId: string;
  lang: LangCode;
  dataUrl: string;
  mimeType: string;
  duration: number;
  source: "gerado" | "importado";
  voice: string;
  hash: string;
}

export interface TimelineClip {
  id: string;
  sceneId: string;
  dur: number;
}

export interface ExtraAudioTrack {
  id: string;
  name: string;
  dataUrl: string;
  mimeType: string;
  inicio: number;
  dur: number;
  volume: number;
}

export type CameraMode = "auto" | "zoom" | "parada";
export type TransitionMode = "variadas" | "suave" | "corte";
export type VideoFormat = "16:9" | "9:16";

export interface StudioProject {
  id: string;
  name: string;
  updatedAt: number;
  format: VideoFormat;
  camera: CameraMode;
  transition: TransitionMode;
  pauseBetweenScenes: number;
  styleGuide: string;
  directorName?: string;
  voiceDirection?: string;
  apiPrefs?: ApiPreferences;
  bible: StoryBible;
  pages: ChapterPage[];
  scenes: SceneItem[];
  audios: Record<string, SceneAudio>;
  timeline: {
    clips: TimelineClip[];
    extras: ExtraAudioTrack[];
    narrationStarts?: Partial<Record<LangCode, Record<string, number>>>;
  };
}

export interface Capabilities {
  geminiReady: boolean;
  elevenLabsReady: boolean;
  openAiReady?: boolean;
  ttsEngine: string;
  visionEngine: string;
  inpaintMode: string;
}

export function emptyBible(): StoryBible {
  return {
    personagens: [],
    glossario: {},
    resumo: "",
    duvidas: [],
    paginasLidas: [],
  };
}

export function createEmptyProject(name = "Novo Capítulo"): StudioProject {
  return {
    id: "proj_main",
    name,
    updatedAt: Date.now(),
    format: "16:9",
    camera: "auto",
    transition: "variadas",
    pauseBetweenScenes: 0.4,
    styleGuide: DEFAULT_STYLE_GUIDE,
    directorName: DEFAULT_DIRECTOR_NAME,
    voiceDirection: DEFAULT_VOICE_DIRECTION,
    apiPrefs: { ...DEFAULT_API_PREFS },
    bible: emptyBible(),
    pages: [],
    scenes: [],
    audios: {},
    timeline: {
      clips: [],
      extras: [],
    },
  };
}

export function estimateSpeechDuration(text: string): number {
  const clean = (text || "").replace(/\[.*?\]/g, "").trim();
  if (!clean) return 2.5;
  return Math.max(2.0, Math.round((clean.length / 15) * 10) / 10);
}

export function formatTimecode(seconds: number): string {
  const s = Math.max(0, Number.isFinite(seconds) ? seconds : 0);
  const mins = Math.floor(s / 60);
  const secs = Math.floor(s % 60);
  const tenths = Math.floor((s - Math.floor(s)) * 10);
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}.${tenths}`;
}

export async function sha1Hex(text: string): Promise<string> {
  const data = new TextEncoder().encode(text);
  const hashBuffer = await crypto.subtle.digest("SHA-1", data);
  return Array.from(new Uint8Array(hashBuffer))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

export function naturalCompare(a: string, b: string): number {
  return a.localeCompare(b, undefined, { numeric: true, sensitivity: "base" });
}
