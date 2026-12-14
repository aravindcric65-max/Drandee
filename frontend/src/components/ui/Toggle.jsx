import React, { useState, useRef, useEffect } from 'react';
import { motion } from 'framer-motion';

const Toggle = ({ enabled, onChange, label, description, disabled = false, ariaLabel }) => {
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

  const handleToggle = () => {
    if (isDisabled || inFlightRef.current || !onChange) return;
    inFlightRef.current = true;
    try {
      const result = onChange(!enabled);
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
    <div className="flex items-center justify-between gap-3">
      {label && (
        <div className="flex-1 min-w-0">
          <div className="text-[var(--text-primary)] font-medium">{label}</div>
          {description && (
            <div className="text-[var(--text-secondary)] text-sm mt-0.5">{description}</div>
          )}
        </div>
      )}
      <button
        type="button"
        role="switch"
        aria-checked={Boolean(enabled)}
        aria-label={ariaLabel || label || undefined}
        aria-busy={pending || undefined}
        onClick={handleToggle}
        disabled={isDisabled}
        className={`relative flex-shrink-0 inline-flex items-center justify-center min-w-[44px] min-h-[44px] -my-2 rounded-full focus:outline-none focus:ring-2 focus:ring-[var(--primary)]/40 ${
          isDisabled ? 'opacity-50 cursor-not-allowed' : 'cursor-pointer'
        }`}
      >
        <span
          aria-hidden="true"
          className={`relative inline-block w-12 h-6 rounded-full transition-colors ${
            enabled
              ? 'bg-[var(--primary)]'
              : 'bg-[var(--text-muted)]/40 border border-[var(--border)]'
          }`}
        >
          <motion.div
            initial={false}
            animate={{
              x: enabled ? 24 : 0,
            }}
            transition={{
              type: 'spring',
              stiffness: 500,
              damping: 30,
            }}
            className="absolute top-1 left-1 w-4 h-4 bg-white rounded-full shadow-lg"
          />
        </span>
      </button>
    </div>
  );
};

export default Toggle;