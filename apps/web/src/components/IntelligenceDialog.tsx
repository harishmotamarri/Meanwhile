import { useEffect, useRef } from 'react';
import { STRINGS } from '../strings/en';
import type { IntelligenceResult } from '../types';
import { IntelligenceSummary } from './IntelligenceSummary';

interface IntelligenceDialogProps {
  result: IntelligenceResult;
  onSelectAiAnalysis?: () => void;
  onSelectHumanAnalysis?: () => void;
  busy?: boolean;
  onClose: () => void;
}

export function IntelligenceDialog({
  result,
  onSelectAiAnalysis,
  onSelectHumanAnalysis,
  busy = false,
  onClose,
}: IntelligenceDialogProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (!dialog.open) dialog.showModal();
    return () => {
      if (dialog.open) dialog.close();
    };
  }, []);

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby="intelligence-dialog-title"
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      className="fixed inset-0 m-auto max-h-[calc(100%-2rem)] w-[calc(100%-2rem)] max-w-2xl rounded-2xl border border-[#d8e5e0] bg-white p-5 text-[#132620] shadow-2xl backdrop:bg-black/50 backdrop:backdrop-blur-xs sm:p-6"
    >
      <div className="flex items-start justify-between gap-4 border-b border-[#e1e6e3] pb-4">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wide text-[#1a6354]">
            {STRINGS.intelligence.providers[result.analysisProvider]} · Meanwhile bot
          </p>
          <h2
            id="intelligence-dialog-title"
            className="mt-1 text-xl font-bold tracking-tight text-[#132620]"
          >
            {STRINGS.intelligence.analysisPopupTitle}
          </h2>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="min-h-[40px] shrink-0 rounded-lg border border-[#e1e6e3] px-3 text-xs font-semibold text-[#132620] hover:bg-[#f3f5f4] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1a6354]"
        >
          {STRINGS.intelligence.analysisPopupContinue}
        </button>
      </div>

      <div className="mt-4 max-h-[65vh] space-y-4 overflow-y-auto pr-1">
        <IntelligenceSummary result={result} />
      </div>

      <div className="mt-4 flex items-center justify-between gap-3 border-t border-[#e1e6e3] pt-4">
        <button
          type="button"
          disabled={busy}
          onClick={() => (onSelectAiAnalysis ? onSelectAiAnalysis() : onClose())}
          className="min-h-[42px] rounded-lg bg-[#1a6354] px-4 py-2 text-xs font-semibold text-white hover:bg-[#144f43] disabled:opacity-60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1a6354]"
        >
          {STRINGS.intelligence.aiAnalysisButton}
        </button>
        <button
          type="button"
          disabled={busy}
          onClick={() => (onSelectHumanAnalysis ? onSelectHumanAnalysis() : onClose())}
          className="min-h-[42px] rounded-lg border border-[#e1e6e3] bg-white px-4 py-2 text-xs font-semibold text-[#132620] hover:bg-[#f3f5f4] disabled:opacity-60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1a6354]"
        >
          {STRINGS.intelligence.humanAnalysisButton}
        </button>
      </div>
    </dialog>
  );
}
