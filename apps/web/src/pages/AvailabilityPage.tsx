import { Check } from 'lucide-react';
import { useState } from 'react';
import {
  BLOCK_CODES,
  DAYS_OF_WEEK,
  isBlockSelected,
  toggleAvailabilityCell,
  type AvailabilityCell,
} from '../lib/availability';
import { STRINGS } from '../strings/en';

interface AvailabilityPageProps {
  initialBlocks: AvailabilityCell[];
  onSave: (blocks: AvailabilityCell[]) => Promise<void>;
  errorMsg: string | null;
}

export function AvailabilityPage({ initialBlocks, onSave, errorMsg }: AvailabilityPageProps) {
  const [cells, setCells] = useState<AvailabilityCell[]>(initialBlocks);
  const [busy, setBusy] = useState(false);
  const [savedNotice, setSavedNotice] = useState(false);

  const handleToggle = (day: number, block: (typeof BLOCK_CODES)[number]) => {
    setSavedNotice(false);
    setCells((prev) => toggleAvailabilityCell(prev, day, block));
  };

  const handleSave = async () => {
    setBusy(true);
    setSavedNotice(false);
    try {
      await onSave(cells);
      setSavedNotice(true);
    } finally {
      setBusy(false);
    }
  };

  return (
    <section aria-labelledby="availability-heading" className="mx-auto max-w-4xl">
      <div className="rounded-xl border border-[#e1e6e3] bg-white p-6 sm:p-8">
        <div className="border-b border-[#e1e6e3] pb-5">
          <h1
            id="availability-heading"
            className="text-2xl font-bold tracking-tight text-[#132620]"
          >
            {STRINGS.availability.heading}
          </h1>
          <p className="mt-2 max-w-prose text-sm leading-relaxed text-[#52655e]">
            {STRINGS.availability.subheading}
          </p>
        </div>

        <div className="mt-5 flex flex-wrap gap-2.5">
          <button
            type="button"
            onClick={() => {
              setSavedNotice(false);
              setCells((prev) =>
                prev.map((c) => ({
                  ...c,
                  available:
                    c.block_code === 'morning' ||
                    (c.day_of_week === 2 && c.block_code === 'midday'),
                })),
              );
            }}
            className="min-h-[40px] rounded-lg border border-[#e1e6e3] bg-white px-3.5 py-2 text-xs font-medium text-[#132620] transition-colors duration-150 hover:bg-[#f3f5f4] whitespace-nowrap focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1a6354]"
          >
            {STRINGS.availability.selectWeekdaysHelper}
          </button>
          <button
            type="button"
            onClick={() => {
              setSavedNotice(false);
              setCells((prev) => prev.map((c) => ({ ...c, available: false })));
            }}
            className="min-h-[40px] rounded-lg border border-[#e1e6e3] bg-white px-3.5 py-2 text-xs font-medium text-[#52655e] transition-colors duration-150 hover:bg-[#f3f5f4] hover:text-[#132620] whitespace-nowrap focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1a6354]"
          >
            {STRINGS.availability.clearAllHelper}
          </button>
        </div>

        {/* Responsive Mon-Fri 3-block grid: works cleanly from 360px mobile to 1440px desktop */}
        <div className="mt-6 space-y-3 sm:space-y-0 sm:overflow-x-auto">
          <div className="hidden sm:grid sm:grid-cols-6 sm:gap-2.5 sm:pb-2.5 sm:text-xs sm:font-semibold sm:text-[#52655e]">
            <div />
            {DAYS_OF_WEEK.map((d, idx) => (
              <div key={d} className="text-center">
                {STRINGS.availability.dayNames[idx]}
              </div>
            ))}
          </div>

          {BLOCK_CODES.map((block) => (
            <div
              key={block}
              className="grid grid-cols-1 gap-2 rounded-lg border border-[#e1e6e3] p-3 sm:grid-cols-6 sm:items-center sm:gap-2.5 sm:border-0 sm:p-0 sm:py-1.5"
            >
              <div className="pr-2">
                <p className="text-sm font-semibold text-[#132620]">
                  {STRINGS.availability.blockNames[block]}
                </p>
                <p className="font-mono-num text-xs text-[#52655e]">
                  {STRINGS.availability.blockHours[block]}
                </p>
              </div>
              <div className="grid grid-cols-5 gap-1.5 sm:contents">
                {DAYS_OF_WEEK.map((day, idx) => {
                  const selected = isBlockSelected(cells, day, block);
                  const dayLabel = STRINGS.availability.dayNames[idx];
                  return (
                    <button
                      key={`${day}-${block}`}
                      type="button"
                      aria-pressed={selected}
                      aria-label={`${dayLabel} ${STRINGS.availability.blockNames[block]} ${STRINGS.availability.blockHours[block]}`}
                      onClick={() => handleToggle(day, block)}
                      className={`flex min-h-[44px] flex-col items-center justify-center gap-0.5 rounded-lg border text-xs font-semibold transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1a6354] ${
                        selected
                          ? 'border-[#1a6354] bg-[#1a6354] text-white'
                          : 'border-[#e1e6e3] bg-[#f3f5f4] text-[#52655e] hover:bg-white hover:text-[#132620]'
                      }`}
                    >
                      <span className="sm:hidden">{dayLabel}</span>
                      {selected ? <Check className="h-4 w-4" aria-hidden="true" /> : <span>—</span>}
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
        </div>

        <div aria-live="polite" className="mt-5 min-h-[24px]">
          {savedNotice && (
            <p className="text-sm font-medium text-[#1a6354]">
              {STRINGS.availability.savedConfirmation}
            </p>
          )}
          {errorMsg && (
            <p role="alert" className="text-sm text-[#991b1b]">
              {errorMsg}
            </p>
          )}
        </div>

        <button
          type="button"
          disabled={busy}
          onClick={() => void handleSave()}
          className="mt-2 min-h-[44px] rounded-lg bg-[#1a6354] px-5 py-2.5 text-sm font-semibold text-white transition-colors duration-150 hover:bg-[#144f43] disabled:opacity-60 whitespace-nowrap focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1a6354]"
        >
          {busy ? STRINGS.availability.saving : STRINGS.availability.saveButton}
        </button>
      </div>
    </section>
  );
}
