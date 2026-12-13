import { AlertTriangle, ArrowLeft, RefreshCw, Search } from 'lucide-react';
import { useState } from 'react';
import { api } from '../../lib/api';
import { formatIstDateTime } from '../../lib/time';
import { STRINGS } from '../../strings/en';
import type {
  AdviserQueueResponse,
  AdviserRequestDetail,
  AdviserTask,
  AdviserTaskCategory,
  AdviserWorkloadsResponse,
  PriorityTier,
  SupportItem,
} from '../../types';

export type QueueTab =
  | 'all_open'
  | 'critical_alerts'
  | 'awaiting_waitlist'
  | 'worse_checkins'
  | 'dept_followups'
  | 'all';

interface AdviserWorkQueueTabProps {
  queueData: AdviserQueueResponse | null;
  workloads: AdviserWorkloadsResponse | null;
  loading: boolean;
  activeFilter: QueueTab;
  onChangeFilter: (tab: QueueTab) => void;
  queueScope: 'all' | 'mine';
  onChangeScope: (scope: 'all' | 'mine') => void;
  searchQuery: string;
  onChangeSearch: (q: string) => void;
  visibleTasks: AdviserTask[];
  selectedTask: AdviserTask | null;
  inspectedRequestId: string | null;
  onSelectTask: (taskId: string) => void;
  onInspectRequest: (requestId: string) => void;
  requestDetail: AdviserRequestDetail | null;
  supportItems: SupportItem[];
  selectedSupportItemId: string;
  onSelectSupportItem: (id: string) => void;
  loadingSupportItems: boolean;
  supportItemError: boolean;
  onReloadSupportItems: () => Promise<void>;
  internalNotesInput: string;
  onChangeInternalNotes: (value: string) => void;
  highPriorityToggle: boolean;
  onChangeHighPriority: (value: boolean) => void;
  clarificationInput: string;
  onChangeClarification: (value: string) => void;
  deptTargetInput: string;
  onChangeDeptTarget: (value: string) => void;
  reassignTarget: string;
  onChangeReassignTarget: (ref: string) => void;
  busy: boolean;
  runAdviserAction: (fn: () => Promise<unknown>, successMessage: string) => Promise<void>;
}

function priorityColorClass(priority: string, isOverdue: boolean): string {
  if (priority === 'critical_p1' || isOverdue) return 'text-[#991b1b] font-semibold';
  if (priority === 'high') return 'text-[#92400e] font-semibold';
  return 'text-[#52655e] font-medium';
}

function categoryLabel(cat: AdviserTaskCategory): string {
  return STRINGS.demo.adviserTaskCategories[cat];
}

function moodLabel(mood: string | null): string | null {
  if (mood === 'better') return STRINGS.adviserPortal.moodLabels.better;
  if (mood === 'same') return STRINGS.adviserPortal.moodLabels.same;
  if (mood === 'worse') return STRINGS.adviserPortal.moodLabels.worse;
  return null;
}

function priorityTierBadgeClass(tier: PriorityTier | undefined): string {
  if (tier === 'critical') return 'border-[#fecaca] bg-[#fef2f2] text-[#991b1b]';
  if (tier === 'urgent') return 'border-[#f4d28d] bg-[#fffaf0] text-[#92400e]';
  if (tier === 'elevated') return 'border-[#d8e5df] bg-[#f3f7f5] text-[#1a6354]';
  return 'border-[#e1e6e3] bg-[#fafbfa] text-[#52655e]';
}

