import { ArrowLeft, CalendarClock, Check, CheckCircle2, Edit3, MessageSquare } from 'lucide-react';
import { useState } from 'react';
import { api } from '../lib/api';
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
import type { ClarificationAnswer, FollowUpQuestion, IntelligenceResult } from '../types';

interface IntakePageProps {
  initialRawText?: string;
  isDemoScenario?: boolean;
  initialAvailability?: AvailabilityCell[];
  onSubmitIntake: (
    rawText: string,
    availabilityBlocks?: AvailabilityCell[],
    schedulingNote?: string,
    clarificationSessionId?: string,
    clarificationAnswers?: ClarificationAnswer[],
    clientSubmissionId?: string,
  ) => Promise<void>;
  onSafetyTriggered?: (intelligence?: IntelligenceResult) => void;
  errorMsg: string | null;
}

type IntakeStage = 'compose' | 'clarify' | 'review';

export function IntakePage({
  initialRawText = '',
  isDemoScenario = false,
  initialAvailability,
  onSubmitIntake,
  onSafetyTriggered,
  errorMsg,
}: IntakePageProps) {
  const [stage, setStage] = useState<IntakeStage>('compose');
  const [rawText, setRawText] = useState(initialRawText);
  const [shareAvailability, setShareAvailability] = useState(true);
  const [cells, setCells] = useState<AvailabilityCell[]>(() =>
    initialAvailability && initialAvailability.length > 0
      ? initialAvailability
      : createEmptyAvailabilityGrid(),
  );
  const [schedulingNote, setSchedulingNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);

  const [sessionId, setSessionId] = useState<string | null>(null);
  const [questions, setQuestions] = useState<FollowUpQuestion[]>([]);
  const [currentIdx, setCurrentIdx] = useState(0);
  const [answersById, setAnswersById] = useState<Record<string, ClarificationAnswer>>({});
  const [draftAnswer, setDraftAnswer] = useState('');
  const [submissionId] = useState(() =>
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID()
      : `sub-${Date.now()}`,
  );

  const limits = getCharacterLimitState(rawText, CHAR_LIMITS.intakeMin, CHAR_LIMITS.intakeMax);
  const currentQuestion = questions[currentIdx] ?? null;

  const buildOrderedAnswers = (
    map: Record<string, ClarificationAnswer>,
    qList: FollowUpQuestion[],
  ): ClarificationAnswer[] =>
    qList
      .map((q) => map[q.id])
      .filter((item): item is ClarificationAnswer => Boolean(item));

  const handleInitialSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!limits.isValid || busy) return;
    setBusy(true);
    setLocalError(null);
    try {
      const res = await api.startClarification(rawText);
      if (res.safety_triggered) {
        onSafetyTriggered?.(res.intelligence);
        return;
      }
      if (!res.needs_follow_up || !res.questions || res.questions.length === 0) {
        await onSubmitIntake(
          rawText,
          shareAvailability ? cells : undefined,
          shareAvailability ? schedulingNote : undefined,
          res.session_id,
          [],
          submissionId,
        );
        return;
      }
      setSessionId(res.session_id ?? null);
      setQuestions(res.questions);
      setCurrentIdx(0);
      setAnswersById({});
      setDraftAnswer('');
      setStage('clarify');
    } catch {
      // Graceful fallback: never block student intake if clarification service fails
      await onSubmitIntake(
        rawText,
        shareAvailability ? cells : undefined,
        shareAvailability ? schedulingNote : undefined,
        undefined,
        undefined,
        submissionId,
      );
    } finally {
      setBusy(false);
    }
  };

  const commitQuestionStep = async (skipped: boolean, finishEarly: boolean) => {
    if (!currentQuestion || !sessionId || busy) return;
    const answerText = skipped ? null : draftAnswer.trim() || null;
    const entry: ClarificationAnswer = {
      question_id: currentQuestion.id,
      question: currentQuestion.question,
      answer: answerText,
      skipped: skipped || !answerText,
    };
    const nextMap = { ...answersById, [currentQuestion.id]: entry };
    setAnswersById(nextMap);

    const ordered = buildOrderedAnswers(nextMap, questions);
    if (finishEarly) {
      setBusy(true);
      setLocalError(null);
      try {
        const res = await api.stepClarification(sessionId, ordered, true);
        if (res.safety_triggered) {
          onSafetyTriggered?.(res.intelligence);
          return;
        }
      } catch {
        // Proceed to review even if step sync fails
      } finally {
        setBusy(false);
      }
      setStage('review');
      return;
    }

    if (currentIdx + 1 < questions.length) {
      const nextQ = questions[currentIdx + 1];
      setCurrentIdx(currentIdx + 1);
      setDraftAnswer(nextMap[nextQ.id]?.answer ?? '');
      return;
    }

    setBusy(true);
    setLocalError(null);
    try {
      const res = await api.stepClarification(sessionId, ordered, false);
      if (res.safety_triggered) {
        onSafetyTriggered?.(res.intelligence);
        return;
      }
      const updatedQuestions = res.questions ?? questions;
      setQuestions(updatedQuestions);
      if (
        res.completion_status === 'awaiting_clarification' &&
        updatedQuestions.length > currentIdx + 1
      ) {
        const nextQ = updatedQuestions[currentIdx + 1];
        setCurrentIdx(currentIdx + 1);
        setDraftAnswer(nextMap[nextQ.id]?.answer ?? '');
      } else {
        setStage('review');
      }
    } catch {
      setStage('review');
    } finally {
      setBusy(false);
    }
  };

  const handleFinalSubmit = async () => {
    if (busy) return;
    setBusy(true);
    setLocalError(null);
    try {
      const ordered = buildOrderedAnswers(answersById, questions);
      await onSubmitIntake(
        rawText,
        shareAvailability ? cells : undefined,
        shareAvailability ? schedulingNote : undefined,
        sessionId ?? undefined,
        ordered,
        submissionId,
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
          <p className="mt-3 rounded-lg border border-[#d8e5e0] bg-[#f3f8f6] px-4 py-3 text-xs leading-relaxed text-[#52655e]">
            {STRINGS.intake.analysisNotice}
          </p>
        </div>

        {stage === 'compose' && (
          <form onSubmit={handleInitialSubmit} className="mt-6 space-y-4">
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

            <div className="space-y-3 rounded-xl border border-[#e1e6e3] bg-[#fafbfa] p-4">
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
                            className={`flex min-h-[36px] items-center justify-center rounded-md border text-xs font-semibold transition-colors duration-150 ${
                              selected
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

            {(errorMsg || localError) && (
              <p role="alert" className="text-sm text-[#991b1b]">
                {errorMsg || localError}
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
        )}

        {stage === 'clarify' && currentQuestion && (
          <div className="mt-6 space-y-5">
            <div className="rounded-lg border border-[#e1e6e3] bg-[#fafbfa] p-4">
              <p className="text-xs font-semibold text-[#52655e]">Your initial message</p>
              <p className="mt-1 text-sm text-[#132620]">{rawText}</p>
            </div>

            <div className="space-y-4 rounded-xl border border-[#d8e5e0] bg-[#f7faf8] p-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#1a6354]">
                  <MessageSquare className="h-4 w-4" aria-hidden="true" />
                  <span>
                    Question {currentIdx + 1} of {questions.length}
                  </span>
                </span>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void commitQuestionStep(true, true)}
                  className="text-xs font-semibold text-[#52655e] underline underline-offset-4 hover:text-[#132620]"
                >
                  Finish Intake
                </button>
              </div>

              <h2 className="text-base font-bold text-[#132620]">{currentQuestion.question}</h2>

              {currentQuestion.type === 'single_choice' && currentQuestion.options.length > 0 ? (
                <div className="grid gap-2 sm:grid-cols-2">
                  {currentQuestion.options.map((opt) => {
                    const selected = draftAnswer === opt;
                    return (
                      <button
                        key={opt}
                        type="button"
                        onClick={() => setDraftAnswer(opt)}
                        className={`min-h-[42px] rounded-lg border px-3.5 py-2 text-left text-xs font-medium transition-colors duration-150 ${
                          selected
                            ? 'border-[#1a6354] bg-[#1a6354] text-white'
                            : 'border-[#e1e6e3] bg-white text-[#132620] hover:bg-[#f3f5f4]'
                        }`}
                      >
                        {opt}
                      </button>
                    );
                  })}
                </div>
              ) : (
                <textarea
                  rows={3}
                  maxLength={500}
                  value={draftAnswer}
                  onChange={(e) => setDraftAnswer(e.target.value)}
                  placeholder="Share a brief answer (optional)..."
                  className="w-full rounded-lg border border-[#e1e6e3] bg-white p-3 text-sm text-[#132620] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1a6354]"
                />
              )}

              <div className="flex flex-wrap items-center justify-between gap-2 pt-2">
                <div className="flex flex-wrap gap-2">
                  {currentIdx > 0 && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => {
                        const prevQ = questions[currentIdx - 1];
                        setCurrentIdx(currentIdx - 1);
                        setDraftAnswer(answersById[prevQ.id]?.answer ?? '');
                      }}
                      className="inline-flex min-h-[40px] items-center gap-1 rounded-lg border border-[#e1e6e3] bg-white px-3.5 text-xs font-semibold text-[#132620] hover:bg-[#f3f5f4]"
                    >
                      <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Back</span>
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void commitQuestionStep(true, false)}
                    className="min-h-[40px] rounded-lg border border-[#e1e6e3] bg-white px-4 text-xs font-semibold text-[#52655e] hover:bg-[#f3f5f4] hover:text-[#132620]"
                  >
                    Skip
                  </button>
                </div>

                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void commitQuestionStep(!draftAnswer.trim(), false)}
                  className="min-h-[40px] rounded-lg bg-[#1a6354] px-5 text-xs font-semibold text-white hover:bg-[#144f43] disabled:opacity-50"
                >
                  {busy ? 'Saving...' : 'Continue'}
                </button>
              </div>
            </div>
          </div>
        )}

        {stage === 'review' && (
          <div className="mt-6 space-y-5">
            <div className="flex items-center gap-2 text-sm font-semibold text-[#1a6354]">
              <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
              <span>Ready to review before creating your consent drafts</span>
            </div>

            <div className="rounded-lg border border-[#e1e6e3] bg-[#fafbfa] p-4">
              <div className="flex items-center justify-between gap-2">
                <p className="text-xs font-semibold text-[#52655e]">Initial message</p>
                <button
                  type="button"
                  onClick={() => setStage('compose')}
                  className="inline-flex items-center gap-1 text-xs font-semibold text-[#1a6354] hover:underline"
                >
                  <Edit3 className="h-3 w-3" aria-hidden="true" />
                  <span>Edit</span>
                </button>
              </div>
              <p className="mt-1 text-sm text-[#132620]">{rawText}</p>
            </div>

            {questions.length > 0 && (
              <ul className="divide-y divide-[#e1e6e3] rounded-lg border border-[#e1e6e3]">
                {questions.map((q, idx) => {
                  const ans = answersById[q.id];
                  return (
                    <li key={q.id} className="flex items-start justify-between gap-3 p-3.5 text-xs">
                      <div>
                        <p className="font-semibold text-[#132620]">{q.question}</p>
                        <p className="mt-1 text-[#52655e]">
                          {ans && !ans.skipped && ans.answer ? ans.answer : 'Skipped'}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          setCurrentIdx(idx);
                          setDraftAnswer(ans?.answer ?? '');
                          setStage('clarify');
                        }}
                        className="shrink-0 font-semibold text-[#1a6354] hover:underline"
                      >
                        Edit
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}

            {(errorMsg || localError) && (
              <p role="alert" className="text-sm text-[#991b1b]">
                {errorMsg || localError}
              </p>
            )}

            <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
              <button
                type="button"
                disabled={busy}
                onClick={() => setStage(questions.length > 0 ? 'clarify' : 'compose')}
                className="min-h-[42px] rounded-lg border border-[#e1e6e3] bg-white px-4 text-xs font-semibold text-[#132620] hover:bg-[#f3f5f4]"
              >
                Back to edit
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleFinalSubmit()}
                className="min-h-[44px] rounded-lg bg-[#1a6354] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[#144f43] disabled:opacity-50"
              >
                {busy ? STRINGS.intake.submitting : 'Confirm & prepare consent drafts'}
              </button>
            </div>
          </div>
        )}
      </div>
    </section>
  );
}
