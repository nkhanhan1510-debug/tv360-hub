// TV360 Sports Content Hub — Edge Function `live-scores` (Deno). One file, no imports, so it can also be
// pasted into Dashboard -> Edge Functions -> Deploy a new function -> Via editor.
//
// Called every minute by pg_cron (public.call_live_scores, migration 0015) only while a football match is
// near kick-off or in play. Each run, at most every LIVE_MIN_INTERVAL_SEC seconds:
//   1. GET /fixtures?live=all            (1 API request) -> update linked matches, auto-link new ones
//   2. GET /fixtures?ids=a-b-c (<= 20)  (only when a linked match is missing from the live list, e.g. it just
//                                        ended or has not started) -> final score / status
// Writes public.match_live_scores with the service role; the web app gets the rows by realtime.
//
// Secrets: API_FOOTBALL_KEY (required), CRON_SECRET or PURGE_SECRET (the header x-cron-secret),
//          LIVE_MIN_INTERVAL_SEC (default 180), LIVE_DAILY_CAP (default 95, free plan = 100 requests/day).
// SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are provided by the platform.
// Deploy: npx supabase functions deploy live-scores --no-verify-jwt

const API_BASE = 'https://v3.football.api-sports.io';
const WINDOW_BEFORE_MIN = 180; // kick-off up to 3h ago
const WINDOW_AFTER_MIN = 15; // kick-off up to 15 min ahead
const LINK_MAX_DIFF_MIN = 45; // sheet kick-off vs API kick-off
const LINK_MIN_SCORE = 0.6;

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
  const words = s.split(' ').filter((w) => w && !STOP.has(w));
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
  // age groups / women must agree when either side names one
  const tag = (s: string) => (s.match(/\b(u\d{2}|w|women|nu)\b/g) ?? []).map((t) => (t === 'nu' || t === 'women' ? 'w' : t)).sort().join(',');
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
}

