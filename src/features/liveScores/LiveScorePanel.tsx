import { useState } from 'react';
import { Button, Input } from '@/components/ui';
import { db } from '@/data';
import { cn } from '@/lib/cn';
import { formatVN } from '@/lib/time';
import type { Match } from '@/types';
import { chipInfo, isUnfollowed, scoreText } from './status';
import { useLiveScore, useNowMs } from './useLiveScores';
import { nameOverlap, TeamLogo, useMatchTeams } from '@/features/teamLogos';

/** Parses an API-Football fixture id, or a link that ends with one. */
export function parseFixtureId(input: string): number | null {
  const m = input.trim().match(/(\d{3,})\s*\/?$/);
  if (!m) return null;
  const n = Number(m[1]);
  return Number.isSafeInteger(n) && n > 0 ? n : null;
}

export interface LiveScorePanelProps {
  match: Match;
  canManage: boolean;
}

/** Result box in the match drawer ("ĐANG ĐÁ" / "KẾT THÚC a-b") + manual fixture link for managers. */
export function LiveScorePanel({ match, canManage }: LiveScorePanelProps) {
  const row = useLiveScore(match.id);
  const teams = useMatchTeams(match);
  // the API may list the teams the other way round: take the logo of the sheet team whose name matches
  const logoFor = (apiName: string | null | undefined) => {
    const name = apiName ?? '';
    if (!teams) return { name };
    const t = nameOverlap(name, teams.away.name) > nameOverlap(name, teams.home.name) ? teams.away : teams.home;
    return { name: t.logoUrl ? name : t.name, logoUrl: t.logoUrl };
  };
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState('');
  const [error, setError] = useState('');

  const nowMs = useNowMs();
  const off = isUnfollowed(row);
  const info = chipInfo(match.startAt, row, nowMs);
  const playing = info?.phase === 'playing';
  const score = scoreText(row);

  const save = (patch: { apiFixtureId: number | null; linkMode: 'auto' | 'manual' }) => {
    const reset = { statusShort: null, elapsed: null, extraTime: null, homeGoals: null, awayGoals: null, homePen: null, awayPen: null, homeName: null, awayName: null, polledAt: null, attempts: 0 };
    if (row) db.update('matchLiveScores', row.id, { ...patch, ...reset });
    else db.insert('matchLiveScores', { matchId: match.id, ...patch, ...reset });
  };
  const submit = () => {
    const id = parseFixtureId(value);
    if (!id) return setError('Nhập số ID trận của API-Football (hoặc link có ID ở cuối).');
    save({ apiFixtureId: id, linkMode: 'manual' });
    setEditing(false);
    setValue('');
    setError('');
  };

  return (
    <section aria-label="Kết quả trận" className="mb-3 rounded-md border border-border p-3">
      <div className="mb-1 flex items-center justify-between gap-2">
        <h3 className="text-sm font-semibold">Kết quả</h3>
        {info && (
          <span className={cn('rounded-full px-2 py-0.5 text-[10px] font-bold tracking-wide', playing ? 'bg-red-600 text-white' : info.phase === 'ended' ? 'bg-green-700 text-white' : 'bg-bg-muted text-fg-muted')}>
            {playing && <span aria-hidden className="mr-1 inline-block h-1.5 w-1.5 animate-pulse rounded-full bg-white align-middle" />}
            {info.label}
          </span>
        )}
      </div>

      {row && score ? (
        <div className="flex items-center justify-center gap-3 py-1 text-center">
          <span className="flex min-w-0 flex-1 items-center justify-end gap-1.5 text-sm font-medium">
            <span className="truncate">{row.homeName}</span>
            <TeamLogo {...logoFor(row.homeName)} size="md" />
          </span>
          <span className="text-2xl font-bold tabular-nums">
            {row.homeGoals} - {row.awayGoals}
          </span>
          <span className="flex min-w-0 flex-1 items-center gap-1.5 text-left text-sm font-medium">
            <TeamLogo {...logoFor(row.awayName)} size="md" />
            <span className="truncate">{row.awayName}</span>
          </span>
        </div>
      ) : (
        <p className="text-xs text-fg-muted">
          {off
            ? 'Đã tắt kết quả cho trận này.'
            : info?.phase === 'ended'
              ? 'Chưa lấy được tỷ số cuối từ API-Football.'
              : 'Tỷ số hiện khi trận kết thúc, khoảng 2 tiếng sau giờ bóng lăn.'}
        </p>
      )}
      {row && row.homePen != null && row.awayPen != null && <p className="text-center text-xs text-fg-muted">Luân lưu {row.homePen}-{row.awayPen}</p>}
      {row?.polledAt && score && <p className="mt-1 text-center text-[11px] text-fg-muted">Cập nhật {formatVN(row.polledAt, 'HH:mm')}</p>}

      {canManage && (
        <div className="mt-2 border-t border-border pt-2 text-xs">
          {editing ? (
            <div className="flex items-start gap-2">
              <Input
                aria-label="ID trận API-Football"
                placeholder="ID trận API-Football, ví dụ 1234567"
                value={value}
                error={error || undefined}
                onChange={(e) => setValue(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && submit()}
                wrapperClassName="flex-1"
                className="h-8 text-xs"
              />
              <Button size="sm" onClick={submit}>Lưu</Button>
              <Button size="sm" variant="ghost" onClick={() => { setEditing(false); setError(''); }}>Hủy</Button>
            </div>
          ) : (
            <div className="flex flex-wrap items-center gap-2 text-fg-muted">
              <span>
                {row?.apiFixtureId ? `Trận API #${row.apiFixtureId} (${row.linkMode === 'manual' ? 'nối tay' : 'tự nhận'})` : off ? 'Không theo dõi' : 'Chưa nối trận API'}
              </span>
              <Button size="sm" variant="ghost" onClick={() => setEditing(true)}>{row?.apiFixtureId ? 'Đổi trận' : 'Nối tay'}</Button>
              {!off && (
                <Button size="sm" variant="ghost" onClick={() => save({ apiFixtureId: null, linkMode: 'manual' })}>Tắt</Button>
              )}
              {(off || row?.linkMode === 'manual') && (
                <Button size="sm" variant="ghost" onClick={() => save({ apiFixtureId: null, linkMode: 'auto' })}>Để hệ thống tự nhận</Button>
              )}
            </div>
          )}
        </div>
      )}
    </section>
  );
}
