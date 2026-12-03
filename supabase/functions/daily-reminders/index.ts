// =====================================================================
// TV360 Sports Content Hub — Edge Function `daily-reminders` (Deno)
//
// Three jobs (pick with ?job=... or {"job":"..."} in the body):
//   job=daily   (default) — summary of every shift of the next 24h per staff. Run at 08:00 VN.
//   job=shift             — "shift starts in <reminderBeforeMin> minutes" reminders. Run every 15 min.
//   job=busy              — reminds whoever has not confirmed next week's availability. Run Sat 10:00 VN.
//
// Always writes an in-app `notifications` row, then optionally sends Telegram
// (TELEGRAM_BOT_TOKEN + staff_contacts.telegram_chat_id) and email (RESEND_API_KEY + staff.email).
// Idempotency: every (dedupe_key, channel) pair is inserted into notification_deliveries, which has
// a unique constraint — a duplicate insert returns code 23505 and the send is skipped.
//
// Secrets (supabase secrets set ...):
//   SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY  (injected automatically by the platform)
//   TELEGRAM_BOT_TOKEN   optional
//   RESEND_API_KEY       optional
//   RESEND_FROM          optional, default 'TV360 Sports Hub <onboarding@resend.dev>'
//   APP_BASE_URL         optional, used for links in email/Telegram, e.g. https://hub.tv360.vn
//   REMINDERS_SECRET     optional; if set, callers must send ?secret=... or x-reminders-secret
//
// Deploy:  npx supabase functions deploy daily-reminders
// Cron:    see supabase/functions/README.md
// =====================================================================
import { createClient, type SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2';

const TZ = 'Asia/Ho_Chi_Minh';
const TZ_OFFSET_MS = 7 * 60 * 60 * 1000; // VN has no DST

type Job = 'daily' | 'shift' | 'busy';

interface StaffRow {
  id: string;
  full_name: string;
  display_name: string;
  email: string | null;
  status: string;
  system_role: string;
}
interface MatchRow {
  id: string;
  title: string;
  start_at: string;
  duration_min: number;
  competition_id: string;
}
interface AssignmentRow {
  id: string;
  match_id: string;
  staff_id: string;
  status: string;
}
interface ContactRow {
  staff_id: string;
  telegram_chat_id: string | null;
  email_opt_in: boolean;
  telegram_opt_in: boolean;
}

// ---------- small helpers ----------
const vnParts = (d: Date) => new Date(d.getTime() + TZ_OFFSET_MS);
/** 'yyyy-MM-dd' in VN local time. */
const vnDate = (d: Date) => vnParts(d).toISOString().slice(0, 10);
/** 'HH:mm dd/MM' in VN local time. */
const vnLabel = (iso: string) => {
  const z = vnParts(new Date(iso)).toISOString();
  return `${z.slice(11, 16)} ${z.slice(8, 10)}/${z.slice(5, 7)}`;
};
/** Monday (VN local) of the week containing d, as 'yyyy-MM-dd'. */
function vnWeekStart(d: Date): string {
  const z = vnParts(d);
  const diff = (z.getUTCDay() + 6) % 7;
  return new Date(z.getTime() - diff * 86_400_000).toISOString().slice(0, 10);
}
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

// ---------- channels ----------
async function sendTelegram(chatId: string, text: string): Promise<void> {
  const token = Deno.env.get('TELEGRAM_BOT_TOKEN');
  if (!token) throw new Error('TELEGRAM_BOT_TOKEN chưa cấu hình');
  const res = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ chat_id: chatId, text, parse_mode: 'HTML', disable_web_page_preview: true }),
  });
  if (!res.ok) throw new Error(`Telegram ${res.status}: ${(await res.text()).slice(0, 300)}`);
}

async function sendEmail(to: string, subject: string, html: string): Promise<void> {
  const key = Deno.env.get('RESEND_API_KEY');
  if (!key) throw new Error('RESEND_API_KEY chưa cấu hình');
  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json' },
    body: JSON.stringify({ from: Deno.env.get('RESEND_FROM') ?? 'TV360 Sports Hub <onboarding@resend.dev>', to: [to], subject, html }),
  });
  if (!res.ok) throw new Error(`Resend ${res.status}: ${(await res.text()).slice(0, 300)}`);
}

