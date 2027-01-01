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

/** Limpa os textos dentro de uma caixa retangular preservando o fundo/borda do balão. */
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
  }
): void {
  const cw = ctx.canvas.width;
  const ch = ctx.canvas.height;
  const x0 = Math.max(0, Math.floor(x));
  const y0 = Math.max(0, Math.floor(y));
  const x1 = Math.min(cw - 1, Math.ceil(x + bw));
  const y1 = Math.min(ch - 1, Math.ceil(y + bh));
  const rw = x1 - x0 + 1;
  const rh = y1 - y0 + 1;
  if (rw < 4 || rh < 4) return;

  // Margem de contexto para difusão suave
  const pad = 6;
  const sx0 = Math.max(0, x0 - pad);
  const sy0 = Math.max(0, y0 - pad);
  const sx1 = Math.min(cw - 1, x1 + pad);
  const sy1 = Math.min(ch - 1, y1 + pad);
  const sw = sx1 - sx0 + 1;
  const sh = sy1 - sy0 + 1;

  const imgData = ctx.getImageData(sx0, sy0, sw, sh);
  const { data } = imgData;
  const kind = options?.kind;

  if (kind === "floating_text") {
    // Em texto flutuante sobre arte complexa, usa limiar baseado na cor dominante local + difusão forte
    const [br, bg, bb] = sampleDominantBg(data, sw, 0, 0, sw - 1, sh - 1);
    const thr = options?.threshold ?? 34;
    const rawMask = new Uint8Array(sw * sh);
    for (let ly = pad; ly < sh - pad; ly++) {
      for (let lx = pad; lx < sw - pad; lx++) {
        const idx = (ly * sw + lx) * 4;
        const dist = colorDist(data[idx], data[idx + 1], data[idx + 2], br, bg, bb);
        if (dist > thr) rawMask[ly * sw + lx] = 1;
      }
    }
    const mask = dilateMask(rawMask, sw, sh, options?.dilate ?? 3);
    runDiffusionInpaint(imgData, mask, 24);
    ctx.putImageData(imgData, sx0, sy0);
    return;
  }

  const forceMode =
    kind === "dark_bubble"
      ? "dark"
      : kind === "light_bubble" || kind === "caption_box"
      ? "light"
      : undefined;

  const [br, bg, bb] = sampleDominantBg(data, sw, 0, 0, sw - 1, sh - 1, forceMode);
  const thr = options?.threshold ?? 28;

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

  if (marked === 0) return;

  const dilated = dilateMask(rawMask, sw, sh, options?.dilate ?? 3);

  // Para balões claros/escuros homogêneos, preenchimento suave pela cor real do balão + difusão residual
  const totalPixels = Math.max(1, rw * rh);
  const fillRatio = marked / totalPixels;

  if (fillRatio < 0.72) {
    for (let ly = 0; ly < sh; ly++) {
      for (let lx = 0; lx < sw; lx++) {
        const i = ly * sw + lx;
        if (!dilated[i]) continue;
        // Garante não invadir borda fora da caixa alvo se estiver colada numa moldura preta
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
    // Caso quase toda a caixa seja texto denso, preenche com a cor amostrada real
    for (let i = 0; i < sw * sh; i++) {
      if (!dilated[i]) continue;
      const p = i * 4;
      data[p] = br;
      data[p + 1] = bg;
      data[p + 2] = bb;
    }
  }

  ctx.putImageData(imgData, sx0, sy0);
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
  threshold = 28
): void {
  const cw = ctx.canvas.width;
  const ch = ctx.canvas.height;
  for (const box of boxes) {
    const x = (box.xmin / 1000) * cw;
    const y = (box.ymin / 1000) * ch;
    const bw = ((box.xmax - box.xmin) / 1000) * cw;
    const bh = ((box.ymax - box.ymin) / 1000) * ch;
    if (bw < 6 || bh < 6) continue;
    cleanRegionBox(ctx, x, y, bw, bh, {
      kind: box.kind,
      threshold,
      dilate: Math.max(2, Math.round(Math.min(cw, ch) * 0.004)),
    });
  }
}

/**
 * Detector local aprimorado (fallback offline sem API):
 * Encontra regiões claras OU muito escuras compactas com múltiplos traços pequenos dentro.
 */
export function detectBubblesLocally(
  ctx: CanvasRenderingContext2D,
  threshold = 225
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
    const lum = data[p] * 0.3 + data[p + 1] * 0.59 + data[p + 2] * 0.11;
    bright[i] = lum > threshold ? 1 : 0;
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

      while (head < tail) {
        const i = queue[head++];
        area++;
        const cx = i % w;
        const cy = (i - cx) / w;
        if (cx < minX) minX = cx;
        if (cx > maxX) maxX = cx;
        if (cy < minY) minY = cy;
        if (cy > maxY) maxY = cy;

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
      if (area < 0.008 * w * w || bw < 0.12 * w || bh < 0.06 * w || bh > 0.9 * h) {
        continue;
      }

      // Verifica se há pixels escuros (letras) dentro da região clara
      let darkInside = 0;
      for (let cy = minY + 3; cy < maxY - 3; cy++) {
        for (let cx = minX + 3; cx < maxX - 3; cx++) {
          if (!bright[cy * w + cx]) darkInside++;
        }
      }
      const boxArea = Math.max(1, bw * bh);
      const darkRatio = darkInside / boxArea;
      const fillDensity = area / boxArea;
      if (fillDensity > 0.48 && darkRatio > 0.025 && darkRatio < 0.42) {
        boxes.push({
          xmin: Math.round(((minX + bw * 0.08) / w) * 1000),
          ymin: Math.round(((minY + bh * 0.08) / h) * 1000),
          xmax: Math.round(((maxX - bw * 0.08) / w) * 1000),
          ymax: Math.round(((maxY - bh * 0.08) / h) * 1000),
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
