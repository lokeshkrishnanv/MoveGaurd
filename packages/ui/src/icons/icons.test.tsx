import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { CameraIcon, ICON_NAMES, ICONS } from './icons';

afterEach(cleanup);

const REQUIRED = [
  'camera', 'camera-switch', 'mic', 'mic-off', 'speaker', 'speaker-off', 'play', 'pause', 'step-back', 'step-forward',
  'replay', 'check', 'alert', 'info', 'close', 'menu', 'search', 'chevron-left', 'chevron-right', 'chevron-down',
  'external', 'copy', 'download', 'share', 'lock', 'user', 'settings', 'home', 'activity', 'routine', 'progress',
  'passport', 'clinician', 'sun', 'moon', 'wifi-off', 'battery-low', 'refresh', 'trash', 'eye', 'eye-off', 'arrow-right',
];

describe('icons', () => {
  it('include every icon from the brief', () => {
    for (const name of REQUIRED) expect(ICON_NAMES).toContain(name);
  });

  it('are decorative by default', () => {
    const { container } = render(<CameraIcon />);
    const svg = container.querySelector('svg')!;
    expect(svg.getAttribute('aria-hidden')).toBe('true');
    expect(svg.getAttribute('role')).toBeNull();
    expect(svg.querySelector('title')).toBeNull();
  });

  it('get an accessible name from title', () => {
    render(<CameraIcon title="Camera" size={32} className="x" />);
    const img = screen.getByRole('img', { name: 'Camera' });
    expect(img.getAttribute('width')).toBe('32');
    expect(img.getAttribute('class')).toBe('mg-icon x');
    expect(img.getAttribute('aria-hidden')).toBeNull();
  });

  it('share the 24 px grid, 1.5 px stroke, square caps and currentColor', () => {
    for (const name of ICON_NAMES) {
      const Icon = ICONS[name];
      const { container, unmount } = render(<Icon />);
      const svg = container.querySelector('svg')!;
      expect(svg.getAttribute('viewBox')).toBe('0 0 24 24');
      expect(svg.getAttribute('stroke')).toBe('currentColor');
      expect(svg.getAttribute('stroke-width')).toBe('1.5');
      expect(svg.getAttribute('stroke-linecap')).toBe('square');
      expect(svg.getAttribute('data-icon')).toBe(name);
      expect(svg.children.length).toBeGreaterThan(0);
      unmount();
    }
  });
});
