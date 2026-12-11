import { useState } from 'react';
import { formatIstDateTime } from '../lib/time';
import { CHAR_LIMITS } from '../lib/limits';
import { STRINGS } from '../strings/en';
import type { BriefItem } from '../types';

interface BriefPageProps {
  brief: BriefItem | null;
  onSaveDraft: (briefId: string, text: string) => Promise<void>;
  onApprove: (briefId: string) => Promise<void>;
  onWithhold: (briefId: string) => Promise<void>;
  errorMsg: string | null;
}

export default function BriefPage({
  brief,
  onSaveDraft,
  onApprove,
  onWithhold,
  errorMsg,
}: BriefPageProps) {
  const [text, setText] = useState(brief ? (brief.approved_text ?? brief.draft_text) : '');
  const [busy, setBusy] = useState(false);

  if (!brief) {
    return (
      <section aria-labelledby="brief-heading" className="mx-auto max-w-3xl">
        <div className="rounded-xl border border-[#e1e6e3] bg-white p-6 sm:p-8">
          <h1 id="brief-heading" className="text-2xl font-bold tracking-tight text-[#132620]">
            {STRINGS.brief.heading}
          </h1>
          <p className="mt-4 font-semibold text-[#132620]">{STRINGS.brief.emptyTitle}</p>
          <p className="mt-1.5 max-w-prose text-sm leading-relaxed text-[#52655e]">
            {STRINGS.brief.emptyBody}
          </p>
        </div>
      </section>
    );
  }

  const isLocked =
    brief.status === 'approved' || brief.status === 'sent' || brief.status === 'withheld';
  const statusLabel =
    brief.status === 'withheld'
      ? STRINGS.brief.withheldStatus
      : brief.status === 'approved' || brief.status === 'sent'
        ? STRINGS.brief.approvedStatus
        : STRINGS.brief.draftStatus;

  return (
    <section aria-labelledby="brief-heading" className="mx-auto max-w-3xl">
      <div className="rounded-xl border border-[#e1e6e3] bg-white p-6 sm:p-8">
        <div className="border-b border-[#e1e6e3] pb-5">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h1 id="brief-heading" className="text-2xl font-bold tracking-tight text-[#132620]">
              {STRINGS.brief.heading}
            </h1>
            <span className="text-xs font-semibold text-[#1a6354]">{statusLabel}</span>
          </div>
          <p className="mt-2 max-w-prose text-sm leading-relaxed text-[#52655e]">
            {STRINGS.brief.subheading}
          </p>
          <p className="mt-3 font-mono-num text-xs text-[#52655e]">
            {brief.counsellor_label} · {formatIstDateTime(brief.starts_at)}
          </p>
        </div>

        <div className="mt-6 space-y-3">
          <label htmlFor="brief-textarea" className="block text-sm font-semibold text-[#132620]">
            {STRINGS.brief.textareaLabel}
          </label>
          <textarea
            id="brief-textarea"
            rows={5}
            disabled={isLocked}
            maxLength={CHAR_LIMITS.briefMax}
            value={text}
            onChange={(e) => setText(e.target.value)}
            className="w-full rounded-lg border border-[#e1e6e3] bg-white p-3.5 text-sm leading-relaxed text-[#132620] disabled:bg-[#f3f5f4] disabled:text-[#52655e] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1a6354]"
          />
          <p className="text-right font-mono-num text-xs text-[#52655e]">
            {text.length}/{CHAR_LIMITS.briefMax}
          </p>
        </div>

        {errorMsg && (
          <p role="alert" className="mt-3 text-sm text-[#991b1b]">
            {errorMsg}
          </p>
        )}

        {!isLocked && (
          <div className="mt-6 flex flex-wrap gap-3 border-t border-[#e1e6e3] pt-5">
            <button
              type="button"
              disabled={busy || text.trim().length < 5}
              onClick={async () => {
                setBusy(true);
                try {
                  await onSaveDraft(brief.id, text);
                } finally {
                  setBusy(false);
                }
              }}
              className="min-h-[44px] rounded-lg border border-[#e1e6e3] bg-white px-4 py-2 text-sm font-medium text-[#132620] transition-colors duration-150 hover:bg-[#f3f5f4] disabled:opacity-50 whitespace-nowrap focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1a6354]"
            >
              {STRINGS.brief.saveDraftButton}
            </button>
            <button
              type="button"
              disabled={busy || text.trim().length < 5}
              onClick={async () => {
                setBusy(true);
                try {
                  await onSaveDraft(brief.id, text);
                  await onApprove(brief.id);
                } finally {
                  setBusy(false);
                }
              }}
              className="min-h-[44px] rounded-lg bg-[#1a6354] px-5 py-2 text-sm font-semibold text-white transition-colors duration-150 hover:bg-[#144f43] disabled:opacity-50 whitespace-nowrap focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1a6354]"
            >
              {STRINGS.brief.approveSendButton}
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={async () => {
                setBusy(true);
                try {
                  await onWithhold(brief.id);
                } finally {
                  setBusy(false);
                }
              }}
              className="min-h-[44px] rounded-lg border border-[#e1e6e3] bg-white px-4 py-2 text-sm font-medium text-[#52655e] transition-colors duration-150 hover:bg-[#f3f5f4] hover:text-[#132620] disabled:opacity-50 whitespace-nowrap focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1a6354]"
            >
              {STRINGS.brief.withholdButton}
            </button>
          </div>
        )}
      </div>
    </section>
  );
}
