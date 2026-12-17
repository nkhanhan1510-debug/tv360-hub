import { MatchAdMarks } from '@/pages/board/MatchAdMarks';
import { NewsletterAds } from '@/pages/newsletters/components/NewsletterAds';
import { useMemo, useState } from "react";
import { TASKS_ENABLED } from "@/lib/features";
import { Link, useSearchParams } from "react-router-dom";
import {
  ArrowRight,
  CalendarPlus,
  Check,
  Download,
  ExternalLink,
  Moon,
  Newspaper,
  Repeat,
  X,
} from "lucide-react";
import { useCollection, useLookup } from "@/data";
import { useAuth } from "@/auth";
import {
  Badge,
  Button,
  Card,
  CardHeader,
  EmptyState,
  Modal,
  PageHeader,
  Select,
  Tabs,
  Textarea,
  useToast,
} from "@/components/ui";
import {
  CompetitionBadge,
  ConflictBadge,
  DateRangeNav,
  StaffAvatar,
  StatusBadge,
} from "@/components/shared";
import { downloadText } from "@/lib/csv";
import {
  isActiveAssignment,
  isActiveMatch,
  staffWorkload,
} from "@/lib/conflicts";
import { DEFAULT_SHIFT_MINUTES, newsletterShifts } from "@/lib/shifts";
import { TASK_LABEL } from "@/pages/newsletters/lib";
import {
  formatVN,
  dutyDateStr,
  localDateStr,
  matchEnd,
  matchInterval,
  matchWeekRange,
  nightLabel,
  nowISO,
  weekRange,
  weekStart,
} from "@/lib/time";
import {
  LINK_KIND_LABEL,
  type Assignment,
  type ID,
  type Match,
  type Newsletter,
} from "@/types";
import {
  assignableStaff,
  buildICS,
  cancelSwap,
  checkFor,
  requestSwap,
  respondSwap,
} from "@/pages/board/assignmentActions";
import { useBoardContext } from "@/pages/board/shared";
import { LiveScoreBadge } from "@/features/liveScores";
import { MatchTitle } from '@/features/teamLogos';

type Scope = "today" | "week" | "upcoming";

