/**
 * Reads processor, graphics card and chipset names. The same functions read a
 * customer's message and the shop's product names, so both sides of a
 * comparison are always written the same way. Text must be cleaned first
 * (cleanText in normalize.ts).
 */
import { CHIPSET_NAMES } from '../catalog/chipsets';

export interface CpuRef {
  family: 'core' | 'ultra' | 'ryzen' | 'other';
  /** 3, 5, 7 or 9. */
  tier?: number;
  /** "12400", "7600", "245". */
  number?: string;
  /** "", "f", "kf", "x3d"... Only meaningful with a number. */
  suffix: string;
  /** Intel: 12 for 12th Gen. Ryzen: 7 for the 7000 series. */
  generation?: number;
  /** Written name of the families without a pattern here, e.g. "xeon". */
  name?: string;
}

export interface Found<T> {
  start: number;
  end: number;
  value: T;
}

const RADEON_XT = /^(?:5[567]00|6[4-9]\d0|7[6-9]00|90[67]0)$/;

function generationOf(family: CpuRef['family'], number: string): number | undefined {
  if (family === 'core') return Number(number.length === 5 ? number.slice(0, 2) : number[0]);
  return family === 'ryzen' ? Number(number[0]) : undefined;
}

function numbered(family: CpuRef['family'], tier: string | undefined, number: string, suffix = ''): CpuRef {
  return {
    family,
    ...(tier ? { tier: Number(tier) } : {}),
    number,
    suffix: suffix.replace(/\s+/g, ''),
    generation: generationOf(family, number),
  };
}

type CpuPattern = [RegExp, (m: RegExpExecArray) => CpuRef | null];

const CPU_PATTERNS: CpuPattern[] = [
  [
    /\b(?:core\s*)?ultra\s*([3579])\s*-?\s*(?:processor\s*)?(\d{3})\s*(kf|k|f|t)?(?:\s*(plus))?(?![a-z0-9])/g,
    (m) => numbered('ultra', m[1], m[2], `${m[3] ?? ''}${m[4] ?? ''}`),
  ],
  [
    /\b(?:core\s*)?i([3579])\b[\s-]*(?:processor\s*|cpu\s*)?(?:\d{1,2}thgen\s*)?(1[0-4]\d{3}|[2-9]\d{3})\s?(kf|ks|k|f|te|t|s)?(?![a-z0-9])/g,
    (m) => numbered('core', m[1], m[2], m[3]),
  ],
  [
    /\bryzen\s*(?:([3579])\s*-?\s*)?(?:processor\s*)?([1-9]\d{3})(x3d2|x3d|xt|x|gt|ge|g|f)?(?![a-z0-9])/g,
    (m) => numbered('ryzen', m[1], m[2], m[3]),
  ],
  // "i5 12th gen", "12th gen i5", "i5 gen12", "i5 12th"
  [
    /\b(?:core\s*)?i([3579])\b[\s,-]*(?:processor\s*|cpu\s*)?(?:(\d{1,2})th(?:gen)?|gen(\d{1,2}))\b/g,
    (m) => ({ family: 'core', tier: Number(m[1]), suffix: '', generation: Number(m[2] ?? m[3]) }),
  ],
  [
    /\b(\d{1,2})thgen\s*(?:intel\s*)?(?:core\s*)?i([3579])\b/g,
    (m) => ({ family: 'core', tier: Number(m[2]), suffix: '', generation: Number(m[1]) }),
  ],
  [
    /\bryzen\s*([3579])\b[\s,-]*(?:processor\s*)?(?:(\d)thgen|([1-9])000\s*(?:series|g)?)(?![a-z0-9])/g,
    (m) => ({ family: 'ryzen', tier: Number(m[1]), suffix: '', generation: Number(m[2] ?? m[3]) }),
  ],
  [/\b(?:core\s*)?ultra\s*([3579])\b/g, (m) => ({ family: 'ultra', tier: Number(m[1]), suffix: '' })],
  [/\b(?:core\s*)?i([3579])\b/g, (m) => ({ family: 'core', tier: Number(m[1]), suffix: '' })],
  // "14400f", "5600g", "7800x3d" with nothing before them
  [/(?<![a-z0-9.-])(1[0-4][1-9]\d{2})(kf|ks|k|f)(?![a-z0-9])/g, (m) => numbered('core', undefined, m[1], m[2])],
  [
    /(?<![a-z0-9.-]|(?:rx|rtx|gtx)\s)([3-9][1-9]\d{2})(x3d2|x3d|xt|x|gt|g|f)(?![a-z0-9])/g,
    (m) => (m[2] === 'xt' && RADEON_XT.test(m[1]) ? null : numbered('ryzen', undefined, m[1], m[2])),
  ],
  [/\bryzen\s*([3579])\b/g, (m) => ({ family: 'ryzen', tier: Number(m[1]), suffix: '' })],
  [/\bryzen\b/g, () => ({ family: 'ryzen', suffix: '' })],
  [
    /\b(threadripper|xeon|pentium|celeron|athlon|core\s*2\s*(?:duo|quad)|dual\s*core|quad\s*core)\b(?:\s*(?:gold|silver|pro|processor))*(?:\s*([a-z]{0,2}-?\d{3,5}[a-z]{0,2}))?/g,
    (m) => ({ family: 'other', name: m[1].replace(/\s+/g, ' '), suffix: '', ...(m[2] ? { number: m[2] } : {}) }),
  ],
];

