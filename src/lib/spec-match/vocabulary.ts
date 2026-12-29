/**
 * The words customers use for computer parts and brands, and what the shop's
 * own catalogue adds to them. Model names are not listed here: they are learnt
 * from the products, so a new product is recognised as soon as it is added.
 */
import type { Product } from '../db/types';

export type PartKind =
  | 'processor'
  | 'motherboard'
  | 'ram'
  | 'ssd'
  | 'hdd'
  | 'external-drive'
  | 'graphics-card'
  | 'power-supply'
  | 'cabinet'
  | 'cabinet-fan'
  | 'cpu-cooler'
  | 'monitor'
  | 'keyboard'
  | 'usb-mouse'
  | 'webcam'
  | 'ups'
  | 'laptop-charger'
  | 'laptop-battery'
  | 'laptop-screen'
  | 'laptop-keyboard'
  | 'other';

export const KIND_LABELS: Record<PartKind, string> = {
  processor: 'Processor',
  motherboard: 'Motherboard',
  ram: 'RAM',
  ssd: 'SSD',
  hdd: 'Hard disk',
  'external-drive': 'External drive',
  'graphics-card': 'Graphics card',
  'power-supply': 'Power supply (SMPS)',
  cabinet: 'Cabinet',
  'cabinet-fan': 'Cabinet fan',
  'cpu-cooler': 'CPU cooler',
  monitor: 'Monitor',
  keyboard: 'Keyboard',
  'usb-mouse': 'Mouse',
  webcam: 'Webcam',
  ups: 'UPS',
  'laptop-charger': 'Laptop charger',
  'laptop-battery': 'Laptop battery',
  'laptop-screen': 'Laptop screen',
  'laptop-keyboard': 'Laptop keyboard',
  other: 'Other item',
};

export function categoriesOf(kind: PartKind, laptop = false): string[] {
  if (kind === 'ram') return [laptop ? 'ram-laptop' : 'ram-desktop'];
  if (kind === 'ssd') return ['ssd-nvme', 'ssd-sata'];
  if (kind === 'hdd') return ['hdd-internal'];
  return kind === 'other' ? [] : [kind];
}

export function kindOfCategory(categoryId: string): PartKind {
  if (categoryId.startsWith('ram-')) return 'ram';
  if (categoryId.startsWith('ssd-')) return 'ssd';
  if (categoryId === 'hdd-internal') return 'hdd';
  return categoryId in KIND_LABELS ? (categoryId as PartKind) : 'other';
}

/** Things customers ask for that the shop has no category for. */
export const OTHER_LABELS: [RegExp, string][] = [
  [/\bmouse\s?pads?\b/g, 'Mouse pad'],
  [/\bmemory\s?cards?\b|\bsd\s?cards?\b/g, 'Memory card'],
  [/\bpen\s?drives?\b|\busb\s?drives?\b|\bflash\s?drives?\b/g, 'Pen drive'],
  [/\bwi-?\s?fi\s?(?:cards?|adapters?|adaptors?|dongles?|receivers?)\b|\bbluetooth\s?(?:dongle|adapter)s?\b/g, 'Wi-Fi / Bluetooth adapter'],
  [/\b(?:lan|network|ethernet)\s?cards?\b/g, 'Network card'],
  [/\bsound\s?cards?\b/g, 'Sound card'],
  [/\bcapture\s?cards?\b/g, 'Capture card'],
  [/\b(?:hdmi|vga|dp|display\s?port|lan|usb|power|sata|extension|riser)\s?(?:cables?|cords?)\b|\bcables?\b/g, 'Cable'],
  [/\bextension\s?boards?\b|\bspike\s?(?:guard|buster)s?\b/g, 'Extension board'],
  [/\boperating\s?system\b|\bwindows\s?(?:7|8|10|11)?\b(?:\s?(?:pro|home))?|\bwin\s?(?:10|11)\b|\bos\b/g, 'Operating system'],
  [/\b(?:ms|microsoft)\s?office\b/g, 'MS Office'],
  [/\banti\s?-?\s?virus\b|\bquick\s?heal\b/g, 'Antivirus'],
  [/\bhead\s?(?:sets?|phones?)\b|\bear\s?phones?\b/g, 'Headphones'],
  [/\bspeakers?\b|\bsound\s?bars?\b/g, 'Speaker'],
  [/\bprinters?\b/g, 'Printer'],
  [/\brouters?\b|\bmodems?\b/g, 'Router'],
  [/\b(?:dvd|cd)\s?(?:writer|drive|rw|rom)s?\b|\boptical\s?drives?\b/g, 'DVD writer'],
  [/\bcctv\b|\bdvrs?\b|\bnvrs?\b/g, 'CCTV'],
  [/\bprojectors?\b/g, 'Projector'],
  [/\bgame\s?pads?\b|\bjoy\s?sticks?\b/g, 'Gamepad'],
  [/\bmicrophones?\b|\bmics?\b/g, 'Microphone'],
  [/\b(?:cmos|bios)\s?batter(?:y|ies)\b/g, 'CMOS battery'],
  [/\bups\s?batter(?:y|ies)\b/g, 'UPS battery'],
  [/\btablets?\b/g, 'Tablet'],
  [/\b(?:monitor|laptop|gpu)\s?(?:stands?|arms?|holders?|bags?)\b/g, 'Stand / bag'],
];

