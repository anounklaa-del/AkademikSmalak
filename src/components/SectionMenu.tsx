import React from 'react';
import { Check } from 'lucide-react';

export type MenuTone =
  | 'emerald'
  | 'sky'
  | 'indigo'
  | 'amber'
  | 'rose'
  | 'violet'
  | 'teal'
  | 'slate';

export type ThumbnailMotif =
  | 'checklist'
  | 'journal'
  | 'schedule'
  | 'attitude'
  | 'folder'
  | 'calendar'
  | 'weeks'
  | 'target'
  | 'range'
  | 'book'
  | 'award'
  | 'grades'
  | 'chart'
  | 'quiz'
  | 'grid'
  | 'rubric'
  | 'sliders'
  | 'lab'
  | 'package'
  | 'alert'
  | 'shield'
  | 'certificate'
  | 'all'
  | 'csv';

export interface SectionMenuItem<T extends string = string> {
  id: T;
  label: string;
  description?: string;
  icon: React.ComponentType<{ className?: string }>;
  badge?: string | number;
  tone?: MenuTone;
  motif?: ThumbnailMotif;
}

export interface SectionMenuGroup<T extends string = string> {
  id: string;
  label: string;
  items: Array<SectionMenuItem<T>>;
}

interface SectionMenuProps<T extends string> {
  title: string;
  subtitle?: string;
  icon?: React.ComponentType<{ className?: string }>;
  items?: Array<SectionMenuItem<T>>;
  groups?: Array<SectionMenuGroup<T>>;
  activeId: T;
  onChange: (id: T) => void;
  rightSlot?: React.ReactNode;
}

const TONE_STYLES: Record<
  MenuTone,
  {
    canvas: string;
    iconBox: string;
    svgPrimary: string;
    svgMuted: string;
  }
> = {
  emerald: {
    canvas:
      'from-emerald-50 via-teal-50/80 to-emerald-100/70 dark:from-emerald-950/60 dark:via-teal-950/40 dark:to-emerald-900/40',
    iconBox: 'bg-white/90 dark:bg-slate-900/90 text-emerald-600 dark:text-emerald-400',
    svgPrimary: 'text-emerald-500/80 dark:text-emerald-400/80',
    svgMuted: 'text-emerald-300/70 dark:text-emerald-700/60',
  },
  sky: {
    canvas:
      'from-sky-50 via-cyan-50/80 to-sky-100/70 dark:from-sky-950/60 dark:via-cyan-950/40 dark:to-sky-900/40',
    iconBox: 'bg-white/90 dark:bg-slate-900/90 text-sky-600 dark:text-sky-400',
    svgPrimary: 'text-sky-500/80 dark:text-sky-400/80',
    svgMuted: 'text-sky-300/70 dark:text-sky-700/60',
  },
  indigo: {
    canvas:
      'from-indigo-50 via-blue-50/80 to-indigo-100/70 dark:from-indigo-950/60 dark:via-blue-950/40 dark:to-indigo-900/40',
    iconBox: 'bg-white/90 dark:bg-slate-900/90 text-indigo-600 dark:text-indigo-400',
    svgPrimary: 'text-indigo-500/80 dark:text-indigo-400/80',
    svgMuted: 'text-indigo-300/70 dark:text-indigo-700/60',
  },
  amber: {
    canvas:
      'from-amber-50 via-orange-50/80 to-amber-100/70 dark:from-amber-950/60 dark:via-orange-950/40 dark:to-amber-900/40',
    iconBox: 'bg-white/90 dark:bg-slate-900/90 text-amber-600 dark:text-amber-400',
    svgPrimary: 'text-amber-500/80 dark:text-amber-400/80',
    svgMuted: 'text-amber-300/70 dark:text-amber-700/60',
  },
  rose: {
    canvas:
      'from-rose-50 via-pink-50/80 to-rose-100/70 dark:from-rose-950/60 dark:via-pink-950/40 dark:to-rose-900/40',
    iconBox: 'bg-white/90 dark:bg-slate-900/90 text-rose-600 dark:text-rose-400',
    svgPrimary: 'text-rose-500/80 dark:text-rose-400/80',
    svgMuted: 'text-rose-300/70 dark:text-rose-700/60',
  },
  violet: {
    canvas:
      'from-violet-50 via-purple-50/80 to-violet-100/70 dark:from-violet-950/60 dark:via-purple-950/40 dark:to-violet-900/40',
    iconBox: 'bg-white/90 dark:bg-slate-900/90 text-violet-600 dark:text-violet-400',
    svgPrimary: 'text-violet-500/80 dark:text-violet-400/80',
    svgMuted: 'text-violet-300/70 dark:text-violet-700/60',
  },
  teal: {
    canvas:
      'from-teal-50 via-emerald-50/80 to-teal-100/70 dark:from-teal-950/60 dark:via-emerald-950/40 dark:to-teal-900/40',
    iconBox: 'bg-white/90 dark:bg-slate-900/90 text-teal-600 dark:text-teal-400',
    svgPrimary: 'text-teal-500/80 dark:text-teal-400/80',
    svgMuted: 'text-teal-300/70 dark:text-teal-700/60',
  },
  slate: {
    canvas:
      'from-slate-100 via-slate-50 to-slate-200/70 dark:from-slate-800/80 dark:via-slate-900 dark:to-slate-800/60',
    iconBox: 'bg-white/90 dark:bg-slate-900/90 text-slate-700 dark:text-slate-300',
    svgPrimary: 'text-slate-500/80 dark:text-slate-400/80',
    svgMuted: 'text-slate-300 dark:text-slate-700',
  },
};

