/**
 * Prepares a picture for text reading, and judges which reading came out best.
 * Plain pixel work with no browser calls, so it can be checked outside one.
 */
import { cleanText } from './normalize';
import { readChipsets, readCpus, readGpus } from './models';
import { KIND_WORDS } from './vocabulary';

/** RGBA pixels, as a canvas gives them. */
export interface Pixels {
  data: Uint8ClampedArray;
  width: number;
  height: number;
}

export type Look =
  /** Grey, dark text on light, full contrast. */
  | 'plain'
  /** Only what stands out from its surroundings: evens out coloured rows and mixed light and dark areas. */
  | 'flat';

/** How to enlarge a picture so that its letters are a size the reader knows. */
export function scaleFor(width: number, height: number): number {
  const wanted = width < 500 ? 3 : width < 1100 ? 2 : width < 1700 ? 1.5 : 1;
  // Very large results only cost time.
  return Math.min(wanted, Math.sqrt(9_000_000 / (width * height)));
}

export function prepare(image: Pixels, look: Look, scale: number): Pixels {
  let grey = toGrey(image);
  let { width, height } = image;
  if (scale !== 1) {
    const w = Math.max(1, Math.round(width * scale));
    const h = Math.max(1, Math.round(height * scale));
    grey = resize(grey, width, height, w, h);
    [width, height] = [w, h];
  }
  const done = look === 'plain' ? stretch(grey) : flatten(grey, width, height, Math.round(24 * Math.max(1, scale)));
  const data = new Uint8ClampedArray(width * height * 4);
  for (let i = 0, j = 0; i < done.length; i++, j += 4) {
    data[j] = data[j + 1] = data[j + 2] = done[i];
    data[j + 3] = 255;
  }
  return { data, width, height };
}

function toGrey({ data, width, height }: Pixels): Float32Array {
  const grey = new Float32Array(width * height);
  for (let i = 0, j = 0; i < grey.length; i++, j += 4) {
    const alpha = data[j + 3] / 255;
    // See-through areas count as white paper.
    grey[i] = (data[j] * 0.299 + data[j + 1] * 0.587 + data[j + 2] * 0.114) * alpha + 255 * (1 - alpha);
  }
  return grey;
}

/** Smooth enlarging, or averaging when made smaller. */
function resize(from: Float32Array, w: number, h: number, w2: number, h2: number): Float32Array {
  const cubic = (t: number) => {
    const a = Math.abs(t);
    return a <= 1 ? 1.5 * a ** 3 - 2.5 * a ** 2 + 1 : a < 2 ? -0.5 * a ** 3 + 2.5 * a ** 2 - 4 * a + 2 : 0;
  };
  const weights = (size: number, size2: number) => {
    const ratio = size / size2;
    const reach = Math.max(1, ratio);
    return Array.from({ length: size2 }, (_, i) => {
      const centre = (i + 0.5) * ratio - 0.5;
      const list: [number, number][] = [];
      let sum = 0;
      for (let at = Math.ceil(centre - 2 * reach); at <= centre + 2 * reach; at++) {
        const weight = cubic((at - centre) / reach);
        if (!weight) continue;
        list.push([Math.min(size - 1, Math.max(0, at)), weight]);
        sum += weight;
      }
      return list.map(([at, weight]): [number, number] => [at, weight / sum]);
    });
  };
  const across = new Float32Array(w2 * h);
  weights(w, w2).forEach((list, x) => {
    for (let y = 0; y < h; y++) {
      let value = 0;
      for (const [at, weight] of list) value += from[y * w + at] * weight;
      across[y * w2 + x] = value;
    }
  });
  const out = new Float32Array(w2 * h2);
  weights(h, h2).forEach((list, y) => {
    for (const [at, weight] of list) for (let x = 0; x < w2; x++) out[y * w2 + x] += across[at * w2 + x] * weight;
  });
  return out;
}

/** Spreads the greys over the full range, and turns a dark-mode picture around. */
function stretch(grey: Float32Array): Float32Array {
  const counts = new Uint32Array(256);
  for (const value of grey) counts[Math.max(0, Math.min(255, Math.round(value)))]++;
  const at = (share: number) => {
    let left = grey.length * share;
    for (let i = 0; i < 256; i++) if ((left -= counts[i]) <= 0) return i;
    return 255;
  };
  const [low, middle, high] = [at(0.01), at(0.5), at(0.99)];
  const range = Math.max(1, high - low);
  const dark = middle - low < high - middle && middle < 140;
  return grey.map((value) => {
    const share = Math.max(0, Math.min(1, (value - low) / range));
    return (dark ? 1 - share : share) * 255;
  });
}

/** Distance of every pixel from the usual colour around it, as dark on white. */
function flatten(grey: Float32Array, width: number, height: number, radius: number): Float32Array {
  // Two rounds: the second leaves out the letters found by the first.
  let ground = localMean(grey, undefined, width, height, radius);
  const mask = new Uint8Array(grey.length);
  for (let i = 0; i < grey.length; i++) mask[i] = Math.abs(grey[i] - ground[i]) < 28 ? 1 : 0;
  ground = localMean(grey, mask, width, height, radius);
  return grey.map((value, i) => 255 - Math.min(255, Math.abs(value - ground[i]) * 2.2));
}

function localMean(grey: Float32Array, mask: Uint8Array | undefined, width: number, height: number, radius: number): Float32Array {
  const row = width + 1;
  const sums = new Float64Array(row * (height + 1));
  const sizes = new Float64Array(row * (height + 1));
  for (let y = 0; y < height; y++) {
    let sum = 0;
    let size = 0;
    for (let x = 0; x < width; x++) {
      const i = y * width + x;
      if (!mask || mask[i]) {
        sum += grey[i];
        size++;
      }
      sums[(y + 1) * row + x + 1] = sums[y * row + x + 1] + sum;
      sizes[(y + 1) * row + x + 1] = sizes[y * row + x + 1] + size;
    }
  }
  const out = new Float32Array(grey.length);
  for (let y = 0; y < height; y++) {
    const [top, bottom] = [Math.max(0, y - radius) * row, Math.min(height, y + radius + 1) * row];
    for (let x = 0; x < width; x++) {
      const [left, right] = [Math.max(0, x - radius), Math.min(width, x + radius + 1)];
      const box = (table: Float64Array) => table[bottom + right] - table[top + right] - table[bottom + left] + table[top + left];
      const size = box(sizes);
      out[y * width + x] = size > 0 ? box(sums) / size : grey[y * width + x];
    }
  }
  return out;
}

/** How much computer talk a reading contains. The best of several readings has the most. */
export function readingScore(text: string, confidence: number): number {
  let found = 0;
  for (const line of text.split('\n')) {
    const clean = cleanText(line);
    if (!clean) continue;
    // A model or a size with its unit is worth more than a part's name.
    found += 2 * (readCpus(clean).filter((cpu) => cpu.value.number).length + readGpus(clean).length + readChipsets(clean).length);
    found += 1.5 * (clean.match(/\b\d+(?:\.\d+)?(?:gb|tb|w|mhz|hz|inch|mm|va)\b|\bddr[345]\b/g) ?? []).length;
    for (const [pattern] of KIND_WORDS) found += Math.min(2, (clean.match(pattern) ?? []).length);
  }
  return found * (0.5 + confidence / 200);
}
