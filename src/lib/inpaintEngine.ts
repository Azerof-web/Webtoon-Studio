import type { BubbleBox } from "../types/studio";

/**
 * Motor avançado local de Inpainting e Limpeza de Balões de Manhwa.
 * Resolve as limitações do protótipo antigo (`limpar.py`):
 *  - Detecta automaticamente a cor real do balão (branco, creme, colorido, cinza ou preto/escuro)
 *  - Segmenta apenas os traços de texto preservando a borda artística do balão
 *  - Aplica dilatação morfológica na máscara para eliminar halos anti-aliased
 *  - Usa inpainting por difusão harmônica iterativa (smooth patch blending) para áreas com textura/degradê
 *  - Oferece Varinha Mágica (flood-fill no balão), Retângulo Inteligente e Pincel de Difusão manual
 */

function colorDist(
  r1: number,
  g1: number,
  b1: number,
  r2: number,
  g2: number,
  b2: number
): number {
  const dr = r1 - r2;
  const dg = g1 - g2;
  const db = b1 - b2;
  return Math.sqrt(dr * dr * 0.3 + dg * dg * 0.59 + db * db * 0.11);
}

function sampleDominantBg(
  data: Uint8ClampedArray,
  w: number,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  forceLightOrDark?: "light" | "dark"
): [number, number, number] {
  const bins = new Map<string, { count: number; r: number; g: number; b: number }>();

  const push = (x: number, y: number) => {
    const idx = (y * w + x) * 4;
    const r = data[idx];
    const g = data[idx + 1];
    const b = data[idx + 2];
    const lum = r * 0.3 + g * 0.59 + b * 0.11;
    if (forceLightOrDark === "light" && lum < 140) return;
    if (forceLightOrDark === "dark" && lum > 110) return;
    const key = `${r >> 3}_${g >> 3}_${b >> 3}`;
    const entry = bins.get(key) || { count: 0, r: 0, g: 0, b: 0 };
    entry.count++;
    entry.r += r;
    entry.g += g;
    entry.b += b;
    bins.set(key, entry);
  };

  // Amostra prioritariamente o anel de borda interna da caixa (menos chance de pegar letras)
  const step = Math.max(1, Math.floor(Math.min(x1 - x0, y1 - y0) / 48));
  for (let x = x0; x <= x1; x += step) {
    push(x, y0);
    push(x, y1);
    if (y0 + 3 < y1) push(x, y0 + 3);
    if (y1 - 3 > y0) push(x, y1 - 3);
  }
  for (let y = y0; y <= y1; y += step) {
    push(x0, y);
    push(x1, y);
    if (x0 + 3 < x1) push(x0 + 3, y);
    if (x1 - 3 > x0) push(x1 - 3, y);
  }

  // Fallback: amostra região inteira se a borda não rendeu pixels válidos
  if (bins.size === 0) {
    for (let y = y0; y <= y1; y += step * 2) {
      for (let x = x0; x <= x1; x += step * 2) {
        push(x, y);
      }
    }
  }

  let best = { count: -1, r: 255, g: 255, b: 255 };
  for (const entry of bins.values()) {
    if (entry.count > best.count) best = entry;
  }
  if (best.count <= 0) {
    return forceLightOrDark === "dark" ? [18, 18, 22] : [255, 255, 255];
  }
  return [
    Math.round(best.r / best.count),
    Math.round(best.g / best.count),
    Math.round(best.b / best.count),
  ];
}

function dilateMask(mask: Uint8Array, w: number, h: number, radius: number): Uint8Array {
  if (radius <= 0) return mask;
  const out = new Uint8Array(mask.length);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let found = 0;
      const yMin = Math.max(0, y - radius);
      const yMax = Math.min(h - 1, y + radius);
      const xMin = Math.max(0, x - radius);
      const xMax = Math.min(w - 1, x + radius);
      for (let ny = yMin; ny <= yMax && !found; ny++) {
        const row = ny * w;
        for (let nx = xMin; nx <= xMax; nx++) {
          if (mask[row + nx]) {
            const dx = nx - x;
            const dy = ny - y;
            if (dx * dx + dy * dy <= radius * radius + 0.5) {
              found = 1;
              break;
            }
          }
        }
      }
      out[y * w + x] = found;
    }
  }
  return out;
}

/**
 * Inpainting harmônico iterativo (preenche máscara difundindo pixels conhecidos vizinhos).
 * Preserva gradientes, papel texturizado, fundos coloridos e bordas naturais.
 */
