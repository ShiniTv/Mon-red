import React from 'react';
import { MorphIcon } from 'morphicons/react';
import type { IconNode } from 'lucide';

type SpringPreset = 'snappy' | 'smooth' | 'bouncy' | { stiffness: number; damping: number };

/**
 * Thin Morphicons wrapper with enterprise defaults:
 * snappy spring + respect OS reduced-motion preference.
 */
export function MorphIconToggle({
  icon,
  size = 16,
  color = 'currentColor',
  strokeWidth = 2,
  spring = 'snappy',
  className,
  label,
}: {
  icon: IconNode;
  size?: number;
  color?: string;
  strokeWidth?: number;
  spring?: SpringPreset;
  className?: string;
  label?: string;
}) {
  return (
    <span className={className} style={{ display: 'inline-flex', lineHeight: 0 }}>
      <MorphIcon
        icon={icon}
        size={size}
        color={color}
        strokeWidth={strokeWidth}
        spring={spring}
        reducedMotion="user"
        label={label}
      />
    </span>
  );
}
