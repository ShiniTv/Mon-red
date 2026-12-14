import React from 'react';

/** Token-based loading placeholder — no violet pulse. */
export function Skeleton({
  className = '',
  rounded = 'control',
}: {
  className?: string;
  rounded?: 'control' | 'panel' | 'full';
}) {
  const radius =
    rounded === 'full'
      ? 'rounded-full'
      : rounded === 'panel'
        ? 'rounded-[var(--radius-panel)]'
        : 'rounded-[var(--radius-control)]';
  return (
    <div
      className={`bg-[var(--bg-subtle)] ${radius} animate-pulse ${className}`}
      aria-hidden
    />
  );
}

export function SkeletonText({ lines = 3, className = '' }: { lines?: number; className?: string }) {
  return (
    <div className={`space-y-2 ${className}`} aria-busy="true" aria-live="polite">
      {Array.from({ length: lines }).map((_, i) => (
        <Skeleton
          key={i}
          className={`h-3 ${i === lines - 1 ? 'w-2/3' : 'w-full'}`}
        />
      ))}
    </div>
  );
}
