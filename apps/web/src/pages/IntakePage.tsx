import { useState } from 'react';
import { CHAR_LIMITS, getCharacterLimitState } from '../lib/limits';
import { STRINGS } from '../strings/en';

interface IntakePageProps {
  onSubmitIntake: (rawText: string) => Promise<void>;
  errorMsg: string | null;
}

export function IntakePage({ onSubmitIntake, errorMsg }: IntakePageProps) {
  const [rawText, setRawText] = useState('');
  const [busy, setBusy] = useState(false);

  const limits = getCharacterLimitState(rawText, CHAR_LIMITS.intakeMin, CHAR_LIMITS.intakeMax);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!limits.isValid) return;
    setBusy(true);
    try {
      await onSubmitIntake(rawText);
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
          <p className="mt-3 rounded-lg border border-[#d8e5e0] bg-[#f3f8f6] px-4 py-3 text-xs leading-relaxed text-[#52655e]">
            {STRINGS.intake.analysisNotice}
          </p>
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
