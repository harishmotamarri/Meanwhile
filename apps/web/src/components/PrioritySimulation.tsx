import { ArrowDownUp, RotateCcw } from 'lucide-react';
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
  before: SimulatedApplication[];
  after: SimulatedApplication[];
  applicationId: string;
  fromPosition: number;
  toPosition: number;
  oldPriority: SimulatedPriority;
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
  const orderedApplications = useMemo(() => sortApplications(applications), [applications]);
  const rowElements = useRef(new Map<string, HTMLLIElement>());
  const boardElements = useRef(new Map<string, HTMLLIElement>());
  const previousPositions = useRef(new Map<string, { top: number; left: number }>());
  const animationFrame = useRef<number | null>(null);

  useLayoutEffect(() => {
    const animatedElements = [
      ...[...rowElements.current].map(([id, element]) => [`list:${id}`, element] as const),
      ...[...boardElements.current].map(([id, element]) => [`board:${id}`, element] as const),
    ];

    if (animationFrame.current !== null) {
      window.cancelAnimationFrame(animationFrame.current);
      animationFrame.current = null;
      for (const [, element] of animatedElements) {
        element.style.transition = '';
        element.style.transform = '';
      }
    }

    const currentPositions = new Map<string, { top: number; left: number }>();
    for (const [key, element] of animatedElements) {
      const { top, left } = element.getBoundingClientRect();
      currentPositions.set(key, { top, left });
    }

    const prefersReducedMotion =
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
    if (previousPositions.current.size > 0 && !prefersReducedMotion) {
      const movingElements: Array<{ element: HTMLLIElement; x: number; y: number }> = [];
      for (const [key, element] of animatedElements) {
        const previous = previousPositions.current.get(key);
        const current = currentPositions.get(key);
        if (previous && current && (previous.top !== current.top || previous.left !== current.left)) {
          movingElements.push({
            element,
            x: previous.left - current.left,
            y: previous.top - current.top,
          });
        }
      }

      if (movingElements.length > 0) {
        for (const { element, x, y } of movingElements) {
          element.style.transition = 'none';
          element.style.transform = `translate(${x}px, ${y}px)`;
        }
        void movingElements[0].element.offsetHeight;
        animationFrame.current = window.requestAnimationFrame(() => {
          for (const { element } of movingElements) {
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
      before,
      after,
      applicationId,
      fromPosition: before.findIndex((item) => item.id === applicationId) + 1,
      toPosition: after.findIndex((item) => item.id === applicationId) + 1,
      oldPriority: application.priority,
      newPriority,
    });
  };

  const resetSimulation = () => {
    setApplications(cloneSampleApplications());
    setComparison(null);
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
        <div className="mb-6">
          <div className="flex flex-wrap items-end justify-between gap-2">
            <div>
              <h3 className="text-sm font-bold text-[#132620]">
                {STRINGS.prioritySimulation.visualBoardHeading}
              </h3>
              <p className="mt-1 text-xs leading-relaxed text-[#52655e]">
                {STRINGS.prioritySimulation.visualBoardDescription}
              </p>
            </div>
            <span className="inline-flex items-center gap-2 text-xs font-semibold text-[#164b3e]">
              <span className="h-2.5 w-2.5 rounded-full bg-[#1a6354]" aria-hidden="true" />
              {STRINGS.prioritySimulation.activeMarkerLabel}
            </span>
          </div>
          <div className="relative mt-3">
            <div
              aria-hidden="true"
              className="grid grid-cols-4 auto-rows-[4.5rem] gap-2 sm:auto-rows-[5.5rem]"
            >
              {Array.from({ length: 16 }, (_, index) => (
                <div
                  key={index}
                  className="relative rounded-lg border border-dashed border-[#dce7e2] bg-[#f7faf8]"
                >
                  <span className="absolute left-2 top-1.5 font-mono-num text-[10px] text-[#8a9b94]">
                    {index + 1}
                  </span>
                </div>
              ))}
            </div>
            <ol
              aria-label={STRINGS.prioritySimulation.boardLabel}
              className="absolute inset-0 grid grid-cols-4 auto-rows-[4.5rem] gap-2 sm:auto-rows-[5.5rem]"
            >
              {orderedApplications.map((application, index) => (
                <li
                  key={application.id}
                  ref={(element) => {
                    if (element) boardElements.current.set(application.id, element);
                    else boardElements.current.delete(application.id);
                  }}
                  data-app-id={application.id}
                  data-grid-position={index + 1}
                  aria-label={`${STRINGS.prioritySimulation.positionLabel} ${index + 1}: ${application.id}, ${application.priority}`}
                  style={{
                    gridColumnStart: (index % 4) + 1,
                    gridRowStart: Math.floor(index / 4) + 1,
                  }}
                  className={`relative flex flex-col items-center justify-center gap-1 rounded-lg border bg-white px-1.5 text-center shadow-sm transition-transform duration-500 ease-out motion-reduce:transition-none ${
                    PRIORITY_STYLES[application.priority]
                  } ${
                    application.id === comparison?.applicationId
                      ? 'ring-2 ring-[#1a6354] ring-offset-1'
                      : ''
                  }`}
                >
                  <span className="absolute left-1.5 top-1 font-mono-num text-[10px] font-semibold">
                    {index + 1}
                  </span>
                  <span
                    data-queue-dot
                    aria-hidden="true"
                    className="h-3 w-3 rounded-full bg-[#1a6354] shadow-[0_0_0_3px_rgba(26,99,84,0.12)]"
                  />
                  <span className="max-w-full truncate font-mono-num text-[10px] font-bold leading-tight">
                    {application.id}
                  </span>
                </li>
              ))}
            </ol>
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
              {STRINGS.prioritySimulation.changeSummary
                .replace('{applicationId}', comparison.applicationId)
                .replace('{fromPosition}', String(comparison.fromPosition))
                .replace('{oldPriority}', comparison.oldPriority)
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

