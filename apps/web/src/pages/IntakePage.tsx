import { CalendarClock, Check } from 'lucide-react';
import { useState } from 'react';
import {
  BLOCK_CODES,
  DAYS_OF_WEEK,
  createEmptyAvailabilityGrid,
  isBlockSelected,
  toggleAvailabilityCell,
  type AvailabilityCell,
} from '../lib/availability';
import { CHAR_LIMITS, getCharacterLimitState } from '../lib/limits';
import { STRINGS } from '../strings/en';

interface IntakePageProps {
  initialRawText?: string;
  isDemoScenario?: boolean;
  initialAvailability?: AvailabilityCell[];
  onSubmitIntake: (
    rawText: string,
    availabilityBlocks?: AvailabilityCell[],
    schedulingNote?: string,
  ) => Promise<void>;
  errorMsg: string | null;
}

export function IntakePage({
  initialRawText = '',
  isDemoScenario = false,
  initialAvailability,
  onSubmitIntake,
  errorMsg,
}: IntakePageProps) {
  const [rawText, setRawText] = useState(initialRawText);
  const [shareAvailability, setShareAvailability] = useState(true);
  const [cells, setCells] = useState<AvailabilityCell[]>(() =>
    initialAvailability && initialAvailability.length > 0
      ? initialAvailability
      : createEmptyAvailabilityGrid(),
  );
  const [schedulingNote, setSchedulingNote] = useState('');
  const [busy, setBusy] = useState(false);

  const limits = getCharacterLimitState(rawText, CHAR_LIMITS.intakeMin, CHAR_LIMITS.intakeMax);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!limits.isValid) return;
    setBusy(true);
    try {
      await onSubmitIntake(
        rawText,
        shareAvailability ? cells : undefined,
        shareAvailability ? schedulingNote : undefined,
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <section aria-labelledby="intake-heading" className="mx-auto max-w-3xl">
      <div className="rounded-xl border border-[#e1e6e3] bg-white p-6 sm:p-8">
        <div className="border-b border-[#e1e6e3] pb-5">
          <h1 id="intake-heading" className="text-2xl font-bold tracking-tight text-[#132620]">
            {STRINGS.intake.heading}
          </h1>
          <p className="mt-2 max-w-prose text-sm leading-relaxed text-[#52655e]">
            {STRINGS.intake.subheading}
          </p>
          {isDemoScenario && (
            <p className="mt-3 rounded-lg bg-[#f0f8f5] px-3 py-2 text-xs leading-relaxed text-[#42564f]">
              {STRINGS.demoFlow.intakeHint}
            </p>
          )}
        </div>

        <form onSubmit={handleSubmit} className="mt-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <label htmlFor="intake-textarea" className="text-sm font-semibold text-[#132620]">
              {STRINGS.intake.textareaLabel}
            </label>
            <button
              type="button"
              onClick={() => setRawText(STRINGS.intake.sampleMessage)}
              className="rounded text-xs font-medium text-[#1a6354] underline underline-offset-4 transition-colors duration-150 hover:text-[#144f43] whitespace-nowrap focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1a6354]"
            >
              {STRINGS.intake.useSampleButton}
            </button>
          </div>

          <textarea
            id="intake-textarea"
            rows={6}
            value={rawText}
            maxLength={CHAR_LIMITS.intakeMax}
            onChange={(e) => setRawText(e.target.value)}
            placeholder={STRINGS.intake.placeholder}
            aria-describedby="intake-char-help"
            className="w-full rounded-lg border border-[#e1e6e3] bg-white p-3.5 text-sm leading-relaxed text-[#132620] placeholder:text-[#6b7d77] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1a6354]"
          />

          <div
            id="intake-char-help"
            className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#52655e]"
          >
            <span>{limits.isTooShort ? STRINGS.intake.minCharsHint : ''}</span>
            <span className="font-mono-num">
              {limits.length}/{CHAR_LIMITS.intakeMax} {STRINGS.intake.charCountSuffix}
            </span>
          </div>

          <div className="rounded-xl border border-[#e1e6e3] bg-[#fafbfa] p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-semibold text-[#132620]">
                <input
                  type="checkbox"
                  checked={shareAvailability}
                  onChange={(e) => setShareAvailability(e.target.checked)}
                  className="h-4 w-4 rounded border-[#e1e6e3] text-[#1a6354] focus:ring-[#1a6354]"
                />
                <CalendarClock className="h-4 w-4 text-[#1a6354]" aria-hidden="true" />
                <span>Share preferred appointment times (Asia/Kolkata · IST)</span>
              </label>
              <span className="text-[11px] text-[#52655e]">
                Shared with your adviser only after you approve
              </span>
            </div>

            {shareAvailability && (
              <div className="space-y-3 pt-1">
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
                    {DAYS_OF_WEEK.map((day, idx) => {
                      const selected = isBlockSelected(cells, day, block);
                      const dayLabel = STRINGS.availability.dayNames[idx];
                      return (
                        <button
                          key={`${day}-${block}`}
                          type="button"
                          aria-pressed={selected}
                          aria-label={`${dayLabel} ${STRINGS.availability.blockNames[block]}`}
                          onClick={() =>
                            setCells((prev) => toggleAvailabilityCell(prev, day, block))
                          }
                          className={`flex min-h-[36px] items-center justify-center rounded-md border text-xs font-semibold transition-colors duration-150 ${selected
                            ? 'border-[#1a6354] bg-[#1a6354] text-white'
                            : 'border-[#e1e6e3] bg-white text-[#52655e] hover:text-[#132620]'
                            }`}
                        >
                          {selected ? <Check className="h-3.5 w-3.5" aria-hidden="true" /> : '—'}
                        </button>
                      );
                    })}
                  </div>
                ))}
                <div>
                  <label
                    htmlFor="intake-scheduling-note"
                    className="block text-xs font-medium text-[#52655e]"
                  >
                    Scheduling constraint or preference (optional, IST)
                  </label>
                  <input
                    id="intake-scheduling-note"
                    type="text"
                    maxLength={200}
                    value={schedulingNote}
                    onChange={(e) => setSchedulingNote(e.target.value)}
                    placeholder="e.g. Prefer after 2:00 PM IST on Wednesday or Friday"
                    className="mt-1 min-h-[38px] w-full rounded-lg border border-[#e1e6e3] bg-white px-3 text-xs text-[#132620] placeholder:text-[#6b7d77] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1a6354]"
                  />
                </div>
              </div>
            )}
          </div>

          {errorMsg && (
            <p role="alert" className="text-sm text-[#991b1b]">
              {errorMsg}
            </p>
          )}

          <div className="pt-2">
            <button
              type="submit"
              disabled={!limits.isValid || busy}
              className="min-h-[44px] rounded-lg bg-[#1a6354] px-5 py-2.5 text-sm font-semibold text-white transition-colors duration-150 hover:bg-[#144f43] disabled:opacity-50 whitespace-nowrap focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1a6354]"
            >
              {busy ? STRINGS.intake.submitting : STRINGS.intake.submitButton}
            </button>
          </div>
        </form>
      </div>
    </section>
  );
}
