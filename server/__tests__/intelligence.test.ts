import { describe, expect, it } from 'vitest';
import { analyzeStudentText } from '../intelligence';
import { VirtualClock } from '../clock';
import { SnAdapter } from '../snAdapter';
import { MeanwhileStore } from '../store';
import type { CheckinRec } from '../store';

function checkin(mood: CheckinRec['mood'], day: number): CheckinRec {
  return {
    id: `checkin-${day}`,
    user_id: 'student-1',
    mood,
    note_text: null,
    safety_flagged: false,
    created_at: new Date(`2026-12-${String(day).padStart(2, '0')}T00:00:00Z`),
  };
}

describe('student intelligence', () => {
  it('returns explainable sentiment, emotion cues, and topic keywords without a numeric score', () => {
    const result = analyzeStudentText(
      'I feel anxious about my exam deadline, but hopeful about getting support.',
      [],
    );

    expect(result.sentiment.label).toBe('mixed');
    expect(result.sentiment.evidence).toEqual(['hopeful', 'anxious']);
    expect(result.emotions).toContainEqual({
      label: 'Stress or worry',
      evidence: ['anxious'],
    });
    expect(result.keywords).toContainEqual({ category: 'Study', terms: ['deadline', 'exam'] });
    expect(result.crisis.phraseMatched).toBe(false);
    expect(result.supportStatus.category).toBe('not_assessed');
    expect(result.explanation).toContain('not a diagnosis');
    expect(result).not.toHaveProperty('score');
  });

  it('ignores negated cues and uses the existing urgent phrase gate', () => {
    const negated = analyzeStudentText('I am not anxious and have no exam deadline.', []);
    expect(negated.sentiment.label).toBe('neutral');
    expect(negated.emotions).toHaveLength(0);
    expect(negated.keywords).toContainEqual({ category: 'Study', terms: ['deadline', 'exam'] });

    const crisis = analyzeStudentText('I want to kill myself.', []);
    expect(crisis.crisis).toEqual({ phraseMatched: true, method: 'fixed_phrase_check' });
    expect(crisis.supportStatus.category).toBe('urgent_support');
  });

  it('describes recent mood patterns only when enough history exists', () => {
    expect(
      analyzeStudentText('', [checkin('same', 1), checkin('better', 2)]).behaviorTrend,
    ).toEqual({
      label: 'insufficient_history',
      checkinsAnalyzed: 2,
    });

    const improving = analyzeStudentText('', [
      checkin('worse', 1),
      checkin('same', 2),
      checkin('better', 3),
    ]);
    expect(improving.behaviorTrend).toEqual({ label: 'improving', checkinsAnalyzed: 3 });
    expect(
      analyzeStudentText('', [checkin('worse', 1), checkin('better', 2), checkin('worse', 3)])
        .behaviorTrend.label,
    ).toBe('mixed');
  });

  it('returns the explanation with student intake without persisting an intelligence record', async () => {
    const store = new MeanwhileStore({
      clock: new VirtualClock(undefined, 'demo'),
      snAdapter: new SnAdapter({ mode: 'mock' }),
    });
    const student = store.usersByRef.get('STU-AISHA')!;
    const result = await store.createRequest(
      student.id,
      'I feel worried about my exam deadline and need academic support.',
    );

    expect(result.safety_triggered).toBe(false);
    if (result.safety_triggered) throw new Error('unexpected safety trigger');
    expect(result.intelligence.sentiment.label).toBe('negative');
    expect(result.intelligence.keywords).toContainEqual({
      category: 'Study',
      terms: ['deadline', 'exam'],
    });
    expect(result.intelligence.supportStatus.category).toBe('not_assessed');
    const checkin = await store.submitCheckin(student.id, 'worse', 'A difficult week.');
    expect(checkin.intelligence).toMatchObject({
      supportStatus: { category: 'adviser_follow_up', basis: 'student_checkin' },
    });
    expect(store).not.toHaveProperty('intelligence');
  });
});