function ThumbnailWireframe({
  motif,
  primaryClass,
  mutedClass,
}: {
  motif: ThumbnailMotif;
  primaryClass: string;
  mutedClass: string;
}) {
  switch (motif) {
    case 'checklist':
    case 'rubric':
      return (
        <svg viewBox="0 0 84 48" className="w-[70px] h-[42px]" fill="none" aria-hidden="true">
          <rect x="2" y="4" width="66" height="40" rx="5" className="fill-white/85 dark:fill-slate-900/80" />
          <path d="M11 15l3 3 5-5" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" className={primaryClass} />
          <rect x="24" y="13" width="34" height="4" rx="2" fill="currentColor" className={mutedClass} />
          <path d="M11 25l3 3 5-5" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" className={primaryClass} />
          <rect x="24" y="23" width="28" height="4" rx="2" fill="currentColor" className={mutedClass} />
          <path d="M11 35l3 3 5-5" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" className={primaryClass} />
          <rect x="24" y="33" width="32" height="4" rx="2" fill="currentColor" className={mutedClass} />
        </svg>
      );
    case 'journal':
      return (
        <svg viewBox="0 0 84 48" className="w-[70px] h-[42px]" fill="none" aria-hidden="true">
          <rect x="2" y="4" width="68" height="40" rx="5" className="fill-white/85 dark:fill-slate-900/80" />
          <rect x="8" y="10" width="26" height="18" rx="3" fill="currentColor" className={mutedClass} />
          <path d="M10 26l6-7 5 5 4-4 7 6H10z" fill="currentColor" className={primaryClass} />
          <circle cx="15" cy="15" r="2.2" fill="currentColor" className={primaryClass} />
          <rect x="39" y="11" width="24" height="4" rx="2" fill="currentColor" className={primaryClass} />
          <rect x="39" y="19" width="20" height="3.5" rx="1.75" fill="currentColor" className={mutedClass} />
          <rect x="8" y="34" width="55" height="3.5" rx="1.75" fill="currentColor" className={mutedClass} />
        </svg>
      );
    case 'schedule':
    case 'calendar':
    case 'weeks':
      return (
        <svg viewBox="0 0 84 48" className="w-[70px] h-[42px]" fill="none" aria-hidden="true">
          <rect x="2" y="4" width="68" height="40" rx="5" className="fill-white/85 dark:fill-slate-900/80" />
          <rect x="2" y="4" width="68" height="10" rx="4" fill="currentColor" className={primaryClass} />
          <rect x="9" y="19" width="14" height="8" rx="2" fill="currentColor" className={mutedClass} />
          <rect x="28" y="19" width="14" height="8" rx="2" fill="currentColor" className={primaryClass} />
          <rect x="47" y="19" width="14" height="8" rx="2" fill="currentColor" className={mutedClass} />
          <rect x="9" y="31" width="14" height="8" rx="2" fill="currentColor" className={primaryClass} />
          <rect x="28" y="31" width="14" height="8" rx="2" fill="currentColor" className={mutedClass} />
          <rect x="47" y="31" width="14" height="8" rx="2" fill="currentColor" className={mutedClass} />
        </svg>
      );
    case 'attitude':
    case 'certificate':
    case 'award':
      return (
        <svg viewBox="0 0 84 48" className="w-[70px] h-[42px]" fill="none" aria-hidden="true">
          <rect x="2" y="4" width="68" height="40" rx="5" className="fill-white/85 dark:fill-slate-900/80" />
          <circle cx="20" cy="21" r="8" fill="currentColor" className={mutedClass} />
          <circle cx="20" cy="21" r="4" fill="currentColor" className={primaryClass} />
          <rect x="34" y="14" width="28" height="4.5" rx="2.25" fill="currentColor" className={primaryClass} />
          <rect x="34" y="23" width="22" height="3.5" rx="1.75" fill="currentColor" className={mutedClass} />
          <rect x="12" y="34" width="48" height="4" rx="2" fill="currentColor" className={mutedClass} />
        </svg>
      );
    case 'folder':
    case 'package':
    case 'all':
      return (
        <svg viewBox="0 0 84 48" className="w-[70px] h-[42px]" fill="none" aria-hidden="true">
          <rect x="6" y="10" width="26" height="16" rx="4" className="fill-white/90 dark:fill-slate-900/85" />
          <rect x="10" y="15" width="16" height="4" rx="2" fill="currentColor" className={primaryClass} />
          <rect x="38" y="10" width="26" height="16" rx="4" className="fill-white/90 dark:fill-slate-900/85" />
          <rect x="42" y="15" width="16" height="4" rx="2" fill="currentColor" className={mutedClass} />
          <rect x="6" y="30" width="58" height="12" rx="4" className="fill-white/90 dark:fill-slate-900/85" />
          <rect x="12" y="34" width="32" height="4" rx="2" fill="currentColor" className={primaryClass} />
        </svg>
      );
    case 'chart':
      return (
        <svg viewBox="0 0 84 48" className="w-[70px] h-[42px]" fill="none" aria-hidden="true">
          <rect x="2" y="4" width="68" height="40" rx="5" className="fill-white/85 dark:fill-slate-900/80" />
          <rect x="12" y="26" width="9" height="12" rx="2" fill="currentColor" className={mutedClass} />
          <rect x="25" y="19" width="9" height="19" rx="2" fill="currentColor" className={primaryClass} />
          <rect x="38" y="23" width="9" height="15" rx="2" fill="currentColor" className={mutedClass} />
          <rect x="51" y="12" width="9" height="26" rx="2" fill="currentColor" className={primaryClass} />
        </svg>
      );
    case 'grades':
    case 'grid':
      return (
        <svg viewBox="0 0 84 48" className="w-[70px] h-[42px]" fill="none" aria-hidden="true">
          <rect x="2" y="4" width="68" height="40" rx="5" className="fill-white/85 dark:fill-slate-900/80" />
          <rect x="8" y="10" width="56" height="6" rx="2" fill="currentColor" className={primaryClass} />
          <rect x="8" y="20" width="24" height="4" rx="2" fill="currentColor" className={mutedClass} />
          <rect x="36" y="20" width="12" height="4" rx="2" fill="currentColor" className={primaryClass} />
          <rect x="52" y="20" width="12" height="4" rx="2" fill="currentColor" className={mutedClass} />
          <rect x="8" y="28" width="24" height="4" rx="2" fill="currentColor" className={mutedClass} />
          <rect x="36" y="28" width="12" height="4" rx="2" fill="currentColor" className={mutedClass} />
          <rect x="52" y="28" width="12" height="4" rx="2" fill="currentColor" className={primaryClass} />
          <rect x="8" y="36" width="24" height="4" rx="2" fill="currentColor" className={mutedClass} />
          <rect x="36" y="36" width="28" height="4" rx="2" fill="currentColor" className={primaryClass} />
        </svg>
      );
    case 'sliders':
      return (
        <svg viewBox="0 0 84 48" className="w-[70px] h-[42px]" fill="none" aria-hidden="true">
          <rect x="2" y="4" width="68" height="40" rx="5" className="fill-white/85 dark:fill-slate-900/80" />
          <rect x="10" y="14" width="50" height="4" rx="2" fill="currentColor" className={mutedClass} />
          <circle cx="44" cy="16" r="4.5" fill="currentColor" className={primaryClass} />
          <rect x="10" y="26" width="50" height="4" rx="2" fill="currentColor" className={mutedClass} />
          <circle cx="28" cy="28" r="4.5" fill="currentColor" className={primaryClass} />
          <rect x="10" y="36" width="32" height="3.5" rx="1.75" fill="currentColor" className={mutedClass} />
        </svg>
      );
    case 'csv':
      return (
        <svg viewBox="0 0 84 48" className="w-[70px] h-[42px]" fill="none" aria-hidden="true">
          <rect x="2" y="4" width="68" height="40" rx="5" className="fill-white/85 dark:fill-slate-900/80" />
          <rect x="8" y="10" width="56" height="6" rx="2" fill="currentColor" className={primaryClass} />
          <rect x="8" y="20" width="16" height="4" rx="1.5" fill="currentColor" className={mutedClass} />
          <rect x="27" y="20" width="16" height="4" rx="1.5" fill="currentColor" className={mutedClass} />
          <rect x="46" y="20" width="18" height="4" rx="1.5" fill="currentColor" className={primaryClass} />
          <rect x="8" y="28" width="16" height="4" rx="1.5" fill="currentColor" className={mutedClass} />
          <rect x="27" y="28" width="16" height="4" rx="1.5" fill="currentColor" className={primaryClass} />
          <rect x="46" y="28" width="18" height="4" rx="1.5" fill="currentColor" className={mutedClass} />
          <rect x="8" y="36" width="16" height="4" rx="1.5" fill="currentColor" className={mutedClass} />
          <rect x="27" y="36" width="37" height="4" rx="1.5" fill="currentColor" className={primaryClass} />
        </svg>
      );
    default:
      return (
        <svg viewBox="0 0 84 48" className="w-[70px] h-[42px]" fill="none" aria-hidden="true">
          <rect x="2" y="4" width="68" height="40" rx="5" className="fill-white/85 dark:fill-slate-900/80" />
          <rect x="10" y="11" width="38" height="5" rx="2.5" fill="currentColor" className={primaryClass} />
          <rect x="10" y="21" width="50" height="4" rx="2" fill="currentColor" className={mutedClass} />
          <rect x="10" y="29" width="42" height="4" rx="2" fill="currentColor" className={mutedClass} />
          <rect x="10" y="37" width="24" height="3.5" rx="1.75" fill="currentColor" className={primaryClass} />
        </svg>
      );
  }
}

