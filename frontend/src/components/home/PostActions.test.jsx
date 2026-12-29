import React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { PostActions } from './PostActions';
import { RespectIcon } from '../reels/ReelsIcons';

describe('PostActions engagement accessibility and Respect feedback', () => {
  const samplePost = {
    id: 101,
    totalRespects: 4,
    comments: 2,
    shares: 1,
    saves: 3,
    views: 55,
    creator: { id: 77 },
  };

  it('uses Respect tooltips and >=44px hit target classes across actions', () => {
    render(<PostActions post={samplePost} />);

    const respectBtn = screen.getByRole('button', { name: 'Give respect' });
    expect(respectBtn).toHaveAttribute('title', 'Respect');
    expect(respectBtn).toHaveClass('min-w-[44px]', 'min-h-[44px]');

    expect(screen.getByRole('button', { name: 'Comment on post' })).toHaveClass('min-w-[44px]', 'min-h-[44px]');
    expect(screen.getByRole('button', { name: 'Share post' })).toHaveClass('min-w-[44px]', 'min-h-[44px]');
    expect(screen.getByRole('button', { name: 'Save post' })).toHaveClass('min-w-[44px]', 'min-h-[44px]');
    expect(screen.getByRole('button', { name: 'Viewers list' })).toHaveClass('min-w-[44px]', 'min-h-[44px]');
    expect(screen.queryByRole('button', { name: /\blike\b/i })).not.toBeInTheDocument();
  });

  it('renders RespectIcon with visible outline stroke on mount and filled #FF073A when active', () => {
    const { rerender } = render(<RespectIcon active={false} testId="respect-svg" />);
    const outlineSvg = screen.getByTestId('respect-svg');
    expect(outlineSvg).toHaveAttribute('viewBox', '0 0 24 24');
    expect(outlineSvg).toHaveAttribute('fill', 'none');
    expect(Number(outlineSvg.getAttribute('width'))).toBeGreaterThan(0);
    const outlinePath = screen.getByTestId('respect-svg-path');
    expect(outlinePath).toHaveAttribute('stroke', 'currentColor');
    expect(Number(outlinePath.getAttribute('stroke-width'))).toBeGreaterThan(0);

    rerender(<RespectIcon active={true} testId="respect-svg" />);
    expect(screen.getByTestId('respect-svg')).toHaveAttribute('fill', '#FF073A');
  });

  it('displays visible alert and rolls back when onRespect returns failure', async () => {
    const failingRespect = jest.fn().mockResolvedValue({ success: false, error: 'Network error' });
    render(<PostActions post={samplePost} onRespect={failingRespect} />);

    const respectBtn = screen.getByRole('button', { name: 'Give respect' });
    fireEvent.click(respectBtn);

    await waitFor(() => {
      expect(screen.getByRole('alert')).toHaveTextContent(/Could not update respect/i);
    });
    expect(screen.getByRole('button', { name: 'Give respect' })).toHaveAttribute('aria-pressed', 'false');
  });
});