export function AdviserWorkQueueTab({
  queueData,
  workloads,
  loading,
  activeFilter,
  onChangeFilter,
  queueScope,
  onChangeScope,
  searchQuery,
  onChangeSearch,
  visibleTasks,
  selectedTask,
  inspectedRequestId,
  onSelectTask,
  onInspectRequest,
  requestDetail,
  supportItems,
  selectedSupportItemId,
  onSelectSupportItem,
  loadingSupportItems,
  supportItemError,
  onReloadSupportItems,
  internalNotesInput,
  onChangeInternalNotes,
  highPriorityToggle,
  onChangeHighPriority,
  clarificationInput,
  onChangeClarification,
  deptTargetInput,
  onChangeDeptTarget,
  reassignTarget,
  onChangeReassignTarget,
  busy,
  runAdviserAction,
}: AdviserWorkQueueTabProps) {
  const [mobileDetailOpen, setMobileDetailOpen] = useState(false);

  const tabItems: Array<{ key: QueueTab; label: string; count?: number }> = [
    { key: 'all_open', label: STRINGS.demo.adviserTabs.all_open, count: queueData?.counts.all_open },
    {
      key: 'critical_alerts',
      label: STRINGS.demo.adviserTabs.critical_alerts,
      count: queueData?.counts.critical_alerts,
    },
    {
      key: 'awaiting_waitlist',
      label: STRINGS.demo.adviserTabs.awaiting_waitlist,
      count: queueData?.counts.awaiting_waitlist,
    },
    {
      key: 'worse_checkins',
      label: STRINGS.demo.adviserTabs.worse_checkins,
      count: queueData?.counts.worse_checkins,
    },
    {
      key: 'dept_followups',
      label: STRINGS.demo.adviserTabs.dept_followups,
      count: queueData?.counts.dept_followups,
    },
    { key: 'all', label: STRINGS.demo.adviserTabs.all },
  ];

  const approvedWellbeingShare =
    requestDetail?.approved_shares.some(
      (share) =>
        share.recipient_code === 'wellbeing' &&
        Boolean(share.approved_text) &&
        share.status !== 'withheld',
    ) ?? false;
  const smartActions = requestDetail?.smart_actions;
  const joinWaitlistAvailable =
    smartActions?.join_waitlist?.available ??
    (approvedWellbeingShare &&
      !requestDetail?.safety_flagged &&
      (!requestDetail?.waitlist ||
        requestDetail.waitlist.status === 'awaiting_approval' ||
        requestDetail.waitlist.status === 'withdrawn'));
  const activeTaskCount =
    smartActions?.notify_adviser?.active_tasks ??
    requestDetail?.tasks.filter((task) => task.status !== 'resolved').length ??
    0;
  const notifyAdviserActive = smartActions?.notify_adviser?.active ?? activeTaskCount > 0;
  const offerResourcesAvailable =
    smartActions?.offer_resources?.available ?? supportItems.length > 0;
  const prioritizeSlotRecommended =
    smartActions?.prioritize_slot?.recommended ?? Boolean(requestDetail?.waitlist?.worse_flag);

  const canApproveWaitlist =
    joinWaitlistAvailable &&
    (!requestDetail?.waitlist ||
      requestDetail.waitlist.status === 'awaiting_approval' ||
      requestDetail.waitlist.status === 'withdrawn' ||
      selectedTask?.category === 'waitlist_review') &&
    requestDetail?.waitlist?.status !== 'waiting' &&
    requestDetail?.waitlist?.status !== 'offered' &&
    requestDetail?.waitlist?.status !== 'booked';
  const canSetPriority =
    Boolean(requestDetail?.waitlist) &&
    ['waiting', 'offered'].includes(requestDetail?.waitlist?.status ?? '');

  return (
    <div
      role="tabpanel"
      id="adviser-panel-queue"
      aria-labelledby="adviser-tab-queue"
      className="space-y-6"
    >
      {/* Automatic Assignment Bar */}
      {workloads && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#e1e6e3] bg-white px-4 py-3">
          <div className="text-xs text-[#52655e]">
            <span className="font-semibold text-[#132620]">Automatic assignment:</span>{' '}
            <span>
              Balances unassigned open tasks ({workloads.unassigned_open_tasks}) after global
              priority ranking.
            </span>
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              disabled={busy || workloads.unassigned_open_tasks === 0}
              onClick={() =>
                void runAdviserAction(
                  () => api.adviserAutoAssign('least_loaded'),
                  'Unassigned tasks assigned by least-loaded duty balance.',
                )
              }
              className="min-h-[34px] rounded-md bg-[#1a6354] px-3 text-xs font-semibold text-white hover:bg-[#144f43] disabled:opacity-50"
            >
              Auto-assign (Least-loaded)
            </button>
            <button
              type="button"
              disabled={busy || workloads.unassigned_open_tasks === 0}
              onClick={() =>
                void runAdviserAction(
                  () => api.adviserAutoAssign('round_robin'),
                  'Unassigned tasks assigned via round-robin rotation.',
                )
              }
              className="min-h-[34px] rounded-md border border-[#e1e6e3] bg-white px-3 text-xs font-semibold text-[#132620] hover:bg-[#f3f5f4] disabled:opacity-50"
            >
              Auto-assign (Round-robin)
            </button>
          </div>
        </div>
      )}

      {/* Main Work Queue Workbench */}
      <div className="overflow-hidden rounded-xl border border-[#e1e6e3] bg-white">
        {/* Filter & Search Toolbar */}
        <div className="flex flex-col justify-between gap-3 border-b border-[#e1e6e3] px-5 py-4 lg:flex-row lg:items-center">
          <div className="flex flex-wrap gap-1.5 rounded-lg bg-[#f3f5f4] p-1">
            {tabItems.map((tab) => {
              const selected = activeFilter === tab.key;
              return (
                <button
                  key={tab.key}
                  type="button"
                  onClick={() => {
                    setMobileDetailOpen(false);
                    onChangeFilter(tab.key);
                  }}
                  className={`min-h-[36px] rounded-md px-3 text-xs font-semibold transition-colors duration-150 whitespace-nowrap shrink-0 ${
                    selected
                      ? 'bg-white text-[#132620] shadow-xs'
                      : 'text-[#52655e] hover:text-[#132620]'
                  }`}
                >
                  {tab.label}
                  {typeof tab.count === 'number' ? ` (${tab.count})` : ''}
                </button>
              );
            })}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex rounded-lg border border-[#e1e6e3] bg-[#f3f5f4] p-0.5 text-xs">
              <button
                type="button"
                onClick={() => onChangeScope('all')}
                className={`min-h-[34px] rounded-md px-2.5 font-semibold ${
                  queueScope === 'all' ? 'bg-white text-[#132620] shadow-xs' : 'text-[#52655e]'
                }`}
              >
                Global queue
              </button>
              <button
                type="button"
                onClick={() => onChangeScope('mine')}
                className={`min-h-[34px] rounded-md px-2.5 font-semibold ${
                  queueScope === 'mine' ? 'bg-white text-[#132620] shadow-xs' : 'text-[#52655e]'
                }`}
              >
                My queue (+ P1)
              </button>
            </div>

            <div className="relative w-full lg:w-64">
              <Search
                className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#52655e]"
                aria-hidden="true"
              />
              <input
                type="search"
                aria-label={STRINGS.adviserPortal.searchPlaceholder}
                placeholder={STRINGS.adviserPortal.searchPlaceholder}
                value={searchQuery}
                onChange={(e) => onChangeSearch(e.target.value)}
                className="min-h-[40px] w-full rounded-lg border border-[#e1e6e3] bg-white pl-9 pr-3 text-xs text-[#132620] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1a6354]"
              />
            </div>
          </div>
        </div>

        {/* Master-Detail Split Grid */}
        <div className="grid grid-cols-1 divide-y divide-[#e1e6e3] lg:grid-cols-12 lg:divide-x lg:divide-y-0">
          {/* Left Column: Work Queue List */}
          <div className={`lg:col-span-5 ${mobileDetailOpen ? 'hidden lg:block' : 'block'}`}>
            <div className="flex items-center justify-between border-b border-[#e1e6e3] bg-[#fafbfa] px-5 py-3">
              <h2 className="text-xs font-bold text-[#132620]">
                {STRINGS.adviserPortal.queueHeading}
              </h2>
              <span className="text-[11px] text-[#52655e]">{STRINGS.adviserPortal.sortHint}</span>
            </div>

            {loading ? (
              <div className="space-y-3 p-5">
                <div className="h-16 rounded-lg bg-[#f3f5f4]" />
                <div className="h-16 rounded-lg bg-[#f3f5f4]" />
                <div className="h-16 rounded-lg bg-[#f3f5f4]" />
              </div>
            ) : visibleTasks.length === 0 ? (
              <div className="p-6 text-center">
                <p className="text-sm font-semibold text-[#132620]">
                  {searchQuery.trim()
                    ? STRINGS.adviserPortal.emptyQueueFiltered
                    : STRINGS.adviserPortal.emptyQueueTitle}
                </p>
                <p className="mt-1 text-xs text-[#52655e]">{STRINGS.demo.adviserEmptyQueue}</p>
                {(activeFilter !== 'all_open' || searchQuery.trim()) && (
                  <button
                    type="button"
                    onClick={() => {
                      onChangeSearch('');
                      onChangeFilter('all_open');
                    }}
                    className="mt-4 min-h-[38px] rounded-lg border border-[#e1e6e3] bg-white px-4 text-xs font-semibold text-[#132620] hover:bg-[#f3f5f4]"
                  >
                    {STRINGS.adviserPortal.clearFilterButton}
                  </button>
                )}
              </div>
            ) : (
              <ul className="divide-y divide-[#e1e6e3]">
                {visibleTasks.map((t) => {
                  const isSelected = selectedTask?.task_id === t.task_id && !inspectedRequestId;
                  const mood = moodLabel(t.last_checkin_mood);
                  return (
                    <li key={t.task_id}>
                      <button
                        type="button"
                        onClick={() => {
                          onSelectTask(t.task_id);
                          setMobileDetailOpen(true);
                        }}
                        className={`block w-full px-5 py-4 text-left transition-colors duration-150 ${
                          isSelected ? 'bg-[#f3f5f4]' : 'bg-white hover:bg-[#fafbfa]'
                        }`}
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                          <span className={priorityColorClass(t.priority, t.is_overdue)}>
                            {categoryLabel(t.category)}
                            {' · '}
                            {STRINGS.demo.adviserPriorityLabels[t.priority]}
                            {t.risk_level && (
                              <>
                                {' · '}
                                <span className="font-semibold">
                                  {STRINGS.adviserPortal.riskLabel}:{' '}
                                  {STRINGS.intelligence.riskLevels[t.risk_level]}
                                </span>
                              </>
                            )}
                            {t.is_overdue ? ` · ${STRINGS.demo.adviserOverdueTag}` : ''}
                          </span>
                          <span className="font-medium text-[#52655e]">
                            {STRINGS.demo.adviserStatusLabels[t.status]}
                          </span>
                        </div>

                        <p className="mt-1.5 text-sm font-semibold text-[#132620]">
                          {t.student_display_name || t.student_ref}
                        </p>
                        <p className="mt-0.5 text-xs text-[#52655e]">{t.title}</p>

                        {(t.priority_tier || (t.priority_signals && t.priority_signals.length > 0)) && (
                          <div className="mt-2 flex flex-wrap items-center gap-1.5">
                            {t.priority_tier && (
                              <span
                                className={`inline-flex items-center rounded-md border px-2 py-0.5 text-[11px] font-semibold ${priorityTierBadgeClass(t.priority_tier)}`}
                              >
                                {STRINGS.adviserPortal.priorityTiers[t.priority_tier]}
                              </span>
                            )}
                            {t.priority_signals?.map((signal) => (
                              <span
                                key={signal}
                                className="inline-flex items-center rounded-md border border-[#e1e6e3] bg-[#fafbfa] px-2 py-0.5 text-[11px] text-[#52655e]"
                              >
                                {signal}
                              </span>
                            ))}
                          </div>
                        )}

                        <div className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] text-[#52655e]">
                          <span className="font-mono-num">{t.student_ref}</span>
                          {t.sn_record_number && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="font-mono-num">{t.sn_record_number}</span>
                            </>
                          )}
                          {mood && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span>Check-in: {mood}</span>
                            </>
                          )}
                          {t.assigned_adviser_ref ? (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="font-mono-num">Owner: {t.assigned_adviser_ref}</span>
                            </>
                          ) : (
                            t.suggested_adviser_ref && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span className="font-mono-num">
                                  Suggested: {t.suggested_adviser_ref}
                                </span>
                              </>
                            )
                          )}
                          <span aria-hidden="true">·</span>
                          <span className="font-mono-num">{formatIstDateTime(t.created_at)}</span>
                        </div>
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>

          {/* Right Column: Selected Item Inspection & Actions */}
          <div className={`lg:col-span-7 ${mobileDetailOpen ? 'block' : 'hidden lg:block'}`}>
            <div className="flex items-center justify-between border-b border-[#e1e6e3] bg-[#fafbfa] px-5 py-3">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setMobileDetailOpen(false)}
                  className="inline-flex min-h-[30px] items-center gap-1 rounded-md border border-[#e1e6e3] bg-white px-2.5 text-xs font-semibold text-[#132620] lg:hidden"
                >
                  <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Queue</span>
                </button>
                <h2 className="text-xs font-bold text-[#132620]">
                  {STRINGS.adviserPortal.detailHeading}
                </h2>
              </div>
            </div>

            {!selectedTask && !requestDetail ? (
              <div className="p-8 text-center">
                <p className="text-sm text-[#52655e]">{STRINGS.demo.adviserSelectPrompt}</p>
              </div>
            ) : (
              <div className="space-y-6 p-5 sm:p-6">
                {selectedTask && (
                  <div className="space-y-4 border-b border-[#e1e6e3] pb-5">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div>
                        <p className={`text-xs ${priorityColorClass(selectedTask.priority, selectedTask.is_overdue)}`}>
                          {categoryLabel(selectedTask.category)}
                          {' · '}
                          {STRINGS.demo.adviserPriorityLabels[selectedTask.priority]}
                          {selectedTask.is_overdue ? ` · ${STRINGS.demo.adviserOverdueTag}` : ''}
                        </p>
                        <h3 className="mt-1 text-lg font-bold text-[#132620]">
                          {selectedTask.student_display_name || selectedTask.student_ref}
                        </h3>
                        <p className="mt-0.5 text-xs text-[#52655e]">
                          <span className="font-mono-num">{selectedTask.student_ref}</span>
                          {selectedTask.sn_record_number && (
                            <>
                              <span aria-hidden="true"> · </span>
                              <span className="font-mono-num">{selectedTask.sn_record_number}</span>
                            </>
                          )}
                          {selectedTask.sla_due_at && (
                            <>
                              <span aria-hidden="true"> · </span>
                              <span className="font-mono-num">
                                SLA due {formatIstDateTime(selectedTask.sla_due_at)}
                              </span>
                            </>
                          )}
                        </p>
                      </div>
                      <span className="rounded-md border border-[#e1e6e3] bg-[#fafbfa] px-2.5 py-1 text-xs font-semibold text-[#132620]">
                        {STRINGS.demo.adviserStatusLabels[selectedTask.status]}
                      </span>
                    </div>

                    {selectedTask.category === 'critical_alert' && (
                      <div
                        role="status"
                        className="rounded-lg border border-[#fecaca] bg-[#fef2f2] p-3.5"
                      >
                        <div className="flex items-start gap-2.5">
                          <AlertTriangle
                            className="mt-0.5 h-4 w-4 shrink-0 text-[#991b1b]"
                            aria-hidden="true"
                          />
                          <div>
                            <p className="text-xs font-bold text-[#991b1b]">
                              {STRINGS.adviserPortal.urgentProtocolHeading}
                            </p>
                            <p className="mt-1 text-xs leading-relaxed text-[#7f1d1d]">
                              {STRINGS.adviserPortal.urgentProtocolBody}
                            </p>
                          </div>
                        </div>
                      </div>
                    )}

                    {selectedTask.category === 'dept_followup' && (
                      <div className="rounded-lg border border-[#e1e6e3] bg-[#f8f9f8] p-3.5 text-xs leading-relaxed text-[#52655e]">
                        {STRINGS.adviserPortal.deptPrivacyNotice}
                      </div>
                    )}

                    <div>
                      <p className="text-xs font-semibold text-[#52655e]">
                        {STRINGS.demo.adviserApprovedContextLabel}
                      </p>
                      <p className="mt-1.5 rounded-lg border border-[#e1e6e3] bg-[#fafbfa] px-3.5 py-3 text-sm leading-relaxed text-[#132620]">
                        {selectedTask.approved_context}
                      </p>
                    </div>

                    {workloads && workloads.advisers.length > 0 && (
                      <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#e1e6e3] bg-[#fafbfa] px-3.5 py-2.5 text-xs">
                        <div>
                          <span className="font-semibold text-[#132620]">Assigned adviser: </span>
                          <span className="font-mono-num text-[#52655e]">
                            {selectedTask.assigned_adviser_ref ?? 'Unassigned'}
                          </span>
                          {!selectedTask.assigned_adviser_ref &&
                            selectedTask.suggested_adviser_ref && (
                              <span className="ml-2 text-[11px] text-[#1a6354]">
                                (Suggested: {selectedTask.suggested_adviser_ref})
                              </span>
                            )}
                          {selectedTask.assignment_history &&
                            selectedTask.assignment_history.length > 0 && (
                              <span className="ml-2 text-[11px] text-[#52655e]">
                                ({selectedTask.assignment_history.length} assignment record
                                {selectedTask.assignment_history.length === 1 ? '' : 's'})
                              </span>
                            )}
                        </div>
                        <div className="flex items-center gap-2">
                          <select
                            aria-label="Reassign task to adviser"
                            value={reassignTarget}
                            onChange={(e) => onChangeReassignTarget(e.target.value)}
                            className="min-h-[32px] rounded-md border border-[#d7dfdb] bg-white px-2 text-xs"
                          >
                            {workloads.advisers.map((adv) => (
                              <option key={adv.adviser_ref} value={adv.adviser_ref}>
                                {adv.display_name} ({adv.open_tasks} open)
                              </option>
                            ))}
                          </select>
                          <button
                            type="button"
                            disabled={busy || !reassignTarget}
                            onClick={() =>
                              void runAdviserAction(
                                () =>
                                  api.adviserReassignTask(selectedTask.task_id, reassignTarget),
                                `Task reassigned to ${reassignTarget} (priority & SLA preserved).`,
                              )
                            }
                            className="min-h-[32px] rounded-md border border-[#e1e6e3] bg-white px-2.5 text-xs font-semibold text-[#132620] hover:bg-[#f3f5f4] disabled:opacity-50"
                          >
                            Reassign
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                )}

                {requestDetail && (
                  <div className="space-y-4 border-b border-[#e1e6e3] pb-5">
                    <div className="flex flex-wrap items-baseline justify-between gap-2">
                      <div>
                        <h4 className="text-sm font-bold text-[#132620]">
                          {requestDetail.student.display_name} ({requestDetail.student.student_ref})
                        </h4>
                        <p className="mt-1 text-xs text-[#52655e]">
                          Request: {requestDetail.status}
                          <span aria-hidden="true"> · </span>
                          Waiting list: {requestDetail.waitlist?.status ?? 'not_joined'}
                          <span aria-hidden="true"> · </span>
                          Last check-in: {requestDetail.waitlist?.last_checkin_mood ?? 'none'}
                        </p>
                      </div>
                      <span className="font-mono-num text-xs text-[#52655e]">
                        Submitted {formatIstDateTime(requestDetail.submitted_at)}
                      </span>
                    </div>

                    <p className="text-xs text-[#52655e]">
                      Approved recipients:{' '}
                      <span className="font-medium text-[#132620]">
                        {requestDetail.consent_summary.approved_recipients.length > 0
                          ? requestDetail.consent_summary.approved_recipients.join(', ')
                          : 'None'}
                      </span>
                      <span aria-hidden="true"> · </span>
                      {STRINGS.demo.adviserWithheldCountLabel}:{' '}
                      <span className="font-mono-num font-semibold text-[#132620]">
                        {requestDetail.consent_summary.withheld_count}
                      </span>
                    </p>

                    {requestDetail.clarification && (
                      <div className="space-y-2.5 rounded-lg border border-[#e1e6e3] bg-[#fafbfa] p-3.5 text-xs">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="font-semibold text-[#132620]">
                            Student-stated intake &amp; clarification context
                          </span>
                          <span className="text-[11px] text-[#52655e]">
                            Primary: {requestDetail.clarification.primary_need}
                            {requestDetail.clarification.side_needs.length > 0
                              ? ` · Side: ${requestDetail.clarification.side_needs.map((n) => n.recipient_code).join(', ')}`
                              : ''}
                          </span>
                        </div>
                        <p className="rounded-md border border-[#e1e6e3] bg-white px-3 py-2 text-[#132620]">
                          <span className="font-semibold text-[#52655e]">Original message: </span>
                          {requestDetail.clarification.initial_message}
                        </p>
                        {requestDetail.clarification.qa.length > 0 && (
                          <ul className="space-y-1.5">
                            {requestDetail.clarification.qa.map((item) => (
                              <li
                                key={item.question_id}
                                className="rounded-md border border-[#e1e6e3] bg-white px-3 py-2"
                              >
                                <p className="font-semibold text-[#132620]">{item.question}</p>
                                <p className="mt-0.5 text-[#52655e]">
                                  {item.skipped || !item.answer ? 'Skipped by student' : item.answer}
                                </p>
                              </li>
                            ))}
                          </ul>
                        )}
                      </div>
                    )}

                    {requestDetail.availability && (
                      <div className="space-y-2.5 rounded-lg border border-[#d8e5df] bg-[#f6faf8] p-3.5 text-xs">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="font-semibold text-[#132620]">
                            Preferred appointment availability ({requestDetail.availability.timezone})
                          </span>
                          <span className="text-[11px] text-[#52655e]">
                            {requestDetail.availability.blocks.length} preferred windows
                          </span>
                        </div>
                        {requestDetail.availability.blocks.length > 0 ? (
                          <div className="flex flex-wrap gap-1.5">
                            {requestDetail.availability.blocks.map((b) => (
                              <span
                                key={`${b.day_of_week}-${b.block_code}`}
                                className="rounded-md border border-[#cfe4dc] bg-white px-2 py-0.5 text-[11px] font-medium text-[#164b3e]"
                              >
                                {STRINGS.availability.dayNames[b.day_of_week - 1]?.slice(0, 3)}{' '}
                                {STRINGS.availability.blockNames[b.block_code]} (
                                {STRINGS.availability.blockHours[b.block_code]})
                              </span>
                            ))}
                          </div>
                        ) : (
                          <p className="text-[11px] text-[#52655e]">
                            No preferred time blocks selected yet.
                          </p>
                        )}
                        {requestDetail.availability.scheduling_note && (
                          <p className="text-[11px] text-[#132620]">
                            <span className="font-semibold">Scheduling note:</span>{' '}
                            {requestDetail.availability.scheduling_note}
                          </p>
                        )}
                        {requestDetail.availability.matching_open_slots.length > 0 && (
                          <div className="space-y-1.5 border-t border-[#d8e5df] pt-2">
                            <p className="font-semibold text-[#132620]">
                              Suitable open slots matching availability
                            </p>
                            <ul className="space-y-1.5">
                              {requestDetail.availability.matching_open_slots.map((slot) => (
                                <li
                                  key={slot.id}
                                  className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-[#e1e6e3] bg-white px-2.5 py-2"
                                >
                                  <div>
                                    <span className="font-semibold text-[#132620]">
                                      {slot.counsellor_label}
                                    </span>
                                    <span className="ml-2 font-mono-num text-[11px] text-[#52655e]">
                                      {formatIstDateTime(slot.starts_at)}
                                    </span>
                                  </div>
                                  <button
                                    type="button"
                                    disabled={busy || requestDetail.waitlist?.status !== 'waiting'}
                                    onClick={() =>
                                      void runAdviserAction(
                                        () =>
                                          api.adviserOfferSlot(slot.id, {
                                            request_id: requestDetail.request_id,
                                          }),
                                        'Appointment slot offered to student for confirmation.',
                                      )
                                    }
                                    className="min-h-[32px] rounded-md bg-[#1a6354] px-3 text-[11px] font-semibold text-white hover:bg-[#144f43] disabled:opacity-50"
                                  >
                                    Offer slot
                                  </button>
                                </li>
                              ))}
                            </ul>
                          </div>
                        )}
                      </div>
                    )}

                    <div className="divide-y divide-[#e1e6e3] rounded-lg border border-[#e1e6e3]">
                      {requestDetail.approved_shares.map((s) => (
                        <div key={s.id} className="space-y-1.5 p-3.5">
                          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                            <span className="font-semibold text-[#132620]">
                              {
                                STRINGS.home.recipientLabels[
                                  s.recipient_code as keyof typeof STRINGS.home.recipientLabels
                                ]
                              }
                            </span>
                            <span className="font-mono-num text-[#52655e]">
                              {s.status}
                              {s.sn_number ? ` · ${s.sn_number}` : ''}
                            </span>
                          </div>
                          {s.approved_text && (
                            <p className="text-sm leading-relaxed text-[#132620]">
                              {s.approved_text}
                            </p>
                          )}
                          {s.decline_reason && (
                            <p className="text-xs text-[#92400e]">
                              Office decline reason: {s.decline_reason}
                            </p>
                          )}
                          {s.clarification_note && (
                            <p className="text-xs text-[#1a6354]">
                              Clarification requested: {s.clarification_note}
                            </p>
                          )}
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {requestDetail && (
                  <section
                    aria-labelledby="adviser-smart-actions-heading"
                    className="space-y-3 rounded-lg border border-[#d8e5df] bg-[#f7faf8] p-4"
                  >
                    <div className="space-y-1">
                      <h4
                        id="adviser-smart-actions-heading"
                        className="text-sm font-bold text-[#132620]"
                      >
                        {STRINGS.adviserPortal.smartActionsHeading}
                      </h4>
                      <p className="text-xs leading-relaxed text-[#52655e]">
                        {STRINGS.adviserPortal.smartActionsNotice}
                      </p>
                    </div>
                    <ul className="space-y-2 text-xs leading-relaxed text-[#52655e]">
                      <li>
                        {joinWaitlistAvailable
                          ? STRINGS.adviserPortal.joinWaitlistSuggestion
                          : STRINGS.adviserPortal.noJoinWaitlistSuggestion}
                      </li>
                      <li>
                        {notifyAdviserActive
                          ? `${STRINGS.adviserPortal.notifyAdviserSuggestion} (${activeTaskCount})`
                          : STRINGS.adviserPortal.noNotifyAdviserSuggestion}
                      </li>
                      <li>
                        {prioritizeSlotRecommended
                          ? requestDetail?.smart_actions?.prioritize_slot?.basis === 'risk_assessment'
                            ? STRINGS.adviserPortal.prioritizeRiskSuggestion
                            : STRINGS.adviserPortal.prioritizeSlotSuggestion
                          : STRINGS.adviserPortal.noPrioritizeSlotSuggestion}
                      </li>
                    </ul>

                    <div className="space-y-2 border-t border-[#d8e5df] pt-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <label
                          htmlFor="adviser-support-resource"
                          className="text-xs font-semibold text-[#132620]"
                        >
                          {STRINGS.adviserPortal.offerResourceLabel}
                        </label>
                        <button
                          type="button"
                          disabled={loadingSupportItems || busy}
                          onClick={() => void onReloadSupportItems()}
                          className="inline-flex min-h-[34px] items-center gap-1.5 rounded-md border border-[#d8e5df] bg-white px-2.5 text-xs font-medium text-[#1a6354] disabled:opacity-60"
                        >
                          <RefreshCw
                            className={`h-3.5 w-3.5 ${loadingSupportItems ? 'animate-spin' : ''}`}
                            aria-hidden="true"
                          />
                          {STRINGS.adviserPortal.refreshResourcesButton}
                        </button>
                      </div>
                      {supportItemError && (
                        <p role="alert" className="text-xs text-[#991b1b]">
                          {STRINGS.adviserPortal.resourceLoadFailed}
                        </p>
                      )}
                      {supportItems.length > 0 ? (
                        <div className="flex flex-col gap-2 sm:flex-row">
                          <select
                            id="adviser-support-resource"
                            value={selectedSupportItemId}
                            onChange={(event) => onSelectSupportItem(event.target.value)}
                            disabled={loadingSupportItems || busy}
                            className="min-h-[40px] flex-1 rounded-lg border border-[#e1e6e3] bg-white px-3 text-xs text-[#132620]"
                          >
                            {supportItems.map((item) => (
                              <option key={item.id} value={item.id}>
                                {item.title} ({item.category})
                              </option>
                            ))}
                          </select>
                          <button
                            type="button"
                            disabled={
                              busy ||
                              loadingSupportItems ||
                              !selectedSupportItemId ||
                              !offerResourcesAvailable
                            }
                            onClick={() =>
                              void runAdviserAction(
                                () =>
                                  api.adviserOfferResource(
                                    requestDetail.request_id,
                                    selectedSupportItemId,
                                  ),
                                STRINGS.adviserPortal.resourceOfferDone,
                              )
                            }
                            className="min-h-[40px] shrink-0 rounded-lg bg-[#1a6354] px-4 text-xs font-semibold text-white hover:bg-[#144f43] disabled:opacity-60"
                          >
                            {STRINGS.adviserPortal.offerResourceButton}
                          </button>
                        </div>
                      ) : (
                        !supportItemError && (
                          <p className="text-xs text-[#52655e]">
                            {STRINGS.adviserPortal.noResourcesAvailable}
                          </p>
                        )
                      )}
                    </div>
                  </section>
                )}

                {/* Adviser Actions Form */}
                <div className="space-y-4">
                  <label className="inline-flex items-center gap-2 text-xs font-medium text-[#132620]">
                    <input
                      type="checkbox"
                      checked={Boolean(highPriorityToggle)}
                      onChange={(e) => onChangeHighPriority(e.target.checked)}
                      className="h-4 w-4 rounded border-[#e1e6e3] text-[#1a6354]"
                    />
                    <span>{STRINGS.demo.adviserHighPriorityToggle}</span>
                  </label>

                  <div>
                    <label
                      htmlFor="adviser-portal-note"
                      className="block text-xs font-semibold text-[#132620]"
                    >
                      {STRINGS.demo.adviserInternalNoteLabel}
                    </label>
                    <textarea
                      id="adviser-portal-note"
                      rows={3}
                      value={internalNotesInput}
                      onChange={(e) => onChangeInternalNotes(e.target.value)}
                      placeholder={STRINGS.demo.adviserInternalNotePlaceholder}
                      className="mt-1.5 w-full rounded-lg border border-[#e1e6e3] bg-white px-3.5 py-2.5 text-sm text-[#132620] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1a6354]"
                    />
                  </div>

                  {requestDetail && (
                    <div className="space-y-3 border-t border-[#e1e6e3] pt-4">
                      <div className="flex flex-wrap gap-2.5">
                        {canApproveWaitlist ? (
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() =>
                              void runAdviserAction(
                                () =>
                                  api.adviserApproveWaitlist(requestDetail.request_id, {
                                    priority: highPriorityToggle ? 'high' : 'standard',
                                    internalNotes: internalNotesInput,
                                  }),
                                STRINGS.demo.adviserActionDone,
                              )
                            }
                            className="min-h-[42px] rounded-lg bg-[#1a6354] px-4 py-2 text-xs font-semibold text-white transition-colors duration-150 hover:bg-[#144f43] disabled:opacity-60 whitespace-nowrap"
                          >
                            {STRINGS.demo.adviserApproveWaitlistBtn}
                          </button>
                        ) : canSetPriority ? (
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() =>
                              void runAdviserAction(
                                () =>
                                  api.adviserSetPriority(
                                    requestDetail.request_id,
                                    highPriorityToggle ? 'high' : 'standard',
                                    internalNotesInput,
                                  ),
                                STRINGS.demo.adviserActionDone,
                              )
                            }
                            className="min-h-[42px] rounded-lg bg-[#1a6354] px-4 py-2 text-xs font-semibold text-white transition-colors duration-150 hover:bg-[#144f43] disabled:opacity-60 whitespace-nowrap"
                          >
                            {STRINGS.adviserPortal.savePriorityButton}
                          </button>
                        ) : null}
                      </div>

                      {canApproveWaitlist && (
                        <div className="space-y-2 pt-1">
                          <label
                            htmlFor="adviser-portal-clarification"
                            className="block text-xs font-medium text-[#52655e]"
                          >
                            {STRINGS.demo.adviserClarificationLabel}
                          </label>
                          <div className="flex flex-col gap-2 sm:flex-row">
                            <input
                              id="adviser-portal-clarification"
                              type="text"
                              value={clarificationInput}
                              onChange={(e) => onChangeClarification(e.target.value)}
                              placeholder={STRINGS.demo.adviserClarificationPlaceholder}
                              className="min-h-[40px] flex-1 rounded-lg border border-[#e1e6e3] bg-white px-3 text-xs text-[#132620]"
                            />
                            <button
                              type="button"
                              disabled={busy || clarificationInput.trim().length < 5}
                              onClick={() =>
                                void runAdviserAction(async () => {
                                  await api.adviserRequestClarification(
                                    requestDetail.request_id,
                                    clarificationInput.trim(),
                                    internalNotesInput,
                                  );
                                  onChangeClarification('');
                                }, STRINGS.demo.adviserActionDone)
                              }
                              className="min-h-[40px] shrink-0 rounded-lg border border-[#e1e6e3] bg-white px-4 text-xs font-semibold text-[#132620] hover:bg-[#f3f5f4] disabled:opacity-50 whitespace-nowrap"
                            >
                              {STRINGS.demo.adviserRequestClarificationBtn}
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  )}

                  {selectedTask && selectedTask.category !== 'waitlist_review' && (
                    <div className="space-y-3 border-t border-[#e1e6e3] pt-4">
                      {selectedTask.category === 'dept_followup' && (
                        <div>
                          <label
                            htmlFor="adviser-portal-dept-target"
                            className="block text-xs font-medium text-[#52655e]"
                          >
                            {STRINGS.demo.adviserReassignDeptLabel}
                          </label>
                          <div className="mt-1.5 flex flex-col gap-2 sm:flex-row">
                            <input
                              id="adviser-portal-dept-target"
                              type="text"
                              value={deptTargetInput}
                              onChange={(e) => onChangeDeptTarget(e.target.value)}
                              className="min-h-[40px] flex-1 rounded-lg border border-[#e1e6e3] bg-white px-3 text-xs text-[#132620]"
                            />
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() =>
                                void runAdviserAction(
                                  () =>
                                    api.adviserUpdateTask(selectedTask.task_id, {
                                      status: 'in_progress',
                                      priority: highPriorityToggle ? 'high' : undefined,
                                      internal_notes: internalNotesInput,
                                      department_action: 'reassign',
                                      target_department:
                                        deptTargetInput.trim() || 'Academic office',
                                    }),
                                  STRINGS.demo.adviserActionDone,
                                )
                              }
                              className="min-h-[40px] shrink-0 rounded-lg border border-[#e1e6e3] bg-white px-4 text-xs font-semibold text-[#132620] hover:bg-[#f3f5f4] whitespace-nowrap"
                            >
                              {STRINGS.demo.adviserReassignDeptBtn}
                            </button>
                          </div>
                        </div>
                      )}

                      <div className="flex flex-wrap gap-2.5">
                        {selectedTask.category === 'critical_alert' &&
                          selectedTask.status === 'open' && (
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() =>
                                void runAdviserAction(
                                  () =>
                                    api.adviserUpdateTask(selectedTask.task_id, {
                                      status: 'in_progress',
                                      internal_notes: internalNotesInput,
                                    }),
                                  STRINGS.demo.adviserActionDone,
                                )
                              }
                              className="min-h-[42px] rounded-lg bg-[#991b1b] px-4 py-2 text-xs font-semibold text-white hover:bg-[#7f1d1d] whitespace-nowrap"
                            >
                              {STRINGS.demo.adviserAcknowledgeP1Btn}
                            </button>
                          )}

                        {selectedTask.status !== 'resolved' && (
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() =>
                              void runAdviserAction(
                                () =>
                                  api.adviserUpdateTask(selectedTask.task_id, {
                                    status: 'in_progress',
                                    priority:
                                      selectedTask.priority === 'critical_p1'
                                        ? 'critical_p1'
                                        : highPriorityToggle
                                          ? 'high'
                                          : 'standard',
                                    internal_notes: internalNotesInput,
                                  }),
                                STRINGS.demo.adviserActionDone,
                              )
                            }
                            className="min-h-[42px] rounded-lg border border-[#e1e6e3] bg-white px-4 py-2 text-xs font-semibold text-[#132620] hover:bg-[#f3f5f4] whitespace-nowrap"
                          >
                            {STRINGS.adviserPortal.saveFollowupNoteButton}
                          </button>
                        )}

                        {selectedTask.status !== 'resolved' && (
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() =>
                              void runAdviserAction(
                                () =>
                                  api.adviserUpdateTask(selectedTask.task_id, {
                                    status: 'resolved',
                                    priority:
                                      selectedTask.priority === 'critical_p1'
                                        ? 'critical_p1'
                                        : highPriorityToggle
                                          ? 'high'
                                          : 'standard',
                                    internal_notes: internalNotesInput,
                                  }),
                                STRINGS.demo.adviserActionDone,
                              )
                            }
                            className="min-h-[42px] rounded-lg bg-[#1a6354] px-4 py-2 text-xs font-semibold text-white hover:bg-[#144f43] whitespace-nowrap"
                          >
                            {STRINGS.adviserPortal.markResolvedButton}
                          </button>
                        )}
                      </div>
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Student-Approved Requests Ledger */}
      <div className="overflow-hidden rounded-xl border border-[#e1e6e3] bg-white">
        <div className="border-b border-[#e1e6e3] px-5 py-4">
          <h2 className="text-sm font-bold text-[#132620]">
            {STRINGS.adviserPortal.requestsHeading}
          </h2>
          <p className="mt-1 text-xs text-[#52655e]">{STRINGS.adviserPortal.requestsSubheading}</p>
        </div>

        {!queueData || queueData.requests.length === 0 ? (
          <p className="p-5 text-xs text-[#52655e]">{STRINGS.adviserPortal.noRequestsBody}</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-[#e1e6e3] bg-[#fafbfa] text-[#52655e]">
                  <th className="px-4 py-3 font-semibold">
                    {STRINGS.adviserPortal.tableCols.student}
                  </th>
                  <th className="px-4 py-3 font-semibold">
                    {STRINGS.adviserPortal.tableCols.requestStatus}
                  </th>
                  <th className="px-4 py-3 font-semibold">
                    {STRINGS.adviserPortal.tableCols.risk}
                  </th>
                  <th className="px-4 py-3 font-semibold">
                    {STRINGS.adviserPortal.tableCols.waitlistStatus}
                  </th>
                  <th className="px-4 py-3 font-semibold">
                    {STRINGS.adviserPortal.tableCols.priority}
                  </th>
                  <th className="px-4 py-3 font-semibold">
                    {STRINGS.adviserPortal.tableCols.lastCheckin}
                  </th>
                  <th className="px-4 py-3 font-semibold">
                    {STRINGS.adviserPortal.tableCols.submitted}
                  </th>
                  <th className="px-4 py-3 text-right font-semibold">
                    {STRINGS.adviserPortal.tableCols.action}
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#e1e6e3]">
                {queueData.requests.map((r) => (
                  <tr key={r.request_id} className="hover:bg-[#fafbfa]">
                    <td className="px-4 py-3">
                      <p className="font-semibold text-[#132620]">{r.display_name}</p>
                      <p className="font-mono-num text-[11px] text-[#52655e]">
                        {r.student_ref}
                        {r.sn_number ? ` · ${r.sn_number}` : ''}
                      </p>
                    </td>
                    <td className="px-4 py-3 text-[#132620]">{r.status}</td>
                    <td className="px-4 py-3 font-semibold text-[#52655e]">
                      {STRINGS.intelligence.riskLevels[r.risk_level]}
                    </td>
                    <td className="px-4 py-3 text-[#132620]">{r.waitlist_status}</td>
                    <td className="px-4 py-3">
                      <span
                        className={
                          r.priority === 'high' ? 'font-semibold text-[#92400e]' : 'text-[#52655e]'
                        }
                      >
                        {STRINGS.demo.adviserPriorityLabels[r.priority]}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-[#52655e]">
                      {moodLabel(r.last_checkin_mood) ?? '—'}
                    </td>
                    <td className="font-mono-num px-4 py-3 text-[#52655e]">
                      {formatIstDateTime(r.submitted_at)}
                    </td>
                    <td className="px-4 py-3 text-right">
                      <button
                        type="button"
                        onClick={() => {
                          onInspectRequest(r.request_id);
                          setMobileDetailOpen(true);
                          window.scrollTo({ top: 0, behavior: 'smooth' });
                        }}
                        className="min-h-[34px] rounded-md border border-[#e1e6e3] bg-white px-3 text-xs font-semibold text-[#132620] hover:bg-[#f3f5f4] whitespace-nowrap"
                      >
                        {STRINGS.adviserPortal.selectRequestRowAction}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