/** Names of the parts, most specific first: the first match claims the text. */
export const KIND_WORDS: [RegExp, PartKind][] = [
  [/\bthermal\s?(?:paste|compound|grease)\b/g, 'cpu-cooler'],
  [/\blaptop\s(?:[a-z0-9-]+\s){0,3}?(?:chargers?|adapters?|adaptors?)\b|\b(?:chargers?|adapters?|adaptors?)\b/g, 'laptop-charger'],
  [/\blaptop\s(?:[a-z0-9-]+\s){0,3}?batter(?:y|ies)\b|\bbatter(?:y|ies)\b/g, 'laptop-battery'],
  [/\blaptop\s(?:[a-z0-9-]+\s){0,3}?(?:screens?|displays?|panels?)\b/g, 'laptop-screen'],
  [/\blaptop\s(?:[a-z0-9-]+\s){0,3}?keyboards?\b/g, 'laptop-keyboard'],
  [/\b(?:external|portable|usb)\s(?:[a-z0-9.]+\s){0,2}?(?:hdds?|hard\s?-?\s?(?:disks?|drives?)|ssds?|drives?|storage)\b/g, 'external-drive'],
  [/\b(?:cabinet|case|chassis)\s?(?:and|&|\+|with|\/)\s?(?:\d\s?)?(?:rgb\s|argb\s)?fans?\b/g, 'cabinet'],
  [/\b(?:cpu|processor)\s?(?:air\s|liquid\s)?(?:coolers?|cooling|fans?|heat\s?sinks?)\b|\b(?:air|liquid|water|tower|aio|stock)\s(?:cpu\s)?(?:coolers?|cooling)\b|\bheat\s?sinks?\b|\baio\b|\bcoolers?\b|\bcooling\s?system\b/g, 'cpu-cooler'],
  [/\b(?:cabinet|case|chassis|cooling|exhaust|rgb|argb)\sfans?\b/g, 'cabinet-fan'],
  [/\bpower\s?-?\s?suppl(?:y|ies)(?:\s?units?)?\b|\bpsus?\b|\bsmps\b|\bpower\s?units?\b/g, 'power-supply'],
  [/\bgraphics?\s?-?\s?cards?\b|\bvideo\s?cards?\b|\bvga\s?cards?\b|\bg\.?p\.?u\b|\bgraphics?\b/g, 'graphics-card'],
  [/\bmother\s?-?\s?boards?\b|\bmain\s?boards?\b|\bmobos?\b|\bm\/b\b|(?<!\d\s?)\bmb\b/g, 'motherboard'],
  [/\bhdds?\b|\bhard\s?-?\s?(?:disks?|disc|drives?)\b|\bharddisks?\b/g, 'hdd'],
  [/\bssds?\b|\bsolid\s?state(?:\s?drives?)?\b|\bnvme\b|\bm\.2\b(?!\s?slots?)/g, 'ssd'],
  [/\brams?\b|\bmemory\b|\b(?:so|u)?-?dimms?\b/g, 'ram'],
  [/\b(?:pc|computer|cpu|atx|gaming|mid\s?tower|tower)\s?cases?\b|\bcabinets?\b|\bchassis\b|(?<!in\s)\bcases?\b|\bcasings?\b|\bmid\s?-?\s?tower\b/g, 'cabinet'],
  [/\bprocessors?\b|\bc\.?p\.?u\b/g, 'processor'],
  [/\bweb\s?cam(?:era)?s?\b/g, 'webcam'],
  [/\bmonitors?\b|\bdisplays?\b(?!\s?port)|\b(?:led|lcd|tft)\s?(?:monitors?|screens?|displays?)?\b|\bscreens?\b/g, 'monitor'],
  [/\bkey\s?-?\s?boards?\b|\bkbd?\b/g, 'keyboard'],
  [/\bmouses?\b|\bmice\b/g, 'usb-mouse'],
  [/\bu\.?p\.?s\b/g, 'ups'],
  [/\bfans?\b/g, 'cabinet-fan'],
  [/\bexternal\b|\bportable\b/g, 'external-drive'],
];

