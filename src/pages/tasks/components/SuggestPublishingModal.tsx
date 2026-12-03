import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Button, Checkbox, Input, Modal, useToast } from '@/components/ui';
import { db, useCollection } from '@/data';
import type { ID, Task } from '@/types';
import { createPublishingForTask, defaultPublishPlatformIds } from '../taskActions';
import { inputToIso } from '../utils';

/** Shown when a task becomes "done": suggest creating publishing records for default platforms. */
export function SuggestPublishingModal({ task, onClose }: { task: Task | null; onClose: () => void }) {
  const toast = useToast();
  const platforms = useCollection('socialPlatforms');
  const records = useCollection('publishingRecords');
  const [selected, setSelected] = useState<Set<ID>>(new Set());
  const [title, setTitle] = useState('');
  const [scheduled, setScheduled] = useState('');

  const existing = new Set(records.filter((r) => task && r.taskId === task.id).map((r) => r.platformId));

  useEffect(() => {
    if (!task) return;
    const ex = new Set(db.list('publishingRecords').filter((r) => r.taskId === task.id).map((r) => r.platformId));
    setSelected(new Set(defaultPublishPlatformIds(task).filter((id) => !ex.has(id))));
    const m = db.get('matches', task.matchId);
    setTitle(m ? `${task.title} · ${m.title}` : task.title);
    setScheduled('');
  }, [task]);

  if (!task) return null;
  const defaults = new Set(defaultPublishPlatformIds(task));
  const list = [...platforms].filter((p) => p.isActive).sort((a, b) => a.sortOrder - b.sortOrder);

  const run = () => {
    const created = createPublishingForTask(task, [...selected], { title: title.trim() || task.title, scheduledAt: inputToIso(scheduled) });
    toast.success(`Đã tạo ${created.length} bản ghi xuất bản`);
    onClose();
  };

  return (
    <Modal
      open={!!task}
      onClose={onClose}
      title="Tạo bản ghi xuất bản?"
      description={`Đầu việc "${task.title}" đã hoàn thành. Tạo bản ghi theo dõi đăng bài cho các nền tảng?`}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Bỏ qua
          </Button>
          <Button onClick={run} disabled={selected.size === 0}>
            Tạo {selected.size || ''} bản ghi
          </Button>
        </>
      }
    >
      <div className="space-y-3">
        <Input label="Tiêu đề nội dung" value={title} onChange={(e) => setTitle(e.target.value)} />
        <Input
          label="Giờ đăng dự kiến (tuỳ chọn)"
          type="datetime-local"
          value={scheduled}
          onChange={(e) => setScheduled(e.target.value)}
          hint="Có giờ dự kiến → trạng thái 'Đã lên lịch', không có → 'Chưa lên lịch'"
        />
        <div>
          <div className="mb-1 text-xs font-medium">Nền tảng</div>
          <div className="space-y-1.5">
            {list.map((p) => (
              <div key={p.id} className="flex items-center justify-between">
                <Checkbox
                  checked={selected.has(p.id)}
                  onChange={(e) =>
                    setSelected((s) => {
                      const n = new Set(s);
                      if (e.target.checked) n.add(p.id);
                      else n.delete(p.id);
                      return n;
                    })
                  }
                  label={p.name}
                  description={defaults.has(p.id) ? 'Mặc định của giải/trận' : undefined}
                />
                {existing.has(p.id) && <span className="text-xs text-warning">Đã có bản ghi</span>}
              </div>
            ))}
          </div>
        </div>
        <p className="text-xs text-fg-muted">
          Lưu ý: hệ thống chỉ THEO DÕI việc đăng bài, không tự đăng lên mạng xã hội. Xem tại{' '}
          <Link to="/publishing" className="text-primary underline" onClick={onClose}>
            Theo dõi xuất bản
          </Link>
          .
        </p>
      </div>
    </Modal>
  );
}
