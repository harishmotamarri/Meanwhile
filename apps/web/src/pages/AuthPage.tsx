import { Info, ShieldCheck } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { api, type AuthProfile } from '../lib/api';
import { STRINGS } from '../strings/en';

interface AuthPageProps {
  onLogin: (studentRef: string) => Promise<void>;
  onOpenDemo: () => void;
  errorMsg: string | null;
}

export function AuthPage({ onLogin, onOpenDemo, errorMsg }: AuthPageProps) {
  const [accountRole, setAccountRole] = useState<'student' | 'adviser'>('student');
  const [profiles, setProfiles] = useState<AuthProfile[]>([]);
  const [selectedRef, setSelectedRef] = useState('');
  const [profilesLoading, setProfilesLoading] = useState(true);
  const [profilesError, setProfilesError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let active = true;
    api.getAuthProfiles()
      .then(({ profiles: loaded }) => {
        if (!active) return;
        setProfiles(loaded);
        setSelectedRef(loaded.find((profile) => profile.role === 'student')?.student_ref ?? '');
      })
      .catch(() => {
        if (active) setProfilesError('Unable to load profiles. Check the configured application database.');
      })
      .finally(() => {
        if (active) setProfilesLoading(false);
      });
    return () => { active = false; };
  }, []);

  const visibleProfiles = useMemo(
    () => profiles.filter((profile) => profile.role === accountRole),
    [profiles, accountRole],
  );
  const activeRef = visibleProfiles.some((profile) => profile.student_ref === selectedRef)
    ? selectedRef
    : visibleProfiles[0]?.student_ref ?? '';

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
    <div className="mx-auto grid w-full max-w-5xl flex-1 content-center gap-x-12 gap-y-6 py-3 sm:gap-y-8 sm:py-6 lg:grid-cols-[minmax(0,1.15fr)_minmax(24rem,0.85fr)] lg:py-2">
      <div className="space-y-6 self-center">
        <div className="space-y-3">
          <p className="font-display text-lg font-medium italic text-[#1a6354]">
            {STRINGS.brand.tagline}
          </p>
          <h1 className="text-3xl font-bold tracking-tight text-[#132620] sm:text-4xl lg:text-5xl">
            {STRINGS.auth.heading}
          </h1>
          <p className="max-w-prose text-base leading-relaxed text-[#42564f]">
            {STRINGS.auth.heroSummary}
          </p>
          <p className="flex items-center gap-2 pt-1 text-sm text-[#42564f]">
            <ShieldCheck className="h-4 w-4 shrink-0 text-[#1a6354]" aria-hidden="true" />
            <span>{STRINGS.auth.subheading}</span>
          </p>
        </div>

        {import.meta.env.DEV && (
          <div className="flex flex-col justify-between gap-3 rounded-xl border border-[#e1e6e3] bg-white px-5 py-4 transition-shadow duration-200 hover:shadow-md sm:flex-row sm:items-center lg:flex-col lg:items-start">
            <p className="text-xs text-[#52655e]">{STRINGS.auth.demoOperatorHint}</p>
            <button
              type="button"
              onClick={onOpenDemo}
              className="min-h-[40px] shrink-0 rounded-lg border border-[#e1e6e3] bg-[#fafbfa] px-3.5 py-2 text-xs font-semibold text-[#132620] transition-colors duration-150 hover:bg-[#f3f5f4] whitespace-nowrap focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1a6354]"
            >
              {STRINGS.auth.openDemoButton}
            </button>
          </div>
        )}
      </div>

      <form
        onSubmit={handleSubmit}
        className="w-full rounded-xl border border-[#e1e6e3] bg-white p-5 transition-shadow duration-200 hover:shadow-md sm:p-7 lg:p-6"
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

        <label
          htmlFor="account-profile-select"
          className="block text-sm font-semibold text-[#132620]"
        >
          {accountRole === 'student' ? STRINGS.auth.studentLabel : STRINGS.auth.adviserLabel}
        </label>
        <select
          id="account-profile-select"
          value={activeRef}
          onChange={(e) => setSelectedRef(e.target.value)}
          disabled={profilesLoading || visibleProfiles.length === 0}
          className="mt-2 block min-h-[44px] w-full rounded-lg border border-[#e1e6e3] bg-white px-3.5 py-2 text-sm text-[#132620] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1a6354]"
        >
          {visibleProfiles.map((profile) => (
            <option key={profile.id} value={profile.student_ref}>
              {profile.display_name} ({profile.student_ref})
            </option>
          ))}
        </select>
        {profilesLoading && <p className="mt-2 text-xs text-[#52655e]">Loading profiles…</p>}
        {!profilesLoading && !profilesError && visibleProfiles.length === 0 && (
          <p className="mt-2 text-xs text-[#52655e]">No profiles are configured for this role.</p>
        )}
        {profilesError && <p role="alert" className="mt-2 text-sm text-[#991b1b]">{profilesError}</p>}
        {accountRole === 'adviser' && (
          <p className="mt-2.5 text-xs leading-relaxed text-[#52655e]">
            {STRINGS.auth.adviserHint}
          </p>
        )}

        {errorMsg && (
          <p role="alert" className="mt-3 text-sm text-[#991b1b]">
            {errorMsg}
          </p>
        )}

        <button
          type="submit"
          disabled={busy || profilesLoading || !activeRef}
          className="mt-5 min-h-[44px] w-full rounded-lg bg-[#1a6354] px-4 py-2.5 text-sm font-semibold text-white transition-all duration-150 hover:bg-[#144f43] enabled:hover:shadow-md motion-safe:enabled:hover:-translate-y-0.5 disabled:opacity-60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1a6354]"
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
    </div>
  );
}
