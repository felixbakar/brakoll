import type { CustomCategory } from './types.ts';

export interface Category { id: string; name: string; icon: string }

export const CATEGORIES: Category[] = [
  { id: 'boende', name: 'Boende', icon: 'home' },
  { id: 'el', name: 'El och värme', icon: 'bolt' },
  { id: 'internet', name: 'Internet och mobil', icon: 'wifi' },
  { id: 'forsakring', name: 'Försäkring', icon: 'shield' },
  { id: 'streaming', name: 'Streaming och spel', icon: 'play' },
  { id: 'mat', name: 'Mat', icon: 'basket' },
  { id: 'transport', name: 'Transport', icon: 'bus' },
  { id: 'lan', name: 'Lån och krediter', icon: 'percent' },
  { id: 'halsa', name: 'Hälsa', icon: 'heart' },
  { id: 'husdjur', name: 'Husdjur', icon: 'paw' },
  { id: 'hem', name: 'Hem och växter', icon: 'leaf' },
  { id: 'teknik', name: 'Teknik', icon: 'chip' },
  { id: 'noje', name: 'Nöje och uteliv', icon: 'cup' },
  { id: 'klader', name: 'Kläder', icon: 'shirt' },
  { id: 'myndighet', name: 'Skatt och avgifter', icon: 'bank' },
  { id: 'ovrigt', name: 'Övrigt', icon: 'dots' },
  { id: 'lon', name: 'Lön', icon: 'coins' },
  { id: 'bidrag', name: 'Bidrag och ersättning', icon: 'coins' },
  { id: 'annan-inkomst', name: 'Annan inkomst', icon: 'coins' },
];

/** Each category keeps one colour everywhere. Themes mix it lighter or darker. */
const COLORS: Record<string, string> = {
  boende: '#6ea8ff', el: '#ffd15c', internet: '#4fd1e8', forsakring: '#b49bff', streaming: '#ff7eb6', mat: '#8be078', transport: '#ffa552', lan: '#ff8a7a',
  halsa: '#ff6f91', husdjur: '#e3b07c', hem: '#5fd48f', teknik: '#7cc4ff', noje: '#ffbe3d', klader: '#dd8bff', myndighet: '#a9b8d4', ovrigt: '#a5b8b1', lon: '#3ddc97', bidrag: '#3ddc97', 'annan-inkomst': '#3ddc97',
};
const EXTRA = ['#ff9de2', '#9be15d', '#8fa6ff', '#ffc27a', '#5fe0cf', '#f28cff', '#ffe07a', '#7ad0ff'];
function plainColor(id: string): string {
  if (COLORS[id]) return COLORS[id];
  let h = 0;
  for (const c of id) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return EXTRA[h % EXTRA.length];
}

export type Palette = 'klar' | 'pastell' | 'neon' | 'dov';
export const PALETTES: [Palette, string][] = [['klar', 'Klara'], ['pastell', 'Pastell'], ['neon', 'Neon'], ['dov', 'Dova']];
/** Lightness to choose from and strength, in OKLCH. All are light enough for dark text on top. */
const TUNE: Record<Exclude<Palette, 'klar'>, [number[], number]> = { pastell: [[0.88], 0.075], neon: [[0.73, 0.77, 0.81, 0.85, 0.89], 0.26], dov: [[0.74], 0.075] };

/** The strongest colour of a hue and lightness that a screen can show, up to a limit. */
function strongest(L: number, limit: number, hue: number): { c: number; hex: string } {
  for (let c = limit; ; c -= 0.005) {
    const a = c * Math.cos(hue), k = c * Math.sin(hue), x = (L + 0.3963377774 * a + 0.2158037573 * k) ** 3, y = (L - 0.1055613458 * a - 0.0638541728 * k) ** 3, z = (L - 0.0894841775 * a - 1.291485548 * k) ** 3;
    const rgb = [4.0767416621 * x - 3.3077115913 * y + 0.2309699292 * z, -1.2684380046 * x + 2.6097574011 * y - 0.3413193965 * z, -0.0041960863 * x - 0.7034186147 * y + 1.707614701 * z];
    if (c > 0.005 && rgb.some((v) => v < -0.0005 || v > 1.0005)) continue;
    return { c, hex: '#' + rgb.map((v) => { const u = Math.min(1, Math.max(0, v)); return Math.round((u <= 0.0031308 ? u * 12.92 : 1.055 * u ** (1 / 2.4) - 0.055) * 255).toString(16).padStart(2, '0'); }).join('') };
  }
}

