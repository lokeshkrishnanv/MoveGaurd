/**
 * Navigation model of the app shell (no JSX). Cloud-only destinations are absent unless the person can use them:
 * in device-only mode there is no clinician section and no sharing entry point.
 */
import {
  ActivityIcon,
  CameraIcon,
  ClinicianIcon,
  HomeIcon,
  PassportIcon,
  ProgressIcon,
  RoutineIcon,
  SettingsIcon,
  type IconComponent,
} from '@moveguard/ui';

export interface NavItem {
  to: string;
  label: string;
  icon: IconComponent;
}

const DASHBOARD: NavItem = { to: '/dashboard', label: 'Dashboard', icon: HomeIcon };
const ASSESS: NavItem = { to: '/assess', label: 'Assess', icon: CameraIcon };
const ROUTINE: NavItem = { to: '/routine', label: 'Routine', icon: RoutineIcon };
const PROGRESS: NavItem = { to: '/progress', label: 'Progress', icon: ProgressIcon };
const PASSPORT: NavItem = { to: '/passport', label: 'Passport', icon: PassportIcon };
const EXERCISES: NavItem = { to: '/exercises', label: 'Exercises', icon: ActivityIcon };
const SETTINGS: NavItem = { to: '/settings', label: 'Settings', icon: SettingsIcon };
const CLINICIAN: NavItem = { to: '/clinician', label: 'Clinician', icon: ClinicianIcon };

export interface NavOptions {
  /** Verified clinician in cloud mode. */
  clinician: boolean;
}

/** Desktop side navigation, in order. */
export function sideNav(): NavItem[] {
  return [DASHBOARD, ASSESS, ROUTINE, PROGRESS, PASSPORT, EXERCISES, SETTINGS];
}

/** Separate side-navigation section shown only to verified clinicians (cloud). */
export function clinicianNav(opts: NavOptions): NavItem[] {
  return opts.clinician ? [CLINICIAN] : [];
}

/** Mobile bottom navigation (a fifth "More" control opens `moreNav`). */
export function bottomNav(): NavItem[] {
  return [DASHBOARD, ASSESS, ROUTINE, PROGRESS];
}

/** Destinations behind the mobile "More" control. */
export function moreNav(opts: NavOptions): NavItem[] {
  return [PASSPORT, EXERCISES, SETTINGS, ...clinicianNav(opts)];
}

/** True when `pathname` belongs to the section rooted at `to` (e.g. /assess/squat → /assess). */
export function isActiveSection(pathname: string, to: string): boolean {
  if (pathname === to || pathname.startsWith(`${to}/`)) return true;
  // Results and recovery belong to the assessment flow.
  return to === '/assess' && pathname.startsWith('/results/');
}

const TITLES: ReadonlyArray<[RegExp, string]> = [
  [/^\/dashboard\/?$/, 'Dashboard'],
  [/^\/assess\/recover\/?$/, 'Recover a session'],
  [/^\/assess\/session\/[^/]+\/processing\/?$/, 'Processing your assessment'],
  [/^\/assess\/[^/]+\/capture\/?$/, 'Assessment capture'],
  [/^\/assess\/[^/]+\/?$/, 'Assessment protocol'],
  [/^\/assess\/?$/, 'Choose an assessment'],
  [/^\/results\/[^/]+\/?$/, 'Assessment results'],
  [/^\/routine\/play\/?$/, 'Routine player'],
  [/^\/routine\/?$/, 'Your routine'],
  [/^\/exercises\/[^/]+\/?$/, 'Exercise'],
  [/^\/exercises\/?$/, 'Exercise library'],
  [/^\/progress\/?$/, 'Progress'],
  [/^\/passport\/report\/?$/, 'Risk Passport report'],
  [/^\/passport\/?$/, 'Risk Passport'],
  [/^\/shared\/?$/, 'Shared passport'],
  [/^\/clinician\/athletes\/[^/]+\/assessments\/[^/]+\/?$/, 'Shared assessment'],
  [/^\/clinician\/athletes\/[^/]+\/?$/, 'Athlete'],
  [/^\/clinician\/?$/, 'Clinician'],
  [/^\/settings\/?$/, 'Settings'],
  [/^\/onboarding\/?$/, 'Welcome'],
  [/^\/consent\/?$/, 'Updated Privacy Policy'],
  [/^\/welcome\/?$/, 'Welcome'],
  [/^\/sign-in\/?$/, 'Sign in'],
  [/^\/sign-up\/?$/, 'Create an account'],
  [/^\/reset-password\/?$/, 'Reset your password'],
];

/** Document title for a path ("Dashboard · MoveGuard"); unknown paths read "Page not found". */
export function titleForPath(pathname: string): string {
  if (pathname === '/') return 'MoveGuard';
  const match = TITLES.find(([re]) => re.test(pathname));
  return `${match ? match[1] : 'Page not found'} · MoveGuard`;
}
