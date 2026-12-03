#!/usr/bin/env node
/**
 * Generates supabase/seed.sql from the same data used by the frontend demo seed (src/data/seed.ts).
 *
 *   node supabase/scripts/generate-seed.mjs
 *
 * - Reads the Appendix B CSV directly from src/data/unlSample.ts (text extraction, no TS import).
 * - Uses deterministic UUIDs (sha1-based, v5 layout) so re-running seed.sql is idempotent
 *   (every INSERT uses ON CONFLICT DO NOTHING).
 * - Staff emails are placeholders (<slug>@tv360.local). The admin MUST replace them with the real
 *   login emails (staff.email must equal the Supabase Auth email of each person).
 * - VN timezone has no DST, so local times are written as '+07'.
 */
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '..', '..');
const out = resolve(root, 'supabase', 'seed.sql');

// ---------- helpers ----------
const uid = (key) => {
  const h = createHash('sha1').update('tv360hub-seed:' + key).digest();
  h[6] = (h[6] & 0x0f) | 0x50;
  h[8] = (h[8] & 0x3f) | 0x80;
  const x = h.subarray(0, 16).toString('hex');
  return `${x.slice(0, 8)}-${x.slice(8, 12)}-${x.slice(12, 16)}-${x.slice(16, 20)}-${x.slice(20, 32)}`;
};
const q = (v) => {
  if (v === null || v === undefined) return 'null';
  if (typeof v === 'number' || typeof v === 'boolean') return String(v);
  if (Array.isArray(v)) return `'{${v.join(',')}}'::uuid[]`;
  return `'${String(v).replace(/'/g, "''")}'`;
};
const lines = [];
const insert = (table, rows) => {
  if (!rows.length) return;
  const cols = Object.keys(rows[0]);
  lines.push(`insert into public.${table} (${cols.join(', ')}) values`);
  lines.push(rows.map((r) => '  (' + cols.map((c) => q(r[c])).join(', ') + ')').join(',\n'));
  lines.push('on conflict do nothing;\n');
};

// ---------- catalogs (mirror src/data/seed.ts) ----------
const sports = [
  { key: 'football', name: 'Bóng đá', icon: '⚽', event_kind: 'head_to_head', default_duration_min: 120 },
  { key: 'tennis', name: 'Tennis', icon: '🎾', event_kind: 'individual', default_duration_min: 180 },
  { key: 'f1', name: 'Formula 1', icon: '🏎️', event_kind: 'race', default_duration_min: 150 },
].map((s, i) => ({ id: uid('sport:' + s.key), name: s.name, icon: s.icon, event_kind: s.event_kind, default_duration_min: s.default_duration_min, sort_order: i, is_active: true }));
const [football, tennis, f1] = sports;

const broadcastChannels = ['TV360+ 4', 'TV360+ 5', 'TV360+ 6', 'TV360+ 7', 'TV360 Thể Thao'].map((name, i) => ({
  id: uid('channel:' + name),
  name,
  code: name.replace(/\s+/g, '').toUpperCase(),
  sort_order: i,
  is_active: true,
}));
const channelByName = new Map(broadcastChannels.map((c) => [c.name, c.id]));
const ch4to7 = broadcastChannels.slice(0, 4).map((c) => c.id);

const socialPlatforms = [
  { name: 'Fanpage TV360 Thể Thao', icon: 'facebook' },
  { name: 'YouTube TV360 Thể Thao', icon: 'youtube' },
  { name: 'TikTok TV360 Thể Thao', icon: 'tiktok' },
  { name: 'TikTok TV360 Bóng đá', icon: 'tiktok' },
].map((p, i) => ({ id: uid('platform:' + p.name), name: p.name, icon: p.icon, page_url: '', sort_order: i, is_active: true }));
const allPlatforms = socialPlatforms.map((p) => p.id);
const [fb, yt, tt, ttBd] = allPlatforms;

const taskTypes = [
  ['Poster trước trận', 'image', '#E30613', 'start', -60, [fb]],
  ['Line-up', 'users', '#2563EB', 'start', -45, [fb]],
  ['Score Update', 'trophy', '#16A34A', 'end', 5, [fb]],
  ['Highlights', 'film', '#F59E0B', 'end', 30, [yt, fb]],
  ['Best Moment', 'sparkles', '#9333EA', 'end', 60, [tt, ttBd]],
  ['Họp báo', 'mic', '#0891B2', 'end', 90, [yt]],
  ['Clip ngắn', 'smartphone', '#DB2777', 'end', 120, [tt, ttBd]],
  ['Recap', 'file-text', '#6B7280', 'end', 180, [fb, yt]],
].map(([name, icon, color, anchor, offset, plats], i) => ({
  id: uid('task_type:' + name),
  name,
  icon,
  color,
  deadline_anchor: anchor,
  deadline_offset_min: offset,
  default_platform_ids: plats,
  sort_order: i,
  is_active: true,
}));
const taskTypeId = (name) => taskTypes.find((t) => t.name === name).id;

