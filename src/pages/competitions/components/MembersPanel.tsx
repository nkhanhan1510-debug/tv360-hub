import { useMemo, useState } from 'react';
import { Plus, UserMinus, Users } from 'lucide-react';
import { db, useCollection } from '@/data';
import { StaffAvatar } from '@/components/shared';
import { Badge, Button, Card, CardHeader, EmptyState, Select, Table, TBody, TD, TH, THead, TR, useToast } from '@/components/ui';
import { isActiveAssignment } from '@/lib/conflicts';
import { nowISO } from '@/lib/time';
import { STAFF_STATUS_LABEL, SYSTEM_ROLE_LABEL, type Competition, type Staff } from '@/types';

/** Staff who usually cover this competition (Staff.preferredCompetitionIds) + assignment stats. */
export function MembersPanel({ competition, canEdit }: { competition: Competition; canEdit: boolean }) {
  const staff = useCollection('staff');
  const matches = useCollection('matches');
  const assignments = useCollection('assignments');
  const toast = useToast();
  const [addId, setAddId] = useState('');

  const stats = useMemo(() => {
    const now = nowISO();
    const compMatches = new Map(matches.filter((m) => m.competitionId === competition.id).map((m) => [m.id, m]));
    const r = new Map<string, { total: number; upcoming: number }>();
    for (const a of assignments) {
      const m = compMatches.get(a.matchId);
      if (!m || !isActiveAssignment(a)) continue;
      const cur = r.get(a.staffId) ?? { total: 0, upcoming: 0 };
      cur.total++;
      if (m.startAt >= now) cur.upcoming++;
      r.set(a.staffId, cur);
    }
    return r;
  }, [matches, assignments, competition.id]);

  const preferred = staff.filter((s) => s.preferredCompetitionIds.includes(competition.id));
  const others = staff.filter((s) => !s.preferredCompetitionIds.includes(competition.id) && stats.has(s.id));
  const candidates = staff.filter((s) => s.status !== 'left' && !s.preferredCompetitionIds.includes(competition.id));

  const setPreferred = (s: Staff, on: boolean) => {
    const ids = on ? [...s.preferredCompetitionIds, competition.id] : s.preferredCompetitionIds.filter((x) => x !== competition.id);
    db.update('staff', s.id, { preferredCompetitionIds: ids }, { note: `${on ? 'Thêm' : 'Bỏ'} phụ trách ${competition.shortName}` });
    toast.success(on ? `Đã thêm ${s.displayName} vào nhóm phụ trách` : `Đã bỏ ${s.displayName} khỏi nhóm phụ trách`);
  };

  const rows = (list: Staff[], isPreferred: boolean) =>
    list.map((s) => {
      const st = stats.get(s.id);
      return (
        <TR key={s.id}>
          <TD>
            <div className="flex items-center gap-2">
              <StaffAvatar staff={s} size="sm" />
              <div>
                <div className="font-medium">{s.displayName}</div>
                <div className="text-xs text-fg-muted">{s.fullName}</div>
              </div>
            </div>
          </TD>
          <TD>{SYSTEM_ROLE_LABEL[s.systemRole]}</TD>
          <TD>
            <Badge variant={s.status === 'active' ? 'success' : 'outline'}>{STAFF_STATUS_LABEL[s.status]}</Badge>
          </TD>
          <TD className="text-right">{st?.upcoming ?? 0}</TD>
          <TD className="text-right">{st?.total ?? 0}</TD>
          {canEdit && (
            <TD className="text-right">
              {isPreferred ? (
                <Button size="xs" variant="ghost" icon={<UserMinus size={13} />} onClick={() => setPreferred(s, false)}>
                  Bỏ
                </Button>
              ) : (
                <Button size="xs" variant="ghost" icon={<Plus size={13} />} onClick={() => setPreferred(s, true)}>
                  Thêm vào nhóm
                </Button>
              )}
            </TD>
          )}
        </TR>
      );
    });

  return (
    <Card>
      <CardHeader
        title={
          <span className="inline-flex items-center gap-2">
            <Users size={16} /> Thành viên thường phụ trách
          </span>
        }
        description="Dùng để ưu tiên khi gợi ý phân công. Cập nhật cũng có thể làm ở trang Thành viên."
        actions={
          canEdit &&
          candidates.length > 0 && (
            <div className="flex items-center gap-2">
              <Select
                value={addId}
                onChange={(e) => setAddId(e.target.value)}
                placeholder="— Chọn thành viên —"
                options={candidates.map((s) => ({ value: s.id, label: `${s.displayName} (${s.fullName})` }))}
              />
              <Button
                size="sm"
                icon={<Plus size={14} />}
                disabled={!addId}
                onClick={() => {
                  const s = staff.find((x) => x.id === addId);
                  if (s) setPreferred(s, true);
                  setAddId('');
                }}
              >
                Thêm
              </Button>
            </div>
          )
        }
      />
      <div className="p-4">
        {preferred.length === 0 && others.length === 0 ? (
          <EmptyState title="Chưa có thành viên phụ trách" />
        ) : (
          <Table>
            <THead>
              <TR>
                <TH>Thành viên</TH>
                <TH>Vai trò</TH>
                <TH>Trạng thái</TH>
                <TH className="text-right">Trận sắp tới</TH>
                <TH className="text-right">Tổng trận đã phân</TH>
                {canEdit && <TH className="w-36" />}
              </TR>
            </THead>
            <TBody>
              {rows(preferred, true)}
              {others.length > 0 && (
                <TR>
                  <TD colSpan={canEdit ? 6 : 5} className="bg-bg-muted text-xs font-medium text-fg-muted">
                    Đã từng được phân công (chưa trong nhóm phụ trách)
                  </TD>
                </TR>
              )}
              {rows(others, false)}
            </TBody>
          </Table>
        )}
      </div>
    </Card>
  );
}
