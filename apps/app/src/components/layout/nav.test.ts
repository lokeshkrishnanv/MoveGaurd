import { describe, expect, it } from 'vitest';
import { bottomNav, clinicianNav, isActiveSection, moreNav, sideNav, titleForPath } from './nav';

describe('shell navigation', () => {
  it('lists the brief destinations and hides the clinician section unless verified', () => {
    expect(sideNav().map((i) => i.label)).toEqual(['Dashboard', 'Assess', 'Routine', 'Progress', 'Passport', 'Exercises', 'Settings']);
    expect(bottomNav().map((i) => i.label)).toEqual(['Dashboard', 'Assess', 'Routine', 'Progress']);
    expect(clinicianNav({ clinician: false })).toEqual([]);
    expect(moreNav({ clinician: false }).map((i) => i.to)).toEqual(['/passport', '/exercises', '/settings']);
    expect(moreNav({ clinician: true }).map((i) => i.to)).toContain('/clinician');
  });

  it('marks the current section, including results under Assess', () => {
    expect(isActiveSection('/assess/squat', '/assess')).toBe(true);
    expect(isActiveSection('/results/abc', '/assess')).toBe(true);
    expect(isActiveSection('/routine/play', '/routine')).toBe(true);
    expect(isActiveSection('/routines', '/routine')).toBe(false);
    expect(isActiveSection('/dashboard', '/assess')).toBe(false);
  });

  it('titles every route and labels unknown paths', () => {
    expect(titleForPath('/dashboard')).toBe('Dashboard · MoveGuard');
    expect(titleForPath('/assess/squat/capture')).toBe('Assessment capture · MoveGuard');
    expect(titleForPath('/assess/session/abc/processing')).toBe('Processing your assessment · MoveGuard');
    expect(titleForPath('/assess/recover')).toBe('Recover a session · MoveGuard');
    expect(titleForPath('/nope')).toBe('Page not found · MoveGuard');
  });
});
