import { Check, Clock, Users } from 'lucide-react';
import { BLOCK_CODES, DAYS_OF_WEEK, type BlockCode } from '../../lib/availability';
import { api } from '../../lib/api';
import { formatIstDateTime } from '../../lib/time';
import { STRINGS } from '../../strings/en';
import type {
  AdviserAvailabilityOverview,
  AdviserQueueResponse,
  AdviserWorkloadsResponse,
  StudentUser,
} from '../../types';

interface AdviserCalendarTabProps {
  user: StudentUser;
  queueData: AdviserQueueResponse | null;
  availabilityOverview: AdviserAvailabilityOverview | null;
  workloads: AdviserWorkloadsResponse | null;
  busy: boolean;
  runAdviserAction: (fn: () => Promise<unknown>, successMessage: string) => Promise<void>;
}

export function AdviserCalendarTab({
  user,
  queueData,
  availabilityOverview,
  workloads,
  busy,
  runAdviserAction,
}: AdviserCalendarTabProps) {
  const nowIso = availabilityOverview?.now_utc ?? queueData?.now_utc ?? '';
  const slots = availabilityOverview?.slots ?? [];
  const offers = availabilityOverview?.offers ?? [];

  const bookedUpcoming = slots.filter(
    (s) => s.status === 'booked' && (!nowIso || s.starts_at >= nowIso),
  );

  const myWorkload = workloads?.advisers.find((a) => a.adviser_ref === user.student_ref);
  const unresolvedFollowups =
    (queueData?.counts.worse_checkins ?? 0) + (queueData?.counts.dept_followups ?? 0);

  const toggleMyBlock = (day: number, block: BlockCode, currentVal: boolean) => {
    void runAdviserAction(
      () =>
        api.adviserUpdateCalendar(user.student_ref, {
          available_blocks: [{ day_of_week: day, block_code: block, available: !currentVal }],
        }),
      'Your working block availability was updated.',
    );
  };

  return (
    <div
      role="tabpanel"
      id="adviser-panel-calendar"
      aria-labelledby="adviser-tab-calendar"
      className="space-y-6"
    >
      {/* Adviser Workload & Capacity Strip */}
      <section aria-labelledby="calendar-workload-heading" className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 id="calendar-workload-heading" className="text-sm font-bold text-[#132620]">
            Adviser workload &amp; appointment capacity
          </h2>
          <span className="text-xs text-[#52655e]">Timezone: Asia/Kolkata (IST)</span>
        </div>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
          <div className="rounded-xl border border-[#e1e6e3] bg-white p-4">
            <span className="block text-xs text-[#52655e]">Open tasks</span>
            <span className="font-mono-num mt-1 block text-xl font-bold text-[#132620]">
              {queueData?.counts.all_open ?? 0}
            </span>
          </div>
          <div className="rounded-xl border border-[#e1e6e3] bg-white p-4">
            <span className="block text-xs text-[#52655e]">Overdue tasks</span>
            <span className="font-mono-num mt-1 block text-xl font-bold text-[#991b1b]">
              {queueData?.counts.overdue ?? 0}
            </span>
          </div>
          <div className="rounded-xl border border-[#e1e6e3] bg-white p-4">
            <span className="block text-xs text-[#52655e]">Upcoming sessions</span>
            <span className="font-mono-num mt-1 block text-xl font-bold text-[#1a6354]">
              {bookedUpcoming.length}
            </span>
          </div>
          <div className="rounded-xl border border-[#e1e6e3] bg-white p-4">
            <span className="block text-xs text-[#52655e]">Unresolved follow-ups</span>
            <span className="font-mono-num mt-1 block text-xl font-bold text-[#92400e]">
              {unresolvedFollowups}
            </span>
          </div>
          <div className="rounded-xl border border-[#e1e6e3] bg-white p-4">
            <span className="block text-xs text-[#52655e]">Your capacity</span>
            <span className="font-mono-num mt-1 block text-xl font-bold text-[#132620]">
              {myWorkload ? `${myWorkload.open_tasks}/${myWorkload.max_concurrent_tasks}` : '—'}
            </span>
          </div>
        </div>
      </section>

      <div className="grid gap-6 lg:grid-cols-2">
        {/* Adviser Working Hours & Availability Grid */}
        <section
          aria-labelledby="calendar-my-hours-heading"
          className="space-y-3 rounded-xl border border-[#e1e6e3] bg-white p-5"
        >
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Clock className="h-4 w-4 text-[#1a6354]" aria-hidden="true" />
              <h2 id="calendar-my-hours-heading" className="text-sm font-bold text-[#132620]">
                Your working hours &amp; unavailable periods
              </h2>
            </div>
            {myWorkload && (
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
                className={`min-h-[30px] rounded-md border px-2.5 text-xs font-semibold ${
                  myWorkload.is_available_for_assignment
                    ? 'border-[#cfe4dc] bg-[#f0f8f5] text-[#164b3e]'
                    : 'border-[#e1e6e3] bg-[#fafbfa] text-[#52655e]'
                }`}
              >
                {myWorkload.is_available_for_assignment ? 'Available for assignment' : 'Paused'}
              </button>
            )}
          </div>

          {myWorkload && (
            <div className="space-y-2 pt-1">
              <div className="grid grid-cols-6 gap-1.5 text-[11px] font-semibold text-[#52655e]">
                <div />
                {DAYS_OF_WEEK.map((d, idx) => (
                  <div key={d} className="text-center">
                    {STRINGS.availability.dayNames[idx].slice(0, 3)}
                  </div>
                ))}
              </div>
              {BLOCK_CODES.map((block) => (
                <div key={block} className="grid grid-cols-6 items-center gap-1.5">
                  <div className="pr-1">
                    <p className="text-xs font-semibold text-[#132620]">
                      {STRINGS.availability.blockNames[block]}
                    </p>
                    <p className="font-mono-num text-[10px] text-[#52655e]">
                      {STRINGS.availability.blockHours[block]}
                    </p>
                  </div>
                  {DAYS_OF_WEEK.map((day) => {
                    const cell = myWorkload.available_blocks.find(
                      (b) => b.day_of_week === day && b.block_code === block,
                    );
                    const active = Boolean(cell?.available);
                    return (
                      <button
                        key={`${day}-${block}`}
                        type="button"
                        disabled={busy}
                        aria-pressed={active}
                        onClick={() => toggleMyBlock(day, block, active)}
                        className={`flex min-h-[34px] items-center justify-center rounded-md border text-xs font-semibold ${
                          active
                            ? 'border-[#1a6354] bg-[#1a6354] text-white'
                            : 'border-[#e1e6e3] bg-[#fafbfa] text-[#52655e]'
                        }`}
                      >
                        {active ? <Check className="h-3.5 w-3.5" aria-hidden="true" /> : 'Off'}
                      </button>
                    );
                  })}
                </div>
              ))}
            </div>
          )}
        </section>

        {/* Students Waiting for Matching & Offer Confirmations */}
        <section
          aria-labelledby="calendar-offers-heading"
          className="space-y-3 rounded-xl border border-[#e1e6e3] bg-white p-5"
        >
          <div className="flex items-center gap-2">
            <Users className="h-4 w-4 text-[#1a6354]" aria-hidden="true" />
            <h2 id="calendar-offers-heading" className="text-sm font-bold text-[#132620]">
              Recent slot offers &amp; confirmations
            </h2>
          </div>

          {offers.length === 0 ? (
            <p className="text-xs text-[#52655e]">No slot offers yet.</p>
          ) : (
            <ul className="max-h-[300px] divide-y divide-[#e1e6e3] overflow-y-auto text-xs">
              {offers.map((offer) => (
                <li
                  key={offer.id}
                  className="flex flex-wrap items-center justify-between gap-2 py-2.5"
                >
                  <div>
                    <p className="font-semibold text-[#132620]">
                      {offer.display_name || offer.student_ref} · {offer.counsellor_label}
                    </p>
                    <p className="font-mono-num text-[11px] text-[#52655e]">
                      {offer.starts_at ? formatIstDateTime(offer.starts_at) : '—'}
                      {' · '}
                      Expires {formatIstDateTime(offer.expires_at)}
                    </p>
                  </div>
                  <span className="rounded-md border border-[#e1e6e3] bg-[#fafbfa] px-2 py-0.5 font-semibold capitalize text-[#132620]">
                    {offer.status}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </div>
  );
}
