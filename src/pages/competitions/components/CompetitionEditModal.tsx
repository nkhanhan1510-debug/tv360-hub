import { useState } from 'react';
import { db, useCollection } from '@/data';
import { Button, Modal, Tabs, useToast } from '@/components/ui';
import type { Competition } from '@/types';
import { type CompDraft, type CompErrors, IdentityFields, InfoFields, compDraftFrom, compPayload, firstInvalid, longShortNameSuggestion, validateIdentity, validateInfo } from './CompetitionFields';

export function CompetitionEditModal({ competition, onClose, onSaved }: { competition: Competition; onClose: () => void; onSaved: () => void }) {
  const competitions = useCollection('competitions');
  const toast = useToast();
  const [tab, setTab] = useState<'info' | 'identity'>('info');
  const [suggested] = useState(() => longShortNameSuggestion(competition, competitions));
  const [d, setD] = useState<CompDraft>(() => compDraftFrom(competition, '', competitions));
  const [errors, setErrors] = useState<CompErrors>({});
  const set = <K extends keyof CompDraft>(k: K, v: CompDraft[K]) => {
    setD((p) => ({ ...p, [k]: v }));
    setErrors((e) => ({ ...e, [k]: undefined }));
  };

  const save = () => {
    try {
      const e1 = validateInfo(d, competitions, competition.id);
      const e2 = validateIdentity(d, competition.logoUrl);
      const all = { ...e1, ...e2 };
      setErrors(all);
      const bad = firstInvalid(all);
      if (bad) {
        setTab(bad.tab);
        toast.error(`Vui lòng kiểm tra lại: ${bad.label}`);
        return;
      }
      db.update('competitions', competition.id, compPayload(d) as Partial<Competition>);
      toast.success('Đã lưu giải đấu');
      onSaved();
    } catch (err) {
      toast.error('Không lưu được giải đấu', err instanceof Error ? err.message : String(err));
    }
  };

  return (
    <Modal
      open
      onClose={onClose}
      size="xl"
      title={`Sửa giải đấu: ${competition.name}`}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Hủy
          </Button>
          <Button onClick={save}>Lưu thay đổi</Button>
        </>
      }
    >
      <Tabs
        className="mb-4"
        value={tab}
        onChange={setTab}
        items={[
          { value: 'info', label: 'Thông tin' },
          { value: 'identity', label: 'Nhận diện & mặc định' },
        ]}
      />
      {tab === 'info' ? (
        <InfoFields d={d} errors={errors} set={set} shortNameHint={suggested ? `Tên viết tắt quá dài, đã gợi ý: ${suggested}` : undefined} />
      ) : (
        <IdentityFields d={d} errors={errors} set={set} />
      )}
    </Modal>
  );
}
