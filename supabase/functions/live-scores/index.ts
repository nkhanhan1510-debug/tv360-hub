// TV360 Sports Content Hub — Edge Function `live-scores` (Deno). One file, no imports, so it can also be
// pasted into Dashboard -> Edge Functions -> Deploy a new function -> Via editor.
//
// Called every minute by pg_cron (public.call_live_scores, migration 0015) only while a football match from
// the schedule is in play. API-Football's free plan gives 100 requests a day (reset 00:00 UTC = 07:00 VN),
// so each run first works out how often it may call today (planIntervalSec):
//   minutes still to be played today (overlapping matches count once) / requests left after keeping one
//   final check per kick-off time  -> wait at least that long between calls (never less than 60 s).
// A quiet day (one wave of matches) updates about every minute; the busiest day in the sheet about every
// 10 minutes, and the budget is never spent before the last match of the day.
// Each call:
//   GET /fixtures?live=all  (1 request, covers every live match) -> update / auto-link.
//   A linked match that has left the live list after its usual end is marked finished ("Hết giờ") with its
//   last known score, without another request (the free plan refuses /fixtures?ids=). Migration 0017 also
//   marks a match finished in the database when it is still shown live 3 hours after kick-off.
// Writes public.match_live_scores with the service role; the web app gets the rows by realtime.
//
// Only pg_cron can make it spend requests: without the cron secret (header x-cron-secret or JSON body
// {"secret": ...}) it answers 401 before reading the database or calling API-Football, whether Verify JWT
// is on or off. POST ?diag=1 answers only lengths and a match flag (never a value) and spends nothing.
//
// Secrets: API_FOOTBALL_KEY (required), CRON_SECRET and/or PURGE_SECRET (either one matches),
//          LIVE_MIN_INTERVAL_SEC (floor, default 60), LIVE_DAILY_CAP (default 95 of the 100 free requests).
// SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are provided by the platform.
// Deploy: npx supabase functions deploy live-scores --no-verify-jwt

const API_BASE = 'https://v3.football.api-sports.io';
export const MATCH_LIVE_MIN = 115; // a football match is live for about 115 min after kick-off (2 halves + break)
export const ACTIVE_AFTER_KICKOFF_MIN = 130; // follow a match this long after kick-off (stoppage time)
export const EXTRA_TIME_MAX_MIN = 180; // ...or up to this long while the API still shows it live (extra time, penalties)
export const MAX_INTERVAL_SEC = 30 * 60;
const LINK_MAX_DIFF_MIN = 45; // sheet kick-off vs API kick-off
const LINK_MIN_SCORE = 0.6;
// pg_cron calls once a minute: call on the tick nearest the planned interval, not the one after it
// (a 150 s plan used to give a call every 3 min; now every 2-3 min).
const CRON_TOLERANCE_MS = 30_000;

export const LIVE_STATUSES = new Set(['1H', 'HT', '2H', 'ET', 'BT', 'P', 'SUSP', 'INT', 'LIVE']);
export const FINAL_STATUSES = new Set(['FT', 'AET', 'PEN', 'PST', 'CANC', 'ABD', 'AWD', 'WO']);

// ---------------------------------------------------------------- team name matching (pure)

