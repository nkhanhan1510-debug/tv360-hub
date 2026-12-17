// Club logos from FootyLogos (https://www.footylogos.com), suggested by the team on 17/12/2026.
// Each entry: the image path under https://assets.footylogos.com/, then the names it answers to (sheet spelling,
// English, local). Paths are copied from FootyLogos' competition pages (Bundesliga, Premier League, LaLiga,
// Serie A, Ligue 1, Eredivisie, Liga Portugal, J1 League, Champions League, Europa League, Conference League)
// on 17/12/2026; the site has no API and its file names don't follow one pattern, so add new clubs the same way.
// Logos stay their clubs' marks; FootyLogos asks to be credited as the source.

export const FOOTYLOGOS_BASE = 'https://assets.footylogos.com/';

const p = (slug: string) => `previews/${slug}/${slug}-logo-footylogos-320.webp`;

const ENTRIES: [path: string, ...names: string[]][] = [
  // ---------- Germany
  [p('1-fc-koln'), '1. FC Köln', 'FC Koln', 'Koln', 'Cologne', 'FC Cologne'],
  [p('bayer-leverkusen'), 'Bayer Leverkusen', 'Leverkusen', 'Bayer 04 Leverkusen'],
  [p('bayern-munich'), 'Bayern Munich', 'Bayern München', 'Bayern Munchen', 'Bayern', 'FC Bayern'],
  [p('borussia-dortmund'), 'Borussia Dortmund', 'Dortmund', 'BVB'],
  [p('borussia-monchengladbach'), 'Borussia Mönchengladbach', 'Monchengladbach', 'Mönchengladbach', 'Gladbach', "Borussia M'gladbach"],
  [p('eintracht-frankfurt'), 'Eintracht Frankfurt', 'Frankfurt'],
  [p('fc-augsburg'), 'FC Augsburg', 'Augsburg'],
  [p('hamburger-sv'), 'Hamburger SV', 'Hamburg', 'HSV'],
  [p('mainz-05'), 'Mainz 05', 'Mainz', 'FSV Mainz 05'],
  [p('rb-leipzig'), 'RB Leipzig', 'Leipzig'],
  [p('sc-freiburg'), 'SC Freiburg', 'Freiburg'],
  [p('sc-paderborn-07'), 'SC Paderborn 07', 'Paderborn', 'Paderborn 07'],
  [p('schalke-04'), 'Schalke 04', 'Schalke', 'FC Schalke 04'],
  [p('sv-elversberg'), 'SV Elversberg', 'Elversberg'],
  [p('tsg-hoffenheim'), 'TSG Hoffenheim', 'Hoffenheim', '1899 Hoffenheim'],
  [p('union-berlin'), 'Union Berlin', '1. FC Union Berlin'],
  [p('vfb-stuttgart'), 'VfB Stuttgart', 'Stuttgart'],
  [p('werder-bremen'), 'Werder Bremen', 'Bremen'],
  // ---------- England
  [p('afc-bournemouth'), 'AFC Bournemouth', 'Bournemouth'],
  [p('arsenal'), 'Arsenal'],
  [p('aston-villa'), 'Aston Villa'],
  [p('brentford'), 'Brentford'],
  [p('brighton-and-hove-albion'), 'Brighton & Hove Albion', 'Brighton', 'Brighton and Hove Albion'],
  [p('chelsea'), 'Chelsea'],
  [p('coventry-city'), 'Coventry City', 'Coventry'],
  [p('crystal-palace'), 'Crystal Palace'],
  [p('everton'), 'Everton'],
  [p('fulham'), 'Fulham'],
  [p('hull-city'), 'Hull City', 'Hull'],
  [p('ipswich-town'), 'Ipswich Town', 'Ipswich'],
  [p('leeds-united'), 'Leeds United', 'Leeds'],
  [p('liverpool-fc'), 'Liverpool', 'Liverpool FC'],
  [p('manchester-city'), 'Manchester City', 'Man City'],
  [p('manchester-united'), 'Manchester United', 'Man Utd', 'Man United', 'MU'],
  ['previews/newcastle-united-logo-2026-footylogos-320.webp', 'Newcastle United', 'Newcastle'],
  [p('nottingham-forest'), 'Nottingham Forest', "Nott'm Forest", 'Forest'],
  [p('sunderland'), 'Sunderland'],
  [p('tottenham-hotspur'), 'Tottenham Hotspur', 'Tottenham', 'Spurs'],
  // ---------- Spain
  [p('athletic-club-bilbao'), 'Athletic Club', 'Athletic Bilbao', 'Athletic Club Bilbao', 'Bilbao'],
  [p('atletico-madrid'), 'Atletico Madrid', 'Atlético Madrid', 'Atletico de Madrid', 'Atletico'],
  [p('celta-vigo'), 'Celta Vigo', 'Celta'],
  [p('deportivo-alaves'), 'Deportivo Alaves', 'Alaves', 'Alavés'],
  [p('deportivo-la-coruna'), 'Deportivo La Coruña', 'La Coruna', 'Deportivo La Coruna'],
  [p('elche-cf'), 'Elche', 'Elche CF'],
  [p('fc-barcelona'), 'FC Barcelona', 'Barcelona', 'Barca'],
  [p('getafe-cf'), 'Getafe', 'Getafe CF'],
  [p('levante-ud'), 'Levante', 'Levante UD'],
  [p('malaga-cf'), 'Malaga', 'Málaga', 'Malaga CF'],
  [p('osasuna'), 'Osasuna', 'CA Osasuna'],
  [p('racing-santander'), 'Racing Santander'],
  [p('rayo-vallecano'), 'Rayo Vallecano', 'Rayo'],
  [p('rcd-espanyol-barcelona'), 'Espanyol', 'RCD Espanyol', 'Espanyol Barcelona'],
  [p('real-betis-balompie'), 'Real Betis', 'Betis', 'Real Betis Balompié'],
  [p('real-madrid'), 'Real Madrid'],
  [p('real-sociedad'), 'Real Sociedad'],
  [p('sevilla-fc'), 'Sevilla', 'Sevilla FC', 'Seville'],
  [p('valencia-cf'), 'Valencia', 'Valencia CF'],
  [p('villarreal-cf'), 'Villarreal', 'Villarreal CF'],
  // ---------- Italy
  [p('ac-milan'), 'AC Milan', 'Milan'],
  [p('ac-monza'), 'Monza', 'AC Monza'],
  [p('roma'), 'AS Roma', 'Roma'],
  [p('atalanta'), 'Atalanta'],
  [p('bologna'), 'Bologna'],
  [p('cagliari'), 'Cagliari'],
  [p('como-1907'), 'Como', 'Como 1907'],
  [p('fiorentina'), 'Fiorentina'],
  [p('frosinone-calcio'), 'Frosinone'],
  [p('genoa'), 'Genoa'],
  [p('inter-milan'), 'Inter Milan', 'Inter', 'Internazionale'],
  [p('juventus'), 'Juventus', 'Juve'],
  [p('lazio'), 'Lazio'],
  [p('lecce'), 'Lecce'],
  [p('napoli'), 'Napoli', 'SSC Napoli'],
  [p('parma'), 'Parma'],
  [p('sassuolo'), 'Sassuolo'],
  [p('torino'), 'Torino'],
  [p('udinese'), 'Udinese'],
  [p('venezia-fc'), 'Venezia'],
  // ---------- France
  [p('aj-auxerre'), 'Auxerre', 'AJ Auxerre'],
  [p('angers-sco'), 'Angers', 'Angers SCO'],
  [p('as-monaco'), 'Monaco', 'AS Monaco'],
  [p('fc-lorient'), 'Lorient', 'FC Lorient'],
  [p('le-havre-ac'), 'Le Havre', 'Le Havre AC'],
  [p('le-mans-fc'), 'Le Mans'],
  [p('losc-lille'), 'Lille', 'LOSC Lille', 'LOSC'],
  [p('ogc-nice'), 'Nice', 'OGC Nice'],
  [p('olympique-de-marseille-om'), 'Marseille', 'Olympique de Marseille', 'Olympique Marseille', 'OM'],
  [p('olympique-lyonnais'), 'Lyon', 'Olympique Lyonnais', 'Olympique Lyon', 'OL'],
  [p('paris-fc'), 'Paris FC'],
  [p('paris-saint-germain-psg'), 'Paris Saint-Germain', 'Paris SG', 'PSG'],
  [p('rc-lens'), 'Lens', 'RC Lens'],
  [p('rc-strasbourg-alsace'), 'Strasbourg', 'RC Strasbourg'],
  [p('stade-brestois-29'), 'Brest', 'Stade Brestois'],
  [p('stade-rennais'), 'Rennes', 'Stade Rennais'],
  [p('toulouse-fc'), 'Toulouse'],
  [p('troyes'), 'Troyes', 'ESTAC'],
  // ---------- Netherlands
  [p('ado-den-haag'), 'ADO Den Haag', 'Den Haag'],
  [p('ajax'), 'Ajax', 'Ajax Amsterdam', 'AFC Ajax'],
  [p('az-alkmaar'), 'AZ Alkmaar', 'AZ'],
  [p('excelsior'), 'Excelsior'],
  [p('fc-groningen'), 'Groningen'],
  [p('fc-twente'), 'Twente', 'FC Twente'],
  [p('fc-utrecht'), 'Utrecht', 'FC Utrecht'],
  [p('feyenoord'), 'Feyenoord'],
  [p('fortuna-sittard'), 'Fortuna Sittard'],
  [p('go-ahead-eagles'), 'Go Ahead Eagles'],
  [p('nec-nijmegen'), 'NEC Nijmegen', 'NEC'],
  [p('pec-zwolle'), 'PEC Zwolle', 'Zwolle'],
  [p('psv-eindhoven'), 'PSV Eindhoven', 'PSV'],
  [p('sc-cambuur'), 'Cambuur'],
  [p('sc-heerenveen'), 'Heerenveen'],
  [p('sparta-rotterdam'), 'Sparta Rotterdam'],
  [p('telstar'), 'Telstar'],
  [p('willem-ii'), 'Willem II'],
  // ---------- Portugal
  [p('academico-de-viseu'), 'Academico de Viseu', 'Académico de Viseu'],
  [p('casa-pia'), 'Casa Pia'],
  [p('cd-nacional-madeira'), 'Nacional da Madeira', 'CD Nacional da Madeira'],
  [p('cd-santa-clara'), 'Santa Clara'],
  [p('estoril-praia'), 'Estoril', 'Estoril Praia'],
  [p('estrela-amadora'), 'Estrela Amadora'],
  [p('fc-alverca'), 'Alverca'],
  [p('fc-arouca'), 'Arouca'],
  [p('fc-famalicao'), 'Famalicao', 'Famalicão'],
  [p('fc-porto'), 'FC Porto', 'Porto'],
  [p('gil-vicente'), 'Gil Vicente'],
  [p('maritimo'), 'Maritimo', 'Marítimo'],
  [p('moreirense'), 'Moreirense'],
  [p('rio-ave'), 'Rio Ave'],
  ['logos/sc-braga/sc-braga-current-2026-logo-footylogos-320.webp', 'SC Braga', 'Braga', 'Sporting Braga'],
  [p('sl-benfica'), 'Benfica', 'SL Benfica'],
  [p('sporting-cp'), 'Sporting CP', 'Sporting Lisbon', 'Sporting'],
  [p('vitoria-sc'), 'Vitoria SC', 'Vitória Guimarães', 'Vitoria Guimaraes', 'Guimaraes'],
  // ---------- Japan
  [p('avispa-fukuoka'), 'Avispa Fukuoka'],
  [p('cerezo-osaka'), 'Cerezo Osaka'],
  [p('fagiano-okayama'), 'Fagiano Okayama'],
  [p('fc-tokyo'), 'FC Tokyo'],
  [p('gamba-osaka'), 'Gamba Osaka'],
  [p('jef-united-chiba'), 'JEF United Chiba'],
  [p('kashima-antlers'), 'Kashima Antlers'],
  [p('kashiwa-reysol'), 'Kashiwa Reysol'],
  [p('kawasaki-frontale'), 'Kawasaki Frontale'],
  [p('kyoto-sanga'), 'Kyoto Sanga'],
  [p('machida-zelvia'), 'Machida Zelvia', 'FC Machida Zelvia'],
  [p('mito-hollyhock'), 'Mito Hollyhock'],
  [p('nagoya-grampus'), 'Nagoya Grampus'],
  [p('sanfrecce-hiroshima'), 'Sanfrecce Hiroshima'],
  [p('shimizu-s-pulse'), 'Shimizu S-Pulse'],
  [p('tokyo-verdy'), 'Tokyo Verdy'],
  [p('urawa-red-diamonds'), 'Urawa Red Diamonds', 'Urawa Reds', 'Urawa'],
  [p('v-varen-nagasaki'), 'V-Varen Nagasaki'],
  [p('vissel-kobe'), 'Vissel Kobe'],
  [p('yokohama-f-marinos'), 'Yokohama F. Marinos', 'Yokohama F Marinos', 'Yokohama Marinos'],
  // ---------- other UEFA clubs (Champions League, Europa League, Conference League)
  [p('aek-athens'), 'AEK Athens', 'AEK'],
  [p('club-brugge'), 'Club Brugge', 'Brugge'],
  [p('fenerbahce'), 'Fenerbahce', 'Fenerbahçe'],
  [p('fk-bodo-glimt'), 'Bodo/Glimt', 'Bodø/Glimt', 'FK Bodo Glimt', 'Bodo Glimt'],
  [p('galatasaray'), 'Galatasaray'],
  [p('lask'), 'LASK', 'LASK Linz'],
  [p('sabah-fk'), 'Sabah', 'Sabah FK'],
  [p('shakhtar-donetsk'), 'Shakhtar Donetsk', 'Shakhtar'],
  [p('sk-slovan-bratislava'), 'Slovan Bratislava'],
  [p('slavia-praha'), 'Slavia Praha', 'Slavia Prague'],
  [p('viking-fk'), 'Viking', 'Viking FK'],
  [p('ac-omonia-nicosia'), 'Omonia', 'Omonia Nicosia'],
  [p('besiktas'), 'Besiktas', 'Beşiktaş'],
  [p('celtic'), 'Celtic'],
  [p('fc-ararat-armenia'), 'Ararat-Armenia', 'Ararat Armenia'],
  [p('ferencvaros-tc'), 'Ferencvaros', 'Ferencváros'],
  [p('gnk-dinamo-zagreb'), 'Dinamo Zagreb'],
  [p('hapoel-beer-sheva'), 'Hapoel Beer Sheva', "Hapoel Be'er Sheva"],
  [p('jagiellonia-bialystok'), 'Jagiellonia Bialystok', 'Jagiellonia'],
  [p('lech-poznan'), 'Lech Poznan', 'Lech Poznań'],
  [p('levski-sofia'), 'Levski Sofia'],
  [p('lillestrom-sk'), 'Lillestrom', 'Lillestrøm'],
  [p('nk-celje'), 'Celje', 'NK Celje'],
  [p('ofi-crete'), 'OFI Crete', 'OFI'],
  [p('olympiacos'), 'Olympiacos', 'Olympiakos'],
  [p('red-bull-salzburg'), 'Red Bull Salzburg', 'Salzburg', 'RB Salzburg'],
  [p('rsc-anderlecht'), 'Anderlecht'],
  [p('scu-torreense'), 'Torreense'],
  [p('sk-sturm-graz'), 'Sturm Graz'],
  [p('sparta-praha'), 'Sparta Praha', 'Sparta Prague'],
  [p('union-saint-gilloise'), 'Union Saint-Gilloise', 'Union SG', 'Royale Union SG'],
  [p('viktoria-plzen'), 'Viktoria Plzen', 'Viktoria Plzeň', 'Plzen'],
  [p('agf-aarhus'), 'AGF Aarhus', 'Aarhus', 'AGF'],
  [p('cska-sofia'), 'CSKA Sofia', 'CSKA-Sofia'],
  [p('csu-craiova'), 'Universitatea Craiova', 'CSU Craiova', 'U Craiova', 'Craiova'],
  [p('fc-copenhagen'), 'Copenhagen', 'FC Copenhagen', 'FC Kobenhavn', 'København'],
  [p('fc-iberia-1999'), 'Iberia 1999', 'FC Iberia 1999'],
  [p('fc-lugano'), 'Lugano', 'FC Lugano'],
  [p('fc-midtjylland'), 'Midtjylland', 'FC Midtjylland'],
  [p('fc-nordsjaelland'), 'Nordsjaelland', 'Nordsjælland'],
  [p('fc-thun'), 'Thun', 'FC Thun'],
  ['previews/fk-borac-banja-luka-logo-footylogos-320.webp', 'Borac Banja Luka', 'Borac'],
  [p('fk-jablonec'), 'Jablonec', 'FK Jablonec'],
  ['previews/fk-kauno-zalgiris-logo-footylogos-320.webp', 'Kauno Zalgiris', 'Kauno Žalgiris'],
  [p('heart-of-midlothian'), 'Hearts', 'Heart of Midlothian'],
  [p('hnk-hajduk-split'), 'Hajduk Split'],
  [p('inter-club-descaldes'), "Inter Club d'Escaldes", 'Inter Escaldes'],
  [p('kaa-gent'), 'Gent', 'KAA Gent'],
  [p('kairat-almaty'), 'Kairat', 'Kairat Almaty'],
  [p('kf-egnatia'), 'Egnatia', 'KF Egnatia'],
  [p('kups'), 'KuPS', 'Kuopion Palloseura'],
  [p('lincoln-red-imps'), 'Lincoln Red Imps'],
  [p('mjallby-aif'), 'Mjallby', 'Mjällby', 'Mjallby AIF'],
  [p('pafos-fc'), 'Pafos', 'Pafos FC'],
  [p('panathinaikos'), 'Panathinaikos'],
  [p('red-star-belgrade'), 'Crvena zvezda', 'Crvena Zvezda', 'Red Star Belgrade', 'Red Star'],
  ['previews/riga-fc-logo-footylogos-320.webp', 'Riga FC', 'Riga'],
  [p('sint-truiden'), 'Sint-Truiden', 'Sint Truiden', 'STVV'],
  [p('sk-brann'), 'Brann', 'SK Brann'],
  [p('trabzonspor'), 'Trabzonspor'],
];