/** The same hue in another palette. */
export function tuned(hex: string, palette: Palette): string {
  if (palette === 'klar') return hex;
  const [r, g, b] = [1, 3, 5].map((k) => parseInt(hex.slice(k, k + 2), 16) / 255).map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b), m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b), s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  const A = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s, B = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s, was = Math.hypot(A, B), [lights, C] = TUNE[palette];
  // Grey categories stay close to grey.
  const limit = was < 0.06 ? Math.min(C, was) : C;
  return lights.map((L) => strongest(L, limit, Math.atan2(B, A))).reduce((x, y) => (y.c > x.c ? y : x)).hex;
}

let palette: Palette = 'klar';
const mixed = new Map<string, string>();
/** Set by the store when the settings are read or changed. */
export function choosePalette(p: Palette) { if (p !== palette) { palette = p; mixed.clear(); } }
export function colorIn(id: string, p: Palette): string { return tuned(plainColor(id), p); }
export function categoryColor(id: string): string {
  let c = mixed.get(id);
  if (!c) mixed.set(id, c = colorIn(id, palette));
  return c;
}

export const INCOME_IDS = new Set(['lon', 'bidrag', 'annan-inkomst']);

export function allCategories(custom: CustomCategory[]): Category[] {
  return [...CATEGORIES.filter((c) => !INCOME_IDS.has(c.id)), ...custom, ...CATEGORIES.filter((c) => INCOME_IDS.has(c.id))];
}

export function categoryOf(id: string, custom: CustomCategory[]): Category {
  return CATEGORIES.find((c) => c.id === id) ?? custom.find((c) => c.id === id) ?? { id, name: 'Övrigt', icon: 'dots' };
}

