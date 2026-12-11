import { useCallback, useEffect, useState } from 'react';
import { api, getDemoKey, setDemoKey } from '../lib/api';
import { formatIstDateTime } from '../lib/time';
import { STRINGS } from '../strings/en';
import type {
  AdviserQueueResponse,
  AdviserRequestDetail,
  AuditLogEntry,
  DemoStateResponse,
} from '../types';

interface DemoConsolePageProps {
  onStateMutated: () => Promise<void>;
}

type QueueTab =
  | 'all_open'
  | 'critical_alerts'
  | 'awaiting_waitlist'
  | 'worse_checkins'
  | 'dept_followups'
  | 'all';

export default function DemoConsolePage({ onStateMutated }: DemoConsolePageProps) {
  const [state, setState] = useState<DemoStateResponse | null>(null);
  const [audit, setAudit] = useState<{ valid: boolean; entries: AuditLogEntry[] }>({
    valid: true,
    entries: [],
  });
  const [queueData, setQueueData] = useState<AdviserQueueResponse | null>(null);
  const [activeTab, setActiveTab] = useState<QueueTab>('all_open');
  const [selectedTaskId, setSelectedTaskId] = useState<string | null>(null);
  const [fetchedDetail, setFetchedDetail] = useState<{
    requestId: string;
    detail: AdviserRequestDetail;
  } | null>(null);
  const [draftNoteByTaskId, setDraftNoteByTaskId] = useState<Record<string, string>>({});
  const [priorityByTaskId, setPriorityByTaskId] = useState<Record<string, boolean>>({});
  const [clarificationInput, setClarificationInput] = useState('');
  const [deptTargetInput, setDeptTargetInput] = useState('Academic office');

  const [demoKeyInput, setDemoKeyInput] = useState<string>(() => getDemoKey());
  const [shareId, setShareId] = useState('');
  const [declineReason, setDeclineReason] = useState('');
  const [notice, setNotice] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const loadDemo = useCallback(
    async (tabOverride?: QueueTab) => {
      const tab = tabOverride ?? activeTab;
      try {
        const [s, a, q] = await Promise.all([
          api.demoState(),
          api.demoAudit(),
          api.demoAdviserQueue(tab),
        ]);
        setState(s);
        setAudit({ valid: a.valid, entries: a.entries });
        setQueueData(q);
        setErrorMsg(null);
      } catch (err) {
        setErrorMsg((err as Error).message);
      }
    },
    [activeTab],
  );

  useEffect(() => {
    let active = true;
    Promise.all([api.demoState(), api.demoAudit(), api.demoAdviserQueue(activeTab)])
      .then(([s, a, q]) => {
        if (!active) return;
        setState(s);
        setAudit({ valid: a.valid, entries: a.entries });
        setQueueData(q);
        setErrorMsg(null);
      })
      .catch((err) => {
        if (active) setErrorMsg((err as Error).message);
      });
    return () => {
      active = false;
    };
  }, [activeTab]);

  const selectedTask =
    queueData?.tasks.find((t) => t.task_id === selectedTaskId) ?? queueData?.tasks[0] ?? null;

  const selectedRequestId = selectedTask?.request_id ?? null;
  const selectedTaskUpdatedAt = selectedTask?.updated_at ?? null;

  useEffect(() => {
    if (!selectedRequestId) return undefined;
    let active = true;
    api
      .demoAdviserRequestDetail(selectedRequestId)
      .then((detail) => {
        if (active) {
          setFetchedDetail({ requestId: selectedRequestId, detail });
        }
      })
      .catch(() => {
        if (active) setFetchedDetail(null);
      });
    return () => {
      active = false;
    };
  }, [selectedRequestId, selectedTaskUpdatedAt]);

  const requestDetail =
    selectedRequestId && fetchedDetail?.requestId === selectedRequestId
      ? fetchedDetail.detail
      : null;

  const internalNotesInput = selectedTask
    ? (draftNoteByTaskId[selectedTask.task_id] ?? selectedTask.internal_notes ?? '')
    : '';
  const highPriorityToggle = selectedTask
    ? (priorityByTaskId[selectedTask.task_id] ?? selectedTask.priority === 'high')
    : false;

  const runAction = async (fn: () => Promise<unknown>, successNote?: string) => {
    setErrorMsg(null);
    setNotice(null);
    try {
      await fn();
      await loadDemo();
      await onStateMutated();
      if (successNote) setNotice(successNote);
    } catch (err) {
      setErrorMsg((err as Error).message);
    }
  };

  const tabItems: Array<{ key: QueueTab; label: string; count?: number }> = [
    {
      key: 'all_open',
      label: STRINGS.demo.adviserTabs.all_open,
      count: queueData?.counts.all_open,
    },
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
    {
      key: 'all',
      label: STRINGS.demo.adviserTabs.all,
    },
  ];

  return (
    <section aria-labelledby="demo-heading" className="mx-auto max-w-5xl space-y-6">
      <div className="flex flex-col justify-between gap-4 border-b border-[#e1e6e3] pb-5 sm:flex-row sm:items-end">
        <div>
          <h1 id="demo-heading" className="text-2xl font-bold tracking-tight text-[#132620]">
            {STRINGS.demo.heading}
          </h1>
          <p className="mt-1.5 text-sm text-[#52655e]">{STRINGS.demo.subheading}</p>
        </div>
        <button
          type="button"
          onClick={() => void runAction(() => api.demoReset(), STRINGS.demo.resetSuccess)}
          className="min-h-[44px] shrink-0 self-start rounded-lg bg-[#991b1b] px-4 py-2 text-sm font-semibold text-white transition-colors duration-150 hover:bg-[#7f1d1d] whitespace-nowrap focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#991b1b]"
        >
          {STRINGS.demo.resetButton}
        </button>
      </div>

      {/* Optional Demo Key input */}
      <div className="rounded-xl border border-[#e1e6e3] bg-white p-5">
        <label htmlFor="demo-key-input" className="block text-xs font-semibold text-[#132620]">
          {STRINGS.demo.keyLabel}
        </label>
        <div className="mt-2 flex flex-wrap gap-2.5">
          <input
            id="demo-key-input"
            type="password"
            value={demoKeyInput}
            placeholder={STRINGS.demo.keyPlaceholder}
            onChange={(e) => {
              setDemoKeyInput(e.target.value);
              setDemoKey(e.target.value);
            }}
            className="min-h-[40px] flex-1 rounded-lg border border-[#e1e6e3] bg-white px-3 text-sm text-[#132620] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1a6354]"
          />
          <button
            type="button"
            onClick={() => void loadDemo()}
            className="min-h-[40px] rounded-lg border border-[#e1e6e3] bg-white px-4 text-xs font-semibold text-[#132620] transition-colors duration-150 hover:bg-[#f3f5f4] whitespace-nowrap focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1a6354]"
          >
            {STRINGS.demo.manualTickButton}
          </button>
        </div>
      </div>

      {notice && (
        <p
          role="status"
          className="rounded-lg bg-[#f3f5f4] px-4 py-3 text-sm font-medium text-[#132620]"
        >
          {notice}
        </p>
      )}
      {errorMsg && (
        <p
          role="alert"
          className="rounded-lg border border-[#fecaca] bg-[#fef2f2] px-4 py-3 text-sm text-[#991b1b]"
        >
          {errorMsg}
        </p>
      )}

      {state && (
        <>
          {/* Adviser Work Queue Simulator (ServiceNow x_mw.adviser) */}
          <div className="rounded-xl border border-[#e1e6e3] bg-white p-6">
            <div className="border-b border-[#e1e6e3] pb-4">
              <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-start">
                <div>
                  <h2 className="text-sm font-bold text-[#132620]">
                    {STRINGS.demo.adviserQueueHeading}
                  </h2>
                  <p className="mt-1 text-xs leading-relaxed text-[#52655e]">
                    {STRINGS.demo.adviserQueueSubheading}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    void runAction(
                      () => api.demoAdviserSeedSamples(),
                      STRINGS.demo.adviserSeedSamplesDone,
                    )
                  }
                  className="min-h-[36px] shrink-0 self-start rounded-lg border border-[#e1e6e3] bg-[#fafbfa] px-3 py-1.5 text-xs font-semibold text-[#132620] transition-colors duration-150 hover:bg-[#f3f5f4] whitespace-nowrap focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1a6354]"
                >
                  {STRINGS.demo.adviserSeedSamplesBtn}
                </button>
              </div>

              <div className="mt-4 flex flex-wrap gap-2" role="tablist">
                {tabItems.map((tab) => {
                  const isActive = activeTab === tab.key;
                  return (
                    <button
                      key={tab.key}
                      type="button"
                      role="tab"
                      aria-selected={isActive}
                      onClick={() => setActiveTab(tab.key)}
                      className={`min-h-[36px] rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors duration-150 whitespace-nowrap focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1a6354] ${
                        isActive
                          ? 'bg-[#1a6354] text-white'
                          : 'border border-[#e1e6e3] bg-white text-[#132620] hover:bg-[#f3f5f4]'
                      }`}
                    >
                      {tab.label}
                      {typeof tab.count === 'number' ? ` (${tab.count})` : ''}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="mt-5 grid grid-cols-1 gap-5 lg:grid-cols-12">
              {/* Left pane: Queue tasks */}
              <div className="space-y-2.5 lg:col-span-5">
                {!queueData || queueData.tasks.length === 0 ? (
                  <div className="space-y-3 rounded-lg border border-[#e1e6e3] bg-[#fafbfa] px-4 py-5 text-xs text-[#52655e]">
                    <p>{STRINGS.demo.adviserEmptyQueue}</p>
                    <button
                      type="button"
                      onClick={() =>
                        void runAction(
                          () => api.demoAdviserSeedSamples(),
                          STRINGS.demo.adviserSeedSamplesDone,
                        )
                      }
                      className="min-h-[36px] rounded-lg bg-[#1a6354] px-3 py-1.5 text-xs font-semibold text-white transition-colors duration-150 hover:bg-[#144f43]"
                    >
                      {STRINGS.demo.adviserSeedSamplesBtn}
                    </button>
                  </div>
                ) : (
                  queueData.tasks.map((task) => {
                    const isSelected = selectedTask?.task_id === task.task_id;
                    const isCritical = task.priority === 'critical_p1';
                    return (
                      <button
                        key={task.task_id}
                        type="button"
                        onClick={() => setSelectedTaskId(task.task_id)}
                        className={`w-full rounded-lg border p-3.5 text-left transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1a6354] ${
                          isSelected
                            ? 'border-[#1a6354] bg-[#f3f5f4]'
                            : isCritical
                              ? 'border-[#fecaca] bg-[#fef2f2] hover:bg-[#fee2e2]'
                              : 'border-[#e1e6e3] bg-white hover:bg-[#fafbfa]'
                        }`}
                      >
                        <div className="flex flex-wrap items-center justify-between gap-1.5">
                          <span className="font-mono-num text-xs font-semibold text-[#132620]">
                            {task.student_ref} · {task.task_id}
                          </span>
                          <span
                            className={`text-xs font-semibold ${
                              isCritical || task.is_overdue ? 'text-[#991b1b]' : 'text-[#52655e]'
                            }`}
                          >
                            {STRINGS.demo.adviserPriorityLabels[task.priority]}
                            {task.is_overdue ? ` · ${STRINGS.demo.adviserOverdueTag}` : ''}
                          </span>
                        </div>
                        <p className="mt-1 text-xs font-bold text-[#132620]">{task.title}</p>
                        <div className="mt-1.5 flex flex-wrap items-center justify-between gap-2 text-xs text-[#52655e]">
                          <span>{STRINGS.demo.adviserTaskCategories[task.category]}</span>
                          <span className="font-mono-num">
                            {STRINGS.demo.adviserStatusLabels[task.status]}
                          </span>
                        </div>
                      </button>
                    );
                  })
                )}
              </div>

              {/* Right pane: Inspector & Actions */}
              <div className="rounded-lg border border-[#e1e6e3] bg-[#fafbfa] p-5 lg:col-span-7">
                {!selectedTask ? (
                  <p className="text-xs text-[#52655e]">{STRINGS.demo.adviserSelectPrompt}</p>
                ) : (
                  <div className="space-y-4">
                    <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-[#e1e6e3] pb-3">
                      <div>
                        <p className="font-mono-num text-xs text-[#52655e]">
                          {selectedTask.task_id} ·{' '}
                          {STRINGS.demo.adviserTaskCategories[selectedTask.category]}
                          {selectedTask.sn_record_number
                            ? ` · ${selectedTask.sn_record_number}`
                            : ''}
                        </p>
                        <h3 className="mt-1 text-sm font-bold text-[#132620]">
                          {selectedTask.title}
                        </h3>
                      </div>
                      <span
                        className={`font-mono-num text-xs font-semibold ${
                          selectedTask.priority === 'critical_p1'
                            ? 'text-[#991b1b]'
                            : 'text-[#1a6354]'
                        }`}
                      >
                        {STRINGS.demo.adviserStatusLabels[selectedTask.status]}
                      </span>
                    </div>

                    <dl className="grid grid-cols-2 gap-3 text-xs sm:grid-cols-3">
                      <div>
                        <dt className="text-[#52655e]">Student</dt>
                        <dd className="mt-0.5 font-mono-num font-semibold text-[#132620]">
                          {selectedTask.student_ref}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-[#52655e]">Waitlist status</dt>
                        <dd className="mt-0.5 font-mono-num font-semibold text-[#132620]">
                          {selectedTask.waitlist_status}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-[#52655e]">Last check-in</dt>
                        <dd className="mt-0.5 font-mono-num font-semibold text-[#132620]">
                          {selectedTask.last_checkin_mood || '—'}
                        </dd>
                      </div>
                    </dl>

                    <div>
                      <p className="text-xs font-semibold text-[#132620]">
                        {STRINGS.demo.adviserApprovedContextLabel}
                      </p>
                      <p className="mt-1 rounded-lg border border-[#e1e6e3] bg-white px-3 py-2.5 text-xs leading-relaxed text-[#52655e]">
                        {selectedTask.approved_context}
                      </p>
                    </div>

                    {requestDetail && (
                      <div className="space-y-2 rounded-lg border border-[#e1e6e3] bg-white p-3.5 text-xs">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="font-semibold text-[#132620]">
                            Approved shares ({requestDetail.approved_shares.length})
                          </span>
                          <span className="font-mono-num text-[#52655e]">
                            {STRINGS.demo.adviserWithheldCountLabel}:{' '}
                            {requestDetail.consent_summary.withheld_count}
                          </span>
                        </div>
                        <ul className="divide-y divide-[#e1e6e3]">
                          {requestDetail.approved_shares.map((s) => (
                            <li key={s.id} className="py-2">
                              <div className="flex items-baseline justify-between gap-2">
                                <span className="font-semibold text-[#132620]">
                                  {s.recipient_code}
                                </span>
                                <span className="font-mono-num text-[#52655e]">
                                  {s.status}
                                  {s.sn_number ? ` · ${s.sn_number}` : ''}
                                </span>
                              </div>
                              {s.approved_text && (
                                <p className="mt-1 text-[#52655e]">{s.approved_text}</p>
                              )}
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}

                    {/* Internal Adviser Note */}
                    <div>
                      <label
                        htmlFor="adviser-internal-note"
                        className="block text-xs font-semibold text-[#132620]"
                      >
                        {STRINGS.demo.adviserInternalNoteLabel}
                      </label>
                      <textarea
                        id="adviser-internal-note"
                        rows={2}
                        value={internalNotesInput}
                        placeholder={STRINGS.demo.adviserInternalNotePlaceholder}
                        onChange={(e) => {
                          const next = e.target.value;
                          setDraftNoteByTaskId((prev) => ({
                            ...prev,
                            [selectedTask.task_id]: next,
                          }));
                        }}
                        className="mt-1 w-full rounded-lg border border-[#e1e6e3] bg-white p-2.5 text-xs text-[#132620] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1a6354]"
                      />
                    </div>

                    {/* Waitlist Approval & Clarification actions */}
                    {selectedTask.request_id &&
                      selectedTask.category === 'waitlist_review' &&
                      selectedTask.status !== 'resolved' && (
                        <div className="space-y-3 border-t border-[#e1e6e3] pt-3">
                          <label className="inline-flex items-center gap-2 text-xs font-medium text-[#132620]">
                            <input
                              type="checkbox"
                              checked={highPriorityToggle}
                              onChange={(e) => {
                                const checked = e.target.checked;
                                setPriorityByTaskId((prev) => ({
                                  ...prev,
                                  [selectedTask.task_id]: checked,
                                }));
                              }}
                              className="h-4 w-4 accent-[#1a6354]"
                            />
                            <span>{STRINGS.demo.adviserHighPriorityToggle}</span>
                          </label>

                          <div className="flex flex-wrap gap-2">
                            <button
                              type="button"
                              onClick={() =>
                                void runAction(
                                  () =>
                                    api.demoAdviserApproveWaitlist(selectedTask.request_id!, {
                                      priority: highPriorityToggle ? 'high' : 'standard',
                                      internalNotes: internalNotesInput,
                                    }),
                                  STRINGS.demo.adviserActionDone,
                                )
                              }
                              className="min-h-[38px] rounded-lg bg-[#1a6354] px-3.5 py-1.5 text-xs font-semibold text-white transition-colors duration-150 hover:bg-[#144f43]"
                            >
                              {STRINGS.demo.adviserApproveWaitlistBtn}
                            </button>
                          </div>

                          <div className="space-y-2 border-t border-[#e1e6e3] pt-3">
                            <label
                              htmlFor="adviser-clarification-input"
                              className="block text-xs font-semibold text-[#132620]"
                            >
                              {STRINGS.demo.adviserClarificationLabel}
                            </label>
                            <div className="flex flex-wrap gap-2">
                              <input
                                id="adviser-clarification-input"
                                value={clarificationInput}
                                placeholder={STRINGS.demo.adviserClarificationPlaceholder}
                                onChange={(e) => setClarificationInput(e.target.value)}
                                className="min-h-[38px] flex-1 rounded-lg border border-[#e1e6e3] bg-white px-3 text-xs text-[#132620] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1a6354]"
                              />
                              <button
                                type="button"
                                disabled={clarificationInput.trim().length < 5}
                                onClick={() =>
                                  void runAction(async () => {
                                    await api.demoAdviserRequestClarification(
                                      selectedTask.request_id!,
                                      clarificationInput.trim(),
                                      internalNotesInput,
                                    );
                                    setClarificationInput('');
                                  }, STRINGS.demo.adviserActionDone)
                                }
                                className="min-h-[38px] rounded-lg border border-[#e1e6e3] bg-white px-3.5 text-xs font-semibold text-[#132620] transition-colors duration-150 hover:bg-[#f3f5f4] disabled:opacity-50"
                              >
                                {STRINGS.demo.adviserRequestClarificationBtn}
                              </button>
                            </div>
                          </div>
                        </div>
                      )}

                    {/* Task lifecycle actions */}
                    {selectedTask.status !== 'resolved' && (
                      <div className="space-y-3 border-t border-[#e1e6e3] pt-3">
                        {selectedTask.category === 'dept_followup' && (
                          <div className="flex flex-wrap items-end gap-2">
                            <div className="flex-1">
                              <label
                                htmlFor="adviser-dept-target"
                                className="block text-xs font-semibold text-[#132620]"
                              >
                                {STRINGS.demo.adviserReassignDeptLabel}
                              </label>
                              <input
                                id="adviser-dept-target"
                                value={deptTargetInput}
                                onChange={(e) => setDeptTargetInput(e.target.value)}
                                className="mt-1 min-h-[38px] w-full rounded-lg border border-[#e1e6e3] bg-white px-3 text-xs text-[#132620]"
                              />
                            </div>
                            <button
                              type="button"
                              onClick={() =>
                                void runAction(
                                  () =>
                                    api.demoAdviserTaskUpdate(selectedTask.task_id, {
                                      status: 'in_progress',
                                      department_action: 'reassign',
                                      target_department:
                                        deptTargetInput.trim() || 'Academic office',
                                      internal_notes: internalNotesInput,
                                    }),
                                  STRINGS.demo.adviserActionDone,
                                )
                              }
                              className="min-h-[38px] rounded-lg border border-[#e1e6e3] bg-white px-3.5 text-xs font-semibold text-[#132620] transition-colors duration-150 hover:bg-[#f3f5f4]"
                            >
                              {STRINGS.demo.adviserReassignDeptBtn}
                            </button>
                          </div>
                        )}

                        <div className="flex flex-wrap gap-2">
                          {selectedTask.category === 'critical_alert' &&
                            selectedTask.status === 'open' && (
                              <button
                                type="button"
                                onClick={() =>
                                  void runAction(
                                    () =>
                                      api.demoAdviserTaskUpdate(selectedTask.task_id, {
                                        status: 'in_progress',
                                        internal_notes: internalNotesInput,
                                      }),
                                    STRINGS.demo.adviserActionDone,
                                  )
                                }
                                className="min-h-[38px] rounded-lg bg-[#991b1b] px-3.5 py-1.5 text-xs font-semibold text-white transition-colors duration-150 hover:bg-[#7f1d1d]"
                              >
                                {STRINGS.demo.adviserAcknowledgeP1Btn}
                              </button>
                            )}
                          <button
                            type="button"
                            onClick={() =>
                              void runAction(
                                () =>
                                  api.demoAdviserTaskUpdate(selectedTask.task_id, {
                                    status: 'resolved',
                                    internal_notes: internalNotesInput,
                                  }),
                                STRINGS.demo.adviserActionDone,
                              )
                            }
                            className="min-h-[38px] rounded-lg border border-[#e1e6e3] bg-white px-3.5 py-1.5 text-xs font-semibold text-[#132620] transition-colors duration-150 hover:bg-[#f3f5f4]"
                          >
                            {STRINGS.demo.adviserResolveTaskBtn}
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* Virtual Clock & Controls */}
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
            <div className="rounded-xl border border-[#e1e6e3] bg-white p-6 lg:col-span-7">
              <dl className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <dt className="text-xs text-[#52655e]">{STRINGS.demo.clockIstLabel}</dt>
                  <dd className="mt-1 font-mono-num text-base font-bold text-[#132620]">
                    {formatIstDateTime(state.now_utc)}
                  </dd>
                </div>
                <div>
                  <dt className="text-xs text-[#52655e]">{STRINGS.demo.clockUtcLabel}</dt>
                  <dd className="mt-1 font-mono-num text-xs font-medium text-[#52655e]">
                    {state.now_utc}
                  </dd>
                </div>
              </dl>

              <div className="mt-5 flex flex-wrap gap-2 border-t border-[#e1e6e3] pt-5">
                {(['+1h', '+1d', '+7d'] as const).map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => void runAction(() => api.demoAdvanceClock(preset))}
                    className="min-h-[40px] rounded-lg border border-[#e1e6e3] bg-white px-3.5 py-2 text-xs font-semibold text-[#132620] transition-colors duration-150 hover:bg-[#f3f5f4] whitespace-nowrap focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1a6354]"
                  >
                    {preset === '+1h'
                      ? STRINGS.demo.advance1h
                      : preset === '+1d'
                        ? STRINGS.demo.advance1d
                        : STRINGS.demo.advance7d}
                  </button>
                ))}
                <button
                  type="button"
                  onClick={() => void runAction(() => api.demoTick())}
                  className="min-h-[40px] rounded-lg border border-[#e1e6e3] bg-white px-3.5 py-2 text-xs font-semibold text-[#132620] transition-colors duration-150 hover:bg-[#f3f5f4] whitespace-nowrap focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1a6354]"
                >
                  {STRINGS.demo.manualTickButton}
                </button>
                <button
                  type="button"
                  onClick={() => void runAction(() => api.demoReleaseSlot())}
                  className="min-h-[40px] rounded-lg bg-[#1a6354] px-3.5 py-2 text-xs font-semibold text-white transition-colors duration-150 hover:bg-[#144f43] whitespace-nowrap focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1a6354]"
                >
                  {STRINGS.demo.releaseSlotButton}
                </button>
                <button
                  type="button"
                  onClick={() => void runAction(() => api.demoSetPriority('STU-AISHA', 'high'))}
                  className="min-h-[40px] rounded-lg border border-[#e1e6e3] bg-white px-3.5 py-2 text-xs font-semibold text-[#132620] transition-colors duration-150 hover:bg-[#f3f5f4] whitespace-nowrap focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1a6354]"
                >
                  {STRINGS.demo.priorityAishaButton}
                </button>
              </div>
            </div>

            {/* Adapter & Profile Toggles */}
            <div className="space-y-4 rounded-xl border border-[#e1e6e3] bg-white p-6 lg:col-span-5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-[#132620]">
                  {STRINGS.demo.snModeLabel}
                </span>
                <div className="flex gap-1 rounded-lg bg-[#f3f5f4] p-1">
                  {(['mock', 'live'] as const).map((m) => (
                    <button
                      key={m}
                      type="button"
                      aria-pressed={state.sn_mode === m}
                      onClick={() => void runAction(() => api.demoConfig({ sn_mode: m }))}
                      className={`min-h-[32px] rounded-md px-3 text-xs font-semibold transition-colors duration-150 ${
                        state.sn_mode === m
                          ? 'bg-white text-[#132620] shadow-xs'
                          : 'text-[#52655e] hover:text-[#132620]'
                      }`}
                    >
                      {m}
                    </button>
                  ))}
                </div>
              </div>

              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-[#132620]">
                  {STRINGS.demo.groqModeLabel}
                </span>
                <div className="flex gap-1 rounded-lg bg-[#f3f5f4] p-1">
                  {(['mock', 'live'] as const).map((m) => (
                    <button
                      key={m}
                      type="button"
                      aria-pressed={state.groq_mode === m}
                      onClick={() => void runAction(() => api.demoConfig({ groq_mode: m }))}
                      className={`min-h-[32px] rounded-md px-3 text-xs font-semibold transition-colors duration-150 ${
                        state.groq_mode === m
                          ? 'bg-white text-[#132620] shadow-xs'
                          : 'text-[#52655e] hover:text-[#132620]'
                      }`}
                    >
                      {m}
                    </button>
                  ))}
                </div>
              </div>

              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-[#132620]">
                  {STRINGS.demo.timerProfileLabel}
                </span>
                <div className="flex gap-1 rounded-lg bg-[#f3f5f4] p-1">
                  {(['demo', 'standard'] as const).map((p) => (
                    <button
                      key={p}
                      type="button"
                      aria-pressed={state.timer_profile === p}
                      onClick={() => void runAction(() => api.demoConfig({ timer_profile: p }))}
                      className={`min-h-[32px] rounded-md px-3 text-xs font-semibold transition-colors duration-150 ${
                        state.timer_profile === p
                          ? 'bg-white text-[#132620] shadow-xs'
                          : 'text-[#52655e] hover:text-[#132620]'
                      }`}
                    >
                      {p}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          </div>

          {/* Live Counters */}
          <div className="rounded-xl border border-[#e1e6e3] bg-white p-6">
            <h2 className="text-sm font-bold text-[#132620]">{STRINGS.demo.countersHeading}</h2>
            <dl className="mt-4 grid grid-cols-2 gap-4 border-t border-[#e1e6e3] pt-4 sm:grid-cols-4 lg:grid-cols-7">
              {[
                [STRINGS.demo.waitingLabel, state.counters.waiting],
                [STRINGS.demo.offeredLabel, state.counters.offered],
                [STRINGS.demo.bookedLabel, state.counters.booked],
                [STRINGS.demo.openSlotsLabel, state.counters.slots_open],
                [STRINGS.demo.heldSlotsLabel, state.counters.slots_held],
                [STRINGS.demo.snRecordsLabel, state.counters.sn_records],
                [STRINGS.demo.snTasksLabel, state.counters.sn_tasks],
              ].map(([lbl, val]) => (
                <div key={String(lbl)}>
                  <dt className="text-xs text-[#52655e]">{lbl}</dt>
                  <dd className="mt-1 font-mono-num text-xl font-bold text-[#132620]">{val}</dd>
                </div>
              ))}
            </dl>
          </div>

          {/* Simulate Declined Side Request */}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void runAction(() => api.demoDeclineShare(shareId, declineReason));
            }}
            className="rounded-xl border border-[#e1e6e3] bg-white p-6"
          >
            <h2 className="text-sm font-bold text-[#132620]">{STRINGS.demo.declineShareHeading}</h2>
            <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div>
                <label
                  htmlFor="decline-share-id"
                  className="block text-xs font-semibold text-[#52655e]"
                >
                  {STRINGS.demo.declineShareIdLabel}
                </label>
                <input
                  id="decline-share-id"
                  value={shareId}
                  onChange={(e) => setShareId(e.target.value)}
                  className="mt-1 min-h-[40px] w-full rounded-lg border border-[#e1e6e3] bg-white px-3 font-mono-num text-sm text-[#132620] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1a6354]"
                />
              </div>
              <div>
                <label
                  htmlFor="decline-reason-input"
                  className="block text-xs font-semibold text-[#52655e]"
                >
                  {STRINGS.demo.declineReasonLabel}
                </label>
                <input
                  id="decline-reason-input"
                  value={declineReason}
                  onChange={(e) => setDeclineReason(e.target.value)}
                  className="mt-1 min-h-[40px] w-full rounded-lg border border-[#e1e6e3] bg-white px-3 text-sm text-[#132620] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1a6354]"
                />
              </div>
              <div className="flex items-end">
                <button
                  type="submit"
                  disabled={!shareId.trim() || !declineReason.trim()}
                  className="min-h-[40px] w-full rounded-lg border border-[#e1e6e3] bg-white px-4 text-xs font-semibold text-[#132620] transition-colors duration-150 hover:bg-[#f3f5f4] disabled:opacity-50 whitespace-nowrap focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1a6354]"
                >
                  {STRINGS.demo.declineShareButton}
                </button>
              </div>
            </div>
          </form>

          {/* Audit Log */}
          <div className="rounded-xl border border-[#e1e6e3] bg-white p-6">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#e1e6e3] pb-4">
              <div>
                <h2 className="text-sm font-bold text-[#132620]">{STRINGS.demo.auditHeading}</h2>
                <p className="mt-0.5 text-xs text-[#52655e]">
                  {audit.valid ? STRINGS.demo.auditValidLabel : STRINGS.demo.auditInvalidLabel}
                </p>
              </div>
              <button
                type="button"
                onClick={() =>
                  void runAction(async () => {
                    const res = await api.demoVerifyAudit();
                    setNotice(
                      `${res.valid ? STRINGS.demo.auditValidLabel : STRINGS.demo.auditInvalidLabel} (${res.verified_count})`,
                    );
                  })
                }
                className="min-h-[40px] rounded-lg border border-[#e1e6e3] bg-white px-3.5 text-xs font-semibold text-[#132620] transition-colors duration-150 hover:bg-[#f3f5f4] whitespace-nowrap focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1a6354]"
              >
                {STRINGS.demo.verifyAuditButton}
              </button>
            </div>

            <div className="mt-4 overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-[#e1e6e3] text-[#52655e]">
                    <th className="py-2.5 pr-3 font-semibold">{STRINGS.demo.seqCol}</th>
                    <th className="py-2.5 pr-3 font-semibold">{STRINGS.demo.timeCol}</th>
                    <th className="py-2.5 pr-3 font-semibold">{STRINGS.demo.actorCol}</th>
                    <th className="py-2.5 pr-3 font-semibold">{STRINGS.demo.actionCol}</th>
                    <th className="py-2.5 pr-3 font-semibold">{STRINGS.demo.entityCol}</th>
                    <th className="py-2.5 font-semibold">{STRINGS.demo.hashCol}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#e1e6e3] font-mono-num">
                  {[...audit.entries].reverse().map((e) => (
                    <tr key={e.seq} className="hover:bg-[#f8f9f8]">
                      <td className="py-2.5 pr-3">{e.seq}</td>
                      <td className="py-2.5 pr-3 whitespace-nowrap">{e.occurred_at}</td>
                      <td className="py-2.5 pr-3">{e.actor_ref}</td>
                      <td className="py-2.5 pr-3 font-semibold text-[#132620]">{e.action}</td>
                      <td className="py-2.5 pr-3">{e.entity_type}</td>
                      <td className="py-2.5 text-[#52655e]">{e.row_hash.slice(0, 16)}…</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}
    </section>
  );
}
