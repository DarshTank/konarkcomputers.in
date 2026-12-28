/**
 * Desktop CPU sockets and generations, from Intel Core 1st Gen and the AMD
 * parts of the same era to the current ones. The single source for the socket
 * lists, the hints in the admin product form and the check on saving.
 *
 * Socket names must not contain spaces, commas, "|" or "/": the compatibility
 * engine splits values on those, so "LGA1151 v2" would also match "LGA1151".
 *
 * To add a platform (e.g. LGA1954 once it is on sale): add it here, then add
 * the same option under Admin > Attributes.
 */

import { chipsetSockets, readBoardName } from './chipsets';

type Vendor = 'intel' | 'amd';
type Memory = 'DDR3' | 'DDR4' | 'DDR5';

interface CpuSocket {
  name: string;
  vendor: Vendor;
  /** What boards with this socket take. */
  memory: Memory[];
  /** What its processors take, where that is less than some boards offer. */
  cpuMemory?: Memory[];
  /** What fits it, shown beside the name in the admin form. */
  fits: string;
}

/** Newest first, mainstream before workstation, as the admin lists show them. */
export const CPU_SOCKETS: CpuSocket[] = [
  { name: 'LGA1851', vendor: 'intel', memory: ['DDR5'], fits: 'Intel Core Ultra 200' },
  { name: 'LGA1700', vendor: 'intel', memory: ['DDR4', 'DDR5'], fits: 'Intel 12th, 13th, 14th Gen' },
  { name: 'LGA1200', vendor: 'intel', memory: ['DDR4'], fits: 'Intel 10th, 11th Gen' },
  // Same size as LGA1151 but wired differently: the two are not interchangeable.
  { name: 'LGA1151-v2', vendor: 'intel', memory: ['DDR3', 'DDR4'], cpuMemory: ['DDR4'], fits: 'Intel 8th, 9th Gen, 300 series boards' },
  { name: 'LGA1151', vendor: 'intel', memory: ['DDR3', 'DDR4'], fits: 'Intel 6th, 7th Gen, 100/200 series boards' },
  { name: 'LGA1150', vendor: 'intel', memory: ['DDR3'], fits: 'Intel 4th, 5th Gen' },
  { name: 'LGA1155', vendor: 'intel', memory: ['DDR3'], fits: 'Intel 2nd, 3rd Gen' },
  { name: 'LGA1156', vendor: 'intel', memory: ['DDR3'], fits: 'Intel 1st Gen' },
  { name: 'LGA2066', vendor: 'intel', memory: ['DDR4'], fits: 'Intel Core X, 7th, 9th, 10th Gen' },
  { name: 'LGA2011-v3', vendor: 'intel', memory: ['DDR3', 'DDR4'], cpuMemory: ['DDR4'], fits: 'Intel Core X, 5th, 6th Gen, X99' },
  { name: 'LGA2011', vendor: 'intel', memory: ['DDR3'], fits: 'Intel Core X, 2nd, 3rd, 4th Gen, X79' },
  { name: 'LGA1366', vendor: 'intel', memory: ['DDR3'], fits: 'Intel Core i7 1st Gen, X58' },
  { name: 'AM5', vendor: 'amd', memory: ['DDR5'], fits: 'Ryzen 7000, 8000, 9000, AI 400' },
  { name: 'AM4', vendor: 'amd', memory: ['DDR4'], fits: 'Ryzen 1000 to 5000, Athlon, A-Series 9000' },
  { name: 'AM3+', vendor: 'amd', memory: ['DDR3'], fits: 'AMD FX' },
  { name: 'AM3', vendor: 'amd', memory: ['DDR3'], fits: 'Phenom II, Athlon II' },
  { name: 'FM2+', vendor: 'amd', memory: ['DDR3'], fits: 'A-Series 7000, 8000' },
  { name: 'FM2', vendor: 'amd', memory: ['DDR3'], fits: 'A-Series 5000, 6000' },
  { name: 'FM1', vendor: 'amd', memory: ['DDR3'], fits: 'A-Series 3000' },
  { name: 'AM1', vendor: 'amd', memory: ['DDR3'], fits: 'Athlon, Sempron, AM1' },
  { name: 'sTR5', vendor: 'amd', memory: ['DDR5'], fits: 'Threadripper 7000, 9000' },
  { name: 'sWRX8', vendor: 'amd', memory: ['DDR4'], fits: 'Threadripper PRO 3000, 5000' },
  { name: 'sTRX4', vendor: 'amd', memory: ['DDR4'], fits: 'Threadripper 3000' },
  { name: 'TR4', vendor: 'amd', memory: ['DDR4'], fits: 'Threadripper 1000, 2000' },
];

