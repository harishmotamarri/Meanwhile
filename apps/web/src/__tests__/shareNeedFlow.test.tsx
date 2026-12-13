// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { IntelligenceDialog } from '../components/IntelligenceDialog';
import { api } from '../lib/api';
import { ConsentPage } from '../pages/ConsentPage';
import { IntakePage } from '../pages/IntakePage';
import { STRINGS } from '../strings/en';
import type { AiSupportConversation, IntelligenceResult, RequestShare } from '../types';

const SAMPLE_INTELLIGENCE: IntelligenceResult = {
  analysisProvider: 'local_fallback',
  analysisWarning: null,
  sentiment: { label: 'negative', evidence: ['overwhelmed'] },
  emotions: [{ label: 'anxious', evidence: ['overwhelmed'] }],
  crisis: { phraseMatched: false, method: 'fixed_phrase_check' },
  keywords: [{ category: 'exams', terms: ['exam'] }],
  behaviorTrend: { label: 'insufficient_history', checkinsAnalyzed: 0 },
  riskAssessment: {
    level: 'medium',
    priority: 'standard',
    basis: ['difficult_language_indicators'],
    method: 'local_rules',
  },
  supportStatus: { category: 'not_assessed', basis: 'no_explicit_signal' },
  explanation: 'Summary explanation.',
  priorityScore: 42,
};

const SAMPLE_SHARE: RequestShare = {
  id: 'share-1',
  request_id: 'req-1',
  recipient_code: 'wellbeing',
  category: 'wellbeing',
  draft_text: 'Feeling overwhelmed before exams.',
  approved_text: null,
  status: 'pending_consent',
  send_to_servicenow: true,
  approved_at: null,
  sent_at: null,
  sn_number: null,
  decline_reason: null,
  clarification_note: null,
  escalated_at: null,
};

describe('Share need flow updates', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    Object.defineProperty(globalThis, 'IS_REACT_ACT_ENVIRONMENT', {
      configurable: true,
      value: true,
    });
    if (typeof HTMLDialogElement !== 'undefined') {
      HTMLDialogElement.prototype.showModal = function () {
        this.open = true;
      };
      HTMLDialogElement.prototype.close = function () {
        this.open = false;
      };
    }
    if (typeof Element !== 'undefined' && !Element.prototype.scrollIntoView) {
      Element.prototype.scrollIntoView = vi.fn();
    }
    container = document.createElement('div');
    document.body.append(container);
    root = createRoot(container);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    act(() => root.unmount());
    container.remove();
  });

  it('omits the Groq live analysis notice from IntakePage', () => {
    act(() =>
      root.render(
        <IntakePage onSubmitIntake={vi.fn().mockResolvedValue(undefined)} errorMsg={null} />,
      ),
    );
    expect(container.textContent).not.toContain('When Groq live analysis is enabled');
    expect(container.textContent).not.toContain(STRINGS.intake.analysisNotice);
  });

  it('shows AI analysis on left and Human analysis on right at bottom of IntelligenceDialog without support status or pathway text', () => {
    const onSelectAiAnalysis = vi.fn();
    const onSelectHumanAnalysis = vi.fn();

    act(() =>
      root.render(
        <IntelligenceDialog
          result={SAMPLE_INTELLIGENCE}
          onSelectAiAnalysis={onSelectAiAnalysis}
          onSelectHumanAnalysis={onSelectHumanAnalysis}
          onClose={vi.fn()}
        />,
      ),
    );

    expect(container.textContent).toContain(STRINGS.intelligence.analysisPopupTitle);
    expect(container.textContent).not.toContain(STRINGS.intelligence.supportStatus);
    expect(container.textContent).not.toContain(
      STRINGS.intelligence.supportStatuses.not_assessed,
    );
    expect(container.textContent).not.toContain(STRINGS.intelligence.supportActions.not_assessed);
    expect(container.textContent).not.toContain('Choose your support pathway');
    expect(container.textContent).not.toContain('Option A');
    expect(container.textContent).not.toContain('Option B');

    const footerButtons = [...container.querySelectorAll('dialog > div:last-child button')];
    expect(footerButtons.map((b) => b.textContent?.trim())).toEqual([
      STRINGS.intelligence.aiAnalysisButton,
      STRINGS.intelligence.humanAnalysisButton,
    ]);

    act(() => (footerButtons[0] as HTMLButtonElement).click());
    expect(onSelectAiAnalysis).toHaveBeenCalledTimes(1);

    act(() => (footerButtons[1] as HTMLButtonElement).click());
    expect(onSelectHumanAnalysis).toHaveBeenCalledTimes(1);
  });

  it('shows Check AI analysis after View complaint analysis and opens the chatbot', async () => {
    const mockConversation: AiSupportConversation = {
      conversation_id: 'conv-1',
      request_id: 'req-1',
      selected_pathway: 'ai_support',
      threshold_used: 50,
      status: 'active',
      human_escalated: false,
      messages: [
        {
          id: 'msg-1',
          role: 'assistant',
          content: 'Hi! Here to help you review your request.',
          created_at: '2026-12-13T10:00:00Z',
        },
      ],
      created_at: '2026-12-13T10:00:00Z',
      updated_at: '2026-12-13T10:00:00Z',
    };
    const spy = vi
      .spyOn(api, 'startAiSupportConversation')
      .mockResolvedValue(mockConversation);

    act(() =>
      root.render(
        <ConsentPage
          requestId="req-1"
          shares={[SAMPLE_SHARE]}
          intelligence={SAMPLE_INTELLIGENCE}
          showIntelligencePopup={false}
          onCloseIntelligencePopup={vi.fn()}
          onOpenIntelligencePopup={vi.fn()}
          onApproveDecisions={vi.fn().mockResolvedValue(undefined)}
          onDiscardRequest={vi.fn().mockResolvedValue(undefined)}
          onBackHome={vi.fn()}
          errorMsg={null}
        />,
      ),
    );

    const buttons = [...container.querySelectorAll('button')];
    const viewIdx = buttons.findIndex((b) =>
      b.textContent?.includes(STRINGS.intelligence.reopenAnalysis),
    );
    const checkAiIdx = buttons.findIndex((b) =>
      b.textContent?.includes(STRINGS.intelligence.checkAiAnalysis),
    );
    expect(viewIdx).toBeGreaterThanOrEqual(0);
    expect(checkAiIdx).toBe(viewIdx + 1);

    await act(async () => {
      buttons[checkAiIdx].click();
    });

    expect(spy).toHaveBeenCalledWith('req-1');
    expect(container.textContent).toContain('Meanwhile AI Support Assistant');
    expect(container.textContent).toContain('Hi! Here to help you review your request.');
  });
});
