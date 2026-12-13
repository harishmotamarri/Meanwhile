import { useState } from 'react';
import { api } from '../../lib/api';
import { formatIstDateTime } from '../../lib/time';
import type {
  AdviserAiSupportConfigResponse,
  AdviserWorkloadsResponse,
  StudentUser,
} from '../../types';
import { AdviserResourceAdmin } from '../AdviserResourceAdmin';

interface AdviserResourcesTabProps {
  user: StudentUser;
  workloads: AdviserWorkloadsResponse | null;
  aiConfig: AdviserAiSupportConfigResponse | null;
  busy: boolean;
  onSlotChanged: () => void;
  runAdviserAction: (fn: () => Promise<unknown>, successMessage: string) => Promise<void>;
}

export function AdviserResourcesTab({
  user,
  workloads,
  aiConfig,
  busy,
  onSlotChanged,
  runAdviserAction,
}: AdviserResourcesTabProps) {
  const myWorkload = workloads?.advisers.find((a) => a.adviser_ref === user.student_ref);
  const [capacityInput, setCapacityInput] = useState<number>(
    myWorkload?.max_concurrent_tasks ?? 12,
  );
  const [thresholdInput, setThresholdInput] = useState<number>(aiConfig?.threshold ?? 50);

  return (
    <div
      role="tabpanel"
      id="adviser-panel-resources"
      aria-labelledby="adviser-tab-resources"
      className="space-y-6"
    >
      {/* AI Support Threshold Configuration & Overview */}
      {aiConfig && (
        <section
          aria-labelledby="ai-support-config-heading"
          className="space-y-4 rounded-xl border border-[#e1e6e3] bg-white p-5"
        >
          <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[#e1e6e3] pb-4">
            <div>
              <h2 id="ai-support-config-heading" className="text-sm font-bold text-[#132620]">
                AI Support Assistant threshold &amp; overview
              </h2>
              <p className="mt-1 text-xs text-[#52655e]">
                Students with priority score below threshold X are eligible for recommended AI
                guidance; scores at or above X recommend Human Adviser support. This never alters
                task priority or global queue order.
              </p>
            </div>
            <span className="font-mono-num rounded-md border border-[#cfe4dc] bg-[#f0f8f5] px-2.5 py-1 text-xs font-bold text-[#164b3e]">
              Current threshold: {aiConfig.threshold} / 100
            </span>
          </div>

          <div className="flex flex-wrap items-end gap-4">
            <label className="text-xs font-medium text-[#132620]">
              AI eligibility threshold ({aiConfig.min_threshold}–{aiConfig.max_threshold})
              <input
                type="number"
                min={aiConfig.min_threshold}
                max={aiConfig.max_threshold}
                value={thresholdInput}
                onChange={(e) => setThresholdInput(Number(e.target.value))}
                className="mt-1 block min-h-[38px] w-32 rounded-md border border-[#d7dfdb] px-3 text-sm"
              />
            </label>
            <button
              type="button"
              disabled={
                busy ||
                thresholdInput < aiConfig.min_threshold ||
                thresholdInput > aiConfig.max_threshold
              }
              onClick={() =>
                void runAdviserAction(
                  () => api.adviserUpdateAiThreshold(thresholdInput),
                  `AI support threshold updated to ${thresholdInput}.`,
                )
              }
              className="min-h-[38px] rounded-lg bg-[#1a6354] px-4 text-xs font-semibold text-white hover:bg-[#144f43] disabled:opacity-50"
            >
              Save threshold
            </button>
            {aiConfig.updated_at && (
              <p className="text-[11px] text-[#52655e]">
                Last updated {formatIstDateTime(aiConfig.updated_at)}
                {aiConfig.updated_by ? ` by ${aiConfig.updated_by}` : ''}
              </p>
            )}
          </div>

          <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
            <div className="rounded-lg border border-[#e1e6e3] bg-[#fafbfa] p-3">
              <span className="block text-[11px] text-[#52655e]">Using AI support</span>
              <span className="font-mono-num mt-1 block text-lg font-bold text-[#132620]">
                {aiConfig.overview.students_using_ai}
              </span>
            </div>
            <div className="rounded-lg border border-[#e1e6e3] bg-[#fafbfa] p-3">
              <span className="block text-[11px] text-[#52655e]">Active chats</span>
              <span className="font-mono-num mt-1 block text-lg font-bold text-[#1a6354]">
                {aiConfig.overview.active_conversations}
              </span>
            </div>
            <div className="rounded-lg border border-[#e1e6e3] bg-[#fafbfa] p-3">
              <span className="block text-[11px] text-[#52655e]">Completed chats</span>
              <span className="font-mono-num mt-1 block text-lg font-bold text-[#132620]">
                {aiConfig.overview.completed_conversations}
              </span>
            </div>
            <div className="rounded-lg border border-[#e1e6e3] bg-[#fafbfa] p-3">
              <span className="block text-[11px] text-[#52655e]">Human escalations</span>
              <span className="font-mono-num mt-1 block text-lg font-bold text-[#92400e]">
                {aiConfig.overview.human_escalations}
              </span>
            </div>
            <div className="rounded-lg border border-[#e1e6e3] bg-[#fafbfa] p-3">
              <span className="block text-[11px] text-[#52655e]">Needs follow-up</span>
              <span className="font-mono-num mt-1 block text-lg font-bold text-[#991b1b]">
                {aiConfig.overview.sessions_requiring_followup}
              </span>
            </div>
          </div>

          {aiConfig.history.length > 0 && (
            <div className="border-t border-[#e1e6e3] pt-3">
              <p className="text-xs font-semibold text-[#52655e]">Threshold update history</p>
              <ul className="mt-1.5 space-y-1 text-[11px] text-[#52655e]">
                {aiConfig.history.slice(0, 5).map((h, i) => (
                  <li key={`${h.updated_at}-${i}`} className="font-mono-num">
                    {formatIstDateTime(h.updated_at)} · {h.updated_by}: {h.previous_threshold} →{' '}
                    {h.new_threshold}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </section>
      )}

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
