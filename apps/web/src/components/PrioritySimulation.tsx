import { ArrowDownUp, FilePlus2, RotateCcw } from 'lucide-react';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { STRINGS } from '../strings/en';

type SimulatedPriority = 'Critical' | 'High' | 'Medium' | 'Low';

interface SimulatedApplication {
  id: string;
  waitingDays: number;
  priority: SimulatedPriority;
  fifoOrder: number;
}

interface PriorityComparison {
  action: 'priority_change' | 'registration';
  before: SimulatedApplication[];
  after: SimulatedApplication[];
  applicationId: string;
  fromPosition: number | null;
  toPosition: number;
  oldPriority: SimulatedPriority | null;
  newPriority: SimulatedPriority;
}

const PRIORITIES: SimulatedPriority[] = ['Critical', 'High', 'Medium', 'Low'];
const PRIORITY_RANK: Record<SimulatedPriority, number> = {
  Critical: 0,
  High: 1,
  Medium: 2,
  Low: 3,
};
const PRIORITY_STYLES: Record<SimulatedPriority, string> = {
  Critical: 'border-[#efb1b1] bg-[#fff1f1] text-[#7f1d1d]',
  High: 'border-[#f3d28b] bg-[#fffbeb] text-[#92400e]',
  Medium: 'border-[#c7d2fe] bg-[#eef2ff] text-[#3730a3]',
  Low: 'border-[#cfe4dc] bg-[#f0f8f5] text-[#164b3e]',
};

const SAMPLE_APPLICATIONS: SimulatedApplication[] = [
  { id: 'SIM-1041', waitingDays: 28, priority: 'High', fifoOrder: 1 },
  { id: 'SIM-1042', waitingDays: 18, priority: 'High', fifoOrder: 2 },
  { id: 'SIM-1043', waitingDays: 14, priority: 'Medium', fifoOrder: 3 },
  { id: 'SIM-1044', waitingDays: 9, priority: 'Medium', fifoOrder: 4 },
  { id: 'SIM-1045', waitingDays: 7, priority: 'Low', fifoOrder: 5 },
  { id: 'SIM-1046', waitingDays: 3, priority: 'Low', fifoOrder: 6 },
];

function sortApplications(applications: SimulatedApplication[]): SimulatedApplication[] {
  return [...applications].sort(
    (left, right) =>
      PRIORITY_RANK[left.priority] - PRIORITY_RANK[right.priority] ||
      left.fifoOrder - right.fifoOrder,
  );
}

function cloneSampleApplications(): SimulatedApplication[] {
  return SAMPLE_APPLICATIONS.map((application) => ({ ...application }));
}

