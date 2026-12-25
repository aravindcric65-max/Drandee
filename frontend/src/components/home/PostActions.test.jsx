import React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { PostActions } from './PostActions';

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