/**
 * Claim (dedupe_key, channel). Returns false when it was already claimed (unique violation),
 * meaning the reminder has been handled by an earlier run.
 */
async function claim(sb: SupabaseClient, dedupeKey: string, channel: string, staffId: string, notificationId: string | null) {
  const { error } = await sb.from('notification_deliveries').insert({
    dedupe_key: dedupeKey,
    channel,
    staff_id: staffId,
    notification_id: notificationId,
    status: 'pending',
  });
  if (!error) return true;
  if (error.code === '23505') return false; // already sent
  throw new Error(`notification_deliveries: ${error.message}`);
}

async function finish(sb: SupabaseClient, dedupeKey: string, channel: string, ok: boolean, err?: string) {
  await sb
    .from('notification_deliveries')
    .update({ status: ok ? 'sent' : 'failed', sent_at: new Date().toISOString(), error: err?.slice(0, 500) ?? null })
    .eq('dedupe_key', dedupeKey)
    .eq('channel', channel);
}

interface Reminder {
  staff: StaffRow;
  dedupeKey: string;
  type: string;
  title: string;
  body: string;
  link: string;
}

/** In-app row + optional Telegram/email, all guarded by notification_deliveries. */
async function deliver(sb: SupabaseClient, r: Reminder, contact: ContactRow | undefined, stats: Record<string, number>) {
  let notificationId: string | null = null;

  if (await claim(sb, r.dedupeKey, 'in_app', r.staff.id, null)) {
    const { data, error } = await sb
      .from('notifications')
      .insert({ recipient_id: r.staff.id, type: r.type, title: r.title, body: r.body, link: r.link, is_read: false })
      .select('id')
      .single();
    notificationId = data?.id ?? null;
    await finish(sb, r.dedupeKey, 'in_app', !error, error?.message);
    if (error) stats.in_app_failed = (stats.in_app_failed ?? 0) + 1;
    else stats.in_app = (stats.in_app ?? 0) + 1;
    if (notificationId) await sb.from('notification_deliveries').update({ notification_id: notificationId }).eq('dedupe_key', r.dedupeKey).eq('channel', 'in_app');
  } else {
    stats.in_app_skipped = (stats.in_app_skipped ?? 0) + 1;
    return; // already reminded in a previous run
  }

  const base = Deno.env.get('APP_BASE_URL') ?? '';
  const url = base ? `${base.replace(/\/$/, '')}${r.link}` : '';

  if (Deno.env.get('TELEGRAM_BOT_TOKEN') && contact?.telegram_chat_id && contact.telegram_opt_in !== false) {
    if (await claim(sb, r.dedupeKey, 'telegram', r.staff.id, notificationId)) {
      try {
        await sendTelegram(contact.telegram_chat_id, `<b>${esc(r.title)}</b>\n${esc(r.body)}${url ? `\n${url}` : ''}`);
        await finish(sb, r.dedupeKey, 'telegram', true);
        stats.telegram = (stats.telegram ?? 0) + 1;
      } catch (e) {
        await finish(sb, r.dedupeKey, 'telegram', false, String(e));
        stats.telegram_failed = (stats.telegram_failed ?? 0) + 1;
      }
    }
  }

  if (Deno.env.get('RESEND_API_KEY') && r.staff.email && contact?.email_opt_in !== false) {
    if (await claim(sb, r.dedupeKey, 'email', r.staff.id, notificationId)) {
      try {
        const html = `<p><b>${esc(r.title)}</b></p><pre style="font:14px/1.5 system-ui">${esc(r.body)}</pre>${
          url ? `<p><a href="${url}">Mở TV360 Sports Content Hub</a></p>` : ''
        }`;
        await sendEmail(r.staff.email, r.title, html);
        await finish(sb, r.dedupeKey, 'email', true);
        stats.email = (stats.email ?? 0) + 1;
      } catch (e) {
        await finish(sb, r.dedupeKey, 'email', false, String(e));
        stats.email_failed = (stats.email_failed ?? 0) + 1;
      }
    }
  }
}

