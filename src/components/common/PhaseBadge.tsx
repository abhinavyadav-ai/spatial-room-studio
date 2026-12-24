import React from 'react';

interface PhaseBadgeProps {
  phase: number;
  status?: 'active' | 'upcoming';
  className?: string;
}

export const PhaseBadge: React.FC<PhaseBadgeProps> = ({
  phase,
  status = phase === 1 ? 'active' : 'upcoming',
  className = '',
}) => {
  if (status === 'active') {
    return (
      <span
        className={`px-1.5 py-0.5 rounded text-[10px] font-mono font-bold tracking-wider uppercase bg-emerald-500/20 text-emerald-400 border border-emerald-500/30 ${className}`}
      >
        Phase {phase}
      </span>
    );
  }

  return (
    <span
      className={`px-1.5 py-0.5 rounded text-[10px] font-mono font-bold tracking-wider uppercase bg-amber-500/15 text-amber-300 border border-amber-500/25 ${className}`}
    >
      Phase {phase}
    </span>
  );
};