export default function MySchedulePage() {
  const { currentStaff } = useAuth();
  const ctx = useBoardContext();
  const comps = useLookup("competitions");
  const roles = useLookup("assignmentRoles");
  const channels = useLookup("broadcastChannels");
  const links = useCollection("competitionLinks");
  const allTasks = useCollection("tasks");
  const tasks = TASKS_ENABLED ? allTasks : [];
  const swaps = useCollection("shiftSwapRequests");
  const staffLookup = useLookup("staff");
  const toast = useToast();

  // ?date=yyyy-MM-dd (reminder links): today → "Hôm nay", other dates → week containing it
  const [params] = useSearchParams();
  const dateParam = /^\d{4}-\d{2}-\d{2}$/.test(params.get("date") ?? "")
    ? params.get("date")!
    : null;
  const [scope, setScope] = useState<Scope>(() =>
    dateParam && dateParam === dutyDateStr(nowISO()) ? "today" : "week",
  );
  const [ws, setWs] = useState(() => weekStart(dateParam ?? new Date()));
  const [swapFor, setSwapFor] = useState<Assignment | null>(null);

  const me = currentStaff?.id ?? "";
  const matchById = useMemo(
    () => new Map(ctx.matches.map((m) => [m.id, m])),
    [ctx.matches],
  );

  /** my active, visible (published/completed — drafts are hidden until published) assignments */
  const mine = useMemo(
    () =>
      ctx.assignments
        .filter(
          (a) =>
            a.staffId === me && isActiveAssignment(a) && a.status !== "draft",
        )
        .map((a) => ({ a, m: matchById.get(a.matchId) }))
        .filter(
          (x): x is { a: Assignment; m: Match } => !!x.m && isActiveMatch(x.m),
        )
        .sort((x, y) => x.m.startAt.localeCompare(y.m.startAt)),
    [ctx.assignments, me, matchById],
  );

  const shown = useMemo(() => {
    const now = Date.now();
    if (scope === "today") {
      // duty day: an early-morning match (00:00–05:59) is the previous evening's shift,
      // e.g. 03:00 Friday shows under Thursday; until 06:00 "today" is still last night's shift
      const today = dutyDateStr(nowISO());
      return mine.filter(
        ({ m }) =>
          dutyDateStr(m.startAt) === today ||
          (matchInterval(m).start.getTime() <= now &&
            matchInterval(m).end.getTime() > now),
      );
    }
    if (scope === "week") {
      const { start, end } = matchWeekRange(ws);
      return mine.filter(
        ({ m }) => new Date(m.startAt) >= start && new Date(m.startAt) < end,
      );
    }
    return mine.filter(({ m }) => new Date(matchEnd(m)).getTime() >= now);
  }, [mine, scope, ws]);

  /** my newsletter shifts (one per newsletter), sorted by time */
  const nlTypes = useLookup("newsletterTypes");
  const myNewsletters = useMemo(() => {
    const byId = new Map((ctx.newsletters ?? []).map((n) => [n.id, n]));
    return newsletterShifts(ctx.newsletters ?? [], ctx.newsletterTasks ?? [], {
      shiftMinutes: ctx.shiftMinutes,
    })
      .filter((sh) => sh.staffId === me && byId.has(sh.refId))
      .map((sh) => ({
        shift: sh,
        n: byId.get(sh.refId) as Newsletter,
        kinds: (ctx.newsletterTasks ?? [])
          .filter((t) => t.newsletterId === sh.refId && t.staffId === me)
          .map((t) => TASK_LABEL[t.kind]),
      }))
      .sort((x, y) => x.shift.end - y.shift.end);
  }, [ctx.newsletters, ctx.newsletterTasks, ctx.shiftMinutes, me]);

  const shownNl = useMemo(() => {
    const now = Date.now();
    if (scope === "today") {
      const today = localDateStr(nowISO());
      return myNewsletters.filter(
        ({ n, shift }) =>
          n.date === today || (shift.start <= now && shift.end > now),
      );
    }
    if (scope === "week") {
      const { start, end } = weekRange(ws);
      return myNewsletters.filter(
        ({ shift }) =>
          shift.end >= start.getTime() && shift.end < end.getTime(),
      );
    }
    return myNewsletters.filter(({ shift }) => shift.end >= now);
  }, [myNewsletters, scope, ws]);

  /** match + newsletter cards in one list sorted by start time */
  const merged = useMemo(() => {
    const items = [
      ...shownNl.map((item) => ({
        type: "nl" as const,
        at: item.shift.start,
        item,
      })),
      ...shown.map((item) => ({
        type: "match" as const,
        at: new Date(item.m.startAt).getTime(),
        item,
      })),
    ];
    return items.sort((x, y) => x.at - y.at);
  }, [shownNl, shown]);

  /** weekly totals (matches + newsletters) for the displayed week (or the current week) */
  const weekLoad = useMemo(
    () =>
      staffWorkload(
        me,
        scope === "week" ? ws : weekStart(new Date()),
        ctx.matches,
        ctx.assignments,
        undefined,
        {
          newsletters: ctx.newsletters ?? [],
          newsletterTasks: ctx.newsletterTasks ?? [],
          shiftMinutes: ctx.shiftMinutes ?? DEFAULT_SHIFT_MINUTES,
        },
      ),
    [
      me,
      scope,
      ws,
      ctx.matches,
      ctx.assignments,
      ctx.newsletters,
      ctx.newsletterTasks,
      ctx.shiftMinutes,
    ],
  );

  const incoming = swaps.filter(
    (s) => s.toStaffId === me && s.status === "pending",
  );
  const outgoing = swaps
    .filter(
      (s) =>
        s.fromStaffId === me &&
        (s.status === "pending" || s.status === "accepted"),
    )
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const pendingByAssignment = new Map(
    swaps
      .filter((s) => s.status === "pending" || s.status === "accepted")
      .map((s) => [s.assignmentId, s]),
  );

  if (!currentStaff) return <EmptyState title="Chưa đăng nhập" />;

  const exportIcs = () => {
    const events = mine.map(({ a, m }) => {
      const c = comps.get(m.competitionId);
      const myTasks = tasks.filter(
        (t) => t.matchId === m.id && t.assigneeId === me,
      );
      return {
        uid: a.id,
        start: m.startAt,
        end: matchEnd(m),
        summary: `[${c?.shortName ?? "TV360"}] ${m.title} – ${roles.get(a.roleId)?.name ?? "Trực"}`,
        location: m.channelIds
          .map((id) => channels.get(id)?.name)
          .filter(Boolean)
          .join(", "),
        description: [
          c?.name,
          nightLabel(m.startAt),
          myTasks.length
            ? "Đầu việc: " + myTasks.map((t) => t.title).join(", ")
            : "",
          `${window.location.origin}/my`,
        ]
          .filter(Boolean)
          .join("\n"),
      };
    });
    if (!events.length) return toast.info("Bạn chưa có ca trực nào để xuất");
    downloadText(
      buildICS(events, `TV360 – Lịch trực ${currentStaff.displayName}`),
      `lich-truc-${currentStaff.displayName}.ics`,
      "text/calendar;charset=utf-8",
    );
    toast.success(
      `Đã xuất ${events.length} ca trực (.ics)`,
      "Nhập file vào Google Calendar: Cài đặt → Nhập & xuất",
    );
  };

  const respond = (id: ID, accept: boolean) => {
    const r = respondSwap(id, accept);
    if (!r.ok) return toast.error(r.message);
    if (!accept) return toast.info("Đã từ chối yêu cầu đổi ca");
    const applied = !!r.value && "matchId" in r.value;
    toast.success(
      applied
        ? "Đã nhận ca — đổi ca đã được áp dụng"
        : "Đã đồng ý nhận ca — chờ Manager duyệt",
    );
  };

  return (
    <div>
      <PageHeader
        title="Lịch của tôi"
        description={`Xin chào ${currentStaff.fullName} — ca trực, đầu việc và tài nguyên của bạn`}
        actions={
          <>
            <Link to="/busy">
              <Button variant="outline" icon={<CalendarPlus size={16} />}>
                Đăng ký bận
              </Button>
            </Link>
            <Button
              variant="outline"
              icon={<Download size={16} />}
              onClick={exportIcs}
            >
              Xuất .ics (Google Calendar)
            </Button>
          </>
        }
      >
        <div className="flex flex-wrap items-center gap-3">
          <Tabs<Scope>
            variant="pills"
            value={scope}
            onChange={setScope}
            items={[
              { value: "today", label: "Hôm nay" },
              { value: "week", label: "Theo tuần" },
              { value: "upcoming", label: "Sắp tới" },
            ]}
          />
          {scope === "week" && <DateRangeNav value={ws} onChange={setWs} />}
        </div>
      </PageHeader>

      {incoming.length > 0 && (
        <Card className="mb-4 border-warning">
          <CardHeader
            title={`Yêu cầu đổi ca gửi đến tôi (${incoming.length})`}
          />
          <div className="divide-y divide-border">
            {incoming.map((r) => {
              const a = ctx.assignments.find((x) => x.id === r.assignmentId);
              const m = a ? matchById.get(a.matchId) : undefined;
              const res = m ? checkFor(ctx, m, currentStaff, a?.id) : null;
              return (
                <div
                  key={r.id}
                  className="flex flex-wrap items-center gap-2 px-4 py-3"
                >
                  <StaffAvatar staffId={r.fromStaffId} showName />
                  <span className="text-sm text-fg-muted">
                    muốn bạn nhận ca
                  </span>
                  {m && (
                    <>
                      <CompetitionBadge
                        competition={comps.get(m.competitionId)}
                      />
                      <span className="text-sm font-medium">
                        {formatVN(m.startAt, "EEEEEE dd/MM HH:mm")} · <MatchTitle match={m} />
                      </span>
                    </>
                  )}
                  {res && (
                    <ConflictBadge level={res.level} issues={res.issues} />
                  )}
                  {r.note && (
                    <span className="text-xs text-fg-muted">“{r.note}”</span>
                  )}
                  <div className="ml-auto flex gap-1">
                    <Button
                      size="xs"
                      icon={<Check size={14} />}
                      onClick={() => respond(r.id, true)}
                      disabled={res?.level === "blocked"}
                    >
                      Đồng ý
                    </Button>
                    <Button
                      size="xs"
                      variant="outline"
                      icon={<X size={14} />}
                      onClick={() => respond(r.id, false)}
                    >
                      Từ chối
                    </Button>
                  </div>
                </div>
              );
            })}
          </div>
        </Card>
      )}

      <div className="grid gap-4 xl:grid-cols-[1fr_320px]">
        <div className="space-y-3">
          {shown.length === 0 && shownNl.length === 0 && (
            <EmptyState
              title={
                scope === "today"
                  ? "Hôm nay bạn không có ca trực"
                  : "Không có ca trực"
              }
              description="Lịch chỉ hiển thị ca đã được Manager công bố."
            />
          )}
          {merged.map((e) => {
            if (e.type === "nl") {
              const { shift, n, kinds } = e.item;
              return (
                <Card
                  key={`nl-${n.id}`}
                  className="overflow-hidden border-l-4 border-l-info"
                >
                  <div className="flex flex-wrap items-start gap-3 p-4">
                    <div className="w-20 shrink-0 text-center">
                      <div className="text-xs text-fg-muted">
                        {formatVN(shift.start, "EEEEEE dd/MM")}
                      </div>
                      <div className="text-xl font-bold tabular-nums">
                        {formatVN(shift.start, "HH:mm")}
                      </div>
                      <div className="text-[11px] text-fg-muted">
                        → {formatVN(shift.end, "HH:mm")}
                      </div>
                    </div>
                    <div className="min-w-0 flex-1 space-y-1.5">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <Badge variant="outline">
                          <Newspaper size={11} /> Bản tin
                        </Badge>
                        {kinds.length > 0 && (
                          <Badge variant="primary">{kinds.join(", ")}</Badge>
                        )}
                        {n.typeId && nlTypes.get(n.typeId) && (
                          <Badge size="sm">{nlTypes.get(n.typeId)?.name}</Badge>
                        )}
                      </div>
                      <div className="font-semibold">{shift.label}</div>
                      <NewsletterAds newsletterId={n.id} canEdit={false} />
                      <Link
                        to={`/newsletters?date=${n.date}`}
                        className="text-xs text-primary hover:underline"
                      >
                        Mở bản tin ngày{" "}
                        {formatVN(`${n.date}T12:00:00+07:00`, "dd/MM")} ·{" "}
                        {n.time}
                      </Link>
                    </div>
                  </div>
                </Card>
              );
            }
            const { a, m } = e.item;
            const c = comps.get(m.competitionId);
            const night = nightLabel(m.startAt);
            const myTasks = tasks.filter(
              (t) =>
                t.matchId === m.id && (t.assigneeId === me || !t.assigneeId),
            );
            const brand = links.filter(
              (l) =>
                l.isActive &&
                l.competitionId === m.competitionId &&
                (!l.seasonId || l.seasonId === m.seasonId),
            );
            const pending = pendingByAssignment.get(a.id);
            const past = new Date(matchEnd(m)).getTime() < Date.now();
            return (
              <Card
                key={a.id}
                className="overflow-hidden border-l-4"
                style={{ borderLeftColor: c?.primaryColor }}
              >
                <div className="flex flex-wrap items-start gap-3 p-4">
                  <div className="w-20 shrink-0 text-center">
                    <div className="text-xs text-fg-muted">
                      {formatVN(m.startAt, "EEEEEE dd/MM")}
                    </div>
                    <div className="text-xl font-bold tabular-nums">
                      {formatVN(m.startAt, "HH:mm")}
                    </div>
                    <div className="text-[11px] text-fg-muted">
                      → {formatVN(matchEnd(m), "HH:mm")}
                    </div>
                  </div>
                  <div className="min-w-0 flex-1 space-y-1.5">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <CompetitionBadge competition={c} />
                      <Badge variant="outline">
                        {roles.get(a.roleId)?.name ?? "Trực"}
                      </Badge>
                      {night && (
                        <Badge variant="primary">
                          <Moon size={11} /> {night}
                        </Badge>
                      )}
                      {a.hasConflict && (
                        <ConflictBadge
                          level="error"
                          issues={a.conflictDetails ?? []}
                        />
                      )}
                      {pending && (
                        <StatusBadge kind="swap" status={pending.status} />
                      )}
                      <LiveScoreBadge matchId={m.id} />
                    </div>
                    <MatchTitle match={m} block size="md" className="font-semibold" />
                    <MatchAdMarks match={m} />
                    {m.channelIds.length > 0 && (
                      <div className="flex flex-wrap gap-1 text-xs text-fg-muted">
                        Kênh:{" "}
                        {m.channelIds.map((id) => (
                          <Badge key={id} size="sm">
                            {channels.get(id)?.name ?? id}
                          </Badge>
                        ))}
                      </div>
                    )}
                    {myTasks.length > 0 && (
                      <div className="flex flex-wrap items-center gap-1 text-xs">
                        <span className="text-fg-muted">Đầu việc:</span>
                        {myTasks.map((t) => (
                          <span key={t.id} className="inline-flex">
                            <StatusBadge kind="task" status={t.status} />
                            <span className="ml-1">{t.title}</span>
                          </span>
                        ))}
                      </div>
                    )}
                    {brand.length > 0 && (
                      <div className="flex flex-wrap gap-1.5 pt-1">
                        {brand.map((l) => (
                          <a
                            key={l.id}
                            href={l.url}
                            target="_blank"
                            rel="noreferrer"
                          >
                            <Button
                              size="xs"
                              variant="secondary"
                              icon={<ExternalLink size={12} />}
                              title={LINK_KIND_LABEL[l.kind]}
                            >
                              {l.title}
                            </Button>
                          </a>
                        ))}
                      </div>
                    )}
                  </div>
                  {!past && (
                    <Button
                      size="sm"
                      variant="outline"
                      icon={<Repeat size={14} />}
                      disabled={!!pending}
                      onClick={() => setSwapFor(a)}
                    >
                      {pending ? "Đang chờ đổi ca" : "Đổi ca"}
                    </Button>
                  )}
                </div>
              </Card>
            );
          })}
        </div>

        <div className="space-y-4">
          <Card>
            <CardHeader title="Yêu cầu đổi ca của tôi" />
            <div className="divide-y divide-border">
              {outgoing.length === 0 && (
                <p className="p-4 text-sm text-fg-muted">
                  Không có yêu cầu đang chờ.
                </p>
              )}
              {outgoing.map((r) => {
                const a = ctx.assignments.find((x) => x.id === r.assignmentId);
                const m = a ? matchById.get(a.matchId) : undefined;
                return (
                  <div key={r.id} className="space-y-1 px-4 py-2 text-sm">
                    <div className="flex items-center gap-1">
                      <ArrowRight size={14} className="text-fg-muted" />
                      <StaffAvatar
                        staff={staffLookup.get(r.toStaffId)}
                        showName
                      />
                      <StatusBadge
                        kind="swap"
                        status={r.status}
                        className="ml-auto"
                      />
                    </div>
                    {m && (
                      <div className="text-xs text-fg-muted">
                        {formatVN(m.startAt, "EEEEEE dd/MM HH:mm")} · <MatchTitle match={m} size="xs" />
                      </div>
                    )}
                    <Button
                      size="xs"
                      variant="ghost"
                      className="text-danger"
                      onClick={() => {
                        cancelSwap(r.id);
                        toast.info("Đã hủy yêu cầu đổi ca");
                      }}
                    >
                      Hủy yêu cầu
                    </Button>
                  </div>
                );
              })}
            </div>
          </Card>
          <Card>
            <CardHeader title="Tổng quan" />
            <div className="space-y-1 p-4 text-sm">
              <div>
                Ca trực đang hiển thị: <b>{shown.length}</b>
              </div>
              <div>
                Bản tin đang hiển thị: <b>{shownNl.length}</b>
              </div>
              <div>
                {scope === "week" ? "Tuần này" : "Tuần hiện tại"}:{" "}
                <b>{weekLoad.matches}</b> trận ·{" "}
                <b>{weekLoad.newsletterShifts}</b> bản tin ·{" "}
                <b>{weekLoad.totalShifts}</b> ca ·{" "}
                <b>{weekLoad.totalHours.toFixed(1)}</b> giờ
              </div>
              <div>
                Ca đêm:{" "}
                <b>{shown.filter(({ m }) => nightLabel(m.startAt)).length}</b>
              </div>
              {TASKS_ENABLED && (
                <div>
                  Đầu việc chưa xong:{" "}
                  <b>
                    {
                      tasks.filter(
                        (t) =>
                          t.assigneeId === me &&
                          t.status !== "done" &&
                          t.status !== "skipped",
                      ).length
                    }
                  </b>
                </div>
              )}
            </div>
          </Card>
        </div>
      </div>

      <SwapModal assignment={swapFor} onClose={() => setSwapFor(null)} />
    </div>
  );
}

