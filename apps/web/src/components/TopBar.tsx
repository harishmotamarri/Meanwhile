import { LifeBuoy, LogOut, Menu, X } from 'lucide-react';
import { useState } from 'react';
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

  return (
    <header className="border-b border-[#e1e6e3] bg-white">
      <div className="mx-auto flex max-w-6xl items-center justify-between gap-8 px-4 py-3.5 sm:px-6">
        {/* Zone 1: Single-element brand wordmark */}
        <a
          href={isAdviser ? '/adviser' : '/'}
          onClick={(e) => {
            e.preventDefault();
            go(isAdviser ? '/adviser' : '/');
          }}
          className="rounded text-lg font-bold tracking-tight text-[#132620] whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1a6354]"
        >
          {STRINGS.brand.name}
        </a>

        {/* Zone 2: Clean single-line text nav links */}
        <nav aria-label="Primary" className="hidden items-center gap-6 md:flex">
          {navItems.map((item) => {
            const active =
              currentRoute === item.route ||
              (isAdviser && item.route === '/adviser' && currentRoute === '/');
            return (
              <a
                key={item.route}
                href={item.route}
                onClick={(e) => {
                  e.preventDefault();
                  go(item.route);
                }}
                aria-current={active ? 'page' : undefined}
                className={`rounded text-sm font-medium whitespace-nowrap shrink-0 transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#1a6354] ${
                  active
                    ? 'text-[#132620] underline decoration-[#1a6354] decoration-2 underline-offset-8'
                    : 'text-[#52655e] hover:text-[#132620]'
                }`}
              >
                {item.label}
              </a>
            );
          })}
        </nav>

        {/* Zone 3: Single primary action button + mobile menu trigger */}
        <div className="flex shrink-0 items-center gap-2">
          {isAdviser ? (
            <button
              type="button"
              onClick={onSignOut}
              className="inline-flex min-h-[40px] items-center gap-2 rounded-lg border border-[#e1e6e3] bg-white px-4 py-2 text-xs font-semibold text-[#132620] transition-colors duration-150 hover:bg-[#f3f5f4] whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1a6354]"
            >
              <LogOut className="h-4 w-4" aria-hidden="true" />
              <span>{STRINGS.brand.signOut}</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={() => go('/urgent')}
              className="inline-flex min-h-[40px] items-center gap-2 rounded-lg bg-[#991b1b] px-4 py-2 text-xs font-semibold text-white transition-colors duration-150 hover:bg-[#7f1d1d] whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#991b1b]"
            >
              <LifeBuoy className="h-4 w-4" aria-hidden="true" />
              <span>{STRINGS.brand.urgentQuickAction}</span>
            </button>
          )}

          <button
            type="button"
            aria-expanded={mobileMenuOpen}
            aria-controls="mobile-nav-panel"
            aria-label="Toggle navigation menu"
            onClick={() => setMobileMenuOpen((v) => !v)}
            className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg border border-[#e1e6e3] text-[#132620] md:hidden focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1a6354]"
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
          aria-label="Mobile navigation"
          className="border-t border-[#e1e6e3] bg-white px-4 py-3 md:hidden"
        >
          <ul className="flex flex-col gap-1">
            {navItems.map((item) => {
              const active =
                currentRoute === item.route ||
                (isAdviser && item.route === '/adviser' && currentRoute === '/');
              return (
                <li key={item.route}>
                  <a
                    href={item.route}
                    onClick={(e) => {
                      e.preventDefault();
                      go(item.route);
                    }}
                    aria-current={active ? 'page' : undefined}
                    className={`flex min-h-[44px] items-center rounded-lg px-3 text-sm font-medium ${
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
