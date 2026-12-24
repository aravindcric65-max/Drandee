import React, { useState, useRef, useEffect } from 'react';

const SettingsToggle = ({ active, onChange, label, description, disabled = false }) => {
  const [pending, setPending] = useState(false);
  const inFlightRef = useRef(false);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const isDisabled = Boolean(disabled || pending);

  const handleClick = () => {
    if (isDisabled || inFlightRef.current || !onChange) return;
    inFlightRef.current = true;
    try {
      const result = onChange();
      if (result && typeof result.then === 'function') {
        setPending(true);
        Promise.resolve(result).finally(() => {
          inFlightRef.current = false;
          if (mountedRef.current) setPending(false);
        });
        return;
      }
      inFlightRef.current = false;
    } catch (err) {
      inFlightRef.current = false;
      throw err;
    }
  };

  return (
    <div className="flex items-center gap-3 px-4 min-h-[56px] border-b border-[var(--border)] last:border-0">
      <div className="flex-1 min-w-0 py-3">
        <p className="text-[15px] font-medium text-[var(--text-primary)] leading-snug">{label}</p>
        {description && <p className="text-[13px] text-[var(--text-secondary)] mt-0.5 leading-snug">{description}</p>}
      </div>
      <button
        type="button"
        role="switch"
        aria-checked={Boolean(active)}
        aria-label={label || undefined}
        aria-busy={pending || undefined}
        onClick={handleClick}
        disabled={isDisabled}
        className={`relative flex-shrink-0 inline-flex items-center justify-center min-w-[44px] min-h-[44px] -my-2 rounded-full focus:outline-none focus:ring-2 focus:ring-[var(--primary)]/40 ${isDisabled ? 'opacity-50 cursor-not-allowed' : 'cursor-pointer'}`}
      >
        <span
          aria-hidden="true"
          className={`relative inline-block w-11 h-6 rounded-full border-[1.5px] transition-colors duration-200 ${active ? 'bg-[var(--primary)] border-[var(--primary)]' : 'bg-[var(--text-muted)]/35 border-[var(--text-muted)]'}`}
        >
          <span className={`absolute top-1/2 -translate-y-1/2 left-0 h-5 w-5 rounded-full bg-white ring-1 ring-black/20 shadow-sm transition-transform duration-200 ${active ? 'translate-x-5' : 'translate-x-0.5'}`} />
        </span>
      </button>
    </div>
  );
};

export default SettingsToggle;
