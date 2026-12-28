/**
 * Desktop processor models and their specs, for filling in the admin product
 * form. The numbers in cpu-models.json come from Intel's and AMD's own product
 * listings (via github.com/felixsteinke/cpu-spec-dataset, December 2026). A
 * field a listing leaves out is left out there too, never guessed.
 *
 * To add a processor, add a line to cpu-models.json. `name` is the full name
 * ("Intel Core i5-14400F"); `generation` and `socket` must be in cpu-platforms.ts.
 */
import type { Product } from '../db/types';

export interface CpuModel {
  name: string;
  generation: string;
  socket: string;
  memory: string[];
  cores: number;
  threads: number;
  baseClockGhz: number;
  /** Missing for processors without a boost clock. */
  boostClockGhz?: number;
  tdpW?: number;
  integratedGraphics?: boolean;
  coolerIncluded?: boolean;
}

/** Loaded on demand: only the processor form needs the list. */
export async function loadCpuModels(): Promise<CpuModel[]> {
  return (await import('./cpu-models.json')).default as CpuModel[];
}

const FILLED = ['cores', 'threads', 'baseClockGhz', 'boostClockGhz', 'tdpW', 'integratedGraphics', 'coolerIncluded'] as const;
/** Descriptive specs of imported products that name the processor they were for. */
const DESCRIPTIVE = ['modelNumber', 'cpuFamily', 'cpuGeneration', 'microarchitecture', 'integratedGraphicsName'];

const normalize = (text: string) =>
  text.toLowerCase().replace(/\(.*/, '').replace(/^\s*(intel|amd)\s+/, '').replace(/^core\s+(?=i\d)/, '').replace(/\s+/g, ' ').trim();

/** Finds "Intel Core i5-14400F", "i5-14400f" or "Intel Core i5-14400F (14th Gen, ...)". */
export function findCpuModel(models: CpuModel[], text: string): CpuModel | undefined {
  const wanted = normalize(text);
  return wanted ? models.find((model) => normalize(model.name) === wanted) : undefined;
}

/** The specs with everything known about the model filled in. */
export function applyCpuModel(specs: Product['specs'], model: CpuModel, productName: string): Product['specs'] {
  const next = clearCpuModel(specs);
  // Re-picking the product's own model keeps what the shop entered itself.
  if (normalize(productName) === normalize(model.name)) {
    for (const key of [...FILLED, ...DESCRIPTIVE]) if (specs[key] !== undefined) next[key] = specs[key];
  }
  next.generation = model.generation;
  next.socket = model.socket;
  next.memorySupport = [...model.memory];
  for (const key of FILLED) {
    const value = model[key];
    if (value !== undefined) next[key] = value;
  }
  return next;
}

/** The specs without those that belong to one particular processor model. */
export function clearCpuModel(specs: Product['specs']): Product['specs'] {
  const next = { ...specs };
  for (const key of [...FILLED, ...DESCRIPTIVE]) delete next[key];
  return next;
}

/** What the listing does not say about a model, in words for the form. */
export function missingFromModel(model: CpuModel): string[] {
  return [
    model.boostClockGhz === undefined && 'boost clock (many older processors have none)',
    model.tdpW === undefined && 'TDP',
    model.integratedGraphics === undefined && 'integrated graphics',
    model.coolerIncluded === undefined && 'cooler in box',
  ].filter((field): field is string => Boolean(field));
}