/** Known names → category. Matched as whole words against bank rows and pasted invoices. */
const KNOWN: [string, string, string?][] = [
  ['karlstads bostads', 'boende', 'Karlstads Bostads AB'], ['kbab', 'boende', 'KBAB'], ['hsb', 'boende', 'HSB'], ['riksbyggen', 'boende', 'Riksbyggen'], ['hyra', 'boende', 'Hyra'], ['hyresavi', 'boende'], ['bostad', 'boende'], ['bostadsrätt', 'boende'],
  ['karlstads energi', 'el', 'Karlstads Energi'], ['karlstads el', 'el', 'Karlstads El- och Stadsnät'], ['vattenfall', 'el', 'Vattenfall'], ['ellevio', 'el', 'Ellevio'], ['fortum', 'el', 'Fortum'], ['e.on', 'el', 'E.ON'], ['eon', 'el', 'E.ON'], ['tibber', 'el', 'Tibber'], ['godel', 'el', 'GodEl'], ['bixia', 'el', 'Bixia'], ['göta energi', 'el', 'Göta Energi'], ['greenely', 'el', 'Greenely'], ['elräkning', 'el'], ['elnät', 'el'], ['elhandel', 'el'], ['fjärrvärme', 'el'], ['el', 'el', 'El'],
  ['telia', 'internet', 'Telia'], ['tele2', 'internet', 'Tele2'], ['telenor', 'internet', 'Telenor'], ['comviq', 'internet', 'Comviq'], ['hallon', 'internet', 'Hallon'], ['vimla', 'internet', 'Vimla'], ['fello', 'internet', 'Fello'], ['halebop', 'internet', 'Halebop'], ['bredband2', 'internet', 'Bredband2'], ['bahnhof', 'internet', 'Bahnhof'], ['bredbandsbolaget', 'internet'], ['bredband', 'internet', 'Bredband'], ['hi3g', 'internet', 'Tre'], ['mobilabonnemang', 'internet'], ['mobil', 'internet', 'Mobil'], ['internet', 'internet', 'Internet'],
  ['länsförsäkringar', 'forsakring', 'Länsförsäkringar'], ['folksam', 'forsakring', 'Folksam'], ['trygg-hansa', 'forsakring', 'Trygg-Hansa'], ['trygg hansa', 'forsakring', 'Trygg-Hansa'], ['if skadeförsäkring', 'forsakring', 'If'], ['hedvig', 'forsakring', 'Hedvig'], ['agria', 'husdjur', 'Agria'], ['ica försäkring', 'forsakring', 'ICA Försäkring'], ['hemförsäkring', 'forsakring', 'Hemförsäkring'], ['kattförsäkring', 'husdjur', 'Kattförsäkring'], ['försäkring', 'forsakring', 'Försäkring'],
  ['netflix', 'streaming', 'Netflix'], ['spotify', 'streaming', 'Spotify'], ['hbo', 'streaming', 'HBO Max'], ['disney', 'streaming', 'Disney+'], ['viaplay', 'streaming', 'Viaplay'], ['tv4', 'streaming', 'TV4 Play'], ['youtube', 'streaming', 'YouTube Premium'], ['playstation', 'streaming', 'PlayStation'], ['xbox', 'streaming', 'Xbox'], ['nintendo', 'streaming', 'Nintendo'], ['steam', 'streaming', 'Steam'], ['apple.com/bill', 'streaming', 'Apple'], ['icloud', 'streaming', 'iCloud'], ['storytel', 'streaming', 'Storytel'], ['allente', 'streaming', 'Allente'], ['crunchyroll', 'streaming', 'Crunchyroll'], ['amazon prime', 'streaming', 'Amazon Prime'], ['prime video', 'streaming', 'Prime Video'],
  ['ica', 'mat', 'ICA'], ['willys', 'mat', 'Willys'], ['coop', 'mat', 'Coop'], ['hemköp', 'mat', 'Hemköp'], ['lidl', 'mat', 'Lidl'], ['city gross', 'mat', 'City Gross'], ['mathem', 'mat', 'Mathem'], ['matkasse', 'mat', 'Matkasse'],
  ['karlstadsbuss', 'transport', 'Karlstadsbuss'], ['värmlandstrafik', 'transport', 'Värmlandstrafik'], ['busskort', 'transport', 'Busskort'], ['sj', 'transport', 'SJ'], ['circle k', 'transport', 'Circle K'], ['okq8', 'transport', 'OKQ8'], ['preem', 'transport', 'Preem'], ['parkering', 'transport'], ['easypark', 'transport', 'EasyPark'], ['voi', 'transport', 'Voi'],
  ['klarna', 'lan', 'Klarna'], ['csn', 'lan', 'CSN'], ['centrala studiestödsnämnden', 'lan', 'CSN'], ['qliro', 'lan', 'Qliro'], ['resurs bank', 'lan', 'Resurs Bank'], ['svea', 'lan', 'Svea'], ['riverty', 'lan', 'Riverty'], ['walley', 'lan', 'Walley'], ['bolån', 'lan', 'Bolån'], ['billån', 'lan', 'Billån'], ['privatlån', 'lan', 'Privatlån'], ['lån', 'lan', 'Lån'], ['avbetalning', 'lan'],
  ['apotek', 'halsa'], ['apoteket', 'halsa', 'Apoteket'], ['tandläkare', 'halsa', 'Tandläkare'], ['folktandvården', 'halsa', 'Folktandvården'], ['vårdcentral', 'halsa', 'Vårdcentral'], ['region värmland', 'halsa', 'Region Värmland'], ['sats', 'halsa', 'SATS'], ['nordic wellness', 'halsa', 'Nordic Wellness'], ['friskis', 'halsa', 'Friskis&Svettis'], ['gym', 'halsa', 'Gym'],
  ['arken zoo', 'husdjur', 'Arken Zoo'], ['vetzoo', 'husdjur', 'VetZoo'], ['zooplus', 'husdjur', 'Zooplus'], ['veterinär', 'husdjur', 'Veterinär'], ['djurförsäkring', 'husdjur', 'Djurförsäkring'], ['kattmat', 'husdjur'],
  ['ikea', 'hem', 'IKEA'], ['plantagen', 'hem', 'Plantagen'], ['blomsterlandet', 'hem', 'Blomsterlandet'], ['jysk', 'hem', 'JYSK'], ['rusta', 'hem', 'Rusta'], ['jula', 'hem', 'Jula'], ['biltema', 'hem', 'Biltema'], ['clas ohlson', 'hem', 'Clas Ohlson'],
  ['electrokit', 'teknik', 'Electrokit'], ['elgiganten', 'teknik', 'Elgiganten'], ['netonnet', 'teknik', 'NetOnNet'], ['webhallen', 'teknik', 'Webhallen'], ['inet', 'teknik', 'Inet'], ['aliexpress', 'teknik', 'AliExpress'], ['alibaba', 'teknik', 'Alibaba'], ['amazon', 'teknik', 'Amazon'], ['tradera', 'teknik', 'Tradera'],
  ['foodora', 'noje', 'Foodora'], ['mcdonalds', 'noje', "McDonald's"], ['restaurang', 'noje'], ['pizzeria', 'noje'], ['systembolaget', 'noje', 'Systembolaget'], ['filmstaden', 'noje', 'Filmstaden'], ['café', 'noje'],
  ['hm', 'klader', 'H&M'], ['zalando', 'klader', 'Zalando'], ['kappahl', 'klader', 'KappAhl'], ['lindex', 'klader', 'Lindex'], ['dressmann', 'klader', 'Dressmann'], ['vinted', 'klader', 'Vinted'],
  ['skatteverket', 'myndighet', 'Skatteverket'], ['kronofogden', 'myndighet', 'Kronofogden'], ['transportstyrelsen', 'myndighet', 'Transportstyrelsen'], ['a-kassa', 'myndighet', 'A-kassa'], ['a-kassan', 'myndighet', 'A-kassan'],
];

