import { useMemo, useRef, useState } from 'react';
import { useLookup } from '@/data';
import { cn } from '@/lib/cn';
import { isActiveAssignment, isActiveMatch } from '@/lib/conflicts';
import { dayRange, formatVN, matchInterval, weekDays, weekdayVN } from '@/lib/time';
import type { Assignment, BusySlot, DateStr, Match } from '@/types';
import { BUSY_KIND_LABEL } from '@/types';
import { daySegment } from '@/pages/board/assignmentActions';

const START_HOUR = 0;
const ROWS = 48; // 30-min rows
const ROW_H = 18; // px

const minToTop = (min: number) => (min / 30) * ROW_H;

/** Weekly time grid: drag to create a busy slot, click a block to edit. */
export function WeekGrid({
  weekStartStr,
  busySlots,
  assignments,
  matches,
  editable,
  onCreate,
  onEdit,
}: {
  weekStartStr: DateStr;
  busySlots: BusySlot[];
  assignments: Assignment[];
  matches: Match[];
  editable: boolean;
  onCreate: (startAt: string, endAt: string) => void;
  onEdit: (slot: BusySlot) => void;
}) {
  const days = useMemo(() => weekDays(weekStartStr), [weekStartStr]);
  const comps = useLookup('competitions');
  const matchById = useMemo(() => new Map(matches.map((m) => [m.id, m])), [matches]);
  const duty = useMemo(
    () =>
      assignments
        .filter(isActiveAssignment)
        .map((a) => matchById.get(a.matchId))
        .filter((m): m is Match => !!m && isActiveMatch(m)),
    [assignments, matchById],
  );
  const [sel, setSel] = useState<{ day: DateStr; from: number; to: number } | null>(null);
  const dragging = useRef(false);

  const rowFromEvent = (e: React.MouseEvent<HTMLDivElement>) => {
    const box = e.currentTarget.getBoundingClientRect();
    return Math.max(0, Math.min(ROWS - 1, Math.floor((e.clientY - box.top) / ROW_H)));
  };

  const finish = () => {
    if (!sel) return;
    dragging.current = false;
    const a = Math.min(sel.from, sel.to);
    const b = Math.max(sel.from, sel.to) + 1;
    const base = dayRange(sel.day).start.getTime();
    onCreate(new Date(base + a * 30 * 60_000).toISOString(), new Date(base + b * 30 * 60_000).toISOString());
    setSel(null);
  };

  return (
    <div className="scrollbar-thin overflow-x-auto">
      <div className="min-w-[760px]">
        <div className="flex border-b border-border bg-bg-muted text-xs font-medium">
          <div className="w-12 shrink-0 p-1" />
          {days.map((d) => (
            <div key={d} className="flex-1 p-1.5 text-center">
              {weekdayVN(d + 'T12:00:00+07:00')} {d.slice(8)}/{d.slice(5, 7)}
            </div>
          ))}
        </div>
        <div className="flex select-none" onMouseLeave={() => dragging.current && finish()} onMouseUp={() => dragging.current && finish()}>
          <div className="w-12 shrink-0">
            {Array.from({ length: ROWS / 2 }, (_, h) => (
              <div key={h} className="border-b border-border/60 text-right text-[10px] text-fg-muted" style={{ height: ROW_H * 2 }}>
                {String(START_HOUR + h).padStart(2, '0')}:00
              </div>
            ))}
          </div>
          {days.map((d) => {
            const dr = dayRange(d);
            return (
              <div
                key={d}
                className={cn('relative flex-1 border-l border-border', editable && 'cursor-crosshair')}
                style={{ height: ROWS * ROW_H }}
                onMouseDown={(e) => {
                  if (!editable || e.button !== 0) return;
                  dragging.current = true;
                  const r = rowFromEvent(e);
                  setSel({ day: d, from: r, to: r });
                }}
                onMouseMove={(e) => {
                  if (!dragging.current || !sel || sel.day !== d) return;
                  setSel({ ...sel, to: rowFromEvent(e) });
                }}
              >
                {/* hour lines */}
                {Array.from({ length: ROWS / 2 }, (_, h) => (
                  <div key={h} className="absolute w-full border-b border-border/60" style={{ top: h * ROW_H * 2, height: ROW_H * 2 }} />
                ))}
                {/* duty blocks (behind) */}
                {duty.map((m) => {
                  const iv = matchInterval(m);
                  const seg = daySegment(iv.start, iv.end, d);
                  if (!seg) return null;
                  const c = comps.get(m.competitionId);
                  return (
                      <div
                        key={m.id + d}
                        title={`${m.title} · ${formatVN(m.startAt, 'HH:mm dd/MM')}`}
                        className="absolute left-0.5 w-[46%] overflow-hidden rounded px-1 text-[9px] leading-tight text-white"
                        style={{ top: minToTop(seg.startMin), height: Math.max(ROW_H, minToTop(seg.endMin - seg.startMin)), backgroundColor: c?.primaryColor ?? '#64748b' }}
                      >
                        {c?.shortName ?? 'Trực'} {formatVN(m.startAt, 'HH:mm')}
                      </div>
                  );
                })}
                {/* busy blocks */}
                {busySlots.map((b) => {
                  const seg = daySegment(b.startAt, b.endAt, d);
                  if (!seg) return null;
                  return (
                    <div
                      key={b.id + d}
                      onMouseDown={(e) => e.stopPropagation()}
                      onClick={() => onEdit(b)}
                      className={cn(
                        'absolute right-0.5 w-[48%] cursor-pointer overflow-hidden rounded border border-gray-500/60 bg-gray-400/80 px-1 text-[9px] leading-tight text-white hover:bg-gray-500',
                        b.isLate && 'border-dashed border-warning',
                      )}
                      style={{ top: minToTop(seg.startMin), height: Math.max(ROW_H, minToTop(seg.endMin - seg.startMin)) }}
                      title={`${BUSY_KIND_LABEL[b.kind]} ${formatVN(b.startAt, 'HH:mm dd/MM')}–${formatVN(b.endAt, 'HH:mm dd/MM')}${b.reason ? ` · ${b.reason}` : ''}`}
                    >
                      {formatVN(new Date(b.startAt) < dr.start ? dr.start : b.startAt, 'HH:mm')} {BUSY_KIND_LABEL[b.kind]}
                      {b.reason ? ` · ${b.reason}` : ''}
                    </div>
                  );
                })}
                {/* selection */}
                {sel && sel.day === d && (
                  <div
                    className="pointer-events-none absolute inset-x-0.5 rounded border-2 border-primary bg-primary/20"
                    style={{ top: minToTop(Math.min(sel.from, sel.to) * 30), height: minToTop((Math.abs(sel.to - sel.from) + 1) * 30) }}
                  />
                )}
              </div>
            );
          })}
        </div>
      </div>
      <p className="p-2 text-[11px] text-fg-muted">
        {editable ? 'Kéo chuột trên lưới để tạo khung bận · click khung xám để sửa/xóa.' : 'Chỉ xem.'} Cột màu bên trái = ca trực (màu giải), cột xám bên phải = lịch bận.
      </p>
    </div>
  );
}

