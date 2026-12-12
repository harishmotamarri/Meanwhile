import { STRINGS } from '../strings/en';
import type { IntelligenceResult } from '../types';

interface IntelligenceSummaryProps {
  result: IntelligenceResult;
}

export function IntelligenceSummary({ result }: IntelligenceSummaryProps) {
  const riskTone =
    result.riskAssessment.level === 'critical' || result.riskAssessment.level === 'high'
      ? 'border-[#fecaca] bg-[#fef2f2] text-[#991b1b]'
      : result.riskAssessment.level === 'medium'
        ? 'border-[#f3d28b] bg-[#fffbeb] text-[#92400e]'
        : 'border-[#cfe4dc] bg-[#f0f8f5] text-[#164b3e]';

  return (
    <section
      aria-labelledby="intelligence-heading"
      className="rounded-xl border border-[#d8e5e0] bg-[#f3f8f6] p-5"
    >
      <h2 id="intelligence-heading" className="text-sm font-bold text-[#132620]">
        {STRINGS.intelligence.heading}
      </h2>
      <p className="mt-1 text-xs leading-relaxed text-[#52655e]">
        {STRINGS.intelligence.disclaimer}
      </p>
      <div className={`mt-3 rounded-lg border px-3.5 py-3 ${riskTone}`}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-xs font-semibold">{STRINGS.intelligence.riskLevel}</p>
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="rounded-full bg-white/80 px-2.5 py-1 text-xs font-bold">
              {STRINGS.intelligence.riskLevels[result.riskAssessment.level]}
            </span>
            {typeof result.priorityScore === 'number' && (
              <span className="font-mono-num rounded-full bg-white/80 px-2.5 py-1 text-xs font-bold">
                {STRINGS.intelligence.priorityScoreLabel}: {result.priorityScore} / 100
              </span>
            )}
          </div>
        </div>
        <p className="mt-1 text-xs font-semibold">
          {STRINGS.intelligence.riskPriorities[result.riskAssessment.priority]}
        </p>
        <p className="mt-1 text-xs leading-relaxed">
          {result.riskAssessment.basis
            .map(
              (basis) =>
                STRINGS.intelligence.riskBasis[
                  basis as keyof typeof STRINGS.intelligence.riskBasis
                ] ?? basis,
            )
            .join(' · ')}
        </p>
      </div>
      <div className="mt-3 rounded-lg border border-[#d8e5e0] bg-white px-3.5 py-3">
        <p className="text-xs font-semibold text-[#52655e]">{STRINGS.intelligence.supportStatus}</p>
        <p className="mt-1 text-sm font-semibold text-[#132620]">
          {STRINGS.intelligence.supportStatuses[result.supportStatus.category]}
        </p>
        <p className="mt-1 text-xs leading-relaxed text-[#52655e]">
          {STRINGS.intelligence.supportActions[result.supportStatus.category]}
        </p>
      </div>
      <dl className="mt-4 grid gap-3 text-sm sm:grid-cols-2">
        <div>
          <dt className="text-xs font-semibold text-[#52655e]">{STRINGS.intelligence.sentiment}</dt>
          <dd className="mt-0.5 text-[#132620]">
            {STRINGS.intelligence.sentiments[result.sentiment.label]}
            {result.sentiment.evidence.length > 0 && ` · ${result.sentiment.evidence.join(', ')}`}
          </dd>
        </div>
        <div>
          <dt className="text-xs font-semibold text-[#52655e]">{STRINGS.intelligence.emotions}</dt>
          <dd className="mt-0.5 text-[#132620]">
            {result.emotions.length > 0
              ? result.emotions
                  .map((emotion) => `${emotion.label} (${emotion.evidence.join(', ')})`)
                  .join('; ')
              : STRINGS.intelligence.noEmotion}
          </dd>
        </div>
        <div>
          <dt className="text-xs font-semibold text-[#52655e]">{STRINGS.intelligence.keywords}</dt>
          <dd className="mt-0.5 text-[#132620]">
            {result.keywords.length > 0
              ? result.keywords
                  .map((group) => `${group.category}: ${group.terms.join(', ')}`)
                  .join('; ')
              : STRINGS.intelligence.noKeywords}
          </dd>
        </div>
        <div>
          <dt className="text-xs font-semibold text-[#52655e]">
            {STRINGS.intelligence.behaviorTrend}
          </dt>
          <dd className="mt-0.5 text-[#132620]">
            {STRINGS.intelligence.trends[result.behaviorTrend.label]}
          </dd>
        </div>
      </dl>
      <p className="mt-3 text-xs font-medium text-[#52655e]">
        {STRINGS.intelligence.providers[result.analysisProvider]}
      </p>
      {result.analysisWarning && (
        <p role="status" className="mt-1 text-xs leading-relaxed text-[#92400e]">
          {STRINGS.intelligence.analysisWarningLabel}: {result.analysisWarning}
        </p>
      )}
      <p className="mt-3 border-t border-[#d8e5e0] pt-3 text-xs leading-relaxed text-[#52655e]">
        {result.crisis.phraseMatched
          ? STRINGS.intelligence.crisisMatched
          : STRINGS.intelligence.noCrisisPhrase}
      </p>
      <p className="mt-2 text-xs leading-relaxed text-[#52655e]">{result.explanation}</p>
    </section>
  );
}
