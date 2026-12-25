import React, { useRef, useState } from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
import { useModalFocusTrap } from './useModalFocusTrap';

function TestModalHarness({ onCloseSpy }) {
  const [open, setOpen] = useState(false);
  const modalRef = useRef(null);

  const handleClose = () => {
    setOpen(false);
    onCloseSpy?.();
  };

  useModalFocusTrap(open, modalRef, { onEscape: handleClose });

  return (
    <div>
      <button type="button" onClick={() => setOpen(true)}>
        Open Modal
      </button>
      {open && (
        <div ref={modalRef} role="dialog" aria-modal="true" aria-label="Sample modal">
          <button type="button">First</button>
          <button type="button">Second</button>
          <button type="button" onClick={handleClose}>
            Close
          </button>
        </div>
      )}
    </div>
  );
}

describe('useModalFocusTrap', () => {
  test('traps Tab/Shift+Tab inside dialog, handles Escape, and restores focus to trigger', () => {
    jest.useFakeTimers();
    const onCloseSpy = jest.fn();
    render(<TestModalHarness onCloseSpy={onCloseSpy} />);

    const trigger = screen.getByRole('button', { name: 'Open Modal' });
    trigger.focus();
    expect(trigger).toHaveFocus();

    fireEvent.click(trigger);
    jest.runAllTimers();

    const first = screen.getByRole('button', { name: 'First' });
    const closeBtn = screen.getByRole('button', { name: 'Close' });
    expect(first).toHaveFocus();

    // Shift+Tab on first wraps to last
    fireEvent.keyDown(document, { key: 'Tab', shiftKey: true });
    expect(closeBtn).toHaveFocus();

    // Tab on last wraps to first
    fireEvent.keyDown(document, { key: 'Tab' });
    expect(first).toHaveFocus();

    // Escape closes and restores focus to trigger
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(onCloseSpy).toHaveBeenCalledTimes(1);
    expect(trigger).toHaveFocus();
    jest.useRealTimers();
  });
});
