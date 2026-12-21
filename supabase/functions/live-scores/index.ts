// TV360 Sports Content Hub — Edge Function `live-scores` (Deno). One file, no imports, so it can also be
// pasted into Dashboard -> Edge Functions -> Deploy a new function -> Via editor.
//
// Two states, few requests (2026-12-21). The web app shows "Đang diễn ra" from kick-off for 120 minutes on its
// own (from the schedule, no request), then "Kết thúc". This function only fetches the RESULT:
//   pg_cron calls public.call_live_scores() every minute, but the SQL gate (migration 0018) only calls this
//   function when a football match kicked off 120-240 min ago, has no final result yet, was not checked in the
//   last 15 minutes and has had fewer than 3 checks.
//   Each run: GET /fixtures?date=<kick-off day, UTC> (1 request per day, covers every due match of that day),
//   links each due match by team names + kick-off time (or the fixture id a manager set), and writes the score
//   only when API-Football says the match is over (FT / AET / PEN, or PST / CANC / ABD / AWD / WO).
//   Not over yet (extra time) -> try again 15 min later, at most 3 times. So one wave of matches costs 1 request,
//   2-3 when a match runs long. A live (in-play) score is never written, so a half-time score can not end up
//   shown as the result.
//   An account-level refusal (suspended key, wrong key) stops all calls until 00:00 UTC (quota day), and any
//   other error waits 15 minutes before the next try.
// Writes public.match_live_scores with the service role; the web app gets the rows by realtime.
//
// Only pg_cron can make it spend requests: without the cron secret (header x-cron-secret or JSON body
// {"secret": ...}) it answers 401 before reading the database or calling API-Football, whether Verify JWT
// is on or off. POST ?diag=1 answers only lengths and a match flag (never a value) and spends nothing.
//
// Secrets: API_FOOTBALL_KEY (required), CRON_SECRET and/or PURGE_SECRET (either one matches),
//          LIVE_DAILY_CAP (default 95 of the 100 free requests, a safety net only).
// SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are provided by the platform.
// Deploy: npx supabase functions deploy live-scores --no-verify-jwt

const API_BASE = 'https://v3.football.api-sports.io';
const LINK_MAX_DIFF_MIN = 45; // sheet kick-off vs API kick-off
const LINK_MIN_SCORE = 0.6;
const MINUTE = 60000;

/** The web app shows "Đang diễn ra" for this long after kick-off; the first result check comes then. */
export const RESULT_AFTER_MIN = 120;
/** A match not over yet (extra time, delay) is checked again after this long... */
export const RETRY_EVERY_MIN = 15;
/** ...at most this many times in all... */
export const MAX_CHECKS = 3;
/** ...and never later than this after kick-off. */
export const GIVE_UP_AFTER_MIN = 240;

/** Over with a result (shown as "Kết thúc a-b"). */
export const RESULT_STATUSES = new Set(['FT', 'AET', 'PEN', 'AWD', 'WO']);
/** Over: a result or postponed / cancelled / abandoned. Nothing more to fetch. */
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

// ---------------------------------------------------------------- when to fetch a result (pure)

export interface ResultRow {
  status_short: string | null;
  polled_at: string | null;
  attempts?: number | null;
  link_mode?: 'auto' | 'manual';
  api_fixture_id?: number | null;
}

/** A manager turned the score off for this match ("manual" without a fixture). */
export const isTurnedOff = (row?: ResultRow | null) => !!row && row.link_mode === 'manual' && !row.api_fixture_id;

/**
 * True when the result of a match kicked off at `kickoffMs` should be fetched now: 120-240 min after
 * kick-off, no final status yet, not turned off, fewer than 3 checks and none in the last 15 minutes.
 */
