import React from 'react';
import { ArrowLeft } from 'lucide-react';
const BackButton = ({ onClick, label = 'Back' }) => (
  <button
    onClick={onClick}
    className="p-2 -ml-2 rounded-xl text-[var(--text-primary)] hover:bg-[var(--bg-secondary)] transition-colors focus:outline-none focus:ring-2 focus:ring-[var(--primary)]/30"
    aria-label={label}
  >
    <ArrowLeft size={20} />
  </button>
);
export default BackButton;
