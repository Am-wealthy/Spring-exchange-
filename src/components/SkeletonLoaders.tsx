import React from 'react';

export const MarketFeedSkeleton: React.FC = () => (
  <div className="space-y-5 py-2" aria-label="Loading Spring Market products">
    <div className="h-5 w-48 rounded-lg bg-slate-200 dark:bg-slate-800 animate-pulse" />
    <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-3.5">
      {Array.from({ length: 8 }).map((_, idx) => (
        <div
          key={idx}
          className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 overflow-hidden shadow-2xs"
        >
          <div className="aspect-square bg-slate-200 dark:bg-slate-800 animate-pulse" />
          <div className="p-3 space-y-2">
            <div className="h-3.5 w-3/4 rounded bg-slate-200 dark:bg-slate-800 animate-pulse" />
            <div className="h-3 w-1/2 rounded bg-slate-100 dark:bg-slate-800/70 animate-pulse" />
            <div className="h-4 w-1/3 rounded bg-blue-100 dark:bg-blue-950/60 animate-pulse" />
          </div>
        </div>
      ))}
    </div>
  </div>
);

export const NewsFeedSkeleton: React.FC = () => (
  <div className="max-w-5xl mx-auto px-4 sm:px-6 pt-5 pb-16 w-full space-y-4" aria-label="Loading news feed">
    <div className="h-10 w-64 rounded-xl bg-slate-200 dark:bg-slate-800 animate-pulse" />
    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
      <div className="h-20 rounded-2xl bg-slate-200/90 dark:bg-slate-800/90 animate-pulse" />
      <div className="h-20 rounded-2xl bg-slate-200/80 dark:bg-slate-800/80 animate-pulse" />
    </div>
    <div className="h-52 rounded-3xl bg-slate-200/80 dark:bg-slate-800/80 animate-pulse" />
    <div className="h-28 rounded-2xl bg-slate-200/70 dark:bg-slate-800/70 animate-pulse" />
    <div className="h-28 rounded-2xl bg-slate-200/70 dark:bg-slate-800/70 animate-pulse" />
  </div>
);

export const RouteViewSkeleton: React.FC<{ label?: string }> = ({
  label = 'Loading Spring Market view...',
}) => (
  <div
    className="max-w-5xl mx-auto px-4 sm:px-6 py-8 w-full space-y-4"
    aria-label={label}
  >
    <div className="h-8 w-56 rounded-xl bg-slate-200 dark:bg-slate-800 animate-pulse" />
    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
      <div className="h-40 rounded-2xl bg-slate-200/80 dark:bg-slate-800/80 animate-pulse" />
      <div className="h-40 rounded-2xl bg-slate-200/75 dark:bg-slate-800/75 animate-pulse" />
    </div>
    <div className="h-32 rounded-2xl bg-slate-200/70 dark:bg-slate-800/70 animate-pulse" />
  </div>
);
