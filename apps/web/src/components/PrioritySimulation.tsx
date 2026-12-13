import { ArrowDownUp, RotateCcw } from 'lucide-react';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { STRINGS } from '../strings/en';

type SimulatedPriority = 'Critical' | 'High' | 'Medium' | 'Low';

interface SimulatedApplication {
  id: string;
  name: string;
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
  { id: 'SIM-1041', name: 'Aisha Khan', waitingDays: 28, priority: 'High', fifoOrder: 1 },
  { id: 'SIM-1042', name: 'Rohan Verma', waitingDays: 18, priority: 'High', fifoOrder: 2 },
  { id: 'SIM-1043', name: 'Meera Nair', waitingDays: 14, priority: 'Medium', fifoOrder: 3 },
  { id: 'SIM-1044', name: 'Kabir Mehta', waitingDays: 9, priority: 'Medium', fifoOrder: 4 },
  { id: 'SIM-1045', name: 'Priya Iyer', waitingDays: 7, priority: 'Low', fifoOrder: 5 },
  { id: 'SIM-1046', name: 'Dev Kulkarni', waitingDays: 3, priority: 'Low', fifoOrder: 6 },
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
  const [isRunning, setIsRunning] = useState(false);
  const orderedApplications = useMemo(() => sortApplications(applications), [applications]);
  const applicationsRef = useRef(applications);
  const boardElements = useRef(new Map<string, HTMLLIElement>());
  const previousPositions = useRef(new Map<string, { top: number; left: number }>());
  const activeAnimations = useRef(new Map<string, Animation>());

  useLayoutEffect(() => {
    for (const animation of activeAnimations.current.values()) {
      animation.cancel();
    }
    activeAnimations.current.clear();

    const currentPositions = new Map<string, { top: number; left: number }>();
    for (const [applicationId, element] of boardElements.current) {
      const { top, left } = element.getBoundingClientRect();
      currentPositions.set(applicationId, { top, left });
    }

    const prefersReducedMotion =
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
    if (previousPositions.current.size > 0 && !prefersReducedMotion) {
      for (const [applicationId, element] of boardElements.current) {
        const previous = previousPositions.current.get(applicationId);
        const current = currentPositions.get(applicationId);
        if (previous && current && (previous.top !== current.top || previous.left !== current.left)) {
          const x = previous.left - current.left;
          const y = previous.top - current.top;
          const driftX = (Math.random() - 0.5) * 52;
          const driftY = (Math.random() - 0.5) * 38;
          const rotation = (Math.random() - 0.5) * 10;
          const animation = element.animate(
            [
              { transform: `translate(${x}px, ${y}px) scale(0.94)` },
              {
                offset: 0.38,
                transform: `translate(${x + driftX}px, ${y + driftY}px) scale(1.05) rotate(${rotation}deg)`,
              },
              {
                offset: 0.74,
                transform: `translate(${driftX / 3}px, ${driftY / 3}px) scale(1.02)`,
              },
              { transform: 'translate(0, 0) scale(1) rotate(0deg)' },
            ],
            {
              duration: 850,
              easing: 'cubic-bezier(0.22, 0.8, 0.25, 1)',
            },
          );
          activeAnimations.current.set(applicationId, animation);
          animation.onfinish = () => activeAnimations.current.delete(applicationId);
        }
      }
    }
    previousPositions.current = currentPositions;
  }, [orderedApplications]);

  const changePriority = useCallback((applicationId: string, newPriority: SimulatedPriority) => {
    const currentApplications = applicationsRef.current;
    const application = currentApplications.find((item) => item.id === applicationId);
    if (!application || application.priority === newPriority) return;

    const before = sortApplications(currentApplications);
    const updatedApplications = currentApplications.map((item) =>
      item.id === applicationId ? { ...item, priority: newPriority } : item,
    );
    const after = sortApplications(updatedApplications);
    applicationsRef.current = updatedApplications;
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
  }, []);

  const randomizePriority = useCallback(() => {
    const currentApplications = applicationsRef.current;
    if (currentApplications.length === 0) return;
    const application =
      currentApplications[Math.floor(Math.random() * currentApplications.length)];
    const nextPriorities = PRIORITIES.filter((priority) => priority !== application.priority);
    const priority = nextPriorities[Math.floor(Math.random() * nextPriorities.length)];
    changePriority(application.id, priority);
  }, [changePriority]);

  useEffect(() => {
    if (!isRunning) return undefined;
    const intervalId = window.setInterval(randomizePriority, 1800);
    return () => window.clearInterval(intervalId);
  }, [isRunning, randomizePriority]);

  useEffect(
    () => () => {
      for (const animation of activeAnimations.current.values()) {
        animation.cancel();
      }
    },
    [],
  );