function getGridClassForCount(count: number): string {
  if (count <= 2) return 'grid-cols-2';
  if (count === 3) return 'grid-cols-1 sm:grid-cols-3';
  if (count === 4) return 'grid-cols-2 lg:grid-cols-4';
  if (count === 5) return 'grid-cols-2 sm:grid-cols-3 lg:grid-cols-5';
  return 'grid-cols-2 sm:grid-cols-3 lg:grid-cols-4';
}

export function SectionMenu<T extends string>({
  title,
  subtitle,
  icon: HeaderIcon,
  items,
  groups,
  activeId,
  onChange,
  rightSlot,
}: SectionMenuProps<T>) {
  const resolvedGroups: Array<SectionMenuGroup<T>> = groups?.length
    ? groups
    : [{ id: 'default', label: '', items: items || [] }];

  const allItems = resolvedGroups.flatMap((g) => g.items);
  const activeItem = allItems.find((item) => item.id === activeId) || allItems[0];

  const canPairSideBySide =
    resolvedGroups.length === 2 &&
    allItems.length <= 5 &&
    resolvedGroups[0].items.length >= 2 &&
    resolvedGroups[1].items.length >= 2;

  const renderItemCard = (item: SectionMenuItem<T>) => {
    const Icon = item.icon;
    const active = item.id === activeId;
    const tone = TONE_STYLES[item.tone || 'emerald'];
    const motif: ThumbnailMotif = item.motif || 'book';

    return (
      <button
        key={item.id}
        type="button"
        onClick={() => onChange(item.id)}
        aria-current={active ? 'page' : undefined}
        className={`group relative flex flex-col text-left rounded-xl p-2 border transition-all duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] ${
          active
            ? 'border-[var(--accent)] bg-white dark:bg-slate-900 ring-2 ring-[var(--accent)]/20'
            : 'border-slate-200/80 dark:border-slate-800 bg-white/85 dark:bg-slate-900/60 hover:bg-white dark:hover:bg-slate-900 hover:border-slate-300 dark:hover:border-slate-700'
        }`}
      >
        <div
          className={`relative w-full h-[64px] rounded-lg bg-gradient-to-br ${tone.canvas} px-2.5 py-2 flex items-center justify-between overflow-hidden`}
        >
          <div className="shrink-0 transition-transform duration-200 group-hover:scale-[1.03]">
            <ThumbnailWireframe
              motif={motif}
              primaryClass={tone.svgPrimary}
              mutedClass={tone.svgMuted}
            />
          </div>

          <div
            className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 border border-white/60 dark:border-slate-700/60 transition-transform duration-200 group-hover:scale-105 ${tone.iconBox}`}
          >
            <Icon className="w-4 h-4" />
          </div>

          {active && (
            <span
              aria-hidden="true"
              className="absolute top-1.5 left-1.5 w-4 h-4 rounded bg-[var(--accent)] text-white flex items-center justify-center"
            >
              <Check className="w-3 h-3" />
            </span>
          )}

          {item.badge !== undefined && (
            <span className="absolute bottom-1.5 right-1.5 px-1.5 py-0.5 rounded bg-white/90 dark:bg-slate-900/90 border border-slate-200/70 dark:border-slate-700/70 text-[10px] font-mono font-bold tabular-nums text-slate-700 dark:text-slate-200">
              {item.badge}
            </span>
          )}
        </div>

        <div className="pt-2 px-1 min-w-0 w-full">
          <span
            className={`block text-xs font-bold leading-snug truncate ${
              active
                ? 'text-[var(--accent)]'
                : 'text-slate-800 dark:text-slate-100 group-hover:text-slate-950 dark:group-hover:text-white'
            }`}
          >
            {item.label}
          </span>
          {item.description && (
            <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate mt-0.5">
              {item.description}
            </p>
          )}
        </div>
      </button>
    );
  };

  return (
    <nav
      aria-label={title}
      className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden"
    >
      <div className="px-4 sm:px-5 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-100 dark:border-slate-800">
        <div className="flex items-center gap-3 min-w-0">
          {HeaderIcon && (
            <div className="w-9 h-9 rounded-xl bg-[var(--accent-soft)] text-[var(--accent)] flex items-center justify-center shrink-0">
              <HeaderIcon className="w-4 h-4" />
            </div>
          )}
          <div className="min-w-0">
            <h2 className="font-display font-bold text-sm sm:text-base text-slate-900 dark:text-slate-100 leading-tight truncate">
              {title}
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 truncate mt-0.5">
              {subtitle ? `${subtitle} · ` : ''}
              <span className="font-semibold text-slate-700 dark:text-slate-200">
                {activeItem?.label}
              </span>
            </p>
          </div>
        </div>

        {rightSlot && (
          <div className="flex flex-wrap items-center gap-2 shrink-0">{rightSlot}</div>
        )}
      </div>

      <div className="p-3.5 sm:p-4 bg-slate-50/50 dark:bg-slate-950/30">
        {canPairSideBySide ? (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
            {resolvedGroups.map((group, idx) => {
              const spanClass =
                group.items.length === 3 ? 'lg:col-span-7' : 'lg:col-span-5';
              const innerGridClass =
                group.items.length === 3 ? 'grid-cols-1 sm:grid-cols-3' : 'grid-cols-2';
              return (
                <div
                  key={group.id}
                  className={`${spanClass} ${
                    idx > 0
                      ? 'lg:border-l lg:border-slate-200/80 lg:dark:border-slate-800 lg:pl-4'
                      : ''
                  }`}
                >
                  {group.label && (
                    <div className="flex items-center justify-between gap-2 mb-2 px-0.5">
                      <span className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                        {group.label}
                      </span>
                      <span className="text-[11px] font-mono tabular-nums text-slate-400">
                        {group.items.length} menu
                      </span>
                    </div>
                  )}
                  <div className={`grid gap-2.5 ${innerGridClass}`}>
                    {group.items.map(renderItemCard)}
                  </div>
                </div>
              );
            })}
          </div>
        ) : (
          <div className="space-y-4">
            {resolvedGroups.map((group, idx) => (
              <div
                key={group.id}
                className={
                  idx > 0
                    ? 'pt-3.5 border-t border-slate-200/80 dark:border-slate-800'
                    : ''
                }
              >
                {group.label && (
                  <div className="flex items-center justify-between gap-2 mb-2 px-0.5">
                    <span className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                      {group.label}
                    </span>
                    <span className="text-[11px] font-mono tabular-nums text-slate-400">
                      {group.items.length} menu
                    </span>
                  </div>
                )}
                <div className={`grid gap-2.5 ${getGridClassForCount(group.items.length)}`}>
                  {group.items.map(renderItemCard)}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </nav>
  );
}
