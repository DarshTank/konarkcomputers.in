/**
 * Finds the shop's products for what a customer asked for.
 *
 *   matched     the named product, or the only one that fits
 *   choose      several products fit; one that works with the rest is suggested
 *   not_listed  nothing sold matches; the closest are offered, none is chosen
 *
 * A product that was asked for by name is never swapped for another one
 * without saying so.
 */
import type { CpuModel } from '../catalog/cpu-models';
import type { Product } from '../db/types';
import type { AttributeForCompat, CategoryForCompat, CompatRuleForEngine, ProductForCompat } from '../compat/types';
import { evaluateProductCompatibility } from '../compat/engine';
import { hardwarePricePaise } from '../pricing/calculator';
import { cleanText } from './normalize';
import { cpuLabel, gpuDistance, readCpus, readGpus, type CpuRef } from './models';
import { readBoardName } from '../catalog/chipsets';
import type { ParsedMessage, PartRequest } from './parse';
import { canon, categoriesOf, FILLER, KIND_LABELS, nameParts, nameWords, WISHES, type PartKind, type Vocabulary } from './vocabulary';

export type MatchStatus = 'matched' | 'choose' | 'not_listed';

export interface Candidate {
  product: Product;
  /** How many to quote for one set: 2 for "16GB" made of two 8GB sticks. */
  units: number;
  /** How it differs from the request. Empty when it is what was asked for. */
  differences: string[];
  /** Cannot be confirmed from the product's details. */
  unconfirmed: string[];
}

export interface MatchedLine {
  id: string;
  kind: PartKind;
  label: string;
  /** Short form of what was understood: "32GB · DDR5 · 2 sticks". */
  understood: string;
  sourceText: string;
  qty: number;
  qtyGiven?: boolean;
  /** The shop's category for it, when there is one. */
  categoryId?: string;
  status: MatchStatus;
  selectedId?: string;
  message?: string;
  candidates: Candidate[];
}

export interface MatchContext {
  products: Product[];
  vocabulary: Vocabulary;
  cpuModels: CpuModel[];
  categories: CategoryForCompat[];
  attributes: AttributeForCompat[];
  rules: CompatRuleForEngine[];
}

export interface MatchResult {
  lines: MatchedLine[];
  /** Things the admin should know about the message as a whole. */
  notices: string[];
}

const MAX_CANDIDATES = 25;

export function isSellable(product: Product): boolean {
  return product.isActive === true && product.isPublished === true && product.pricing.priceSet !== false && product.pricing.pricePaise > 0;
}

export function toCompat(product: Product): ProductForCompat {
  return {
    id: product.id,
    name: product.name,
    categoryId: product.categoryId,
    brandId: product.brandId,
    brandName: product.brandName || product.brandId,
    specs: product.specs ?? {},
    compat: product.compat ?? {},
    condition: product.condition,
  };
}

const spec = (product: Product, key: string): string => {
  const value = product.specs?.[key];
  return value === undefined || value === null ? '' : String(value);
};
const specNumber = (product: Product, key: string): number | undefined => {
  const n = Number.parseFloat(spec(product, key));
  return Number.isFinite(n) ? n : undefined;
};

/** Laptop memory entered under desktop memory: it does not fit a desktop board. */
const isLaptopStick = (product: Product) =>
  product.categoryId === 'ram-desktop' && (/\b(?:impact|so-?dimm|laptop)\b/i.test(product.name) || /\bCT\d+G\d+C\d+S\d\b/i.test(product.name) || /so-?dimm/i.test(spec(product, 'memoryFormFactor')));

/** Sizes sold under slightly different numbers: 500 and 512GB, 1000 and 1024GB. */
const SIZE_CLASSES = [[120, 128], [240, 250, 256], [480, 500, 512], [960, 1000, 1024], [1920, 2000, 2048], [3840, 4000, 4096]];
const sameSize = (a: number, b: number) => Math.abs(a - b) / b <= 0.035 || SIZE_CLASSES.some((sizes) => sizes.includes(a) && sizes.includes(b));
const sizeText = (gb: number) => (gb >= 1000 ? `${Math.round(gb / 100) / 10}TB` : `${gb}GB`);

function resolutionOf(text: string): string {
  const value = text.toLowerCase().replace(/\s/g, '');
  if (/3840x2160|4k|uhd/.test(value)) return '3840x2160';
  if (/2560x1440|qhd|2k/.test(value)) return '2560x1440';
  if (/1920x1080|fhd|fullhd/.test(value)) return 'FHD';
  return value;
}

function pcieOf(product: Product): number | undefined {
  const found = /(?:pcie\s*|gen\s*)([345])/i.exec(`${spec(product, 'interface')} ${product.name}`) ?? /gen\s?([345])/i.exec(product.name);
  return found ? Number(found[1]) : undefined;
}

interface Facts {
  words: Set<string>;
  /** Every piece of the name. */
  name: string[];
  /** Name words that tell this product from others, in order. */
  own: string[];
  cpu?: CpuRef;
  gpu?: string;
  chipset: string;
}