/** Processor generations and the sockets they were sold in, mainstream first. */
const CPU_GENERATIONS: { name: string; sockets: string[] }[] = [
  { name: 'Intel Core Ultra 200', sockets: ['LGA1851'] },
  { name: 'Intel 14th Gen', sockets: ['LGA1700'] },
  { name: 'Intel 13th Gen', sockets: ['LGA1700'] },
  { name: 'Intel 12th Gen', sockets: ['LGA1700'] },
  { name: 'Intel 11th Gen', sockets: ['LGA1200'] },
  { name: 'Intel 10th Gen', sockets: ['LGA1200', 'LGA2066'] },
  { name: 'Intel 9th Gen', sockets: ['LGA1151-v2', 'LGA2066'] },
  { name: 'Intel 8th Gen', sockets: ['LGA1151-v2'] },
  { name: 'Intel 7th Gen', sockets: ['LGA1151', 'LGA2066'] },
  { name: 'Intel 6th Gen', sockets: ['LGA1151', 'LGA2011-v3'] },
  { name: 'Intel 5th Gen', sockets: ['LGA1150', 'LGA2011-v3'] },
  { name: 'Intel 4th Gen', sockets: ['LGA1150', 'LGA2011'] },
  { name: 'Intel 3rd Gen', sockets: ['LGA1155', 'LGA2011'] },
  { name: 'Intel 2nd Gen', sockets: ['LGA1155', 'LGA2011'] },
  { name: 'Intel 1st Gen', sockets: ['LGA1156', 'LGA1366'] },
  { name: 'AMD Ryzen AI 400', sockets: ['AM5'] },
  { name: 'AMD Ryzen 9000', sockets: ['AM5'] },
  { name: 'AMD Ryzen 8000', sockets: ['AM5'] },
  { name: 'AMD Ryzen 7000', sockets: ['AM5'] },
  { name: 'AMD Ryzen 5000', sockets: ['AM4'] },
  { name: 'AMD Ryzen 4000', sockets: ['AM4'] },
  { name: 'AMD Ryzen 3000', sockets: ['AM4'] },
  { name: 'AMD Ryzen 2000', sockets: ['AM4'] },
  { name: 'AMD Ryzen 1000', sockets: ['AM4'] },
  { name: 'AMD Athlon', sockets: ['AM4', 'AM1', 'FM2+', 'FM2', 'FM1'] },
  { name: 'AMD A-Series', sockets: ['AM4', 'FM2+', 'FM2', 'FM1'] },
  { name: 'AMD FX', sockets: ['AM3+'] },
  { name: 'AMD Phenom II / Athlon II', sockets: ['AM3'] },
  { name: 'AMD Threadripper 9000', sockets: ['sTR5'] },
  { name: 'AMD Threadripper 7000', sockets: ['sTR5'] },
  { name: 'AMD Threadripper 5000', sockets: ['sWRX8'] },
  { name: 'AMD Threadripper 3000', sockets: ['sTRX4', 'sWRX8'] },
  { name: 'AMD Threadripper 2000', sockets: ['TR4'] },
  { name: 'AMD Threadripper 1000', sockets: ['TR4'] },
];

export const SOCKET_NAMES = CPU_SOCKETS.map((socket) => socket.name);
export const GENERATION_NAMES = CPU_GENERATIONS.map((generation) => generation.name);

type Specs = Record<string, string | number | boolean | string[]>;

const socketByName = new Map(CPU_SOCKETS.map((socket) => [socket.name, socket]));
const generationByName = new Map(CPU_GENERATIONS.map((generation) => [generation.name, generation]));

/** "LGA1700" -> "Intel 12th, 13th, 14th Gen"; undefined for other values. */
export function socketHint(name: string): string | undefined {
  return socketByName.get(name)?.fits;
}

export function socketVendor(name: string): Vendor | undefined {
  return socketByName.get(name)?.vendor;
}

function memoryFor(categoryId: string, socketName: unknown): string[] | undefined {
  const socket = socketByName.get(String(socketName ?? ''));
  return categoryId === 'processor' ? socket?.cpuMemory ?? socket?.memory : socket?.memory;
}

/**
 * The memory types that work with the chosen socket, for the memory field of a
 * processor or motherboard; undefined for other fields or an unknown socket.
 */
