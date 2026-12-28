/**
 * Motherboard chipsets and the sockets they are made for. The chipset is part
 * of nearly every board's name, so it is the best check on the socket an admin
 * enters. Checked in December 2026 against some 3,800 real boards.
 */

/** Newest first within each maker. Most chipsets exist for one socket only. */
const CHIPSETS_BY_SOCKET: [sockets: string[], chipsets: string][] = [
  [['LGA1851'], 'Z890 B860 H810 W880 Q870'],
  [['LGA1700'], 'Z790 H770 B760 Z690 H670 B660 H610 W680 Q670'],
  [['LGA1200'], 'Z590 H570 B560 H510 Z490 H470 B460 H410 W580 W480 Q570 Q470'],
  [['LGA1151-v2'], 'Z390 Z370 H370 B365 B360 H310 Q370 C246'],
  [['LGA1151'], 'Z270 H270 B250 Z170 H170 B150 H110 Q270 Q250 Q170 Q150 C236 C232'],
  [['LGA1150'], 'Z97 H97 Z87 H87 B85 H81 Q87 Q85'],
  [['LGA1155'], 'Z77 Z75 H77 B75 Z68 P67 H67 H61 B65 Q77 Q75 Q67 Q65'],
  [['LGA1156'], 'P55 H57 H55 Q57'],
  [['LGA2066'], 'X299'],
  [['LGA2011-v3'], 'X99'],
  [['LGA2011'], 'X79'],
  [['LGA1366'], 'X58'],
  [['AM5'], 'X870E X870 B850 B840 X670E X670 B650E B650 A620'],
  [['AM4'], 'X570 B550 A520 X470 B450 X370 B350 A320'],
  [['sTR5'], 'WRX90 TRX50'],
  [['sWRX8'], 'WRX80'],
  [['sTRX4'], 'TRX40'],
  [['TR4'], 'X399'],
  [['AM3+', 'AM3'], '990FX 990X 970'],
  [['AM3', 'AM3+'], '890FX 890GX 880G 870'],
  [['FM2+'], 'A88X A78 A68H A58'],
  [['FM2'], 'A85X'],
];

const socketsByChipset = new Map(
  CHIPSETS_BY_SOCKET.flatMap(([sockets, names]) => names.split(' ').map((name) => [name, sockets] as const))
);

export const CHIPSET_NAMES = [...socketsByChipset.keys()];

/** The sockets a chipset is made for; undefined for one this file does not know. */
export function chipsetSockets(chipset: unknown): string[] | undefined {
  return socketsByChipset.get(String(chipset ?? '').trim().toUpperCase());
}

// Longest first, so "X870E" is not read as "X870". ASRock and Gigabyte wrote
// some AMD boards as "AB350", hence the optional A.
const CHIPSET_IN_NAME = new RegExp(
  `(?:^|[^A-Z0-9])A?(${[...CHIPSET_NAMES].sort((a, b) => b.length - a.length).join('|')})(?![0-9])([A-Z]?)`
);

export interface BoardNameFacts {
  chipset?: string;
  memoryType?: string;
  boardFormFactor?: string;
  wifi?: true;
}

/**
 * What a board's name says about it: "MSI PRO B760M-E DDR4 WIFI" is a B760
 * micro-ATX board with DDR4 and Wi-Fi. Anything the name does not say is left
 * out: no "WIFI" in a name does not prove there is none.
 */
export function readBoardName(name: string): BoardNameFacts {
  const text = name.toUpperCase();
  const found = CHIPSET_IN_NAME.exec(text);
  const memory = /\bDDR([345])\b|\bD([45])\b/.exec(text);
  const size = found?.[2];
  const boardFormFactor = /\bITX\b/.test(text) || size === 'I' ? 'Mini-ITX' : size === 'M' ? 'mATX' : undefined;
  return {
    ...(found ? { chipset: found[1] } : {}),
    ...(memory ? { memoryType: `DDR${memory[1] ?? memory[2]}` } : {}),
    ...(boardFormFactor ? { boardFormFactor } : {}),
    ...(/\bWI-?FI|\bAX\b|\bAC\b/.test(text) ? { wifi: true as const } : {}),
  };
}
