import { describe, expect, it } from 'vitest';
import { isPollingActive } from '../hooks/usePolling';

describe('usePolling pause/resume logic', () => {
  it('pauses when tab is hidden and resumes when visible', () => {
    expect(isPollingActive(true, false, true)).toBe(true);
    expect(isPollingActive(true, true, true)).toBe(false);
    expect(isPollingActive(true, true, false)).toBe(true);
    expect(isPollingActive(false, false, true)).toBe(false);
  });
});
