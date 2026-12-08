// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { clearLocalStorage } from '@/data/localAdapter';
import { db, loadAll } from '@/data/store';
import { setBrands } from '@/features/ads';
import { MatchAdMarks } from '@/pages/board/MatchAdMarks';
import { NewsletterAds } from './NewsletterAds';

describe('QC marks on newsletters / matches', () => {
  beforeEach(async () => {
    cleanup();
    clearLocalStorage();
    await loadAll();
    db.insert('adBrands', { name: 'Pencco', tvcUrl: 'https://drive.test/x', note: null, isActive: true, sortOrder: 0 }, { log: false });
  });

  it('read-only users see badges but no editor', () => {
    const id = db.list('adBrands')[0].id;
    setBrands('newsletter', 'n1', [id]);
    render(<NewsletterAds newsletterId="n1" canEdit={false} />);
    expect(screen.getByText('QC: Pencco')).toBeTruthy();
    expect(screen.queryByText('Sửa QC')).toBeNull();
  });

  it('managers add a brand through the popover', () => {
    render(<NewsletterAds newsletterId="n2" canEdit />);
    fireEvent.click(screen.getByText('+ Quảng cáo'));
    fireEvent.click(screen.getByRole('checkbox', { name: 'Pencco' }));
    expect(db.list('newsletterAdBrands')).toHaveLength(1);
    expect(screen.getByText('QC: Pencco')).toBeTruthy();
  });

  it('match marks show exclusive + brands', () => {
    const id = db.list('adBrands')[0].id;
    setBrands('match', 'm1', [id]);
    render(<MatchAdMarks match={{ id: 'm1', isExclusive: true }} />);
    expect(screen.getByText('ĐỘC QUYỀN')).toBeTruthy();
    expect(screen.getByText('QC: Pencco')).toBeTruthy();
  });
});