export function isDue(kickoffMs: number, row: ResultRow | null | undefined, nowMs: number): boolean {
  if (isTurnedOff(row)) return false;
  if (row && FINAL_STATUSES.has(row.status_short ?? '')) return false;
  if (nowMs < kickoffMs + RESULT_AFTER_MIN * MINUTE || nowMs > kickoffMs + GIVE_UP_AFTER_MIN * MINUTE) return false;
  if ((row?.attempts ?? 0) >= MAX_CHECKS) return false;
  if (row?.polled_at && nowMs - Date.parse(row.polled_at) < RETRY_EVERY_MIN * MINUTE) return false;
  return true;
}

/** Days (UTC, YYYY-MM-DD) to ask /fixtures?date= for: one request per day covers all its matches. */
export function resultDays(kickoffsMs: number[]): string[] {
  return [...new Set(kickoffsMs.map((k) => new Date(k).toISOString().slice(0, 10)))].sort();
}

/** An API answer that refuses the account itself (suspended, wrong or missing key): stop for the day. */
export function isAccountError(errors: unknown): boolean {
  const s = JSON.stringify(errors ?? '').toLowerCase();
  return /suspend|"access"|"token"|api key|apikey|subscription/.test(s);
}

/** Next 00:00 UTC after `nowMs` (API-Football resets the daily quota then). */
export function quotaDayEnd(nowMs: number): number {
  const d = new Date(nowMs);
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() + 1);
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
  polled_at: string | null;
  attempts: number | null;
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
  // ---- quota and back-off
  const now = new Date();
  const nowMs = now.getTime();
  const stamp = now.toISOString();
  const today = stamp.slice(0, 10); // API-Football quota resets at 00:00 UTC
  const [meta] = ((await rest('live_score_meta?id=eq.1&select=*')) ?? []) as {
    day: string | null;
    calls_today: number;
    last_call_at: string | null;
    last_error: string | null;
    api_remaining: number | null;
  }[];
  const sameDay = meta?.day === today;
  if (sameDay && meta.last_error?.startsWith('blocked:')) return json(200, { skipped: 'account_blocked' });
  const sinceLast = meta?.last_call_at ? nowMs - Date.parse(meta.last_call_at) : Infinity;
  if (meta?.last_error && sinceLast < RETRY_EVERY_MIN * MINUTE) return json(200, { skipped: 'backoff' });
  let callsToday = sameDay ? meta.calls_today : 0;
  const apiRemaining = sameDay ? meta.api_remaining : null; // what API-Football itself reported last time
  const callsLeft = () => Math.min(dailyCap - callsToday, apiRemaining == null ? Infinity : apiRemaining - (100 - dailyCap));

  // ---- football matches whose result is due
  const from = new Date(nowMs - GIVE_UP_AFTER_MIN * MINUTE).toISOString();
  const to = new Date(nowMs - RESULT_AFTER_MIN * MINUTE).toISOString();
  const raw = ((await rest(
    `matches?select=id,title,start_at,home_participant_id,away_participant_id,competitions(sports(name))` +
      `&start_at=gte.${encodeURIComponent(from)}&start_at=lte.${encodeURIComponent(to)}&status=not.in.(cancelled,postponed)`,
  )) ?? []) as { id: string; title: string; start_at: string; home_participant_id: string | null; away_participant_id: string | null; competitions: { sports: { name: string } | null } | null }[];
  const isFootball = (n: string | undefined) => ['bong da', 'football', 'soccer'].includes(normalizeTeam(n ?? ''));
  const football = raw.filter((m) => isFootball(m.competitions?.sports?.name));
  if (!football.length) return json(200, { skipped: 'no_match' });

  const rows = (((await rest(
    `match_live_scores?select=id,match_id,api_fixture_id,link_mode,status_short,polled_at,attempts&match_id=in.(${football.map((m) => m.id).join(',')})`,
  )) ?? []) as LiveRow[]);
  const rowByMatch = new Map(rows.map((r) => [r.match_id, r]));
  const due = football.filter((m) => isDue(Date.parse(m.start_at), rowByMatch.get(m.id), nowMs));
  if (!due.length) return json(200, { skipped: 'nothing_due' });
  const days = resultDays(due.map((m) => Date.parse(m.start_at)));
  if (callsLeft() < days.length) return json(200, { skipped: 'daily_cap', callsToday });

  const pIds = [...new Set(due.flatMap((m) => [m.home_participant_id, m.away_participant_id]).filter(Boolean))] as string[];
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
    if (r.status === 401 || r.status === 403 || (hasErr && isAccountError(errs))) {
      throw new Error(`blocked: api ${r.status} ${JSON.stringify(errs ?? '').slice(0, 200)}`);
    }
    if (!r.ok || hasErr) throw new Error(`api ${r.status} ${JSON.stringify(errs ?? '').slice(0, 200)}`);
    return body?.response ?? [];
  };

  const results: Json[] = []; // over: full row with the score
  const pending: Json[] = []; // not over yet / not found: only the check count
  const unlinked: string[] = [];
  let error: string | null = null;
  try {
    const fixtures: ApiFixture[] = [];
    for (const d of days) fixtures.push(...(await api(`/fixtures?date=${d}&timezone=UTC`)));
    const byId = new Map(fixtures.map((f) => [f.fixture.id, f]));
    const taken = new Set(rows.map((r) => r.api_fixture_id).filter((x): x is number => typeof x === 'number'));
    const candidates: FixtureForLink[] = fixtures.map((f) => ({ id: f.fixture.id, date: f.fixture.date, home: f.teams.home.name, away: f.teams.away.name }));

    for (const m of due) {
      const row = rowByMatch.get(m.id);
      const linkMode = row?.link_mode ?? 'auto';
      let f = row?.api_fixture_id ? byId.get(row.api_fixture_id) : undefined;
      if (!f && !row?.api_fixture_id) {
        const teams =
          m.home_participant_id && m.away_participant_id && pName.get(m.home_participant_id) && pName.get(m.away_participant_id)
            ? ([pName.get(m.home_participant_id)!, pName.get(m.away_participant_id)!] as [string, string])
            : splitTitle(m.title);
        const id = teams ? pickFixture({ id: m.id, startAt: m.start_at, home: teams[0], away: teams[1] }, candidates, taken) : null;
        if (id != null) {
          taken.add(id);
          f = byId.get(id);
        }
      }
      const attempts = (row?.attempts ?? 0) + 1;
      if (f && FINAL_STATUSES.has(f.fixture.status.short)) {
        results.push({ match_id: m.id, link_mode: linkMode, ...rowFromFixture(f), attempts, polled_at: stamp });
      } else {
        if (!f) unlinked.push(m.title);
        pending.push({ match_id: m.id, link_mode: linkMode, api_fixture_id: f?.fixture.id ?? row?.api_fixture_id ?? null, attempts, polled_at: stamp });
      }
    }

    // two upserts so every object in one request has the same keys (PostgREST)
    for (const batch of [results, pending]) {
      if (!batch.length) continue;
      await rest('match_live_scores?on_conflict=match_id', {
        method: 'POST',
        headers: { Prefer: 'resolution=merge-duplicates,return=minimal' },
        body: JSON.stringify(batch),
      });
    }
  } catch (e) {
    error = e instanceof Error ? e.message : 'unknown';
    console.error('live-scores failed', error);
  }

  await setMeta({ day: today, calls_today: callsToday, last_call_at: stamp, last_error: error, api_remaining: remaining ?? apiRemaining });
  return json(error ? 502 : 200, {
    due: due.length,
    results: results.length,
    pending: pending.length,
    ...(unlinked.length ? { unlinked } : {}),
    callsToday,
    remaining,
    error,
  });
}

// deno-lint-ignore no-explicit-any
const DenoNs = (globalThis as any).Deno;
if (DenoNs?.serve) DenoNs.serve((req: Request) => handle(req, (k) => DenoNs.env.get(k)));

