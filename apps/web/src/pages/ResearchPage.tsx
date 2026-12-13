import { Download, FileText } from 'lucide-react';
import researchDocxUrl from '../../../../assets/Research Paper Names.docx?url';
import { STRINGS } from '../strings/en';

/**
 * Renders the two-page research evidence Word document directly inside the Research tab.
 */
export function ResearchPage() {
  return (
    <section aria-labelledby="research-heading" className="mx-auto w-full max-w-4xl space-y-6 pb-8">
      <div className="flex flex-col justify-between gap-4 border-b border-[#e1e6e3] pb-5 sm:flex-row sm:items-end">
        <div>
          <h1 id="research-heading" className="text-2xl font-bold tracking-tight text-[#132620]">
            {STRINGS.research.heading}
          </h1>
          <p className="mt-2 max-w-prose text-sm leading-relaxed text-[#52655e]">
            {STRINGS.research.subheading}
          </p>
        </div>

        <a
          href={researchDocxUrl}
          download={STRINGS.research.documentName}
          className="inline-flex min-h-[42px] shrink-0 items-center gap-2 rounded-lg border border-[#e1e6e3] bg-white px-4 py-2 text-xs font-semibold text-[#132620] transition-all duration-150 hover:bg-[#f3f5f4] hover:shadow-sm motion-safe:hover:-translate-y-0.5 whitespace-nowrap focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1a6354]"
        >
          <Download className="h-4 w-4 text-[#1a6354]" aria-hidden="true" />
          <span>{STRINGS.research.downloadLabel}</span>
        </a>
      </div>

      {/* Word Page 1 */}
      <article
        aria-label={`${STRINGS.research.pageBadgePrefix} 1 of ${STRINGS.research.pageCountTotal}`}
        className="rounded-xl border border-[#e1e6e3] bg-white p-6 shadow-xs sm:p-10"
      >
        <div className="mb-6 flex flex-wrap items-center justify-between gap-2 border-b border-[#e1e6e3] pb-3 text-xs text-[#52655e]">
          <span className="inline-flex items-center gap-1.5 font-medium text-[#132620]">
            <FileText className="h-4 w-4 text-[#1a6354]" aria-hidden="true" />
            {STRINGS.research.documentName}
          </span>
          <span className="font-mono-num rounded-full bg-[#f3f5f4] px-2.5 py-0.5 font-semibold text-[#1a6354]">
            {STRINGS.research.pageBadgePrefix} 1 / {STRINGS.research.pageCountTotal}
          </span>
        </div>

        <div className="space-y-6 text-sm leading-relaxed text-[#132620]">
          <section className="space-y-3">
            <h2 className="text-xl font-bold text-[#132620]">Research Paper Names</h2>
            <p>
              <strong>Paper 1:</strong>{' '}
              <em>
                The Reach, Effectiveness, Adoption, Implementation, and Maintenance of Digital
                Mental Health Interventions for College Students: A Systematic Review
              </em>{' '}
              (2024).
            </p>
            <p>
              <strong>Paper 2:</strong>{' '}
              <em>Improving Access to City and Hackney Adult Mental Health Services</em> (2017).
            </p>
          </section>

          <section className="space-y-4 border-t border-[#e1e6e3] pt-5">
            <h2 className="text-xl font-bold text-[#132620]">
              Important Research Findings Aligned with Meanwhile
            </h2>

            <div className="space-y-2.5">
              <h3 className="text-base font-bold text-[#132620]">
                Paper 1 – Digital Student Support
              </h3>
              <ul className="list-disc space-y-1.5 pl-5 text-[#2d4039]">
                <li>Digital interventions can improve mental-health outcomes among college students.</li>
                <li>Student engagement and adoption are important for successful digital support.</li>
                <li>
                  Digital platforms can provide accessible support beyond traditional in-person
                  services.
                </li>
                <li>
                  Providing resources and regular communication while students wait can address the
                  gap between submitting a request and receiving professional support.
                </li>
              </ul>
              <p className="rounded-lg bg-[#f3f5f4] px-3.5 py-2.5 text-sm text-[#132620]">
                <strong>Meanwhile connection:</strong> Student dashboard, wellbeing resources,
                progress tracking and weekly check-ins.
              </p>
            </div>

            <div className="space-y-2.5 pt-2">
              <h3 className="text-base font-bold text-[#132620]">
                Paper 2 – Referral and Appointment Management
              </h3>
              <ul className="list-disc space-y-1.5 pl-5 text-[#2d4039]">
                <li>Centralised referral systems simplify access to support services.</li>
                <li>Reviewing referrals daily instead of weekly helps reduce delays.</li>
                <li>Centralised appointment booking improves coordination.</li>
                <li>Appointment reminders help reduce missed appointments.</li>
                <li>Monitoring waiting times helps identify delays in service delivery.</li>
              </ul>
              <p className="rounded-lg bg-[#f3f5f4] px-3.5 py-2.5 text-sm text-[#132620]">
                <strong>Meanwhile connection:</strong> One Support Portal, AI-assisted triage,
                department routing, waiting-list prioritisation, Slot Rescue and staff dashboard
              </p>
            </div>
          </section>

          <section className="space-y-4 border-t border-[#e1e6e3] pt-5">
            <h2 className="text-xl font-bold text-[#132620]">
              Statistics That Matter to Meanwhile
            </h2>

            <div className="space-y-3">
              <h3 className="text-base font-bold text-[#132620]">
                Paper 1 – Referral and Waiting-Time Management
              </h3>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="rounded-lg border border-[#e1e6e3] bg-[#f8f9f8] p-4">
                  <p className="font-mono-num text-2xl font-bold text-[#1a6354]">34%</p>
                  <p className="mt-1 font-semibold text-[#132620]">Waiting-time reduction</p>
                  <p className="mt-1 text-xs text-[#52655e]">60.7 days to 40.1 days.</p>
                </div>

                <div className="rounded-lg border border-[#e1e6e3] bg-[#f8f9f8] p-4">
                  <p className="font-mono-num text-2xl font-bold text-[#1a6354]">49% → 74%</p>
                  <p className="mt-1 font-semibold text-[#132620]">Appointment attendance</p>
                  <p className="mt-1 text-xs text-[#52655e]">
                    Derived from missed first appointments falling from 51% to 26%.
                  </p>
                </div>
              </div>

              <p className="text-sm text-[#42564f]">
                Relevance: Supports Meanwhile&apos;s referral coordination, appointment tracking and
                Slot Rescue concepts.
              </p>
            </div>
          </section>
        </div>
      </article>

      {/* Word Page 2 */}
      <article
        aria-label={`${STRINGS.research.pageBadgePrefix} 2 of ${STRINGS.research.pageCountTotal}`}
        className="rounded-xl border border-[#e1e6e3] bg-white p-6 shadow-xs sm:p-10"
      >
        <div className="mb-6 flex flex-wrap items-center justify-between gap-2 border-b border-[#e1e6e3] pb-3 text-xs text-[#52655e]">
          <span className="inline-flex items-center gap-1.5 font-medium text-[#132620]">
            <FileText className="h-4 w-4 text-[#1a6354]" aria-hidden="true" />
            {STRINGS.research.documentName}
          </span>
          <span className="font-mono-num rounded-full bg-[#f3f5f4] px-2.5 py-0.5 font-semibold text-[#1a6354]">
            {STRINGS.research.pageBadgePrefix} 2 / {STRINGS.research.pageCountTotal}
          </span>
        </div>

        <div className="space-y-4 text-sm leading-relaxed text-[#132620]">
          <h3 className="text-base font-bold text-[#132620]">Paper 2 – Digital Student Support</h3>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="rounded-lg border border-[#e1e6e3] bg-[#f8f9f8] p-4">
              <p className="font-mono-num text-2xl font-bold text-[#1a6354]">80%+</p>
              <p className="mt-1 font-semibold text-[#132620]">Intervention effectiveness</p>
              <p className="mt-1 text-xs text-[#52655e]">
                Digital interventions improved their primary outcomes fully or partially.
              </p>
            </div>

            <div className="rounded-lg border border-[#e1e6e3] bg-[#f8f9f8] p-4">
              <p className="font-mono-num text-2xl font-bold text-[#1a6354]">95</p>
              <p className="mt-1 font-semibold text-[#132620]">Studies reviewed</p>
              <p className="mt-1 text-xs text-[#52655e]">
                Evidence base for digital mental-health interventions.
              </p>
            </div>
          </div>

          <p className="text-sm text-[#42564f]">
            Relevance: Supports Meanwhile&apos;s digital support and student engagement features.
          </p>
        </div>
      </article>
    </section>
  );
}
