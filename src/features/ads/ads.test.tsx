// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { db, loadAll } from '@/data/store';
import { clearLocalStorage } from '@/data/localAdapter';
import type { AdBrand } from '@/types';
import { AdBadges, AdBrandPicker, AdBrandSelect, ExclusiveBadge, brandOptions, brandsFor, setBrands } from './index';

const brand = (id: string, name: string, tvcUrl: string | null = null, isActive = true): AdBrand => ({ id, name, tvcUrl, isActive, sortOrder: 0, createdAt: '', updatedAt: '' });

describe('ads lib', () => {
  beforeEach(async () => {
    clearLocalStorage();
    await loadAll();
  });

  it('setBrands diffs joins and brandsFor reads them', () => {
    expect(setBrands('match', 'm1', ['a', 'b'])).toEqual({ added: 2, removed: 0 });
    expect(setBrands('match', 'm1', ['b', 'c'])).toEqual({ added: 1, removed: 1 });
    expect(setBrands('match', 'm1', ['b', 'c'])).toEqual({ added: 0, removed: 0 });
    setBrands('match', 'm2', ['a']);
    const brands = ['a', 'b', 'c'].map((id) => brand(id, id));
    expect(brandsFor('match', 'm1', db.list('matchAdBrands'), brands).map((b) => b.id)).toEqual(['b', 'c']);
    setBrands('newsletter', 'n1', ['a']);
    expect(brandsFor('newsletter', 'n1', db.list('newsletterAdBrands'), brands).map((b) => b.id)).toEqual(['a']);
    expect(db.list('newsletterAdBrands')[0]).toMatchObject({ newsletterId: 'n1', brandId: 'a' });
  });
});

describe('AdBadges', () => {
  it('opens https TVC in a new tab safely', () => {
    render(<AdBadges brands={[brand('1', 'Pencco', 'https://drive.test/x')]} />);
    const a = screen.getByText('QC: Pencco').closest('a')!;
    expect(a.getAttribute('target')).toBe('_blank');
    expect(a.getAttribute('rel')).toBe('noopener noreferrer');
  });
  it('no link (or non-https): tooltip, and Thêm link only for editors', () => {
    const onAdd = vi.fn();
    const b = brand('1', 'Kobler', 'javascript:alert(1)');
    const { rerender } = render(<AdBadges brands={[b]} onAddLink={onAdd} />);
    expect(screen.getByText('QC: Kobler').getAttribute('title')).toBe('Chưa có link TVC');
    expect(screen.getByText('QC: Kobler').closest('a')).toBeNull();
    expect(screen.queryByText('Thêm link')).toBeNull();
    rerender(<AdBadges brands={[b]} canEdit onAddLink={onAdd} />);
    fireEvent.click(screen.getByText('Thêm link'));
    expect(onAdd).toHaveBeenCalledWith(b);
  });
});

describe('AdBrandPicker / ExclusiveBadge', () => {
  it('toggles ids, hides inactive unless selected, respects disabled', () => {
    const onChange = vi.fn();
    const brands = [brand('a', 'A'), brand('b', 'B'), brand('c', 'C', null, false)];
    const { rerender } = render(<AdBrandPicker brands={brands} value={['a']} onChange={onChange} />);
    expect(screen.queryByText('C')).toBeNull();
    fireEvent.click(screen.getByText('B'));
    expect(onChange).toHaveBeenLastCalledWith(['a', 'b']);
    fireEvent.click(screen.getByText('A'));
    expect(onChange).toHaveBeenLastCalledWith([]);
    onChange.mockClear();
    rerender(<AdBrandPicker brands={brands} value={['c']} onChange={onChange} disabled />);
    expect(screen.getByText('C')).toBeTruthy();
    fireEvent.click(screen.getByText('B'));
    expect(onChange).not.toHaveBeenCalled();
  });
  it('renders ĐỘC QUYỀN', () => {
    render(<ExclusiveBadge />);
    expect(screen.getByText('ĐỘC QUYỀN')).toBeTruthy();
  });
});

describe('AdBrandSelect (dropdown)', () => {
  const many = ['Hoàng Hà Mobile', 'Pencco', 'US Kolor', 'Kobler', 'Đất Xanh', 'Vinamilk', 'Sữa Mộc Châu'].map((n, i) => brand(String(i), n));

  it('closed by default: trigger shows a summary, no checkboxes rendered', () => {
    render(<AdBrandSelect brands={many} value={[]} onChange={() => {}} />);
    expect(screen.getByRole('button', { name: /Chọn QC/ })).toBeTruthy();
    expect(screen.queryAllByRole('checkbox')).toHaveLength(0);
  });

  it('summary = first name +N', () => {
    render(<AdBrandSelect brands={many} value={['1', '3']} onChange={() => {}} />);
    expect(screen.getByRole('button', { name: /Pencco \+1/ })).toBeTruthy();
  });

  it('opens, searches without diacritics, toggles, clears, closes on Escape', () => {
    const onChange = vi.fn();
    render(<AdBrandSelect brands={many} value={['1']} onChange={onChange} manageHref="/admin/catalog?tab=adBrands" />);
    fireEvent.click(screen.getByRole('button', { name: /Pencco/ }));
    expect(screen.getAllByRole('checkbox')).toHaveLength(7);
    fireEvent.change(screen.getByLabelText('Tìm nhãn hàng'), { target: { value: 'dat xanh' } });
    expect(screen.getAllByRole('checkbox')).toHaveLength(1);
    fireEvent.click(screen.getByRole('checkbox', { name: 'Đất Xanh' }));
    expect(onChange).toHaveBeenLastCalledWith(['1', '4']);
    fireEvent.click(screen.getByText('Bỏ chọn tất cả'));
    expect(onChange).toHaveBeenLastCalledWith([]);
    expect(screen.getByText('Quản lý nhãn hàng…').getAttribute('href')).toBe('/admin/catalog?tab=adBrands');
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryAllByRole('checkbox')).toHaveLength(0);
  });

  it('brandOptions: selected first, inactive only when selected', () => {
    const list = [brand('a', 'A'), brand('b', 'B'), brand('c', 'C', null, false), brand('d', 'D', null, false)];
    expect(brandOptions(list, ['b', 'c']).map((b) => b.id)).toEqual(['b', 'c', 'a']);
  });

  it('AdBadges max shows +N', () => {
    render(<AdBadges brands={many.slice(0, 4)} max={2} />);
    expect(screen.getByText('+2').getAttribute('title')).toBe('US Kolor, Kobler');
  });
});
