import {
  BarChart3,
  HelpCircle,
  History,
  KeyRound,
  LayoutDashboard,
  Lock,
  Megaphone,
  PlusCircle,
  Settings,
  Users,
  X,
} from 'lucide-react';
import type { NavSection } from '../types.ts';

interface SidebarProps {
  activeSection: NavSection;
  onSelect: (section: NavSection) => void;
  mobileOpen: boolean;
  onCloseMobile: () => void;
  accountCount: number;
  adCount?: number;
  activeSessionsCount: number;
}

const NAV_ITEMS: Array<{
  id: NavSection;
  label: string;
  icon: typeof LayoutDashboard;
}> = [
  { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { id: 'accounts', label: 'Accounts', icon: Users },
  { id: 'account-creation', label: 'Account Creation', icon: PlusCircle },
  { id: 'advertisements', label: 'Advertisement Manager', icon: Megaphone },
  { id: 'history', label: 'History', icon: History },
  { id: 'tokens', label: 'Token Management', icon: KeyRound },
  { id: 'settings', label: 'Settings', icon: Settings },
  { id: 'reports', label: 'Reports', icon: BarChart3 },
  { id: 'help', label: 'Help', icon: HelpCircle },
];

export function Sidebar({
  activeSection,
  onSelect,
  mobileOpen,
  onCloseMobile,
  accountCount,
  adCount = 0,
  activeSessionsCount,
}: SidebarProps) {
  const navContent = (
    <div className="flex flex-col h-full bg-[#0A1A36] text-slate-100 select-none">
      <div className="px-4 py-4 border-b border-white/10">
        <div className="flex items-center justify-between gap-2">
          <div className="flex-1 min-w-0">
            <div className="rounded-lg overflow-hidden bg-white p-1.5 shadow-sm border border-white/20">
              <img
                src={`${import.meta.env.BASE_URL}assets/aistudio/image_13594f86.png`}
                alt="MegaPersonals Automation Logo"
                className="w-full h-14 object-contain"
              />
            </div>
            <div className="mt-2 flex items-center justify-between px-0.5">
              <span className="font-display font-bold text-xs tracking-tight text-white">
                MegaPersonals
              </span>
              <span className="text-[11px] text-sky-300 font-medium">Automation</span>
            </div>
          </div>
          <button
            type="button"
            onClick={onCloseMobile}
            aria-label="Close navigation menu"
            className="lg:hidden p-1.5 rounded-lg text-slate-300 hover:bg-white/10 self-start"
          >
            <X className="w-5 h-5" />
          </button>
        </div>
      </div>

      <nav className="flex-1 px-3 py-4 space-y-1 overflow-y-auto" aria-label="Primary Navigation">
        {NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          const isActive = activeSection === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                onSelect(item.id);
                onCloseMobile();
              }}
              aria-current={isActive ? 'page' : undefined}
              className={`w-full flex items-center justify-between gap-2 px-3 py-2.5 rounded-lg text-[13px] font-medium transition-colors whitespace-nowrap ${
                isActive
                  ? 'bg-[#1D74F5] text-white shadow-sm'
                  : 'text-slate-300 hover:bg-white/10 hover:text-white'
              }`}
            >
              <span className="flex items-center gap-2.5 min-w-0">
                <Icon className="w-4 h-4 shrink-0" />
                <span className="truncate">{item.label}</span>
              </span>
              {item.id === 'accounts' && (
                <span className="text-xs font-mono tabular-nums text-slate-200/80">
                  {accountCount}
                </span>
              )}
              {item.id === 'advertisements' && (
                <span className="text-xs font-mono tabular-nums text-slate-200/80">
                  {adCount}
                </span>
              )}
              {item.id === 'history' && activeSessionsCount > 0 && (
                <span className="text-xs font-mono tabular-nums text-emerald-300">
                  {activeSessionsCount}
                </span>
              )}
            </button>
          );
        })}
      </nav>

      <div className="p-4">
        <div className="rounded-xl bg-gradient-to-b from-[#13294E] to-[#0D2144] border border-white/10 p-4 text-center">
          <div className="w-11 h-11 mx-auto rounded-full bg-sky-500/20 border border-sky-400/30 flex items-center justify-center mb-2.5">
            <Lock className="w-5 h-5 text-sky-300" />
          </div>
          <div className="text-sm font-semibold text-white">Secure & Reliable</div>
          <p className="text-xs text-slate-300 mt-1 leading-relaxed">
            Your data is safe with us!
          </p>
        </div>
      </div>
    </div>
  );

  return (
    <>
      <aside className="hidden lg:block w-60 shrink-0 h-screen sticky top-0 border-r border-slate-800/40">
        {navContent}
      </aside>

      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-slate-950/60"
            onClick={onCloseMobile}
            aria-hidden="true"
          />
          <aside className="relative w-64 max-w-[80vw] h-full z-10">{navContent}</aside>
        </div>
      )}
    </>
  );
}
