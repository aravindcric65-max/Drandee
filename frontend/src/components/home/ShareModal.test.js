import React from 'react';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import { ShareModal } from './ShareModal';
import ShareProfileModal from '../profile/ShareProfileModal';

jest.mock('framer-motion', () => ({
  motion: {
    div: ({ variants, initial, animate, exit, children, ...rest }) => <div {...rest}>{children}</div>,
  },
  AnimatePresence: ({ children }) => <>{children}</>,
}));

describe('Item 10: Share sheet official brand SVG icons & targets', () => {
  let origOpen;
  let origClipboard;

  beforeEach(() => {
    origOpen = window.open;
    origClipboard = navigator.clipboard;
    window.open = jest.fn();
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText: jest.fn().mockResolvedValue(undefined) },
    });
  });

  afterEach(() => {
    window.open = origOpen;
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: origClipboard,
    });
  });

  test('ShareModal renders official WhatsApp, Instagram, X, and Telegram SVG marks with brand attributes, accessible labels, 44px targets, and Copy link', async () => {
    const onShareComplete = jest.fn();
    const onClose = jest.fn();

    render(
      <ShareModal isOpen={true} onClose={onClose} postId={42} onShareComplete={onShareComplete} />
    );

    const waBtn = screen.getByRole('listitem', { name: 'Share to WhatsApp' });
    const igBtn = screen.getByRole('listitem', { name: 'Share to Instagram' });
    const xBtn = screen.getByRole('listitem', { name: 'Share to X' });
    const tgBtn = screen.getByRole('listitem', { name: 'Share to Telegram' });
    const copyBtn = screen.getByRole('button', { name: 'Copy link' });

    [waBtn, igBtn, xBtn, tgBtn, copyBtn].forEach((btn) => {
      expect(btn.className).toContain('min-h-[44px]');
    });

    const waSvg = within(waBtn).getByTestId('brand-icon-whatsapp');
    const igSvg = within(igBtn).getByTestId('brand-icon-instagram');
    const xSvg = within(xBtn).getByTestId('brand-icon-x');
    const tgSvg = within(tgBtn).getByTestId('brand-icon-telegram');

    expect(waSvg).toHaveAttribute('fill', '#25D366');
    expect(tgSvg).toHaveAttribute('fill', '#26A5E4');
    expect(xSvg).toHaveAttribute('fill', 'currentColor');
    expect(igSvg).toHaveAttribute('viewBox', '0 0 24 24');

    fireEvent.click(waBtn);
    await waitFor(() => {
      expect(window.open).toHaveBeenCalledWith(
        expect.stringContaining('https://wa.me/?text='),
        '_blank',
        'noopener,noreferrer'
      );
    });
    expect(onShareComplete).toHaveBeenCalledTimes(1);

    fireEvent.click(copyBtn);
    await waitFor(() => {
      expect(navigator.clipboard.writeText).toHaveBeenCalledWith(expect.stringContaining('/v/42'));
    });
  });

  test('ShareProfileModal renders SVG brand icons instead of emojis', () => {
    render(
      <ShareProfileModal user={{ id: 7, username: 'aravind', name: 'Aravind' }} onClose={jest.fn()} />
    );

    expect(screen.getByRole('button', { name: 'Share via WhatsApp' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Share via Instagram' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Share via X' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Share via Telegram' })).toBeInTheDocument();

    expect(screen.getByTestId('brand-icon-whatsapp')).toHaveAttribute('fill', '#25D366');
    expect(screen.getByTestId('brand-icon-instagram')).toHaveAttribute('viewBox', '0 0 24 24');
    expect(screen.getByTestId('brand-icon-x')).toHaveAttribute('fill', 'currentColor');
    expect(screen.getByTestId('brand-icon-telegram')).toHaveAttribute('fill', '#26A5E4');

    const qr = screen.getByRole('img', { name: 'Profile QR Code' });
    expect(qr.innerHTML).toContain('#FF073A');
    expect(qr.innerHTML).toContain('#00F0FF');
    expect(qr.innerHTML).not.toContain('<text');
  });
});
