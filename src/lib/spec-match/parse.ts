/**
 * Reads a customer's message and works out which parts they asked for.
 *
 * Fixed rules only. Each line is cut into pieces, every piece is searched for
 * things that mean something ("16gb", "b650m", "smps", "corsair"), and those are
 * gathered into one request per part. Text that means nothing to the rules is
 * returned in `ignored`, so the admin can see what was left out.
 */
import { cleanMessage, cleanText } from './normalize';
import { cpuFromNumber, fitsVideoMemory, gpuFromNumber, readChipsets, readCpus, readGpus, type CpuRef, type GpuChip } from './models';
import { canon, FILLER, KIND_WORDS, nameWords, OTHER_LABELS, SUB_BRANDS, WISHES, type PartKind, type Vocabulary } from './vocabulary';

export interface PartRequest {
  kind: PartKind;
  /** What it is, for things the shop has no category for. */
  otherName?: string;
  /** The customer's own words. */
  sourceText: string;
  qty: number;
  /** The customer wrote the quantity, even if it is 1. */
  qtyGiven?: boolean;
  laptop: boolean;
  brandIds: string[];
  cpus: CpuRef[];
  gpus: GpuChip[];
  chipsets: string[];
  sockets: string[];
  ddr?: 'DDR3' | 'DDR4' | 'DDR5';
  /** Total for RAM, video memory for a graphics card. */
  capacityGb?: number;
  modules?: number;
  speedMin?: number;
  /** Memory timing: 36 for "CL36". */
  casLatency?: number;
  speedMax?: number;
  storage?: 'nvme' | 'sata';
  /** 2.5 or 3.5 inch drive. */
  bay?: number;
  pcieGen?: number;
  wattage?: number;
  certified?: boolean;
  efficiency?: 'bronze' | 'silver' | 'gold' | 'platinum' | 'titanium';
  sizeIn?: number;
  resolution?: string;
  hz?: number;
  radiatorMm?: number;
  va?: number;
  rpm?: number;
  boardSize?: string;
  wifi?: boolean;
  psuIncluded?: boolean;
  combo?: boolean;
  connection?: 'wired' | 'wireless' | 'bluetooth';
  /** Name words that may identify a product, in the order written. */
  words: string[];
  /** Everything written about the part, to tell close names apart. */
  allWords: string[];
  wishes: string[];
  /** The customer accepts something similar. */
  flexible: boolean;
}

export interface ParsedMessage {
  parts: PartRequest[];
  /** Parts the customer said they do not want. */
  excluded: PartKind[];
  /** Lines nothing was recognised in. */
  ignored: string[];
  budgetPaise?: number;
  /** "5 PCs with this configuration" */
  computers?: number;
}

type ValueKey =
  | 'capacity' | 'kit' | 'ddr' | 'speed' | 'watt' | 'efficiency' | 'certified' | 'inch' | 'hz' | 'resolution' | 'cpugen'
  | 'pcie' | 'socket' | 'mm' | 'va' | 'rpm' | 'boardsize' | 'wifi' | 'connection' | 'sata' | 'bay' | 'ignore' | 'number' | 'forcpu';

interface Atom {
  start: number;
  end: number;
  text: string;
  type: 'label' | 'model' | 'value' | 'brand' | 'word' | 'qty';
  kind?: PartKind;
  key?: ValueKey;
  /** Weak models come from catalogue words; a real label beats them. */
  weak?: boolean;
  other?: string;
  cpu?: CpuRef;
  gpu?: GpuChip;
  chipset?: { chipset: string; boardSize?: string; word: string };
  brandId?: string;
  n?: number;
  n2?: number;
  s?: string;
}

const RAM_SIZES = [2, 4, 8, 12, 16, 24, 32, 48, 64, 96, 128, 192, 256];
const RAM_SPEEDS = [1333, 1600, 2133, 2400, 2666, 2933, 3000, 3200, 3600, 4000, 4800, 5200, 5600, 6000, 6200, 6400, 6800, 7200, 8000];
const SCREEN_HZ = [60, 75, 100, 120, 144, 165, 170, 180, 200, 240, 280, 300, 360, 480, 500, 540];
const RADIATORS = [92, 120, 140, 240, 280, 360, 420];

