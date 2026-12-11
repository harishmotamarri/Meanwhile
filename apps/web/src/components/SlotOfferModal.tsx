import { Clock } from 'lucide-react';
import { useEffect, useState } from 'react';
import { computeRemainingSeconds, formatCountdown } from '../lib/countdown';
import { formatIstDateTime } from '../lib/time';
import { STRINGS } from '../strings/en';
import type { ActiveOffer } from '../types';

interface SlotOfferModalProps {
  offer: ActiveOffer;
  onAccept: (offerId: string) => Promise<void>;
  onDecline: (offerId: string) => Promise<void>;
  errorMsg: string | null;
}

export function SlotOfferModal({ offer, onAccept, onDecline, errorMsg }: SlotOfferModalProps) {
  const [remaining, setRemaining] = useState<number>(() => offer.seconds_remaining);
  const [busy, setBusy] = useState<'accept' | 'decline' | null>(null);

  useEffect(() => {
    const openedAtMs = Date.now();
    const initialSecs = offer.seconds_remaining;
    const timer = window.setInterval(() => {
      const elapsed = Math.floor((Date.now() - openedAtMs) / 1000);
      const next = Math.max(0, initialSecs - elapsed);
      setRemaining(next);
    }, 1000);
    return () => window.clearInterval(timer);
  }, [offer.id, offer.seconds_remaining]);

  // Also keep a helper reference in case absolute clock aligns
  void computeRemainingSeconds;

  const handleAccept = async () => {
    setBusy('accept');
    try {
      await onAccept(offer.id);
    } finally {
      setBusy(null);
    }
  };

  const handleDecline = async () => {
    setBusy('decline');
    try {
      await onDecline(offer.id);
    } finally {
      setBusy(null);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="slot-offer-title"
      aria-live="polite"
    >
      <div className="w-full max-w-lg rounded-xl border border-[#e1e6e3] bg-white p-6 shadow-xl sm:p-7">
        <div className="flex items-start justify-between gap-4">
          <h2 id="slot-offer-title" className="text-xl font-bold tracking-tight text-[#132620]">
            {STRINGS.offerModal.title}
          </h2>
          <div className="flex shrink-0 items-center gap-1.5 font-mono-num text-sm font-semibold text-[#1a6354]">
            <Clock className="h-4 w-4" aria-hidden="true" />
            <span>{formatCountdown(remaining)}</span>
          </div>
        </div>

        <p className="mt-2 max-w-prose text-sm leading-relaxed text-[#52655e]">
          {STRINGS.offerModal.subtitle}
        </p>

        <dl className="mt-5 grid grid-cols-1 gap-3 border-y border-[#e1e6e3] py-4 text-sm sm:grid-cols-2">
          <div>
            <dt className="text-xs font-medium text-[#52655e]">
              {STRINGS.offerModal.counsellorLabel}
            </dt>
            <dd className="mt-1 font-semibold text-[#132620]">{offer.counsellor_label}</dd>
          </div>
          <div>
            <dt className="text-xs font-medium text-[#52655e]">{STRINGS.offerModal.timeLabel}</dt>
            <dd className="mt-1 font-mono-num font-semibold text-[#132620]">
              {formatIstDateTime(offer.starts_at)}
            </dd>
          </div>
        </dl>

        <p className="mt-3 text-xs text-[#52655e]">
          {STRINGS.offerModal.holdLabel}:{' '}
          <span className="font-mono-num font-semibold text-[#132620]">
            {formatCountdown(remaining)}
          </span>
        </p>

        {errorMsg && (
          <p
            role="alert"
            className="mt-3 rounded-lg border border-[#fecaca] bg-[#fef2f2] p-3 text-sm text-[#991b1b]"
          >
            {errorMsg}
          </p>
        )}

        <div className="mt-6 flex flex-col gap-3 sm:flex-row-reverse">
          <button
            type="button"
            disabled={busy !== null}
            onClick={handleAccept}
            className="min-h-[44px] flex-1 rounded-lg bg-[#1a6354] px-4 py-2.5 text-sm font-semibold text-white transition-colors duration-150 hover:bg-[#144f43] disabled:opacity-60 whitespace-nowrap focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1a6354]"
          >
            {busy === 'accept' ? STRINGS.offerModal.accepting : STRINGS.offerModal.acceptButton}
          </button>
          <button
            type="button"
            disabled={busy !== null}
            onClick={handleDecline}
            className="min-h-[44px] flex-1 rounded-lg border border-[#e1e6e3] bg-white px-4 py-2.5 text-sm font-medium text-[#132620] transition-colors duration-150 hover:bg-[#f3f5f4] disabled:opacity-60 whitespace-nowrap focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1a6354]"
          >
            {busy === 'decline' ? STRINGS.offerModal.declining : STRINGS.offerModal.declineButton}
          </button>
        </div>
      </div>
    </div>
  );
}