// ---------- jobs ----------
async function loadContext(sb: SupabaseClient, fromISO: string, toISO: string) {
  const [staffRes, matchRes, contactRes] = await Promise.all([
    sb.from('staff').select('id, full_name, display_name, email, status, system_role').eq('status', 'active'),
    sb.from('matches').select('id, title, start_at, duration_min, competition_id').gte('start_at', fromISO).lte('start_at', toISO).not('status', 'in', '("cancelled","postponed")'),
    sb.from('staff_contacts').select('staff_id, telegram_chat_id, email_opt_in, telegram_opt_in'),
  ]);
  for (const r of [staffRes, matchRes, contactRes]) if (r.error) throw new Error(r.error.message);
  const matches = (matchRes.data ?? []) as MatchRow[];
  let assignments: AssignmentRow[] = [];
  if (matches.length) {
    const { data, error } = await sb
      .from('assignments')
      .select('id, match_id, staff_id, status')
      .in('match_id', matches.map((m) => m.id))
      // only published shifts: drafts are not visible to staff until the week is published
      .eq('status', 'published');
    if (error) throw new Error(error.message);
    assignments = (data ?? []) as AssignmentRow[];
  }
  return {
    staff: (staffRes.data ?? []) as StaffRow[],
    matches,
    assignments,
    contacts: new Map(((contactRes.data ?? []) as ContactRow[]).map((c) => [c.staff_id, c])),
  };
}

/** Daily digest: every shift starting in the next 24h (night matches at 01:45 included). */
async function jobDaily(sb: SupabaseClient, now: Date, stats: Record<string, number>) {
  const to = new Date(now.getTime() + 24 * 3600_000);
  const ctx = await loadContext(sb, now.toISOString(), to.toISOString());
  const matchById = new Map(ctx.matches.map((m) => [m.id, m]));
  const byStaff = new Map<string, MatchRow[]>();
  for (const a of ctx.assignments) {
    const m = matchById.get(a.match_id);
    if (!m) continue;
    byStaff.set(a.staff_id, [...(byStaff.get(a.staff_id) ?? []), m]);
  }
  const day = vnDate(now);
  for (const s of ctx.staff) {
    const list = (byStaff.get(s.id) ?? []).sort((x, y) => x.start_at.localeCompare(y.start_at));
    if (!list.length) continue;
    await deliver(
      sb,
      {
        staff: s,
        dedupeKey: `daily:${s.id}:${day}`,
        type: 'daily_summary',
        title: `Bạn có ${list.length} ca trực trong 24h tới`,
        body: list.map((m) => `• ${vnLabel(m.start_at)} — ${m.title}`).join('\n'),
        link: '/my',
      },
      ctx.contacts.get(s.id),
      stats,
    );
  }
}

/** Shift-soon reminder: matches starting within [now + lead - 15min, now + lead + 15min]. */
async function jobShift(sb: SupabaseClient, now: Date, stats: Record<string, number>) {
  const { data: settings } = await sb.from('app_settings').select('reminder_before_min').eq('id', 'app').maybeSingle();
  const lead = Number(settings?.reminder_before_min ?? 60);
  const center = now.getTime() + lead * 60_000;
  const from = new Date(center - 15 * 60_000);
  const to = new Date(center + 15 * 60_000);
  const ctx = await loadContext(sb, from.toISOString(), to.toISOString());
  if (!ctx.matches.length) return;

  const compIds = [...new Set(ctx.matches.map((m) => m.competition_id))];
  const [{ data: comps }, { data: links }] = await Promise.all([
    sb.from('competitions').select('id, name, short_name').in('id', compIds),
    sb.from('competition_links').select('competition_id, title, url, kind, is_active').in('competition_id', compIds).eq('is_active', true).eq('kind', 'brand_assets'),
  ]);
  const compById = new Map((comps ?? []).map((c: { id: string; name: string; short_name: string }) => [c.id, c]));
  const brandByComp = new Map<string, { title: string; url: string }>();
  for (const l of (links ?? []) as { competition_id: string; title: string; url: string }[]) if (!brandByComp.has(l.competition_id)) brandByComp.set(l.competition_id, l);

  const staffById = new Map(ctx.staff.map((s) => [s.id, s]));
  const matchById = new Map(ctx.matches.map((m) => [m.id, m]));
  for (const a of ctx.assignments) {
    const s = staffById.get(a.staff_id);
    const m = matchById.get(a.match_id);
    if (!s || !m) continue;
    const comp = compById.get(m.competition_id);
    const brand = brandByComp.get(m.competition_id);
    await deliver(
      sb,
      {
        staff: s,
        dedupeKey: `shift:${a.id}:${m.start_at}`,
        type: 'shift_reminder',
        title: `Ca trực bắt đầu lúc ${vnLabel(m.start_at)}`,
        body: [`${m.title}${comp ? ` (${comp.short_name})` : ''}`, brand ? `Bộ nhận diện: ${brand.title} — ${brand.url}` : null]
          .filter(Boolean)
          .join('\n'),
        link: `/matches?id=${m.id}`,
      },
      ctx.contacts.get(s.id),
      stats,
    );
  }
}