function SwapModal({
  assignment,
  onClose,
}: {
  assignment: Assignment | null;
  onClose: () => void;
}) {
  const { currentStaff } = useAuth();
  const ctx = useBoardContext();
  const toast = useToast();
  const [to, setTo] = useState("");
  const [note, setNote] = useState("");
  const m = assignment
    ? ctx.matches.find((x) => x.id === assignment.matchId)
    : undefined;

  const options = useMemo(() => {
    if (!m || !currentStaff) return [];
    return assignableStaff(ctx.staff)
      .filter((s) => s.id !== currentStaff.id)
      .map((s) => {
        const r = checkFor(ctx, m, s, assignment?.id);
        const tag = {
          ok: "Rảnh",
          warn: "Cảnh báo",
          error: "Xung đột",
          blocked: "Đã trong trận",
        }[r.level];
        return {
          value: s.id,
          label: `${s.displayName} — ${tag}`,
          disabled: r.level === "blocked",
          rank: ["ok", "warn", "error", "blocked"].indexOf(r.level),
        };
      })
      .sort((a, b) => a.rank - b.rank);
  }, [m, currentStaff, ctx, assignment]);

  if (!assignment || !m || !currentStaff) return null;
  const submit = () => {
    const r = requestSwap(assignment.id, currentStaff.id, to, note.trim());
    if (!r.ok) return toast.error(r.message);
    toast.success("Đã gửi yêu cầu đổi ca", "Chờ người nhận đồng ý");
    setTo("");
    setNote("");
    onClose();
  };
  return (
    <Modal
      open
      onClose={onClose}
      title="Yêu cầu đổi ca"
      description={`${m.title} · ${formatVN(m.startAt, "EEEE dd/MM HH:mm")}`}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Hủy
          </Button>
          <Button onClick={submit} disabled={!to}>
            Gửi yêu cầu
          </Button>
        </>
      }
    >
      <div className="space-y-3">
        <Select
          label="Người nhận ca"
          placeholder="Chọn thành viên…"
          value={to}
          options={options}
          onChange={(e) => setTo(e.target.value)}
        />
        <Textarea
          label="Ghi chú"
          rows={2}
          value={note}
          onChange={(e) => setNote(e.target.value)}
          placeholder="VD: Mình có việc gia đình tối hôm đó"
        />
        <p className="text-xs text-fg-muted">
          Người nhận đồng ý → {"Manager duyệt (nếu bật trong Cài đặt)"} → ca
          được chuyển.
        </p>
      </div>
    </Modal>
  );
}