/** Vietnamese / short names -> the name API-Football uses (both sides already normalised). */
const ALIASES: Record<string, string> = {
  'viet nam': 'vietnam',
  'thai lan': 'thailand',
  campuchia: 'cambodia',
  lao: 'laos',
  'han quoc': 'south korea',
  'nhat ban': 'japan',
  'trung quoc': 'china',
  'dai loan': 'chinese taipei',
  uc: 'australia',
  'a rap xe ut': 'saudi arabia',
  'ma roc': 'morocco',
  'ai cap': 'egypt',
  duc: 'germany',
  phap: 'france',
  'tay ban nha': 'spain',
  anh: 'england',
  y: 'italy',
  'bo dao nha': 'portugal',
  'ha lan': 'netherlands',
  bi: 'belgium',
  'thuy si': 'switzerland',
  ao: 'austria',
  'thuy dien': 'sweden',
  'dan mach': 'denmark',
  'na uy': 'norway',
  'ba lan': 'poland',
  sec: 'czech republic',
  'cong hoa sec': 'czech republic',
  'tho nhi ky': 'turkey',
  'hy lap': 'greece',
  nga: 'russia',
  'xu wales': 'wales',
  'bac ai len': 'northern ireland',
  'cong hoa ireland': 'ireland',
  my: 'usa',
  'hoa ky': 'usa',
  'bo bien nga': 'ivory coast',
  'man utd': 'manchester united',
  'man united': 'manchester united',
  mu: 'manchester united',
  'man city': 'manchester city',
  spurs: 'tottenham',
  'tottenham hotspur': 'tottenham',
  'newcastle united': 'newcastle',
  'west ham united': 'west ham',
  'brighton hove albion': 'brighton',
  'wolverhampton': 'wolves',
  'wolverhampton wanderers': 'wolves',
  'nottingham forest': 'nottingham forest',
  'bayern munich': 'bayern munchen',
  bayern: 'bayern munchen',
  dortmund: 'borussia dortmund',
  bvb: 'borussia dortmund',
  gladbach: 'borussia monchengladbach',
  'monchengladbach': 'borussia monchengladbach',
  leverkusen: 'bayer leverkusen',
  leipzig: 'rb leipzig',
  frankfurt: 'eintracht frankfurt',
  psg: 'paris saint germain',
  'paris sg': 'paris saint germain',
  inter: 'inter',
  'inter milan': 'inter',
  'internazionale': 'inter',
  'ac milan': 'milan',
  atletico: 'atletico madrid',
  'atletico de madrid': 'atletico madrid',
  barca: 'barcelona',
  'real': 'real madrid',
  'sporting cp': 'sporting cp',
  'sporting lisbon': 'sporting cp',
  'hertha berlin': 'hertha bsc',
  'munich 1860': '1860 munchen',
  '1860 munich': '1860 munchen',
};

/** English / Vietnamese city names inside a club name -> the spelling API-Football uses ("Cologne" -> "1. FC Köln"). */
const CITY_WORDS: Record<string, string> = {
  cologne: 'koln',
  munich: 'munchen',
  nuremberg: 'nurnberg',
  hanover: 'hannover',
  brunswick: 'braunschweig',
  seville: 'sevilla',
  rome: 'roma',
  turin: 'torino',
  naples: 'napoli',
  lisbon: 'lisboa',
};

/** Words that carry no identity (club form). */
const STOP = new Set(['fc', 'cf', 'afc', 'sc', 'ac', 'as', 'ssc', 'club', 'the', 'cd', 'ud', 'sv', 'fk', 'sk', 'bk', 'calcio', '1', 'de', 'vs']);

