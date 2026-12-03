// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it } from 'vitest';
import type { Match } from '@/types';
import { EMPTY_META } from '../lib/useMatchData';
import type { SheetLookups } from '../lib/pure';
import { MatchAgendaView } from './views';

afterEach(cleanup);

const mk = (id: string, title: string, startAt: string, sheetHot: boolean) =>
  ({ id, title, startAt, sheetHot, competitionId: 'c', channelIds: [], status: 'scheduled', requiredStaff: 1, priorityOverride: null }) as unknown as Match;

describe('MatchAgendaView HOT styling', () => {
  it('marks HOT cards and lists them first within the day', () => {
    const lookups = { competitions: new Map(), channels: new Map(), stages: new Map() } as unknown as SheetLookups;
    const matches = [mk('a', 'Early normal', '2030-01-10T08:00:00+07:00', false), mk('b', 'Late hot', '2030-01-10T20:00:00+07:00', true)];
    render(
      <MemoryRouter>
        <MatchAgendaView matches={matches} meta={new Map([['a', EMPTY_META]])} lookups={lookups} onOpen={() => {}} />
      </MemoryRouter>,
    );
    const cards = screen.getAllByRole('button');
    expect(cards[0].textContent).toContain('Late hot');
    expect(cards[0].getAttribute('data-hot')).toBe('true');
    expect(cards[0].textContent).toContain('HOT');
    expect(cards[1].getAttribute('data-hot')).toBeNull();
  });
});
