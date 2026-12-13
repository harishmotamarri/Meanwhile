// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AdviserCalendarTab } from '../components/adviser/AdviserCalendarTab';
import { AdviserOverviewTab } from '../components/adviser/AdviserOverviewTab';
import { AdviserResourcesTab } from '../components/adviser/AdviserResourcesTab';
import { AdviserWorkQueueTab } from '../components/adviser/AdviserWorkQueueTab';
import { api } from '../lib/api';
import { STRINGS } from '../strings/en';
import type { AdviserWorkloadsResponse, StudentUser } from '../types';

const ADVISER_USER: StudentUser = {
  id: 'adv-1',
  student_ref: 'ADV-1',
  display_name: 'Dr. Priya Nair',
  email: 'priya@example.edu',
  role: 'adviser',
  is_minor: false,
};

const WORKLOADS: AdviserWorkloadsResponse = {
  unassigned_open_tasks: 1,
  advisers: [
    {
      adviser_ref: 'ADV-1',
      display_name: 'Dr. Priya Nair',
      open_tasks: 2,
      max_concurrent_tasks: 12,
      is_available_for_assignment: true,
      duty_team: true,
      critical_open_tasks: 0,
      high_open_tasks: 1,
      resolved_tasks: 4,
      at_capacity: false,
      available_blocks: [],
    },
  ],
};

describe('Adviser tabs trimmed copy', () => {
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
    vi.restoreAllMocks();
    act(() => root.unmount());
    container.remove();
  });

  it('omits verbose explanatory text across Adviser tabs', async () => {
    vi.spyOn(api, 'adviserSlots').mockResolvedValue({ slots: [] });
    vi.spyOn(api, 'getSupportItems').mockResolvedValue({ items: [] });
    vi.spyOn(api, 'adviserAvailabilityOverview').mockResolvedValue({
      timezone: 'Asia/Kolkata',
      now_utc: '2026-12-13T12:00:00Z',
      students: [],
      overlaps: [],
      slots: [],
      offers: [],
    });

    act(() =>
      root.render(
        <AdviserOverviewTab
          queueData={null}
          availabilityOverview={null}
          notifications={[]}
          notificationError={null}
          onMarkNotificationRead={vi.fn().mockResolvedValue(undefined)}
          onNavigateTab={vi.fn()}
          onInspectTask={vi.fn()}
        />,
      ),
    );
    expect(container.textContent).not.toContain(STRINGS.adviserPortal.privacyBanner);
    expect(container.textContent).not.toContain('Jump directly to priority triage');
    expect(container.textContent).not.toContain('Quick actions');
    expect(container.textContent).not.toContain('Open Work Queue');
    expect(container.textContent).not.toContain('Review Critical Alerts');
    expect(container.textContent).not.toContain('View Calendar');
    expect(container.textContent).not.toContain('Manage Availability');

    act(() =>
      root.render(
        <AdviserWorkQueueTab
          queueData={null}
          workloads={WORKLOADS}
          loading={false}
          activeFilter="all_open"
          onChangeFilter={vi.fn()}
          searchQuery=""
          onChangeSearch={vi.fn()}
          visibleTasks={[]}
          selectedTask={null}
          inspectedRequestId={null}
          onSelectTask={vi.fn()}
          onInspectRequest={vi.fn()}
          requestDetail={null}
          supportItems={[]}
          selectedSupportItemId=""
          onSelectSupportItem={vi.fn()}
          loadingSupportItems={false}
          supportItemError={false}
          onReloadSupportItems={vi.fn().mockResolvedValue(undefined)}
          internalNotesInput=""
          onChangeInternalNotes={vi.fn()}
          highPriorityToggle={false}
          onChangeHighPriority={vi.fn()}
          clarificationInput=""
          onChangeClarification={vi.fn()}
          deptTargetInput="Academic office"
          onChangeDeptTarget={vi.fn()}
          reassignTarget="ADV-1"
          onChangeReassignTarget={vi.fn()}
          busy={false}
          runAdviserAction={vi.fn().mockResolvedValue(undefined)}
        />,
      ),
    );
    expect(container.textContent).not.toContain(STRINGS.adviserPortal.sortHint);
    expect(container.textContent).not.toContain(STRINGS.adviserPortal.requestsSubheading);
    expect(container.textContent).not.toContain('My queue (+ P1)');
    expect(container.textContent).not.toContain('Unassigned open tasks:');
    expect(container.textContent).not.toContain('Auto-assign (Least-loaded)');
    expect(container.textContent).not.toContain('Auto-assign (Round-robin)');

    act(() =>
      root.render(
        <AdviserCalendarTab
          user={ADVISER_USER}
          queueData={null}
          availabilityOverview={null}
          workloads={WORKLOADS}
          busy={false}
          runAdviserAction={vi.fn().mockResolvedValue(undefined)}
        />,
      ),
    );
    expect(container.textContent).not.toContain('Calendar changes never affect task priority');
    expect(container.textContent).not.toContain('Session calendar & appointment management');

    await act(async () => {
      root.render(
        <AdviserResourcesTab
          onSlotChanged={vi.fn()}
        />,
      );
      await Promise.resolve();
    });
    expect(container.textContent).not.toContain('AI Support Assistant threshold & overview');
    expect(container.textContent).not.toContain('Adviser workspace settings');
    expect(container.textContent).not.toContain('Students with priority score below threshold X');
    expect(container.textContent).not.toContain('Configure your assignment availability');
    expect(container.textContent).not.toContain('configured Supabase project');
    expect(container.textContent).toContain('Create schedule slot');
    expect(container.textContent).toContain('Create support directory entry');
    expect(container.textContent).not.toContain('No schedule slots.');
    expect(container.textContent).not.toContain('No support directory entries.');
  });

  it('uses compact queue and review headings', () => {
    act(() =>
      root.render(
        <AdviserWorkQueueTab
          queueData={null}
          workloads={WORKLOADS}
          loading={false}
          activeFilter="all_open"
          onChangeFilter={vi.fn()}
          searchQuery=""
          onChangeSearch={vi.fn()}
          visibleTasks={[]}
          selectedTask={null}
          inspectedRequestId={null}
          onSelectTask={vi.fn()}
          onInspectRequest={vi.fn()}
          requestDetail={null}
          supportItems={[]}
          selectedSupportItemId=""
          onSelectSupportItem={vi.fn()}
          loadingSupportItems={false}
          supportItemError={false}
          onReloadSupportItems={vi.fn().mockResolvedValue(undefined)}
          internalNotesInput=""
          onChangeInternalNotes={vi.fn()}
          highPriorityToggle={false}
          onChangeHighPriority={vi.fn()}
          clarificationInput=""
          onChangeClarification={vi.fn()}
          deptTargetInput="Academic office"
          onChangeDeptTarget={vi.fn()}
          reassignTarget="ADV-1"
          onChangeReassignTarget={vi.fn()}
          busy={false}
          runAdviserAction={vi.fn().mockResolvedValue(undefined)}
        />,
      ),
    );
    expect(container.textContent).toContain(STRINGS.adviserPortal.queueHeading);
    expect(container.textContent).toContain(STRINGS.adviserPortal.detailHeading);
    expect(container.textContent).not.toContain('Adviser work queue');
    expect(container.textContent).not.toContain('Review & follow-up');
  });
});