/** Written form -> brand id. Brands of the shop's own list are added to these. */
const BRAND_ALIASES: Record<string, string> = {
  wd: 'western-digital',
  'western digital': 'western-digital',
  'cooler master': 'cooler-master',
  coolermaster: 'cooler-master',
  'g.skill': 'g-skill',
  'g skill': 'g-skill',
  gskill: 'g-skill',
  'ant esports': 'ant-esports',
  'ant esport': 'ant-esports',
  antesports: 'ant-esports',
  ant: 'ant-esports',
  'lian li': 'lian-li',
  lianli: 'lian-li',
  'deep cool': 'deepcool',
  'super flower': 'super-flower',
  'be quiet': 'be-quiet',
  zeb: 'zebronics',
  zebronic: 'zebronics',
  zebster: 'zebronics',
  tvs: 'tvse',
  logi: 'logitech',
  nvidia: 'nvidia',
  geforce: 'nvidia',
  radeon: 'amd',
  // Sub-brands; the word itself also counts towards the product's name.
  rog: 'asus',
  tuf: 'asus',
  aorus: 'gigabyte',
  xpg: 'adata',
  alienware: 'dell',
  thinkpad: 'lenovo',
  ideapad: 'lenovo',
  inspiron: 'dell',
  latitude: 'dell',
  vostro: 'dell',
  pavilion: 'hp',
  probook: 'hp',
  elitebook: 'hp',
  vivobook: 'asus',
  aspire: 'acer',
};
/** Sub-brand words that say more than the brand, so they stay part of the name. */
export const SUB_BRANDS = new Set(
  'rog tuf aorus xpg alienware thinkpad ideapad inspiron latitude vostro pavilion probook elitebook vivobook aspire'.split(' ')
);

/** Known brands the shop may not sell, so they are not mistaken for models. */
const FOREIGN_BRANDS =
  'galax colorful palit gainward xfx biostar transcend hynix hikvision hiksemi consistent geonix circle frontech iball intex fingers portronics boat jbl tplink tp-link dlink d-link netgear epson canon brother apc luminous microtek vguard amkette quantum lapcare enter foxin mercury simmtronics ocpc klevv addlink netac addgame cougar gamdias montech aerocool gamemax jonsbo hyte nzxt fsp enermax silverstone id-cooling idcooling jonsbo scythe steelseries hyperx cosmicbyte evofox marvo ambrane honeywell quantum xiaomi mi realme oneplus vu infinix nec eizo iiyama';

