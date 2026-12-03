import { useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { CalendarDays, LayoutGrid, List, Plus, Trophy } from 'lucide-react';
import { useCollection, useLookup } from '@/data';
import { useAuth } from '@/auth';
import { FilterBar, SearchInput, normalizeVN } from '@/components/shared';
import { Badge, Button, Card, EmptyState, PageHeader, Select, Table, TBody, TD, TH, THead, TR, Tabs, useToast } from '@/components/ui';
import { cn } from '@/lib/cn';
import { LICENSE_STATUS_LABEL, type Competition, type LicenseStatus } from '@/types';
import { CompetitionLogo, LicenseBadge } from './components/CompetitionLogo';
import { CompetitionWizard } from './components/CompetitionWizard';
import { weekMatchCounts } from './lib/helpers';

export default function CompetitionsPage() {
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const competitions = useCollection('competitions');
  const matches = useCollection('matches');
  const sportById = useLookup('sports');
  const sports = useCollection('sports');
  const { can } = useAuth();
  const canManage = can('manageCompetition');
  const toast = useToast();

  const [q, setQ] = useState(params.get('q') ?? '');
  const [sport, setSport] = useState(params.get('sport') ?? '');
  const [group, setGroup] = useState('');
  const [status, setStatus] = useState('');
  const [showHidden, setShowHidden] = useState(false);
  const view = (params.get('view') === 'table' ? 'table' : 'grid') as 'grid' | 'table';
  const setView = (v: 'grid' | 'table') => {
    const p = new URLSearchParams(params);
    p.set('view', v);
    setParams(p, { replace: true });
  };
  const [wizard, setWizard] = useState(false);

  const counts = useMemo(() => weekMatchCounts(matches), [matches]);
  const groups = useMemo(() => [...new Set(competitions.map((c) => c.groupName).filter(Boolean) as string[])].sort((a, b) => a.localeCompare(b, 'vi')), [competitions]);

  const visible = useMemo(() => {
    const nq = normalizeVN(q.trim());
    return [...competitions]
      .sort((a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name, 'vi'))
      .filter((c) => {
        if (!showHidden && !c.isActive) return false;
        if (sport && c.sportId !== sport) return false;
        if (group && (c.groupName ?? '') !== group) return false;
        if (status && c.licenseStatus !== status) return false;
        if (nq && ![c.name, c.shortName, c.groupName ?? ''].some((v) => normalizeVN(v).includes(nq))) return false;
        return true;
      });
  }, [competitions, q, sport, group, status, showHidden]);

  const hiddenCount = competitions.filter((c) => !c.isActive).length;
  const open = (c: Competition) => navigate(`/competitions/${c.id}`);

  return (
    <div>
      <PageHeader
        title="Giải đấu & Bộ nhận diện"
        description="Danh sách giải đấu, màu nhận diện, link tài nguyên và mẫu đầu việc."
        actions={
          canManage && (
            <Button icon={<Plus size={16} />} onClick={() => setWizard(true)}>
              Thêm giải đấu
            </Button>
          )
        }
      />
      <FilterBar
        actions={
          <Tabs
            variant="pills"
            value={view}
            onChange={setView}
            items={[
              { value: 'grid', label: 'Lưới', icon: <LayoutGrid size={14} /> },
              { value: 'table', label: 'Bảng', icon: <List size={14} /> },
            ]}
          />
        }
      >
        <SearchInput value={q} onChange={setQ} placeholder="Tìm giải đấu…" className="min-w-[200px]" />
        <Select
          value={sport}
          onChange={(e) => setSport(e.target.value)}
          placeholder="Tất cả môn"
          options={[...sports].sort((a, b) => a.sortOrder - b.sortOrder).map((s) => ({ value: s.id, label: `${s.icon ?? ''} ${s.name}`.trim() }))}
        />
        <Select value={group} onChange={(e) => setGroup(e.target.value)} placeholder="Tất cả nhóm" options={groups.map((g) => ({ value: g, label: g }))} />
        <Select
          value={status}
          onChange={(e) => setStatus(e.target.value)}
          placeholder="Tất cả trạng thái"
          options={(Object.keys(LICENSE_STATUS_LABEL) as LicenseStatus[]).map((k) => ({ value: k, label: LICENSE_STATUS_LABEL[k] }))}
        />
        {hiddenCount > 0 && (
          <label className="flex h-9 items-center gap-2 text-sm text-fg-muted">
            <input type="checkbox" checked={showHidden} onChange={(e) => setShowHidden(e.target.checked)} className="accent-[rgb(var(--primary))]" />
            Hiện giải đã ẩn ({hiddenCount})
          </label>
        )}
      </FilterBar>

      {visible.length === 0 ? (
        <EmptyState
          icon={<Trophy size={32} strokeWidth={1.5} />}
          title={competitions.length ? 'Không tìm thấy giải đấu phù hợp' : 'Chưa có giải đấu'}
          description={competitions.length ? 'Thử đổi từ khóa hoặc bộ lọc.' : undefined}
          action={
            canManage && !competitions.length ? (
              <Button icon={<Plus size={16} />} onClick={() => setWizard(true)}>
                Thêm giải đấu
              </Button>
            ) : undefined
          }
        />
      ) : view === 'grid' ? (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
          {visible.map((c) => {
            const s = sportById.get(c.sportId);
            const n = counts.get(c.id) ?? 0;
            return (
              <Card
                key={c.id}
                role="button"
                tabIndex={0}
                onClick={() => open(c)}
                onKeyDown={(e) => e.key === 'Enter' && open(c)}
                className={cn('focus-ring cursor-pointer overflow-hidden transition-shadow hover:shadow-md', !c.isActive && 'opacity-60')}
              >
                <div className="h-1.5" style={{ background: c.secondaryColor ? `linear-gradient(90deg, ${c.primaryColor}, ${c.secondaryColor})` : c.primaryColor }} />
                <div className="flex gap-3 p-4">
                  <CompetitionLogo competition={c} size="md" />
                  <div className="min-w-0 flex-1">
                    <div className="truncate font-semibold" title={c.name}>
                      {c.name}
                    </div>
                    <div className="truncate text-xs text-fg-muted">
                      {c.shortName} · {s ? `${s.icon ?? ''} ${s.name}` : '—'}
                    </div>
                    {c.groupName && <div className="mt-0.5 truncate text-xs text-fg-muted">{c.groupName}</div>}
                  </div>
                </div>
                <div className="flex items-center justify-between border-t border-border px-4 py-2">
                  <LicenseBadge status={c.licenseStatus} />
                  <span className={cn('inline-flex items-center gap-1 text-xs', n ? 'font-semibold text-primary' : 'text-fg-muted')}>
                    <CalendarDays size={13} /> {n} trận tuần này
                  </span>
                </div>
              </Card>
            );
          })}
        </div>
      ) : (
        <Table>
          <THead>
            <TR>
              <TH>Giải đấu</TH>
              <TH>Môn</TH>
              <TH>Nhóm</TH>
              <TH>Bản quyền</TH>
              <TH className="text-right">Trận tuần này</TH>
              <TH>Hiển thị</TH>
            </TR>
          </THead>
          <TBody>
            {visible.map((c) => {
              const s = sportById.get(c.sportId);
              return (
                <TR key={c.id} className={cn('cursor-pointer', !c.isActive && 'opacity-60')} onClick={() => open(c)}>
                  <TD>
                    <div className="flex items-center gap-2">
                      <CompetitionLogo competition={c} size="sm" />
                      <div className="min-w-0">
                        <div className="font-medium">{c.name}</div>
                        <div className="text-xs text-fg-muted">{c.shortName}</div>
                      </div>
                    </div>
                  </TD>
                  <TD>{s ? `${s.icon ?? ''} ${s.name}` : '—'}</TD>
                  <TD>{c.groupName || <span className="text-fg-muted">—</span>}</TD>
                  <TD>
                    <LicenseBadge status={c.licenseStatus} />
                  </TD>
                  <TD className="text-right font-medium">{counts.get(c.id) ?? 0}</TD>
                  <TD>{c.isActive ? <Badge variant="success">Hiện</Badge> : <Badge variant="outline">Đã ẩn</Badge>}</TD>
                </TR>
              );
            })}
          </TBody>
        </Table>
      )}
      <div className="mt-2 text-xs text-fg-muted">
        Hiển thị {visible.length}/{competitions.length} giải đấu
      </div>

      {wizard && (
        <CompetitionWizard
          onClose={() => setWizard(false)}
          onCreated={(c) => {
            setWizard(false);
            toast.success(`Đã tạo giải "${c.name}"`, 'Đã tạo kèm mùa giải hiện tại.');
            navigate(`/competitions/${c.id}`);
          }}
        />
      )}
    </div>
  );
}
