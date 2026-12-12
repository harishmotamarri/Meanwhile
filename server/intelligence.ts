import { evaluateSafety } from './safety';
import type { CheckinRec } from './store';

export type SentimentLabel = 'positive' | 'mixed' | 'neutral' | 'negative';

export interface IntelligenceResult {
  sentiment: {
    label: SentimentLabel;
    evidence: string[];
  };
  emotions: Array<{
    label: string;
    evidence: string[];
  }>;
  crisis: {
    phraseMatched: boolean;
    method: 'fixed_phrase_check';
  };
  keywords: Array<{
    category: string;
    terms: string[];
  }>;
  behaviorTrend: {
    label: 'insufficient_history' | 'steady' | 'improving' | 'more_difficult' | 'mixed';
    checkinsAnalyzed: number;
  };
  supportStatus: {
    category: 'not_assessed' | 'checkin_recorded' | 'adviser_follow_up' | 'urgent_support';
    basis: 'no_explicit_signal' | 'student_checkin' | 'fixed_phrase_check';
  };
  explanation: string;
}

const SENTIMENT_TERMS = {
  positive: [
    'better',
    'calm',
    'confident',
    'encouraged',
    'excited',
    'grateful',
    'hope',
    'hopeful',
    'improve',
    'manageable',
    'relieved',
    'safe',
    'steady',
    'supported',
  ],
  negative: [
    'afraid',
    'angry',
    'anxious',
    'anxiety',
    'exhausted',
    'frustrated',
    'hard',
    'hopeless',
    'lonely',
    'overwhelmed',
    'panic',
    'sad',
    'scared',
    'stressed',
    'stressful',
    'struggling',
    'worse',
    'worried',
  ],
} as const;

const EMOTION_TERMS: Record<string, readonly string[]> = {
  'Stress or worry': ['anxious', 'anxiety', 'overwhelmed', 'stressed', 'stressful', 'worried'],
  'Sadness or isolation': ['hopeless', 'lonely', 'sad'],
  'Anger or frustration': ['angry', 'frustrated'],
  Fear: ['afraid', 'scared'],
  'Hope or relief': ['encouraged', 'grateful', 'hope', 'hopeful', 'relieved'],
  Fatigue: ['exhausted'],
};

const KEYWORD_GROUPS: Record<string, readonly string[]> = {
  Study: ['assignment', 'class', 'course', 'deadline', 'exam', 'grade', 'lecture', 'study'],
  Finance: ['afford', 'bursary', 'fee', 'financial', 'loan', 'money', 'scholarship', 'tuition'],
  Housing: ['accommodation', 'dorm', 'hostel', 'housing', 'noise', 'room', 'roommate'],
  Wellbeing: ['counselling', 'counseling', 'help', 'support', 'therapy', 'wellbeing'],
  Sleep: ['insomnia', 'sleep', 'tired'],
  Relationships: ['friend', 'family', 'relationship', 'roommate'],
};

const NEGATIONS = new Set([
  'no',
  'not',
  'never',
  "don't",
  'dont',
  "can't",
  'cannot',
  'isnt',
  "isn't",
  'without',
]);

function matchedTerms(text: string, terms: readonly string[], ignoreNegation = true): string[] {
  const clauses = text.toLowerCase().split(/[.!?,;:\n]+/);
  return terms.filter((term) => {
    const termTokens = term.toLowerCase().split(/\s+/);
    for (const clause of clauses) {
      const tokens = clause.match(/[a-z']+/g) ?? [];
      for (let i = 0; i <= tokens.length - termTokens.length; i += 1) {
        if (!termTokens.every((token, offset) => tokens[i + offset] === token)) continue;
        const contextStart = Math.max(0, i - 3);
        const negated =
          ignoreNegation && tokens.slice(contextStart, i).some((token) => NEGATIONS.has(token));
        if (!negated) return true;
      }
    }
    return false;
  });
}

function behaviorTrend(checkins: CheckinRec[]): IntelligenceResult['behaviorTrend'] {
  const recent = checkins
    .filter((checkin) => !checkin.safety_flagged)
    .sort((a, b) => a.created_at.getTime() - b.created_at.getTime())
    .slice(-3);
  if (recent.length < 3) {
    return { label: 'insufficient_history', checkinsAnalyzed: recent.length };
  }

  const values = recent.map((checkin) => ({ worse: -1, same: 0, better: 1 })[checkin.mood]);
  const [first, middle, last] = values;
  const label =
    first === middle && middle === last
      ? 'steady'
      : first <= middle && middle <= last && first < last
        ? 'improving'
        : first >= middle && middle >= last && first > last
          ? 'more_difficult'
          : 'mixed';
  return { label, checkinsAnalyzed: recent.length };
}

export function analyzeStudentText(
  text: string,
  checkins: CheckinRec[],
  currentMood?: CheckinRec['mood'],
): IntelligenceResult {
  const positive = matchedTerms(text, SENTIMENT_TERMS.positive);
  const negative = matchedTerms(text, SENTIMENT_TERMS.negative);
  const sentimentLabel: SentimentLabel =
    positive.length > 0 && negative.length > 0
      ? 'mixed'
      : positive.length > 0
        ? 'positive'
        : negative.length > 0
          ? 'negative'
          : 'neutral';

  const emotions = Object.entries(EMOTION_TERMS)
    .map(([label, terms]) => ({ label, evidence: matchedTerms(text, terms) }))
    .filter((emotion) => emotion.evidence.length > 0);
  const keywords = Object.entries(KEYWORD_GROUPS)
    .map(([category, terms]) => ({ category, terms: matchedTerms(text, terms, false) }))
    .filter((group) => group.terms.length > 0);

  const phraseMatched = evaluateSafety(text).triggered;
  const supportStatus: IntelligenceResult['supportStatus'] = phraseMatched
    ? { category: 'urgent_support', basis: 'fixed_phrase_check' }
    : currentMood === 'worse'
      ? { category: 'adviser_follow_up', basis: 'student_checkin' }
      : currentMood
        ? { category: 'checkin_recorded', basis: 'student_checkin' }
        : { category: 'not_assessed', basis: 'no_explicit_signal' };

  return {
    sentiment: {
      label: sentimentLabel,
      evidence: [...positive, ...negative],
    },
    emotions,
    crisis: {
      phraseMatched,
      method: 'fixed_phrase_check',
    },
    keywords,
    behaviorTrend: behaviorTrend(checkins),
    supportStatus,
    explanation:
      'Fast, local keyword heuristics with matched terms shown as evidence. This is not a diagnosis or complete safety assessment.',
  };
}
