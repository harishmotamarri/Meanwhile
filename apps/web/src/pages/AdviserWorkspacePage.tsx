import { AlertTriangle, RefreshCw, Search, ShieldCheck } from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { usePolling } from '../hooks/usePolling';
import { api } from '../lib/api';
import { formatIstDateTime } from '../lib/time';
import { STRINGS } from '../strings/en';
import { AdviserResourceAdmin } from '../components/AdviserResourceAdmin';
import type {
  AdviserQueueResponse,
  AdviserRequestDetail,
  AdviserTask,
  AdviserTaskCategory,
  AdviserWorkloadsResponse,
  NotificationItem,
  PriorityTier,
  SupportItem,
  StudentUser,
} from '../types';

interface AdviserWorkspacePageProps {
  user: StudentUser;
}

type QueueTab =
  | 'all_open'
  | 'critical_alerts'
  | 'awaiting_waitlist'
  | 'worse_checkins'
  | 'dept_followups'
  | 'all';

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

export default function AdviserWorkspacePage({ user }: AdviserWorkspacePageProps) {
  const [queueData, setQueueData] = useState<AdviserQueueResponse | null>(null);
  const [workloads, setWorkloads] = useState<AdviserWorkloadsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [activeTab, setActiveTab] = useState<QueueTab>('all_open');
  const [queueScope, setQueueScope] = useState<'all' | 'mine'>('all');
  const [reassignTarget, setReassignTarget] = useState<string>('');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedTaskId, setSelectedTaskId] = useState<string | null>(null);
  const [inspectedRequestId, setInspectedRequestId] = useState<string | null>(null);
  const [fetchedDetail, setFetchedDetail] = useState<{
    requestId: string;
    detail: AdviserRequestDetail;
  } | null>(null);
  const [supportItems, setSupportItems] = useState<SupportItem[]>([]);
  const [adviserNotifications, setAdviserNotifications] = useState<NotificationItem[]>([]);
  const [notificationError, setNotificationError] = useState<string | null>(null);
  const [selectedSupportItemId, setSelectedSupportItemId] = useState('');
  const [loadingSupportItems, setLoadingSupportItems] = useState(false);
  const [supportItemError, setSupportItemError] = useState(false);

  const [draftNoteByKey, setDraftNoteByKey] = useState<Record<string, string>>({});
  const [priorityByKey, setPriorityByKey] = useState<Record<string, boolean>>({});
  const [clarificationInput, setClarificationInput] = useState('');
  const [deptTargetInput, setDeptTargetInput] = useState('Academic office');
  const [busy, setBusy] = useState(false);
  const [refreshingPriorities, setRefreshingPriorities] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const loadQueue = useCallback(
    async (tabOverride?: QueueTab, scopeOverride?: 'all' | 'mine') => {
      const tab = tabOverride ?? activeTab;
      const scope = scopeOverride ?? queueScope;
      try {
        const q = await api.adviserQueue(tab, scope);
        setQueueData(q);
        setErrorMsg(null);
      } catch (err) {
        setErrorMsg(err instanceof Error ? err.message : STRINGS.errors.generic);
      } finally {
        setLoading(false);
      }
    },
    [activeTab, queueScope],
  );

  const loadWorkloads = useCallback(async () => {
    try {
      const w = await api.adviserWorkloads();
      setWorkloads(w);
      setReassignTarget((curr) =>
        curr && w.advisers.some((a) => a.adviser_ref === curr)
          ? curr
          : (w.advisers[0]?.adviser_ref ?? ''),
      );
    } catch {
      // Non-blocking: queue remains usable even if workload summary fails
    }
  }, []);

  const loadAdviserNotifications = useCallback(async () => {
    try {
      const response = await api.getNotifications();
      setAdviserNotifications(response.notifications);
      setNotificationError(null);
    } catch (err) {
      setNotificationError(
        err instanceof Error ? err.message : STRINGS.adviserPortal.notificationLoadFailed,
      );
    }
  }, []);

  useEffect(() => {
    let active = true;
    api
      .adviserQueue(activeTab, queueScope)
      .then((q) => {
        if (!active) return;
        setQueueData(q);
        setErrorMsg(null);
        setLoading(false);
      })
      .catch((err) => {
        if (!active) return;
        setErrorMsg(err instanceof Error ? err.message : STRINGS.errors.generic);
        setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [activeTab, queueScope]);

  useEffect(() => {
    void loadWorkloads();
  }, [loadWorkloads]);

  usePolling(loadQueue, {
    enabled: true,
    intervalMs: 10_000,
    pauseWhenHidden: true,
  });

  useEffect(() => {
    void loadAdviserNotifications();
  }, [loadAdviserNotifications]);

  usePolling(loadAdviserNotifications, {
    enabled: true,
    intervalMs: 10_000,
    pauseWhenHidden: true,
  });

  const latestUnreadNotification = adviserNotifications.find((notification) => !notification.read_at);

  const handleMarkNotificationRead = async (notificationId: string) => {
    try {
      await api.markNotificationRead(notificationId);
      await loadAdviserNotifications();
    } catch (err) {
      setNotificationError(
        err instanceof Error ? err.message : STRINGS.adviserPortal.notificationReadFailed,
      );
    }
  };

  const visibleTasks = useMemo(() => {
    const tasks = queueData?.tasks ?? [];
    const q = searchQuery.trim().toLowerCase();
    if (!q) return tasks;
    return tasks.filter((t) => {
      const haystack = [
        t.student_ref,
        t.student_display_name ?? '',
        t.title,
        t.sn_record_number ?? '',
        t.approved_context,
      ]
        .join(' ')
        .toLowerCase();
      return haystack.includes(q);
    });
  }, [queueData?.tasks, searchQuery]);

  const selectedTask: AdviserTask | null = useMemo(() => {
    if (inspectedRequestId && !selectedTaskId) return null;
    if (visibleTasks.length === 0) return null;
    return visibleTasks.find((t) => t.task_id === selectedTaskId) ?? visibleTasks[0];
  }, [visibleTasks, selectedTaskId, inspectedRequestId]);

  const activeRequestId = inspectedRequestId ?? selectedTask?.request_id ?? null;
  const activeVersionKey = selectedTask?.updated_at ?? activeRequestId ?? '';

  useEffect(() => {
    if (!activeRequestId) return undefined;
    let active = true;
    api
      .adviserRequestDetail(activeRequestId)
      .then((detail) => {
        if (active) setFetchedDetail({ requestId: activeRequestId, detail });
      })
      .catch(() => {
        if (active) setFetchedDetail(null);
      });
    return () => {
      active = false;
    };
  }, [activeRequestId, activeVersionKey]);

  const requestDetail =
    activeRequestId && fetchedDetail?.requestId === activeRequestId ? fetchedDetail.detail : null;

  const loadSupportItems = useCallback(async () => {
    setLoadingSupportItems(true);
    setSupportItemError(false);
    try {
      const { items } = await api.getSupportItems();
      const activeItems = items.filter((item) => !item.is_placeholder);
      setSupportItems(activeItems);
      setSelectedSupportItemId((current) =>
        activeItems.some((item) => item.id === current) ? current : (activeItems[0]?.id ?? ''),
      );
    } catch {
      setSupportItemError(true);
    } finally {
      setLoadingSupportItems(false);
    }
  }, []);

  useEffect(() => {
    if (activeRequestId) void loadSupportItems();
  }, [activeRequestId, loadSupportItems]);

  const stateKey = selectedTask?.task_id ?? (activeRequestId ? `req:${activeRequestId}` : 'none');

  const internalNotesInput = draftNoteByKey[stateKey] ?? selectedTask?.internal_notes ?? '';
  const highPriorityToggle =
    priorityByKey[stateKey] ??
    (requestDetail?.waitlist
      ? requestDetail.waitlist.adviser_priority === 'high'
      : selectedTask?.priority === 'high');

  const handleRefreshPriorities = useCallback(async () => {
    setRefreshingPriorities(true);
    setErrorMsg(null);
    setNotice(null);
    try {
      const refreshed = await api.adviserRefreshPriorities(activeTab);
      setQueueData(refreshed);
      if (activeRequestId) {
        const detail = await api.adviserRequestDetail(activeRequestId).catch(() => null);
        if (detail) {
          setFetchedDetail({ requestId: activeRequestId, detail });
        }
      }
      setNotice(STRINGS.adviserPortal.prioritiesRefreshedNotice);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : STRINGS.errors.generic);
    } finally {
      setRefreshingPriorities(false);
    }
  }, [activeRequestId, activeTab]);

  const runAdviserAction = async (fn: () => Promise<unknown>, successMessage: string) => {
    setBusy(true);
    setErrorMsg(null);
    setNotice(null);
    try {
      await fn();
      await Promise.all([loadQueue(), loadWorkloads()]);
      if (activeRequestId) {
        const refreshed = await api.adviserRequestDetail(activeRequestId).catch(() => null);
        if (refreshed) {
          setFetchedDetail({ requestId: activeRequestId, detail: refreshed });
        }
      }
      setNotice(successMessage);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : STRINGS.errors.generic);
    } finally {
      setBusy(false);
    }
  };

  const summaryTiles: Array<{
    key: QueueTab;
    label: string;
    value: number;
    tone: string;
  }> = [
    {
      key: 'all_open',
      label: STRINGS.adviserPortal.metrics.openWork,
      value: queueData?.counts.all_open ?? 0,
      tone: 'text-[#132620]',
    },
    {
      key: 'critical_alerts',
      label: STRINGS.adviserPortal.metrics.criticalAlerts,
      value: queueData?.counts.critical_alerts ?? 0,
      tone: (queueData?.counts.critical_alerts ?? 0) > 0 ? 'text-[#991b1b]' : 'text-[#132620]',
    },
    {
      key: 'awaiting_waitlist',
      label: STRINGS.adviserPortal.metrics.awaitingWaitlist,
      value: queueData?.counts.awaiting_waitlist ?? 0,
      tone: 'text-[#132620]',
    },
    {
      key: 'worse_checkins',
      label: STRINGS.adviserPortal.metrics.worseCheckins,
      value: queueData?.counts.worse_checkins ?? 0,
      tone: (queueData?.counts.worse_checkins ?? 0) > 0 ? 'text-[#92400e]' : 'text-[#132620]',
    },
    {
      key: 'dept_followups',
      label: STRINGS.adviserPortal.metrics.deptFollowups,
      value: queueData?.counts.dept_followups ?? 0,
      tone: 'text-[#132620]',
    },
  ];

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
    <section aria-labelledby="adviser-portal-heading" className="mx-auto max-w-6xl space-y-6">
      {/* Workspace Header */}
      <div className="flex flex-col justify-between gap-4 border-b border-[#e1e6e3] pb-5 sm:flex-row sm:items-end">
        <div>
          <h1
            id="adviser-portal-heading"
            className="text-2xl font-bold tracking-tight text-[#132620] sm:text-3xl"
          >
            {STRINGS.adviserPortal.heading}
          </h1>
          <p className="mt-1.5 text-sm text-[#52655e]">
            <span>{STRINGS.adviserPortal.subheadingPrefix} </span>
            <span className="font-semibold text-[#132620]">{user.display_name}</span>
            <span aria-hidden="true"> · </span>
            <span className="font-mono-num">{user.student_ref}</span>
            <span aria-hidden="true"> · </span>
            <span>{STRINGS.adviserPortal.roleTag}</span>
          </p>
        </div>

        <button
          type="button"
          disabled={busy || refreshingPriorities}
          onClick={() => void handleRefreshPriorities()}
          className="inline-flex min-h-[40px] shrink-0 items-center gap-2 self-start rounded-lg border border-[#e1e6e3] bg-white px-4 py-2 text-xs font-semibold text-[#132620] transition-colors duration-150 hover:bg-[#f3f5f4] disabled:cursor-not-allowed disabled:opacity-60 whitespace-nowrap focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1a6354]"
        >
          <RefreshCw
            className={`h-3.5 w-3.5 ${refreshingPriorities ? 'animate-spin' : ''}`}
            aria-hidden="true"
          />
          <span>
            {refreshingPriorities
              ? STRINGS.adviserPortal.refreshingButton
              : STRINGS.adviserPortal.refreshButton}
          </span>
        </button>
      </div>

      {notificationError && (
        <p
          role="alert"
          className="rounded-lg border border-[#fecaca] bg-[#fef2f2] px-4 py-3 text-sm text-[#991b1b]"
        >
          {notificationError}
        </p>
      )}
      {latestUnreadNotification && (
        <section
          aria-label={STRINGS.adviserPortal.notificationsHeading}
          className="space-y-3 rounded-xl border border-[#f4d28d] bg-[#fffaf0] p-4"
        >
          <h2 className="text-sm font-bold text-[#132620]">
            {STRINGS.adviserPortal.notificationsHeading}
          </h2>
          {adviserNotifications
            .filter((notification) => !notification.read_at)
            .map((notification) => (
              <article
                key={notification.id}
                className="flex flex-col justify-between gap-3 border-t border-[#f4d28d] pt-3 sm:flex-row sm:items-start"
              >
                <div>
                  <h3 className="text-sm font-semibold text-[#132620]">{notification.title}</h3>
                  <p className="mt-1 text-xs leading-relaxed text-[#52655e]">{notification.body}</p>
                </div>
                <button
                  type="button"
                  onClick={() => void handleMarkNotificationRead(notification.id)}
                  className="min-h-[36px] shrink-0 rounded-md border border-[#d8e5df] bg-white px-3 text-xs font-semibold text-[#1a6354] hover:bg-[#f3f5f4]"
                >
                  {STRINGS.adviserPortal.markNotificationRead}
                </button>
              </article>
            ))}
        </section>
      )}

      <AdviserResourceAdmin onSlotChanged={() => void loadQueue()} />

      {workloads && (
        <section
          aria-label="Duty team workload and calendar"
          className="rounded-xl border border-[#e1e6e3] bg-white p-4 space-y-3"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-bold text-[#132620]">
                Duty team workload & assignment
              </h2>
              <p className="text-xs text-[#52655e]">
                Read-only workload balance · Auto-assignment operates strictly after global priority ranking ({workloads.unassigned_open_tasks} unassigned open)
              </p>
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
          <div className="grid gap-2.5 sm:grid-cols-3">
            {workloads.advisers.map((adv) => (
              <div
                key={adv.adviser_ref}
                className="flex items-center justify-between gap-2 rounded-lg border border-[#e1e6e3] bg-[#fafbfa] px-3 py-2.5 text-xs"
              >
                <div>
                  <p className="font-semibold text-[#132620]">{adv.display_name}</p>
                  <p className="font-mono-num text-[11px] text-[#52655e]">
                    {adv.open_tasks} open · {adv.critical_open_tasks} P1 · {adv.resolved_tasks} resolved
                  </p>
                </div>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() =>
                    void runAdviserAction(
                      () =>
                        api.adviserUpdateCalendar(adv.adviser_ref, {
                          is_available_for_assignment: !adv.is_available_for_assignment,
                        }),
                      `${adv.adviser_ref} assignment availability updated.`,
                    )
                  }
                  className={`min-h-[28px] rounded-md border px-2 text-[11px] font-semibold ${
                    adv.is_available_for_assignment
                      ? 'border-[#cfe4dc] bg-[#f0f8f5] text-[#164b3e]'
                      : 'border-[#e1e6e3] bg-white text-[#52655e]'
                  }`}
                >
                  {adv.is_available_for_assignment ? 'Available' : 'Paused'}
                </button>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Single-elevation 5-column KPI Summary Strip */}
      <div className="grid grid-cols-2 divide-y divide-[#e1e6e3] overflow-hidden rounded-xl border border-[#e1e6e3] bg-white sm:grid-cols-5 sm:divide-x sm:divide-y-0">
        {summaryTiles.map((tile) => {
          const isActive = activeTab === tile.key;
          return (
            <button
              key={tile.key}
              type="button"
              onClick={() => {
                setInspectedRequestId(null);
                setSelectedTaskId(null);
                setActiveTab(tile.key);
              }}
              className={`px-5 py-4 text-left transition-colors duration-150 ${
                isActive ? 'bg-[#f3f5f4]' : 'hover:bg-[#fafbfa]'
              }`}
            >
              <span className="block text-xs font-medium text-[#52655e]">{tile.label}</span>
              <span className={`font-mono-num mt-1 block text-2xl font-bold ${tile.tone}`}>
                {tile.value}
              </span>
            </button>
          );
        })}
      </div>

      {/* Privacy Safeguard Note */}
      <div className="flex items-start gap-2.5 rounded-xl border border-[#e1e6e3] bg-white px-4 py-3 text-xs leading-relaxed text-[#52655e]">
        <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-[#1a6354]" aria-hidden="true" />
        <span>{STRINGS.adviserPortal.privacyBanner}</span>
      </div>

      {notice && (
        <p
          role="status"
          className="rounded-lg border border-[#e1e6e3] bg-white px-4 py-3 text-sm font-medium text-[#132620]"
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

      {/* Main Work Queue Workbench */}
      <div className="overflow-hidden rounded-xl border border-[#e1e6e3] bg-white">
        {/* Filter & Search Toolbar */}
        <div className="flex flex-col justify-between gap-3 border-b border-[#e1e6e3] px-5 py-4 lg:flex-row lg:items-center">
          <div className="flex flex-wrap gap-1.5 rounded-lg bg-[#f3f5f4] p-1">
            {tabItems.map((tab) => {
              const selected = activeTab === tab.key;
              return (
                <button
                  key={tab.key}
                  type="button"
                  onClick={() => {
                    setInspectedRequestId(null);
                    setSelectedTaskId(null);
                    setActiveTab(tab.key);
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
                onClick={() => setQueueScope('all')}
                className={`min-h-[34px] rounded-md px-2.5 font-semibold ${
                  queueScope === 'all' ? 'bg-white text-[#132620] shadow-xs' : 'text-[#52655e]'
                }`}
              >
                Global queue
              </button>
              <button
                type="button"
                onClick={() => setQueueScope('mine')}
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
              onChange={(e) => setSearchQuery(e.target.value)}
              className="min-h-[40px] w-full rounded-lg border border-[#e1e6e3] bg-white pl-9 pr-3 text-xs text-[#132620] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1a6354]"
            />
            </div>
          </div>
        </div>

        {/* Master-Detail Split Grid */}
        <div className="grid grid-cols-1 divide-y divide-[#e1e6e3] lg:grid-cols-12 lg:divide-x lg:divide-y-0">
          {/* Left Column: Work Queue List */}
          <div className="lg:col-span-5">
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
                {(activeTab !== 'all_open' || searchQuery.trim()) && (
                  <button
                    type="button"
                    onClick={() => {
                      setSearchQuery('');
                      setActiveTab('all_open');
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
                          setInspectedRequestId(null);
                          setSelectedTaskId(t.task_id);
                          setClarificationInput('');
                          setNotice(null);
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
                          {t.assigned_adviser_ref && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="font-mono-num">Owner: {t.assigned_adviser_ref}</span>
                            </>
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
          <div className="lg:col-span-7">
            <div className="border-b border-[#e1e6e3] bg-[#fafbfa] px-5 py-3">
              <h2 className="text-xs font-bold text-[#132620]">
                {STRINGS.adviserPortal.detailHeading}
              </h2>
            </div>

            {!selectedTask && !requestDetail ? (
              <div className="p-8 text-center">
                <p className="text-sm text-[#52655e]">{STRINGS.demo.adviserSelectPrompt}</p>
              </div>
            ) : (
              <div className="space-y-6 p-5 sm:p-6">
                {/* Task Header Block (when inspecting a queue task) */}
                {selectedTask && (
                  <div className="space-y-4 border-b border-[#e1e6e3] pb-5">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div>
                        <p
                          className={`text-xs ${priorityColorClass(
                            selectedTask.priority,
                            selectedTask.is_overdue,
                          )}`}
                        >
                          {categoryLabel(selectedTask.category)}
                          {' · '}
                          {STRINGS.demo.adviserPriorityLabels[selectedTask.priority]}
                          {selectedTask.risk_level && (
                            <>
                              {' · '}
                              {STRINGS.adviserPortal.riskLabel}:{' '}
                              {STRINGS.intelligence.riskLevels[selectedTask.risk_level]}
                            </>
                          )}
                          {selectedTask.is_overdue ? ` · ${STRINGS.demo.adviserOverdueTag}` : ''}
                        </p>
                        <h3 className="mt-1 text-lg font-bold text-[#132620]">
                          {selectedTask.student_display_name || selectedTask.student_ref} —{' '}
                          {selectedTask.title}
                        </h3>
                        <p className="mt-1 text-xs text-[#52655e]">
                          <span className="font-mono-num">{selectedTask.student_ref}</span>
                          {selectedTask.student_is_minor && (
                            <>
                              <span aria-hidden="true"> · </span>
                              <span className="font-semibold text-[#92400e]">
                                {STRINGS.auth.minorTag}
                              </span>
                            </>
                          )}
                          <span aria-hidden="true"> · </span>
                          <span>
                            Status: {STRINGS.demo.adviserStatusLabels[selectedTask.status]}
                          </span>
                          {selectedTask.sn_record_number && (
                            <>
                              <span aria-hidden="true"> · </span>
                              <span className="font-mono-num">{selectedTask.sn_record_number}</span>
                            </>
                          )}
                        </p>
                      </div>
                      <span className="font-mono-num text-xs text-[#52655e]">
                        {formatIstDateTime(selectedTask.created_at)}
                      </span>
                    </div>

                    {selectedTask.category === 'critical_alert' && (
                      <div className="rounded-lg border border-[#fecaca] bg-[#fef2f2] p-4">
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
                          <span className="font-semibold text-[#132620]">
                            Assigned adviser:{' '}
                          </span>
                          <span className="font-mono-num text-[#52655e]">
                            {selectedTask.assigned_adviser_ref ?? 'Unassigned'}
                          </span>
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
                            onChange={(e) => setReassignTarget(e.target.value)}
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

                {/* Linked Student-Approved Request Detail */}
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
                                    disabled={
                                      busy || requestDetail.waitlist?.status !== 'waiting'
                                    }
                                    title={
                                      requestDetail.waitlist?.status !== 'waiting'
                                        ? 'Approve student onto the waiting list before offering a slot'
                                        : 'Offer this slot to the student for confirmation'
                                    }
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
                          onClick={() => void loadSupportItems()}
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
                            onChange={(event) => setSelectedSupportItemId(event.target.value)}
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
                              busy || loadingSupportItems || !selectedSupportItemId ||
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
                      onChange={(e) =>
                        setPriorityByKey((prev) => ({
                          ...prev,
                          [stateKey]: e.target.checked,
                        }))
                      }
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
                      onChange={(e) =>
                        setDraftNoteByKey((prev) => ({
                          ...prev,
                          [stateKey]: e.target.value,
                        }))
                      }
                      placeholder={STRINGS.demo.adviserInternalNotePlaceholder}
                      className="mt-1.5 w-full rounded-lg border border-[#e1e6e3] bg-white px-3.5 py-2.5 text-sm text-[#132620] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1a6354]"
                    />
                  </div>

                  {/* Request Approval & Clarification Actions */}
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
                              onChange={(e) => setClarificationInput(e.target.value)}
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
                                  setClarificationInput('');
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

                  {/* Task-Specific Actions (Critical P1, Worse Check-in, Dept Follow-up) */}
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
                              onChange={(e) => setDeptTargetInput(e.target.value)}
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
                          setSelectedTaskId(null);
                          setInspectedRequestId(r.request_id);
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
    </section>
  );
}
