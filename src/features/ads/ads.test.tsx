// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { db, loadAll } from '@/data/store';
import { clearLocalStorage } from '@/data/localAdapter';
import type { AdBrand } from '@/types';
import { AdBadges, AdBrandPicker, ExclusiveBadge, brandsFor, setBrands } from './index';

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