export function PrioritySimulation() {
  const [applications, setApplications] = useState(cloneSampleApplications);
  const [comparison, setComparison] = useState<PriorityComparison | null>(null);
  const [complaintPriority, setComplaintPriority] = useState<SimulatedPriority>('Critical');
  const orderedApplications = useMemo(() => sortApplications(applications), [applications]);
  const rowElements = useRef(new Map<string, HTMLLIElement>());
  const previousPositions = useRef(new Map<string, number>());
  const animationFrame = useRef<number | null>(null);

  useLayoutEffect(() => {
    if (animationFrame.current !== null) {
      window.cancelAnimationFrame(animationFrame.current);
      animationFrame.current = null;
      for (const element of rowElements.current.values()) {
        element.style.transition = '';
        element.style.transform = '';
      }
    }

    const currentPositions = new Map<string, number>();
    for (const [applicationId, element] of rowElements.current) {
      currentPositions.set(applicationId, element.getBoundingClientRect().top);
    }

    const prefersReducedMotion =
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
    if (previousPositions.current.size > 0 && !prefersReducedMotion) {
      const movingRows: Array<{ element: HTMLLIElement; offset: number }> = [];
      for (const [applicationId, element] of rowElements.current) {
        const previousTop = previousPositions.current.get(applicationId);
        const currentTop = currentPositions.get(applicationId);
        if (previousTop !== undefined && currentTop !== undefined && previousTop !== currentTop) {
          movingRows.push({ element, offset: previousTop - currentTop });
        }
      }

      if (movingRows.length > 0) {
        for (const { element, offset } of movingRows) {
          element.style.transition = 'none';
          element.style.transform = `translateY(${offset}px)`;
        }
        void movingRows[0].element.offsetHeight;
        animationFrame.current = window.requestAnimationFrame(() => {
          for (const { element } of movingRows) {
            element.style.transition = '';
            element.style.transform = '';
          }
          animationFrame.current = null;
        });
      }
    }
    previousPositions.current = currentPositions;
  }, [orderedApplications]);

  useEffect(
    () => () => {
      if (animationFrame.current !== null) {
        window.cancelAnimationFrame(animationFrame.current);
      }
    },
    [],
  );

  const changePriority = (applicationId: string, newPriority: SimulatedPriority) => {
    const application = applications.find((item) => item.id === applicationId);
    if (!application || application.priority === newPriority) return;

    const before = orderedApplications;
    const updatedApplications = applications.map((item) =>
      item.id === applicationId ? { ...item, priority: newPriority } : item,
    );
    const after = sortApplications(updatedApplications);
    setApplications(updatedApplications);
    setComparison({
      action: 'priority_change',
      before,
      after,
      applicationId,
      fromPosition: before.findIndex((item) => item.id === applicationId) + 1,
      toPosition: after.findIndex((item) => item.id === applicationId) + 1,
      oldPriority: application.priority,
      newPriority,
    });
  };

  const registerMockComplaint = () => {
    const applicationId = `SIM-${1041 + applications.length}`;
    const fifoOrder = Math.max(...applications.map((application) => application.fifoOrder)) + 1;
    const newApplication: SimulatedApplication = {
      id: applicationId,
      waitingDays: 0,
      priority: complaintPriority,
      fifoOrder,
    };
    const before = orderedApplications;
    const after = sortApplications([...applications, newApplication]);
    setApplications((current) => [...current, newApplication]);
    setComparison({
      action: 'registration',
      before,
      after,
      applicationId,
      fromPosition: null,
      toPosition: after.findIndex((application) => application.id === applicationId) + 1,
      oldPriority: null,
      newPriority: complaintPriority,
    });
  };

  const resetSimulation = () => {
    setApplications(cloneSampleApplications());
    setComparison(null);
    setComplaintPriority('Critical');
  };

  return (
    <section
      aria-labelledby="priority-simulation-heading"
      className="overflow-hidden rounded-2xl border border-[#cbd6d1] bg-white shadow-sm"
    >
      <div className="border-b border-[#e1e6e3] bg-gradient-to-br from-[#eef7f3] via-white to-[#f8f9f8] p-5 sm:p-6">
        <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-start">
          <div>
            <h2
              id="priority-simulation-heading"
              className="flex items-center gap-2 text-xl font-bold tracking-tight text-[#132620]"
            >
              <ArrowDownUp className="h-5 w-5 text-[#1a6354]" aria-hidden="true" />
              {STRINGS.prioritySimulation.heading}
            </h2>
            <p className="mt-2 max-w-2xl text-sm leading-relaxed text-[#52655e]">
              {STRINGS.prioritySimulation.subheading}
            </p>
          </div>
          <span className="inline-flex min-h-9 shrink-0 items-center rounded-full border border-[#cfe4dc] bg-white px-3 py-1.5 text-xs font-bold text-[#164b3e]">
            {STRINGS.prioritySimulation.modeLabel}
          </span>
        </div>
        <p className="mt-4 rounded-lg border border-[#e1e6e3] bg-white/80 px-3 py-2 text-xs leading-relaxed text-[#52655e]">
          {STRINGS.prioritySimulation.safetyNote}
        </p>
      </div>

      <div className="p-4 sm:p-6">
        <div className="mb-5 rounded-xl border border-[#cfe4dc] bg-[#f7fbf9] p-4">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
            <div>
              <label
                htmlFor="mock-complaint-priority"
                className="block text-xs font-semibold text-[#132620]"
              >
                {STRINGS.prioritySimulation.registrationPriorityLabel}
              </label>
              <p className="mt-1 text-xs leading-relaxed text-[#52655e]">
                {STRINGS.prioritySimulation.registrationHint}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <select
                id="mock-complaint-priority"
                aria-label={STRINGS.prioritySimulation.registrationPriorityLabel}
                value={complaintPriority}
                onChange={(event) =>
                  setComplaintPriority(event.target.value as SimulatedPriority)
                }
                className={`min-h-[40px] w-36 rounded-lg border px-3 text-xs font-bold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1a6354] ${PRIORITY_STYLES[complaintPriority]}`}
              >
                {PRIORITIES.map((priority) => (
                  <option key={priority} value={priority}>
                    {priority}
                  </option>
                ))}
              </select>
              <button
                type="button"
                onClick={registerMockComplaint}
                className="inline-flex min-h-[40px] items-center gap-2 rounded-lg bg-[#1a6354] px-3 py-2 text-xs font-semibold text-white hover:bg-[#144f43] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1a6354]"
              >
                <FilePlus2 className="h-3.5 w-3.5" aria-hidden="true" />
                {STRINGS.prioritySimulation.registerButton}
              </button>
            </div>
          </div>
        </div>

        <div className="mb-3 hidden grid-cols-[4.5rem_minmax(0,1fr)_10rem] gap-3 px-3 text-xs font-semibold text-[#52655e] sm:grid">
          <span>{STRINGS.prioritySimulation.positionLabel}</span>
          <span>{STRINGS.prioritySimulation.applicationLabel}</span>
          <span>{STRINGS.prioritySimulation.priorityLabel}</span>
        </div>
        <ol aria-label={STRINGS.prioritySimulation.currentQueueLabel} className="space-y-2">
          {orderedApplications.map((application, index) => (
            <li
              key={application.id}
              ref={(element) => {
                if (element) rowElements.current.set(application.id, element);
                else rowElements.current.delete(application.id);
              }}
              data-app-id={application.id}
              className="grid grid-cols-[3.5rem_minmax(0,1fr)] items-center gap-x-3 gap-y-2 rounded-xl border border-[#e1e6e3] bg-[#fbfcfb] p-3 transition-transform duration-500 ease-out motion-reduce:transition-none sm:grid-cols-[4.5rem_minmax(0,1fr)_10rem] sm:gap-3"
            >
              <span
                aria-label={`${STRINGS.prioritySimulation.positionLabel} ${index + 1}`}
                className="flex h-10 w-10 items-center justify-center rounded-lg bg-[#eef7f3] font-mono-num text-sm font-bold text-[#164b3e]"
              >
                #{index + 1}
              </span>
              <div className="min-w-0">
                <p className="truncate font-mono-num text-sm font-bold text-[#132620]">
                  {application.id}
                </p>
                <p className="mt-0.5 text-xs text-[#52655e]">
                  {application.waitingDays} {STRINGS.prioritySimulation.daysWaitingLabel}
                </p>
              </div>
              <label className="col-span-2 flex items-center justify-between gap-3 text-xs font-semibold text-[#52655e] sm:col-span-1 sm:block">
                <span className="sm:sr-only">{STRINGS.prioritySimulation.priorityLabel}</span>
                <select
                  aria-label={`${STRINGS.prioritySimulation.priorityForLabel} ${application.id}`}
                  value={application.priority}
                  onChange={(event) =>
                    changePriority(application.id, event.target.value as SimulatedPriority)
                  }
                  className={`min-h-[40px] w-36 rounded-lg border px-3 text-xs font-bold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1a6354] ${PRIORITY_STYLES[application.priority]}`}
                >
                  {PRIORITIES.map((priority) => (
                    <option key={priority} value={priority}>
                      {priority}
                    </option>
                  ))}
                </select>
              </label>
            </li>
          ))}
        </ol>

        <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
          <p className="text-xs leading-relaxed text-[#52655e]">
            {STRINGS.prioritySimulation.fifoNote}
          </p>
          <button
            type="button"
            onClick={resetSimulation}
            className="inline-flex min-h-[40px] items-center gap-2 rounded-lg border border-[#cbd6d1] bg-white px-3 py-2 text-xs font-semibold text-[#132620] hover:bg-[#f3f5f4] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1a6354]"
          >
            <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
            {STRINGS.prioritySimulation.resetButton}
          </button>
        </div>

        {comparison && (
          <div className="mt-5 border-t border-[#e1e6e3] pt-5">
            <div
              role="status"
              aria-live="polite"
              className="mb-4 rounded-lg border border-[#cfe4dc] bg-[#f0f8f5] px-4 py-3 text-sm font-semibold text-[#164b3e]"
            >
              {comparison.action === 'registration'
                ? STRINGS.prioritySimulation.registrationSummary
                    .replace('{applicationId}', comparison.applicationId)
                    .replace('{priority}', comparison.newPriority)
                    .replace('{toPosition}', String(comparison.toPosition))
                : STRINGS.prioritySimulation.changeSummary
                    .replace('{applicationId}', comparison.applicationId)
                    .replace('{fromPosition}', String(comparison.fromPosition))
                    .replace('{oldPriority}', comparison.oldPriority ?? '')
                    .replace('{toPosition}', String(comparison.toPosition))
                    .replace('{newPriority}', comparison.newPriority)}
            </div>
            <div className="grid gap-4 md:grid-cols-2">
              {(
                [
                  ['before', comparison.before, STRINGS.prioritySimulation.beforeLabel],
                  ['after', comparison.after, STRINGS.prioritySimulation.afterLabel],
                ] as const
              ).map(([key, applicationsToShow, label]) => (
                <section
                  key={key}
                  aria-label={label}
                  className="rounded-xl border border-[#e1e6e3] bg-[#fbfcfb] p-4"
                >
                  <h3 className="text-sm font-bold text-[#132620]">{label}</h3>
                  <ol className="mt-3 space-y-2">
                    {applicationsToShow.map((application, index) => (
                      <li
                        key={application.id}
                        className={`flex items-center justify-between gap-3 rounded-lg border px-3 py-2 text-xs ${
                          application.id === comparison.applicationId
                            ? PRIORITY_STYLES[application.priority]
                            : 'border-[#e1e6e3] bg-white text-[#52655e]'
                        }`}
                      >
                        <span className="flex min-w-0 items-center gap-2">
                          <span className="font-mono-num font-bold">#{index + 1}</span>
                          <span className="truncate font-mono-num font-semibold">
                            {application.id}
                          </span>
                        </span>
                        <span className="shrink-0 font-semibold">{application.priority}</span>
                      </li>
                    ))}
                  </ol>
                </section>
              ))}
            </div>
          </div>
        )}
      </div>
    </section>
  );
}