/** Words that don't tell clubs apart ("FC", "SC"...). Kept in sync with names.ts. */
const CLUB_WORDS = new Set(['fc', 'cf', 'afc', 'sc', 'ac', 'as', 'ssc', 'club', 'the', 'cd', 'ud', 'sv', 'fk', 'sk', 'bk', '1', 'aif', 'rsc', 'kaa', 'gnk', 'hnk', 'nk', 'kf', 'tc', 'rc', 'sl', 'aj', 'ogc', 'tsg', 'vfb', 'rcd', 'losc']);

/** "1. FC Köln" -> "koln"; "Bodø/Glimt" -> "bodo glimt". */
export function clubKey(name: string | null | undefined): string {
  return (name ?? '')
    .replace(/[øØ]/g, 'o')
    .replace(/[æÆ]/g, 'ae')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[đĐ]/g, 'd')
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9 ]+/g, ' ')
    .split(/\s+/)
    .filter((w) => w && !CLUB_WORDS.has(w))
    .join(' ');
}

const INDEX: Map<string, string> = (() => {
  const m = new Map<string, string>();
  for (const [path, ...names] of ENTRIES) {
    for (const n of names) {
      const k = clubKey(n);
      if (k && !m.has(k)) m.set(k, FOOTYLOGOS_BASE + path);
    }
  }
  return m;
})();

/** FootyLogos image of a club, or null when the club isn't in the list. */
export function footyLogoOf(name: string | null | undefined): string | null {
  const k = clubKey(name);
  return (k && INDEX.get(k)) || null;
}

/** Number of clubs in the list (for tests). */
export const FOOTYLOGOS_CLUB_COUNT = ENTRIES.length;