async function handle(req: Request, env: (k: string) => string | undefined): Promise<Response> {
  if (req.method !== 'POST') return json(405, { error: 'method_not_allowed' });
  const apiKey = env('API_FOOTBALL_KEY')?.trim();
  const cronSecret = (env('CRON_SECRET') ?? env('PURGE_SECRET') ?? '').trim();
  const supaUrl = env('SUPABASE_URL');
  const serviceKey = env('SUPABASE_SERVICE_ROLE_KEY');
  if (!supaUrl || !serviceKey || !cronSecret) return json(500, { error: 'not_configured' });
  const given = (req.headers.get('x-cron-secret') ?? '').trim();
  if (!given || !safeEqual(given, cronSecret)) return json(401, { error: 'unauthorized' });
  if (!apiKey) return json(500, { error: 'missing API_FOOTBALL_KEY' });

  const minInterval = Number(env('LIVE_MIN_INTERVAL_SEC') ?? 180) || 180;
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

  // ---- quota / interval
  const now = new Date();
  const today = now.toISOString().slice(0, 10); // API-Football quota resets at 00:00 UTC
  const [meta] = ((await rest('live_score_meta?id=eq.1&select=*')) ?? []) as { day: string | null; calls_today: number; last_call_at: string | null }[];
  let callsToday = meta && meta.day === today ? meta.calls_today : 0;
  if (meta?.last_call_at && now.getTime() - Date.parse(meta.last_call_at) < minInterval * 1000 - 5000) return json(200, { skipped: 'interval' });
  if (callsToday >= dailyCap) return json(200, { skipped: 'daily_cap', callsToday });

  // ---- football matches in the window
  const from = new Date(now.getTime() - WINDOW_BEFORE_MIN * 60000).toISOString();
  const to = new Date(now.getTime() + WINDOW_AFTER_MIN * 60000).toISOString();
  const raw = ((await rest(
    `matches?select=id,title,start_at,home_participant_id,away_participant_id,competitions(sports(name))` +
      `&start_at=gte.${encodeURIComponent(from)}&start_at=lte.${encodeURIComponent(to)}&status=not.in.(cancelled,postponed)`,
  )) ?? []) as { id: string; title: string; start_at: string; home_participant_id: string | null; away_participant_id: string | null; competitions: { sports: { name: string } | null } | null }[];
  const isFootball = (n: string | undefined) => ['bong da', 'football', 'soccer'].includes(normalizeTeam(n ?? ''));
  const matches = raw.filter((m) => isFootball(m.competitions?.sports?.name));
  if (!matches.length) return json(200, { skipped: 'no_match' });

  const pIds = [...new Set(matches.flatMap((m) => [m.home_participant_id, m.away_participant_id]).filter(Boolean))] as string[];
  const parts = pIds.length ? (((await rest(`participants?select=id,name&id=in.(${pIds.join(',')})`)) ?? []) as { id: string; name: string }[]) : [];
  const pName = new Map(parts.map((p) => [p.id, p.name]));
  const rows = (((await rest(`match_live_scores?select=id,match_id,api_fixture_id,link_mode,status_short&match_id=in.(${matches.map((m) => m.id).join(',')})`)) ?? []) as LiveRow[]);
  const rowByMatch = new Map(rows.map((r) => [r.match_id, r]));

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
  let error: string | null = null;
  try {
    const live = await api('/fixtures?live=all');
    const byId = new Map(live.map((f) => [f.fixture.id, f]));
    const taken = new Set(rows.map((r) => r.api_fixture_id).filter((x): x is number => typeof x === 'number'));
    const candidates: FixtureForLink[] = live.map((f) => ({ id: f.fixture.id, date: f.fixture.date, home: f.teams.home.name, away: f.teams.away.name }));
    const missing: number[] = [];
    const stamp = now.toISOString();

    for (const m of matches) {
      const row = rowByMatch.get(m.id);
      if (row?.api_fixture_id) {
        const f = byId.get(row.api_fixture_id);
        if (f) upserts.push({ match_id: m.id, link_mode: row.link_mode, ...rowFromFixture(f), polled_at: stamp });
        else if (!FINAL_STATUSES.has(row.status_short ?? '') && Date.parse(m.start_at) <= now.getTime() + 5 * 60000) missing.push(row.api_fixture_id);
        continue;
      }
      if (row?.link_mode === 'manual') continue; // a manager chose "do not follow"
      const teams =
        m.home_participant_id && m.away_participant_id && pName.get(m.home_participant_id) && pName.get(m.away_participant_id)
          ? ([pName.get(m.home_participant_id)!, pName.get(m.away_participant_id)!] as [string, string])
          : splitTitle(m.title);
      if (!teams) continue;
      const id = pickFixture({ id: m.id, startAt: m.start_at, home: teams[0], away: teams[1] }, candidates, taken);
      if (id == null) continue;
      taken.add(id);
      upserts.push({ match_id: m.id, link_mode: 'auto', ...rowFromFixture(byId.get(id)!), polled_at: stamp });
    }

    if (missing.length && callsToday < dailyCap && (remaining == null || remaining > 1)) {
      const ids = missing.slice(0, 20);
      const done = await api(`/fixtures?ids=${ids.join('-')}`);
      for (const f of done) {
        const row = rows.find((r) => r.api_fixture_id === f.fixture.id);
        if (row) upserts.push({ match_id: row.match_id, link_mode: row.link_mode, ...rowFromFixture(f), polled_at: stamp });
      }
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

  await setMeta({ day: today, calls_today: callsToday, last_call_at: now.toISOString(), last_error: error });
  return json(error ? 502 : 200, { matches: matches.length, updated: upserts.length, callsToday, remaining, error });
}

// deno-lint-ignore no-explicit-any
const DenoNs = (globalThis as any).Deno;
if (DenoNs?.serve) DenoNs.serve((req: Request) => handle(req, (k) => DenoNs.env.get(k)));
