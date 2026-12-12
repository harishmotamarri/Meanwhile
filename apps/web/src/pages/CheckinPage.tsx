import { useState } from 'react';
import { IntelligenceSummary } from '../components/IntelligenceSummary';
import { CHAR_LIMITS, getCharacterLimitState } from '../lib/limits';
import { STRINGS } from '../strings/en';
import type { IntelligenceResult } from '../types';

interface CheckinPageProps {
  onSubmitCheckin: (
    mood: 'same' | 'better' | 'worse',
    noteText: string,
  ) => Promise<{
    safety_triggered: boolean;
    mood?: string;
    intelligence?: IntelligenceResult;
  }>;
  errorMsg: string | null;
}

export function CheckinPage({ onSubmitCheckin, errorMsg }: CheckinPageProps) {
  const [mood, setMood] = useState<'better' | 'same' | 'worse'>('same');
  const [noteText, setNoteText] = useState('');
  const [busy, setBusy] = useState(false);
  const [submittedMood, setSubmittedMood] = useState<string | null>(null);
  const [intelligence, setIntelligence] = useState<IntelligenceResult | null>(null);

  const limits = getCharacterLimitState(noteText, 0, CHAR_LIMITS.checkinNoteMax);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!limits.isValid) return;
    setBusy(true);
    setSubmittedMood(null);
    try {
      const res = await onSubmitCheckin(mood, noteText);
      if (!res.safety_triggered) {
        setSubmittedMood(mood);
        setIntelligence(res.intelligence ?? null);
        setNoteText('');
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <section aria-labelledby="checkin-heading" className="mx-auto max-w-3xl">
      <div className="rounded-xl border border-[#e1e6e3] bg-white p-6 sm:p-8">
        <div className="border-b border-[#e1e6e3] pb-5">
          <h1 id="checkin-heading" className="text-2xl font-bold tracking-tight text-[#132620]">
            {STRINGS.checkin.heading}
          </h1>
          <p className="mt-2 max-w-prose text-sm leading-relaxed text-[#52655e]">
            {STRINGS.checkin.subheading}
          </p>
        </div>

        <form onSubmit={handleSubmit} className="mt-6 space-y-6">
          <fieldset>
            <legend className="text-sm font-semibold text-[#132620]">
              {STRINGS.checkin.moodLegend}
            </legend>
            <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-3">
              {(['better', 'same', 'worse'] as const).map((option) => {
                const selected = mood === option;
                return (
                  <button
                    key={option}
                    type="button"
                    aria-pressed={selected}
                    onClick={() => setMood(option)}
                    className={`flex min-h-[80px] flex-col items-start justify-between rounded-lg border p-4 text-left transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1a6354] ${
                      selected
                        ? 'border-[#1a6354] bg-[#f3f5f4] text-[#132620]'
                        : 'border-[#e1e6e3] bg-white text-[#132620] hover:bg-[#f8f9f8]'
                    }`}
                  >
                    <span className="text-sm font-bold">{STRINGS.checkin.moods[option]}</span>
                    <span className="mt-1 text-xs leading-relaxed text-[#52655e]">
                      {STRINGS.checkin.moodDescriptions[option]}
                    </span>
                  </button>
                );
              })}
            </div>
          </fieldset>

          <div>
            <label htmlFor="checkin-note" className="block text-sm font-semibold text-[#132620]">
              {STRINGS.checkin.noteLabel}
            </label>
            <textarea
              id="checkin-note"
              rows={3}
              maxLength={CHAR_LIMITS.checkinNoteMax}
              value={noteText}
              onChange={(e) => setNoteText(e.target.value)}
              placeholder={STRINGS.checkin.notePlaceholder}
              className="mt-2 w-full rounded-lg border border-[#e1e6e3] bg-white p-3 text-sm text-[#132620] placeholder:text-[#6b7d77] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1a6354]"
            />
            <p className="mt-1.5 text-right font-mono-num text-xs text-[#52655e]">
              {limits.length}/{CHAR_LIMITS.checkinNoteMax}
            </p>
          </div>

          <div aria-live="polite">
            {submittedMood && (
              <p className="rounded-lg bg-[#f3f5f4] px-4 py-3 text-sm font-medium text-[#132620]">
                {submittedMood === 'worse'
                  ? STRINGS.checkin.worseSubmittedBanner
                  : STRINGS.checkin.submittedBanner}
              </p>
            )}
            {intelligence && <IntelligenceSummary result={intelligence} />}
            {errorMsg && (
              <p role="alert" className="text-sm text-[#991b1b]">
                {errorMsg}
              </p>
            )}
          </div>

          <button
            type="submit"
            disabled={!limits.isValid || busy}
            className="min-h-[44px] rounded-lg bg-[#1a6354] px-5 py-2.5 text-sm font-semibold text-white transition-colors duration-150 hover:bg-[#144f43] disabled:opacity-50 whitespace-nowrap focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1a6354]"
          >
            {busy ? STRINGS.checkin.submitting : STRINGS.checkin.submitButton}
          </button>
        </form>
      </div>
    </section>
  );
}
