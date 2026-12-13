import { Calendar, FolderCog, Inbox, LayoutDashboard } from 'lucide-react';
import type { KeyboardEvent } from 'react';

export type AdviserPrimaryTab = 'overview' | 'queue' | 'calendar' | 'resources';

interface AdviserNavigationProps {
  activeTab: AdviserPrimaryTab;
  onSelectTab: (tab: AdviserPrimaryTab) => void;
  openCount: number;
  criticalCount: number;
  unreadNotificationsCount: number;
}

const TABS: Array<{
  id: AdviserPrimaryTab;
  label: string;
  icon: typeof LayoutDashboard;
}> = [
  { id: 'overview', label: 'Overview', icon: LayoutDashboard },
  { id: 'queue', label: 'Work Queue', icon: Inbox },
  { id: 'calendar', label: 'Calendar & Availability', icon: Calendar },
  { id: 'resources', label: 'Resources & Settings', icon: FolderCog },
];

export function AdviserNavigation({
  activeTab,
  onSelectTab,
  openCount,
  criticalCount,
  unreadNotificationsCount,
}: AdviserNavigationProps) {
  const handleKeyDown = (e: KeyboardEvent<HTMLButtonElement>, idx: number) => {
    if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
    e.preventDefault();
    const nextIdx =
      e.key === 'ArrowRight' ? (idx + 1) % TABS.length : (idx - 1 + TABS.length) % TABS.length;
    onSelectTab(TABS[nextIdx].id);
  };

  return (
    <nav
      aria-label="Adviser workspace sections"
      className="overflow-x-auto rounded-xl border border-[#e1e6e3] bg-white p-1.5"
    >
      <div role="tablist" className="flex min-w-max gap-1 sm:grid sm:grid-cols-4">
        {TABS.map((tab, idx) => {
          const Icon = tab.icon;
          const selected = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              id={`adviser-tab-${tab.id}`}
              aria-selected={selected}
              aria-controls={`adviser-panel-${tab.id}`}
              tabIndex={selected ? 0 : -1}
              onKeyDown={(e) => handleKeyDown(e, idx)}
              onClick={() => onSelectTab(tab.id)}
              className={`flex min-h-[42px] items-center justify-center gap-2 rounded-lg px-3.5 py-2 text-xs font-semibold transition-all duration-150 whitespace-nowrap focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1a6354] ${
                selected
                  ? 'bg-[#1a6354] text-white shadow-xs'
                  : 'text-[#52655e] hover:bg-[#f3f5f4] hover:text-[#132620]'
              }`}
            >
              <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{tab.label}</span>
              {tab.id === 'overview' && unreadNotificationsCount > 0 && (
                <span
                  className={`font-mono-num rounded-full px-1.5 py-0.5 text-[10px] font-bold ${
                    selected ? 'bg-white/20 text-white' : 'bg-[#fffaf0] text-[#92400e]'
                  }`}
                >
                  {unreadNotificationsCount}
                </span>
              )}
              {tab.id === 'queue' && openCount > 0 && (
                <span
                  className={`font-mono-num rounded-full px-1.5 py-0.5 text-[10px] font-bold ${
                    selected
                      ? 'bg-white/20 text-white'
                      : criticalCount > 0
                        ? 'bg-[#fef2f2] text-[#991b1b]'
                        : 'bg-[#f3f5f4] text-[#132620]'
                  }`}
                >
                  {openCount}
                </span>
              )}
            </button>
          );
        })}
      </div>
    </nav>
  );
}
