import { useState } from 'react';
import { useAuth } from '@/auth';
import { Input, PageHeader, Tabs } from '@/components/ui';
import { todayVN } from '@/features/products';
import { MonthTab } from './MonthTab';
import { MyTab } from './MyTab';
import { useProductRows } from './useProductRows';

type Tab = 'my' | 'month';

export default function ProductsPage() {
  const { currentStaff, isManager } = useAuth();
  const { rows, newsletters, clips } = useProductRows();
  const [tab, setTab] = useState<Tab>('my');
  const [month, setMonth] = useState(todayVN().slice(0, 7));

  const items = [{ value: 'my' as Tab, label: 'Của tôi' }, ...(isManager ? [{ value: 'month' as Tab, label: 'Tổng hợp tháng' }] : [])];
  const active: Tab = isManager ? tab : 'my';

  return (
    <div className="space-y-4">
      <PageHeader title="Sản phẩm" description="Tổng hợp sản phẩm theo tháng" actions={<Input type="month" aria-label="Tháng" value={month} onChange={(e) => e.target.value && setMonth(e.target.value)} />} />
      <Tabs items={items} value={active} onChange={setTab} />
      {active === 'my' ? (
        <MyTab rows={rows} month={month} staffId={currentStaff?.id ?? null} newsletters={newsletters} clips={clips} />
      ) : (
        <MonthTab rows={rows} month={month} newsletters={newsletters} clips={clips} />
      )}
    </div>
  );
}