export function runDiffusionInpaint(
  imageData: ImageData,
  mask: Uint8Array, // 1 = região a reconstruir, 0 = preservar
  iterations = 18
): ImageData {
  const { width: w, height: h, data } = imageData;
  const total = w * h;

  const rBuf = new Float32Array(total);
  const gBuf = new Float32Array(total);
  const bBuf = new Float32Array(total);
  const known = new Uint8Array(total);
  const activeIndices: number[] = [];

  for (let i = 0; i < total; i++) {
    const p = i * 4;
    rBuf[i] = data[p];
    gBuf[i] = data[p + 1];
    bBuf[i] = data[p + 2];
    if (mask[i]) {
      known[i] = 0;
      activeIndices.push(i);
    } else {
      known[i] = 1;
    }
  }

  if (activeIndices.length === 0) return imageData;

  // Passo 1: propagação em camadas da borda para o interior (Fast Marching simplificado)
  let remaining = activeIndices.slice();
  const maxPasses = 120;
  let pass = 0;
  while (remaining.length > 0 && pass < maxPasses) {
    pass++;
    const nextRemaining: number[] = [];
    const filledNow: Array<[number, number, number, number]> = [];

    for (let k = 0; k < remaining.length; k++) {
      const i = remaining[k];
      const x = i % w;
      const y = (i - x) / w;

      let sr = 0;
      let sg = 0;
      let sb = 0;
      let sw = 0;

      for (let dy = -1; dy <= 1; dy++) {
        const ny = y + dy;
        if (ny < 0 || ny >= h) continue;
        const row = ny * w;
        for (let dx = -1; dx <= 1; dx++) {
          if (dx === 0 && dy === 0) continue;
          const nx = x + dx;
          if (nx < 0 || nx >= w) continue;
          const ni = row + nx;
          if (known[ni]) {
            const weight = dx === 0 || dy === 0 ? 1.4 : 1.0;
            sr += rBuf[ni] * weight;
            sg += gBuf[ni] * weight;
            sb += bBuf[ni] * weight;
            sw += weight;
          }
        }
      }

      if (sw > 0) {
        filledNow.push([i, sr / sw, sg / sw, sb / sw]);
      } else {
        nextRemaining.push(i);
      }
    }

    if (filledNow.length === 0) break;
    for (let k = 0; k < filledNow.length; k++) {
      const [i, r, g, b] = filledNow[k];
      rBuf[i] = r;
      gBuf[i] = g;
      bBuf[i] = b;
      known[i] = 1;
    }
    remaining = nextRemaining;
  }

  // Passo 2: suavização harmônica (Gauss-Seidel) para eliminar emendas
  for (let it = 0; it < iterations; it++) {
    for (let k = 0; k < activeIndices.length; k++) {
      const i = activeIndices[k];
      const x = i % w;
      const y = (i - x) / w;
      if (x === 0 || x === w - 1 || y === 0 || y === h - 1) continue;

      const iL = i - 1;
      const iR = i + 1;
      const iU = i - w;
      const iD = i + w;

      rBuf[i] = (rBuf[iL] + rBuf[iR] + rBuf[iU] + rBuf[iD]) * 0.25;
      gBuf[i] = (gBuf[iL] + gBuf[iR] + gBuf[iU] + gBuf[iD]) * 0.25;
      bBuf[i] = (bBuf[iL] + bBuf[iR] + bBuf[iU] + bBuf[iD]) * 0.25;
    }
  }

  for (let k = 0; k < activeIndices.length; k++) {
    const i = activeIndices[k];
    const p = i * 4;
    data[p] = Math.max(0, Math.min(255, Math.round(rBuf[i])));
    data[p + 1] = Math.max(0, Math.min(255, Math.round(gBuf[i])));
    data[p + 2] = Math.max(0, Math.min(255, Math.round(bBuf[i])));
  }

  return imageData;
}

function measureRingStats(
  data: Uint8ClampedArray,
  w: number,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  br: number,
  bg: number,
  bb: number,
  tolerance: number
): { matchRatio: number; variance: number } {
  let total = 0;
  let matched = 0;
  let sumSq = 0;

  const inspect = (x: number, y: number) => {
    const idx = (y * w + x) * 4;
    const d = colorDist(data[idx], data[idx + 1], data[idx + 2], br, bg, bb);
    total++;
    if (d <= tolerance) {
      matched++;
      sumSq += d * d;
    }
  };

  for (let x = x0; x <= x1; x++) {
    inspect(x, y0);
    if (y1 !== y0) inspect(x, y1);
  }
  for (let y = y0 + 1; y < y1; y++) {
    inspect(x0, y);
    if (x1 !== x0) inspect(x1, y);
  }

  return {
    matchRatio: total > 0 ? matched / total : 0,
    variance: matched > 0 ? Math.sqrt(sumSq / matched) : 999,
  };
}

