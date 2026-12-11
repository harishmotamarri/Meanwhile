import { Info, ShieldCheck } from 'lucide-react';
import { useState } from 'react';
import { STRINGS } from '../strings/en';

const STUDENT_PROFILES = [
  { ref: 'STU-AISHA', name: 'Aisha Khan', note: 'Undergraduate (Demo lead)', isMinor: false },
  { ref: 'STU-KABIR', name: 'Kabir Mehta', note: 'Under 18 test account', isMinor: true },
  {
    ref: 'STU-ROHAN',
    name: 'Rohan Verma',
    note: 'Waiting student (earliest joined)',
    isMinor: false,
  },
  {
    ref: 'STU-MEERA',
    name: 'Meera Nair',
    note: 'Waiting student (Adviser priority)',
    isMinor: false,
  },
  { ref: 'STU-ZOYA', name: 'Zoya Siddiqui', note: 'Confirmed session holder', isMinor: false },
];

const ADVISER_PROFILES = [
  {
    ref: 'ADV-MEERA-S',
    name: 'Meera Sharma',
    note: 'Wellbeing Adviser · Role x_mw.adviser',
  },
];

interface AuthPageProps {
  onLogin: (studentRef: string) => Promise<void>;
  onOpenDemo: () => void;
  errorMsg: string | null;
}

export function AuthPage({ onLogin, onOpenDemo, errorMsg }: AuthPageProps) {
  const [accountRole, setAccountRole] = useState<'student' | 'adviser'>('student');
  const [selectedStudentRef, setSelectedStudentRef] = useState('STU-AISHA');
  const [selectedAdviserRef, setSelectedAdviserRef] = useState('ADV-MEERA-S');
  const [busy, setBusy] = useState(false);

  const activeRef = accountRole === 'adviser' ? selectedAdviserRef : selectedStudentRef;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      await onLogin(activeRef);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mx-auto max-w-xl space-y-8 py-4 sm:py-8">
      <div className="space-y-3">
        <p className="text-sm font-medium text-[#1a6354]">{STRINGS.brand.tagline}</p>
        <h1 className="text-3xl font-bold tracking-tight text-[#132620] sm:text-4xl">
          {STRINGS.auth.heading}
        </h1>
        <p className="max-w-prose text-base leading-relaxed text-[#52655e]">
          {STRINGS.auth.heroSummary}
        </p>
        <p className="flex items-center gap-2 pt-1 text-sm text-[#52655e]">
          <ShieldCheck className="h-4 w-4 shrink-0 text-[#1a6354]" aria-hidden="true" />
          <span>{STRINGS.auth.subheading}</span>
        </p>
      </div>

      <form
        onSubmit={handleSubmit}
        className="rounded-xl border border-[#e1e6e3] bg-white p-6 sm:p-8"
      >
        <div role="group" aria-label={STRINGS.auth.roleLegend} className="mb-5">
          <span className="block text-xs font-semibold text-[#52655e]">
            {STRINGS.auth.roleLegend}
          </span>
          <div className="mt-2 grid grid-cols-2 gap-1.5 rounded-lg bg-[#f3f5f4] p-1">
            <button
              type="button"
              onClick={() => setAccountRole('student')}
              aria-pressed={accountRole === 'student'}
              className={`min-h-[40px] rounded-md px-3 text-xs font-semibold transition-colors duration-150 whitespace-nowrap ${
                accountRole === 'student'
                  ? 'bg-white text-[#132620] shadow-xs'
                  : 'text-[#52655e] hover:text-[#132620]'
              }`}
            >
              {STRINGS.auth.roleStudent}
            </button>
            <button
              type="button"
              onClick={() => setAccountRole('adviser')}
              aria-pressed={accountRole === 'adviser'}
              className={`min-h-[40px] rounded-md px-3 text-xs font-semibold transition-colors duration-150 whitespace-nowrap ${
                accountRole === 'adviser'
                  ? 'bg-white text-[#132620] shadow-xs'
                  : 'text-[#52655e] hover:text-[#132620]'
              }`}
            >
              {STRINGS.auth.roleAdviser}
            </button>
          </div>
        </div>

        {accountRole === 'student' ? (
          <>
            <label
              htmlFor="student-profile-select"
              className="block text-sm font-semibold text-[#132620]"
            >
              {STRINGS.auth.studentLabel}
            </label>
            <select
              id="student-profile-select"
              value={selectedStudentRef}
              onChange={(e) => setSelectedStudentRef(e.target.value)}
              className="mt-2 block min-h-[44px] w-full rounded-lg border border-[#e1e6e3] bg-white px-3.5 py-2 text-sm text-[#132620] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1a6354]"
            >
              {STUDENT_PROFILES.map((p) => (
                <option key={p.ref} value={p.ref}>
                  {p.name} ({p.ref}) — {p.note}
                </option>
              ))}
            </select>
          </>
        ) : (
          <>
            <label
              htmlFor="adviser-profile-select"
              className="block text-sm font-semibold text-[#132620]"
            >
              {STRINGS.auth.adviserLabel}
            </label>
            <select
              id="adviser-profile-select"
              value={selectedAdviserRef}
              onChange={(e) => setSelectedAdviserRef(e.target.value)}
              className="mt-2 block min-h-[44px] w-full rounded-lg border border-[#e1e6e3] bg-white px-3.5 py-2 text-sm text-[#132620] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1a6354]"
            >
              {ADVISER_PROFILES.map((p) => (
                <option key={p.ref} value={p.ref}>
                  {p.name} ({p.ref}) — {p.note}
                </option>
              ))}
            </select>
            <p className="mt-2.5 text-xs leading-relaxed text-[#52655e]">
              {STRINGS.auth.adviserHint}
            </p>
          </>
        )}

        {errorMsg && (
          <p role="alert" className="mt-3 text-sm text-[#991b1b]">
            {errorMsg}
          </p>
        )}

        <button
          type="submit"
          disabled={busy}
          className="mt-5 min-h-[44px] w-full rounded-lg bg-[#1a6354] px-4 py-2.5 text-sm font-semibold text-white transition-colors duration-150 hover:bg-[#144f43] disabled:opacity-60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1a6354]"
        >
          {busy
            ? STRINGS.auth.signingIn
            : accountRole === 'adviser'
              ? STRINGS.auth.signInAdviserButton
              : STRINGS.auth.signInButton}
        </button>

        <div
          role="status"
          className="mt-5 flex items-start gap-2.5 rounded-lg bg-[#f3f5f4] px-3.5 py-3 text-xs leading-relaxed text-[#52655e]"
        >
          <Info className="mt-0.5 h-4 w-4 shrink-0 text-[#1a6354]" aria-hidden="true" />
          <span>{STRINGS.brand.mockAuthBanner}</span>
        </div>
      </form>

      <div className="flex flex-col justify-between gap-3 rounded-xl border border-[#e1e6e3] bg-white px-5 py-4 sm:flex-row sm:items-center">
        <p className="text-xs text-[#52655e]">{STRINGS.auth.demoOperatorHint}</p>
        <button
          type="button"
          onClick={onOpenDemo}
          className="min-h-[40px] shrink-0 rounded-lg border border-[#e1e6e3] bg-[#fafbfa] px-3.5 py-2 text-xs font-semibold text-[#132620] transition-colors duration-150 hover:bg-[#f3f5f4] whitespace-nowrap focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1a6354]"
        >
          {STRINGS.auth.openDemoButton}
        </button>
      </div>
    </div>
  );
}
