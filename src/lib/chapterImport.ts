import JSZip from "jszip";
import {
  naturalCompare,
  type ChapterPage,
  type SceneCropRect,
  type SceneItem,
} from "../types/studio";

const IMAGE_EXT = /\.(jpe?g|jfif|png|webp|avif)$/i;

export async function loadImageElement(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("Falha ao carregar imagem."));
    img.src = src;
  });
}

async function blobToJpegDataUrl(blob: Blob, maxWidth = 1100, quality = 0.92): Promise<{
  dataUrl: string;
  width: number;
  height: number;
}> {
  const objUrl = URL.createObjectURL(blob);
  try {
    const img = await loadImageElement(objUrl);
    const scale = img.naturalWidth > maxWidth ? maxWidth / img.naturalWidth : 1;
    const width = Math.max(1, Math.round(img.naturalWidth * scale));
    const height = Math.max(1, Math.round(img.naturalHeight * scale));
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d")!;
    ctx.drawImage(img, 0, 0, width, height);
    return {
      dataUrl: canvas.toDataURL("image/jpeg", quality),
      width,
      height,
    };
  } finally {
    URL.revokeObjectURL(objUrl);
  }
}

export async function urlToDataUrl(url: string, maxWidth = 1100): Promise<{
  dataUrl: string;
  width: number;
  height: number;
}> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Não foi possível ler ${url}`);
  const blob = await res.blob();
  return blobToJpegDataUrl(blob, maxWidth, 0.94);
}

/** Importa ZIP/CBZ, PDF ou lista de imagens em páginas ordenadas naturalmente. */
export async function importChapterFiles(
  files: FileList | File[],
  onProgress?: (msg: string) => void
): Promise<ChapterPage[]> {
  const list = Array.from(files);
  if (list.length === 0) return [];

  const pages: ChapterPage[] = [];

  for (const file of list) {
    const lower = file.name.toLowerCase();

    if (lower.endsWith(".zip") || lower.endsWith(".cbz")) {
      onProgress?.(`Abrindo arquivo ${file.name}...`);
      const zip = await JSZip.loadAsync(file);
      const entries = Object.keys(zip.files)
        .filter((name) => {
          const entry = zip.files[name];
          return !entry.dir && !name.includes("__MACOSX") && IMAGE_EXT.test(name);
        })
        .sort(naturalCompare);

      if (entries.length === 0) {
        throw new Error(`Nenhuma imagem encontrada dentro de ${file.name}.`);
      }

      for (let i = 0; i < entries.length; i++) {
        onProgress?.(`Importando página ${i + 1}/${entries.length} de ${file.name}`);
        const blob = await zip.files[entries[i]].async("blob");
        const converted = await blobToJpegDataUrl(blob);
        const pageName = `${String(pages.length + 1).padStart(3, "0")}.jpg`;
        pages.push({
          id: `pg_${Date.now()}_${pages.length + 1}`,
          name: pageName,
          ...converted,
        });
      }
      continue;
    }

    if (lower.endsWith(".pdf")) {
      onProgress?.(`Carregando PDF ${file.name}...`);
      const pdfjs = await import("pdfjs-dist");
      pdfjs.GlobalWorkerOptions.workerSrc = new URL(
        "pdfjs-dist/build/pdf.worker.min.mjs",
        import.meta.url
      ).toString();
      const buffer = await file.arrayBuffer();
      const pdf = await pdfjs.getDocument({ data: buffer }).promise;
      for (let i = 1; i <= pdf.numPages; i++) {
        onProgress?.(`Renderizando página ${i}/${pdf.numPages} do PDF`);
        const page = await pdf.getPage(i);
        const viewport = page.getViewport({ scale: 1 });
        const targetWidth = 960;
        const scale = targetWidth / viewport.width;
        const scaled = page.getViewport({ scale });
        const canvas = document.createElement("canvas");
        canvas.width = Math.round(scaled.width);
        canvas.height = Math.round(scaled.height);
        const ctx = canvas.getContext("2d")!;
        await page.render({ canvasContext: ctx, viewport: scaled, canvas } as Parameters<typeof page.render>[0]).promise;
        pages.push({
          id: `pg_${Date.now()}_${pages.length + 1}`,
          name: `${String(pages.length + 1).padStart(3, "0")}.jpg`,
          dataUrl: canvas.toDataURL("image/jpeg", 0.92),
          width: canvas.width,
          height: canvas.height,
        });
      }
      continue;
    }

    if (IMAGE_EXT.test(lower) || file.type.startsWith("image/")) {
      onProgress?.(`Processando ${file.name}`);
      const converted = await blobToJpegDataUrl(file);
      pages.push({
        id: `pg_${Date.now()}_${pages.length + 1}`,
        name: file.name,
        ...converted,
      });
    }
  }

  return pages.sort((a, b) => naturalCompare(a.name, b.name));
}

/**
 * Detecta blocos verticais com conteúdo separados por vãos lisos (portado do `blocos()`/`cenas_de()` do protótipo).
 */
export async function slicePageIntoScenes(
  page: ChapterPage,
  options?: {
    sensitivity?: number; // desvio padrão mínimo de brilho (padrão: 10)
    minGapRatio?: number; // fração da largura (padrão: 0.08)
    minHeightRatio?: number; // altura mínima relativa à largura (padrão: 0.45)
    startOrder?: number;
  }
): Promise<SceneItem[]> {
  const sensitivity = options?.sensitivity ?? 10;
  const minGapRatio = options?.minGapRatio ?? 0.08;
  const minHeightRatio = options?.minHeightRatio ?? 0.45;
  const startOrder = options?.startOrder ?? 0;

  const img = await loadImageElement(page.dataUrl);
  const w = img.naturalWidth;
  const h = img.naturalHeight;

  // Para páginas de aspecto padrão (< 1.5x altura/largura), mantém como cena única
  if (h / w <= 1.55) {
    return [
      {
        id: `${page.id}_c01`,
        pageId: page.id,
        pageName: page.name,
        order: startOrder + 1,
        originalUrl: page.dataUrl,
        cleanedUrl: page.dataUrl,
        isCleaned: false,
        width: w,
        height: h,
        use: true,
        scripts: {},
        sourceHashes: {},
        sourceCrop: {
          x: 0,
          y: 0,
          w,
          h,
          pageWidth: w,
          pageHeight: h,
        },
      },
    ];
  }

  const probeW = Math.min(w, 280);
  const probeScale = probeW / w;
  const probeH = Math.max(1, Math.round(h * probeScale));
  const probe = document.createElement("canvas");
  probe.width = probeW;
  probe.height = probeH;
  const pCtx = probe.getContext("2d")!;
  pCtx.drawImage(img, 0, 0, probeW, probeH);
  const { data } = pCtx.getImageData(0, 0, probeW, probeH);

  // Variância/desvio padrão de luminância por linha horizontal
  const activeRows: number[] = [];
  for (let y = 0; y < probeH; y++) {
    let sum = 0;
    let sumSq = 0;
    const rowOff = y * probeW * 4;
    for (let x = 0; x < probeW; x++) {
      const idx = rowOff + x * 4;
      const lum = (data[idx] + data[idx + 1] + data[idx + 2]) / 3;
      sum += lum;
      sumSq += lum * lum;
    }
    const mean = sum / probeW;
    const variance = Math.max(0, sumSq / probeW - mean * mean);
    const std = Math.sqrt(variance);
    if (std > sensitivity) activeRows.push(y);
  }

  const maxGap = Math.max(2, Math.round(minGapRatio * probeW));
  const blocks: Array<[number, number]> = [];
  for (const y of activeRows) {
    if (blocks.length > 0 && y - blocks[blocks.length - 1][1] <= maxGap) {
      blocks[blocks.length - 1][1] = y + 1;
    } else {
      blocks.push([y, y + 1]);
    }
  }

  const minBlockH = minHeightRatio * probeW;
  const valid = blocks.filter(([a, b]) => b - a >= minBlockH);
  const finalBlocks: Array<[number, number]> =
    valid.length > 0 ? valid : [[0, probeH]];

  const scenes: SceneItem[] = [];
  const fullCanvas = document.createElement("canvas");
  fullCanvas.width = w;
  fullCanvas.height = h;
  const fCtx = fullCanvas.getContext("2d")!;
  fCtx.drawImage(img, 0, 0);

  for (let i = 0; i < finalBlocks.length; i++) {
    const [pa, pb] = finalBlocks[i];
    const y0 = Math.max(0, Math.floor(pa / probeScale) - 10);
    const y1 = Math.min(h, Math.ceil(pb / probeScale) + 10);
    const cropH = Math.max(20, y1 - y0);

    const crop = document.createElement("canvas");
    crop.width = w;
    crop.height = cropH;
    const cCtx = crop.getContext("2d")!;
    cCtx.drawImage(fullCanvas, 0, y0, w, cropH, 0, 0, w, cropH);

    const dataUrl = crop.toDataURL("image/jpeg", 0.93);
    scenes.push({
      id: `${page.id}_c${String(i + 1).padStart(2, "0")}`,
      pageId: page.id,
      pageName: page.name,
      order: startOrder + i + 1,
      originalUrl: dataUrl,
      cleanedUrl: dataUrl,
      isCleaned: false,
      width: w,
      height: cropH,
      use: true,
      scripts: {},
      sourceHashes: {},
      sourceCrop: {
        x: 0,
        y: y0,
        w,
        h: cropH,
        pageWidth: w,
        pageHeight: h,
      },
    });
  }

  return scenes;
}

/** Divide manualmente uma cena ao meio na altura especificada (fração 0.1..0.9). */
export async function splitSceneHorizontally(
  scene: SceneItem,
  ratio = 0.5
): Promise<[SceneItem, SceneItem]> {
  const img = await loadImageElement(scene.cleanedUrl);
  const w = img.naturalWidth;
  const h = img.naturalHeight;
  const splitY = Math.max(20, Math.min(h - 20, Math.round(h * ratio)));

  const makeCrop = (y: number, ch: number) => {
    const c = document.createElement("canvas");
    c.width = w;
    c.height = ch;
    c.getContext("2d")!.drawImage(img, 0, y, w, ch, 0, 0, w, ch);
    return c.toDataURL("image/jpeg", 0.93);
  };

  const origImg = await loadImageElement(scene.originalUrl);
  const makeOrigCrop = (y: number, ch: number) => {
    const c = document.createElement("canvas");
    c.width = origImg.naturalWidth;
    c.height = ch;
    c.getContext("2d")!.drawImage(origImg, 0, y, origImg.naturalWidth, ch, 0, 0, origImg.naturalWidth, ch);
    return c.toDataURL("image/jpeg", 0.93);
  };

  const stamp = Date.now().toString(36);
  const baseCrop = scene.sourceCrop;
  const topCrop: SceneCropRect | undefined = baseCrop
    ? {
        ...baseCrop,
        h: Math.max(1, Math.round((splitY / h) * baseCrop.h)),
      }
    : undefined;
  const bottomOffset = topCrop ? topCrop.h : 0;
  const bottomCrop: SceneCropRect | undefined = baseCrop
    ? {
        ...baseCrop,
        y: baseCrop.y + bottomOffset,
        h: Math.max(1, baseCrop.h - bottomOffset),
      }
    : undefined;

  const top: SceneItem = {
    ...scene,
    id: `${scene.id}_a${stamp}`,
    originalUrl: makeOrigCrop(0, Math.min(splitY, origImg.naturalHeight)),
    cleanedUrl: makeCrop(0, splitY),
    height: splitY,
    sourceCrop: topCrop,
  };
  const bottom: SceneItem = {
    ...scene,
    id: `${scene.id}_b${stamp}`,
    originalUrl: makeOrigCrop(Math.min(splitY, origImg.naturalHeight - 10), Math.max(10, origImg.naturalHeight - splitY)),
    cleanedUrl: makeCrop(splitY, h - splitY),
    height: h - splitY,
    scripts: {},
    sourceHashes: {},
    sourceCrop: bottomCrop,
  };
  return [top, bottom];
}

/** Recorta uma região específica de uma página original sem corte. */
export async function cropPageToDataUrl(
  page: ChapterPage,
  rect: Pick<SceneCropRect, "x" | "y" | "w" | "h">
): Promise<{
  dataUrl: string;
  width: number;
  height: number;
  sourceCrop: SceneCropRect;
}> {
  const img = await loadImageElement(page.dataUrl);
  const pw = img.naturalWidth;
  const ph = img.naturalHeight;
  const x = Math.max(0, Math.min(pw - 10, Math.round(rect.x)));
  const y = Math.max(0, Math.min(ph - 10, Math.round(rect.y)));
  const w = Math.max(10, Math.min(pw - x, Math.round(rect.w)));
  const h = Math.max(10, Math.min(ph - y, Math.round(rect.h)));

  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  canvas.getContext("2d")!.drawImage(img, x, y, w, h, 0, 0, w, h);

  return {
    dataUrl: canvas.toDataURL("image/jpeg", 0.93),
    width: w,
    height: h,
    sourceCrop: {
      x,
      y,
      w,
      h,
      pageWidth: pw,
      pageHeight: ph,
    },
  };
}

/** Cria o capítulo de demonstração usando as 3 artes de manhwa integradas. */
export async function loadDemoChapter(): Promise<{
  pages: ChapterPage[];
  scenes: SceneItem[];
}> {
  const demoAssets = [
    {
      name: "001_telhado.jpg",
      url: "/src/assets/images/demo_manhwa_rain_1798809118111.jpg",
      scriptPt:
        "[serious] Sob a chuva pesada de Neo-Seul, Ji-hoon encara o relógio de bolso rachado do irmão. [short pause] Mais uma vez, o ponteiro trava no mesmo instante exato.",
    },
    {
      name: "002_relogio.jpg",
      url: "/src/assets/images/demo_manhwa_watch_1798809119940.jpg",
      scriptPt:
        "[low voice] Três e dezessete da madrugada. [short pause] O segundo exato em que o rastro de seu irmão desapareceu sem deixar uma única pista.",
    },
    {
      name: "003_beco.jpg",
      url: "/src/assets/images/demo_manhwa_alley_1798809118475.jpg",
      scriptPt:
        "[tense] Antes que ele guarde o relógio, faróis cortam a névoa no fim do beco estreito. [dramatic] Um sedã preto avança direto na direção dele — e Ji-hoon saca a arma no reflexo.",
    },
  ];

  const pages: ChapterPage[] = [];
  const scenes: SceneItem[] = [];

  for (let i = 0; i < demoAssets.length; i++) {
    const asset = demoAssets[i];
    const converted = await urlToDataUrl(asset.url, 1000);
    const pageId = `demo_pg_${i + 1}`;
    pages.push({
      id: pageId,
      name: asset.name,
      ...converted,
    });
    scenes.push({
      id: `${pageId}_c01`,
      pageId,
      pageName: asset.name,
      order: i + 1,
      originalUrl: converted.dataUrl,
      cleanedUrl: converted.dataUrl,
      isCleaned: false,
      width: converted.width,
      height: converted.height,
      use: true,
      scripts: { pt: asset.scriptPt },
      sourceHashes: {},
      sourceCrop: {
        x: 0,
        y: 0,
        w: converted.width,
        h: converted.height,
        pageWidth: converted.width,
        pageHeight: converted.height,
      },
    });
  }

  return { pages, scenes };
}

/** Redimensiona imagem para envio eficiente à IA (economiza banda e acelera análise). */
export async function resizeDataUrlForAi(dataUrl: string, maxDim = 960): Promise<string> {
  const img = await loadImageElement(dataUrl);
  const maxSide = Math.max(img.naturalWidth, img.naturalHeight);
  const scale = maxSide > maxDim ? maxDim / maxSide : 1;
  const w = Math.max(1, Math.round(img.naturalWidth * scale));
  const h = Math.max(1, Math.round(img.naturalHeight * scale));
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  c.getContext("2d")!.drawImage(img, 0, 0, w, h);
  return c.toDataURL("image/jpeg", 0.85);
}
