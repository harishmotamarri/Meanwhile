import {
  AlertTriangle,
  ArrowRight,
  Bell,
  Calendar,
  CheckCircle2,
  Clock,
  Inbox,
  ShieldCheck,
  Users,
} from 'lucide-react';
import { formatIstDateTime } from '../../lib/time';
import { STRINGS } from '../../strings/en';
import type {
  AdviserAvailabilityOverview,
  AdviserQueueResponse,
  NotificationItem,
} from '../../types';
import type { AdviserPrimaryTab } from './AdviserNavigation';

type QueueTab =
  | 'all_open'
  | 'critical_alerts'
  | 'awaiting_waitlist'
  | 'worse_checkins'
  | 'dept_followups'
  | 'all';

interface AdviserOverviewTabProps {
  queueData: AdviserQueueResponse | null;
  availabilityOverview: AdviserAvailabilityOverview | null;
  notifications: NotificationItem[];
  notificationError: string | null;
  onMarkNotificationRead: (notificationId: string) => Promise<void>;
  onNavigateTab: (tab: AdviserPrimaryTab, queueFilter?: QueueTab) => void;
  onInspectTask: (taskId: string) => void;
}

function istDayKey(iso: string): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date(iso));
}

export function AdviserOverviewTab({
  queueData,
  availabilityOverview,
  notifications,
  notificationError,
  onMarkNotificationRead,
  onNavigateTab,
  onInspectTask,
}: AdviserOverviewTabProps) {
  const counts = queueData?.counts;
  const openTasks = (queueData?.tasks ?? []).filter((t) => t.status !== 'resolved');
  const unreadNotifications = notifications.filter((n) => !n.read_at);

  const nowIso = availabilityOverview?.now_utc ?? queueData?.now_utc ?? '';
  const todayKey = nowIso ? istDayKey(nowIso) : '';

  const allSlots = availabilityOverview?.slots ?? [];
  const upcomingSessions = allSlots.filter(
    (s) => s.status === 'booked' && (!nowIso || s.starts_at >= nowIso),
  );
  const todaysSessions = upcomingSessions.filter(
    (s) => todayKey && istDayKey(s.starts_at) === todayKey,
  );
  const awaitingMatchingCount = (availabilityOverview?.students ?? []).filter(
    (s) => s.waitlist_status === 'waiting' || s.waitlist_status === 'awaiting_approval',
  ).length;
  const unresolvedFollowups = (counts?.worse_checkins ?? 0) + (counts?.dept_followups ?? 0);

  const immediateTasks = openTasks
    .filter((t) => t.priority === 'critical_p1' || t.is_overdue || t.priority === 'high')
    .slice(0, 4);
  const awaitingWaitlistTasks = openTasks
    .filter((t) => t.category === 'waitlist_review')
    .slice(0, 3);
  const deptFollowupTasks = openTasks.filter((t) => t.category === 'dept_followup').slice(0, 3);

  const summaryCards = [
    {
      label: 'Total open tasks',
      value: counts?.all_open ?? 0,
      tone: 'text-[#132620]',
      onClick: () => onNavigateTab('queue', 'all_open'),
    },
    {
      label: 'Critical alerts',
      value: counts?.critical_alerts ?? 0,
      tone: (counts?.critical_alerts ?? 0) > 0 ? 'text-[#991b1b]' : 'text-[#132620]',
      onClick: () => onNavigateTab('queue', 'critical_alerts'),
    },
    {
      label: 'Overdue tasks',
      value: counts?.overdue ?? 0,
      tone: (counts?.overdue ?? 0) > 0 ? 'text-[#991b1b]' : 'text-[#132620]',
      onClick: () => onNavigateTab('queue', 'all_open'),
    },
    {
      label: 'Upcoming sessions',
      value: upcomingSessions.length,
      tone: 'text-[#1a6354]',
      onClick: () => onNavigateTab('calendar'),
    },
    {
      label: 'Unresolved follow-ups',
      value: unresolvedFollowups,
      tone: unresolvedFollowups > 0 ? 'text-[#92400e]' : 'text-[#132620]',
      onClick: () => onNavigateTab('queue', 'worse_checkins'),
    },
    {
      label: 'Awaiting slot matching',
      value: awaitingMatchingCount,
      tone: 'text-[#132620]',
      onClick: () => onNavigateTab('calendar'),
    },
  ];

  return (
    <div
      role="tabpanel"
      id="adviser-panel-overview"
      aria-labelledby="adviser-tab-overview"
      className="space-y-6"
    >
      {/* Privacy Safeguard Note */}
      <div className="flex items-start gap-2.5 rounded-xl border border-[#e1e6e3] bg-white px-4 py-3 text-xs leading-relaxed text-[#52655e]">
        <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-[#1a6354]" aria-hidden="true" />
        <span>{STRINGS.adviserPortal.privacyBanner}</span>
      </div>

      {/* Workload Summary */}
      <section aria-labelledby="overview-workload-heading" className="space-y-3">
        <h2 id="overview-workload-heading" className="text-sm font-bold text-[#132620]">
          Workload summary
        </h2>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
          {summaryCards.map((card) => (
            <button
              key={card.label}
              type="button"
              onClick={card.onClick}
              className="rounded-xl border border-[#e1e6e3] bg-white p-4 text-left transition-colors duration-150 hover:bg-[#fafbfa] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1a6354]"
            >
              <span className="block text-xs font-medium text-[#52655e]">{card.label}</span>
              <span className={`font-mono-num mt-1.5 block text-2xl font-bold ${card.tone}`}>
                {card.value}
              </span>
            </button>
          ))}
        </div>
      </section>

      {/* Quick Actions */}
      <section
        aria-labelledby="overview-quick-actions-heading"
        className="rounded-xl border border-[#e1e6e3] bg-white p-4"
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 id="overview-quick-actions-heading" className="text-sm font-bold text-[#132620]">
              Quick actions
            </h2>
            <p className="text-xs text-[#52655e]">
              Jump directly to priority triage, urgent alerts, or appointment scheduling.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => onNavigateTab('queue', 'all_open')}
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg bg-[#1a6354] px-3.5 text-xs font-semibold text-white hover:bg-[#144f43]"
            >
              <Inbox className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Open Work Queue</span>
            </button>
            <button
              type="button"
              onClick={() => onNavigateTab('queue', 'critical_alerts')}
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-[#fecaca] bg-[#fef2f2] px-3.5 text-xs font-semibold text-[#991b1b] hover:bg-[#fee2e2]"
            >
              <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Review Critical Alerts ({counts?.critical_alerts ?? 0})</span>
            </button>
            <button
              type="button"
              onClick={() => onNavigateTab('calendar')}
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-[#e1e6e3] bg-white px-3.5 text-xs font-semibold text-[#132620] hover:bg-[#f3f5f4]"
            >
              <Calendar className="h-3.5 w-3.5" aria-hidden="true" />
              <span>View Calendar</span>
            </button>
            <button
              type="button"
              onClick={() => onNavigateTab('resources')}
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-[#e1e6e3] bg-white px-3.5 text-xs font-semibold text-[#132620] hover:bg-[#f3f5f4]"
            >
              <Users className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Manage Availability</span>
            </button>
          </div>
        </div>
      </section>

      <div className="grid gap-6 lg:grid-cols-12">
        {/* Important Notifications */}
        <section
          aria-labelledby="overview-notifications-heading"
          className="space-y-3 rounded-xl border border-[#e1e6e3] bg-white p-5 lg:col-span-5"
        >
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Bell className="h-4 w-4 text-[#1a6354]" aria-hidden="true" />
              <h2 id="overview-notifications-heading" className="text-sm font-bold text-[#132620]">
                Important notifications
              </h2>
            </div>
            <span className="font-mono-num text-xs text-[#52655e]">
              {unreadNotifications.length} unread
            </span>
          </div>

          {notificationError && (
            <p role="alert" className="rounded-lg bg-[#fef2f2] p-3 text-xs text-[#991b1b]">
              {notificationError}
            </p>
          )}

          {unreadNotifications.length === 0 ? (
            <div className="flex items-center gap-2 rounded-lg border border-[#e1e6e3] bg-[#fafbfa] px-3.5 py-4 text-xs text-[#52655e]">
              <CheckCircle2 className="h-4 w-4 text-[#1a6354]" aria-hidden="true" />
              <span>All adviser notifications have been reviewed.</span>
            </div>
          ) : (
            <ul className="divide-y divide-[#e1e6e3]">
              {unreadNotifications.slice(0, 6).map((notification) => {
                const isCritical =
                  notification.kind.includes('critical') ||
                  notification.title.toLowerCase().includes('critical');
                return (
                  <li
                    key={notification.id}
                    className={`space-y-2 py-3 first:pt-0 last:pb-0 ${
                      isCritical ? 'rounded-lg bg-[#fef2f2] px-3 py-2.5' : ''
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <p
                          className={`text-xs font-semibold ${
                            isCritical ? 'text-[#991b1b]' : 'text-[#132620]'
                          }`}
                        >
                          {notification.title}
                        </p>
                        <p className="mt-0.5 text-xs leading-relaxed text-[#52655e]">
                          {notification.body}
                        </p>
                      </div>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => void onMarkNotificationRead(notification.id)}
                        className="min-h-[30px] rounded-md border border-[#d8e5df] bg-white px-2.5 text-[11px] font-semibold text-[#1a6354] hover:bg-[#f3f5f4]"
                      >
                        {STRINGS.adviserPortal.markNotificationRead}
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          onNavigateTab('queue', isCritical ? 'critical_alerts' : 'all_open')
                        }
                        className="inline-flex min-h-[30px] items-center gap-1 rounded-md px-2 text-[11px] font-semibold text-[#132620] hover:bg-[#f3f5f4]"
                      >
                        <span>Open queue</span>
                        <ArrowRight className="h-3 w-3" aria-hidden="true" />
                      </button>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </section>

        {/* Today's Activity */}
        <section
          aria-labelledby="overview-activity-heading"
          className="space-y-4 rounded-xl border border-[#e1e6e3] bg-white p-5 lg:col-span-7"
        >
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Clock className="h-4 w-4 text-[#1a6354]" aria-hidden="true" />
              <h2 id="overview-activity-heading" className="text-sm font-bold text-[#132620]">
                Today&apos;s activity &amp; immediate attention
              </h2>
            </div>
            <span className="text-[11px] text-[#52655e]">Asia/Kolkata (IST)</span>
          </div>

          <div className="space-y-4">
            {/* Immediate attention tasks */}
            <div>
              <h3 className="text-xs font-semibold text-[#52655e]">
                Tasks requiring immediate attention
              </h3>
              {immediateTasks.length === 0 ? (
                <p className="mt-1.5 text-xs text-[#52655e]">
                  No critical or overdue tasks right now.
                </p>
              ) : (
                <ul className="mt-2 divide-y divide-[#e1e6e3] rounded-lg border border-[#e1e6e3]">
                  {immediateTasks.map((task) => (
                    <li
                      key={task.task_id}
                      className="flex flex-wrap items-center justify-between gap-2 px-3 py-2.5 text-xs"
                    >
                      <div>
                        <span
                          className={`font-semibold ${
                            task.priority === 'critical_p1' || task.is_overdue
                              ? 'text-[#991b1b]'
                              : 'text-[#92400e]'
                          }`}
                        >
                          {STRINGS.demo.adviserPriorityLabels[task.priority]}
                          {task.is_overdue ? ' · Overdue SLA' : ''}
                        </span>
                        <p className="mt-0.5 font-semibold text-[#132620]">
                          {task.student_display_name || task.student_ref} — {task.title}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => onInspectTask(task.task_id)}
                        className="min-h-[32px] rounded-md border border-[#e1e6e3] bg-white px-3 text-[11px] font-semibold text-[#132620] hover:bg-[#f3f5f4]"
                      >
                        Review
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>

            {/* Today's & Upcoming Sessions */}
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="rounded-lg border border-[#e1e6e3] bg-[#fafbfa] p-3.5">
                <h3 className="text-xs font-semibold text-[#132620]">
                  Today&apos;s &amp; upcoming sessions ({upcomingSessions.length})
                </h3>
                {todaysSessions.length === 0 && upcomingSessions.length === 0 ? (
                  <p className="mt-1.5 text-xs text-[#52655e]">No booked sessions scheduled.</p>
                ) : (
                  <ul className="mt-2 space-y-1.5 text-xs">
                    {(todaysSessions.length > 0 ? todaysSessions : upcomingSessions)
                      .slice(0, 3)
                      .map((s) => (
                        <li key={s.id} className="text-[#132620]">
                          <span className="font-semibold">{s.counsellor_label}</span>
                          <span className="block font-mono-num text-[11px] text-[#52655e]">
                            {formatIstDateTime(s.starts_at)}
                            {s.booked_by_student_ref ? ` · ${s.booked_by_student_ref}` : ''}
                          </span>
                        </li>
                      ))}
                  </ul>
                )}
              </div>

              <div className="rounded-lg border border-[#e1e6e3] bg-[#fafbfa] p-3.5">
                <h3 className="text-xs font-semibold text-[#132620]">
                  Awaiting adviser action &amp; follow-ups
                </h3>
                <ul className="mt-2 space-y-1.5 text-xs text-[#52655e]">
                  <li>
                    <span className="font-mono-num font-semibold text-[#132620]">
                      {awaitingWaitlistTasks.length}
                    </span>{' '}
                    waitlist approvals pending
                  </li>
                  <li>
                    <span className="font-mono-num font-semibold text-[#132620]">
                      {deptFollowupTasks.length}
                    </span>{' '}
                    department follow-ups open
                  </li>
                  <li>
                    <span className="font-mono-num font-semibold text-[#132620]">
                      {awaitingMatchingCount}
                    </span>{' '}
                    students awaiting slot matching
                  </li>
                </ul>
              </div>
            </div>
          </div>
        </section>
      </div>
    </div>
  );
}
