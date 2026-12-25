import { render, screen } from '@testing-library/react';
import { onAuthStateChanged } from 'firebase/auth';
import App from './App';

// Mock Firebase to prevent real network calls and act() warnings
jest.mock('./firebase/config', () => ({
  auth: {},
  googleProvider: {},
}));

jest.mock('firebase/auth', () => ({
  onAuthStateChanged: jest.fn((auth, cb) => {
    // Immediately resolve with null user (unauthenticated)
    // This stops the AuthProvider loading state without triggering act() warnings
    cb(null);
    return () => {}; // unsubscribe noop
  }),
}));

describe('Drandee App Root', () => {
  test('renders without crashing when user is unauthenticated', () => {
    expect(() => render(<App />)).not.toThrow();
  });

  test('renders Landing hero immediately without waiting for async Firebase init when logged out', () => {
    window.localStorage.clear();
    onAuthStateChanged.mockImplementationOnce(() => () => {});
    render(<App />);
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Discover Talent.');
  });
});
