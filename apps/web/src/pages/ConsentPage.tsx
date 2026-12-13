import { Lock, ShieldCheck, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { AiSupportChat } from '../components/AiSupportChat';
import { IntelligenceDialog } from '../components/IntelligenceDialog';
import { api, type ManagedSlot } from '../lib/api';
import { CHAR_LIMITS } from '../lib/limits';
import { formatIstDateTime } from '../lib/time';
import { STRINGS } from '../strings/en';
import type {
  AiSupportConversation,
  IntelligenceResult,
  PathwayRecommendation,
  RequestShare,
} from '../types';

interface ConsentPageProps {
  requestId: string;
  shares: RequestShare[];
  intelligence?: IntelligenceResult;
  pathwayRecommendation?: PathwayRecommendation;
  availableSlots?: ManagedSlot[];
  selectedPathway?: 'ai_support' | 'human_adviser' | null;
  onSelectPathway?: (pathway: 'ai_support' | 'human_adviser') => Promise<void>;
  onSafetyTriggered?: () => void;
  onRefreshStudentState?: () => Promise<void>;
  showIntelligencePopup: boolean;
  onCloseIntelligencePopup: () => void;
  onOpenIntelligencePopup: () => void;
  onApproveDecisions: (
    requestId: string,
    decisions: Array<{ share_id: string; decision: 'approve' | 'withhold'; edited_text?: string }>,
  ) => Promise<void>;
  onDiscardRequest: (requestId: string) => Promise<void>;
  onBackHome: () => void;
  errorMsg: string | null;
}

export function ConsentPage({
  requestId,
  shares,
  intelligence,
  pathwayRecommendation,
  availableSlots = [],
  selectedPathway,
  onSelectPathway,
  onSafetyTriggered,
  onRefreshStudentState,
  showIntelligencePopup,
  onCloseIntelligencePopup,
  onOpenIntelligencePopup,
  onApproveDecisions,
  onDiscardRequest,
  onBackHome,
  errorMsg,
}: ConsentPageProps) {
  const [decisions, setDecisions] = useState<Record<string, 'approve' | 'withhold'>>(() => {
    const initial: Record<string, 'approve' | 'withhold'> = {};
    for (const s of shares) {
      initial[s.id] = s.status === 'withheld' ? 'withhold' : 'approve';
    }
    return initial;
  });
  const [editedTexts, setEditedTexts] = useState<Record<string, string>>(() => {
    const initial: Record<string, string> = {};
    for (const s of shares) {
      initial[s.id] = s.approved_text ?? s.draft_text;
    }
    return initial;
  });
  const [busy, setBusy] = useState(false);
  const [aiConversation, setAiConversation] = useState<AiSupportConversation | null>(null);
  const [escalationNotice, setEscalationNotice] = useState<string | null>(null);
  const [humanSlots, setHumanSlots] = useState<ManagedSlot[]>(availableSlots);

  const handleChoosePathway = async (pathway: 'ai_support' | 'human_adviser') => {
    setEscalationNotice(null);
    if (onSelectPathway) {
      await onSelectPathway(pathway);
    }
    if (pathway === 'ai_support') {
      const conv = await api.startAiSupportConversation(requestId);
      setAiConversation(conv);
      onCloseIntelligencePopup();
    } else {
      onCloseIntelligencePopup();
    }
  };

  const isEditableShare = (s: RequestShare) =>
    s.recipient_code !== 'other' &&
    ((s.approved_at === null && s.status !== 'withheld') || s.status === 'clarification_requested');

  const actionableShares = shares.filter(isEditableShare);
  const allFinalized = actionableShares.length === 0;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (actionableShares.length === 0) return;
    setBusy(true);
    try {
      await onApproveDecisions(
        requestId,
        actionableShares.map((s) => ({
          share_id: s.id,
          decision: decisions[s.id] ?? 'approve',
          edited_text: editedTexts[s.id],
        })),
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <section aria-labelledby="consent-heading" className="mx-auto max-w-3xl space-y-6">
      <div className="border-b border-[#e1e6e3] pb-5">
        <h1 id="consent-heading" className="text-2xl font-bold tracking-tight text-[#132620]">
          {STRINGS.consent.heading}
        </h1>
        <p className="mt-2 max-w-prose text-sm leading-relaxed text-[#52655e]">
          {STRINGS.consent.subheading}
        </p>
        {intelligence && (
          <button
            type="button"
            onClick={onOpenIntelligencePopup}
            className="mt-3 min-h-[40px] rounded-lg border border-[#d8e5e0] bg-white px-4 py-2 text-xs font-semibold text-[#1a6354] hover:bg-[#f3f8f6] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1a6354]"
          >
            {STRINGS.intelligence.reopenAnalysis}
          </button>
        )}
      </div>

      {intelligence && showIntelligencePopup && (
        <IntelligenceDialog
          result={intelligence}
          pathwayRecommendation={pathwayRecommendation}
          availableSlots={humanSlots}
          selectedPathway={selectedPathway}
          onSelectPathway={handleChoosePathway}
          onClose={onCloseIntelligencePopup}
        />
      )}

      {aiConversation && (
        <AiSupportChat
          initialConversation={aiConversation}
          onSafetyTriggered={() => onSafetyTriggered?.()}
          onEscalatedToHuman={(slots, waitlistStatus) => {
            setHumanSlots(slots);
            setEscalationNotice(
              `Switched to Human Adviser support (waitlist: ${waitlistStatus}). ${
                slots.length > 0
                  ? `${slots.length} open slot(s) are available.`
                  : 'You are connected to the waiting list.'
              } Review and approve your consent shares below.`,
            );
            void onRefreshStudentState?.();
          }}
          onEnded={() => {
            setEscalationNotice(
              'AI conversation ended. You can approve your consent shares below to connect with a human adviser.',
            );
          }}
        />
      )}

      {escalationNotice && (
        <div
          role="status"
          className="rounded-xl border border-[#d8e5e0] bg-[#f3f8f6] p-4 text-xs text-[#132620] space-y-2"
        >
          <p className="font-semibold">{escalationNotice}</p>
          {humanSlots.length > 0 && (
            <p className="font-mono-num text-[#52655e]">
              Next open slot: {humanSlots[0].counsellor_label} ·{' '}
              {formatIstDateTime(humanSlots[0].starts_at)}
            </p>
          )}
        </div>
      )}

      <form onSubmit={handleSubmit} className="space-y-5">
        {shares.map((share) => {
          const isOther = share.recipient_code === 'other';
          const isLocked = !isEditableShare(share);
          const currentDecision = decisions[share.id] ?? 'approve';

          return (
            <div key={share.id} className="rounded-xl border border-[#e1e6e3] bg-white p-6">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <div>
                  <p className="text-xs font-medium text-[#52655e]">
                    {share.recipient_code === 'wellbeing'
                      ? STRINGS.consent.wellbeingLabel
                      : isOther
                        ? STRINGS.consent.localSignpostLabel
                        : STRINGS.consent.sideNeedLabel}
                  </p>
                  <h2 className="mt-0.5 text-base font-bold text-[#132620]">
                    {STRINGS.home.recipientLabels[share.recipient_code] ?? share.recipient_code}
                  </h2>
                </div>
                {share.sn_number && (
                  <span className="font-mono-num text-xs font-semibold text-[#1a6354]">
                    {share.sn_number}
                  </span>
                )}
              </div>

              {isOther ? (
                <p className="mt-3 max-w-prose text-sm leading-relaxed text-[#52655e]">
                  {share.draft_text}
                </p>
              ) : (
                <div className="mt-4 space-y-3 border-t border-[#e1e6e3] pt-4">
                  {share.clarification_note && (
                    <div
                      role="note"
                      className="rounded-lg border border-[#fde68a] bg-[#fffbeb] px-4 py-3 text-xs text-[#92400e]"
                    >
                      <p className="font-semibold">
                        {STRINGS.consent.clarificationBannerPrefix}{' '}
                        <span className="font-normal">{share.clarification_note}</span>
                      </p>
                      <p className="mt-1 text-[#78350f]">{STRINGS.consent.clarificationEditHint}</p>
                    </div>
                  )}

                  <label
                    htmlFor={`draft-${share.id}`}
                    className="block text-xs font-semibold text-[#132620]"
                  >
                    {STRINGS.consent.draftLabel}
                  </label>
                  <textarea
                    id={`draft-${share.id}`}
                    rows={3}
                    disabled={isLocked}
                    maxLength={
                      share.recipient_code === 'wellbeing'
                        ? CHAR_LIMITS.approvalDraftMax
                        : CHAR_LIMITS.deptSummaryMax
                    }
                    value={editedTexts[share.id] ?? share.draft_text}
                    onChange={(e) =>
                      setEditedTexts((prev) => ({ ...prev, [share.id]: e.target.value }))
                    }
                    className="w-full rounded-lg border border-[#e1e6e3] bg-white p-3 text-sm leading-relaxed text-[#132620] disabled:bg-[#f3f5f4] disabled:text-[#52655e] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1a6354]"
                  />

                  {isLocked ? (
                    <p className="flex items-center gap-2 text-xs font-medium text-[#1a6354]">
                      <Lock className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                      <span>
                        {share.status === 'withheld'
                          ? STRINGS.consent.withheldNotice
                          : STRINGS.consent.approvedImmutableNotice}
                      </span>
                    </p>
                  ) : (
                    <div
                      className="flex flex-wrap gap-2 pt-1"
                      role="group"
                      aria-label={share.category}
                    >
                      <button
                        type="button"
                        aria-pressed={currentDecision === 'approve'}
                        onClick={() => setDecisions((prev) => ({ ...prev, [share.id]: 'approve' }))}
                        className={`min-h-[40px] rounded-lg px-4 py-2 text-xs font-semibold transition-colors duration-150 whitespace-nowrap focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1a6354] ${
                          currentDecision === 'approve'
                            ? 'bg-[#1a6354] text-white'
                            : 'border border-[#e1e6e3] bg-white text-[#132620] hover:bg-[#f3f5f4]'
                        }`}
                      >
                        {STRINGS.consent.approveOption}
                      </button>
                      <button
                        type="button"
                        aria-pressed={currentDecision === 'withhold'}
                        onClick={() =>
                          setDecisions((prev) => ({ ...prev, [share.id]: 'withhold' }))
                        }
                        className={`min-h-[40px] rounded-lg px-4 py-2 text-xs font-semibold transition-colors duration-150 whitespace-nowrap focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1a6354] ${
                          currentDecision === 'withhold'
                            ? 'bg-[#132620] text-white'
                            : 'border border-[#e1e6e3] bg-white text-[#132620] hover:bg-[#f3f5f4]'
                        }`}
                      >
                        {STRINGS.consent.withholdOption}
                      </button>
                    </div>
                  )}
                </div>
              )}
            </div>
          );
        })}

        {errorMsg && (
          <p role="alert" className="text-sm text-[#991b1b]">
            {errorMsg}
          </p>
        )}

        <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
          <div className="flex flex-wrap gap-3">
            {!allFinalized ? (
              <button
                type="submit"
                disabled={busy}
                className="inline-flex min-h-[44px] items-center gap-2 rounded-lg bg-[#1a6354] px-5 py-2.5 text-sm font-semibold text-white transition-colors duration-150 hover:bg-[#144f43] disabled:opacity-60 whitespace-nowrap focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1a6354]"
              >
                <ShieldCheck className="h-4 w-4" aria-hidden="true" />
                <span>
                  {busy ? STRINGS.consent.savingApprovals : STRINGS.consent.saveApprovalsButton}
                </span>
              </button>
            ) : (
              <button
                type="button"
                onClick={onBackHome}
                className="min-h-[44px] rounded-lg bg-[#1a6354] px-5 py-2.5 text-sm font-semibold text-white transition-colors duration-150 hover:bg-[#144f43] whitespace-nowrap focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1a6354]"
              >
                {STRINGS.consent.backHomeButton}
              </button>
            )}
          </div>

          {!allFinalized && shares.every((s) => s.approved_at === null) && (
            <button
              type="button"
              disabled={busy}
              onClick={() => void onDiscardRequest(requestId)}
              className="inline-flex min-h-[44px] items-center gap-2 rounded-lg border border-[#e1e6e3] bg-white px-4 py-2 text-sm font-medium text-[#991b1b] transition-colors duration-150 hover:bg-[#fef2f2] whitespace-nowrap focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#991b1b]"
            >
              <Trash2 className="h-4 w-4" aria-hidden="true" />
              <span>{STRINGS.consent.deleteDraftButton}</span>
            </button>
          )}
        </div>
      </form>
    </section>
  );
}
