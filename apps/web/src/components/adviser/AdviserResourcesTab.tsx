import { useState } from 'react';
import { api } from '../../lib/api';
import type { AdviserWorkloadsResponse, StudentUser } from '../../types';
import { AdviserResourceAdmin } from '../AdviserResourceAdmin';

interface AdviserResourcesTabProps {
  user: StudentUser;
  workloads: AdviserWorkloadsResponse | null;
  busy: boolean;
  onSlotChanged: () => void;
  runAdviserAction: (fn: () => Promise<unknown>, successMessage: string) => Promise<void>;
}

export function AdviserResourcesTab({
  user,
  workloads,
  busy,
  onSlotChanged,
  runAdviserAction,
}: AdviserResourcesTabProps) {
  const myWorkload = workloads?.advisers.find((a) => a.adviser_ref === user.student_ref);
  const [capacityInput, setCapacityInput] = useState<number>(
    myWorkload?.max_concurrent_tasks ?? 12,
  );

  return (
    <div
      role="tabpanel"
      id="adviser-panel-resources"
      aria-labelledby="adviser-tab-resources"
      className="space-y-6"
    >
      {/* Adviser Workspace Capacity & Availability Settings */}
      {myWorkload && (
        <section
          aria-labelledby="resources-settings-heading"
          className="rounded-xl border border-[#e1e6e3] bg-white p-5"
        >
          <h2 id="resources-settings-heading" className="text-sm font-bold text-[#132620]">
            Adviser workspace settings
          </h2>
          <p className="mt-1 text-xs text-[#52655e]">
            Configure your assignment availability and concurrent task limit. These settings govern
            automatic assignment only and never change task priority.
          </p>

          <div className="mt-4 flex flex-wrap items-end gap-4">
            <label className="text-xs font-medium text-[#132620]">
              Max concurrent open tasks
              <input
                type="number"
                min={1}
                max={50}
                value={capacityInput}
                onChange={(e) => setCapacityInput(Number(e.target.value))}
                className="mt-1 block min-h-[38px] w-32 rounded-md border border-[#d7dfdb] px-3 text-sm"
              />
            </label>
            <button
              type="button"
              disabled={busy || capacityInput < 1 || capacityInput > 50}
              onClick={() =>
                void runAdviserAction(
                  () =>
                    api.adviserUpdateCalendar(user.student_ref, {
                      max_concurrent_tasks: capacityInput,
                    }),
                  'Adviser capacity settings saved.',
                )
              }
              className="min-h-[38px] rounded-lg bg-[#1a6354] px-4 text-xs font-semibold text-white hover:bg-[#144f43] disabled:opacity-50"
            >
              Save capacity
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() =>
                void runAdviserAction(
                  () =>
                    api.adviserUpdateCalendar(user.student_ref, {
                      is_available_for_assignment: !myWorkload.is_available_for_assignment,
                    }),
                  'Assignment availability updated.',
                )
              }
              className="min-h-[38px] rounded-lg border border-[#e1e6e3] bg-white px-4 text-xs font-semibold text-[#132620] hover:bg-[#f3f5f4] disabled:opacity-50"
            >
              {myWorkload.is_available_for_assignment
                ? 'Pause new auto-assignments'
                : 'Resume auto-assignments'}
            </button>
          </div>
        </section>
      )}

      {/* Existing Schedule Management & Support Directory */}
      <AdviserResourceAdmin onSlotChanged={onSlotChanged} />
    </div>
  );
}
