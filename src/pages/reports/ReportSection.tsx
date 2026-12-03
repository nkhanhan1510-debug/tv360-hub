import type { ReactNode } from 'react';
import { FileSpreadsheet, FileText } from 'lucide-react';
import { Button, Card, CardBody, CardHeader, Table, TBody, TD, TH, THead, TR } from '@/components/ui';
import { exportCSV, exportXLSX, type Row } from '@/lib/csv';
import { cn } from '@/lib/cn';

export interface Column {
  key: string;
  label: string;
  align?: 'left' | 'right' | 'center';
}

/** Card with chart + table + CSV/XLSX export. Exported rows use column labels as headers. */
export function ReportSection({
  title,
  description,
  chart,
  columns,
  rows,
  fileName,
  footer,
  extra,
  className,
}: {
  title: ReactNode;
  description?: ReactNode;
  chart?: ReactNode;
  columns: Column[];
  rows: Row[];
  fileName: string;
  footer?: Row;
  extra?: ReactNode;
  className?: string;
}) {
  const toExport = () => {
    const all = footer ? [...rows, footer] : rows;
    return all.map((r) => Object.fromEntries(columns.map((c) => [c.label, r[c.key] ?? ''])) as Row);
  };
  const disabled = rows.length === 0;
  return (
    <Card className={className}>
      <CardHeader
        title={title}
        description={description}
        actions={
          <>
            <Button variant="outline" size="xs" icon={<FileText size={13} />} disabled={disabled} onClick={() => exportCSV(toExport(), fileName, columns.map((c) => c.label))}>
              CSV
            </Button>
            <Button variant="outline" size="xs" icon={<FileSpreadsheet size={13} />} disabled={disabled} onClick={() => exportXLSX(toExport(), fileName, 'Báo cáo')}>
              Excel
            </Button>
          </>
        }
      />
      <CardBody className="space-y-4">
        {extra}
        {chart && !disabled && <div className="h-64 w-full">{chart}</div>}
        {disabled ? (
          <p className="py-6 text-center text-sm text-fg-muted">Không có dữ liệu trong khoảng thời gian này.</p>
        ) : (
          <Table wrapperClassName="max-h-80">
            <THead>
              <TR>
                {columns.map((c) => (
                  <TH key={c.key} className={alignCls(c.align)}>
                    {c.label}
                  </TH>
                ))}
              </TR>
            </THead>
            <TBody>
              {rows.map((r, i) => (
                <TR key={i}>
                  {columns.map((c) => (
                    <TD key={c.key} className={alignCls(c.align)}>
                      {fmt(r[c.key])}
                    </TD>
                  ))}
                </TR>
              ))}
              {footer && (
                <TR className="bg-bg-muted font-semibold">
                  {columns.map((c) => (
                    <TD key={c.key} className={alignCls(c.align)}>
                      {fmt(footer[c.key])}
                    </TD>
                  ))}
                </TR>
              )}
            </TBody>
          </Table>
        )}
      </CardBody>
    </Card>
  );
}

const alignCls = (a?: Column['align']) => cn(a === 'right' && 'text-right tabular-nums', a === 'center' && 'text-center');
const fmt = (v: Row[string]) => (v === null || v === undefined || v === '' ? '—' : typeof v === 'boolean' ? (v ? 'Có' : 'Không') : String(v));