function readAll<T>(text: string, patterns: [RegExp, (m: RegExpExecArray) => T | null][]): Found<T>[] {
  const found: Found<T>[] = [];
  for (const [pattern, build] of patterns) {
    for (const match of text.matchAll(pattern)) {
      const start = match.index;
      const end = start + match[0].length;
      if (found.some((other) => start < other.end && end > other.start)) continue;
      const value = build(match as RegExpExecArray);
      if (value) found.push({ start, end, value });
    }
  }
  return found.sort((a, b) => a.start - b.start);
}

export const readCpus = (text: string) => readAll(text, CPU_PATTERNS);

/** A number standing alone after the word "processor": "12400", "5600". */
export function cpuFromNumber(number: string, amd: boolean): CpuRef | undefined {
  if (/^1[0-4][1-9]\d{2}$/.test(number) || (!amd && /^[4-9][1-9]\d0$/.test(number))) return numbered('core', undefined, number);
  return amd && /^[1-9][1-9]\d{2}$/.test(number) ? numbered('ryzen', undefined, number) : undefined;
}

export const cpuLabel = (cpu: CpuRef): string => {
  if (cpu.family === 'other') return [cpu.name, cpu.number].filter(Boolean).join(' ');
  const family = { core: 'Core i', ultra: 'Core Ultra ', ryzen: 'Ryzen ' }[cpu.family];
  const suffix = cpu.suffix.toUpperCase().replace('PLUS', ' Plus');
  if (cpu.number) return `${cpu.tier ? `${family}${cpu.tier} ` : cpu.family === 'core' ? 'Core ' : family}${cpu.number}${suffix}`;
  const generation = cpu.generation ? (cpu.family === 'ryzen' ? ` (${cpu.generation}000 series)` : ` (${cpu.generation}th Gen)`) : '';
  return `${family.trim()}${cpu.family === 'core' ? '' : ' '}${cpu.tier ?? ''}${generation}`.trim();
};

/** "rtx 5060 ti", "rx 9070 xt", "arc b580", "gt 710" */
export type GpuChip = string;

const variant = (text: string | undefined) => (text ? ` ${text.replace(/\s+/g, ' ').trim()}` : '');
const NVIDIA_PREFIX = (number: string) => (/^(?:10|16)/.test(number) ? 'gtx' : 'rtx');

const GPU_PATTERNS: [RegExp, (m: RegExpExecArray) => GpuChip | null][] = [
  [
    /\b(?:geforce\s*|radeon\s*|nvidia\s*)*(rtx|gtx|gt|rx)\s*-?\s*(\d{3,4})\s*-?\s*(ti\s*super|ti|super|xtx|xt|gre)?(?![a-z0-9])/g,
    (m) => `${m[1]} ${m[2]}${variant(m[3])}`,
  ],
  [/\b(?:intel\s*)?arc\s*-?\s*([ab]\d{3})(?![a-z0-9])/g, (m) => `arc ${m[1]}`],
  [
    /(?<![a-z0-9.-])((?:[2-5]0[5-9]0)|(?:10[3-8]0)|(?:16[356]0))\s*-?\s*(ti\s*super|ti|super)(?![a-z0-9])/g,
    (m) => `${NVIDIA_PREFIX(m[1])} ${m[1]}${variant(m[2])}`,
  ],
  [
    /(?<![a-z0-9.-])(\d{4})\s*(xtx|xt|gre)(?![a-z0-9])/g,
    (m) => (RADEON_XT.test(m[1]) ? `rx ${m[1]}${variant(m[2])}` : null),
  ],
  [/\bgeforce\s*(\d{3,4})(?![a-z0-9])/g, (m) => `${Number(m[1]) < 1000 ? 'gt' : NVIDIA_PREFIX(m[1])} ${m[1]}`],
];

export const readGpus = (text: string) => readAll(text, GPU_PATTERNS);

/** A number standing alone after "graphics card": "3060", "1650", "6600". */
export function gpuFromNumber(number: string): GpuChip | undefined {
  if (/^(?:[2-5]0[5-9]0|10[3-8]0|16[356]0)$/.test(number)) return `${NVIDIA_PREFIX(number)} ${number}`;
  if (/^(?:710|730|1030)$/.test(number)) return `gt ${number}`;
  return /^(?:6[4-9]\d0|7[6-9]00|90[67]0|5[5-8]0)$/.test(number) ? `rx ${number}` : undefined;
}