export function normalizeTeam(raw: string): string {
  const s = (raw ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[đĐ]/g, 'd')
    .toLowerCase()
    .replace(/&/g, ' ')
    .replace(/[^a-z0-9 ]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  const direct = ALIASES[s];
  if (direct) return direct;
  const words = s
    .split(' ')
    .filter((w) => w && !STOP.has(w))
    .map((w) => CITY_WORDS[w] ?? w);
  const joined = words.join(' ');
  return ALIASES[joined] ?? joined;
}

/** 0..1, how likely two team names are the same team. */
export function teamSimilarity(a: string, b: string): number {
  const x = normalizeTeam(a);
  const y = normalizeTeam(b);
  if (!x || !y) return 0;
  if (x === y) return 1;
  const cx = x.replace(/ /g, '');
  const cy = y.replace(/ /g, '');
  if (cx === cy) return 1;
  // age groups / women / reserve sides must agree when either side names one
  const tag = (s: string) =>
    (s.match(/\b(u\d{2}|w|women|nu|ii)\b/g) ?? []).map((t) => (t === 'nu' || t === 'women' ? 'w' : t)).sort().join(',');
  if (tag(x) !== tag(y)) return 0;
  const shorter = cx.length <= cy.length ? cx : cy;
  const longer = cx.length <= cy.length ? cy : cx;
  if (shorter.length >= 4 && longer.includes(shorter)) return 0.9;
  const tx = new Set(x.split(' '));
  const ty = new Set(y.split(' '));
  let inter = 0;
  for (const t of tx) if (ty.has(t)) inter++;
  return inter / (tx.size + ty.size - inter);
}

/** "A vs B", "A - B", "A v B" -> [A, B] */
export function splitTitle(title: string): [string, string] | null {
  for (const re of [/\s+vs\.?\s+/i, /\s+v\.?\s+/i, /\s+[-–—]\s+/]) {
    const parts = (title ?? '').split(re);
    if (parts.length === 2 && parts[0].trim() && parts[1].trim()) return [parts[0].trim(), parts[1].trim()];
  }
  return null;
}

export interface MatchForLink {
  id: string;
  startAt: string;
  home: string;
  away: string;
}
export interface FixtureForLink {
  id: number;
  date: string;
  home: string;
  away: string;
}

/** Best fixture for a match, or null when none is close enough or two fixtures tie. */
export function pickFixture(m: MatchForLink, fixtures: FixtureForLink[], taken: Set<number> = new Set()): number | null {
  const t = Date.parse(m.startAt);
  let best: { id: number; score: number } | null = null;
  let tie = false;
  for (const f of fixtures) {
    if (taken.has(f.id)) continue;
    const diffMin = Math.abs(Date.parse(f.date) - t) / 60000;
    if (!(diffMin <= LINK_MAX_DIFF_MIN)) continue;
    const straight = Math.min(teamSimilarity(m.home, f.home), teamSimilarity(m.away, f.away));
    const swapped = Math.min(teamSimilarity(m.home, f.away), teamSimilarity(m.away, f.home)) - 0.05;
    const score = Math.max(straight, swapped);
    if (score < LINK_MIN_SCORE) continue;
    if (!best || score > best.score + 1e-9) {
      best = { id: f.id, score };
      tie = false;
    } else if (Math.abs(score - best.score) < 1e-9) tie = true;
  }
  return best && !tie ? best.id : null;
}

// ---------------------------------------------------------------- API-Football response -> row patch (pure)

export interface ApiFixture {
  fixture: { id: number; date: string; status: { short: string; elapsed: number | null; extra?: number | null } };
  teams: { home: { name: string }; away: { name: string } };
  goals: { home: number | null; away: number | null };
  score?: { penalty?: { home: number | null; away: number | null } };
}

export function rowFromFixture(f: ApiFixture) {
  return {
    api_fixture_id: f.fixture.id,
    status_short: f.fixture.status.short,
    elapsed: f.fixture.status.elapsed ?? null,
    extra_time: f.fixture.status.extra ?? null,
    home_goals: f.goals.home,
    away_goals: f.goals.away,
    home_pen: f.score?.penalty?.home ?? null,
    away_pen: f.score?.penalty?.away ?? null,
    home_name: f.teams.home.name,
    away_name: f.teams.away.name,
  };
}

// ---------------------------------------------------------------- finishing a match (pure)

const MINUTE = 60000;

/** Minutes after kick-off when a match that left the live list counts as over even if it was last seen before 90'. */
export const ASSUME_OVER_AFTER_MIN = 110;

/**
 * Final status for a linked match that is no longer in API-Football's live list, or null to wait.
 * It counts as over when it was last seen in stoppage time (90'+), in extra time or penalties, or when
 * ASSUME_OVER_AFTER_MIN minutes have passed since kick-off. ET -> AET, P -> PEN, anything else -> FT.
 */
export function finishedStatus(last: { status: string | null; elapsed: number | null }, kickoffMs: number, nowMs: number): string | null {
  const s = last.status ?? '';
  if (!LIVE_STATUSES.has(s)) return null; // never seen live: no score to keep
  const lateInMatch = s === 'ET' || s === 'BT' || s === 'P' || (last.elapsed ?? 0) >= 90;
  if (!lateInMatch && nowMs < kickoffMs + ASSUME_OVER_AFTER_MIN * MINUTE) return null;
  return s === 'P' ? 'PEN' : s === 'ET' || s === 'BT' ? 'AET' : 'FT';
}

// ---------------------------------------------------------------- request budget

/** Next 00:00 UTC after `nowMs` (API-Football resets the daily quota then). */
export function quotaDayEnd(nowMs: number): number {
  const d = new Date(nowMs);
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() + 1);
}

