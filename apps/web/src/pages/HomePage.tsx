import { ArrowRight, BellRing, CheckCircle2, FileText, Info, LogOut } from 'lucide-react';
import { useState } from 'react';
import { formatIstDateTime } from '../lib/time';
import { STRINGS } from '../strings/en';
import type { NotificationItem, StudentUser, WaitlistMeResponse } from '../types';
import type { AppRoute } from '../components/TopBar';

interface HomePageProps {
  user: StudentUser;
  waitlist: WaitlistMeResponse | null;
  notifications: NotificationItem[];
  onNavigate: (route: AppRoute) => void;
  onOpenConsent: (requestId: string) => void;
  onMarkRead: (notifId: string) => Promise<void>;
  onSignOut: () => void;
}

const NOTE_PREVIEW_LIMIT = 140;

export function HomePage({
  user,
  waitlist,
  notifications,
  onNavigate,
  onOpenConsent,
  onMarkRead,
  onSignOut,
}: HomePageProps) {
  const [expandedShareIds, setExpandedShareIds] = useState<Record<string, boolean>>({});

  const entry = waitlist?.entry ?? null;
  const bookedSlot = waitlist?.booked_slot ?? null;
  const requests = waitlist?.requests ?? [];
  const isAishaDemo = user.mock_auth === true && user.student_ref === 'STU-AISHA';
  const shares = requests.flatMap((r) => r.shares);
  const pendingReq = requests.find(
    (r) => r.status === 'pending_consent' || r.status === 'clarification_requested',
  );
  const hasActiveRequest = requests.some((request) => !['withdrawn', 'resolved'].includes(request.status));
  const isOnWaitlist = entry?.status === 'waiting' || entry?.status === 'offered';
  const checkinDueAt = entry?.next_checkin_due_at
    ? Date.parse(entry.next_checkin_due_at)
    : Number.NaN;
  const isCheckinDue = isOnWaitlist && Number.isFinite(checkinDueAt) && checkinDueAt <= Date.now();

  const toggleShareExpand = (id: string) => {
    setExpandedShareIds((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      {/* Greeting row */}
      <header className="flex flex-col justify-between gap-3 sm:flex-row sm:items-end">
        <div>
          <p className="font-mono-num text-xs text-[#52655e]">
            {user.student_ref} · {user.email}
            {user.is_minor ? ` · ${STRINGS.auth.minorTag}` : ''}
          </p>
          <h1 className="mt-1 text-2xl font-bold tracking-tight text-[#132620] sm:text-3xl">
            {STRINGS.home.greetingPrefix} {user.display_name}
          </h1>
        </div>
        <button
          type="button"
          onClick={onSignOut}
          className="inline-flex min-h-[40px] shrink-0 items-center gap-1.5 self-start rounded-lg px-2.5 py-2 text-xs font-medium text-[#52655e] transition-colors duration-150 hover:bg-[#eef1ef] hover:text-[#132620] whitespace-nowrap focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1a6354]"
        >
          <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
          <span>{STRINGS.brand.signOut}</span>
        </button>
      </header>

      {isAishaDemo && (
        <section
          aria-labelledby="aisha-demo-heading"
          className="flex flex-col gap-4 rounded-xl border border-[#cfe4dc] bg-[#f0f8f5] p-5 sm:flex-row sm:items-center sm:justify-between"
        >
          <div className="max-w-prose">
            <h2 id="aisha-demo-heading" className="text-sm font-bold text-[#132620]">
              {STRINGS.demoFlow.heading}
            </h2>
            <p className="mt-1 text-sm leading-relaxed text-[#42564f]">
              {STRINGS.demoFlow.description}
            </p>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('/intake')}
            className="min-h-[44px] shrink-0 rounded-lg bg-[#1a6354] px-4 py-2 text-sm font-semibold text-white transition-colors duration-150 hover:bg-[#144f43] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1a6354]"
          >
            {STRINGS.demoFlow.startButton}
          </button>
        </section>
      )}

      {/* Primary focal card: Waiting list status + session summary */}
      <section
        aria-labelledby="waitlist-status-heading"
        className="overflow-hidden rounded-xl border border-[#e1e6e3] bg-white"
      >
        <div className="p-6 sm:p-7">
          {user.is_minor && (
            <div
              role="note"
              className="mb-5 flex items-start gap-3 rounded-lg bg-[#f3f5f4] px-4 py-3 text-sm text-[#132620]"
            >
              <Info className="mt-0.5 h-4 w-4 shrink-0 text-[#1a6354]" aria-hidden="true" />
              <div>
                <p className="font-semibold">{STRINGS.home.minorNoticeTitle}</p>
                <p className="mt-0.5 text-xs leading-relaxed text-[#52655e]">
                  {STRINGS.home.minorNoticeBody}
                </p>
              </div>
            </div>
          )}

          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 id="waitlist-status-heading" className="text-xs font-semibold text-[#52655e]">
              {STRINGS.home.waitlistHeading}
            </h2>
            {entry && (
              <span className="text-xs font-medium text-[#52655e]">
                {entry.worse_flag || entry.adviser_priority === 'high'
                  ? STRINGS.home.priorityTierLabel
                  : STRINGS.home.standardTierLabel}
              </span>
            )}
          </div>

          {!entry ? (
            <div className="mt-2.5 max-w-prose space-y-1.5">
              <p className="text-lg font-bold text-[#132620]">
                {hasActiveRequest
                  ? STRINGS.home.applicationInProgressTitle
                  : STRINGS.home.noEntryTitle}
              </p>
              <p className="text-sm leading-relaxed text-[#52655e]">
                {hasActiveRequest
                  ? STRINGS.home.applicationInProgressBody
                  : STRINGS.home.noEntryBody}
              </p>
            </div>
          ) : (
            <>
              <div className="mt-2 flex items-center gap-2.5">
                <CheckCircle2 className="h-5 w-5 shrink-0 text-[#1a6354]" aria-hidden="true" />
                <p className="text-xl font-bold tracking-tight text-[#132620]">
                  {STRINGS.home.statusLabels[entry.status]}
                </p>
              </div>
              {entry.status === 'awaiting_approval' && (
                <p className="mt-2 max-w-prose text-sm leading-relaxed text-[#52655e]">
                  {STRINGS.home.awaitingApprovalHint}
                </p>
              )}
              {isOnWaitlist && (
                <div
                  role={isCheckinDue ? 'alert' : 'status'}
                  className={`mt-4 flex flex-col gap-3 rounded-lg border px-4 py-3 sm:flex-row sm:items-center sm:justify-between ${
                    isCheckinDue
                      ? 'border-[#f3d28b] bg-[#fffbeb] text-[#78350f]'
                      : 'border-[#cfe4dc] bg-[#f0f8f5] text-[#164b3e]'
                  }`}
                >
                  <div className="flex items-start gap-3">
                    <BellRing className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                    <div>
                      <p className="text-sm font-semibold">
                        {isCheckinDue
                          ? STRINGS.home.checkinDueTitle
                          : STRINGS.home.checkinReminderTitle}
                      </p>
                      <p className="mt-0.5 text-xs leading-relaxed">
                        {isCheckinDue
                          ? STRINGS.home.checkinDueBody
                          : STRINGS.home.checkinReminderBody}
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => onNavigate('/checkin')}
                    className="min-h-[40px] shrink-0 self-start rounded-lg bg-[#1a6354] px-4 py-2 text-xs font-semibold text-white transition-colors duration-150 hover:bg-[#144f43] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1a6354] sm:self-auto"
                  >
                    {STRINGS.home.checkinNowCta}
                  </button>
                </div>
              )}

              <dl
                className={`mt-5 grid grid-cols-1 gap-4 border-t border-[#e1e6e3] pt-5 text-sm ${
                  bookedSlot ? 'sm:grid-cols-3' : 'sm:grid-cols-2'
                }`}
              >
                <div>
                  <dt className="text-xs text-[#52655e]">{STRINGS.home.joinedLabel}</dt>
                  <dd className="mt-1 font-mono-num font-medium text-[#132620]">
                    {formatIstDateTime(entry.joined_at)}
                  </dd>
                </div>
                <div>
                  <dt className="text-xs text-[#52655e]">{STRINGS.home.nextCheckinLabel}</dt>
                  <dd className="mt-1 font-mono-num font-medium text-[#132620]">
                    {entry.next_checkin_due_at
                      ? formatIstDateTime(entry.next_checkin_due_at)
                      : STRINGS.home.pendingReviewSchedule}
                  </dd>
                </div>
                {bookedSlot && (
                  <div>
                    <dt className="text-xs text-[#52655e]">{STRINGS.home.bookedSessionHeading}</dt>
                    <dd className="mt-1 font-medium text-[#132620]">
                      <span>{bookedSlot.counsellor_label}</span>
                      <span className="mt-0.5 block font-mono-num text-xs text-[#52655e]">
                        {formatIstDateTime(bookedSlot.starts_at)}
                      </span>
                    </dd>
                  </div>
                )}
              </dl>
            </>
          )}
        </div>

        {/* Grounded card footer for actions */}
        <div className="flex flex-wrap items-center gap-3 border-t border-[#e1e6e3] bg-[#fafbfa] px-6 py-4 sm:px-7">
          {!entry ? (
            <>
              <button
                type="button"
                onClick={() => onNavigate('/intake')}
                className="inline-flex min-h-[44px] items-center gap-2 rounded-lg bg-[#1a6354] px-5 py-2 text-sm font-semibold text-white transition-colors duration-150 hover:bg-[#144f43] whitespace-nowrap focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1a6354]"
              >
                <span>{STRINGS.home.startIntakeCta}</span>
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </button>
              {pendingReq && (
                <button
                  type="button"
                  onClick={() => onOpenConsent(pendingReq.id)}
                  className="inline-flex min-h-[44px] items-center rounded-lg border border-[#e1e6e3] bg-white px-4 py-2 text-sm font-medium text-[#132620] transition-colors duration-150 hover:bg-[#f3f5f4] whitespace-nowrap focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1a6354]"
                >
                  {pendingReq.status === 'clarification_requested'
                    ? STRINGS.home.reviewClarificationCta
                    : STRINGS.home.reviewPendingConsent}
                </button>
              )}
              {requests.length > 0 && (
                <button
                  type="button"
                  onClick={() => onNavigate('/track')}
                  className="min-h-[44px] rounded-lg border border-[#e1e6e3] bg-white px-4 py-2 text-sm font-medium text-[#132620] transition-colors duration-150 hover:bg-[#f3f5f4] whitespace-nowrap focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1a6354]"
                >
                  {STRINGS.home.trackApplicationCta}
                </button>
              )}
            </>
          ) : (
            <>
              <button
                type="button"
                onClick={() => onNavigate('/checkin')}
                className="min-h-[44px] rounded-lg bg-[#1a6354] px-5 py-2 text-sm font-semibold text-white transition-colors duration-150 hover:bg-[#144f43] whitespace-nowrap focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1a6354]"
              >
                {STRINGS.nav.checkin}
              </button>
              <button
                type="button"
                onClick={() => onNavigate('/track')}
                className="min-h-[44px] rounded-lg border border-[#e1e6e3] bg-white px-4 py-2 text-sm font-medium text-[#132620] transition-colors duration-150 hover:bg-[#f3f5f4] whitespace-nowrap focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1a6354]"
              >
                {STRINGS.nav.applicationTracker}
              </button>
              {bookedSlot && (
                <button
                  type="button"
                  onClick={() => onNavigate('/brief')}
                  className="inline-flex min-h-[44px] items-center gap-2 rounded-lg border border-[#e1e6e3] bg-white px-4 py-2 text-sm font-medium text-[#132620] transition-colors duration-150 hover:bg-[#f3f5f4] whitespace-nowrap focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1a6354]"
                >
                  <FileText className="h-4 w-4 text-[#1a6354]" aria-hidden="true" />
                  <span>{STRINGS.home.openBriefCta}</span>
                </button>
              )}
              {pendingReq && (
                <button
                  type="button"
                  onClick={() => onOpenConsent(pendingReq.id)}
                  className="min-h-[44px] rounded-lg border border-[#e1e6e3] bg-white px-4 py-2 text-sm font-medium text-[#132620] transition-colors duration-150 hover:bg-[#f3f5f4] whitespace-nowrap focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1a6354]"
                >
                  {pendingReq.status === 'clarification_requested'
                    ? STRINGS.home.reviewClarificationCta
                    : STRINGS.home.reviewPendingConsent}
                </button>
              )}
              {entry.status !== 'withdrawn' && (
                <button
                  type="button"
                  onClick={() => onNavigate('/withdraw')}
                  className="min-h-[44px] rounded-lg px-2 py-2 text-xs font-medium text-[#52655e] underline underline-offset-4 transition-colors duration-150 hover:text-[#132620] whitespace-nowrap sm:ml-auto focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1a6354]"
                >
                  {STRINGS.home.withdrawLink}
                </button>
              )}
            </>
          )}
        </div>
      </section>

      {/* Side-by-side secondary cards: Updates + Shared requests & consent */}
      <div className="grid grid-cols-1 items-stretch gap-6 md:grid-cols-2">
        {/* Updates feed */}
        <section aria-labelledby="notifications-heading" className="flex flex-col space-y-3">
          <h2 id="notifications-heading" className="text-base font-bold text-[#132620]">
            {STRINGS.home.notificationsHeading}
          </h2>
          <div className="flex-1 rounded-xl border border-[#e1e6e3] bg-white">
            {notifications.length === 0 ? (
              <p className="px-6 py-5 text-sm text-[#52655e]">{STRINGS.home.noNotificationsBody}</p>
            ) : (
              <ul className="divide-y divide-[#e1e6e3]">
                {notifications.map((n) => (
                  <li key={n.id} className="px-6 py-4 text-sm">
                    <div className="flex flex-col justify-between gap-2.5 sm:flex-row sm:items-start">
                      <div className="min-w-0">
                        <p className="font-semibold text-[#132620]">{n.title}</p>
                        <p className="mt-1 leading-relaxed text-[#52655e]">{n.body}</p>
                      </div>
                      <div className="flex shrink-0 items-center gap-3 sm:flex-col sm:items-end sm:gap-1.5">
                        <span className="font-mono-num text-xs text-[#52655e] whitespace-nowrap">
                          {formatIstDateTime(n.created_at)}
                        </span>
                        {n.read_at ? (
                          <span className="text-xs text-[#52655e]">{STRINGS.home.readLabel}</span>
                        ) : (
                          <button
                            type="button"
                            onClick={() => void onMarkRead(n.id)}
                            className="min-h-[36px] rounded-lg border border-[#e1e6e3] bg-white px-3 py-1 text-xs font-medium text-[#132620] transition-colors duration-150 hover:bg-[#f3f5f4] whitespace-nowrap focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1a6354]"
                          >
                            {STRINGS.home.markRead}
                          </button>
                        )}
                      </div>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </section>

        {/* Shared requests & consent record */}
        <section aria-labelledby="shares-heading" className="flex flex-col space-y-3">
          <h2 id="shares-heading" className="text-base font-bold text-[#132620]">
            {STRINGS.home.sharesHeading}
          </h2>
          <div className="flex-1 rounded-xl border border-[#e1e6e3] bg-white">
            {shares.length === 0 ? (
              <p className="px-6 py-5 text-sm text-[#52655e]">{STRINGS.home.noSharesBody}</p>
            ) : (
              <ul className="divide-y divide-[#e1e6e3]">
                {shares.map((share) => {
                  const recipientLabel =
                    STRINGS.home.recipientLabels[share.recipient_code] ?? share.recipient_code;
                  const statusLabel =
                    STRINGS.home.shareStatusLabels[
                      share.status as keyof typeof STRINGS.home.shareStatusLabels
                    ] ?? share.status;
                  const noteText = share.approved_text || share.draft_text;
                  const isLong = noteText.length > NOTE_PREVIEW_LIMIT;
                  const expanded = Boolean(expandedShareIds[share.id]);
                  const displayedText =
                    isLong && !expanded
                      ? `${noteText.slice(0, NOTE_PREVIEW_LIMIT).trimEnd()}…`
                      : noteText;

                  return (
                    <li key={share.id} className="px-6 py-4 text-sm">
                      <div className="flex flex-wrap items-baseline justify-between gap-2">
                        <span className="font-semibold text-[#132620]">{recipientLabel}</span>
                        <span className="font-mono-num text-xs text-[#52655e]">
                          {statusLabel}
                          {share.sn_number ? ` · ${share.sn_number}` : ''}
                        </span>
                      </div>
                      <p className="mt-1.5 leading-relaxed text-[#52655e]">{displayedText}</p>
                      {isLong && (
                        <button
                          type="button"
                          onClick={() => toggleShareExpand(share.id)}
                          className="mt-1.5 rounded text-xs font-medium text-[#1a6354] underline underline-offset-4 hover:text-[#144f43] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1a6354]"
                        >
                          {expanded ? STRINGS.home.hideFullNote : STRINGS.home.showFullNote}
                        </button>
                      )}
                      {share.clarification_note && (
                        <div className="mt-2.5 rounded-lg border border-[#fde68a] bg-[#fffbeb] px-3 py-2 text-xs text-[#92400e]">
                          <p>
                            <span className="font-semibold">
                              {STRINGS.home.clarificationPrefix}
                            </span>{' '}
                            {share.clarification_note}
                          </p>
                          {share.status === 'clarification_requested' && (
                            <button
                              type="button"
                              onClick={() => onOpenConsent(share.request_id)}
                              className="mt-1.5 font-semibold text-[#1a6354] underline underline-offset-4 hover:text-[#144f43]"
                            >
                              {STRINGS.home.reviewClarificationCta}
                            </button>
                          )}
                        </div>
                      )}
                      {share.decline_reason && (
                        <p className="mt-2 text-xs text-[#92400e]">
                          {STRINGS.consent.declinedReasonPrefix} {share.decline_reason}
                        </p>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        </section>
      </div>
    </div>
  );
}