export function compatibleMemory(categoryId: string | undefined, key: string, specs?: Specs): string[] | undefined {
  const isMemoryField =
    (categoryId === 'processor' && key === 'memorySupport') ||
    (categoryId === 'motherboard' && key === 'memoryType');
  return isMemoryField && categoryId ? memoryFor(categoryId, specs?.socket) : undefined;
}

/**
 * Fills in what a choice in the product form already decides: the generation
 * or chipset sets the socket, and a socket with one memory type sets the memory.
 * A generation or chipset that contradicts a newly chosen socket is cleared.
 */
export function applyPlatformChoice(
  categoryId: string | undefined,
  specs: Specs,
  changedKey: string,
  /** The specs before this change. */
  before: Specs = {}
): Specs {
  if (categoryId !== 'processor' && categoryId !== 'motherboard') return specs;
  const next = { ...specs };

  if (categoryId === 'processor') {
    const generation = generationByName.get(String(next.generation ?? ''));
    if (generation && !generation.sockets.includes(String(next.socket ?? ''))) {
      if (changedKey === 'generation') next.socket = generation.sockets[0];
      else if (changedKey === 'socket') delete next.generation;
    }
  }

  if (categoryId === 'motherboard') {
    const sockets = chipsetSockets(next.chipset);
    if (sockets && !sockets.includes(String(next.socket ?? ''))) {
      if (changedKey === 'chipset') next.socket = sockets[0];
      else if (changedKey === 'socket') delete next.chipset;
    }
  }

  if (changedKey === 'socket' || next.socket !== specs.socket) {
    const memory = memoryFor(categoryId, next.socket);
    if (memory) {
      const key = categoryId === 'processor' ? 'memorySupport' : 'memoryType';
      const current = [next[key] ?? []].flat().map(String);
      // Memory filled in by the previous socket says nothing about this one.
      const wasFilledIn = memoryFor(categoryId, before.socket)?.length === 1;
      const allowed = wasFilledIn ? [] : current.filter((value) => memory.includes(value));
      const value = memory.length === 1 ? [...memory] : allowed;
      if (value.length === 0) delete next[key];
      else next[key] = categoryId === 'processor' ? value : value[0];
    }
  }
  return next;
}

/**
 * Why these specs cannot describe a real processor or motherboard, or null.
 * Values this file does not know are allowed: the shop may add its own.
 */
export function platformConflict(product: {
  name?: string;
  categoryId?: string;
  brandId?: string;
  specs?: Record<string, unknown>;
}): string | null {
  const { categoryId, brandId, specs } = product;
  if (!specs || (categoryId !== 'processor' && categoryId !== 'motherboard')) return null;
  const socket = socketByName.get(String(specs.socket ?? ''));
  if (!socket) return null;

  if (categoryId === 'processor') {
    const brand = String(brandId ?? '').toLowerCase();
    if ((brand === 'intel' || brand === 'amd') && brand !== socket.vendor) {
      return `Socket ${socket.name} is for ${socket.vendor === 'intel' ? 'Intel' : 'AMD'} processors, but the brand is ${brand === 'intel' ? 'Intel' : 'AMD'}.`;
    }
    const generation = generationByName.get(String(specs.generation ?? ''));
    if (generation && !generation.sockets.includes(socket.name)) {
      return `${generation.name} processors use socket ${generation.sockets.join(' or ')}, not ${socket.name}.`;
    }
  }

  const memory = [specs[categoryId === 'processor' ? 'memorySupport' : 'memoryType'] ?? []].flat().map(String);
  if (categoryId === 'motherboard') {
    // Both the chosen chipset and the one in the product's name must fit.
    const read = readBoardName(product.name ?? '');
    for (const [chipset, where] of [[specs.chipset, 'The chipset is'], [read.chipset, 'The product name says']]) {
      const sockets = chipsetSockets(chipset);
      if (sockets && !sockets.includes(socket.name)) {
        return `${where} ${chipset}, which uses socket ${sockets.join(' or ')}, not ${socket.name}.`;
      }
    }
    if (read.memoryType && specs.memoryType && read.memoryType !== specs.memoryType) {
      return `The product name says ${read.memoryType}, but the memory type is ${specs.memoryType}.`;
    }
  }

  const allowed = memoryFor(categoryId, socket.name) ?? [];
  const wrong = memory.filter((value) => /^DDR\d$/.test(value) && !allowed.includes(value));
  if (wrong.length) {
    return `Socket ${socket.name} ${categoryId === 'processor' ? 'processors work' : 'boards work'} with ${allowed.join(' or ')} memory, not ${wrong.join(', ')}.`;
  }
  return null;
}
