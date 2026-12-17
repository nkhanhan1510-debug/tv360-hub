// Team names -> logo sources (pure, no React).
//
// A team's logo comes, in this order, from:
//   1. its participant's logoUrl (typed in Danh mục > Đội/VĐV)
//   2. the FootyLogos list of clubs (footylogos.ts)
//   3. a national flag, when the name is a country (Việt Nam, Hàn Quốc, Japan, Việt Nam U23, ĐT nữ Thái Lan...)
//   4. nothing: the component then draws the team's initials

import { footyLogoOf } from './footylogos';

/** "Hàn Quốc" -> "han quoc"; accents, đ and punctuation removed. */
export function normalizeTeamName(raw: string | null | undefined): string {
  return (raw ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[đĐ]/g, 'd')
    .toLowerCase()
    .replace(/&/g, ' ')
    .replace(/[^a-z0-9 ]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** "A vs B", "A - B", "A v B" -> [A, B]; null for anything else (F1 sessions, "Lễ bốc thăm"...). */
export function splitMatchTitle(title: string | null | undefined): [string, string] | null {
  for (const re of [/\s+vs\.?\s+/i, /\s+v\.?\s+/i, /\s+[-–—]\s+/]) {
    const parts = (title ?? '').split(re);
    if (parts.length === 2 && parts[0].trim() && parts[1].trim()) return [parts[0].trim(), parts[1].trim()];
  }
  return null;
}

/** Words that say which squad (age group, women, futsal) but not which country. */
const SQUAD_WORDS = new Set(['u15', 'u16', 'u17', 'u18', 'u19', 'u20', 'u21', 'u22', 'u23', 'nu', 'women', 'womens', 'w', 'futsal', 'olympic', 'dt', 'doi', 'tuyen']);

/** Country names (Vietnamese and English, normalised) -> flagcdn.com code. */
const COUNTRY: Record<string, string> = {
  // ASEAN
  'viet nam': 'vn', vietnam: 'vn',
  'thai lan': 'th', thailand: 'th',
  campuchia: 'kh', cambodia: 'kh',
  lao: 'la', laos: 'la',
  myanmar: 'mm',
  malaysia: 'my',
  singapore: 'sg',
  indonesia: 'id',
  philippines: 'ph', philippin: 'ph',
  brunei: 'bn',
  'dong timor': 'tl', 'timor leste': 'tl', 'east timor': 'tl',
  // rest of Asia and Oceania
  'han quoc': 'kr', 'south korea': 'kr', 'korea republic': 'kr',
  'trieu tien': 'kp', 'chdcnd trieu tien': 'kp', 'north korea': 'kp', 'korea dpr': 'kp',
  'nhat ban': 'jp', japan: 'jp',
  'trung quoc': 'cn', china: 'cn', 'china pr': 'cn',
  'dai loan': 'tw', 'dai bac trung hoa': 'tw', 'chinese taipei': 'tw', taiwan: 'tw',
  'hong kong': 'hk', 'hong kong trung quoc': 'hk',
  'ma cao': 'mo', macau: 'mo', macao: 'mo',
  uc: 'au', australia: 'au',
  'new zealand': 'nz',
  fiji: 'fj',
  guam: 'gu',
  'an do': 'in', india: 'in',
  iran: 'ir',
  iraq: 'iq',
  'a rap xe ut': 'sa', 'saudi arabia': 'sa',
  qatar: 'qa',
  uae: 'ae', 'united arab emirates': 'ae', 'cac tieu vuong quoc a rap thong nhat': 'ae',
  jordan: 'jo',
  oman: 'om',
  bahrain: 'bh',
  kuwait: 'kw',
  syria: 'sy',
  'li ban': 'lb', lebanon: 'lb',
  palestine: 'ps',
  yemen: 'ye',
  uzbekistan: 'uz',
  kyrgyzstan: 'kg', 'kyrgyz republic': 'kg',
  tajikistan: 'tj',
  turkmenistan: 'tm',
  kazakhstan: 'kz',
  bangladesh: 'bd',
  nepal: 'np',
  'sri lanka': 'lk',
  'mong co': 'mn', mongolia: 'mn',
  afghanistan: 'af',
  pakistan: 'pk',
  maldives: 'mv',
  bhutan: 'bt',
  // Europe
  duc: 'de', germany: 'de',
  phap: 'fr', france: 'fr',
  'tay ban nha': 'es', spain: 'es',
  anh: 'gb-eng', england: 'gb-eng',
  scotland: 'gb-sct', 'xu scotland': 'gb-sct',
  wales: 'gb-wls', 'xu wales': 'gb-wls',
  'bac ai len': 'gb-nir', 'northern ireland': 'gb-nir',
  'ai len': 'ie', 'cong hoa ireland': 'ie', ireland: 'ie',
  y: 'it', italy: 'it',
  'bo dao nha': 'pt', portugal: 'pt',
  'ha lan': 'nl', netherlands: 'nl', holland: 'nl',
  bi: 'be', belgium: 'be',
  'thuy si': 'ch', switzerland: 'ch',
  ao: 'at', austria: 'at',
  'thuy dien': 'se', sweden: 'se',
  'dan mach': 'dk', denmark: 'dk',
  'na uy': 'no', norway: 'no',
  'phan lan': 'fi', finland: 'fi',
  iceland: 'is', 'ai xo len': 'is',
  'ba lan': 'pl', poland: 'pl',
  sec: 'cz', 'cong hoa sec': 'cz', 'czech republic': 'cz', czechia: 'cz',
  slovakia: 'sk',
  hungary: 'hu',
  romania: 'ro',
  bulgaria: 'bg',
  serbia: 'rs',
  croatia: 'hr',
  slovenia: 'si',
  bosnia: 'ba', 'bosnia herzegovina': 'ba', 'bosnia and herzegovina': 'ba',
  montenegro: 'me',
  albania: 'al',
  'bac macedonia': 'mk', 'north macedonia': 'mk',
  kosovo: 'xk',
  'hy lap': 'gr', greece: 'gr',
  'tho nhi ky': 'tr', turkey: 'tr', turkiye: 'tr',
  nga: 'ru', russia: 'ru',
  ukraine: 'ua', ukraina: 'ua',
  belarus: 'by',
  georgia: 'ge', gruzia: 'ge',
  armenia: 'am',
  azerbaijan: 'az',
  israel: 'il',
  sip: 'cy', cyprus: 'cy',
  luxembourg: 'lu',
  malta: 'mt',
  estonia: 'ee',
  latvia: 'lv',
  litva: 'lt', lithuania: 'lt',
  moldova: 'md',
  'faroe islands': 'fo', 'quan dao faroe': 'fo',
  andorra: 'ad',
  'san marino': 'sm',
  liechtenstein: 'li',
  gibraltar: 'gi',
  // Americas
  brazil: 'br',
  argentina: 'ar',
  uruguay: 'uy',
  colombia: 'co',
  chile: 'cl',
  peru: 'pe',
  ecuador: 'ec',
  paraguay: 'py',
  venezuela: 've',
  bolivia: 'bo',
  my: 'us', 'hoa ky': 'us', usa: 'us', 'united states': 'us',
  mexico: 'mx',
  canada: 'ca',
  'costa rica': 'cr',
  panama: 'pa',
  jamaica: 'jm',
  honduras: 'hn',
  'el salvador': 'sv',
  guatemala: 'gt',
  haiti: 'ht',
  curacao: 'cw',
  // Africa
  'ma roc': 'ma', morocco: 'ma',
  'ai cap': 'eg', egypt: 'eg',
  nigeria: 'ng',
  senegal: 'sn',
  ghana: 'gh',
  cameroon: 'cm',
  algeria: 'dz',
  tunisia: 'tn',
  'bo bien nga': 'ci', 'ivory coast': 'ci', 'cote d ivoire': 'ci',
  'nam phi': 'za', 'south africa': 'za',
  mali: 'ml',
  'burkina faso': 'bf',
  'cape verde': 'cv', 'cabo verde': 'cv',
  'dr congo': 'cd', 'cong hoa dan chu congo': 'cd',
};

/** flagcdn.com code of a national team, or null for a club. */
export function countryCodeOf(name: string | null | undefined): string | null {
  const words = normalizeTeamName(name)
    .split(' ')
    .filter((w) => w && !SQUAD_WORDS.has(w));
  const key = words.join(' ');
  if (!key) return null;
  if (COUNTRY[key]) return COUNTRY[key];
  // sheet text such as "CHDCND Triều Tiên" that lost its abbreviation
  if (key.endsWith(' trieu tien')) return 'kp';
  return null;
}

/** Flag image of a national team (80 px wide PNG), or null for a club. */
export function flagUrlOf(name: string | null | undefined): string | null {
  const code = countryCodeOf(name);
  return code ? `https://flagcdn.com/w80/${code}.png` : null;
}

const CLUB_WORDS = new Set(['fc', 'cf', 'afc', 'sc', 'ac', 'as', 'ssc', 'club', 'the', 'cd', 'ud', 'sv', 'fk', 'sk', 'bk', '1']);

/** Up to two letters for the fallback badge: "Bayern Munich" -> "BM", "Getafe" -> "GE", "RB Leipzig" -> "RL". */
export function teamInitials(name: string | null | undefined): string {
  const words = normalizeTeamName(name)
    .split(' ')
    .filter((w) => w && !CLUB_WORDS.has(w) && !SQUAD_WORDS.has(w));
  if (!words.length) return '?';
  if (words.length === 1) return words[0].slice(0, 2).toUpperCase();
  return (words[0][0] + words[1][0]).toUpperCase();
}

/** Stable color for the fallback badge. */
export function teamColor(name: string | null | undefined): string {
  const s = normalizeTeamName(name);
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0;
  return `hsl(${h % 360} 45% 42%)`;
}

/** Image sources to try for a team, best first. */
export function logoSourcesOf(name: string | null | undefined, logoUrl?: string | null): string[] {
  const out: string[] = [];
  const own = (logoUrl ?? '').trim();
  if (own && /^(https:\/\/|data:image\/)/i.test(own)) out.push(own);
  const club = footyLogoOf(name);
  if (club && !out.includes(club)) out.push(club);
  const flag = flagUrlOf(name);
  if (flag && !out.includes(flag)) out.push(flag);
  return out;
}

/** Shared words of two team names (for telling which side an API name is). */
export function nameOverlap(a: string | null | undefined, b: string | null | undefined): number {
  const x = new Set(normalizeTeamName(a).split(' ').filter((w) => w && !CLUB_WORDS.has(w)));
  let n = 0;
  for (const w of normalizeTeamName(b).split(' ')) if (w && x.has(w)) n++;
  return n;
}