  const resetSimulation = () => {
    const sampleApplications = cloneSampleApplications();
    applicationsRef.current = sampleApplications;
    setApplications(sampleApplications);
    setComparison(null);
    setIsRunning(false);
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
          <div className="mt-4 flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={randomizePriority}
              className="min-h-[40px] rounded-lg border border-[#cbd6d1] bg-white px-3 py-2 text-xs font-semibold text-[#132620] hover:bg-[#f3f5f4] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1a6354]"
            >
              {STRINGS.prioritySimulation.randomChangeButton}
            </button>
            <button
              type="button"
              onClick={() => setIsRunning((running) => !running)}
              className="min-h-[40px] rounded-lg bg-[#1a6354] px-3 py-2 text-xs font-semibold text-white hover:bg-[#144f43] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1a6354]"
            >
              {isRunning
                ? STRINGS.prioritySimulation.pauseButton
                : STRINGS.prioritySimulation.runButton}
            </button>
            {isRunning && (
              <span role="status" className="text-xs font-medium text-[#164b3e]">
                {STRINGS.prioritySimulation.runningLabel}
              </span>
            )}
          </div>
          <div
            role="group"
            aria-label={STRINGS.prioritySimulation.boardLabel}
            className="relative mt-3"
          >
            <div
              aria-hidden="true"
              className="grid grid-cols-3 auto-rows-[6.25rem] gap-2 sm:grid-cols-4"
            >
              {Array.from({ length: 12 }, (_, index) => (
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
              aria-label={STRINGS.prioritySimulation.currentQueueLabel}
              className="absolute inset-0 grid grid-cols-3 auto-rows-[6.25rem] gap-2 sm:grid-cols-4"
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
                  aria-label={`${STRINGS.prioritySimulation.positionLabel} ${index + 1}: ${application.name}, ${application.id}, ${application.waitingDays} ${STRINGS.prioritySimulation.daysWaitingLabel}, ${application.priority}`}
                  className={`relative flex min-w-0 flex-col items-center justify-end rounded-lg border bg-white px-1.5 pb-1.5 pt-4 text-center shadow-sm transition-transform duration-500 ease-out motion-reduce:transition-none ${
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
                    className="absolute right-2 top-1.5 h-2.5 w-2.5 rounded-full bg-[#1a6354] shadow-[0_0_0_3px_rgba(26,99,84,0.12)]"
                  />
                  <p className="w-full truncate text-[10px] font-bold leading-tight text-[#132620]">
                    {application.name}
                  </p>
                  <p className="mt-0.5 w-full truncate font-mono-num text-[8px] leading-tight text-[#52655e]">
                    {application.id} · {application.waitingDays}d
                  </p>
                  <span
                    className={`mt-1 max-w-full truncate rounded-full border px-1.5 py-0.5 text-[8px] font-bold ${PRIORITY_STYLES[application.priority]}`}
                  >
                    {application.priority}
                  </span>
                </li>
              ))}
            </ol>
          </div>
        </div>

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
                .replace(
                  '{studentName}',
                  applications.find((item) => item.id === comparison.applicationId)?.name ?? '',
                )
                .replace('{applicationId}', comparison.applicationId)
                .replace('{fromPosition}', String(comparison.fromPosition))
                .replace('{oldPriority}', comparison.oldPriority)
                .replace('{toPosition}', String(comparison.toPosition))
                .replace('{newPriority}', comparison.newPriority)}
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              {(
                [
                  [
                    STRINGS.prioritySimulation.beforeLabel,
                    comparison.before.find((item) => item.id === comparison.applicationId),
                    comparison.fromPosition,
                  ],
                  [
                    STRINGS.prioritySimulation.afterLabel,
                    comparison.after.find((item) => item.id === comparison.applicationId),
                    comparison.toPosition,
                  ],
                ] as const
              ).map(([label, application, position]) =>
                application ? (
                  <section
                    key={label}
                    aria-label={label}
                    className="flex items-center justify-between gap-3 rounded-xl border border-[#e1e6e3] bg-[#fbfcfb] p-4"
                  >
                    <div className="min-w-0">
                      <h3 className="text-xs font-semibold text-[#52655e]">{label}</h3>
                      <p className="mt-1 truncate text-sm font-bold text-[#132620]">
                        {application.name}
                      </p>
                      <p className="mt-0.5 font-mono-num text-[10px] text-[#52655e]">
                        {application.id} · {application.waitingDays}{' '}
                        {STRINGS.prioritySimulation.daysWaitingLabel}
                      </p>
                    </div>
                    <div className="shrink-0 text-right">
                      <p className="font-mono-num text-lg font-bold text-[#164b3e]">#{position}</p>
                      <span
                        className={`mt-1 inline-flex rounded-full border px-2 py-1 text-[10px] font-bold ${PRIORITY_STYLES[application.priority]}`}
                      >
                        {application.priority}
                      </span>
                    </div>
                  </section>
                ) : null,
              )}
            </div>
          </div>
        )}
      </div>
    </section>
  );
}

