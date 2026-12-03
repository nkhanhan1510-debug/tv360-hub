import { describe, expect, it } from 'vitest';
import { diffSnapshots, snapshotLabel } from './diff';

describe('diffSnapshots', () => {
  it('returns only changed fields, ignoring timestamps', () => {
    const d = diffSnapshots(
      { id: '1', title: 'A', durationMin: 120, channelIds: ['x'], updatedAt: '1', note: null },
      { id: '1', title: 'A', durationMin: 150, channelIds: ['x', 'y'], updatedAt: '2', note: 'hi' },
    );
    expect(d.map((c) => [c.field, c.kind])).toEqual([
      ['durationMin', 'changed'],
      ['channelIds', 'changed'],
      ['note', 'added'],
    ]);
  });
  it('handles create/delete', () => {
    expect(diffSnapshots(undefined, { a: 1 })).toEqual([{ field: 'a', before: undefined, after: 1, kind: 'added' }]);
    expect(diffSnapshots({ a: 1 }, undefined)[0].kind).toBe('removed');
  });
  it('labels', () => {
    expect(snapshotLabel({ name: 'EPL' })).toBe('EPL');
    expect(snapshotLabel(null)).toBeUndefined();
  });
});
