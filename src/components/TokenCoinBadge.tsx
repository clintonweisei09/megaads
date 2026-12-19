import { Plus } from 'lucide-react';

interface TokenCoinBadgeProps {
  amount: number;
  size?: 'compact' | 'default';
  showLabel?: boolean;
  onAdd?: () => void;
  addTitle?: string;
}

export function TokenCoinBadge({
  amount,
  size = 'default',
  showLabel = false,
  onAdd,
  addTitle = 'Add 5 tokens',
}: TokenCoinBadgeProps) {
  const isCompact = size === 'compact';

  return (
    <div className="inline-flex flex-col items-start">
      {showLabel && (
        <span className="text-[9px] font-medium text-slate-500 dark:text-slate-400 leading-none mb-0.5 pl-0.5">
          Tokens
        </span>
      )}
      <div
        className={`relative inline-flex items-center rounded-full bg-[#EFE9DD] dark:bg-amber-950/50 border border-[#D4CBB8] dark:border-amber-700/60 shadow-2xs ${
          isCompact ? 'pl-2 pr-0.5 py-0.5 gap-1' : 'pl-3 pr-1 py-0.5 gap-2'
        }`}
        title={`${amount} Tokens`}
      >
        <span
          className={`font-display font-bold tabular-nums text-slate-900 dark:text-amber-100 leading-none ${
            isCompact ? 'text-[10.5px] min-w-[16px] text-center' : 'text-sm min-w-[22px] text-center'
          }`}
        >
          {amount}
        </span>

        {onAdd ? (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onAdd();
            }}
            title={addTitle}
            aria-label={addTitle}
            className={`relative shrink-0 inline-flex items-center justify-center rounded-full bg-gradient-to-br from-amber-200 via-yellow-400 to-amber-500 border border-amber-600/50 text-amber-950 font-black leading-none shadow-inner hover:brightness-105 active:scale-95 transition-transform cursor-pointer ${
              isCompact ? 'w-[18px] h-[18px] text-[10px]' : 'w-6 h-6 text-xs'
            }`}
          >
            M
            <span
              className={`absolute -bottom-0.5 -right-0.5 inline-flex items-center justify-center rounded-full bg-emerald-500 text-white border border-white dark:border-slate-900 ${
                isCompact ? 'w-2.5 h-2.5' : 'w-3 h-3'
              }`}
            >
              <Plus className={isCompact ? 'w-2 h-2 stroke-[3]' : 'w-2.5 h-2.5 stroke-[3]'} />
            </span>
          </button>
        ) : (
          <span
            className={`relative shrink-0 inline-flex items-center justify-center rounded-full bg-gradient-to-br from-amber-200 via-yellow-400 to-amber-500 border border-amber-600/50 text-amber-950 font-black leading-none shadow-inner ${
              isCompact ? 'w-[18px] h-[18px] text-[10px]' : 'w-6 h-6 text-xs'
            }`}
          >
            M
          </span>
        )}
      </div>
    </div>
  );
}