/**
 * Shops, cafés and apps as they look on a card statement. Only for purchases: invoices mention
 * "Google Play" or "Klarna" in the small print, so these are not used to read an invoice.
 */
const SHOPS: Record<string, string> = {
  noje: "kaffe|fika|lunch|middag|öl|glass|korv|hamburgare|uber eats|bolt food|wolt|espresso house|waynes|wayne's|starbucks|barista|kafé|cafe|konditori|bageri|burger king|max burgers|max hamburgare|max karlstad|mcdonald's|mc donalds|sibylla|bastard burgers|subway|kfc|pizza|pizzahut|sushi|thai|kebab|grill|gatukök|korvkiosk|restaurant|bistro|krog|pub|o'learys|olearys|pitchers|bishops arms|harrys|sf bio|bio|ticketmaster|tickster|biljettkiosken|bowling|gröna lund|liseberg|svenska spel|atg|hemmakväll|akademibokhandeln|adlibris|bokus|game",
  mat: 'mat|matvaror|livsmedel|godis|snacks|mjölk|bröd|frukt|7-eleven|7 eleven|pressbyrån|pressbyran|tempo|netto|matdax|matöppet|hello fresh|hellofresh|linas|too good to go|direkten|handlarn|saluhall|livs',
  transport: 'buss|bussbiljett|bussen|tåg|tågbiljett|bensin|diesel|uber|bolt|taxi|tier|lime ride|flixbus|vy|vr snabbtåg|tågab|st1|ingo|qstar|shell|tanka|aimo park|apcoa|parkster|sas|norwegian air|ryanair|wizz air|mekonomen|bilprovningen|biltvätt',
  streaming: 'discovery|twitch|patreon|openai|chatgpt|anthropic|claude.ai|google play|google one|google|microsoft|epic games|roblox|riot games|blizzard|nextory|bookbeat|tidal|deezer|apple',
  internet: 'chilimobil|chili mobil|ownit|junet|stadsnät',
  el: 'skellefteå kraft|telge energi|göteborg energi|öresundskraft|jämtkraft|kraftringen|cheap energy|elbolag',
  hem: 'dollarstore|öob|ö&b|bauhaus|hornbach|byggmax|k-rauta|xl-bygg|beijer|mio|chilli|granngården|flügger|flying tiger|lagerhaus|myrorna|erikshjälpen|second hand|röda korset|normal|nordiska galleriet',
  teknik: 'kjell|kjell & company|mediamarkt|power|komplett|dustin|proshop|swappie|temu|ebay|blocket|github|banggood|mouser|digikey',
  halsa: 'medicin|klippning|schampo|gymmet|friskis|nordic wellness|kronans|apotea|doktor24|kry|doktor.se|lyko|kicks|frisör|barber|barbershop|salong|synsam|specsavers|synoptik|actic|gymgrossisten|tandvård|optiker|naprapat|vårdcentralen|region varmland',
  husdjur: 'kattmat|kattsand|kattgodis|hundmat|musti|djurmagazinet|zoo.se|djursjukhus|evidensia|anicura|djuraffär',
  klader: 'kläder|skor|jacka|byxor|tröja|strumpor|h&m|h & m|weekday|cubus|gina tricot|ginatricot|jack & jones|stadium|xxl|intersport|team sportia|boozt|nelly|shein|deichmann|skopunkten|din sko|dinsko|new yorker|carlings|sellpy|zara|monki|asos',
  lan: 'santander|ikano|norion|avarda|ecster|wasa kredit|marginalen|bank norwegian|entercard|anyfin|intrum|alektum|inkasso',
  forsakring: 'gjensidige|moderna försäkringar|dina försäkringar|svedea|bliwa',
  boende: 'hyresgästföreningen',
  myndighet: 'unionen|if metall|kommunal|polismyndigheten|bolagsverket',
};

