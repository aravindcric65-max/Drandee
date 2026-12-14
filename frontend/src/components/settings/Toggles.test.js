import React from 'react';
import { render, screen, fireEvent, waitFor, act } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import SettingsToggle from './SettingsToggle';
import Toggle from '../ui/Toggle';
import PrivacyPanel from '../studio/PrivacyPanel';
import PrivacyControls from './SubPages/PrivacyControls';

jest.mock('../../context/SettingsContext', () => ({
  useSettings: () => ({
    privacy: { isPrivate: false, showActivityStatus: true, allowDms: true, allowMentions: true },
    privacyLoaded: true,
    refreshSlice: jest.fn(() => Promise.resolve()),
    updatePrivacy: jest.fn(() => Promise.resolve({ success: true })),
  }),
}));

describe('Accessible Toggle Semantics, Double-Tap Lock & GPC/DNT Disabled State', () => {
  let origGpc;
  let origDnt;

  beforeEach(() => {
    origGpc = navigator.globalPrivacyControl;
    origDnt = navigator.doNotTrack;
    Object.defineProperty(navigator, 'globalPrivacyControl', { value: false, configurable: true });
    Object.defineProperty(navigator, 'doNotTrack', { value: 'unspecified', configurable: true });
    window.localStorage.clear();
  });

  afterEach(() => {
    Object.defineProperty(navigator, 'globalPrivacyControl', { value: origGpc, configurable: true });
    Object.defineProperty(navigator, 'doNotTrack', { value: origDnt, configurable: true });
  });

  test('SettingsToggle enforces switch semantics, 44px hit target, and double-tap lock', async () => {
    let resolvePending;
    const onChange = jest.fn(
      () =>
        new Promise((resolve) => {
          resolvePending = resolve;
        })
    );

    render(<SettingsToggle active={false} onChange={onChange} label="Private account" />);

    const sw = screen.getByRole('switch', { name: 'Private account' });
    expect(sw).toHaveAttribute('aria-checked', 'false');
    expect(sw.className).toContain('min-w-[44px]');
    expect(sw.className).toContain('min-h-[44px]');

    fireEvent.click(sw);
    fireEvent.click(sw);
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(sw).toBeDisabled();

    await act(async () => {
      resolvePending();
    });

    await waitFor(() => {
      expect(sw).not.toBeDisabled();
    });
  });

  test('ui/Toggle and PrivacyPanel use switch semantics, 44px hit target, and theme tokens instead of bg-white/10', async () => {
    let resolveToggle;
    const onChange = jest.fn(
      () =>
        new Promise((resolve) => {
          resolveToggle = resolve;
        })
    );

    const { unmount } = render(<Toggle enabled={true} onChange={onChange} label="Test Switch" />);
    const uiSwitch = screen.getByRole('switch', { name: 'Test Switch' });
    expect(uiSwitch).toHaveAttribute('aria-checked', 'true');
    expect(uiSwitch.className).toContain('min-w-[44px]');
    expect(uiSwitch.className).toContain('min-h-[44px]');
    expect(uiSwitch.innerHTML).not.toContain('bg-white/10');

    fireEvent.click(uiSwitch);
    fireEvent.click(uiSwitch);
    expect(onChange).toHaveBeenCalledTimes(1);

    await act(async () => {
      resolveToggle();
    });
    unmount();

    const { container } = render(
      <PrivacyPanel
        mode="video"
        onBack={jest.fn()}
        onSave={jest.fn()}
        onNext={jest.fn()}
      />
    );
    const commentSwitch = screen.getByRole('switch', { name: 'Allow comments' });
    const duetSwitch = screen.getByRole('switch', { name: 'Allow duet and stitch' });
    expect(commentSwitch).toHaveAttribute('aria-checked', 'true');
    expect(duetSwitch).toHaveAttribute('aria-checked', 'true');
    expect(commentSwitch.className).toContain('min-h-[44px]');
    expect(container.innerHTML).not.toContain('bg-white/10');
  });

  test('Analytics consent toggle in PrivacyControls shows disabled when GPC or DNT is enabled', () => {
    Object.defineProperty(navigator, 'globalPrivacyControl', { value: true, configurable: true });
    window.localStorage.setItem('drandee_analytics_consent', 'granted');

    const { unmount } = render(
      <MemoryRouter>
        <PrivacyControls />
      </MemoryRouter>
    );

    const analyticsSwitch = screen.getByRole('switch', { name: 'Usage analytics' });
    expect(analyticsSwitch).toBeDisabled();
    expect(analyticsSwitch).toHaveAttribute('aria-checked', 'false');
    unmount();

    Object.defineProperty(navigator, 'globalPrivacyControl', { value: false, configurable: true });
    Object.defineProperty(navigator, 'doNotTrack', { value: '1', configurable: true });

    render(
      <MemoryRouter>
        <PrivacyControls />
      </MemoryRouter>
    );

    const dntSwitch = screen.getByRole('switch', { name: 'Usage analytics' });
    expect(dntSwitch).toBeDisabled();
    expect(dntSwitch).toHaveAttribute('aria-checked', 'false');
  });
});