const assignmentRoles = ['Trực chính', 'Hỗ trợ', 'Duyệt nội dung'].map((name, i) => ({ id: uid('role:' + name), name, sort_order: i, is_active: true }));
const mainRole = assignmentRoles[0].id;

// ---------- competitions ----------
const compDefs = [
  ['Bundesliga', 'BUN', football, 'VĐQG', '#D20515', '#FFFFFF'],
  ['UEFA Champions League', 'UCL', football, 'Các giải Cup châu Âu', '#0E1E5B', '#C0C0C0'],
  ['UEFA Nations League', 'UNL', football, 'Các giải Cup châu Âu', '#00A3E0', '#0A2240'],
  ['AFC Champions League', 'ACL', football, 'Cúp châu Á', '#1B3D8F', '#F2A900'],
  ['Formula 1', 'F1', f1, 'Đua xe', '#FF1801', '#15151E'],
  ['ATP Tennis', 'ATP', tennis, 'Tennis', '#00205B', '#7AB800'],
];
const competitions = compDefs.map(([name, shortName, sport, groupName, primary, secondary], i) => ({
  id: uid('competition:' + shortName),
  sport_id: sport.id,
  name,
  short_name: shortName,
  group_name: groupName,
  logo_url: '',
  primary_color: primary,
  secondary_color: secondary,
  description: '',
  default_duration_min: null,
  default_channel_ids: sport === football ? ch4to7 : [channelByName.get('TV360 Thể Thao')],
  default_platform_ids: sport === football ? allPlatforms : [fb, yt, tt],
  license_status: 'active',
  sort_order: i,
  is_active: true,
}));
const unl = competitions.find((c) => c.short_name === 'UNL');

const seasons = competitions.map((c) => ({
  id: uid('season:' + c.short_name + ':2026/27'),
  competition_id: c.id,
  name: '2026/27',
  start_date: '2026-08-01',
  end_date: '2027-07-31',
  is_current: true,
}));
const unlSeason = seasons.find((s) => s.competition_id === unl.id);

const stages = ['A', 'B', 'C'].flatMap((l, li) =>
  [1, 2, 3, 4].map((n) => ({ id: uid('stage:UNL:' + l + n), season_id: unlSeason.id, name: `${l}${n}`, kind: 'group', sort_order: li * 4 + n })),
);
const stageByName = new Map(stages.map((s) => [s.name, s.id]));

const taskTemplates = ['Poster trước trận', 'Score Update', 'Highlights', 'Best Moment'].map((n, i) => ({
  id: uid('template:UNL:' + n),
  competition_id: unl.id,
  stage_id: null,
  task_type_id: taskTypeId(n),
  is_default_selected: true,
  sort_order: i,
}));

// ---------- staff ----------
const staffDefs = [
  ['Mai Ngọc Long', 'Long', 'long', '#E30613', 'admin'],
  ['Ngô Minh Tú', 'Tú', 'tu', '#2563EB', 'producer'],
  ['Phạm Trung Anh', 'Trung Anh', 'trunganh', '#16A34A', 'producer'],
  ['Nguyễn Khánh An', 'An', 'an', '#9333EA', 'producer'],
  ['Vũ Minh Hiếu', 'Hiếu', 'hieu', '#F59E0B', 'producer'],
  ['Nguyễn Mạnh Kiên', 'Kiên', 'kien', '#0891B2', 'producer'],
];
const staff = staffDefs.map(([fullName, displayName, slug, color, role]) => ({
  id: uid('staff:' + slug),
  auth_user_id: null,
  full_name: fullName,
  display_name: displayName,
  email: `${slug}@tv360.local`,
  phone: '',
  avatar_url: '',
  color,
  system_role: role,
  max_matches_per_week: 8,
  status: 'active',
  preferred_competition_ids: role === 'producer' ? [unl.id] : [],
}));
const staffByName = new Map(staff.map((s) => [s.display_name, s.id]));