export const canon = (word: string) => word.toLowerCase().replace(/[^a-z0-9]+/g, '');

/** The pieces of a name in order: "MSI B650M-A" gives msi, b650m, a. */
export const nameParts = (text: string): string[] =>
  text.toLowerCase().replace(/g\.skill/g, 'gskill').split(/[^a-z0-9.]+/).map(canon).filter(Boolean);

/** The pieces, and each word without its punctuation: also b650ma. */
export function nameWords(text: string): string[] {
  return [...new Set([...nameParts(text), ...text.toLowerCase().split(/\s+/).map(canon).filter(Boolean)])];
}

export interface Vocabulary {
  /** Written brand -> brand id. */
  brands: Map<string, string>;
  /** Kinds of part each brand is sold for. */
  brandKinds: Map<string, Set<PartKind>>;
  /** Name words found in one kind of part only, e.g. "ag400" -> cpu-cooler. */
  modelKinds: Map<string, PartKind>;
  /** For each kind, how many products carry a name word. */
  wordCounts: Map<PartKind, Map<string, number>>;
  kindSizes: Map<PartKind, number>;
}

type VocabularyProduct = Pick<Product, 'name' | 'categoryId' | 'brandId' | 'brandName'> & { specs?: Product['specs'] };

export function buildVocabulary(products: VocabularyProduct[], brandNames: { id: string; name: string }[] = []): Vocabulary {
  const brands = new Map<string, string>();
  for (const word of FOREIGN_BRANDS.split(' ')) brands.set(word, word);
  for (const { id, name } of brandNames) {
    brands.set(id.replace(/-/g, ' '), id);
    if (name) brands.set(name.toLowerCase().trim(), id);
  }
  for (const [word, id] of Object.entries(BRAND_ALIASES)) brands.set(word, id);
  // Not makers a customer would name: they are ordinary words.
  for (const word of ['generic', 'universal', 'lg display']) brands.delete(word);

  const brandKinds = new Map<string, Set<PartKind>>();
  const wordCounts = new Map<PartKind, Map<string, number>>();
  const kindSizes = new Map<PartKind, number>();
  const kindsOfWord = new Map<string, Set<PartKind>>();
  for (const product of products) {
    const kind = kindOfCategory(product.categoryId);
    kindSizes.set(kind, (kindSizes.get(kind) ?? 0) + 1);
    (brandKinds.get(product.brandId) ?? brandKinds.set(product.brandId, new Set()).get(product.brandId)!).add(kind);
    const counts = wordCounts.get(kind) ?? wordCounts.set(kind, new Map()).get(kind)!;
    for (const word of nameWords(product.name)) {
      counts.set(word, (counts.get(word) ?? 0) + 1);
      (kindsOfWord.get(word) ?? kindsOfWord.set(word, new Set()).get(word)!).add(kind);
    }
  }
  const modelKinds = new Map<string, PartKind>();
  for (const [word, kinds] of kindsOfWord) {
    if (kinds.size === 1 && word.length >= 3 && !brands.has(word)) modelKinds.set(word, [...kinds][0]);
  }
  return { brands, brandKinds, modelKinds, wordCounts, kindSizes };
}

