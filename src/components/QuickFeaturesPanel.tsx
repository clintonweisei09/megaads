import {
  Download,
  History,
  Lock,
  Search,
  ShieldCheck,
  Star,
} from 'lucide-react';

interface QuickFeaturesPanelProps {
  onExportCsv: () => void;
  onFocusSearch: () => void;
  onFilterPending: () => void;
  onOpenHistory: () => void;
  onOpenSettings: () => void;
}

export function QuickFeaturesPanel({
  onExportCsv,
  onFocusSearch,
  onFilterPending,
  onOpenHistory,
  onOpenSettings,
}: QuickFeaturesPanelProps) {
  const actions = [
    {
      label: 'Export Account Details',
      icon: Download,
      circleBg: 'bg-emerald-500',
      onClick: onExportCsv,
    },
    {
      label: 'Search & Filter Accounts',
      icon: Search,
      circleBg: 'bg-violet-500',
      onClick: onFocusSearch,
    },
    {
      label: 'Verification Tracking',
      icon: ShieldCheck,
      circleBg: 'bg-sky-500',
      onClick: onFilterPending,
    },
    {
      label: 'Account Creation History',
      icon: History,
      circleBg: 'bg-amber-500',
      onClick: onOpenHistory,
    },
    {
      label: 'Password Protection',
      icon: Lock,
      circleBg: 'bg-rose-500',
      onClick: onOpenSettings,
    },
  ];

  return (
    <aside
      aria-label="Quick Features"
      className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 shadow-xs h-full transition-colors duration-200"
    >
      <div className="flex items-center gap-2 pb-4 border-b border-slate-100 dark:border-slate-800">
        <Star className="w-5 h-5 text-amber-500 fill-amber-400" />
        <h2 className="font-display font-bold text-base text-slate-900 dark:text-white">Quick Features</h2>
      </div>

      <div className="divide-y divide-slate-100 dark:divide-slate-800 mt-1">
        {actions.map((item) => {
          const Icon = item.icon;
          return (
            <button
              key={item.label}
              type="button"
              onClick={item.onClick}
              className="w-full py-3.5 px-2 -mx-2 rounded-lg flex items-center gap-3.5 text-left hover:bg-slate-50 dark:hover:bg-slate-800/80 transition-colors group cursor-pointer"
            >
              <div
                className={`w-9 h-9 rounded-full ${item.circleBg} text-white flex items-center justify-center shrink-0 shadow-xs`}
              >
                <Icon className="w-4 h-4" />
              </div>
              <span className="text-sm font-medium text-slate-800 dark:text-slate-200 group-hover:text-blue-700 dark:group-hover:text-blue-400">
                {item.label}
              </span>
            </button>
          );
        })}
      </div>
    </aside>
  );
}