/**
 * Limpa os textos dentro de uma caixa retangular preservando o fundo/borda do balão.
 * Quando `strict: true` (limpeza automática / em lote), exige fundo uniforme na borda
 * e remove apenas traços totalmente cercados pelo fundo do balão (como a Varinha manual),
 * impedindo que rostos, cabelos e cenários sejam borrados.
 */
export function cleanRegionBox(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  bw: number,
  bh: number,
  options?: {
    kind?: BubbleBox["kind"];
    threshold?: number; // sensibilidade de diferença de cor (15..75)
    dilate?: number;
    strict?: boolean;
  }
): boolean {
  const cw = ctx.canvas.width;
  const ch = ctx.canvas.height;
  const x0 = Math.max(0, Math.floor(x));
  const y0 = Math.max(0, Math.floor(y));
  const x1 = Math.min(cw - 1, Math.ceil(x + bw));
  const y1 = Math.min(ch - 1, Math.ceil(y + bh));
  const rw = x1 - x0 + 1;
  const rh = y1 - y0 + 1;
  if (rw < 4 || rh < 4) return false;

  const strict = options?.strict ?? false;
  const kind = options?.kind;

  if (strict) {
    // Rejeita caixas grandes demais (provavelmente pegaram rosto ou painel inteiro)
    if (rw * rh > cw * ch * 0.28) return false;
    if (rw > cw * 0.9 && rh > ch * 0.48) return false;
  }

  // Margem de contexto para difusão suave
  const pad = strict ? 8 : 6;
  const sx0 = Math.max(0, x0 - pad);
  const sy0 = Math.max(0, y0 - pad);
  const sx1 = Math.min(cw - 1, x1 + pad);
  const sy1 = Math.min(ch - 1, y1 + pad);
  const sw = sx1 - sx0 + 1;
  const sh = sy1 - sy0 + 1;

  const imgData = ctx.getImageData(sx0, sy0, sw, sh);
  const { data } = imgData;

  const forceMode =
    kind === "dark_bubble"
      ? "dark"
      : kind === "light_bubble" || kind === "caption_box"
      ? "light"
      : undefined;

  const [br, bg, bb] = sampleDominantBg(
    data,
    sw,
    0,
    0,
    sw - 1,
    sh - 1,
    strict ? undefined : forceMode
  );
  const thr = options?.threshold ?? 28;
  const bgLum = br * 0.3 + bg * 0.59 + bb * 0.11;

  if (strict) {
    // Garante coerência entre tipo do balão e cor real amostrada na borda
    if ((kind === "light_bubble" || kind === "caption_box") && bgLum < 168) return false;
    if (kind === "dark_bubble" && bgLum > 98) return false;

    const ringTol = Math.max(22, thr * 0.95);
    const ring = measureRingStats(data, sw, 0, 0, sw - 1, sh - 1, br, bg, bb, ringTol);

    // Texto flutuante sobre arte complexa é a principal causa de borrões; exige fundo quase sólido
    if (kind === "floating_text" && ring.matchRatio < 0.78) return false;
    if (ring.matchRatio < 0.62) return false;

    // Estratégia Varinha segura:
    // 1) Flood-fill do fundo uniforme do balão a partir da borda do recorte
    const isBg = new Uint8Array(sw * sh);
    const q = new Int32Array(sw * sh);
    let qh = 0;
    let qt = 0;
    const bgTol = Math.max(18, Math.min(44, thr));

    const tryPushBg = (lx: number, ly: number) => {
      const i = ly * sw + lx;
      if (isBg[i]) return;
      const p = i * 4;
      if (colorDist(data[p], data[p + 1], data[p + 2], br, bg, bb) <= bgTol) {
        isBg[i] = 1;
        q[qt++] = i;
      }
    };

    for (let lx = 0; lx < sw; lx++) {
      tryPushBg(lx, 0);
      tryPushBg(lx, sh - 1);
    }
    for (let ly = 1; ly < sh - 1; ly++) {
      tryPushBg(0, ly);
      tryPushBg(sw - 1, ly);
    }

    while (qh < qt) {
      const i = q[qh++];
      const lx = i % sw;
      const ly = (i - lx) / sw;
      if (lx > 0) tryPushBg(lx - 1, ly);
      if (lx < sw - 1) tryPushBg(lx + 1, ly);
      if (ly > 0) tryPushBg(lx, ly - 1);
      if (ly < sh - 1) tryPushBg(lx, ly + 1);
    }

    // 2) Flood-fill dos pixels NÃO-fundo conectados às bordas externas (borda do balão, rosto, cabelo, arte)
    const connectedEdgeArt = new Uint8Array(sw * sh);
    let ah = 0;
    let at = 0;
    const tryPushArt = (lx: number, ly: number) => {
      const i = ly * sw + lx;
      if (isBg[i] || connectedEdgeArt[i]) return;
      connectedEdgeArt[i] = 1;
      q[at++] = i;
    };

    for (let lx = 0; lx < sw; lx++) {
      tryPushArt(lx, 0);
      tryPushArt(lx, sh - 1);
    }
    for (let ly = 1; ly < sh - 1; ly++) {
      tryPushArt(0, ly);
      tryPushArt(sw - 1, ly);
    }

    while (ah < at) {
      const i = q[ah++];
      const lx = i % sw;
      const ly = (i - lx) / sw;
      if (lx > 0) tryPushArt(lx - 1, ly);
      if (lx < sw - 1) tryPushArt(lx + 1, ly);
      if (ly > 0) tryPushArt(lx, ly - 1);
      if (ly < sh - 1) tryPushArt(lx, ly + 1);
    }

    // 3) Somente traços TOTALMENTE cercados pelo fundo uniforme do balão são apagados!
    const textMask = new Uint8Array(sw * sh);
    let marked = 0;
    const ix0 = x0 - sx0;
    const ix1 = x1 - sx0;
    const iy0 = y0 - sy0;
    const iy1 = y1 - sy0;

    for (let ly = iy0; ly <= iy1; ly++) {
      for (let lx = ix0; lx <= ix1; lx++) {
        const i = ly * sw + lx;
        if (!isBg[i] && !connectedEdgeArt[i]) {
          textMask[i] = 1;
          marked++;
        }
      }
    }

    const totalPixels = Math.max(1, rw * rh);
    const fillRatio = marked / totalPixels;
    // Muito pouco = nada a limpar; demais = provavelmente região de arte/rosto
    if (marked === 0 || fillRatio < 0.008 || fillRatio > 0.52) return false;

    const dilated = dilateMask(textMask, sw, sh, Math.min(options?.dilate ?? 2, 2));
    // Protege estritamente arte conectada às bordas e pixels fora da caixa alvo
    for (let ly = 0; ly < sh; ly++) {
      for (let lx = 0; lx < sw; lx++) {
        const i = ly * sw + lx;
        if (connectedEdgeArt[i] || lx < ix0 || lx > ix1 || ly < iy0 || ly > iy1) {
          dilated[i] = 0;
        }
      }
    }

    if (ring.variance < 9) {
      // Balão sólido/liso: preenchimento super limpo sem borrar
      for (let i = 0; i < sw * sh; i++) {
        if (!dilated[i]) continue;
        const p = i * 4;
        data[p] = br;
        data[p + 1] = bg;
        data[p + 2] = bb;
      }
    } else {
      runDiffusionInpaint(imgData, dilated, 14);
    }

    ctx.putImageData(imgData, sx0, sy0);
    return true;
  }

  // Modo manual (Retângulo): o usuário escolheu exatamente onde limpar
  if (kind === "floating_text") {
    const rawMask = new Uint8Array(sw * sh);
    for (let ly = pad; ly < sh - pad; ly++) {
      for (let lx = pad; lx < sw - pad; lx++) {
        const idx = (ly * sw + lx) * 4;
        const dist = colorDist(data[idx], data[idx + 1], data[idx + 2], br, bg, bb);
        if (dist > (options?.threshold ?? 34)) rawMask[ly * sw + lx] = 1;
      }
    }
    const mask = dilateMask(rawMask, sw, sh, options?.dilate ?? 3);
    runDiffusionInpaint(imgData, mask, 24);
    ctx.putImageData(imgData, sx0, sy0);
    return true;
  }

  const rawMask = new Uint8Array(sw * sh);
  let marked = 0;
  for (let ly = y0 - sy0; ly <= y1 - sy0; ly++) {
    for (let lx = x0 - sx0; lx <= x1 - sx0; lx++) {
      const idx = (ly * sw + lx) * 4;
      const dist = colorDist(data[idx], data[idx + 1], data[idx + 2], br, bg, bb);
      if (dist > thr) {
        rawMask[ly * sw + lx] = 1;
        marked++;
      }
    }
  }

  if (marked === 0) return false;

  const dilated = dilateMask(rawMask, sw, sh, options?.dilate ?? 3);
  const totalPixels = Math.max(1, rw * rh);
  const fillRatio = marked / totalPixels;

  if (fillRatio < 0.72) {
    for (let ly = 0; ly < sh; ly++) {
      for (let lx = 0; lx < sw; lx++) {
        const i = ly * sw + lx;
        if (!dilated[i]) continue;
        if (
          lx < x0 - sx0 - 1 ||
          lx > x1 - sx0 + 1 ||
          ly < y0 - sy0 - 1 ||
          ly > y1 - sy0 + 1
        ) {
          dilated[i] = 0;
        }
      }
    }
    runDiffusionInpaint(imgData, dilated, 14);
  } else {
    for (let i = 0; i < sw * sh; i++) {
      if (!dilated[i]) continue;
      const p = i * 4;
      data[p] = br;
      data[p + 1] = bg;
      data[p + 2] = bb;
    }
  }

  ctx.putImageData(imgData, sx0, sy0);
  return true;
}

