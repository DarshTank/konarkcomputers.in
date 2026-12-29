/**
 * Turns a customer's message, or the text read from their picture, into clean
 * lower-case lines the parser can work with: one spelling per unit, common
 * reading mistakes put right, prices, phone numbers and chat stamps removed.
 */

export interface CleanLine {
  /** As the customer wrote it, for showing beside the match. */
  original: string;
  text: string;
  /** Quantity from a price table ("... 2 5,000.00 10,000.00"). */
  qtyHint?: number;
}

export interface CleanMessage {
  lines: CleanLine[];
  budgetPaise?: number;
}

/** Letters a picture reader confuses with digits. */
const LOOKALIKE: Record<string, string> = { o: '0', q: '0', i: '1', l: '1', '|': '1', z: '2', s: '5', b: '8' };
export const digitsFromLookalikes = (text: string) => text.replace(/[oqil|zsb]/g, (c) => LOOKALIKE[c]);

const CPU_NUMBER = /^(?:[2-9]\d{3}|1[0-4]\d{3})$/;

function fixReadingMistakes(text: string): string {
  return (
    text
      // Memory type: "DDR 5", "DDRS", "DDRS5", "DOR4"
      .replace(/\b(?:ddr|dor|odr|0dr|dd)[\s-]?([2345])(?=\b|[a-z])/g, 'ddr$1 ')
      .replace(/\bddrs5?\b/g, 'ddr5')
      .replace(/\bddra4?\b/g, 'ddr4')
      .replace(/\bpc[il1|][\s-]?e(?=\b|\d)|\bpci[\s-]express\b/g, 'pcie ')
      .replace(/\bnvm[eoc]?\b|\bn(?:y|w|vr?|vi)(?:me|ne|rne|nne)\b|\bn\.?v\.?m\.?e\b/g, 'nvme')
      .replace(/\bm[\s.-]?2\b(?!\s*(?:gb|tb))/g, 'm.2')
      .replace(/\b(?:5sd|s5d|55d|ss0|sso)\b/g, 'ssd')
      // "l6GB", "5l2 GB", "65OW": at least one real digit must be there.
      .replace(/\b([0-9oilsbz|]{2,5})\s?(gb|tb|mhz|hz|watts?|w)\b/g, (whole, digits, unit) =>
        /\d/.test(digits) ? digitsFromLookalikes(digits) + unit : whole
      )
      .replace(/\bgen\s?[da]\b/g, 'gen4')
      .replace(/^m8\b/, 'mb')
      .replace(/\b2([4-7]90)\b(?!\s*(?:mhz|w\b|gb|\/-))/g, 'z$1')
      // "15 14400F", "17 12700": the i was read as 1
      .replace(/(?<!\d\s?)\b1([3579])\s+(?=(?:1[0-4]\d{3}(?:kf|ks|k|f|t)?|[6-9]\d{3}(?:kf|k|f))\b)/g, 'i$1 ')
      .replace(/\brg8\b/g, 'rgb')
      .replace(/\b(?:5mps|smp5|5mp5)\b/g, 'smps')
      .replace(/\bp5u\b/g, 'psu')
      .replace(/\bm5[i1l]\b|\bms[1l]\b/g, 'msi')
      .replace(/\brarn\b/g, 'ram')
      .replace(/\bb\s?gb\b/g, '8gb')
      .replace(/\bant[\s-]?esp\w*(?:\s?ports?)?\b|\bant\s+e(?=\w*[pt])\w{3,8}\b/g, 'ant esports')
      .replace(/\bgo1d\b/g, 'gold')
      .replace(/\b[li|]\s?tb\b/g, '1tb')
      .replace(/\b(\d)\s?x\s?[li|](\d)\s?gb\b/g, '$1x1$2gb')
      .replace(/\bxb([67])0(e?)\b/g, 'x8$10$2')
      .replace(/\bcoo?l[eo]r\s?mas\w+\b/g, 'cooler master')
      // "650b", as sellers shorten it
      .replace(/\b([4-9]50|1000)\s?b\b/g, '$1w bronze')
      // "16G8", "1T8"
      .replace(/\b(\d{1,4})\s?g8\b/g, '$1gb')
      .replace(/\b(\d)\s?t8\b/g, '$1tb')
      // Chipsets: "B55OM", "H6l0"
      .replace(/\b([abhxz])([0-9oils]{3})(m?e?)\b/g, (whole, letter, digits, rest) =>
        (digits.match(/\d/g)?.length ?? 0) >= 2 && /[1-9]0$/.test(digitsFromLookalikes(digits)) ? letter + digitsFromLookalikes(digits) + rest : whole
      )
      .replace(/(?<!(?:rx|xeon|quad|fx|rs)\s?)\b8(450|550|650|760|850|860)(m?)\b(?!\s*(?:mhz|w\b|va|\/-))/g, 'b$1$2')
      // Graphics: "RTX3060", "RTX S060", "RTX 3O6O Ti"
      .replace(/\b(rtx|gtx|rx|gt)[\s-]*([0-9oqilsbz]{3,4})(?=\b|ti|xt|super|gre)/g, (whole, family, digits) =>
        (digits.match(/\d/g)?.length ?? 0) >= 2 ? `${family} ${digitsFromLookalikes(digits)} ` : whole
      )
      // Intel: "l5-12400F", "iS-l2400F", "15-12400F"
      .replace(
        /(^|[^a-z0-9])([il1|])\s?([3579s])(\s?-\s?|\s?)([0-9oilsbz]{4,5}?)(kf|ks|k|f|t)?(?=[^a-z0-9]|$)/g,
        (whole, before, first, tier, gap, digits, suffix) => {
          const number = digitsFromLookalikes(digits);
          if (!CPU_NUMBER.test(number)) return whole;
          if (first !== 'i' && !gap.includes('-')) return whole;
          return `${before}i${tier === 's' ? '5' : tier} ${number}${suffix ?? ''}`;
        }
      )
      .replace(/\bi\s([3579])(?=\s+(?:\d{4,5}|\d{1,2}\s?th|processor|cpu|gen))/g, 'i$1')
      .replace(/\bcore\s?i\s?([3579])/g, 'core i$1')
      // Ryzen in all its spellings, and "R5 5600"
      .replace(/\b(?:ryzen|ryzon|ryzan|ryzn|ryzem|rizen|rizon|raizen|rayzen|reyzen|razen|rysen|rysen|rvzen|ryzcn|ryzer|ryzeen|ryzeon|ryazen)(?=\b|[3579])/g, 'ryzen ')
      .replace(/\br([3579])[\s-]+([0-9oils][0-9oilsb]{3})(x3d2?|xt|x|gt|ge|g|f)?\b/g, (whole, tier, digits, suffix) =>
        (digits.match(/\d/g)?.length ?? 0) >= 2 ? `ryzen ${tier} ${digitsFromLookalikes(digits)}${suffix ?? ''}` : whole
      )
      .replace(/\brs\s+(?=[3-9]\d{3}(?:x3d|x|g|gt|f)\b)/g, 'ryzen 5 ')
      .replace(/\bryzen\s+s(?=\s+\d{4})/g, 'ryzen 5')
      .replace(/\b(ryzen\s+[3579])\s?-?\s?([0-9oilsbz]{4})(x3d2?|xt|x|gt|ge|g|f)?\b/g, (whole, name, digits, suffix) =>
        (digits.match(/\d/g)?.length ?? 0) >= 2 ? `${name} ${digitsFromLookalikes(digits)}${suffix ?? ''}` : whole
      )
      .replace(/\br([3579])[\s-]?(?=\d{4}(?:x3d|xt|x|ge|gt|g|f)?\b)/g, 'ryzen $1 ')
      .replace(/\bryzen\s+([3579])\s?-\s?(?=\d{4})/g, 'ryzen $1 ')
      .replace(/\br([3579])(?=\s+(?:processor|cpu|\d(?:st|nd|rd|th)))/g, 'ryzen $1')
      .replace(/(\d{4})\s+(x3d2?|xt|x|ge|g|f)(?=\s|$)/g, (whole, digits, suffix) =>
        /^[3-9]/.test(digits) ? `${digits}${suffix}` : whole
      )
  );
}

