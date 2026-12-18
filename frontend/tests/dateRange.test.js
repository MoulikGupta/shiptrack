import { describe, expect, it } from 'vitest';
import { rangeToDates } from '../src/utils/dateRange';

describe('rangeToDates', () => {
  const today = new Date(2026, 11, 17); // 17 Dec 2026, local time

  it('includes today in every preset', () => {
    expect(rangeToDates('today', today)).toEqual({ from: '2026-12-17', to: '2026-12-17' });
    expect(rangeToDates('3d', today)).toEqual({ from: '2026-12-15', to: '2026-12-17' });
    expect(rangeToDates('7d', today)).toEqual({ from: '2026-12-11', to: '2026-12-17' });
  });

  it('returns null for no or unknown preset', () => {
    expect(rangeToDates('', today)).toBeNull();
    expect(rangeToDates('30d', today)).toBeNull();
  });
});