/**
 * Varinha Mágica: o usuário clica dentro de qualquer balão (branco, creme, cinza, colorido ou escuro).
 * Faz flood-fill limitado à borda do balão, localiza o texto interno e apaga com difusão suave!
 */
export function magicWandCleanBubble(
  ctx: CanvasRenderingContext2D,
  clickX: number,
  clickY: number,
  tolerance = 36
): boolean {
  const w = ctx.canvas.width;
  const h = ctx.canvas.height;
  const sx = Math.max(0, Math.min(w - 1, Math.round(clickX)));
  const sy = Math.max(0, Math.min(h - 1, Math.round(clickY)));

  const fullData = ctx.getImageData(0, 0, w, h);
  const { data } = fullData;
  const seedIdx = (sy * w + sx) * 4;
  const sr = data[seedIdx];
  const sg = data[seedIdx + 1];
  const sb = data[seedIdx + 2];

  // BFS flood-fill para encontrar o interior contínuo do balão
  const visited = new Uint8Array(w * h);
  const queue = new Int32Array(w * h);
  let head = 0;
  let tail = 0;
  const start = sy * w + sx;
  visited[start] = 1;
  queue[tail++] = start;

  let minX = sx;
  let maxX = sx;
  let minY = sy;
  let maxY = sy;
  const maxPixels = Math.floor(w * h * 0.45);
  let count = 0;

  while (head < tail && count < maxPixels) {
    const i = queue[head++];
    count++;
    const x = i % w;
    const y = (i - x) / w;
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;

    const neighbors = [
      x > 0 ? i - 1 : -1,
      x < w - 1 ? i + 1 : -1,
      y > 0 ? i - w : -1,
      y < h - 1 ? i + w : -1,
    ];
    for (let k = 0; k < 4; k++) {
      const ni = neighbors[k];
      if (ni < 0 || visited[ni]) continue;
      const p = ni * 4;
      if (colorDist(data[p], data[p + 1], data[p + 2], sr, sg, sb) <= tolerance) {
        visited[ni] = 1;
        queue[tail++] = ni;
      }
    }
  }

  if (count < 40) return false;

  // Encontra todos os "buracos" (letras e pontuação presas dentro do contorno do balão!)
  // Usando flood-fill reverso a partir da borda do bounding box para distinguir o que é FORA do balão vs LETRA DENTRO do balão
  const pad = 2;
  const bx0 = Math.max(0, minX - pad);
  const by0 = Math.max(0, minY - pad);
  const bx1 = Math.min(w - 1, maxX + pad);
  const by1 = Math.min(h - 1, maxY + pad);
  const bw = bx1 - bx0 + 1;
  const bh = by1 - by0 + 1;

  const outside = new Uint8Array(bw * bh);
  const oq = new Int32Array(bw * bh);
  let oh = 0;
  let ot = 0;

  const tryPushOut = (lx: number, ly: number) => {
    const li = ly * bw + lx;
    if (outside[li]) return;
    const gi = (by0 + ly) * w + (bx0 + lx);
    if (visited[gi]) return;
    outside[li] = 1;
    oq[ot++] = li;
  };

  for (let lx = 0; lx < bw; lx++) {
    tryPushOut(lx, 0);
    tryPushOut(lx, bh - 1);
  }
  for (let ly = 0; ly < bh; ly++) {
    tryPushOut(0, ly);
    tryPushOut(bw - 1, ly);
  }

  while (oh < ot) {
    const li = oq[oh++];
    const lx = li % bw;
    const ly = (li - lx) / bw;
    if (lx > 0) tryPushOut(lx - 1, ly);
    if (lx < bw - 1) tryPushOut(lx + 1, ly);
    if (ly > 0) tryPushOut(lx, ly - 1);
    if (ly < bh - 1) tryPushOut(lx, ly + 1);
  }

  // Tudo que não é "visited" (fundo do balão) e não é "outside" é uma LETRA ou miolo do texto!
  const textMask = new Uint8Array(bw * bh);
  let textCount = 0;
  for (let ly = 0; ly < bh; ly++) {
    for (let lx = 0; lx < bw; lx++) {
      const li = ly * bw + lx;
      const gi = (by0 + ly) * w + (bx0 + lx);
      if (!visited[gi] && !outside[li]) {
        textMask[li] = 1;
        textCount++;
      }
    }
  }

  if (textCount === 0) return false;

  const dilated = dilateMask(textMask, bw, bh, 2);
  const sub = ctx.getImageData(bx0, by0, bw, bh);

  // Protege pixels externos
  for (let li = 0; li < bw * bh; li++) {
    if (outside[li]) dilated[li] = 0;
  }

  runDiffusionInpaint(sub, dilated, 16);
  ctx.putImageData(sub, bx0, by0);
  return true;
}