// ---------- UNL participants, matches, assignments (Appendix B) ----------
const src = readFileSync(resolve(root, 'src', 'data', 'unlSample.ts'), 'utf8');
const csv = src.match(/UNL_SAMPLE_CSV\s*=\s*`([\s\S]*?)`/);
if (!csv) throw new Error('UNL_SAMPLE_CSV not found in src/data/unlSample.ts');
const rows = csv[1]
  .trim()
  .split(/\r?\n/)
  .slice(1)
  .map((line) => {
    const [date, , , stage, title, time, staffName, channel] = line.split(',');
    const [d, m] = date.split('/').map(Number);
    const [home, away] = title.split(' vs ');
    return { d, m, stage, home, away, time, staffName, channel };
  });

const teamNames = [...new Set(rows.flatMap((r) => [r.home, r.away]))];
const participants = teamNames.map((name) => ({ id: uid('participant:football:' + name), sport_id: football.id, name, short_name: '', logo_url: '', country: name, is_active: true }));
const teamByName = new Map(participants.map((p) => [p.name, p.id]));

const matches = [];
const assignments = [];
for (const r of rows) {
  const date = `2026-${String(r.m).padStart(2, '0')}-${String(r.d).padStart(2, '0')}`;
  const [hh, mm] = r.time.split(':');
  const startAt = `${date} ${hh.padStart(2, '0')}:${mm.padStart(2, '0')}:00+07`;
  const id = uid(`match:UNL:${date}:${r.home}:${r.away}`);
  const ch = channelByName.get(r.channel);
  matches.push({
    id,
    competition_id: unl.id,
    season_id: unlSeason.id,
    stage_id: stageByName.get(r.stage) ?? null,
    home_participant_id: teamByName.get(r.home) ?? null,
    away_participant_id: teamByName.get(r.away) ?? null,
    title: `${r.home} vs ${r.away}`,
    start_at: startAt,
    duration_min: football.default_duration_min,
    buffer_before_min: 0,
    buffer_after_min: 0,
    channel_ids: ch ? [ch] : [],
    platform_ids: allPlatforms,
    required_staff: 1,
    priority: 'normal',
    status: 'confirmed',
    note: '',
    source: 'seed',
    import_batch_id: null,
    created_by: null,
  });
  const sid = staffByName.get(r.staffName);
  if (sid)
    assignments.push({
      id: uid('assignment:' + id + ':' + sid),
      match_id: id,
      staff_id: sid,
      role_id: mainRole,
      status: 'published',
      has_conflict: false,
      conflict_details: null,
      override_reason: null,
      overridden_by: null,
    });
}

const appSettings = [
  {
    id: 'app',
    max_parallel_matches: 2,
    busy_deadline_weekday: 0,
    busy_deadline_hour: 20,
    reminder_hour: 8,
    reminder_before_min: 60,
    min_rest_hours: 0,
    high_workload_pct: 30,
    require_swap_approval: true,
  },
];

// ---------- emit ----------
lines.push(
  '-- =====================================================================',
  '-- TV360 Sports Content Hub — seed data (GENERATED, do not edit by hand)',
  '-- Source: supabase/scripts/generate-seed.mjs (mirrors src/data/seed.ts + Appendix B).',
  `-- ${matches.length} UNL matches, ${assignments.length} assignments, ${staff.length} staff.`,
  '-- Idempotent: deterministic ids + ON CONFLICT DO NOTHING.',
  '--',
  '-- IMPORTANT: staff emails are placeholders (<slug>@tv360.local). After seeding, set each',
  '-- staff.email to the exact email that person uses to log in (Google / email+password):',
  "--   update public.staff set email = 'real.address@gmail.com' where display_name = 'Long';",
  '-- =====================================================================',
  '',
  'begin;',
  '',
);
insert('sports', sports);
insert('broadcast_channels', broadcastChannels);
insert('social_platforms', socialPlatforms);
insert('task_types', taskTypes);
insert('assignment_roles', assignmentRoles);
insert('participants', participants);
insert('competitions', competitions);
insert('seasons', seasons);
insert('stages', stages);
insert('task_templates', taskTemplates);
insert('staff', staff);
insert('matches', matches);
insert('assignments', assignments);
insert('app_settings', appSettings);
lines.push('commit;', '');

writeFileSync(out, lines.join('\n'), 'utf8');
console.log(`Wrote ${out}: ${matches.length} matches, ${assignments.length} assignments, ${participants.length} participants.`);