function unifyUnits(text: string): string {
  return (
    text
      .replace(/(\d)\s*gigabytes?(?=\s*(?:of\s|ram|ssd|memory|ddr|nvme|hard))/g, '$1gb')
      .replace(/(\d)\s*(?:g\.?\s?b\b\.?|gigs?\b|giga\b|jb\b)/g, '$1gb')
      .replace(/\b(2|4|8|16|32|64)\s?g(?=\s|$)/g, '$1gb')
      .replace(/(\d)\s*(?:t\.?\s?b\b\.?|tera\s?bytes?\b|terra\b|tera\b)/g, '$1tb')
      .replace(/(?<!\dc[\s/]?)(?<![\d./])\b([1248])\s?t(?=\s|$)/g, '$1tb')
      .replace(/(\d)(gb|tb)(?=[a-wyz])/g, '$1$2 ')
      .replace(/(\d{4,5})\s*(?:-|to|\/)\s*(\d{4,5})\s*(?:mhz|mt\s?\/?\s?s|mts|bus)\b/g, '$1-$2mhz')
      .replace(/(\d{3,5})\s*(?:mhz|mt\s?\/?\s?s|mts|megahertz|bus\b|fsb\b)/g, '$1mhz')
      .replace(/(?<![a-z\d.])(\d{2,4})\s*(?:watts?|wats?|wt|w)\b(?!\/)/g, '$1w ')
      .replace(/(\d{2}(?:\.\d{1,2})?)\s*-?\s*(?:inch(?:es)?|inc|"|'')(?=[^a-z]|$)/g, '$1inch ')
      .replace(/\b(2\.5|3\.5)\s*-?\s*(?:inch(?:es)?|"|'')?(?=\s|$)/g, '$1inch ')
      .replace(/(\d{2,3})\s*(?:hz|hertz)\b/g, '$1hz ')
      .replace(/(\d{3,4})\s*va\b/g, '$1va ')
      .replace(/(\d{2,3})\s*mm\b/g, '$1mm ')
      .replace(/\b80\s?\+|\b80\s*plus\b/g, ' 80plus ')
      .replace(/\b(\d{1,2})\s*(?:st|nd|rd|th)?\s*[\s-]?gen(?:eration|ration|aration)?\b/g, '$1thgen ')
      .replace(/\bgen(?:eration)?\s*-?\s*(\d{1,2})\b/g, 'gen$1 ')
  );
}

const AMOUNT = String.raw`(?:₹|rs\.?|inr)?\s*(\d[\d,]*(?:\.\d+)?)\s*(k|thousand|hazaa?r|hajaa?r|lakhs?|lacs?)?`;
const BUDGET_PATTERNS = [
  new RegExp(String.raw`(?:budget|under|within|up\s?to|below|max(?:imum)?|around|approx\w*|less than)\s*(?:is|of|in|:|-|=|around|about|approx\w*|under|max)*\s*${AMOUNT}(?!\s*(?:gb|tb|w\b|mhz|hz|inch|th|va))`),
  new RegExp(String.raw`${AMOUNT}\s*(?:\/-|rs\.?|rupees)?\s*(?:ka\s+|nu\s+|no\s+|ni\s+)?(?:budget|tak\b|ke andar|ki range|range|sudhi)`),
];

function readBudget(text: string): number | undefined {
  for (const pattern of BUDGET_PATTERNS) {
    const found = pattern.exec(text);
    if (!found) continue;
    const unit = found[2] ?? '';
    const scale = /^(?:k|th|ha)/.test(unit) ? 1000 : /^la/.test(unit) ? 100000 : 1;
    const rupees = Number(found[1].replace(/,/g, '')) * scale;
    // Anything smaller is a size or a model number, not a computer budget.
    if (rupees >= 5000 && rupees <= 2_000_000) return Math.round(rupees * 100);
  }
  return undefined;
}

/** Removes money amounts; `found` tells whether the line had a price column. */
function stripPrices(text: string): { text: string; found: boolean } {
  let found = false;
  const drop = () => {
    found = true;
    return ' ';
  };
  let next = text
    .replace(/(?:₹|\brs\b\.?|\binr\b|\brupees\b)\s*:?\s*\d[\d,osbil]*(?:\.\d+)?\s*(?:\/-|\/=|k\b)?/g, drop)
    .replace(/\b\d[\d,]*(?:\.\d{1,2})?\s*(?:\/-|\/=|rs\b\.?|rupees\b|rupaye\b)/g, drop)
    .replace(/(?:^|(?<=\s))\d{1,3}(?:,\d{2,3})+(?:\.\d{1,2})?(?=\s|$)/g, drop)
    .replace(/(?:^|(?<=\s))\d{2,7}\.\d{2}(?=\s|$)/g, drop);
  // "Ant Esports cabinet - 2500": a bare amount at the end, unless what comes
  // before it is waiting for its number ("i5 - 12400", "RTX - 3060").
  const tail = /^(.*\S)\s*[-=:@]\s*\d{4,6}\s*$/.exec(next);
  if (tail && /\s|\d/.test(tail[1]) && !/(?:i[3579]|ryzen(?: [3579])?|ultra [579]|processor|cpu|rtx|gtx|rx|ram|ddr\d)\s*$/.test(tail[1])) {
    next = tail[1];
    found = true;
  }
  return { text: next, found };
}

const CHAT_STAMP =
  /^\s*\[?\s*\d{1,2}[/.-]\d{1,2}[/.-]\d{2,4},?\s+\d{1,2}[:.]\d{2}(?:[:.]\d{2})?\s*(?:[ap]\.?\s?m\.?)?\s*\]?\s*-?\s*(?:[^:]{1,40}:\s)?/i;
/** Nothing but a sum: a line that also names parts is kept. */
const isTotal = (text: string) => TOTAL_LINE.test(text) && (stripPrices(text).text.match(/[a-z]{3,}/g) ?? []).length <= 3;
const TOTAL_LINE = /^\W*(?:sub\s?-?\s?total|grand\s?total|total|net\s?amount|amount|round\s?off|discount|[cs]?gst|igst|tax|balance|advance)\b/;

/** One line: lower case, plain punctuation, single spelling per unit. */
export function cleanText(raw: string): string {
  const plain = raw
    .replace(/[™®©]/g, ' ')
    .replace(/(?<=\S)\s*\t\s*(?=\S)/g, ' | ')
    .replace(/(\d)\uFE0F?\u20E3/g, '$1) ')
    .normalize('NFKC')
    .replace(/[\u200B-\u200F\u2060\uFEFF\uFE0F]/g, '')
    .replace(/[“”„″‟]/g, '"')
    .replace(/[‘’‚′`]/g, "'")
    .replace(/[‐‑‒–—−]/g, '-')
    .replace(/[×✕✖]/g, 'x')
    .replace(/\p{Extended_Pictographic}/gu, ' ')
    .toLowerCase()
    .replace(/https?:\/\/\S+|www\.\S+|\S+@\S+\.\S+/g, ' ')
    .replace(/(?:\+?91[\s-]?)?(?<!\d)[6-9]\d{4}[\s-]?\d{5}(?!\d)/g, ' ')
    // Chat times, also as a picture reader sees them: "4:15 PM", "415PM", "415M"
    .replace(/\b(?:[01]?\d|2[0-3])[:.]?[0-5]\d\s?[ap]\.?m\b\.?|\s(?:[01]?\d|2[0-3]):?[0-5]\dm\s*$|^\s*(?:[01]?\d|2[0-3]):?[0-5]\dm(?:\s[a-z]{1,2})?\s*$/g, ' ')
    .replace(/(\d{4,5})[¢€£]/g, '$1f')
    .replace(/(\d(?:\s?gb|\s?tb)?)\s*\*\s*(?=\d)/g, '$1x')
    .replace(/[*_~]+/g, ' ')
    // Commas inside brackets do not separate parts.
    .replace(/\(([^)]*)\)/g, (_, inside: string) => ` ${inside.replace(/[,;|]|\s\/\s/g, ' ')} `)
    // One word, as in the product names: "T705 w/Heatsink".
    .replace(/\b(?:w\/\s*|with\s+)heat\s?sink\b/g, 'wheatsink')
    .replace(/[()[\]{}]/g, ' ');
  const weighed = /thermal/.test(plain) ? plain.replace(/\b\d+\s?g(?:ms?|rams?)?\b/g, ' ') : plain;
  return unifyUnits(fixReadingMistakes(unifyUnits(weighed))).replace(/[ \u00A0]+/g, ' ').trim();
}

const BULLET = /^[\s\-–•·▪▫◦●○■□►▶→>✓✔☑➤➢+#.]+(?=\S)/;

/** "1  Processor", "3 | 8GB DDR4 RAM" */
const ROW_NUMBER = /^\s*(\d{1,2})\s*(?:\s|\|)\s*(?=[a-z]|\d+\s?[gt]b)(?!x\s*\d)/i;
const TABLE_ROW = /^\s*(\d{1,2})\s*[\t|]\s*(?=\S)/;

export function cleanMessage(raw: string): CleanMessage {
  const originals = raw
    .slice(0, 20_000)
    .split(/\r?\n/)
    .map((line) => line.replace(CHAT_STAMP, '').trim())
    // "2) Motherboard", "3. RAM": list numbers, not quantities.
    .map((line) => line.replace(/^\(?\d{1,2}\s?\)\s*(?=\S)|^\d{1,2}\s?[.:\]]\s*(?=[^\d\s])|^\d{1,2}\s?[.:]\s+(?=\d)/, ''))
    .filter(Boolean)
    .slice(0, 300);

  let budgetPaise: number | undefined;
  // "1 Processor / 2 Motherboard / 3 RAM" is numbering; "2 monitors" is not.
  const table = originals.some((line) => TABLE_ROW.test(line));
  const rowNumber = table ? TABLE_ROW : ROW_NUMBER;
  const leading = originals.map((line) => rowNumber.exec(line)?.[1]).filter(Boolean).map(Number);
  const numbered = leading.length >= (table ? 2 : 3) && leading.every((n, i) => (i === 0 ? n <= 2 : n === leading[i - 1] + 1));

  const lines: CleanLine[] = [];
  for (const original of originals) {
    let text = cleanText(numbered ? original.replace(rowNumber, '') : original).replace(BULLET, '');
    budgetPaise ??= readBudget(text);
    if (isTotal(text)) continue;

    if (budgetPaise) for (const pattern of BUDGET_PATTERNS) text = text.replace(pattern, ' ');
    const priced = stripPrices(text);
    text = priced.text.replace(BULLET, '').trim();

    let qtyHint: number | undefined;
    if (priced.found) {
      const qty = /^(.*\S)\s+(\d{1,2})\s*$/.exec(text);
      if (qty && Number(qty[2]) >= 1 && !/(?:ryzen|ultra|ddr|gen|i)\s*$/.test(qty[1])) {
        text = qty[1];
        qtyHint = Number(qty[2]);
      }
    }
    text = text.replace(/\s+/g, ' ').trim();
    if (text) lines.push({ original, text, ...(qtyHint ? { qtyHint } : {}) });
  }
  return { lines, ...(budgetPaise ? { budgetPaise } : {}) };
}