/** Aplica um lote de caixas detectadas (pela IA Vision ou detector local). */
export function applyBubbleBoxes(
  ctx: CanvasRenderingContext2D,
  boxes: BubbleBox[],
  threshold = 28,
  options?: { strict?: boolean; skipFloating?: boolean }
): { applied: number; skipped: number } {
  const cw = ctx.canvas.width;
  const ch = ctx.canvas.height;
  const strict = options?.strict ?? true;
  let applied = 0;
  let skipped = 0;

  for (const box of boxes) {
    if (options?.skipFloating && box.kind === "floating_text") {
      skipped++;
      continue;
    }
    const xmin = Math.max(0, Math.min(1000, box.xmin));
    const ymin = Math.max(0, Math.min(1000, box.ymin));
    const xmax = Math.max(0, Math.min(1000, box.xmax));
    const ymax = Math.max(0, Math.min(1000, box.ymax));
    const x = (xmin / 1000) * cw;
    const y = (ymin / 1000) * ch;
    const bw = ((xmax - xmin) / 1000) * cw;
    const bh = ((ymax - ymin) / 1000) * ch;
    if (bw < 6 || bh < 6) {
      skipped++;
      continue;
    }
    const didClean = cleanRegionBox(ctx, x, y, bw, bh, {
      kind: box.kind,
      threshold,
      dilate: strict ? 2 : Math.max(2, Math.round(Math.min(cw, ch) * 0.004)),
      strict,
    });
    if (didClean) applied++;
    else skipped++;
  }

  return { applied, skipped };
}

