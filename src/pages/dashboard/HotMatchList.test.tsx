// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it } from 'vitest';
import type { Competition, Match } from '@/types';
import { HotMatchList } from './widgets';

afterEach(cleanup);

describe('HotMatchList', () => {
  it('shows status chip, missing-role badge and link count', () => {
    const match = { id: 'm1', title: 'A vs B', startAt: '2026-11-30T12:00:00.000Z', durationMin: 120, competitionId: 'c1' } as Match;
    const comp = { id: 'c1', name: 'League', shortName: 'LG', primaryColor: '#E30613', logoUrl: '' } as Competition;
    render(
      <MemoryRouter>
        <HotMatchList
          items={[{ match, status: 'upcoming', missing: ['main'], linkCount: 3 }]}
          competitions={new Map([['c1', comp]])}
        />
      </MemoryRouter>,
    );
    expect(screen.getByText('A vs B')).toBeTruthy();
    expect(screen.getByText('Chưa diễn ra')).toBeTruthy();
    expect(screen.getByText('Thiếu Phụ trách chính')).toBeTruthy();
    expect(screen.getByText('Link 3/8')).toBeTruthy();
    expect(screen.getByRole('link').getAttribute('href')).toBe('/matches?id=m1');
  });
});
