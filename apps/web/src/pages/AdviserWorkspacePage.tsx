import { RefreshCw } from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { AdviserCalendarTab } from '../components/adviser/AdviserCalendarTab';
import {
  AdviserNavigation,
  type AdviserPrimaryTab,
} from '../components/adviser/AdviserNavigation';
import { AdviserOverviewTab } from '../components/adviser/AdviserOverviewTab';
import { AdviserResourcesTab } from '../components/adviser/AdviserResourcesTab';
import { AdviserWorkQueueTab, type QueueTab } from '../components/adviser/AdviserWorkQueueTab';
import { usePolling } from '../hooks/usePolling';
import { api } from '../lib/api';
import { STRINGS } from '../strings/en';
import type {
  AdviserAiSupportConfigResponse,
  AdviserAvailabilityOverview,
  AdviserQueueResponse,
  AdviserRequestDetail,
  AdviserTask,
  AdviserWorkloadsResponse,
  NotificationItem,
  StudentUser,
  SupportItem,
} from '../types';

interface AdviserWorkspacePageProps {
  user: StudentUser;
}

export default function AdviserWorkspacePage({ user }: AdviserWorkspacePageProps) {
  const [primaryTab, setPrimaryTab] = useState<AdviserPrimaryTab>('overview');
  const [queueData, setQueueData] = useState<AdviserQueueResponse | null>(null);
  const [workloads, setWorkloads] = useState<AdviserWorkloadsResponse | null>(null);
  const [availabilityOverview, setAvailabilityOverview] =
    useState<AdviserAvailabilityOverview | null>(null);
  const [aiConfig, setAiConfig] = useState<AdviserAiSupportConfigResponse | null>(null);
  const [loading, setLoading] = useState(true);

  const [activeFilter, setActiveFilter] = useState<QueueTab>('all_open');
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
      const tab = tabOverride ?? activeFilter;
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
    [activeFilter, queueScope],
  );

  const loadWorkloadsAndOverview = useCallback(async () => {
    try {
      const [w, ov, ai] = await Promise.all([
        api.adviserWorkloads(),
        api.adviserAvailabilityOverview(),
        api.adviserAiSupportConfig(),
      ]);
      setWorkloads(w);
      setAvailabilityOverview(ov);
      setAiConfig(ai);
      setReassignTarget((curr) =>
        curr && w.advisers.some((a) => a.adviser_ref === curr)
          ? curr
          : (w.advisers[0]?.adviser_ref ?? ''),
      );
    } catch {
      // Non-blocking: queue remains usable even if secondary panels fail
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
      .adviserQueue(activeFilter, queueScope)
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
  }, [activeFilter, queueScope]);

  useEffect(() => {
    void loadWorkloadsAndOverview();
  }, [loadWorkloadsAndOverview]);

  useEffect(() => {
    void loadAdviserNotifications();
  }, [loadAdviserNotifications]);

  usePolling(loadQueue, { enabled: true, intervalMs: 10_000, pauseWhenHidden: true });
  usePolling(loadAdviserNotifications, { enabled: true, intervalMs: 10_000, pauseWhenHidden: true });
  usePolling(loadWorkloadsAndOverview, { enabled: true, intervalMs: 10_000, pauseWhenHidden: true });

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
      const refreshed = await api.adviserRefreshPriorities(activeFilter);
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
  }, [activeRequestId, activeFilter]);

  const runAdviserAction = async (fn: () => Promise<unknown>, successMessage: string) => {
    setBusy(true);
    setErrorMsg(null);
    setNotice(null);
    try {
      await fn();
      await Promise.all([loadQueue(), loadWorkloadsAndOverview()]);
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

  const unreadNotificationsCount = adviserNotifications.filter((n) => !n.read_at).length;

  return (
    <section aria-labelledby="adviser-portal-heading" className="mx-auto max-w-6xl space-y-5">
      {/* Persistent Workspace Header */}
      <div className="flex flex-col justify-between gap-4 border-b border-[#e1e6e3] pb-4 sm:flex-row sm:items-end">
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

      {/* 4 Primary Navigation Tabs */}
      <AdviserNavigation
        activeTab={primaryTab}
        onSelectTab={setPrimaryTab}
        openCount={queueData?.counts.all_open ?? 0}
        criticalCount={queueData?.counts.critical_alerts ?? 0}
        unreadNotificationsCount={unreadNotificationsCount}
      />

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

      {/* Active Tab Panel */}
      {primaryTab === 'overview' && (
        <AdviserOverviewTab
          queueData={queueData}
          availabilityOverview={availabilityOverview}
          notifications={adviserNotifications}
          notificationError={notificationError}
          onMarkNotificationRead={handleMarkNotificationRead}
          onNavigateTab={(tab, queueFilter) => {
            if (queueFilter) {
              setActiveFilter(queueFilter);
              setInspectedRequestId(null);
              setSelectedTaskId(null);
            }
            setPrimaryTab(tab);
          }}
          onInspectTask={(taskId) => {
            setInspectedRequestId(null);
            setSelectedTaskId(taskId);
            setActiveFilter('all_open');
            setPrimaryTab('queue');
          }}
        />
      )}

      {primaryTab === 'queue' && (
        <AdviserWorkQueueTab
          queueData={queueData}
          workloads={workloads}
          loading={loading}
          activeFilter={activeFilter}
          onChangeFilter={(tab) => {
            setInspectedRequestId(null);
            setSelectedTaskId(null);
            setActiveFilter(tab);
          }}
          queueScope={queueScope}
          onChangeScope={setQueueScope}
          searchQuery={searchQuery}
          onChangeSearch={setSearchQuery}
          visibleTasks={visibleTasks}
          selectedTask={selectedTask}
          inspectedRequestId={inspectedRequestId}
          onSelectTask={(taskId) => {
            setInspectedRequestId(null);
            setSelectedTaskId(taskId);
            setClarificationInput('');
            setNotice(null);
          }}
          onInspectRequest={(requestId) => {
            setSelectedTaskId(null);
            setInspectedRequestId(requestId);
          }}
          requestDetail={requestDetail}
          supportItems={supportItems}
          selectedSupportItemId={selectedSupportItemId}
          onSelectSupportItem={setSelectedSupportItemId}
          loadingSupportItems={loadingSupportItems}
          supportItemError={supportItemError}
          onReloadSupportItems={loadSupportItems}
          internalNotesInput={internalNotesInput}
          onChangeInternalNotes={(val) =>
            setDraftNoteByKey((prev) => ({ ...prev, [stateKey]: val }))
          }
          highPriorityToggle={Boolean(highPriorityToggle)}
          onChangeHighPriority={(val) =>
            setPriorityByKey((prev) => ({ ...prev, [stateKey]: val }))
          }
          clarificationInput={clarificationInput}
          onChangeClarification={setClarificationInput}
          deptTargetInput={deptTargetInput}
          onChangeDeptTarget={setDeptTargetInput}
          reassignTarget={reassignTarget}
          onChangeReassignTarget={setReassignTarget}
          busy={busy}
          runAdviserAction={runAdviserAction}
        />
      )}

      {primaryTab === 'calendar' && (
        <AdviserCalendarTab
          user={user}
          queueData={queueData}
          availabilityOverview={availabilityOverview}
          workloads={workloads}
          busy={busy}
          runAdviserAction={runAdviserAction}
        />
      )}

      {primaryTab === 'resources' && (
        <AdviserResourcesTab
          user={user}
          workloads={workloads}
          aiConfig={aiConfig}
          busy={busy}
          onSlotChanged={() => void Promise.all([loadQueue(), loadWorkloadsAndOverview()])}
          runAdviserAction={runAdviserAction}
        />
      )}
    </section>
  );
}
