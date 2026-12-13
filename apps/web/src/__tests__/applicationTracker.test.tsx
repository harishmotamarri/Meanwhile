// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApplicationTrackerPage } from '../pages/ApplicationTrackerPage';
import type { AvailabilityCell } from '../lib/availability';
import type { WaitlistMeResponse } from '../types';

describe('ApplicationTrackerPage', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    Object.defineProperty(globalThis, 'IS_REACT_ACT_ENVIRONMENT', {
      configurable: true,
      value: true,
    });
    container = document.createElement('div');
    document.body.append(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  it('renders the live queue position and updates when server data changes', () => {
    const waitlist: WaitlistMeResponse = {
      entry: {
        id: 'entry-1',
        status: 'waiting',
        joined_at: '2026-12-10T09:00:00+05:30',
        worse_flag: false,
        adviser_priority: 'standard',
        last_checkin_at: null,
        next_checkin_due_at: null,
      },
      booked_slot: null,
      queue: {
        position: 2,
        waiting_count: 4,
        open_slots_count: 1,
        held_slots_count: 1,
      },
      requests: [
        {
          id: 'request-1',
          status: 'approved',
          safety_flagged: false,
          shares: [],
          created_at: '2026-12-10T08:30:00+05:30',
        },
      ],
    };
    const availabilityBlocks: AvailabilityCell[] = [
      { day_of_week: 1, block_code: 'morning', available: true },
    ];
    const props = {
      waitlist,
      activeOffer: null,
      availabilityBlocks,
      isLoading: false,
      hasLoadError: false,
      onRefresh: vi.fn(),
      onNavigate: vi.fn(),
      onOpenConsent: vi.fn(),
    };

    act(() => root.render(<ApplicationTrackerPage {...props} />));
    expect(container.textContent).toContain('#2');
    expect(container.textContent).toContain('1 student ahead of you');
    expect(container.textContent).toContain('4');

    const updatedWaitlist: WaitlistMeResponse = {
      ...waitlist,
      queue: { ...waitlist.queue!, position: 1, waiting_count: 3 },
    };
    act(() => root.render(<ApplicationTrackerPage {...props} waitlist={updatedWaitlist} />));
    expect(container.textContent).toContain('You are next in the current queue');
  });
});
