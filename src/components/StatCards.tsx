import { Check, Clock, Shield, Users } from 'lucide-react';
import type { AccountStats } from '../types.ts';

interface StatCardsProps {
  stats: AccountStats;
  loading?: boolean;
}

export function StatCards({ stats, loading }: StatCardsProps) {
  const cards = [
    {
      label: 'Total Accounts',
      value: stats.totalAccounts,
      subtitle: 'Provisioned records',
      icon: Users,
      circleBg: 'bg-blue-600',
      waveClass: 'fill-blue-100 dark:fill-blue-500/15',
      accentText: 'text-blue-600 dark:text-blue-400',
    },
    {
      label: 'Successful Accounts',
      value: stats.successfulAccounts,
      subtitle: 'Active portal status',
      icon: Check,
      circleBg: 'bg-emerald-500',
      waveClass: 'fill-emerald-100 dark:fill-emerald-500/15',
      accentText: 'text-emerald-600 dark:text-emerald-400',
    },
    {
      label: 'Verified Accounts',
      value: stats.verifiedAccounts,
      subtitle: 'Confirmed identities',
      icon: Shield,
      circleBg: 'bg-indigo-600',
      waveClass: 'fill-indigo-100 dark:fill-indigo-500/15',
      accentText: 'text-indigo-600 dark:text-indigo-400',
    },
    {
      label: 'Pending Accounts',
      value: stats.pendingAccounts,
      subtitle: 'Awaiting verification',
      icon: Clock,
      circleBg: 'bg-amber-500',
      waveClass: 'fill-amber-100 dark:fill-amber-500/15',
      accentText: 'text-amber-600 dark:text-amber-400',
    },
  ];

  return (
    <section
      aria-label="Account Statistics"
      className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4"
    >
      {cards.map((card) => {
        const Icon = card.icon;
        return (
          <div
            key={card.label}
            className="relative overflow-hidden bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 shadow-xs flex items-center gap-4 transition-colors duration-200"
          >
            <svg
              aria-hidden="true"
              viewBox="0 0 320 60"
              preserveAspectRatio="none"
              className="absolute inset-x-0 bottom-0 w-full h-9 pointer-events-none opacity-80"
            >
              <path
                d="M0,38 C70,12 135,54 210,28 C265,9 295,30 320,22 L320,60 L0,60 Z"
                className={card.waveClass}
              />
            </svg>

            <div
              className={`relative z-10 w-12 h-12 rounded-full ${card.circleBg} text-white flex items-center justify-center shrink-0 shadow-xs`}
            >
              <Icon className="w-5 h-5" />
            </div>

            <div className="relative z-10 min-w-0">
              <p className="text-xs font-medium text-slate-600 dark:text-slate-400">{card.label}</p>
              <div className="flex items-baseline gap-2 mt-0.5">
                <p className="text-3xl font-display font-bold tabular-nums text-slate-900 dark:text-white">
                  {loading ? '—' : card.value}
                </p>
                <span className={`text-xs font-medium ${card.accentText} truncate`}>
                  {card.subtitle}
                </span>
              </div>
            </div>
          </div>
        );
      })}
    </section>
  );
}
