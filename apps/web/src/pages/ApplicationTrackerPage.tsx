import { Activity, ArrowRight, Check, Clock3, Film, TicketCheck } from 'lucide-react';
import { formatIstDateTime } from '../lib/time';
import { STRINGS } from '../strings/en';
import { PrioritySimulation } from '../components/PrioritySimulation';
import type { ActiveOffer, WaitlistMeResponse } from '../types';
import type { AvailabilityCell } from '../lib/availability';
import type { AppRoute } from '../components/TopBar';

interface ApplicationTrackerPageProps {
  waitlist: WaitlistMeResponse | null;
  activeOffer: ActiveOffer | null;
  availabilityBlocks: AvailabilityCell[];
  isLoading: boolean;
  hasLoadError: boolean;
  onRefresh: () => void;
  onNavigate: (route: AppRoute) => void;
  onOpenConsent: (requestId: string) => void;
}

const STEPS = STRINGS.tracker.steps;

export function ApplicationTrackerPage({
  waitlist,
  activeOffer,
  availabilityBlocks,
  isLoading,
  hasLoadError,
  onRefresh,
  onNavigate,
  onOpenConsent,
}: ApplicationTrackerPageProps) {
  const entry = waitlist?.entry ?? null;
  const requests =
    waitlist?.requests
      .slice()
      .sort((left, right) => Date.parse(right.created_at) - Date.parse(left.created_at)) ?? [];
  const latestRequest = requests[0];
  const needsConsent = Boolean(
    latestRequest &&
    (['pending_consent', 'clarification_requested'].includes(latestRequest.status) ||
      latestRequest.shares.some((share) =>
        ['pending_approval', 'clarification_requested'].includes(share.status),
      )),
  );
  const isBooked = Boolean(waitlist?.booked_slot) || entry?.status === 'booked';
  const hasOffer = Boolean(activeOffer) || entry?.status === 'offered';
  const isWaiting = entry?.status === 'waiting';
  const isWithdrawn = entry?.status === 'withdrawn';

  const currentStep = isWithdrawn
    ? 3
    : isBooked
      ? 4
      : hasOffer
        ? 4
        : isWaiting
          ? 3
          : entry?.status === 'awaiting_approval'
            ? 2
            : needsConsent
              ? 1
              : latestRequest
                ? 2
                : 0;

  const statusLabel = isBooked
    ? STRINGS.tracker.booked
    : hasOffer
      ? STRINGS.tracker.offered
      : isWaiting
        ? STRINGS.tracker.waiting
        : entry?.status === 'awaiting_approval'
          ? STRINGS.tracker.adviserReview
          : entry?.status === 'withdrawn'
            ? STRINGS.tracker.withdrawn
            : needsConsent
              ? STRINGS.tracker.chooseSharing
              : latestRequest
                ? STRINGS.tracker.requestSubmitted
                : STRINGS.tracker.noApplicationTitle;

  const queue = waitlist?.queue;
  const position = queue?.position ?? null;
  const waitingCount = queue?.waiting_count;
  const queueProgress =
    position && waitingCount
      ? Math.max(0, Math.min(100, Math.round(((waitingCount - position + 1) / waitingCount) * 100)))
      : 0;
  const availableBlocks = availabilityBlocks.filter((block) => block.available).length;

  if (isLoading) {
    return (
      <section className="mx-auto w-full max-w-5xl rounded-2xl border border-[#e1e6e3] bg-white p-8">
        <p role="status" className="flex items-center gap-2 text-sm text-[#52655e]">
          <Activity className="h-4 w-4 animate-pulse text-[#1a6354]" aria-hidden="true" />
          {STRINGS.tracker.loading}
        </p>
      </section>
    );
  }

  if (!waitlist) {
    return (
      <section className="mx-auto w-full max-w-5xl rounded-2xl border border-[#e1e6e3] bg-white p-8">
        <div role="alert" className="flex flex-wrap items-center justify-between gap-4">
          <p className="text-sm text-[#52655e]">{STRINGS.tracker.loadError}</p>
          <button
            type="button"
            onClick={onRefresh}
            className="min-h-[44px] rounded-lg bg-[#1a6354] px-4 py-2 text-sm font-semibold text-white hover:bg-[#144f43]"
          >
            {STRINGS.tracker.retry}
          </button>
        </div>
      </section>
    );
  }

  return (
    <div className="mx-auto w-full max-w-5xl space-y-6">
      <header className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
        <div>
          <p className="flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.12em] text-[#1a6354]">
            <span className="relative flex h-2.5 w-2.5">
              <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-[#1a6354]/40" />
              <span className="relative inline-flex h-2.5 w-2.5 rounded-full bg-[#1a6354]" />
            </span>
            {STRINGS.tracker.liveLabel}
          </p>
          <h1 className="mt-2 text-3xl font-bold tracking-tight text-[#132620]">
            {STRINGS.tracker.heading}
          </h1>
          <p className="mt-2 max-w-2xl text-sm leading-relaxed text-[#52655e]">
            {STRINGS.tracker.subheading}
          </p>
        </div>
        <button
          type="button"
          onClick={() => onNavigate('/availability')}
          className="min-h-[44px] shrink-0 rounded-lg border border-[#cbd6d1] bg-white px-4 py-2 text-sm font-semibold text-[#132620] hover:bg-[#f3f5f4]"
        >
          {STRINGS.tracker.changeAvailability}
        </button>
      </header>

      {hasLoadError && (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#f3d28b] bg-[#fffbeb] px-4 py-3 text-sm text-[#78350f]"
        >
          <p>{STRINGS.tracker.refreshError}</p>
          <button
            type="button"
            onClick={onRefresh}
            className="min-h-[40px] rounded-lg border border-[#d6b766] px-3 py-1.5 font-semibold hover:bg-white"
          >
            {STRINGS.tracker.retry}
          </button>
        </div>
      )}

      <section
        aria-labelledby="tracker-progress-heading"
        className="overflow-hidden rounded-2xl border border-[#dce7e2] bg-white shadow-sm"
      >
        <div className="bg-gradient-to-br from-[#eef7f3] via-white to-[#f8f9f8] p-5 sm:p-7">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div>
              <h2 id="tracker-progress-heading" className="text-xs font-semibold text-[#52655e]">
                {STRINGS.home.waitlistHeading}
              </h2>
              <p className="mt-2 text-2xl font-bold text-[#132620]">{statusLabel}</p>
              {latestRequest && (
                <p className="mt-1 text-xs text-[#52655e]">
                  {STRINGS.tracker.submittedLabel}:{' '}
                  <span className="font-mono-num">
                    {formatIstDateTime(latestRequest.created_at)}
                  </span>
                </p>
              )}
            </div>
            <span className="inline-flex items-center gap-2 rounded-full border border-[#cfe4dc] bg-white px-3 py-2 text-xs font-semibold text-[#164b3e]">
              <Film className="h-4 w-4" aria-hidden="true" />
              {STRINGS.tracker.liveLabel}
            </span>
          </div>

          <ol className="mt-6 grid grid-cols-2 gap-2 sm:grid-cols-5">
            {STEPS.map((step, index) => {
              const isComplete =
                isBooked ||
                Boolean(latestRequest && index === 0) ||
                index < currentStep ||
                (isWithdrawn && index === 3);
              const isCurrent = !isBooked && !isWithdrawn && index === currentStep;
              return (
                <li
                  key={step}
                  aria-current={isCurrent ? 'step' : undefined}
                  className={`min-h-[88px] rounded-xl border border-dashed p-3 sm:p-3.5 ${
                    isCurrent
                      ? 'border-[#1a6354] bg-[#eef7f3]'
                      : isComplete
                        ? 'border-[#cfe4dc] bg-white'
                        : 'border-[#e1e6e3] bg-white/70'
                  }`}
                >
                  <span
                    className={`flex h-7 w-7 items-center justify-center rounded-full text-xs font-bold ${
                      isComplete || isCurrent
                        ? 'bg-[#1a6354] text-white'
                        : 'bg-[#f3f5f4] text-[#52655e]'
                    }`}
                  >
                    {isComplete ? <Check className="h-4 w-4" aria-hidden="true" /> : index + 1}
                  </span>
                  <span className="mt-2 block text-xs font-semibold leading-snug text-[#132620]">
                    {step}
                  </span>
                </li>
              );
            })}
          </ol>
        </div>

        <div className="grid gap-px border-t border-[#e1e6e3] bg-[#e1e6e3] sm:grid-cols-3">
          <div className="bg-white p-5">
            <p className="text-xs font-medium text-[#52655e]">{STRINGS.tracker.placeLabel}</p>
            <p className="mt-1 flex items-center gap-2 text-xl font-bold text-[#132620]">
              <TicketCheck className="h-5 w-5 text-[#1a6354]" aria-hidden="true" />
              {isBooked
                ? STRINGS.tracker.booked
                : hasOffer
                  ? STRINGS.tracker.offered
                  : position
                    ? `#${position}`
                    : entry
                      ? STRINGS.tracker.notInQueue
                      : '—'}
            </p>
            {isWaiting && position && (
              <p className="mt-1 text-xs text-[#52655e]">
                {position === 1
                  ? STRINGS.tracker.firstInLine
                  : `${position - 1} ${
                      position === 2 ? STRINGS.tracker.oneAhead : STRINGS.tracker.manyAhead
                    }`}
              </p>
            )}
            {entry?.status === 'awaiting_approval' && (
              <p className="mt-1 text-xs text-[#52655e]">{STRINGS.tracker.noPosition}</p>
            )}
            {isWaiting && position && waitingCount && (
              <div
                className="mt-3 h-2 overflow-hidden rounded-full bg-[#e7ece9]"
                role="progressbar"
                aria-label={STRINGS.tracker.placeLabel}
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={queueProgress}
                aria-valuetext={`Position ${position} of ${waitingCount}`}
              >
                <div
                  className="h-full rounded-full bg-[#1a6354] transition-[width] duration-700"
                  style={{ width: `${queueProgress}%` }}
                />
              </div>
            )}
          </div>
          <div className="bg-white p-5">
            <p className="text-xs font-medium text-[#52655e]">
              {STRINGS.tracker.waitingCountLabel}
            </p>
            <p className="mt-1 text-xl font-bold text-[#132620]">{queue?.waiting_count ?? '—'}</p>
            <p className="mt-1 text-xs text-[#52655e]">{STRINGS.tracker.trackerDisclaimer}</p>
          </div>
          <div className="bg-white p-5">
            <p className="text-xs font-medium text-[#52655e]">{STRINGS.tracker.openSlotsLabel}</p>
            <p className="mt-1 text-xl font-bold text-[#132620]">
              {queue?.open_slots_count ?? '—'}
            </p>
            <p className="mt-1 text-xs text-[#52655e]">
              {STRINGS.tracker.heldSlotsLabel}: {queue?.held_slots_count ?? '—'}
            </p>
          </div>
        </div>
      </section>

      <div className="grid gap-6 md:grid-cols-2">
        <section
          aria-labelledby="tracker-details-heading"
          className="rounded-2xl border border-[#e1e6e3] bg-white p-5 sm:p-6"
        >
          <h2 id="tracker-details-heading" className="text-base font-bold text-[#132620]">
            {isBooked
              ? STRINGS.tracker.bookedHeading
              : hasOffer
                ? STRINGS.tracker.offerHeading
                : needsConsent
                  ? STRINGS.tracker.chooseSharing
                  : STRINGS.tracker.requestStatusHeading}
          </h2>

          {waitlist.booked_slot ? (
            <dl className="mt-4 space-y-3 text-sm">
              <div>
                <dt className="text-xs text-[#52655e]">{STRINGS.tracker.bookedWith}</dt>
                <dd className="mt-1 font-semibold text-[#132620]">
                  {waitlist.booked_slot.counsellor_label}
                </dd>
              </div>
              <div>
                <dt className="text-xs text-[#52655e]">{STRINGS.home.bookedSessionHeading}</dt>
                <dd className="mt-1 font-mono-num text-[#132620]">
                  {formatIstDateTime(waitlist.booked_slot.starts_at)}
                </dd>
              </div>
            </dl>
          ) : activeOffer ? (
            <div className="mt-4 rounded-xl border border-[#cfe4dc] bg-[#f0f8f5] p-4">
              <p className="text-sm font-semibold text-[#164b3e]">
                {activeOffer.counsellor_label} · {formatIstDateTime(activeOffer.starts_at)}
              </p>
              <p className="mt-2 text-xs leading-relaxed text-[#52655e]">
                {STRINGS.tracker.offerExpires}:{' '}
                <span className="font-mono-num">{formatIstDateTime(activeOffer.expires_at)}</span>
              </p>
            </div>
          ) : hasOffer ? (
            <p className="mt-4 text-sm leading-relaxed text-[#52655e]">{STRINGS.tracker.offered}</p>
          ) : needsConsent && latestRequest ? (
            <div className="mt-4">
              <p className="text-sm leading-relaxed text-[#52655e]">
                {STRINGS.tracker.chooseSharing}
              </p>
              <button
                type="button"
                onClick={() => onOpenConsent(latestRequest.id)}
                className="mt-3 inline-flex min-h-[44px] items-center gap-2 rounded-lg bg-[#1a6354] px-4 py-2 text-sm font-semibold text-white hover:bg-[#144f43]"
              >
                {STRINGS.tracker.consentReview}
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
          ) : entry?.status === 'awaiting_approval' ? (
            <p className="mt-4 text-sm leading-relaxed text-[#52655e]">
              {STRINGS.tracker.adviserReview}
            </p>
          ) : isWaiting ? (
            <p className="mt-4 text-sm leading-relaxed text-[#52655e]">
              {STRINGS.tracker.queueNote}
            </p>
          ) : entry?.status === 'withdrawn' ? (
            <p className="mt-4 text-sm leading-relaxed text-[#52655e]">
              {STRINGS.tracker.withdrawn}
            </p>
          ) : latestRequest ? (
            <div className="mt-4 flex items-start gap-3 text-sm leading-relaxed text-[#52655e]">
              <Clock3 className="mt-0.5 h-4 w-4 shrink-0 text-[#1a6354]" aria-hidden="true" />
              <p>{STRINGS.tracker.adviserReview}</p>
            </div>
          ) : (
            <div className="mt-4">
              <p className="text-sm leading-relaxed text-[#52655e]">
                {STRINGS.tracker.noApplicationBody}
              </p>
              <button
                type="button"
                onClick={() => onNavigate('/intake')}
                className="mt-3 inline-flex min-h-[44px] items-center gap-2 rounded-lg bg-[#1a6354] px-4 py-2 text-sm font-semibold text-white hover:bg-[#144f43]"
              >
                {STRINGS.tracker.startApplication}
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
          )}
        </section>

        <section
          aria-labelledby="tracker-availability-heading"
          className="rounded-2xl border border-[#e1e6e3] bg-white p-5 sm:p-6"
        >
          <h2 id="tracker-availability-heading" className="text-base font-bold text-[#132620]">
            {STRINGS.tracker.availabilityHeading}
          </h2>
          <p className="mt-2 text-sm leading-relaxed text-[#52655e]">
            {STRINGS.tracker.availabilityHint}
          </p>
          <div className="mt-4 flex items-center justify-between gap-3 rounded-xl bg-[#f3f5f4] px-4 py-3">
            <span className="text-sm text-[#52655e]">{STRINGS.availability.heading}</span>
            <span className="whitespace-nowrap text-sm font-semibold text-[#132620]">
              {availableBlocks}{' '}
              {availableBlocks === 1
                ? STRINGS.tracker.oneAvailableBlock
                : STRINGS.tracker.manyAvailableBlocks}
            </span>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('/availability')}
            className="mt-4 min-h-[44px] rounded-lg border border-[#cbd6d1] px-4 py-2 text-sm font-semibold text-[#132620] hover:bg-[#f3f5f4]"
          >
            {STRINGS.tracker.changeAvailability}
          </button>
        </section>
      </div>

      <PrioritySimulation />

      {requests.length > 0 && (
        <section
          aria-labelledby="tracker-request-history-heading"
          className="rounded-2xl border border-[#e1e6e3] bg-white p-5 sm:p-6"
        >
          <div className="mb-4">
            <h2 id="tracker-request-history-heading" className="text-base font-bold text-[#132620]">
              {STRINGS.tracker.requestHistoryHeading}
            </h2>
            <p className="mt-1 text-sm leading-relaxed text-[#52655e]">
              {STRINGS.tracker.requestHistoryHint}
            </p>
          </div>
          <ol className="space-y-4">
            {requests.map((request) => {
              const requestStatus =
                STRINGS.tracker.requestStatuses[
                  request.status as keyof typeof STRINGS.tracker.requestStatuses
                ] ?? STRINGS.tracker.unknownRequestStatus;
              const requestNeedsConsent =
                ['pending_consent', 'pending_approval', 'clarification_requested'].includes(
                  request.status,
                ) ||
                request.shares.some((share) =>
                  ['pending_approval', 'clarification_requested'].includes(share.status),
                );
              return (
                <li
                  key={request.id}
                  className="rounded-xl border border-[#e1e6e3] bg-[#fbfcfb] p-4 sm:p-5"
                >
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <p className="text-sm font-bold text-[#132620]">{requestStatus}</p>
                      <p className="mt-1 text-xs text-[#52655e]">
                        {STRINGS.tracker.requestDateLabel}:{' '}
                        <time dateTime={request.created_at}>
                          {formatIstDateTime(request.created_at)}
                        </time>
                      </p>
                    </div>
                    {request.updated_at && (
                      <p className="text-xs text-[#52655e]">
                        {STRINGS.tracker.lastUpdatedLabel}:{' '}
                        <time dateTime={request.updated_at}>
                          {formatIstDateTime(request.updated_at)}
                        </time>
                      </p>
                    )}
                  </div>

                  {requestNeedsConsent && (
                    <button
                      type="button"
                      onClick={() => onOpenConsent(request.id)}
                      className="mt-3 inline-flex min-h-[44px] items-center gap-2 rounded-lg bg-[#1a6354] px-4 py-2 text-sm font-semibold text-white hover:bg-[#144f43]"
                    >
                      {STRINGS.tracker.consentReview}
                      <ArrowRight className="h-4 w-4" aria-hidden="true" />
                    </button>
                  )}

                  {request.shares.length > 0 && (
                    <ul className="mt-4 space-y-3">
                      {request.shares.map((share) => {
                        const shareStatus =
                          STRINGS.tracker.shareStatuses[
                            share.status as keyof typeof STRINGS.tracker.shareStatuses
                          ] ?? STRINGS.tracker.unknownShareStatus;
                        const followupStatus = share.department_followup_status
                          ? (STRINGS.tracker.followupStatuses[
                              share.department_followup_status as keyof typeof STRINGS.tracker.followupStatuses
                            ] ?? STRINGS.tracker.unknownFollowupStatus)
                          : null;
                        return (
                          <li
                            key={share.id}
                            className="rounded-lg border border-[#e1e6e3] bg-white p-3"
                          >
                            <div className="flex flex-wrap justify-between gap-2 text-sm">
                              <span className="font-semibold text-[#132620]">
                                {STRINGS.home.recipientLabels[share.recipient_code]}
                              </span>
                              <span className="font-medium text-[#52655e]">{shareStatus}</span>
                            </div>
                            {share.sent_at && (
                              <p className="mt-2 text-xs text-[#52655e]">
                                {STRINGS.tracker.sentLabel}:{' '}
                                <time dateTime={share.sent_at}>
                                  {formatIstDateTime(share.sent_at)}
                                </time>
                              </p>
                            )}
                            {share.last_dept_update_at && (
                              <p className="mt-2 text-xs text-[#52655e]">
                                {STRINGS.tracker.officeUpdateLabel}:{' '}
                                <time dateTime={share.last_dept_update_at}>
                                  {formatIstDateTime(share.last_dept_update_at)}
                                </time>
                              </p>
                            )}
                            {followupStatus && (
                              <p className="mt-2 text-xs font-medium text-[#52655e]">
                                {STRINGS.tracker.officeFollowupLabel}: {followupStatus}
                              </p>
                            )}
                            {share.department_followup_resolved_at && (
                              <p className="mt-1 text-xs text-[#52655e]">
                                {STRINGS.tracker.officeResolvedLabel}:{' '}
                                <time dateTime={share.department_followup_resolved_at}>
                                  {formatIstDateTime(share.department_followup_resolved_at)}
                                </time>
                              </p>
                            )}
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </li>
              );
            })}
          </ol>
        </section>
      )}
    </div>
  );
}
