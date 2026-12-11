export type RecipientCode = 'wellbeing' | 'academic' | 'finance' | 'accommodation' | 'other';

const BANNED_HEALTH_TERMS: string[] = [
  'depress',
  'anxiety',
  'anxious',
  'panic',
  'therapy',
  'therapist',
  'counselling',
  'counseling',
  'counsellor',
  'counselor',
  'mental',
  'suicid',
  'self-harm',
  'self harm',
  'ptsd',
  'bipolar',
  'psychiatr',
  'psycholog',
  'medication',
  'insomnia',
  'trauma',
  'diagnos',
  'symptom',
  'disorder',
  'clinic',
  'health',
  'distress',
  'crisis',
  'burnout',
  'overwhelm',
];

const FALLBACK_DEPT_TEMPLATES: Record<string, string> = {
  academic:
    'Student requests a confidential academic adjustment review regarding upcoming coursework deadlines.',
  finance: 'Student requests information on short-term fee deferral or student bursary options.',
  accommodation:
    'Student requests a confidential hostel or housing review regarding their current room arrangement.',
};

const FIRST_PERSON_RE = /\b(I|I'm|I've|I'd|my|me|mine)\b/i;

export interface SplitNeed {
  recipient_code: RecipientCode;
  category: string;
  draft_text: string;
  send_to_servicenow: boolean;
}

export interface SplitOutput {
  needs: SplitNeed[];
  used_fallback: boolean;
}

export function containsHealthTerms(text: string): boolean {
  const lowered = text.toLowerCase();
  return BANNED_HEALTH_TERMS.some((term) => lowered.includes(term));
}

export function sanitizeDepartmentDraft(recipientCode: string, candidate: string): string {
  const cleaned = candidate.replace(/\s+/g, ' ').trim();
  if (
    !cleaned ||
    cleaned.length > 200 ||
    FIRST_PERSON_RE.test(cleaned) ||
    containsHealthTerms(cleaned)
  ) {
    return (
      FALLBACK_DEPT_TEMPLATES[recipientCode] ??
      'Student requests confidential practical support from this campus office.'
    );
  }
  return cleaned;
}

export function ruleBasedSplit(rawText: string): SplitOutput {
  const lowered = rawText.toLowerCase();
  const compact = rawText.replace(/\s+/g, ' ').trim();
  const needs: SplitNeed[] = [
    {
      recipient_code: 'wellbeing',
      category: 'Wellbeing listening & counselling support',
      draft_text: `Student shared a personal wellbeing concern and requested a listening session: ${compact.slice(0, 340)}`,
      send_to_servicenow: true,
    },
  ];

  const sideCandidates: SplitNeed[] = [];
  if (
    [
      'exam',
      'assignment',
      'deadline',
      'extension',
      'course',
      'attendance',
      'grade',
      'lecture',
    ].some((k) => lowered.includes(k))
  ) {
    sideCandidates.push({
      recipient_code: 'academic',
      category: 'Academic deadline & adjustment desk',
      draft_text: FALLBACK_DEPT_TEMPLATES.academic,
      send_to_servicenow: true,
    });
  }
  if (
    [
      'fee',
      'tuition',
      'rent',
      'money',
      'bursary',
      'scholarship',
      'financial',
      'loan',
      'afford',
    ].some((k) => lowered.includes(k))
  ) {
    sideCandidates.push({
      recipient_code: 'finance',
      category: 'Student finance & bursary office',
      draft_text: FALLBACK_DEPT_TEMPLATES.finance,
      send_to_servicenow: true,
    });
  }
  if (
    ['hostel', 'room', 'roommate', 'dorm', 'housing', 'accommodation', 'noise', 'flat'].some((k) =>
      lowered.includes(k),
    )
  ) {
    sideCandidates.push({
      recipient_code: 'accommodation',
      category: 'Hostel & accommodation desk',
      draft_text: FALLBACK_DEPT_TEMPLATES.accommodation,
      send_to_servicenow: true,
    });
  }
  if (
    ['visa', 'passport', 'library', 'club', 'transport', 'bus', 'mentor', 'peer'].some((k) =>
      lowered.includes(k),
    )
  ) {
    sideCandidates.push({
      recipient_code: 'other',
      category: 'Campus signposting resources',
      draft_text:
        'Signposted to campus student hub and peer support resources (kept private, not routed to ServiceNow).',
      send_to_servicenow: false,
    });
  }

  needs.push(...sideCandidates.slice(0, 3));
  return { needs, used_fallback: true };
}

function validateLlmPayload(payload: unknown): SplitOutput {
  if (
    !payload ||
    typeof payload !== 'object' ||
    !Array.isArray((payload as { needs?: unknown }).needs)
  ) {
    throw new Error('Missing needs list');
  }
  const rawNeeds = (payload as { needs: unknown[] }).needs;
  let wellbeingNeed: SplitNeed | null = null;
  const sideNeeds: SplitNeed[] = [];
  const seen = new Set<string>();

  for (const item of rawNeeds) {
    if (!item || typeof item !== 'object') continue;
    const rec = item as Record<string, unknown>;
    const code = String(rec.recipient_code ?? '')
      .toLowerCase()
      .trim() as RecipientCode;
    if (!['wellbeing', 'academic', 'finance', 'accommodation', 'other'].includes(code)) continue;
    if (seen.has(code)) continue;
    seen.add(code);
    const category = String(rec.category || code).slice(0, 80);
    const draft = String(rec.draft_text || '').trim();

    if (code === 'wellbeing') {
      wellbeingNeed = {
        recipient_code: 'wellbeing',
        category,
        draft_text: (draft || 'Student requested a wellbeing listening session.').slice(0, 500),
        send_to_servicenow: true,
      };
    } else if (code === 'other') {
      sideNeeds.push({
        recipient_code: 'other',
        category,
        draft_text: (draft || 'Signposted to campus resources (not sent to ServiceNow).').slice(
          0,
          200,
        ),
        send_to_servicenow: false,
      });
    } else {
      sideNeeds.push({
        recipient_code: code,
        category,
        draft_text: sanitizeDepartmentDraft(code, draft),
        send_to_servicenow: true,
      });
    }
  }

  if (!wellbeingNeed) {
    throw new Error('Wellbeing main need required');
  }
  return { needs: [wellbeingNeed, ...sideNeeds.slice(0, 3)], used_fallback: false };
}

export async function splitStudentRequest(
  rawText: string,
  options: { groqMode: string; groqApiKey: string; groqModel: string; timeoutMs: number },
): Promise<SplitOutput> {
  if (options.groqMode !== 'live' || !options.groqApiKey) {
    return ruleBasedSplit(rawText);
  }

  const systemPrompt =
    'You split a student support message into 1 wellbeing main need and up to 3 side needs ' +
    '(academic, finance, accommodation, other). Never diagnose, never assign risk or scores, ' +
    'never rank. For academic/finance/accommodation, draft_text MUST be third-person, <=200 chars, ' +
    'and contain ZERO health or mental-health terms. Return strict JSON: ' +
    '{"needs":[{"recipient_code":"wellbeing|academic|finance|accommodation|other","category":"...","draft_text":"..."}]}';

  for (let attempt = 0; attempt < 2; attempt += 1) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), options.timeoutMs);
    try {
      const resp = await fetch('https://api.groq.com/openai/v1/chat/completions', {
        method: 'POST',
        signal: controller.signal,
        headers: {
          Authorization: `Bearer ${options.groqApiKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          model: options.groqModel,
          temperature: 0.2,
          response_format: { type: 'json_object' },
          messages: [
            { role: 'system', content: systemPrompt },
            { role: 'user', content: rawText },
          ],
        }),
      });
      if (!resp.ok) throw new Error(`Groq HTTP ${resp.status}`);
      const json = (await resp.json()) as {
        choices?: Array<{ message?: { content?: string } }>;
      };
      const content = json.choices?.[0]?.message?.content ?? '';
      return validateLlmPayload(JSON.parse(content));
    } catch {
      if (attempt === 1) {
        return ruleBasedSplit(rawText);
      }
    } finally {
      clearTimeout(timer);
    }
  }
  return ruleBasedSplit(rawText);
}
