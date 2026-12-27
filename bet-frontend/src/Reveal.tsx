import { useState, useEffect } from 'react';
export function Reveal({ value }: { value: string }) {
  const [open, set] = useState(false);
  useEffect(() => {
    if (open) {
      const timer = setTimeout(() => set(false), 4000);
      return () => clearTimeout(timer);
    }
    return undefined;
  }, [open, value]);
  return (
    <span
      tabIndex={0}
      role="button"
      title="Reveal for four seconds"
      onClick={(e) => {
        e.stopPropagation();
        set(!open);
      }}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          e.stopPropagation();
          set(!open);
        }
      }}
    >
      {open ? value : '••••'}
    </span>
  );
}