/** Milliseconds between now and the quota reset during which at least one match is live. */
export function remainingLiveMs(nowMs: number, kickoffsMs: number[], dayEndMs = quotaDayEnd(nowMs)): number {
  const ivs = kickoffsMs
    .map((k) => [Math.max(k, nowMs), Math.min(k + MATCH_LIVE_MIN * MINUTE, dayEndMs)] as [number, number])
    .filter(([a, b]) => b > a)
    .sort((x, y) => x[0] - y[0]);
  let total = 0;
  let cur: [number, number] | null = null;
  for (const iv of ivs) {
    if (cur && iv[0] <= cur[1]) cur[1] = Math.max(cur[1], iv[1]);
    else {
      if (cur) total += cur[1] - cur[0];
      cur = [iv[0], iv[1]];
    }
  }
  if (cur) total += cur[1] - cur[0];
  return total;
}

/** One `ids=` request per kick-off time that has not ended yet, to read the final score. */
export function finalChecksNeeded(nowMs: number, kickoffsMs: number[], dayEndMs = quotaDayEnd(nowMs)): number {
  return new Set(kickoffsMs.filter((k) => k + ACTIVE_AFTER_KICKOFF_MIN * MINUTE > nowMs && k < dayEndMs)).size;
}

/**
 * Seconds to wait between `live=all` calls so that the requests left today last until the last match
 * of the day ends, keeping one final check per kick-off time. Infinity = only final checks are left.
 */
export function planIntervalSec(opts: { nowMs: number; kickoffsMs: number[]; callsLeft: number; minSec?: number; maxSec?: number }): number {
  const { nowMs, kickoffsMs, callsLeft } = opts;
  const minSec = opts.minSec ?? 60;
  const maxSec = opts.maxSec ?? MAX_INTERVAL_SEC;
  const usable = callsLeft - finalChecksNeeded(nowMs, kickoffsMs);
  if (usable <= 0) return Infinity;
  const live = remainingLiveMs(nowMs, kickoffsMs);
  if (live <= 0) return minSec;
  return Math.min(maxSec, Math.max(minSec, Math.ceil(live / 1000 / usable)));
}

// ---------------------------------------------------------------- server (Deno only)

type Json = Record<string, unknown>;
function json(status: number, body: Json): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
}
function safeEqual(a: string, b: string): boolean {
  const ea = new TextEncoder().encode(a);
  const eb = new TextEncoder().encode(b);
  let diff = ea.length ^ eb.length;
  const n = Math.max(ea.length, eb.length);
  for (let i = 0; i < n; i++) diff |= (ea[i] ?? 0) ^ (eb[i] ?? 0);
  return diff === 0;
}

interface LiveRow {
  id: string;
  match_id: string;
  api_fixture_id: number | null;
  link_mode: 'auto' | 'manual';
  status_short: string | null;
  elapsed: number | null;
}

/** Trims spaces, tabs, line breaks and one pair of wrapping quotes (a common copy-paste slip). */
export function cleanSecret(v: string | null | undefined): string {
  let s = (v ?? '').trim();
  if (s.length >= 2 && ((s[0] === '"' && s.endsWith('"')) || (s[0] === "'" && s.endsWith("'")))) s = s.slice(1, -1).trim();
  return s;
}

/**
 * The cron secret may arrive in the x-cron-secret header or in the JSON body {"secret": ...} (pg_net can
 * mangle a header value, see purge-storage / migration 0013), and may equal CRON_SECRET or PURGE_SECRET.
 */