/** Ordinary words that say nothing about which product is meant. */
export const FILLER = new Set(
  (
    'a an the and or of for with in on at to is are be it this that my me i we you your our please pls plz kindly need needs needed want wants wanted required require ' +
    'requirement requirements looking send give share quote quotation price prices rate rates cost best good better nice quality decent branded brand company make model type any ' +
    'some all new latest original genuine only also etc like such as equivalent comparable similar same or minimum min maximum max approx about around least more than under upto ' +
    'budget pc computer desktop system setup build config configuration specification specifications specs spec component components recommended recommendation description item items ' +
    'details particulars qty quantity nos no pcs pc piece pieces unit units set sets sr amount total warranty year years yr yrs month months hi hello hey dear sir madam bhai bro ji ' +
    'thanks thank regards ok okay yes from by up support supports supported supporting compatible matched matching kit stick sticks slot slots expansion confirm check if can will would ' +
    'should must have has get using use used usage work working office home gaming editing video coding student school personal purpose heavy light normal basic standard high low ' +
    'performance speed fast size capacity dual single channel drive card internal box pack tray inbuilt built onboard wala wali vala vali chahiye chaiye joiye joie hai che ka ki ke ' +
    'ko ma mate nu no ni na aur ane ek do ye wo mujhe hame mane tamare aapke pass paas available availability stock hoga batao bata do karo kar dena moklo mokljo apo aapo kya shu front ' +
    'banana banane banavanu banavvu banavva banwana lena levu levanu joye joise karna karvu karvanu muje sathe saathe saath sath mein mai main tower ' +
    'desktops prefer preferred preferably preference possible which what when where how much many enough each every there then than so but just other another its im id let lets tell know suggest suggestion ' +
    'suitable good looking options option version cost total final low lowest cheap cheapest reasonable value money deal offer offers discount delivery ship shipping today tomorrow urgent asap soon ' +
    'fresh sealed brandnew condition replace replacement repair problem issue working damaged broken kharab bigad gayu gaya tuta kitna kitne kitni kitnu ketla ketlu ketli rupiya rupees paisa daam bhav ' +
    'dalwani dalwana lagana lagwana lagvana nakhvi nakhvu karni karna karvi uske uska iske iska liye unke dono donu sab badha badhu theek thik sahi acha accha achha saru sasta sastu mehenga jaldi ' +
    'kaise kaisa kidhar kahan milega malse mile bhi pan toh to hain hoon hu tha thi raha rahi wale isme usme isse usse apna mera meri mere mari maru mara tame ame aap hum tum bhaiya sirji boss ' +
    'both either only without none nil include included including extra along together same complete full whole entire theme look looks build builds machine machines assembled assemble assembling ' +
    'desktops pin model series generation version edition core cores thread threads processor cache base boost clock turbo upgrade upgradable future proof old exchange laptop'
  ).split(' ')
);

/** Wishes that can be checked against a product, and how products word them. */
export const WISHES: [RegExp, string, RegExp][] = [
  [/\bmesh\b/, 'mesh front', /mesh/i],
  [/\bair\s?-?\s?flow\b|\bventilat\w+/, 'good airflow', /airflow|mesh/i],
  [/\ba?rgb\b|\blight(?:s|ing)\b/, 'RGB', /(?<!non-)a?rgb/i],
  [/\btempered\b|\bglass\b/, 'glass panel', /glass|\bTG\b|\d+TG/i],
  [/\bwhite\b/, 'white', /white|\bICE\b/i],
  [/\bblack\b/, 'black', /black/i],
  [/\bmechanical\b/, 'mechanical', /mechanical|switch|keychron|huntsman/i],
  [/\bbacklit\b|\bbacklight\w*/, 'backlit', /backli|rgb/i],
  [/\bsilent\b|\bquiet\b/, 'silent', /silent|quiet/i],
  [/\bcurved?\b/, 'curved', /curve/i],
  [/\bsemi\s?-?\s?modular\b/, 'semi-modular', /semi/i],
  [/\bmodular\b/, 'modular', /(?<!non-)(?:fully |semi-?)?modular|\bfull\b/i],
  [/\bspeakers?\b/, 'speakers', /speaker/i],
  [/\bips\b/, 'IPS', /\bips\b/i],
  [/\boled\b/, 'OLED', /oled/i],
  [/\blow\s?-?\s?profile\b/, 'low profile', /low profile/i],
  // Laptop parts only: other parts are always genuine.
  [/\boriginal\b|\bgenuine\b|\boem\b/, 'original', /original/i],
  [/\bcompatible\b(?!\s+(?:with|for))|\bduplicate\b|\bcopy\b/, 'compatible type', /compatible/i],
];
