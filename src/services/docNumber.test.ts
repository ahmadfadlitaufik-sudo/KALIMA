import { describe, expect, it } from 'vitest';
import { nextDocNumber } from './docNumber';

describe('nextDocNumber', () => {
  it('continues after the highest number with the prefix, so a deleted gap is never reused', () => {
    expect(nextDocNumber(['ORD-20260928-001', 'ORD-20260928-003', 'ORD-20260927-009'], 'ORD-20260928-', 3)).toBe('ORD-20260928-004');
  });

  it('starts at 1 when no number uses the prefix yet', () => {
    expect(nextDocNumber(['ORD-20260927-009', undefined], 'ORD-20260928-', 3)).toBe('ORD-20260928-001');
  });

  it('ignores numbers whose tail after the prefix is not a plain number', () => {
    expect(nextDocNumber(['SO-202612-002', 'SO-202612-ABC', 'SO-202612-002-B'], 'SO-202612-', 3)).toBe('SO-202612-003');
  });
});