/**
 * Detector local aprimorado (fallback offline sem API):
 * Exige regiões brancas de baixa saturação (evita pele/céu/roupas) contendo
 * múltiplos pequenos traços escuros totalmente cercados (letras).
 */
export function detectBubblesLocally(
  ctx: CanvasRenderingContext2D,
  threshold = 236
): BubbleBox[] {
  const cw = ctx.canvas.width;
  const ch = ctx.canvas.height;
  const scale = cw > 480 ? 480 / cw : 1;
  const w = Math.max(1, Math.round(cw * scale));
  const h = Math.max(1, Math.round(ch * scale));

  const tmp = document.createElement("canvas");
  tmp.width = w;
  tmp.height = h;
  const tCtx = tmp.getContext("2d")!;
  tCtx.drawImage(ctx.canvas, 0, 0, w, h);
  const { data } = tCtx.getImageData(0, 0, w, h);

  const bright = new Uint8Array(w * h);
  for (let i = 0; i < w * h; i++) {
    const p = i * 4;
    const r = data[p];
    const g = data[p + 1];
    const b = data[p + 2];
    const lum = r * 0.3 + g * 0.59 + b * 0.11;
    const maxC = Math.max(r, g, b);
    const minC = Math.min(r, g, b);
    // Exige brilho alto + baixa saturação para ignorar pele, céu, paredes amareladas e roupas
    bright[i] = lum >= threshold && maxC - minC <= 28 ? 1 : 0;
  }

  const visited = new Uint8Array(w * h);
  const queue = new Int32Array(w * h);
  const boxes: BubbleBox[] = [];

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const start = y * w + x;
      if (!bright[start] || visited[start]) continue;

      let head = 0;
      let tail = 0;
      visited[start] = 1;
      queue[tail++] = start;

      let minX = x;
      let maxX = x;
      let minY = y;
      let maxY = y;
      let area = 0;
      let touchesLeft = false;
      let touchesRight = false;
      let touchesTop = false;
      let touchesBottom = false;

      while (head < tail) {
        const i = queue[head++];
        area++;
        const cx = i % w;
        const cy = (i - cx) / w;
        if (cx < minX) minX = cx;
        if (cx > maxX) maxX = cx;
        if (cy < minY) minY = cy;
        if (cy > maxY) maxY = cy;
        if (cx === 0) touchesLeft = true;
        if (cx === w - 1) touchesRight = true;
        if (cy === 0) touchesTop = true;
        if (cy === h - 1) touchesBottom = true;

        if (cx > 0 && bright[i - 1] && !visited[i - 1]) {
          visited[i - 1] = 1;
          queue[tail++] = i - 1;
        }
        if (cx < w - 1 && bright[i + 1] && !visited[i + 1]) {
          visited[i + 1] = 1;
          queue[tail++] = i + 1;
        }
        if (cy > 0 && bright[i - w] && !visited[i - w]) {
          visited[i - w] = 1;
          queue[tail++] = i - w;
        }
        if (cy < h - 1 && bright[i + w] && !visited[i + w]) {
          visited[i + w] = 1;
          queue[tail++] = i + w;
        }
      }

      const bw = maxX - minX + 1;
      const bh = maxY - minY + 1;
      const borderTouches =
        (touchesLeft ? 1 : 0) +
        (touchesRight ? 1 : 0) +
        (touchesTop ? 1 : 0) +
        (touchesBottom ? 1 : 0);

      // Ignora fundos/margens brancas gigantes ou regiões pequenas demais
      if (
        borderTouches >= 3 ||
        area < 0.01 * w * w ||
        bw < 0.12 * w ||
        bh < 0.06 * w ||
        bw > 0.88 * w ||
        bh > 0.65 * h
      ) {
        continue;
      }

      const boxArea = Math.max(1, bw * bh);
      const fillDensity = area / boxArea;
      if (fillDensity < 0.54) continue;

      // Flood-fill reverso das áreas não-brancas ligadas à borda do retângulo para ignorar a arte externa
      const outMask = new Uint8Array(bw * bh);
      const oq = new Int32Array(bw * bh);
      let oh = 0;
      let ot = 0;
      const pushOut = (lx: number, ly: number) => {
        const li = ly * bw + lx;
        if (outMask[li]) return;
        const gi = (minY + ly) * w + (minX + lx);
        if (bright[gi]) return;
        outMask[li] = 1;
        oq[ot++] = li;
      };
      for (let lx = 0; lx < bw; lx++) {
        pushOut(lx, 0);
        pushOut(lx, bh - 1);
      }
      for (let ly = 1; ly < bh - 1; ly++) {
        pushOut(0, ly);
        pushOut(bw - 1, ly);
      }
      while (oh < ot) {
        const li = oq[oh++];
        const lx = li % bw;
        const ly = (li - lx) / bw;
        if (lx > 0) pushOut(lx - 1, ly);
        if (lx < bw - 1) pushOut(lx + 1, ly);
        if (ly > 0) pushOut(lx, ly - 1);
        if (ly < bh - 1) pushOut(lx, ly + 1);
      }

      // Conta componentes escuros ENCERRADOS dentro do balão (letras costumam ser >= 3 traços pequenos)
      const compVisited = new Uint8Array(bw * bh);
      let darkInside = 0;
      let compCount = 0;
      let largestComp = 0;

      for (let ly = 1; ly < bh - 1; ly++) {
        for (let lx = 1; lx < bw - 1; lx++) {
          const li = ly * bw + lx;
          if (compVisited[li] || outMask[li]) continue;
          const gi = (minY + ly) * w + (minX + lx);
          if (bright[gi]) continue;

          let chHead = 0;
          let chTail = 0;
          compVisited[li] = 1;
          oq[chTail++] = li;
          let cArea = 0;
          while (chHead < chTail) {
            const ci = oq[chHead++];
            cArea++;
            const cx = ci % bw;
            const cy = (ci - cx) / bw;
            const neigh = [
              cx > 0 ? ci - 1 : -1,
              cx < bw - 1 ? ci + 1 : -1,
              cy > 0 ? ci - bw : -1,
              cy < bh - 1 ? ci + bw : -1,
            ];
            for (let k = 0; k < 4; k++) {
              const ni = neigh[k];
              if (ni < 0 || compVisited[ni] || outMask[ni]) continue;
              const nx = ni % bw;
              const ny = (ni - nx) / bw;
              if (!bright[(minY + ny) * w + (minX + nx)]) {
                compVisited[ni] = 1;
                oq[chTail++] = ni;
              }
            }
          }
          if (cArea >= 2) {
            compCount++;
            darkInside += cArea;
            if (cArea > largestComp) largestComp = cArea;
          }
        }
      }

      const darkRatio = darkInside / boxArea;
      const largestRatio = largestComp / boxArea;
      if (compCount >= 3 && darkRatio > 0.02 && darkRatio < 0.36 && largestRatio < 0.18) {
        boxes.push({
          xmin: Math.round(((minX + bw * 0.06) / w) * 1000),
          ymin: Math.round(((minY + bh * 0.06) / h) * 1000),
          xmax: Math.round(((maxX - bw * 0.06) / w) * 1000),
          ymax: Math.round(((maxY - bh * 0.06) / h) * 1000),
          kind: "light_bubble",
        });
      }
    }
  }

  return boxes;
}

