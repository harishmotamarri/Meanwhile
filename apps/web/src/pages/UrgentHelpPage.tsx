import { ArrowLeft, PhoneCall } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { IntelligenceSummary } from '../components/IntelligenceSummary';
import { BUNDLED_URGENT_HELPLINES } from '../data/urgentHelp';
import { STRINGS } from '../strings/en';
import type { IntelligenceResult } from '../types';

interface PhoneContact {
  helpline: string;
  displayNumber: string;
  dialNumber: string;
}

interface UrgentHelpPageProps {
  intelligence: IntelligenceResult | null;
  onReturn: () => void;
}

export function UrgentHelpPage({ intelligence, onReturn }: UrgentHelpPageProps) {
  const [selectedPhone, setSelectedPhone] = useState<PhoneContact | null>(null);
  const dialogRef = useRef<HTMLDialogElement>(null);
  const cancelButtonRef = useRef<HTMLButtonElement>(null);
  const returnFocusRef = useRef<HTMLAnchorElement | null>(null);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    if (selectedPhone && !dialog.open) {
      dialog.showModal();
      cancelButtonRef.current?.focus();
    } else if (!selectedPhone && dialog.open) {
      dialog.close();
      returnFocusRef.current?.focus();
    }
  }, [selectedPhone]);

  return (
    <section
      aria-live="assertive"
      aria-labelledby="urgent-help-heading"
      className="mx-auto max-w-3xl space-y-6"
    >
      <div className="rounded-xl border border-[#fecaca] bg-white p-6 sm:p-8">
        <h1
          id="urgent-help-heading"
          className="text-2xl font-bold tracking-tight text-[#991b1b] sm:text-3xl"
        >
          {STRINGS.urgent.heading}
        </h1>
        <p className="mt-3 max-w-prose text-base leading-relaxed text-[#132620]">
          {STRINGS.urgent.subheading}
        </p>
        <p className="mt-2 text-xs text-[#52655e]">{STRINGS.urgent.offlineReadyNote}</p>

        <ul className="mt-6 divide-y divide-[#e1e6e3] border-t border-[#e1e6e3]">
          {BUNDLED_URGENT_HELPLINES.map((line) => (
            <li
              key={line.id}
              className="flex flex-col justify-between gap-3 rounded-lg px-3 py-4 transition-colors duration-150 hover:bg-[#f8f9f8] sm:flex-row sm:items-center"
            >
              <div>
                <h2 className="text-base font-semibold text-[#132620]">{line.name}</h2>
              </div>
              <div className="flex flex-wrap gap-2">
                {line.number.split('/').map((number) => {
                  const displayNumber = number.trim();
                  const dialNumber = displayNumber.replace(/[^\d+]/g, '');
                  return (
                    <a
                      key={`${line.id}:${dialNumber}`}
                      href={`tel:${dialNumber}`}
                      aria-label={`Call ${displayNumber}`}
                      onClick={(event) => {
                        event.preventDefault();
                        returnFocusRef.current = event.currentTarget;
                        setSelectedPhone({
                          helpline: line.name,
                          displayNumber,
                          dialNumber,
                        });
                      }}
                      className="inline-flex min-h-[44px] shrink-0 items-center justify-center gap-2 rounded-lg bg-[#991b1b] px-4 py-2 text-sm font-semibold text-white transition-all duration-150 hover:bg-[#7f1d1d] hover:shadow-md motion-safe:hover:-translate-y-0.5 whitespace-nowrap focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#991b1b]"
                    >
                      <PhoneCall className="h-4 w-4" aria-hidden="true" />
                      <span className="font-mono-num">{displayNumber}</span>
                    </a>
                  );
                })}
              </div>
            </li>
          ))}
        </ul>

        {intelligence && (
          <div className="mt-6">
            <IntelligenceSummary result={intelligence} />
          </div>
        )}

        <div className="mt-6 border-t border-[#e1e6e3] pt-5">
          <button
            type="button"
            onClick={onReturn}
            className="inline-flex min-h-[44px] items-center gap-2 rounded-lg border border-[#e1e6e3] bg-white px-4 py-2 text-sm font-medium text-[#132620] transition-all duration-150 hover:bg-[#f3f5f4] hover:shadow-sm motion-safe:hover:-translate-y-0.5 whitespace-nowrap focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1a6354]"
          >
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            <span>{STRINGS.urgent.returnButton}</span>
          </button>
        </div>
      </div>

      <dialog
        ref={dialogRef}
        aria-labelledby="urgent-call-title"
        aria-describedby="urgent-call-description"
        onCancel={(event) => {
          event.preventDefault();
          setSelectedPhone(null);
        }}
        className="fixed inset-0 m-auto max-h-[calc(100%-2rem)] w-[calc(100%-2rem)] max-w-md rounded-2xl border border-[#e1e6e3] bg-white p-6 text-[#132620] shadow-2xl backdrop:bg-black/45 backdrop:backdrop-blur-xs"
      >
        {selectedPhone && (
          <>
            <h2 id="urgent-call-title" className="text-xl font-bold tracking-tight">
              {STRINGS.urgent.callConfirmTitle}
            </h2>
            <p id="urgent-call-description" className="mt-2 text-sm leading-relaxed text-[#52655e]">
              {selectedPhone.helpline}
            </p>
            <p className="mt-3 font-mono-num text-lg font-semibold">{selectedPhone.displayNumber}</p>
            <p className="mt-2 text-xs text-[#52655e]">{STRINGS.urgent.callConfirmBody}</p>
            <div className="mt-6 flex justify-end gap-3">
              <button
                ref={cancelButtonRef}
                type="button"
                onClick={() => setSelectedPhone(null)}
                className="min-h-[44px] rounded-lg border border-[#e1e6e3] bg-white px-4 py-2 text-sm font-semibold text-[#132620] transition-colors hover:bg-[#f3f5f4] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1a6354]"
              >
                {STRINGS.urgent.cancelCall}
              </button>
              <a
                href={`tel:${selectedPhone.dialNumber}`}
                onClick={() => setSelectedPhone(null)}
                className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-lg bg-[#991b1b] px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-[#7f1d1d] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#991b1b]"
              >
                <PhoneCall className="h-4 w-4" aria-hidden="true" />
                {STRINGS.urgent.callNow}
              </a>
            </div>
          </>
        )}
      </dialog>
    </section>
  );
}
