import { describe, expect, it } from 'vitest';
import { TASKS_ENABLED } from '@/lib/features';

describe('tasks gating', () => {
  it('feature flag is off in Phase 1', () => {
    expect(TASKS_ENABLED).toBe(false);
  });
});