/** Aplica máscara pintada manualmente pelo usuário com pincel de difusão inteligente. */
export function applyPaintedMaskInpaint(
  ctx: CanvasRenderingContext2D,
  maskCanvas: HTMLCanvasElement,
  iterations = 24
): boolean {
  const w = ctx.canvas.width;
  const h = ctx.canvas.height;
  const mCtx = maskCanvas.getContext("2d")!;
  const mData = mCtx.getImageData(0, 0, w, h).data;

  let minX = w;
  let maxX = 0;
  let minY = h;
  let maxY = 0;
  let hasPixels = false;

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (mData[(y * w + x) * 4 + 3] > 20) {
        hasPixels = true;
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }

  if (!hasPixels) return false;

  const pad = 14;
  const x0 = Math.max(0, minX - pad);
  const y0 = Math.max(0, minY - pad);
  const x1 = Math.min(w - 1, maxX + pad);
  const y1 = Math.min(h - 1, maxY + pad);
  const bw = x1 - x0 + 1;
  const bh = y1 - y0 + 1;

  const mask = new Uint8Array(bw * bh);
  for (let ly = 0; ly < bh; ly++) {
    const gy = y0 + ly;
    for (let lx = 0; lx < bw; lx++) {
      const gx = x0 + lx;
      if (mData[(gy * w + gx) * 4 + 3] > 20) {
        mask[ly * bw + lx] = 1;
      }
    }
  }

  const dilated = dilateMask(mask, bw, bh, 2);
  const imgData = ctx.getImageData(x0, y0, bw, bh);
  runDiffusionInpaint(imgData, dilated, iterations);
  ctx.putImageData(imgData, x0, y0);
  return true;
}

