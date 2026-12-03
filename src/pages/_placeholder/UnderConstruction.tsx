import { Construction } from 'lucide-react';
import { EmptyState, PageHeader } from '@/components/ui';

/** Temporary placeholder used by not-yet-implemented pages. */
export function UnderConstruction({ title, description }: { title: string; description?: string }) {
  return (
    <div>
      <PageHeader title={title} description={description} />
      <EmptyState icon={<Construction size={32} strokeWidth={1.5} />} title="Đang xây dựng" description="Tính năng này đang được phát triển." />
    </div>
  );
}
