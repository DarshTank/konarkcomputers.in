/**
 * Motherboard models for filling in the admin product form. board-models.json
 * holds [name, socket, form factor, memory slots] and comes from
 * github.com/docyx/pc-part-dataset (MIT, Copyright (c) 2021-2025 Doc Oliver),
 * July 2025. Newer boards are read from their name instead. Its maximum memory
 * is left out: BIOS updates have since raised it on many boards.
 */
import type { Product } from '../db/types';
import { chipsetSockets, readBoardName } from './chipsets';
import { compatibleMemory } from './cpu-platforms';

export interface BoardModel {
  name: string;
  socket: string;
  chipset?: string;
  memoryType?: string;
  boardFormFactor?: string;
  memorySlots?: number;
  wifi?: boolean;
  /** Worked out from the name alone, not from the list. */
  fromName?: boolean;
}

type Row = [string, string, string | null, number | null];

const onlyMemory = (socket: string) => {
  const memory = compatibleMemory('motherboard', 'memoryType', { socket });
  return memory?.length === 1 ? memory[0] : undefined;
};

/** Loaded on demand: only the motherboard form needs the list. */
export async function loadBoardModels(): Promise<BoardModel[]> {
  const rows = (await import('./board-models.json')).default as Row[];
  return rows.map(([name, socket, formFactor, slots]) => {
    const read = readBoardName(name);
    return {
      name,
      socket,
      chipset: read.chipset,
      memoryType: onlyMemory(socket) ?? read.memoryType,
      boardFormFactor: formFactor ?? undefined,
      memorySlots: slots ?? undefined,
      wifi: read.wifi,
    };
  });
}

/** A board that is not in the list, from what its name says; needs a known chipset. */
export function boardFromName(name: string): BoardModel | undefined {
  const read = readBoardName(name);
  const sockets = chipsetSockets(read.chipset);
  if (sockets?.length !== 1) return undefined;
  return { ...read, name: name.trim(), socket: sockets[0], memoryType: onlyMemory(sockets[0]) ?? read.memoryType, fromName: true };
}

const normalize = (text: string) =>
  text
    .toLowerCase()
    .replace(/\s(e-atx|matx|atx|mini-itx)?\s*motherboard\b.*/, '')
    .replace(/[^a-z0-9+]/g, '');

/** Finds "MSI PRO B760M-E DDR4", also when written "... mATX Motherboard (LGA1700, ...)". */
export function findBoardModel(models: BoardModel[], text: string): BoardModel | undefined {
  const wanted = normalize(text);
  return wanted ? models.find((model) => normalize(model.name) === wanted) : undefined;
}

const FILLED = ['chipset', 'memoryType', 'boardFormFactor', 'memorySlots', 'wifi'] as const;
/** Specs of one particular board that no list or name provides. */
const OWN = ['m2Slots', 'maxMemoryGb', 'modelNumber', 'color'];

/** The specs with everything known about the board filled in. */
export function applyBoardModel(specs: Product['specs'], model: BoardModel, productName: string): Product['specs'] {
  // Re-picking the product's own board keeps what the shop entered itself.
  const next = normalize(productName) === normalize(model.name) ? { ...specs } : clearBoardModel(specs);
  next.socket = model.socket;
  for (const key of FILLED) {
    const value = model[key];
    if (value !== undefined) next[key] = value;
  }
  return next;
}

/** The specs without those that belong to one particular board. */
export function clearBoardModel(specs: Product['specs']): Product['specs'] {
  const next = { ...specs };
  for (const key of [...FILLED, ...OWN]) delete next[key];
  return next;
}

/** What is not known about a board, in words for the form. */
export function missingFromBoard(model: BoardModel): string[] {
  return [
    !model.memoryType && 'memory type (DDR4 or DDR5, very important)',
    !model.boardFormFactor && 'form factor',
    !model.chipset && 'chipset',
    !model.memorySlots && 'memory slots',
    'M.2 slots',
    !model.wifi && 'Wi-Fi',
  ].filter((field): field is string => Boolean(field));
}