/** Saturday reminder: who has not confirmed next week's availability yet. */
async function jobBusy(sb: SupabaseClient, now: Date, stats: Record<string, number>) {
  const nextWeek = new Date(new Date(vnWeekStart(now) + 'T00:00:00+07:00').getTime() + 7 * 86_400_000).toISOString().slice(0, 10);
  const [staffRes, confRes, contactRes] = await Promise.all([
    sb.from('staff').select('id, full_name, display_name, email, status, system_role').eq('status', 'active'),
    sb.from('availability_confirmations').select('staff_id').eq('week_start', nextWeek),
    sb.from('staff_contacts').select('staff_id, telegram_chat_id, email_opt_in, telegram_opt_in'),
  ]);
  for (const r of [staffRes, confRes, contactRes]) if (r.error) throw new Error(r.error.message);
  const done = new Set(((confRes.data ?? []) as { staff_id: string }[]).map((c) => c.staff_id));
  const contacts = new Map(((contactRes.data ?? []) as ContactRow[]).map((c) => [c.staff_id, c]));
  for (const s of (staffRes.data ?? []) as StaffRow[]) {
    if (done.has(s.id) || s.system_role === 'viewer') continue;
    await deliver(
      sb,
      {
        staff: s,
        dedupeKey: `busy:${s.id}:${nextWeek}`,
        type: 'busy_reminder',
        title: `Chưa xác nhận lịch bận tuần ${nextWeek}`,
        body: 'Vui lòng đăng ký lịch bận và xác nhận trước hạn chốt để được xếp ca chính xác.',
        link: '/busy',
      },
      contacts.get(s.id),
      stats,
    );
  }
}

// ---------- entry point ----------
Deno.serve(async (req: Request) => {
  const url = new URL(req.url);
  const secret = Deno.env.get('REMINDERS_SECRET');
  if (secret && url.searchParams.get('secret') !== secret && req.headers.get('x-reminders-secret') !== secret) {
    return new Response(JSON.stringify({ error: 'forbidden' }), { status: 403, headers: { 'content-type': 'application/json' } });
  }

  let job = (url.searchParams.get('job') ?? '') as Job | '';
  if (!job && req.method === 'POST') {
    try {
      job = ((await req.json()) as { job?: Job }).job ?? '';
    } catch {
      job = '';
    }
  }
  if (!job) job = 'daily';

  const sb = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
    auth: { persistSession: false },
  });

  const now = new Date();
  const stats: Record<string, number> = {};
  try {
    if (job === 'daily') await jobDaily(sb, now, stats);
    else if (job === 'shift') await jobShift(sb, now, stats);
    else if (job === 'busy') await jobBusy(sb, now, stats);
    else return new Response(JSON.stringify({ error: `unknown job "${job}"` }), { status: 400, headers: { 'content-type': 'application/json' } });
  } catch (e) {
    console.error('[daily-reminders]', job, e);
    return new Response(JSON.stringify({ job, error: String(e), stats }), { status: 500, headers: { 'content-type': 'application/json' } });
  }

  return new Response(JSON.stringify({ job, at: now.toISOString(), tz: TZ, stats }), { headers: { 'content-type': 'application/json' } });
});
