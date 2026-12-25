import React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import Spotlight from './Spotlight';

jest.mock('../firebase/config', () => ({
  auth: { currentUser: { uid: 'test-uid-1' } },
}));

describe('Spotlight Coming Soon status & wired CTAs', () => {
  beforeEach(() => {
    window.IntersectionObserver = class {
      observe() {}
      disconnect() {}
    };
    global.fetch = jest.fn();
  });

  afterEach(() => {
    jest.resetAllMocks();
  });

  it('shows Coming Soon badge and wires Hero and MysteryCreator scroll CTAs', () => {
    const scrollIntoViewMock = jest.fn();
    Element.prototype.scrollIntoView = scrollIntoViewMock;

    render(
      <MemoryRouter>
        <Spotlight />
      </MemoryRouter>
    );

    expect(screen.getByText('Coming Soon')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Discover what's coming/i }));
    fireEvent.click(screen.getByRole('button', { name: /Keep me posted/i }));
    fireEvent.click(screen.getByRole('button', { name: /Find Out Soon/i }));

    expect(scrollIntoViewMock).toHaveBeenCalledTimes(3);
  });

  it('renders error alert and stays retryable when /api/spotlight/notify fails', async () => {
    global.fetch.mockResolvedValueOnce({
      ok: false,
      status: 500,
      json: async () => ({ success: false }),
    });

    render(
      <MemoryRouter>
        <Spotlight />
      </MemoryRouter>
    );

    fireEvent.click(screen.getByRole('button', { name: /Notify me when Spotlight launches/i }));

    await waitFor(() => {
      expect(screen.getByRole('alert')).toHaveTextContent(/Something went wrong/i);
    });
    expect(screen.getByRole('button', { name: /Notify me when Spotlight launches/i })).toBeEnabled();
  });
});
