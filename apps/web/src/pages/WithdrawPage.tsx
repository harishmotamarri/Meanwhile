import { useState } from 'react';
import { CHAR_LIMITS } from '../lib/limits';
import { STRINGS } from '../strings/en';

interface WithdrawPageProps {
  onConfirmWithdraw: (reason: string) => Promise<void>;
  onCancel: () => void;
  errorMsg: string | null;
}

export function WithdrawPage({ onConfirmWithdraw, onCancel, errorMsg }: WithdrawPageProps) {
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      await onConfirmWithdraw(reason);
      setDone(true);
    } finally {
      setBusy(false);
    }
  };

  return (
    <section aria-labelledby="withdraw-heading" className="mx-auto max-w-2xl">
      <div className="rounded-xl border border-[#e1e6e3] bg-white p-6 sm:p-8">
        <div className="border-b border-[#e1e6e3] pb-5">
          <h1 id="withdraw-heading" className="text-2xl font-bold tracking-tight text-[#132620]">
            {done ? STRINGS.withdraw.doneTitle : STRINGS.withdraw.heading}
          </h1>
          <p className="mt-2 max-w-prose text-sm leading-relaxed text-[#52655e]">
            {done ? STRINGS.withdraw.doneBody : STRINGS.withdraw.subheading}
          </p>
        </div>

        {done ? (
          <button
            type="button"
            onClick={onCancel}
            className="mt-6 min-h-[44px] rounded-lg bg-[#1a6354] px-5 py-2.5 text-sm font-semibold text-white transition-colors duration-150 hover:bg-[#144f43] whitespace-nowrap focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1a6354]"
          >
            {STRINGS.consent.backHomeButton}
          </button>
        ) : (
          <form onSubmit={handleSubmit} className="mt-6 space-y-4">
            <div>
              <label
                htmlFor="withdraw-reason"
                className="block text-sm font-semibold text-[#132620]"
              >
                {STRINGS.withdraw.reasonLabel}
              </label>
              <textarea
                id="withdraw-reason"
                rows={3}
                maxLength={CHAR_LIMITS.checkinNoteMax}
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                placeholder={STRINGS.withdraw.reasonPlaceholder}
                className="mt-2 w-full rounded-lg border border-[#e1e6e3] bg-white p-3 text-sm text-[#132620] placeholder:text-[#6b7d77] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1a6354]"
              />
            </div>

            {errorMsg && (
              <p role="alert" className="text-sm text-[#991b1b]">
                {errorMsg}
              </p>
            )}

            <div className="flex flex-wrap gap-3 pt-2">
              <button
                type="submit"
                disabled={busy}
                className="min-h-[44px] rounded-lg bg-[#991b1b] px-5 py-2.5 text-sm font-semibold text-white transition-colors duration-150 hover:bg-[#7f1d1d] disabled:opacity-60 whitespace-nowrap focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#991b1b]"
              >
                {STRINGS.withdraw.confirmButton}
              </button>
              <button
                type="button"
                onClick={onCancel}
                className="min-h-[44px] rounded-lg border border-[#e1e6e3] bg-white px-5 py-2.5 text-sm font-medium text-[#132620] transition-colors duration-150 hover:bg-[#f3f5f4] whitespace-nowrap focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1a6354]"
              >
                {STRINGS.withdraw.cancelButton}
              </button>
            </div>
          </form>
        )}
      </div>
    </section>
  );
}
