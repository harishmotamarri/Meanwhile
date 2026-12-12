import { LifeBuoy, LogOut, Menu, X } from 'lucide-react';
import { useState } from 'react';
import logoUrl from '../../../../assets/logo.png';
import { STRINGS } from '../strings/en';

export type AppRoute =
  | '/'
  | '/adviser'
  | '/intake'
  | '/consent'
  | '/availability'
  | '/checkin'
  | '/support'
  | '/brief'
  | '/withdraw'
  | '/urgent'
  | '/demo';

interface TopBarProps {
  currentRoute: AppRoute;
  isAuthenticated: boolean;
  userRole?: string;
  onNavigate: (route: AppRoute) => void;
  onSignOut: () => void;
}

export function TopBar({
  currentRoute,
  isAuthenticated,
  userRole,
  onNavigate,
  onSignOut,
}: TopBarProps) {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const isAdviser = isAuthenticated && userRole === 'adviser';
  const hasKineticBackground =
    !isAuthenticated &&
    (currentRoute === '/' || currentRoute === '/support' || currentRoute === '/urgent');

  const demoNavItem = import.meta.env.DEV ? [{ route: '/demo' as AppRoute, label: STRINGS.nav.demo }] : [];
  const navItems: Array<{ route: AppRoute; label: string }> = isAdviser
    ? [
        { route: '/adviser', label: STRINGS.nav.adviserQueue },
        { route: '/support', label: STRINGS.nav.support },
        ...demoNavItem,
      ]
    : isAuthenticated
      ? [
          { route: '/', label: STRINGS.nav.home },
          { route: '/intake', label: STRINGS.nav.intake },
          { route: '/availability', label: STRINGS.nav.availability },
          { route: '/checkin', label: STRINGS.nav.checkin },
          { route: '/support', label: STRINGS.nav.support },
          ...demoNavItem,
        ]
      : [
          { route: '/', label: STRINGS.nav.home },
          { route: '/support', label: STRINGS.nav.support },
          ...demoNavItem,
        ];

  const go = (route: AppRoute) => {
    setMobileMenuOpen(false);
    onNavigate(route);
  };

  const isActiveRoute = (route: AppRoute) =>
    currentRoute === route || (isAdviser && route === '/adviser' && currentRoute === '/');

  return (
    <header
      className={`relative z-30 ${
        hasKineticBackground
          ? 'mx-auto w-full max-w-6xl rounded-b-3xl border-x border-b border-[#e1e6e3]/70 bg-white/80 shadow-[0_10px_30px_rgba(19,38,32,0.08)] backdrop-blur-md'
          : 'border-b border-[#e1e6e3] bg-white'
      }`}
    >
      <div className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-4 py-3.5 sm:px-6 lg:gap-6">
        {/* Zone 1: Single-element brand wordmark */}
        <a
          href={isAdviser ? '/adviser' : '/'}
          onClick={(e) => {
            e.preventDefault();
            go(isAdviser ? '/adviser' : '/');
          }}
          className="font-display flex shrink-0 items-center gap-2.5 rounded text-lg font-bold tracking-tight text-[#132620] transition-opacity duration-150 hover:opacity-80 whitespace-nowrap focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1a6354]"
        >
          <img src={logoUrl} alt="" className="h-10 w-10 shrink-0 rounded-md object-cover" />
          {STRINGS.brand.name}
        </a>

        <nav
          aria-label="Main navigation"
          className="hidden flex-1 items-center justify-center gap-1 lg:flex xl:gap-2"
        >
          {navItems.map((item) => {
            const active = isActiveRoute(item.route);
            return (
              <a
                key={item.route}
                href={item.route}
                onClick={(e) => {
                  e.preventDefault();
                  go(item.route);
                }}
                aria-current={active ? 'page' : undefined}
                className={`whitespace-nowrap rounded-full px-2.5 py-2 text-[0.7rem] font-semibold uppercase tracking-wide transition-colors xl:px-3 ${
                  active
                    ? 'bg-white/75 text-[#132620]'
                    : 'text-[#52655e] hover:bg-white/60 hover:text-[#132620]'
                }`}
              >
                {item.label}
              </a>
            );
          })}
        </nav>

        {/* Primary action and mobile menu */}
        <div className="flex shrink-0 items-center gap-2">
          {isAdviser ? (
            <button
              type="button"
              onClick={onSignOut}
              aria-label={STRINGS.brand.signOut}
              className="inline-flex min-h-[40px] items-center gap-2 rounded-full border border-[#e1e6e3] bg-white px-4 py-2 text-xs font-semibold text-[#132620] transition-colors duration-150 hover:bg-[#f3f5f4] whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1a6354]"
            >
              <LogOut className="h-4 w-4" aria-hidden="true" />
              <span className="hidden sm:inline">{STRINGS.brand.signOut}</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={() => go('/urgent')}
              aria-label={STRINGS.brand.urgentQuickAction}
              className="inline-flex min-h-[40px] items-center gap-2 rounded-full bg-[#991b1b] px-3 py-2 text-xs font-semibold text-white transition-all duration-150 hover:bg-[#7f1d1d] hover:shadow-md motion-safe:hover:-translate-y-0.5 whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#991b1b] sm:px-4"
            >
              <LifeBuoy className="h-4 w-4" aria-hidden="true" />
              <span className="hidden sm:inline">{STRINGS.brand.urgentQuickAction}</span>
            </button>
          )}

          <button
            type="button"
            aria-expanded={mobileMenuOpen}
            aria-controls="mobile-nav-panel"
            aria-label={mobileMenuOpen ? 'Close navigation menu' : 'Open navigation menu'}
            onClick={() => setMobileMenuOpen((v) => !v)}
            className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-full text-[#132620] transition-colors duration-150 hover:bg-white/70 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1a6354] lg:hidden"
          >
            {mobileMenuOpen ? (
              <X className="h-5 w-5" aria-hidden="true" />
            ) : (
              <Menu className="h-5 w-5" aria-hidden="true" />
            )}
          </button>
        </div>
      </div>

      {mobileMenuOpen && (
        <nav
          id="mobile-nav-panel"
          aria-label="Main menu"
          className={`absolute right-4 top-full z-50 w-64 max-w-[calc(100vw-2rem)] overflow-hidden rounded-2xl border p-2 shadow-xl ${
            hasKineticBackground
              ? 'border-[#e1e6e3] bg-white/95 backdrop-blur-md'
              : 'border-[#e1e6e3] bg-white'
          }`}
        >
          <ul className="flex flex-col gap-1">
            {navItems.map((item) => {
              const active = isActiveRoute(item.route);
              return (
                <li key={item.route}>
                  <a
                    href={item.route}
                    onClick={(e) => {
                      e.preventDefault();
                      go(item.route);
                    }}
                    aria-current={active ? 'page' : undefined}
                    className={`flex min-h-[44px] items-center rounded-lg px-3 text-sm font-medium transition-colors duration-150 hover:bg-[#f3f5f4] hover:text-[#132620] ${
                      active ? 'bg-[#f3f5f4] font-semibold text-[#132620]' : 'text-[#52655e]'
                    }`}
                  >
                    {item.label}
                  </a>
                </li>
              );
            })}
          </ul>
        </nav>
      )}
    </header>
  );
}