type ValuePattern = [RegExp, ValueKey, ((m: RegExpExecArray) => Partial<Atom> | null)?];
const VALUE_PATTERNS: ValuePattern[] = [
  // Things that must not be read as parts
  [/\b(?:with\s+)?(?:integrated|inbuilt|onboard|in-built|on-board|intel\s+(?:u?hd|iris)|u?hd|iris|vega|radeon|amd\s+radeon)\s*\d*\s*graphics?\b(?!\s*card)|\bigpu\b|\b(?:u?hd|iris|vega)\s*graphics?\s*\d*/g, 'ignore'],
  [/\b(?:with|incl\w*)\s+(?:stock\s+|box\s+|the\s+)?(?:cooler|fan|heat\s?sink)\b(?=\s*(?:$|included|in box))/g, 'ignore'],
  [/\b(?:\d\s?x?\s*)?m\.2\s*slots?\b|\b\d\s*(?:ram|dimm|memory)\s*slots?\b/g, 'ignore'],
  [/\b\d{3,5}\s*mb\s*(?:ps|\/\s*s)\b|\b\d+(?:\.\d+)?\s*ghz\b|\b\d+\s*mb\s*cache\b|\b\d+\s*mb\b/g, 'ignore'],
  [/\b(?:\d{1,2}|dual|quad|hexa|octa)\s*-?\s*(?:cores?|threads?)\b|\b\d{1,2}c\s*\/?\s*\d{1,2}t\b|\b\d{1,2}[ct]\b/g, 'ignore'],
  [/\bgddr\s?\d?x?\b|\bvram\b|\b(?:128|192|256)\s?-?bit\b/g, 'ignore'],
  // "16x2gb" is two sticks of 16GB, not sixteen of 2GB.
  [/\b(4|8|16|24|32|48|64)\s*x\s*([124])gb\b/g, 'kit', (m) => (Number(m[1]) > Number(m[2]) ? { n: Number(m[2]), n2: Number(m[1]) } : null)],
  // Memory kits: "2x8gb", "8gbx2", "8gb+8gb", "8+8gb"
  [/\b(\d)\s*x\s*(\d{1,3}|\d(?:\.\d)?)(gb|tb)\b/g, 'kit', (m) => ({ n: Number(m[1]), n2: Number(m[2]) * (m[3] === 'tb' ? 1000 : 1) })],
  [/\b(\d{1,3})(gb|tb)\s*x\s*(\d)\b(?!\d|\s*(?:gb|tb))/g, 'kit', (m) => ({ n: Number(m[3]), n2: Number(m[1]) * (m[2] === 'tb' ? 1000 : 1) })],
  [/\b(\d{1,2})(?:gb)?\s*\+\s*(\d{1,2})gb\b/g, 'kit', (m) => (m[1] === m[2] ? { n: 2, n2: Number(m[1]) } : null)],
  [/(?<=gb\s*(?:ram\s*|ddr\d\s*|kit\s*)*)\b(\d{1,2})\s*x\s*(\d{1,2})\b/g, 'kit', (m) => ({ n: Math.min(Number(m[1]), Number(m[2])), n2: Math.max(Number(m[1]), Number(m[2])) })],
  // "ram 16x2" without a unit
  [/\b(4|8|16|24|32|48|64)\s*x\s*([124])\b|\b([124])\s*x\s*(8|16|24|32|48|64)\b/g, 'kit', (m) => ({ n: Number(m[2] ?? m[3]), n2: Number(m[1] ?? m[4]) })],
  [/\b(\d+(?:\.\d+)?)tb\b/g, 'capacity', (m) => ({ n: Math.round(Number(m[1]) * 1000) })],
  [/\b(\d{1,4})gb\b/g, 'capacity', (m) => ({ n: Number(m[1]) })],
  [/\bddr\s?([2345])l?\b/g, 'ddr', (m) => ({ s: `DDR${m[1]}` })],
  [/\b(\d{4})-(\d{4,5})mhz\b/g, 'speed', (m) => ({ n: Number(m[1]), n2: Number(m[2]) })],
  [/\b(\d{3,5})mhz\b/g, 'speed', (m) => ({ n: Number(m[1]), n2: Number(m[1]) })],
  [/\bcl\s?-?\s?\d{2}\b/g, 'ignore'],
  [/\b(\d{2,4})w\b/g, 'watt', (m) => ({ n: Number(m[1]) })],
  [/\b(?:80plus\s*)?(bronze|silver|gold|platinum|titanium)\b(?:\s*(?:certified|rated|efficiency))?/g, 'efficiency', (m) => ({ s: m[1] })],
  [/\b80plus\b(?:\s*(?:white|standard|certified|rated))?/g, 'certified'],
  [/\b(2\.5|3\.5)inch\b/g, 'bay', (m) => ({ n: Number(m[1]) })],
  [/\b(\d{2}(?:\.\d{1,2})?)inch\b/g, 'inch', (m) => ({ n: Number(m[1]) })],
  [/\b(\d{2,3})hz\b/g, 'hz', (m) => ({ n: Number(m[1]) })],
  [/\b(?:4k|uhd|2160p|3840\s*x\s*2160)\b(?:\s*uhd)?/g, 'resolution', () => ({ s: '3840x2160' })],
  [/\b(?:2k|w?qhd|1440p|2560\s*x\s*1440)\b/g, 'resolution', () => ({ s: '2560x1440' })],
  [/\b(?:full\s*hd|fhd|1080p|1920\s*x\s*1080)\b/g, 'resolution', () => ({ s: 'FHD' })],
  [/\bpcie\s*(?:gen\s*)?([345])(?:\.0)?(?:\s*x\s*\d{1,2})?\b|\bgen\s*([345])(?:\.0)?(?:\s*x\s*4)?\b|\b([345])thgen\b(?=\s*(?:nvme|ssd|m\.2))|(?<=(?:nvme|ssd|m\.2)\s*)\b([345])thgen\b/g, 'pcie', (m) => ({ n: Number(m[1] ?? m[2] ?? m[3] ?? m[4]) })],
  [/\bpcie\b/g, 'ignore'],
  [/\b(\d{1,2})thgen\b|\bgen(\d{1,2})\b/g, 'cpugen', (m) => ({ n: Number(m[1] ?? m[2]) })],
  [/\b(?:lga\s*-?\s*)(1851|1700|1200|1151|1150|1155|1156|2066|2011)(?:\s*-?\s*v2)?\b(?:\s*socket)?|\b(1851|1700|1200|1151|1150|1155|1156)\s*(?:socket|pin)\b|\bsocket\s*(1851|1700|1200|1151|1150|1155|1156)\b/g, 'socket', (m) => ({ s: `LGA${m[1] ?? m[2] ?? m[3]}` })],
  [/\b(am[345]\+?)(?=\s|$)(?:\s*socket)?/g, 'socket', (m) => ({ s: m[1].toUpperCase() })],
  [/\b(\d{2,3})mm\b/g, 'mm', (m) => ({ n: Number(m[1]) })],
  [/\b(\d{3,4})va\b/g, 'va', (m) => ({ n: Number(m[1]) })],
  [/\b(\d(?:\.\d)?)\s*kva\b/g, 'va', (m) => ({ n: Number(m[1]) * 1000 })],
  [/\b(5400|5900|7200|10000)\s*rpm\b/g, 'rpm', (m) => ({ n: Number(m[1]) })],
  [/\b(?:micro\s*-?\s*atx|m-?\s?atx|matx)\b/g, 'boardsize', () => ({ s: 'mATX' })],
  [/\b(?:mini\s*-?\s*)?itx\b/g, 'boardsize', () => ({ s: 'Mini-ITX' })],
  [/\be-?atx\b/g, 'boardsize', () => ({ s: 'E-ATX' })],
  [/\batx\b/g, 'boardsize', () => ({ s: 'ATX' })],
  [/\bwi\s?-?\s?fi\s?-?(?:\d[ex]?)?\b/g, 'wifi'],
  [/\bwireless\b|\bcordless\b|\bwire\s?less\b/g, 'connection', () => ({ s: 'wireless' })],
  [/\bbluetooth\b/g, 'connection', () => ({ s: 'bluetooth' })],
  [/\bwired\b|\bwith\s*wire\b/g, 'connection', () => ({ s: 'wired' })],
  [/\bsata\b/g, 'sata'],
];

const QTY_PATTERNS: RegExp[] = [
  /\bqty\s*[:=-]?\s*(\d{1,3})\b/g,
  /\b(\d{1,3})\s*(?:nos?|pcs?|pieces?|units?|qty|quantity|sticks?|nag|nang|pis)\b\.?/g,
  /(?<=^|\s)x\s?(\d{1,2})(?=\s*$)/g,
  /^\s*(\d{1,2})\s*x\s+(?=[a-z])/g,
  /^\s*(\d{1,2})\s+(?=[a-z])(?!x\s*\d)/g,
];