const LETTER = 'a-z0-9åäöéü';
const whole = (word: string) => new RegExp(`(^|[^${LETTER}])${word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?=$|[^${LETTER}])`, 'i');
const compiled = KNOWN.map(([word, category, name]) => ({ re: whole(word), category, name: name ?? null }));
const shops = Object.entries(SHOPS).flatMap(([category, words]) => words.split('|').map((w) => ({ re: whole(w), category, name: null, size: w.length })))
  .sort((a, b) => b.size - a.size); // "uber eats" before "uber"

export interface Guess { category: string; name: string | null }

export function guessCategory(text: string, rules: { match: string; category: string }[] = [], purchase = true): Guess | null {
  const low = text.toLowerCase();
  for (const r of rules) if (r.match && low.includes(r.match)) return { category: r.category, name: null };
  for (const k of purchase ? [...compiled, ...shops] : compiled) if (k.re.test(low)) return { category: k.category, name: k.name };
  return null;
}

/** Ordinary words among the known names. In a whole invoice they say what it is about, never who sent it. */
const COMMON = /^(hyra|hyresavi|bostad|bostadsrätt|el|elräkning|elnät|elhandel|fjärrvärme|mobil|mobilabonnemang|internet|bredband|.*försäkring|.*lån|avbetalning|gym|veterinär|tandläkare|busskort|parkering|matkasse|kattmat|apotek|restaurang|pizzeria|café|klarna|max|if)$/;

/**
 * Who sent a whole invoice. The sender is named more than once and near the top, while other
 * names only pass by in the small print.
 */
export function guessSender(text: string): Guess | null {
  let best: (Guess & { score: number }) | null = null;
  for (const [i, k] of compiled.entries()) {
    const hits = [...text.matchAll(new RegExp(k.re.source, 'gi'))];
    if (!hits.length) continue;
    const word = KNOWN[i][0], score = (COMMON.test(word) ? 0 : 10) + Math.min(4, hits.length) + (hits[0].index < 200 ? 4 : hits[0].index < 500 ? 2 : 0) + word.length / 20;
    if (!best || score > best.score) best = { category: k.category, name: COMMON.test(word) ? null : k.name, score };
  }
  return best && { category: best.category, name: best.name };
}

/** What kind of money came in, from the words the bank uses. */
export function guessIncome(text: string, rules: { match: string; category: string }[] = []): string {
  const known = guessCategory(text, rules)?.category;
  if (known && INCOME_IDS.has(known)) return known;
  if (/(^|[^a-zåäö])(lön|löner|löneutbetalning|salary)(?=$|[^a-zåäö])/i.test(text)) return 'lon';
  return /försäkringskassan|(^|\W)csn(\W|$)|centrala studiestöd|pension|a-kassa|arbetslöshetskassa|bidrag|aktivitetsstöd|skatteåterbäring/i.test(text) ? 'bidrag' : 'annan-inkomst';
}

/** The part of a bank text worth remembering: first words without numbers and dates. */
export function ruleKey(text: string): string {
  return text.toLowerCase().replace(/(kortköp|köp|swish|autogiro|betalning|bg|pg|överföring)\b/g, ' ')
    .replace(/[^a-zåäöéü&\s]/g, ' ').split(/\s+/).filter((w) => w.length > 1).slice(0, 2).join(' ').trim();
}