export function checkCronSecret(given: string[], accepted: string[]): boolean {
  const g = given.map(cleanSecret).filter(Boolean);
  const a = accepted.map(cleanSecret).filter(Boolean);
  let ok = false;
  for (const x of g) for (const y of a) if (safeEqual(x, y)) ok = true;
  return ok;
}

async function handle(req: Request, env: (k: string) => string | undefined): Promise<Response> {
  if (req.method !== 'POST') return json(405, { error: 'method_not_allowed' });
  const apiKey = env('API_FOOTBALL_KEY')?.trim();
  const accepted = [env('CRON_SECRET'), env('PURGE_SECRET')].map(cleanSecret).filter(Boolean);
  const supaUrl = env('SUPABASE_URL');
  const serviceKey = env('SUPABASE_SERVICE_ROLE_KEY');
  if (!supaUrl || !serviceKey || accepted.length === 0) return json(500, { error: 'not_configured' });
  const headerSecret = cleanSecret(req.headers.get('x-cron-secret'));
  let bodySecret = '';
  try {
    const parsed: unknown = await req.json();
    const v = (parsed as { secret?: unknown } | null)?.secret;
    if (typeof v === 'string') bodySecret = cleanSecret(v);
  } catch {
    // empty or invalid body: treated as absent
  }
  const authorized = checkCronSecret([headerSecret, bodySecret], accepted);
  // ?diag=1 answers lengths and a match flag only, never a value, and spends no API request.
  if (new URL(req.url).searchParams.get('diag') === '1') {
    return json(200, {
      headerLen: headerSecret.length,
      bodyLen: bodySecret.length,
      cronSecretLen: cleanSecret(env('CRON_SECRET')).length,
      purgeSecretLen: cleanSecret(env('PURGE_SECRET')).length,
      match: authorized,
    });
  }
  if (!authorized) {
    console.warn('live-scores unauthorized', {
      headerLen: headerSecret.length,
      bodyLen: bodySecret.length,
      acceptedLens: accepted.map((x) => x.length),
      headerNames: [...req.headers.keys()].sort(),
    });
    return json(401, { error: 'unauthorized' });
  }
  if (!apiKey) return json(500, { error: 'missing API_FOOTBALL_KEY' });

  const minInterval = Number(env('LIVE_MIN_INTERVAL_SEC') ?? 60) || 60;
  const dailyCap = Number(env('LIVE_DAILY_CAP') ?? 95) || 95;

  const rest = async (path: string, init: RequestInit = {}) => {
    const r = await fetch(`${supaUrl}/rest/v1/${path}`, {
      ...init,
      headers: { apikey: serviceKey, Authorization: `Bearer ${serviceKey}`, 'Content-Type': 'application/json', ...(init.headers ?? {}) },
    });
    if (!r.ok) throw new Error(`db ${r.status} ${path.split('?')[0]}: ${(await r.text()).slice(0, 200)}`);
    const text = await r.text();
    return text ? JSON.parse(text) : null;
  };
  const setMeta = (patch: Json) => rest('live_score_meta?id=eq.1', { method: 'PATCH', body: JSON.stringify({ ...patch, updated_at: new Date().toISOString() }) });

  // ---- quota
  const now = new Date();
  const nowMs = now.getTime();
  const today = now.toISOString().slice(0, 10); // API-Football quota resets at 00:00 UTC
  const [meta] = ((await rest('live_score_meta?id=eq.1&select=*')) ?? []) as {
    day: string | null;
    calls_today: number;
    last_call_at: string | null;
    api_remaining: number | null;
  }[];
  const sameDay = meta?.day === today;
  let callsToday = sameDay ? meta.calls_today : 0;
  const apiRemaining = sameDay ? meta.api_remaining : null; // what API-Football itself reported last time
  const callsLeft = () => Math.min(dailyCap - callsToday, apiRemaining == null ? Infinity : apiRemaining - (100 - dailyCap));
  if (callsLeft() <= 0) return json(200, { skipped: 'daily_cap', callsToday });

  // ---- football matches still to be played before the quota resets
  const from = new Date(nowMs - EXTRA_TIME_MAX_MIN * MINUTE).toISOString();
  const to = new Date(quotaDayEnd(nowMs)).toISOString();
  const raw = ((await rest(
    `matches?select=id,title,start_at,home_participant_id,away_participant_id,competitions(sports(name))` +
      `&start_at=gte.${encodeURIComponent(from)}&start_at=lt.${encodeURIComponent(to)}&status=not.in.(cancelled,postponed)`,
  )) ?? []) as { id: string; title: string; start_at: string; home_participant_id: string | null; away_participant_id: string | null; competitions: { sports: { name: string } | null } | null }[];
  const isFootball = (n: string | undefined) => ['bong da', 'football', 'soccer'].includes(normalizeTeam(n ?? ''));
  const dayMatches = raw.filter((m) => isFootball(m.competitions?.sports?.name));
  if (!dayMatches.length) return json(200, { skipped: 'no_match' });

  const rows = (((await rest(`match_live_scores?select=id,match_id,api_fixture_id,link_mode,status_short,elapsed&match_id=in.(${dayMatches.map((m) => m.id).join(',')})`)) ?? []) as LiveRow[]);
  const rowByMatch = new Map(rows.map((r) => [r.match_id, r]));
  const notOver = dayMatches.filter((m) => !FINAL_STATUSES.has(rowByMatch.get(m.id)?.status_short ?? ''));
  // in play now: kicked off, not final, not turned off by a manager ("manual" without a fixture), and
  // either within 130 min of kick-off or still shown live by the API (extra time, penalties)
  const matches = notOver.filter((m) => {
    const row = rowByMatch.get(m.id);
    if (row?.link_mode === 'manual' && !row.api_fixture_id) return false;
    const k = Date.parse(m.start_at);
    return k <= nowMs + MINUTE && (k >= nowMs - ACTIVE_AFTER_KICKOFF_MIN * MINUTE || LIVE_STATUSES.has(row?.status_short ?? ''));
  });
  if (!matches.length) return json(200, { skipped: 'no_match_in_play' });

  // ---- pace: spread what is left of today's requests over what is left of today's matches
  const kickoffs = notOver
    .filter((m) => !(rowByMatch.get(m.id)?.link_mode === 'manual' && !rowByMatch.get(m.id)?.api_fixture_id))
    .map((m) => Date.parse(m.start_at));
  const intervalSec = planIntervalSec({ nowMs, kickoffsMs: kickoffs, callsLeft: callsLeft(), minSec: minInterval });
  const sinceLast = meta?.last_call_at ? nowMs - Date.parse(meta.last_call_at) : Infinity;
  const linkedLive = matches.filter((m) => rowByMatch.get(m.id)?.api_fixture_id);
  // a match that already passed its usual end and is still not final gets one check even when paced out
  const overdue = linkedLive.some((m) => Date.parse(m.start_at) + MATCH_LIVE_MIN * MINUTE < nowMs - 5 * MINUTE);
  // the requests kept back for final checks are spent here: one live=all after a match's usual end
  const canExtra = callsLeft() > 0;
  if (sinceLast < intervalSec * 1000 - CRON_TOLERANCE_MS && !(overdue && canExtra && sinceLast >= 5 * MINUTE)) {
    return json(200, { skipped: 'interval', intervalSec: Number.isFinite(intervalSec) ? intervalSec : null });
  }

  const pIds = [...new Set(matches.flatMap((m) => [m.home_participant_id, m.away_participant_id]).filter(Boolean))] as string[];
  const parts = pIds.length ? (((await rest(`participants?select=id,name&id=in.(${pIds.join(',')})`)) ?? []) as { id: string; name: string }[]) : [];
  const pName = new Map(parts.map((p) => [p.id, p.name]));

  // ---- API calls
  let remaining: number | null = null;
  const api = async (path: string): Promise<ApiFixture[]> => {
    callsToday++;
    const r = await fetch(`${API_BASE}${path}`, { headers: { 'x-apisports-key': apiKey } });
    const rem = Number(r.headers.get('x-ratelimit-requests-remaining'));
    if (Number.isFinite(rem)) remaining = rem;
    const body = (await r.json().catch(() => null)) as { response?: ApiFixture[]; errors?: unknown } | null;
    const errs = body?.errors;
    const hasErr = Array.isArray(errs) ? errs.length > 0 : errs && typeof errs === 'object' && Object.keys(errs).length > 0;
    if (!r.ok || hasErr) throw new Error(`api ${r.status} ${JSON.stringify(errs ?? '').slice(0, 200)}`);
    return body?.response ?? [];
  };

  const upserts: Json[] = [];
  const unlinked: string[] = []; // matches in play that found no fixture in the live list (name check)
  const finished: { id: string; status: string }[] = [];
  let error: string | null = null;
  try {
    const live = await api('/fixtures?live=all');
    const byId = new Map(live.map((f) => [f.fixture.id, f]));
    const taken = new Set(rows.map((r) => r.api_fixture_id).filter((x): x is number => typeof x === 'number'));
    const candidates: FixtureForLink[] = live.map((f) => ({ id: f.fixture.id, date: f.fixture.date, home: f.teams.home.name, away: f.teams.away.name }));
    const stamp = now.toISOString();

    for (const m of matches) {
      const row = rowByMatch.get(m.id);
      if (row?.api_fixture_id) {
        const f = byId.get(row.api_fixture_id);
        if (f) upserts.push({ match_id: m.id, link_mode: row.link_mode, ...rowFromFixture(f), polled_at: stamp });
        else {
          // gone from the live list: once it is late enough in the match, it ended. Keep the last score.
          const st = finishedStatus({ status: row.status_short, elapsed: row.elapsed }, Date.parse(m.start_at), nowMs);
          if (st) finished.push({ id: row.id, status: st });
        }
        continue;
      }
      if (row?.link_mode === 'manual') continue; // a manager chose "do not follow"
      if (!Number.isFinite(intervalSec) || Date.parse(m.start_at) < nowMs - ACTIVE_AFTER_KICKOFF_MIN * MINUTE) continue;
      const teams =
        m.home_participant_id && m.away_participant_id && pName.get(m.home_participant_id) && pName.get(m.away_participant_id)
          ? ([pName.get(m.home_participant_id)!, pName.get(m.away_participant_id)!] as [string, string])
          : splitTitle(m.title);
      if (!teams) continue;
      const id = pickFixture({ id: m.id, startAt: m.start_at, home: teams[0], away: teams[1] }, candidates, taken);
      if (id == null) {
        if (Date.parse(m.start_at) <= nowMs) unlinked.push(m.title);
        continue;
      }
      taken.add(id);
      upserts.push({ match_id: m.id, link_mode: 'auto', ...rowFromFixture(byId.get(id)!), polled_at: stamp });
    }

    for (const f of finished) {
      await rest(`match_live_scores?id=eq.${f.id}`, {
        method: 'PATCH',
        headers: { Prefer: 'return=minimal' },
        body: JSON.stringify({ status_short: f.status, polled_at: stamp }),
      });
    }

    if (upserts.length) {
      await rest('match_live_scores?on_conflict=match_id', {
        method: 'POST',
        headers: { Prefer: 'resolution=merge-duplicates,return=minimal' },
        body: JSON.stringify(upserts),
      });
    }
  } catch (e) {
    error = e instanceof Error ? e.message : 'unknown';
    console.error('live-scores failed', error);
  }

  await setMeta({ day: today, calls_today: callsToday, last_call_at: now.toISOString(), last_error: error, api_remaining: remaining ?? apiRemaining });
  return json(error ? 502 : 200, {
    matches: matches.length,
    updated: upserts.length,
    finished: finished.length,
    ...(unlinked.length ? { unlinked } : {}),
    callsToday,
    remaining,
    nextInSec: Number.isFinite(intervalSec) ? intervalSec : null,
    error,
  });
}

// deno-lint-ignore no-explicit-any
const DenoNs = (globalThis as any).Deno;
if (DenoNs?.serve) DenoNs.serve((req: Request) => handle(req, (k) => DenoNs.env.get(k)));