/** Words in names that describe instead of identify. */
const PLAIN_NAME = new Set(
  ('intel amd ryzen core geforce radeon rtx gtx nvidia ddr3 ddr4 ddr5 ram ssd nvme sata m2 pcie x4 x2 power supply smps certified non motherboard matx atx mini itx cabinet cpu cooler air ' +
   'mouse keyboard usb wired wireless bluetooth laptop charger battery screen compatible original generic desktop graphics internal hard disk portable external drive monitor led 24ghz 2 4ghz ' +
   'gen3 gen4 gen5 80 bronze gold platinum combo keyboardmouse kit card').split(' ')
);

export function createMatcher(context: MatchContext) {
  const { vocabulary } = context;
  const products = context.products.filter(isSellable);
  const byCategory = new Map<string, Product[]>();
  const brandNames = new Map(products.map((product) => [product.brandId, product.brandName || titleCase(product.brandId)]));
  const brandLabel = (id: string) => brandNames.get(id) ?? (id.length <= 3 ? id.toUpperCase() : titleCase(id));
  for (const product of products) (byCategory.get(product.categoryId) ?? byCategory.set(product.categoryId, []).get(product.categoryId)!).push(product);

  const factsCache = new Map<string, Facts>();
  const factsOf = (product: Product): Facts => {
    const cached = factsCache.get(product.id);
    if (cached) return cached;
    const listed = nameWords(`${product.name} ${spec(product, 'modelNumber')}`);
    const extra = nameWords([...(product.compat?.compatibleModels ?? []), ...(product.categoryId.startsWith('laptop-') ? [spec(product, 'connectorType')] : [])].join(' '));
    const ordered = nameParts(product.name.replace(/\(.*?\)/g, ' '));
    const plain = cleanText(product.name);
    const facts: Facts = {
      words: new Set([...listed, ...extra, ...ordered.slice(1).map((word, i) => ordered[i] + word)]),
      name: nameParts(product.name),
      // A chipset ("b760m") is a type of board, not a name.
      own: ordered.filter((word) => !PLAIN_NAME.has(word) && !/^[abhqxz]\d{2,3}[emi]?$/.test(word) && !/^\d+(?:gb|tb|w|mhz|hz|mm)$/.test(word) && !vocabulary.brands.has(word)),
      cpu: product.categoryId === 'processor' ? readCpus(plain)[0]?.value : undefined,
      chipset: spec(product, 'chipset').toUpperCase(),
      gpu: product.categoryId === 'graphics-card' ? readGpus(cleanText(spec(product, 'gpuChipset') || product.name))[0]?.value ?? readGpus(plain)[0]?.value : undefined,
    };
    // The name is the better source: many "X870E" boards are entered as "X870".
    if (product.categoryId === 'motherboard') facts.chipset = readBoardName(product.name).chipset ?? facts.chipset;
    // "Intel Core i5 (8th Gen, 1151 Socket)" has no number, only the generation.
    if (facts.cpu && !facts.cpu.number) {
      const generation = /(\d{1,2})thgen/.exec(plain);
      if (generation) facts.cpu = { ...facts.cpu, generation: Number(generation[1]) };
    }
    factsCache.set(product.id, facts);
    return facts;
  };

  /** Letters and digits a picture reader mixes up, made equal. */
  const blurred = (word: string) => word.replace(/o/g, '0').replace(/[il]/g, '1').replace(/s/g, '5').replace(/b/g, '8').replace(/z/g, '2');

  interface Scored extends Candidate {
    /** How far from the request; 0 is a full fit. */
    distance: number;
    /** Length of the product's name when the request contains all of it. */
    whole: number;
    /** Asked-for name words the product carries. */
    named: number;
    /** Other words of its name found in the request, when a brand was named. */
    soft: number;
    /** Name words of the product nobody asked for. */
    surplus: number;
    costPaise: number;
  }

  /** The words that single out a product, as opposed to describing it. */
  function identifying(request: PartRequest, pool: Product[]): { words: string[]; unknown: string[] } {
    const { kind } = request;
    const counts = new Map<string, number>();
    for (const product of pool) for (const word of factsOf(product).words) counts.set(word, (counts.get(word) ?? 0) + 1);
    const written = request.words.flatMap((word) => nameParts(word));
    // "ag 400" for AG400, "b650m a" for B650M-A
    const joined = written.slice(1).map((word, i) => written[i] + word).filter((word, i) => counts.has(word) && [written[i], written[i + 1]].some((piece) => piece.length === 1 || !counts.has(piece)));
    const covered = new Set(joined.flatMap((pair) => written.filter((word, i) => written[i] + (written[i + 1] ?? '') === pair || (written[i - 1] ?? '') + word === pair)));
    const words: string[] = [...joined];
    const unknown: string[] = [];
    for (const word of written) {
      if (covered.has(word) || PLAIN_NAME.has(word) || FILLER.has(word) || word.length < 2) continue;
      if (counts.has(word)) {
        words.push(word);
        continue;
      }
      const digits = /\d/.test(word) && /[a-z]/.test(word);
      const alike = digits ? [...counts.keys()].find((other) => other.length === word.length && /\d/.test(other) && blurred(other) === blurred(word)) : undefined;
      if (alike) words.push(alike);
      // "nv3": looks like a model. A plain word counts only right beside a brand.
      else if (digits && word.length >= 3) unknown.push(word);
      else if (!digits && kind !== 'processor' && word.length >= 4 && request.brandIds.length > 0 && /^[a-z]+$/.test(word) && request.words.length <= 3) unknown.push(word);
    }
    return { words: [...new Set(words)], unknown: [...new Set(unknown)] };
  }

  function score(request: PartRequest, product: Product, ids: { words: string[]; unknown: string[] }, sockets: string[], lone: boolean): Scored {
    const facts = factsOf(product);
    const differences: string[] = [];
    const unconfirmed: string[] = [];
    let distance = 0;
    let units = 1;
    const differ = (by: number, text: string) => {
      distance += by;
      differences.push(text);
    };
    const { kind } = request;

    if (request.brandIds.length > 0 && kind !== 'processor') {
      const makers = request.brandIds.filter((id) => !(kind === 'graphics-card' && ['nvidia', 'amd', 'intel'].includes(id)) && !(kind === 'motherboard' && ['amd', 'intel'].includes(id)));
      const nameHas = (id: string) => product.brandId === id || facts.words.has(canon(id)) || (product.compat?.compatibleBrands ?? []).includes(id);
      if (makers.length > 0 && !makers.some(nameHas)) differ(kind.startsWith('laptop-') ? 8 : 3, `Not ${makers.map(brandLabel).join(' / ')}`);
    }

    if (kind === 'processor' && request.cpus.length > 0) {
      const gaps = request.cpus.map((want) => cpuGap(want, facts.cpu));
      const best = gaps.reduce((a, b) => (b.by < a.by ? b : a));
      if (best.by > 0) differ(best.by, best.text);
      // "i5" alone: a listing that names its model comes before "Core i5 (6th Gen)".
      else if (!facts.cpu?.number && !request.cpus.some((cpu) => cpu.generation)) distance += 0.3;
    }
    if (kind === 'processor' && request.cpus.length === 0 && !facts.cpu?.number) distance += 0.3;
    if (kind === 'graphics-card' && request.gpus.length > 0) {
      const gaps = request.gpus.map((want) => (facts.gpu ? gpuDistance(want, facts.gpu) : 9));
      const by = Math.min(...gaps);
      if (by > 0) differ(2 + by, `${facts.gpu ? facts.gpu.toUpperCase() : 'Another chip'}, not ${request.gpus[0].toUpperCase()}`);
    }
    if (kind === 'graphics-card' && request.capacityGb) {
      const vram = specNumber(product, 'vramGb');
      if (vram !== request.capacityGb) differ(1.5, `${vram ?? '?'}GB instead of ${request.capacityGb}GB`);
    }

    const socket = spec(product, 'socket');
    if (sockets.length > 0 && ['processor', 'motherboard', 'cpu-cooler'].includes(kind)) {
      const own = kind === 'cpu-cooler' ? ((product.specs?.supportedSockets as string[] | undefined) ?? []) : socket ? [socket] : [];
      if (own.length === 0) unconfirmed.push(`fits ${sockets[0]}`);
      else if (!own.some((s) => sockets.some((want) => s === want || (want === 'LGA1151' && s.startsWith('LGA1151'))))) differ(6, `Socket ${own.join(', ')}`);
    }

    if (kind === 'motherboard') {
      if (request.chipsets.length > 0 && !request.chipsets.includes(facts.chipset)) {
        const wanted = request.chipsets[0];
        const sibling = facts.chipset.replace(/E$/, '') === wanted.replace(/E$/, '');
        differ(sibling ? 2 : facts.chipset[0] === wanted[0] ? 3 : 4, `${facts.chipset || 'Another chipset'}, not ${wanted}`);
      }
      if (request.ddr && spec(product, 'memoryType') !== request.ddr) differ(5, spec(product, 'memoryType') || 'Memory type not known');
      if (request.boardSize && spec(product, 'boardFormFactor') !== request.boardSize) differ(1, `${spec(product, 'boardFormFactor') || 'Size not known'}, not ${request.boardSize}`);
      if (request.wifi && product.specs?.wifi !== true && !/wi-?fi|\bAX\b/i.test(product.name)) differ(1.5, 'Wi-Fi not confirmed');
    }

    if (kind === 'ram') {
      const total = specNumber(product, 'capacityGb');
      const modules = specNumber(product, 'modules') ?? 1;
      if (request.capacityGb && total) {
        const times = request.capacityGb / total;
        // Laptops often have one free slot.
        if (request.laptop && times > 1) distance += 0.3;
        if (Number.isInteger(times) && times >= 1 && times <= 4) units = times;
        else differ(4 + Math.abs(Math.log2(times)), `${total}GB instead of ${request.capacityGb}GB`);
        if (request.modules && units * modules !== request.modules) differ(1, `${units * modules} stick${units * modules === 1 ? '' : 's'} instead of ${request.modules}`);
        else if (!request.modules && units > 2) differ(1, `Needs ${units} sticks`);
      }
      if (request.ddr && spec(product, 'memoryType') !== request.ddr) differ(6, spec(product, 'memoryType') || 'Memory type not known');
      // "8gb ram" on its own: DDR3 only fits computers over ten years old.
      if (!request.ddr && spec(product, 'memoryType') === 'DDR3' && lone) distance += 0.1;
      const speed = specNumber(product, 'speedMhz');
      if (request.speedMin && speed !== undefined) {
        if (speed < request.speedMin) differ(1 + (request.speedMin - speed) / 1000, `${speed}MHz, slower than asked`);
        else if (speed > (request.speedMax ?? request.speedMin)) differ(0.5 + (speed - request.speedMin) / 4000, `${speed}MHz, faster than asked`);
      } else if (request.speedMin) {
        unconfirmed.push(`${request.speedMin}MHz`);
        distance += 0.3;
      }
      // Works just as well, so it still fits, after any with the right timing.
      const timing = specNumber(product, 'casLatency') ?? (Number(/\bCL(\d{2})\b/i.exec(product.name)?.[1]) || undefined);
      if (request.casLatency && timing === undefined) {
        unconfirmed.push(`CL${request.casLatency}`);
        distance += 0.3;
      } else if (request.casLatency && timing !== request.casLatency) differ(0.4, `CL${timing}, not CL${request.casLatency}`);
      if (!request.laptop && isLaptopStick(product)) differ(20, 'Laptop RAM, does not fit a desktop');
    }

    if (kind === 'ssd' || kind === 'hdd' || kind === 'external-drive') {
      const size = specNumber(product, 'capacityGb');
      if (request.capacityGb && size !== undefined) {
        if (!sameSize(size, request.capacityGb)) differ(3 + Math.abs(Math.log2(size / request.capacityGb)), `${sizeText(size)} instead of ${sizeText(request.capacityGb)}`);
        else if (size !== request.capacityGb && sizeText(size) !== sizeText(request.capacityGb)) distance += 0.01;
      }
      if (kind === 'ssd') {
        const nvme = product.categoryId === 'ssd-nvme';
        if (request.storage && (request.storage === 'nvme') !== nvme) differ(5, nvme ? 'NVMe, not SATA' : 'SATA, not NVMe');
        const gen = pcieOf(product);
        if (request.pcieGen && nvme) {
          if (gen === undefined) {
            unconfirmed.push(`PCIe ${request.pcieGen}.0`);
            distance += 0.3;
          }
          else if (gen < request.pcieGen) differ(2, `PCIe ${gen}.0, slower than asked`);
          else if (gen > request.pcieGen) differ(0.5, `PCIe ${gen}.0, newer than asked`);
        }
      }
      if (kind === 'hdd') {
        const small = /2\.5/.test(spec(product, 'formFactor'));
        if ((request.bay ? request.bay === 2.5 : request.laptop) !== small) differ(2, small ? '2.5" laptop size' : '3.5" desktop size');
        if (request.rpm && specNumber(product, 'rpm') !== request.rpm) differ(1, `${spec(product, 'rpm')} RPM`);
      }
      if (kind === 'external-drive' && request.words.length === 0) {
        const ssd = !/hard disk/i.test(product.name);
        if (/\bssd\b/i.test(request.sourceText) !== ssd) differ(2, ssd ? 'SSD, not a hard disk' : 'Hard disk, not an SSD');
      }
    }

    if (kind === 'power-supply') {
      const watts = specNumber(product, 'wattage');
      if (request.wattage) {
        if (watts === undefined) differ(4, 'Wattage not known');
        else if (watts < request.wattage) differ(4 + (request.wattage - watts) / 100, `${watts}W, less than asked`);
        else if (watts > request.wattage) differ(1 + (watts - request.wattage) / 100, `${watts}W instead of ${request.wattage}W`);
      }
      const rating = spec(product, 'efficiency').toLowerCase();
      if (request.efficiency && !rating.includes(request.efficiency)) differ(1.5, spec(product, 'efficiency') || 'Rating not known');
      else if (request.certified && !/80\+/.test(rating)) differ(1.5, 'Not 80+ certified');
    }

    if (kind === 'monitor' || kind === 'laptop-screen') {
      const size = specNumber(product, 'screenSizeIn');
      if (request.sizeIn && size !== undefined) {
        const gap = Math.abs(size - request.sizeIn);
        if (gap > (kind === 'monitor' ? 0.6 : 0.15)) differ(3 + gap / 3, `${size}" instead of ${request.sizeIn}"`);
      }
      if (request.resolution) {
        const own = resolutionOf(spec(product, 'resolution'));
        if (own && own !== request.resolution) differ(2, `${spec(product, 'resolution')} resolution`);
      }
      const hz = specNumber(product, 'refreshRateHz');
      if (request.hz && hz !== undefined && hz !== request.hz) differ(hz > request.hz ? 0.5 + (hz - request.hz) / 500 : 2, `${hz}Hz instead of ${request.hz}Hz`);
    }

    if (kind === 'cabinet') {
      const included = product.specs?.psuIncluded === true;
      if (request.psuIncluded && !included) differ(2, 'SMPS not included');
      else if (!request.psuIncluded && included) distance += 0.2;
      const fits = (product.specs?.caseSupportedFormFactors as string[] | undefined) ?? [];
      if (request.boardSize && fits.length > 0 && !fits.includes(request.boardSize)) differ(2, `Fits ${fits.join(', ')}`);
    }

    if (kind === 'cpu-cooler') {
      const type = spec(product, 'coolerType').toLowerCase();
      const text = request.sourceText.toLowerCase();
      const liquid = /aio|liquid/.test(type) || /\b(?:240|280|360)mm\b/i.test(product.name);
      if (/paste/.test(type) !== /paste|compound|grease/.test(text)) differ(20, /paste/.test(type) ? 'Thermal paste' : 'Not thermal paste');
      if (/\b(?:liquid|water|aio)\b/.test(text) || (request.radiatorMm ?? 0) >= 240) {
        if (!liquid) differ(4, 'Air cooler, not liquid');
        if (request.radiatorMm && liquid && !product.name.includes(String(request.radiatorMm))) differ(2, `Not ${request.radiatorMm}mm`);
      } else if (/\b(?:air|tower)\b/.test(text) && liquid) differ(4, 'Liquid cooler, not air');
      if (/stock/.test(type) && !/\bstock\b/.test(text)) differ(1, 'Basic stock-type fan');
    }

    if (kind === 'keyboard' || kind === 'usb-mouse' || kind === 'webcam') {
      const text = `${product.name} ${spec(product, 'connection')}`.toLowerCase();
      if (kind === 'keyboard' && Boolean(request.combo) !== /combo/.test(text)) differ(request.combo ? 4 : 1.5, request.combo ? 'Keyboard only, no mouse' : 'Keyboard and mouse combo');
      if (request.connection && !text.includes(request.connection)) differ(3, `Not ${request.connection}`);
      if (request.connection === 'wired' && /wireless/.test(text) && !/wired/.test(text)) differ(3, 'Wireless');
    }

    if (kind === 'laptop-charger' && request.wattage) {
      const watts = specNumber(product, 'wattage');
      if (watts !== request.wattage) differ(3, `${watts}W instead of ${request.wattage}W`);
    }
    if (kind === 'ups' && request.va && !nameWords(product.name).some((w) => w.startsWith(String(request.va)))) differ(2, `Not ${request.va}VA`);
    if (kind === 'cabinet-fan' && request.radiatorMm && !product.name.includes(String(request.radiatorMm))) differ(2, `Not ${request.radiatorMm}mm`);

    let named = 0;
    for (const word of ids.words) {
      if (facts.words.has(word)) named++;
      else distance += 1.2;
    }
    if (ids.words.length > 0 && named < ids.words.length) {
      const absent = ids.words.filter((word) => !facts.words.has(word));
      differences.push(`Name has no "${absent.join(' ')}"`);
    }
    if (ids.unknown.length > 0) {
      distance += 2;
      differences.push(`Not ${ids.unknown.join(' ').toUpperCase()}`);
    }

    const allText = `${product.name} ${product.description ?? ''} ${Object.values(product.specs ?? {}).join(' ')}`;
    for (const wish of request.wishes) {
      const pattern = WISHES.find(([, name]) => name === wish)![2];
      if (!pattern.test(allText)) {
        unconfirmed.push(wish);
        distance += 0.1;
      }
    }

    const wanted = new Set([...ids.words, ...request.allWords]);
    const own = [...new Set(facts.own)];
    const surplus = own.filter((word) => !wanted.has(word)).length;
    const soft = request.brandIds.length > 0 ? own.filter((word) => wanted.has(word)).length : 0;
    const whole = facts.name.length >= 4 && facts.name.every((word) => wanted.has(word)) ? facts.name.length : 0;
    return { product, units, differences, unconfirmed, distance, whole, named, soft, surplus, costPaise: hardwarePricePaise(product.pricing) * units };
  }

  /** Sockets a request is tied to: its own, or its processor's. */
  function socketsOf(request: PartRequest, parsed: ParsedMessage): string[] {
    if (request.sockets.length > 0) return request.sockets;
    if (request.kind !== 'motherboard' && request.kind !== 'cpu-cooler' && request.kind !== 'processor') return [];
    const cpu = request.cpus[0] ?? parsed.parts.find((part) => part.kind === 'processor')?.cpus[0];
    if (!cpu) return [];
    return cpuSockets(cpu);
  }

  function cpuSockets(cpu: CpuRef): string[] {
    const model = context.cpuModels.find((candidate) => {
      if (!cpu.number || !candidate.name.toLowerCase().includes(cpu.number)) return false;
      const own = readCpus(cleanText(candidate.name))[0]?.value;
      return own?.family === cpu.family && own.number === cpu.number;
    });
    if (model) return [model.socket];
    if (cpu.family === 'ultra') return ['LGA1851'];
    if (cpu.family === 'core' && cpu.generation) {
      const byGeneration: Record<number, string> = { 2: 'LGA1155', 3: 'LGA1155', 4: 'LGA1150', 6: 'LGA1151', 7: 'LGA1151', 8: 'LGA1151-v2', 9: 'LGA1151-v2', 10: 'LGA1200', 11: 'LGA1200', 12: 'LGA1700', 13: 'LGA1700', 14: 'LGA1700' };
      return byGeneration[cpu.generation] ? [byGeneration[cpu.generation]] : [];
    }
    if (cpu.family === 'ryzen' && cpu.generation) return [cpu.generation >= 7 ? 'AM5' : 'AM4'];
    return [];
  }

  interface Ranked {
    request: PartRequest;
    list: Scored[];
    /** Those that are what was asked for. */
    fits: Scored[];
    pinned: boolean;
    status: MatchStatus;
    message?: string;
  }

  function rank(request: PartRequest, parsed: ParsedMessage): Ranked {
    const pool = categoriesOf(request.kind, request.laptop).flatMap((id) => byCategory.get(id) ?? []);
    if (pool.length === 0) return { request, list: [], fits: [], pinned: false, status: 'not_listed' };
    const ids = identifying(request, pool);
    const sockets = socketsOf(request, parsed);
    const lone = !parsed.parts.some((part) => part.kind === 'processor' || part.kind === 'motherboard');
    const list = pool.map((product) => score(request, product, ids, sockets, lone));
    // A name was given: the closest name wins. Otherwise the lowest price does.
    const byName = ids.words.length > 0;
    list.sort((a, b) =>
      a.distance - b.distance || b.whole - a.whole || b.named - a.named || b.soft - a.soft || (byName || a.soft > 0 ? a.surplus - b.surplus : 0) || a.costPaise - b.costPaise || (a.product.id < b.product.id ? -1 : 1)
    );

    const best = list[0].distance;
    // 0.5 and below are harmless: a wish that cannot be checked, 1000GB for 1024GB.
    const fits = list.filter((item) => item.distance < 0.5 && item.distance - best < 0.05);
    const cpuNamed = request.kind === 'processor' && request.cpus.some((cpu) => cpu.number);
    const namedModel = cpuNamed || (byName && ids.words.some((word) => !COMMON_NAME.has(word))) || (list[0].soft > 0 && list[0].surplus <= 1);

    if (fits.length === 0) {
      const near = list[0];
      // A size up, or a faster grade, still does what was asked for.
      const harmless = near.distance < 2.6 && ids.unknown.length === 0 && !namedModel && !cpuNamed && !near.differences.some((text) => /^Not |instead of \d+(?:\.\d)?"|not (?:RTX|GTX|RX|GT|ARC|[A-Z]\d{3})|less than/i.test(text));
      if (harmless || request.flexible) {
        const missing = ids.unknown.length > 0 ? `${ids.unknown.join(' ').toUpperCase()} is not listed in your store. Closest product suggested` : 'No exact match. Closest product suggested';
        const close = list.filter((item) => item.distance - best < 0.05);
        return { request, list, fits: close, pinned: false, status: 'choose', message: `${missing}.` };
      }
      return { request, list, fits: [], pinned: false, status: 'not_listed' };
    }
    if (namedModel) {
      const top = fits[0];
      if (cpuNamed || (top.whole > 0 && !fits.some((item) => item !== top && item.whole === top.whole))) return { request, list, fits: [top], pinned: true, status: 'matched' };
      const closest = fits.filter((item) => item.named === top.named && item.soft === top.soft);
      // At most one word left out: the full name was given.
      const rivals = top.surplus <= 1 ? closest.filter((item) => item.surplus === top.surplus) : closest;
      if (rivals.length === 1) return { request, list, fits: rivals, pinned: true, status: 'matched' };
      return { request, list, fits: rivals.sort((a, b) => a.costPaise - b.costPaise), pinned: false, status: 'choose' };
    }
    return { request, list, fits, pinned: fits.length === 1, status: fits.length === 1 && request.words.length + request.brandIds.length > 0 ? 'matched' : 'choose' };
  }

  // Products alike in everything the rules look at give the same answer.
  const pairCache = new Map<string, boolean>();
  const fields = [...new Set([
    ...context.attributes.filter((a) => a.compatKey).map((a) => a.key),
    ...context.rules.flatMap((rule) => rule.constraints.flatMap((c) => [c.sourceField, c.targetField])).map((field) => field.replace(/^specs\./, '')),
  ])];
  const signature = (product: Product) =>
    `${product.categoryId}|${fields.map((field) => JSON.stringify(product.specs?.[field] ?? '')).join('|')}|${product.brandId}|${(product.compat?.compatibleBrands ?? []).join()}|${product.compat?.deviceType ?? ''}`;
  function worksWith(a: Product, b: Product): boolean {
    const key = `${signature(a)}~${signature(b)}`;
    const cached = pairCache.get(key);
    if (cached !== undefined) return cached;
    const result = evaluateProductCompatibility({
      cart: [{ product: toCompat(a), qty: 1 }],
      candidate: toCompat(b),
      categories: context.categories,
      attributes: context.attributes,
      rules: context.rules,
    });
    // An advisory ("warn") such as card length counts too when choosing for the admin.
    const ok = result.status !== 'incompatible' && !result.reasons.some((reason) => reason.severity === 'warn');
    pairCache.set(key, ok);
    return ok;
  }

  /** Picks one product per line so that the parts work together. */
  function choose(ranked: Ranked[]): Map<Ranked, Scored> {
    const picks = new Map<Ranked, Scored>();
    const open = ranked.filter((line) => line.fits.length > 0);
    const sets = new Map(open.map((line) => [line, line.fits]));
    // Drop choices that work with none of another line's choices.
    for (let changed = true, round = 0; changed && round < 5; round++) {
      changed = false;
      for (const line of open) {
        if (line.pinned) continue;
        const kept = sets.get(line)!.filter((item) =>
          open.every((other) => other === line || other.request.kind === line.request.kind || sets.get(other)!.some((option) => worksWith(option.product, item.product)))
        );
        if (kept.length > 0 && kept.length < sets.get(line)!.length) {
          sets.set(line, kept);
          changed = true;
        }
      }
    }
    // The cheapest board can need dearer memory, so these are priced together.
    const base = (['processor', 'motherboard', 'ram'] as const).map((kind) => open.filter((line) => line.request.kind === kind)).filter((found) => found.length === 1).map(([line]) => line);
    if (base.length > 1) {
      const options = base.map((line) => {
        const bySignature = new Map<string, Scored>();
        for (const item of line.pinned ? line.fits : sets.get(line)!) if (!bySignature.has(signature(item.product))) bySignature.set(signature(item.product), item);
        return [...bySignature.values()];
      });
      let lowest = Infinity;
      const walk = (at: number, taken: Scored[], cost: number) => {
        if (cost >= lowest) return;
        if (at === base.length) {
          lowest = cost;
          base.forEach((line, i) => picks.set(line, taken[i]));
          return;
        }
        for (const item of options[at]) {
          if (taken.every((other) => worksWith(other.product, item.product))) walk(at + 1, [...taken, item], cost + item.costPaise * base[at].request.qty);
        }
      };
      walk(0, [], 0);
    }
    const ORDER: PartKind[] = ['processor', 'motherboard', 'ram', 'graphics-card', 'power-supply', 'cabinet', 'cpu-cooler'];
    const place = (line: Ranked) => (line.pinned ? -10 : 0) + (ORDER.indexOf(line.request.kind) + 1 || 9);
    for (const line of [...open].sort((a, b) => place(a) - place(b))) {
      if (picks.has(line)) continue;
      const options = sets.get(line)!;
      const others = [...picks.values()];
      const pick = options.find((item) => others.every((other) => other.product.categoryId === item.product.categoryId || worksWith(other.product, item.product)));
      picks.set(line, pick ?? options[0]);
    }
    return picks;
  }

  function match(parsed: ParsedMessage): MatchResult {
    const ranked = parsed.parts.map((request) => rank(request, parsed));

    // No wattage given: enough for the graphics card, and never a tiny unit.
    const gpuLine = ranked.find((line) => line.request.kind === 'graphics-card' && line.fits.length > 0);
    for (const line of ranked) {
      if (line.request.kind !== 'power-supply' || line.request.wattage || line.pinned) continue;
      const needed = Math.max(450, gpuLine ? Math.min(...gpuLine.fits.map((item) => specNumber(item.product, 'recommendedPsuW') ?? 0)) : 0);
      const enough = line.fits.filter((item) => (specNumber(item.product, 'wattage') ?? 0) >= needed);
      if (enough.length > 0) line.fits = enough;
    }

    const picks = choose(ranked);
    const lines = ranked.map((line, index): MatchedLine => {
      const pick = picks.get(line);
      const shown = [...(pick ? [pick] : []), ...line.list.filter((item) => item !== pick && item.distance < 15)].slice(0, MAX_CANDIDATES);
      const { request } = line;
      return {
        id: `line-${index + 1}`,
        kind: request.kind,
        label: request.otherName ?? KIND_LABELS[request.kind],
        understood: describe(request, brandLabel),
        sourceText: request.sourceText,
        qty: request.qty,
        ...(request.qtyGiven ? { qtyGiven: true } : {}),
        categoryId: line.list[0]?.product.categoryId ?? categoriesOf(request.kind, request.laptop)[0],
        // The named product, but not exactly as asked: the shop should look at it.
        status: line.status === 'matched' && pick && (pick.unconfirmed.length > 0 || pick.differences.some((text) => /^CL\d/.test(text))) ? 'choose' : line.status,
        ...(pick ? { selectedId: pick.product.id } : {}),
        ...(line.message ?? messageFor(line) ? { message: line.message ?? messageFor(line) } : {}),
        candidates: shown.map(({ product, units, differences, unconfirmed }) => ({ product, units, differences, unconfirmed })),
      };
    });
    return { lines, notices: noticesFor(parsed, ranked, picks) };
  }

  function messageFor(line: Ranked): string | undefined {
    if (line.status === 'not_listed') {
      return line.list.length > 0 ? 'Not listed in your store. Pick a similar product, or add it as a new item.' : 'Not listed in your store. You can add it as a new item.';
    }
    if (/^laptop-(?:battery|screen|keyboard)$/.test(line.request.kind)) return 'Check the exact laptop model with the customer: these parts differ between similar laptops.';
    if (line.status === 'choose' && line.fits.length > 1) return `${line.fits.length} products fit. The lowest-priced one that works with the other parts is suggested.`;
    return undefined;
  }

  function noticesFor(parsed: ParsedMessage, ranked: Ranked[], picks: Map<Ranked, Scored>): string[] {
    const notices: string[] = [];
    const has = (kind: PartKind) => parsed.parts.some((part) => part.kind === kind);
    if (parsed.computers) notices.push(`The customer seems to want ${parsed.computers} computers. Quantities below are for one.`);
    if (parsed.excluded.length > 0) notices.push(`Not needed, or already owned by the customer: ${parsed.excluded.map((kind) => KIND_LABELS[kind]).join(', ')}.`);
    if (has('processor') && has('motherboard')) {
      const core: PartKind[] = ['ram', 'power-supply', 'cabinet'];
      const absent = core.filter((kind) => !has(kind) && !parsed.excluded.includes(kind) && !(kind === 'power-supply' && parsed.parts.some((part) => part.psuIncluded)));
      if (!has('ssd') && !has('hdd')) absent.push('ssd');
      if (absent.length > 0) notices.push(`Not mentioned by the customer: ${absent.map((kind) => KIND_LABELS[kind]).join(', ')}.`);
    }
    const cpu = [...picks].find(([line]) => line.request.kind === 'processor')?.[1].product;
    if (cpu && has('motherboard') && !has('graphics-card') && cpu.specs?.integratedGraphics === false) {
      notices.push(`${cpu.name.replace(/\s*\(.*/, '')} has no built-in graphics, so this PC needs a graphics card.`);
    }
    if (ranked.length === 0) notices.push('No computer parts were recognised in this message.');
    return notices;
  }

  return { match, products };
}

/** Name words shared by whole product lines; alone they single nothing out. */
const COMMON_NAME = new Set('gaming pro plus wifi elite prime oc dual max ultra rgb argb core series edition office ax'.split(' '));

export const titleCase = (id: string) => id.replace(/-/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());

function cpuGap(want: CpuRef, own: CpuRef | undefined): { by: number; text: string } {
  if (!own) return { by: 9, text: 'Model not known' };
  const other = (by: number) => ({ by, text: `${cpuLabel(own)}, not ${cpuLabel(want)}` });
  if (want.family !== own.family) return other(9);
  if (want.family === 'other') return other(9);
  if (want.number) {
    if (want.number === own.number) {
      const same = want.suffix === own.suffix;
      const tierOk = !want.tier || !own.tier || want.tier === own.tier;
      return same && tierOk ? { by: 0, text: '' } : other(2);
    }
    const tier = want.tier && own.tier ? Math.abs(want.tier - own.tier) : 0;
    const generation = Math.abs((want.generation ?? 0) - (own.generation ?? 0));
    const step = own.number ? Math.abs(Number(want.number.slice(-3)) - Number(own.number.slice(-3))) / 1000 : 0.5;
    return other(3 + tier + generation * 0.5 + step);
  }
  if (want.tier && want.tier !== own.tier) return other(4 + Math.abs(want.tier - (own.tier ?? 0)));
  if (want.generation && want.generation !== own.generation) return other(3 + Math.abs(want.generation - (own.generation ?? 0)) * 0.5);
  return { by: 0, text: '' };
}

function describe(request: PartRequest, brandLabel: (id: string) => string): string {
  const bits: (string | number | undefined | false)[] = [
    ...request.brandIds.filter((id) => !(request.kind === 'processor' || (request.kind === 'graphics-card' && id === 'nvidia'))).map(brandLabel),
    ...(request.kind === 'processor' ? request.cpus.map(cpuLabel) : []),
    request.gpus.map((gpu) => gpu.toUpperCase().replace(' TI', ' Ti').replace('SUPER', 'Super')).join(' / '),
    request.chipsets.join(' / '),
    request.capacityGb && sizeText(request.capacityGb),
    request.modules && `${request.modules} stick${request.modules === 1 ? '' : 's'}`,
    request.ddr,
    request.speedMin && `${request.speedMin}${request.speedMax !== request.speedMin ? `-${request.speedMax}` : ''}MHz`,
    request.casLatency && `CL${request.casLatency}`,
    request.storage && (request.storage === 'nvme' ? 'NVMe' : 'SATA'),
    request.pcieGen && `PCIe ${request.pcieGen}.0`,
    request.wattage && `${request.wattage}W`,
    request.efficiency ? `80+ ${titleCase(request.efficiency)}` : request.certified && '80+ certified',
    request.sizeIn && `${request.sizeIn}"`,
    request.resolution,
    request.hz && `${request.hz}Hz`,
    request.radiatorMm && `${request.radiatorMm}mm`,
    request.va && `${request.va}VA`,
    ...request.sockets,
    request.boardSize,
    request.wifi && 'Wi-Fi',
    request.combo && 'combo',
    request.connection,
    request.psuIncluded && 'with SMPS',
    request.words.filter((word) => !request.chipsets.some((chipset) => word === chipset.toLowerCase())).join(' ').toUpperCase(),
    ...request.wishes,
  ];
  return bits.filter(Boolean).join(' · ');
}