function scan(text: string, vocabulary: Vocabulary, laptopLine: boolean): Atom[] {
  const taken = new Uint8Array(text.length);
  const atoms: Atom[] = [];
  const claim = (start: number, end: number, atom: Omit<Atom, 'start' | 'end' | 'text'>) => {
    for (let i = start; i < end; i++) if (taken[i]) return;
    taken.fill(1, start, end);
    atoms.push({ start, end, text: text.slice(start, end), ...atom });
  };
  const each = (pattern: RegExp, found: (match: RegExpExecArray) => void) => {
    for (const match of text.matchAll(pattern)) if (match[0].trim()) found(match as RegExpExecArray);
  };

  // Brands of more than one word come first: "cooler master" is not a cooler.
  for (const [written, id] of vocabulary.brands) {
    if (!/[\s.-]/.test(written)) continue;
    for (let at = text.indexOf(written); at >= 0; at = text.indexOf(written, at + 1)) {
      const edge = (i: number) => i < 0 || i >= text.length || !/[a-z0-9]/.test(text[i]);
      if (edge(at - 1) && edge(at + written.length)) claim(at, at + written.length, { type: 'brand', brandId: id });
    }
  }
  for (const [pattern, name] of OTHER_LABELS) each(pattern, (m) => claim(m.index, m.index + m[0].length, { type: 'label', kind: 'other', other: name }));
  each(VALUE_PATTERNS[0][0], (m) => claim(m.index, m.index + m[0].length, { type: 'value', key: 'ignore' }));
  for (const { start, end, value } of readGpus(text)) claim(start, end, { type: 'model', kind: 'graphics-card', gpu: value });
  for (const { start, end, value } of readCpus(text)) claim(start, end, { type: 'model', kind: 'processor', cpu: value });
  for (const { start, end, value } of readChipsets(text)) claim(start, end, { type: 'model', kind: 'motherboard', chipset: value });
  for (const [pattern, key] of VALUE_PATTERNS) {
    if (key !== 'ignore') break;
    each(pattern, (m) => claim(m.index, m.index + m[0].length, { type: 'value', key }));
  }
  for (const pattern of QTY_PATTERNS) each(pattern, (m) => {
    const at = m.index + m[0].indexOf(m[1]);
    claim(m.index, Math.max(at + m[1].length, m.index + m[0].trimEnd().length), { type: 'qty', n: Number(m[1]) });
  });
  for (const [pattern, key, read] of VALUE_PATTERNS) {
    each(pattern, (m) => {
      const more = read ? read(m) : {};
      if (more) claim(m.index, m.index + m[0].length, { type: 'value', key, ...more });
    });
  }
  for (const [pattern, kind] of KIND_WORDS) {
    each(pattern, (m) => {
      const laptopKind: Partial<Record<PartKind, PartKind>> = { monitor: 'laptop-screen', keyboard: 'laptop-keyboard' };
      // "laptop hp 15s keyboard": the maker and model in between stay readable.
      const from = kind.startsWith('laptop-') && /\S\s+\S+\s+\S/.test(m[0]) ? m[0].lastIndexOf(' ') + 1 : 0;
      claim(m.index + from, m.index + m[0].length, {
        type: 'label',
        kind: (laptopLine && laptopKind[kind]) || kind,
        ...(kind === 'ssd' && /nvme|m\.2/.test(m[0]) ? { s: 'nvme' } : {}),
      });
    });
  }
  // What is left: brands of one word, names from the catalogue, bare numbers.
  each(/[a-z0-9][a-z0-9.+'/-]*/g, (m) => {
    const word = m[0].replace(/[.'/-]+$/, '');
    const start = m.index;
    const end = start + word.length;
    if (!word) return;
    if (/^\d{1,5}$/.test(word)) return claim(start, end, { type: 'value', key: 'number', n: Number(word) });
    const brandId = vocabulary.brands.get(word);
    if (brandId) return claim(start, end, { type: 'brand', brandId });
    const known = FILLER.has(word) ? undefined : vocabulary.modelKinds.get(canon(word));
    const hasDigitAndLetter = /\d/.test(word) && /[a-z]/.test(word);
    claim(start, end, known && hasDigitAndLetter ? { type: 'model', kind: known, weak: true } : { type: 'word' });
  });
  return atoms.sort((a, b) => a.start - b.start);
}

/** Whether a value can belong to a kind of part, and is not already set there. */
function accepts(kind: PartKind, atom: Atom, held: Atom[]): boolean {
  const key = resolveKey(kind, atom, held);
  if (!key) return false;
  if (key === 'ignore' || key === 'connection' || key === 'wifi') return true;
  if (key === 'capacity' && kind === 'ram' && held.some((a) => a.key === 'kit')) return false;
  return !held.some((other) => other.type === 'value' && resolveKey(kind, other, held.filter((a) => a !== other)) === key);
}

const VALUE_KINDS: Record<Exclude<ValueKey, 'number' | 'ignore' | 'capacity' | 'kit'>, PartKind[]> = {
  ddr: ['ram', 'motherboard'],
  speed: ['ram'],
  watt: ['power-supply', 'laptop-charger'],
  efficiency: ['power-supply'],
  certified: ['power-supply'],
  inch: ['monitor', 'laptop-screen'],
  hz: ['monitor', 'laptop-screen'],
  resolution: ['monitor', 'laptop-screen', 'webcam'],
  cpugen: ['processor', 'motherboard'],
  pcie: ['ssd', 'motherboard', 'power-supply'],
  socket: ['processor', 'motherboard', 'cpu-cooler'],
  mm: ['cpu-cooler', 'cabinet-fan'],
  va: ['ups'],
  rpm: ['hdd', 'cabinet-fan'],
  boardsize: ['motherboard', 'cabinet', 'power-supply'],
  wifi: ['motherboard'],
  connection: ['keyboard', 'usb-mouse', 'webcam', 'monitor'],
  sata: ['ssd', 'hdd'],
  bay: ['ssd', 'hdd'],
  forcpu: ['motherboard', 'cpu-cooler', 'ram'],
};

function resolveKey(kind: PartKind, atom: Atom, held: Atom[]): ValueKey | undefined {
  const n = atom.n ?? 0;
  const capacityFits = (gb: number) => {
    if (kind === 'ram') return RAM_SIZES.includes(gb);
    if (kind === 'ssd') return gb >= 120;
    if (kind === 'hdd' || kind === 'external-drive') return gb >= 250;
    if (kind === 'other') return true;
    if (kind !== 'graphics-card') return false;
    const chip = held.find((a) => a.gpu)?.gpu;
    return chip ? fitsVideoMemory(chip, gb) : gb <= 48;
  };
  switch (atom.key) {
    case 'ignore':
      return 'ignore';
    case 'capacity':
      return capacityFits(n) ? 'capacity' : undefined;
    case 'kit':
      return kind === 'ram' ? 'kit' : (kind === 'ssd' || kind === 'hdd') && (atom.n2 ?? 0) >= 120 ? 'capacity' : undefined;
    case 'number': {
      if (kind === 'ram') return RAM_SPEEDS.includes(n) ? 'speed' : RAM_SIZES.includes(n) && n >= 4 ? 'capacity' : undefined;
      if (kind === 'ssd') return [120, 128, 240, 250, 256, 480, 500, 512, 960, 1000, 1024, 2000, 2048].includes(n) ? 'capacity' : undefined;
      if (kind === 'hdd') return [250, 320, 500, 1000, 2000, 4000].includes(n) ? 'capacity' : undefined;
      if (kind === 'power-supply') return n >= 300 && n <= 1600 && n % 50 === 0 ? 'watt' : undefined;
      if (kind === 'monitor') return SCREEN_HZ.includes(n) ? 'hz' : n >= 15 && n <= 57 ? 'inch' : undefined;
      if (kind === 'laptop-charger') return n >= 30 && n <= 330 ? 'watt' : undefined;
      if (kind === 'laptop-screen') return n >= 11 && n <= 18 ? 'inch' : undefined;
      if (kind === 'cpu-cooler' || kind === 'cabinet-fan') return RADIATORS.includes(n) ? 'mm' : undefined;
      if (kind === 'graphics-card') return !held.some((a) => a.gpu) && gpuFromNumber(String(n)) ? 'number' : undefined;
      if (kind === 'processor') return !held.some((a) => a.cpu?.number) && (cpuFromNumber(String(n), false) || cpuFromNumber(String(n), true)) ? 'number' : undefined;
      if (kind === 'ups') return n >= 500 && n <= 3000 ? 'va' : undefined;
      return undefined;
    }
    case undefined:
      return undefined;
    default:
      return VALUE_KINDS[atom.key].includes(kind) ? atom.key : undefined;
  }
}

/** The part a value means when no part is named: "i5 12400, 16gb, 512gb". */
function kindFromValue(atom: Atom, laptop: boolean): PartKind | undefined {
  const n = atom.n ?? 0;
  switch (atom.key) {
    case 'ddr':
    case 'speed':
      return 'ram';
    case 'kit':
      return (atom.n2 ?? 0) >= 120 ? 'ssd' : 'ram';
    case 'capacity':
      return RAM_SIZES.includes(n) && n <= 96 && n >= 4 ? 'ram' : n >= 120 ? 'ssd' : undefined;
    case 'watt':
      return n >= 300 ? 'power-supply' : laptop ? 'laptop-charger' : undefined;
    case 'efficiency':
      return /80plus/.test(atom.text) ? 'power-supply' : undefined;
    case 'certified':
      return 'power-supply';
    case 'inch':
      return laptop ? 'laptop-screen' : n >= 17 ? 'monitor' : undefined;
    case 'hz':
      return 'monitor';
    case 'va':
      return 'ups';
    case 'pcie':
      return 'ssd';
    case 'cpugen':
      return n >= 8 && n <= 14 ? 'processor' : undefined;
    default:
      return undefined;
  }
}

interface Draft {
  kind: PartKind;
  atoms: Atom[];
  lines: Set<number>;
  excluded?: boolean;
  alternatives?: boolean;
}

const isStrong = (atom: Atom) => atom.type === 'label' || atom.type === 'model';
const hasContent = (draft: Draft) =>
  draft.atoms.some((a) => a.type === 'model' || a.type === 'brand' || (a.type === 'value' && a.key !== 'ignore') || (a.type === 'word' && !FILLER.has(a.text)));

/** Divides a piece that names several parts without a comma between them. */
function group(atoms: Atom[], vocabulary: Vocabulary): { groups: { kind: PartKind; atoms: Atom[] }[]; loose: Atom[] } {
  // "keyboard and mouse combo" is one product.
  if (atoms.some((a) => a.text === 'combo' || a.text === 'set') && atoms.some((a) => a.kind === 'keyboard')) {
    for (const atom of atoms) if (atom.kind === 'usb-mouse' && atom.type === 'label') Object.assign(atom, { type: 'word', kind: undefined, text: 'combo' });
  }
  const strong = atoms.filter(isStrong);
  const sections: { kind: PartKind; strong: Atom[]; atoms: Atom[] }[] = [];
  strong.forEach((atom) => {
    const last = sections[sections.length - 1];
    const before = last?.strong[last.strong.length - 1];
    const touching = before && !atoms.some((a) => a.start >= before.end && a.end <= atom.start && a.type !== 'word');
    const together = last && (
      last.kind === atom.kind ||
      // A catalogue word gives way to a plain name for the part.
      (touching && (atom.weak || (before.weak && last.strong.every((a) => a.weak)))) ||
      // "ssd hard disk", "cpu cabinet"
      (touching && atom.type === 'label' && before.type === 'label' &&
        ((last.kind === 'ssd' && atom.kind === 'hdd') || (last.kind === 'processor' && atom.kind === 'cabinet')))
    );
    if (last && together) {
      if (before!.weak && !atom.weak) last.kind = atom.kind!;
      if (last.kind === 'processor' && atom.kind === 'cabinet') last.kind = 'cabinet';
      last.strong.push(atom);
      last.atoms.push(atom);
    } else sections.push({ kind: atom.kind!, strong: [atom], atoms: [atom] });
  });
  if (sections.length === 0) return { groups: [], loose: atoms };

  const loose: Atom[] = [];
  const lastSection = sections[sections.length - 1];
  const lastEnd = lastSection.strong[lastSection.strong.length - 1].end;
  const first = atoms.find((a) => a.type !== 'qty' && !(a.type === 'word' && FILLER.has(a.text)));
  // "ram 16gb ssd 512gb" names the part first; "16gb ram 512gb ssd" last.
  const nameFirst = first?.type === 'label' && (sections.length === 1 || atoms.some((a) => a.start >= lastEnd && a.type === 'value' && accepts(lastSection.kind, a, lastSection.atoms)));

  const rest = atoms.filter((a) => !isStrong(a));
  const onlySizeAndGpu = rest.filter((a) => a.type === 'value').length === 1;
  const takes = (section: (typeof sections)[number], atom: Atom, fromLeft: boolean) => {
    if (atom.type !== 'value') return true;
    // "z790 32gb ddr5 1tb gen4": these describe the size before them, not the board.
    const beside = atoms[atoms.indexOf(atom) - 1];
    if (section.kind === 'motherboard' && ['ddr', 'pcie'].includes(atom.key!) && beside && ['capacity', 'kit'].includes(beside.key!)) return false;
    // "16gb no graphics card"
    if (fromLeft && atoms.some((a) => a.start > atom.start && a.end <= section.strong[0].start && /^(?:no|not|without|except)$/.test(a.text))) return false;
    // "16gb rtx 3050" after other parts: that is the RAM, not the card's memory.
    if (fromLeft && section.kind === 'graphics-card' && atom.key === 'capacity' && section.strong[0].gpu && !(onlySizeAndGpu && sections.length === 1)) return false;
    return accepts(section.kind, atom, section.atoms);
  };
  // Values are shared out from the side their name stands on.
  const ordered = nameFirst ? rest : [...rest].reverse();
  for (const atom of ordered) {
    let left = -1;
    sections.forEach((s, i) => { if (s.strong[0].start < atom.start) left = i; });
    const leftSection = sections[left];
    const inside = leftSection && leftSection.strong[leftSection.strong.length - 1].end > atom.start;
    const rightSection = inside ? undefined : sections[left + 1];
    if (inside) {
      (takes(leftSection, atom, false) ? leftSection.atoms : loose).push(atom);
      continue;
    }
    const okLeft = leftSection && takes(leftSection, atom, false);
    const okRight = rightSection && takes(rightSection, atom, true);
    let target = okLeft && okRight ? undefined : okLeft ? leftSection : okRight ? rightSection : null;
    if (target === undefined) {
      if (atom.type === 'brand') {
        const kinds = vocabulary.brandKinds.get(atom.brandId!);
        const sellsLeft = kinds?.has(leftSection!.kind) ?? false;
        const sellsRight = kinds?.has(rightSection!.kind) ?? false;
        const beforeModel = atoms[atoms.indexOf(atom) + 1]?.type === 'model';
        target = sellsLeft !== sellsRight ? (sellsLeft ? leftSection : rightSection) : nameFirst && !beforeModel ? leftSection : rightSection;
      } else if (atom.type === 'word') {
        // Words follow the name they belong to until something new starts.
        const between = atoms.slice(atoms.indexOf(leftSection!.strong[leftSection!.strong.length - 1]) + 1, atoms.indexOf(atom));
        target = nameFirst || between.every((a) => a.type === 'word') ? leftSection : rightSection;
      } else target = nameFirst ? leftSection : rightSection;
    }
    (target ? target.atoms : loose).push(atom);
  }
  return {
    groups: sections.map((s) => ({ kind: s.kind, atoms: s.atoms.sort((a, b) => a.start - b.start) })),
    loose: loose.sort((a, b) => a.start - b.start),
  };
}

const NOT_BEFORE = /\b(?:my|existing|current|no need (?:of|for)|not (?:need|require|want)(?:ed)?|do ?n[o']?t (?:need|want)|no|except|excluding|already have|have already|have|without)\s+(?:an?\s+|any\s+|the\s+|my\s+|old\s+)*$/;
const NOT_AFTER = /^\s*(?:is\s+|are\s+)?(?:not\s+(?:needed|required|necessary)|nahi|nai\b|nathi|already\b|no need|na joie|excluded|none\b|nil\b|n\/?a\b)/;

interface Piece {
  text: string;
  /** The word that joined it to the piece before: ",", "with", "or"... */
  joiner: string;
}

function split(text: string): Piece[] {
  // "i5/16gb/512gb": slashes are separators when there are several of them.
  const slashed = text.replace(/\S+/g, (word) => ((word.match(/\//g)?.length ?? 0) >= 2 && !/^\d+c/.test(word) ? word.replace(/\//g, ' , ') : word));
  const pieces: Piece[] = [];
  const separator = /\s*[,;|]+\s*|\s+\/\s+|\s*\+\s*|\s+&\s*|\s+(?:and|aur|ane|with|or|plus)\s+|\.\s+(?=[a-z])/g;
  let from = 0;
  let joiner = '';
  for (const match of slashed.matchAll(separator)) {
    const before = slashed.slice(0, match.index);
    const after = slashed.slice(match.index + match[0].length);
    // Joined names stay whole: "keyboard and mouse combo", "case and fans", "ultra 5 250k plus"
    if (/\b(?:keyboard|kb|key board)$/.test(before) && /^mouse\b/.test(after)) continue;
    if (/\b(?:case|cabinet|chassis)$/.test(before) && /^(?:\d\s*)?(?:a?rgb\s*)?fans?\b/.test(after)) continue;
    if (match[0].trim() === 'plus' && (/(?:\d[a-z]*|80|gen\d|exceria|p3|evo|gaming|prime|pro)$/.test(before) || /^(?:wi-?fi|max|oc|v\d)/.test(after))) continue;
    // "8gb+8gb", "8+8gb": one kit
    if (match[0].trim() === '+' && /\b(\d{1,2})(?:gb)?\s*\+\s*\1gb/.test(slashed.slice(Math.max(0, match.index - 5), match.index + match[0].length + 5))) continue;
    if (match[0] === '+' && /\bam[345]$/.test(before)) continue;
    pieces.push({ text: slashed.slice(from, match.index), joiner });
    joiner = match[0].trim() || ',';
    from = match.index + match[0].length;
  }
  pieces.push({ text: slashed.slice(from), joiner });
  return pieces.filter((piece) => piece.text.trim());
}

/** Letters changed, added, dropped or swapped to get from one word to the other. */
function editDistance(a: string, b: string, limit: number): number {
  if (Math.abs(a.length - b.length) > limit) return limit + 1;
  let twoBack: number[] = [];
  let previous = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const current = [i];
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      current[j] = Math.min(previous[j] + 1, current[j - 1] + 1, previous[j - 1] + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) current[j] = Math.min(current[j], twoBack[j - 2] + 1);
    }
    twoBack = previous;
    previous = current;
  }
  return previous[b.length];
}

const SPELLING_TARGETS =
  'power supply processor motherboard graphics cabinet monitor keyboard mouse memory cooler speaker printer battery charger adapter webcam harddisk headphone windows wireless mechanical liquid external bronze'.split(' ');
const FIXED_SPELLINGS: Record<string, string> = {
  grafic: 'graphics', grafics: 'graphics', grafix: 'graphics', grafik: 'graphics', graphix: 'graphics', bord: 'board', borad: 'board',
  suply: 'supply', supplay: 'supply', suplly: 'supply', mothrbord: 'motherboard', keybord: 'keyboard', kibord: 'keyboard', maus: 'mouse', mous: 'mouse', moush: 'mouse',
  proc: 'processor', processer: 'processor', prosessor: 'processor', gygabyte: 'gigabyte', gigabite: 'gigabyte', smp: 'smps', spms: 'smps', smsp: 'smps',
  cabin: 'cabinet', cabinate: 'cabinet', desplay: 'display', disply: 'display', hardisk: 'harddisk', hardisc: 'harddisk', intell: 'intel', rem: 'ram',
};
/** Real words close to a part or brand name. */
const LEAVE_ALONE = new Set(
  ('house moose artist power tower lower other mother model memories process processing graph graphs display boards monitors master cooling color colour colors house course coarse ' +
   'printed print charge charged change changes battle razor dealer deal until intern winter window external internal mechanic liquid extra legend samson kingdom phantom spectrum ' +
   'spectra cobra viper hyper tomahawk strix prime gaming').split(' ')
);

function makeSpeller(vocabulary: Vocabulary): (text: string) => string {
  const targets = new Set(SPELLING_TARGETS);
  for (const word of vocabulary.brands.keys()) if (/^[a-z]{5,}$/.test(word)) targets.add(word);
  const known = (word: string) => FILLER.has(word) || LEAVE_ALONE.has(word) || targets.has(word) || vocabulary.modelKinds.has(word) || vocabulary.brands.has(word);
  const list = [...targets];
  // "kingst0n", "c0rsair": digits a picture reader put into a word.
  const letters = (text: string) => text.replace(/\b[a-z015]{5,}\b/g, (word) => {
    if (!/[015]/.test(word) || !/[a-z]{3}/.test(word)) return word;
    const fixed = [word.replace(/0/g, 'o').replace(/5/g, 's').replace(/1/g, 'l'), word.replace(/0/g, 'o').replace(/5/g, 's').replace(/1/g, 'i')];
    return fixed.find((option) => targets.has(option) || KIND_WORDS.some(([pattern]) => option.replace(pattern, '') === '')) ?? word;
  });
  return (text) =>
    letters(text).replace(/[a-z]{3,}/g, (word, at: number, whole: string) => {
      if (/[0-9]/.test(whole[at - 1] ?? '') || /[0-9]/.test(whole[at + word.length] ?? '')) return word;
      if (FIXED_SPELLINGS[word]) return FIXED_SPELLINGS[word];
      if (word.length < 5 || known(word) || known(word.replace(/s$/, ''))) return word;
      const limit = word.length >= 8 ? 2 : 1;
      let best = limit + 1;
      let picks: string[] = [];
      for (const target of list) {
        const distance = editDistance(word, target, limit);
        if (distance < best) [best, picks] = [distance, [target]];
        else if (distance === best && distance <= limit) picks.push(target);
      }
      return picks.length === 1 ? picks[0] : word;
    });
}

const COMPUTERS = /\b(\d{1,3})\s*(?:nos?\.?\s*|pcs\s+)?(?:new\s+|gaming\s+|office\s+|same\s+)*(?:pcs?|computers?|desktops?|systems?|cpus?|sets?)\b(?:\s+(?:of|with|for|required|chahiye|joiye|config\w*|setup|ka|ke|na)|\s*$|(?=\s+(?:i[3579]|core|intel|amd|ryzen)\b))/;

export function parseMessage(raw: string, vocabulary: Vocabulary): ParsedMessage {
  const message = cleanMessage(raw);
  const fixSpelling = makeSpeller(vocabulary);
  const drafts: Draft[] = [];
  const used = new Set<number>();
  const qtyHints = new Map<number, number>();
  let computers: number | undefined;

  message.lines.forEach((line, index) => {
    // A second clean-up after the spelling: "grafic crad" only then has units and names.
    let text = fixSpelling(line.text).replace(/\bcrad\b/g, 'card').replace(/\bmother board\b/g, 'motherboard');
    if (line.qtyHint) qtyHints.set(index, line.qtyHint);

    text = text
      // "upgrade from 8gb to 16gb", "8gb se 16gb": the new one is wanted.
      .replace(/\bfrom\s+(?:\S+\s+){1,3}?to\s+/g, ' ')
      .replace(/\b\d{1,3}gb\s+(?:se|to|thi|mathi)\s+(?=\d{1,3}gb)/g, ' ')
      // "white build" is about the whole computer.
      .replace(/\b(?:white|black|rgb|all)\s+(?:build|pc|setup|theme|system)\b/g, ' ');
    const each = /\b(\d{1,2})\s*(?:nos?|pcs?|pieces?|units?)?\.?\s*each\b|\beach\s*(\d{1,2})\b/.exec(text);
    if (each) {
      qtyHints.set(index, Number(each[1] ?? each[2]));
      text = text.replace(each[0], ' ').replace(/^\s*(?:nos?|pcs?|pieces?|units?)\b|\s(?:nos?|pcs?|pieces?|units?)\s*$/g, ' ');
    }

    const many = COMPUTERS.exec(text);
    // "ram 8gb 2 pcs" is two pieces; "same config 5 pcs" is five computers.
    const pieces = many && /(?:pcs|sets?|cpus)\s*$/.test(many[0]) && scan(text.slice(0, many.index), vocabulary, false).some((a) => isStrong(a) || a.type === 'value');
    if (many && Number(many[1]) > 1 && !pieces && !readCpus(text.slice(0, many.index)).length) {
      computers ??= Number(many[1]);
      text = `${text.slice(0, many.index)} , ${text.slice(many.index + many[0].length)}`;
      used.add(index);
    }

    const laptopLine = /\b(?:laptop|notebook|macbook)s?\b/.test(text);
    const laptopPart = /\b(?:chargers?|adapt[eo]rs?|batter(?:y|ies)|screens?|displays?|panels?|keyboards?|rams?|memory|ssds?|hdds?|hard\s?disks?|sodimm|stands?|bags?|nvme|m\.2)\b/.test(text);
    if (laptopLine && (readCpus(text).length > 0 || !laptopPart)) {
      // A whole laptop, not parts for a desktop.
      drafts.push({ kind: 'other', atoms: [{ start: 0, end: 0, text, type: 'label', kind: 'other', other: 'Laptop' }], lines: new Set([index]) });
      used.add(index);
      return;
    }

    // "motherboard for i5 12400" asks for a board, not for a second processor.
    let open: Draft | undefined;
    const start = (kind: PartKind, atoms: Atom[], extra: Partial<Draft> = {}) => {
      const draft: Draft = { kind, atoms, lines: new Set([index]), ...extra };
      drafts.push(draft);
      open = draft;
      used.add(index);
      return draft;
    };
    const previous = drafts[drafts.length - 1];
    const waiting = previous && !previous.excluded && previous.lines.has(index - 1) && !hasContent(previous) ? previous : undefined;

    split(text).forEach((piece, pieceIndex) => {
      const atoms = scan(piece.text, vocabulary, laptopLine);
      // "for i5 12400", "supports ddr5"
      const about = /\b(?:for|supports?|supporting|compatible\s+(?:with|for)|support\s+for)\s+/.exec(piece.text);
      const subject = about && atoms.find((a) => isStrong(a) && a.start < about.index);
      if (about && subject && subject.kind !== 'laptop-charger') {
        for (const atom of atoms) {
          if (atom.start < about.index || !isStrong(atom)) continue;
          if (atom.kind === 'laptop-battery' || atom.kind === 'laptop-screen') continue;
          Object.assign(atom, { type: 'value', key: atom.cpu ? 'forcpu' : 'ignore', kind: undefined });
        }
      }
      const { groups, loose } = group(atoms, vocabulary);

      // "cabinet with smps", "monitor with speakers": a feature, not another item.
      if (piece.joiner === 'with' && open?.kind === 'cabinet' && groups.length > 1 && groups[0].kind === 'power-supply') {
        const [psu] = groups.splice(0, 1);
        open.atoms.push(...psu.atoms.filter((a) => a.type === 'value').map((a): Atom => ({ ...a, type: 'word' })), { ...psu.atoms[0], type: 'word', text: 'withpsu', kind: undefined });
      }
      const feature = (piece.joiner === 'with' || piece.joiner === '&' || piece.joiner === '+') && open && groups.length === 1 && groups[0];
      if (piece.joiner === 'with' && open?.kind === 'ups' && groups[0]?.kind === 'laptop-battery') return;
      if (feature && open) {
        const only = feature.atoms.filter(isStrong);
        const plain = only.every((a) => a.type === 'label');
        if (open.kind === 'cabinet' && feature.kind === 'power-supply' && piece.joiner === 'with') {
          open.atoms.push({ ...only[0], type: 'word', text: 'withpsu', kind: undefined });
          return;
        }
        if (plain && piece.joiner === 'with' && ((feature.kind === 'other' && open.kind !== 'other') || (open.kind === 'cabinet' && feature.kind === 'cabinet-fan') || (open.kind === 'processor' && feature.kind === 'cpu-cooler' && !feature.atoms.some((a) => a.type === 'value' || a.type === 'brand')))) {
          open.atoms.push(...feature.atoms.map((a): Atom => ({ ...a, type: 'word', kind: undefined })));
          return;
        }
      }

      for (const { kind, atoms: own } of groups) {
        const label = own.find((a) => a.type === 'label') ?? own.find(isStrong)!;
        const before = piece.text.slice(0, label.start);
        const refused = [label.end, own[own.length - 1].end].some((end) => NOT_AFTER.test(piece.text.slice(end)));
        if ((NOT_BEFORE.test(before) || refused) && !(/\bno\s*$/.test(before) && /\bmodel\s+no\s*$/.test(before))) {
          start(kind, own, { excluded: true });
          open = undefined;
          continue;
        }
        const model = own.find((a) => a.type === 'model' && !a.weak);
        const same = open?.kind === kind && !open.excluded;
        const openModel = open?.atoms.find((a) => a.type === 'model' && !a.weak);
        const openSize = open?.atoms.some((a) => a.key === 'capacity' || a.key === 'kit');
        const newSize = own.some((a) => a.key === 'capacity' || a.key === 'kit');
        const separate = kind === 'other'
          ? own.find((a) => a.other)?.other !== open?.atoms.find((a) => a.other)?.other
          : model && openModel ? piece.joiner !== 'or' && piece.joiner !== '/' && !sameModel(model, openModel)
          : ['ram', 'ssd', 'hdd'].includes(kind) && openSize && newSize && piece.joiner !== 'or';
        if (same && !separate) {
          if (piece.joiner === 'or') open!.alternatives = true;
          open!.atoms.push(...own);
        } else if (waiting && pieceIndex === 0 && waiting.kind === kind) {
          waiting.atoms.push(...own);
          waiting.lines.add(index);
          used.add(index);
          open = waiting;
        } else start(kind, own);
      }

      // "Samsung 990 Pro 2TB" or "Lian Li O11" after a comma starts a new item.
      if (groups.length === 0 && open) {
        const kind = newItem(open, atoms, piece.text, vocabulary);
        if (kind) {
          // "990" in "Samsung 990 Pro" belongs to the name.
          start(kind, atoms.map((a) => (a.key === 'number' && !resolveKey(kind, a, []) ? { ...a, type: 'word', key: undefined } : a)));
          return;
        }
      }

      // Values and words that named no part of their own.
      const pending: Atom[] = [];
      for (const atom of loose) {
        const target: Draft | undefined = open ?? (waiting && pieceIndex === 0 && groups.length === 0 ? waiting : undefined);
        if (atom.type === 'value') {
          if (atom.key === 'ignore') continue;
          if (target && !target.excluded && accepts(target.kind, atom, target.atoms)) {
            target.atoms.push(atom);
          } else if (target && !target.excluded && repeats(target, atom)) {
            continue;
          } else if (atom.key === 'number') {
            // The quantity column of a table: "RAM | Adata 8GB | 2".
            const settled = target?.kind === 'processor' && target.atoms.some((a) => a.cpu?.number);
            if (target && !target.excluded && atom.n! >= 1 && atom.n! <= 50 && (piece.text.trim() === atom.text || settled)) {
              if (atom.n! > 1) target.atoms.push({ ...atom, type: 'qty', key: undefined });
              continue;
            }
            const maker = atoms.find((a) => a.brandId === 'amd' || a.brandId === 'intel');
            if (!target && maker && cpuFromNumber(String(atom.n), maker.brandId === 'amd')) {
              start('processor', [...pending.splice(0), atom]);
              continue;
            }
            // "Elite 502", "990 EVO", "Inspiron 15 3521"
            const word: Atom = { ...atom, type: 'word', key: undefined };
            if (target) target.atoms.push(word);
            else pending.push(word);
            continue;
          } else {
            const next = loose[loose.indexOf(atom) + 1];
            // "RTX 5060 PCIe 5.0": about the card, unless a drive size follows.
            const kind = atom.key === 'pcie' && target && !(next?.key === 'capacity' && next.n! >= 120) ? undefined : kindFromValue(atom, laptopLine);
            if (kind && drafts.some((draft) => draft.kind === kind && draft.lines.has(index) && repeats(draft, atom))) continue;
            if (kind) start(kind, [...pending.splice(0), atom]);
            else if (previous?.lines.has(index - 1) && accepts(previous.kind, atom, previous.atoms)) previous.atoms.push(atom);
            else continue;
          }
        } else if (target) target.atoms.push(atom);
        else {
          // "Kingston NV3 1TB": the size, still to come, tells what it is.
          pending.push(atom);
          continue;
        }
        const holder = open ?? target;
        if (holder) {
          holder.lines.add(index);
          if (atom.type !== 'word' || !FILLER.has(atom.text)) used.add(index);
          open = holder;
        }
      }

      // "Corsair Vengeance", "Logitech Pebble": a brand with a name only it has.
      if (!open && groups.length === 0) {
        const brand = atoms.find((a) => a.type === 'brand');
        const named = atoms.find((a) => a.type === 'word' && !FILLER.has(a.text) && vocabulary.modelKinds.has(canon(a.text)));
        const kind = named && vocabulary.modelKinds.get(canon(named.text));
        if (brand && kind && (vocabulary.brandKinds.get(brand.brandId!)?.has(kind) ?? false)) start(kind, atoms);
      }
    });
  });

  // A picture of a table can come back as one column after the other: names
  // alone first, then their values. A bare name adds nothing once its value is there.
  const real = drafts.filter((draft, at) => !(draft.kind !== 'other' && !draft.excluded && !hasContent(draft) && drafts.slice(0, at).some((o) => o.kind === draft.kind && !o.excluded))).filter((draft) => draft.excluded || draft.kind === 'other' || hasContent(draft) || !drafts.some((o) => o !== draft && !o.excluded && o.kind === draft.kind && hasContent(o)));

  const parts: PartRequest[] = [];
  const excluded = new Set<PartKind>();
  const seen = new Map<PartKind, Draft>();
  for (const draft of real) {
    if (draft.excluded) {
      excluded.add(draft.kind);
      continue;
    }
    const twin = seen.get(draft.kind);
    if (twin && isRepeat(twin, draft)) {
      twin.atoms.push(...draft.atoms.filter((a) => a.type !== 'qty'));
      const at = parts.findIndex((part) => part.kind === draft.kind);
      draft.lines.forEach((l) => twin.lines.add(l));
      parts[at] = toRequest(twin, message.lines.map((l) => l.original), qtyHints, vocabulary);
      continue;
    }
    seen.set(draft.kind, draft);
    parts.push(toRequest(draft, message.lines.map((l) => l.original), qtyHints, vocabulary));
  }

  return {
    parts: parts.filter((part) => !(excluded.has(part.kind) && !part.brandIds.length && !part.words.length && part.capacityGb === undefined && !part.gpus.length)),
    excluded: [...excluded],
    ignored: message.lines.filter((line, index) => !used.has(index) && saysSomething(line.text)).map((line) => line.original),
    ...(message.budgetPaise ? { budgetPaise: message.budgetPaise } : {}),
    ...(computers ? { computers } : {}),
  };
}

/** The kind of a piece that names no part but cannot belong to the one before it. */
function newItem(open: Draft, atoms: Atom[], text: string, vocabulary: Vocabulary): PartKind | undefined {
  const own = atoms.filter((a) => a.key !== 'ignore' && !(a.type === 'word' && FILLER.has(a.text)));
  const [first] = own;
  // "4060", "3050 6gb"
  if (first?.key === 'number' && gpuFromNumber(String(first.n)) && own.every((a) => a === first || a.key === 'capacity') && !accepts(open.kind, first, open.atoms)) return 'graphics-card';
  if (first?.type !== 'brand') return undefined;
  const kinds = vocabulary.brandKinds.get(first.brandId!);
  const value = own.map((a) => (a.type === 'value' && !accepts(open.kind, a, open.atoms) ? kindFromValue(a, false) : undefined)).find(Boolean);
  if (value && value !== open.kind) return value;
  const named = own.map((a) => (a.type === 'word' ? vocabulary.modelKinds.get(canon(a.text)) : undefined)).find((kind) => kind && kinds?.has(kind));
  if (named) return named === open.kind ? undefined : named;
  if (own.length < 2 || !open.atoms.some((a) => a.type === 'brand') && (kinds?.has(open.kind) ?? true)) return undefined;
  if (!kinds) return 'other';
  if (kinds.has(open.kind)) return undefined;
  return kinds.has('cabinet') ? 'cabinet' : [...kinds][0];
}

/** The same size or type said twice: "MWE 450 V2 450W", "B760M DDR4 (B760, DDR4)". */
function repeats(draft: Draft, atom: Atom): boolean {
  const key = resolveKey(draft.kind, atom, []);
  if (!key) return false;
  // "32GB kit (2x16GB)"
  if (key === 'capacity' && draft.kind === 'ram' && draft.atoms.some((a) => a.key === 'kit' && a.n! * a.n2! === atom.n)) return true;
  const same = draft.atoms.find((a) => a.type === 'value' && resolveKey(draft.kind, a, []) === key);
  if (!same) return false;
  if (same.key === 'number' && atom.key !== 'number' && same.n !== atom.n) {
    // The number belonged to the name after all.
    Object.assign(same, { type: 'word', key: undefined });
    draft.atoms.push(atom);
    return true;
  }
  return same.n === atom.n && same.s === atom.s;
}

/** "nzxt h5 flow" -> "NZXT H5 Flow" */
const titled = (atoms: Atom[]) =>
  atoms.map((a) => (a.text.length <= 4 ? a.text.toUpperCase() : a.text[0].toUpperCase() + a.text.slice(1))).join(' ').slice(0, 80);

/** Greetings and table headings are not worth reporting. */
const saysSomething = (text: string) => (text.match(/[a-z]{3,}/g) ?? []).some((word) => !FILLER.has(word));

function sameModel(a: Atom, b: Atom): boolean {
  if (a.cpu && b.cpu) return !a.cpu.number || !b.cpu.number || (a.cpu.number === b.cpu.number && a.cpu.suffix === b.cpu.suffix);
  if (a.gpu && b.gpu) return a.gpu === b.gpu;
  return a.chipset?.chipset === b.chipset?.chipset;
}

/** One processor, board, card... mentioned twice in the same message. */
function isRepeat(first: Draft, second: Draft): boolean {
  if (!['processor', 'motherboard', 'graphics-card'].includes(first.kind)) return false;
  const a = first.atoms.find((atom) => atom.type === 'model' && !atom.weak);
  const b = second.atoms.find((atom) => atom.type === 'model' && !atom.weak);
  return Boolean(a && b ? sameModel(a, b) : !b && !second.atoms.some((atom) => atom.type === 'brand'));
}

function toRequest(draft: Draft, originals: string[], qtyHints: Map<number, number>, vocabulary: Vocabulary): PartRequest {
  const { kind, atoms } = draft;
  const lines = [...draft.lines].sort((a, b) => a - b);
  const text = atoms.map((a) => a.text).join(' ');
  const request: PartRequest = {
    kind,
    sourceText: lines.map((l) => originals[l]).join(' / ').slice(0, 300),
    qty: 1,
    laptop: kind.startsWith('laptop-') || /\b(?:laptop|notebook|so-?dimm)\b/.test(`${text} ${lines.map((l) => originals[l].toLowerCase()).join(' ')}`),
    brandIds: [],
    cpus: [],
    gpus: [],
    chipsets: [],
    sockets: [],
    words: [],
    allWords: nameWords(text),
    wishes: WISHES.filter(([pattern, name]) => pattern.test(text) && (kind.startsWith('laptop-') || !/^(?:original|compatible type)$/.test(name))).map(([, name]) => name),
    flexible: draft.alternatives || /\b(?:or\s+)?(?:equivalent|comparable|similar|such as|any brand|or better)\b/.test(lines.map((l) => originals[l].toLowerCase()).join(' ')),
  };
  const amd = atoms.some((a) => a.brandId === 'amd') || /\bamd|ryzen\b/.test(text);
  const held: Atom[] = [];

  for (const atom of atoms) {
    if (atom.other && kind === 'other') request.otherName ??= atom.other;
    if (atom.cpu && kind === 'processor') {
      const vague = request.cpus.findIndex((c) => !c.number);
      if (vague >= 0) request.cpus[vague] = { ...request.cpus[vague], ...atom.cpu };
      else if (!request.cpus.some((c) => c.number === atom.cpu!.number && c.suffix === atom.cpu!.suffix)) request.cpus.push({ ...atom.cpu });
    }
    if (atom.gpu && !request.gpus.includes(atom.gpu)) request.gpus.push(atom.gpu);
    if (atom.chipset) {
      if (!request.chipsets.includes(atom.chipset.chipset)) request.chipsets.push(atom.chipset.chipset);
      request.boardSize ??= atom.chipset.boardSize;
      // Plain "b650m" is a chipset and a size; "b650m-a" is a model.
      if (/[-/]/.test(atom.chipset.word)) request.words.push(atom.chipset.word);
    }
    if (atom.s === 'nvme') request.storage = 'nvme';
    if (atom.type === 'brand') {
      if (!request.brandIds.includes(atom.brandId!)) request.brandIds.push(atom.brandId!);
      if (SUB_BRANDS.has(atom.text)) request.words.push(atom.text);
    }
    if (atom.type === 'qty') {
      if (kind === 'ram' && atom.n === 2 && /stick/.test(atom.text)) request.modules = 2;
      request.qty = Math.max(1, Math.min(100, atom.n!));
      request.qtyGiven = true;
    }
    if (atom.type === 'word' || (atom.type === 'model' && atom.weak)) {
      if (atom.text === 'withpsu') request.psuIncluded = true;
      else if (atom.text === 'combo') request.combo = true;
      else if (!FILLER.has(atom.text) && !WISHES.some(([pattern]) => pattern.test(atom.text))) request.words.push(atom.text);
    }
    if (atom.type !== 'value') continue;

    const n = atom.n!;
    if (atom.key === 'number') {
      const number = String(n);
      if (kind === 'graphics-card' && !request.gpus.length && gpuFromNumber(number)) {
        request.gpus.push(gpuFromNumber(number)!);
        continue;
      }
      const known = request.cpus[0];
      if (kind === 'processor' && !known?.number && cpuFromNumber(number, amd)) {
        request.cpus = [{ ...known, ...cpuFromNumber(number, amd)! }];
        continue;
      }
    }
    const key = resolveKey(kind, atom, held);
    held.push(atom);
    switch (key) {
      case 'capacity':
        if (atom.key === 'kit') [request.capacityGb, request.qty] = [atom.n2!, atom.n!];
        else request.capacityGb ??= n;
        break;
      case 'kit':
        request.modules = atom.n;
        request.capacityGb = atom.n! * atom.n2!;
        break;
      case 'ddr': if (atom.s !== 'DDR2') request.ddr = atom.s as PartRequest['ddr']; break;
      case 'speed': [request.speedMin, request.speedMax] = [n, atom.n2 ?? n]; break;
      case 'watt': request.wattage = n; break;
      case 'efficiency': request.efficiency = atom.s as PartRequest['efficiency']; request.certified = true; break;
      case 'certified': request.certified = true; break;
      case 'inch': request.sizeIn = n; break;
      case 'hz': request.hz = n; break;
      case 'resolution': request.resolution = atom.s; break;
      case 'mm': request.radiatorMm = n; break;
      case 'va': request.va = n; break;
      case 'rpm': request.rpm = n; break;
      case 'boardsize': request.boardSize = atom.s; break;
      case 'socket': request.sockets.push(atom.s!); break;
      case 'wifi': request.wifi = true; break;
      case 'connection': request.connection ??= atom.s as PartRequest['connection']; break;
      case 'sata': if (request.storage !== 'nvme') request.storage = 'sata'; break;
      case 'bay':
        request.bay = n;
        if (kind === 'ssd' && request.storage !== 'nvme') request.storage = 'sata';
        break;
      case 'pcie': request.pcieGen = n; if (kind === 'ssd') request.storage = 'nvme'; break;
      case 'cpugen': if (kind === 'processor') request.cpus = [{ ...(request.cpus[0] ?? { suffix: '', family: amd ? 'ryzen' : 'core' }), generation: request.cpus[0]?.generation ?? n }]; break;
      case 'forcpu': if (atom.cpu) request.cpus.push(atom.cpu); break;
    }
  }
  if (kind === 'keyboard' && /\bcombo\b|\bset\b/.test(text)) request.combo = true;
  if (kind === 'power-supply' && /\b(?:quality|good|branded|best|(?<!non[\s-]?)certified)\b/.test(text)) request.certified = true;
  if (kind === 'ram') {
    const timing = /\bcl\s?-?\s?(\d{2})\b/i.exec(lines.map((l) => originals[l]).join(' '));
    if (timing) request.casLatency = Number(timing[1]);
  }
  if (kind === 'ram' && request.modules && request.qty === request.modules && /stick/.test(text)) request.qty = 1;
  if (request.qty === 1) for (const line of lines) request.qty = Math.max(request.qty, qtyHints.get(line) ?? 1);
  // Keep what can be part of a name: it has a digit, the shop's products use it, or it follows a brand.
  const beside = new Set<string>();
  let chain = false;
  for (const atom of atoms) {
    chain = atom.type === 'brand' || (chain && (atom.type === 'word' || Boolean(atom.weak)));
    if (chain) beside.add(atom.text);
  }
  request.words = [...new Set(request.words)].filter((word) => /\d/.test(word) || beside.has(word) || SUB_BRANDS.has(word) || nameWords(word).some((w) => vocabulary.wordCounts.get(kind)?.has(w) || vocabulary.modelKinds.has(w)));
  if (kind === 'other') request.otherName ??= titled(atoms);
  return request;
}

/** Reads one typed search ("msi b650m wifi") the way a message line is read. */
export function wordsOf(text: string): string[] {
  return nameWords(cleanText(text)).filter((word) => !FILLER.has(word));
}