/** Memory sizes each chip is sold with, to tell "RTX 3050 8GB" from "RTX 3050, 16GB (RAM)". */
const VIDEO_MEMORY: Record<string, number[]> = {
  'gt 710': [1, 2], 'gt 730': [2, 4], 'gt 1030': [2, 4], 'gtx 1050': [2, 3], 'gtx 1050 ti': [4], 'gtx 1060': [3, 6],
  'gtx 1630': [4], 'gtx 1650': [4], 'gtx 1650 super': [4], 'gtx 1660': [6], 'gtx 1660 ti': [6], 'gtx 1660 super': [6],
  'rtx 2060': [6, 12], 'rtx 2070': [8], 'rtx 3050': [4, 6, 8], 'rtx 3060': [8, 12], 'rtx 3060 ti': [8], 'rtx 3070': [8],
  'rtx 3070 ti': [8], 'rtx 3080': [10, 12], 'rtx 4060': [8], 'rtx 4060 ti': [8, 16], 'rtx 4070': [12], 'rtx 4070 super': [12],
  'rtx 4070 ti': [12], 'rtx 4070 ti super': [16], 'rtx 4080': [16], 'rtx 4080 super': [16], 'rtx 4090': [24],
  'rtx 5050': [8], 'rtx 5060': [8], 'rtx 5060 ti': [8, 16], 'rtx 5070': [12], 'rtx 5070 ti': [16], 'rtx 5080': [16], 'rtx 5090': [32],
  'rx 6400': [4], 'rx 6500 xt': [4, 8], 'rx 6600': [8], 'rx 6600 xt': [8], 'rx 6650 xt': [8], 'rx 6700 xt': [12],
  'rx 6750 xt': [12], 'rx 6800': [16], 'rx 6800 xt': [16], 'rx 7600': [8], 'rx 7600 xt': [16], 'rx 7700 xt': [12],
  'rx 7800 xt': [16], 'rx 7900 xt': [20], 'rx 7900 xtx': [24], 'rx 9060 xt': [8, 16], 'rx 9070': [16], 'rx 9070 xt': [16],
  'rx 9070 gre': [12, 16], 'arc b570': [10], 'arc b580': [12], 'arc a750': [8], 'arc a380': [6],
};
export const fitsVideoMemory = (chip: GpuChip, gb: number) => VIDEO_MEMORY[chip]?.includes(gb) ?? gb <= 48;

/** How far apart two chips are: 0 for the same one, larger for a poorer stand-in. */
export function gpuDistance(wanted: GpuChip, other: GpuChip): number {
  if (wanted === other) return 0;
  const [familyA, numberA, ...restA] = wanted.split(' ');
  const [familyB, numberB, ...restB] = other.split(' ');
  if (!/^\d+$/.test(numberA) || !/^\d+$/.test(numberB)) return familyA === familyB ? 2 : 6;
  const maker = (family: string) => (family === 'rx' ? 'amd' : 'nvidia');
  const four = (number: string) => number.padStart(4, '0');
  const tier = Math.abs(Number(four(numberA).slice(2)) - Number(four(numberB).slice(2))) / 10;
  const series = Math.abs(Number(four(numberA).slice(0, 2)) - Number(four(numberB).slice(0, 2))) / 10;
  return tier + series * 0.4 + (restA.join(' ') === restB.join(' ') ? 0 : 0.5) + (maker(familyA) === maker(familyB) ? 0 : 4);
}

// The old AMD chipsets are plain numbers ("970", "870") and would be read out
// of SSD names, so they are left out.
const CHIPSETS = CHIPSET_NAMES.filter((name) => /^[A-Z]/.test(name)).sort((a, b) => b.length - a.length);
const CHIPSET_PATTERN = new RegExp(`(?<![a-z0-9])a?(${CHIPSETS.join('|')})(m|i)?(?![0-9])[a-z0-9]*(?:[-/][a-z0-9.+]+)*`, 'gi');

export interface ChipsetRef {
  chipset: string;
  boardSize?: 'mATX' | 'Mini-ITX';
  /** The whole word it stood in: "b650m-a". */
  word: string;
}

export function readChipsets(text: string): Found<ChipsetRef>[] {
  return [...text.matchAll(CHIPSET_PATTERN)].map((match) => ({
    start: match.index,
    end: match.index + match[0].length,
    value: {
      chipset: match[1].toUpperCase(),
      ...(match[2] ? { boardSize: match[2].toLowerCase() === 'm' ? ('mATX' as const) : ('Mini-ITX' as const) } : {}),
      word: match[0].toLowerCase(),
    },
  }));
}