/** Recorta bordas superiores/inferiores compostas apenas por balões isolados. */
export function trimEdgeBubbles(
  canvas: HTMLCanvasElement,
  boxes: BubbleBox[]
): string | null {
  const h = canvas.height;
  const w = canvas.width;
  if (boxes.length === 0) return null;

  let top = 0;
  let bottom = h;
  const sortedTop = [...boxes].sort((a, b) => a.ymin - b.ymin);
  for (const b of sortedTop) {
    const y0 = (b.ymin / 1000) * h;
    const y1 = (b.ymax / 1000) * h;
    if (y0 - top < 0.14 * w && bottom - y1 > Math.max(0.75 * w, 0.65 * h)) {
      top = Math.round(y1 + 6);
    }
  }
  const sortedBot = [...boxes].sort((a, b) => b.ymax - a.ymax);
  for (const b of sortedBot) {
    const y0 = (b.ymin / 1000) * h;
    const y1 = (b.ymax / 1000) * h;
    if (bottom - y1 < 0.14 * w && y0 - top > Math.max(0.75 * w, 0.65 * h)) {
      bottom = Math.round(y0 - 6);
    }
  }

  if (top === 0 && bottom === h) return null;
  const outH = Math.max(80, bottom - top);
  const out = document.createElement("canvas");
  out.width = w;
  out.height = outH;
  out.getContext("2d")!.drawImage(canvas, 0, top, w, outH, 0, 0, w, outH);
  return out.toDataURL("image/jpeg", 0.94);
}
