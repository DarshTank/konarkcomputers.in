/**
 * Reads the text in a customer's picture, inside the admin's own browser. The
 * reader (about 7 MB) is loaded from this site the first time it is needed and
 * kept by the browser. The picture itself is not sent anywhere.
 */
import type { PSM, Worker } from 'tesseract.js';
import { prepare, readingScore, scaleFor, type Look } from './picture';

/** Several ways of looking at the picture; the reading with the most parts wins. */
const PASSES: { look: Look; layout: string }[] = [
  { look: 'flat', layout: '6' },
  { look: 'plain', layout: '6' },
  { look: 'flat', layout: '4' },
];
/** Longer sides are scaled down first: a phone photo has far more than is needed. */
const MAX_SIDE = 3000;

let loading: Promise<Worker> | undefined;

function getReader(): Promise<Worker> {
  loading ??= import('tesseract.js')
    .then(({ createWorker }) =>
      createWorker('eng', 1, { workerPath: '/ocr/worker.min.js', corePath: '/ocr', langPath: '/ocr', workerBlobURL: false })
    )
    .catch((error) => {
      loading = undefined;
      throw new Error('The picture reader could not be loaded. Check the internet connection and try again.', { cause: error });
    });
  return loading;
}

/** Frees the reader's memory. */
export function closeReader(): void {
  loading?.then((reader) => reader.terminate()).catch(() => {});
  loading = undefined;
}

async function pixelsOf(file: Blob): Promise<ImageData> {
  let picture: ImageBitmap;
  try {
    picture = await createImageBitmap(file);
  } catch {
    throw new Error('This file cannot be opened as a picture. Use a JPG, PNG or WebP file, or a screenshot.');
  }
  const shrink = Math.min(1, MAX_SIDE / Math.max(picture.width, picture.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(picture.width * shrink));
  canvas.height = Math.max(1, Math.round(picture.height * shrink));
  const context = canvas.getContext('2d', { willReadFrequently: true })!;
  context.drawImage(picture, 0, 0, canvas.width, canvas.height);
  picture.close();
  return context.getImageData(0, 0, canvas.width, canvas.height);
}

/** The text in the picture, or '' when there is none. `onProgress` gets 0 to 1. */
export async function readImage(file: Blob, onProgress: (done: number) => void = () => {}): Promise<string> {
  const pixels = await pixelsOf(file);
  onProgress(0.05);
  const reader = await getReader();
  onProgress(0.2);

  let best = { text: '', score: -1 };
  for (const [index, { look, layout }] of PASSES.entries()) {
    const ready = prepare(pixels, look, scaleFor(pixels.width, pixels.height));
    const canvas = document.createElement('canvas');
    canvas.width = ready.width;
    canvas.height = ready.height;
    const image = new ImageData(ready.width, ready.height);
    image.data.set(ready.data);
    canvas.getContext('2d')!.putImageData(image, 0, 0);
    await reader.setParameters({ tessedit_pageseg_mode: layout as PSM, user_defined_dpi: '150' });
    const { data } = await reader.recognize(canvas);
    const score = readingScore(data.text, data.confidence);
    if (score > best.score) best = { text: data.text, score };
    onProgress(0.2 + (0.8 * (index + 1)) / PASSES.length);
  }
  return best.text.split('\n').map((line) => line.trim()).filter(Boolean).join('\n');
}
