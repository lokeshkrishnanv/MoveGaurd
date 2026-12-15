/**
 * MoveGuard icon set (original drawings, no icon library). Use only where an icon aids recognition
 * (controls, status), never as decoration beside headings (docs/DESIGN_SYSTEM.md §6).
 */
import { createIcon, type IconComponent } from './Icon';

const CAMERA_BODY = 'M3.75 7.75h3.5l1.75-2.5h6l1.75 2.5h3.5v11H3.75z';
const SPEAKER_BODY = 'M4.25 9.25h3.5l4.75-4v13.5l-4.75-4h-3.5z';
const MIC_BODY = (
  <>
    <rect x="9" y="3.75" width="6" height="10.5" rx="3" />
    <path d="M5.75 11.25a6.25 6.25 0 0 0 12.5 0" />
    <path d="M12 17.5v3M8.75 20.5h6.5" />
  </>
);
const EYE_BODY = (
  <>
    <path d="M2.75 12c2.25-4 5.5-6.25 9.25-6.25s7 2.25 9.25 6.25c-2.25 4-5.5 6.25-9.25 6.25S5 16 2.75 12z" />
    <circle cx="12" cy="12" r="3" />
  </>
);

export const CameraIcon = createIcon(
  'camera',
  'CameraIcon',
  <>
    <path d={CAMERA_BODY} />
    <circle cx="12" cy="13.25" r="3.25" />
  </>,
);

export const CameraSwitchIcon = createIcon(
  'camera-switch',
  'CameraSwitchIcon',
  <>
    <path d={CAMERA_BODY} />
    <path d="M8.72 12.37A3.4 3.4 0 0 1 14.94 11.55M15.38 9.5l-.44 2.05-1.99-.65" />
    <path d="M15.28 14.13A3.4 3.4 0 0 1 9.06 14.95M8.62 17l.44-2.05 1.99.65" />
  </>,
);

export const MicIcon = createIcon('mic', 'MicIcon', MIC_BODY);

export const MicOffIcon = createIcon(
  'mic-off',
  'MicOffIcon',
  <>
    {MIC_BODY}
    <path d="M4.5 4.5l15 15" />
  </>,
);

export const SpeakerIcon = createIcon(
  'speaker',
  'SpeakerIcon',
  <>
    <path d={SPEAKER_BODY} />
    <path d="M15.75 9.25a3.9 3.9 0 0 1 0 5.5M18.25 6.75a7.4 7.4 0 0 1 0 10.5" />
  </>,
);

export const SpeakerOffIcon = createIcon(
  'speaker-off',
  'SpeakerOffIcon',
  <>
    <path d={SPEAKER_BODY} />
    <path d="M16 9.5l5 5M21 9.5l-5 5" />
  </>,
);

export const PlayIcon = createIcon('play', 'PlayIcon', <path d="M7.25 4.75v14.5L19 12z" />);

export const PauseIcon = createIcon(
  'pause',
  'PauseIcon',
  <path d="M6.75 5.25h3.5v13.5h-3.5zM13.75 5.25h3.5v13.5h-3.5z" />,
);

export const StepBackIcon = createIcon('step-back', 'StepBackIcon', <path d="M6.25 5.5v13M18.5 5.5v13L9.25 12z" />);

export const StepForwardIcon = createIcon(
  'step-forward',
  'StepForwardIcon',
  <path d="M17.75 5.5v13M5.5 5.5v13l9.25-6.5z" />,
);

export const ReplayIcon = createIcon(
  'replay',
  'ReplayIcon',
  <path d="M4.75 12a7.25 7.25 0 1 0 2.12-5.13M10.37 6.87h-3.5v-3.5" />,
);

export const CheckIcon = createIcon('check', 'CheckIcon', <path d="M4.75 12.75l4.5 4.5 10-10.5" />);

export const AlertIcon = createIcon(
  'alert',
  'AlertIcon',
  <>
    <path d="M12 3.75l9 15.75H3z" />
    <path d="M12 9.5v4.75M12 16.9v.01" />
  </>,
);

export const InfoIcon = createIcon(
  'info',
  'InfoIcon',
  <>
    <circle cx="12" cy="12" r="8.25" />
    <path d="M12 10.75v5.5M12 7.65v.01" />
  </>,
);

export const CloseIcon = createIcon('close', 'CloseIcon', <path d="M6.25 6.25l11.5 11.5M17.75 6.25l-11.5 11.5" />);

export const MenuIcon = createIcon('menu', 'MenuIcon', <path d="M4 7h16M4 12h16M4 17h16" />);

export const SearchIcon = createIcon(
  'search',
  'SearchIcon',
  <>
    <circle cx="10.5" cy="10.5" r="6" />
    <path d="M15 15l4.75 4.75" />
  </>,
);

export const ChevronLeftIcon = createIcon('chevron-left', 'ChevronLeftIcon', <path d="M14.5 5.5L8 12l6.5 6.5" />);
export const ChevronRightIcon = createIcon('chevron-right', 'ChevronRightIcon', <path d="M9.5 5.5L16 12l-6.5 6.5" />);
export const ChevronDownIcon = createIcon('chevron-down', 'ChevronDownIcon', <path d="M5.5 9.5L12 16l6.5-6.5" />);
export const ChevronUpIcon = createIcon('chevron-up', 'ChevronUpIcon', <path d="M5.5 14.5L12 8l6.5 6.5" />);

export const ExternalIcon = createIcon(
  'external',
  'ExternalIcon',
  <path d="M18.75 13.5v5.25H5.25V5.25h5.25M13.5 4.75h5.75v5.75M19 5l-8 8" />,
);

export const CopyIcon = createIcon(
  'copy',
  'CopyIcon',
  <path d="M8.75 8.75h10.5v10.5H8.75zM15.25 8.75v-4H4.75v10.5h4" />,
);

export const DownloadIcon = createIcon(
  'download',
  'DownloadIcon',
  <path d="M12 4v11M7.25 10.5L12 15.25l4.75-4.75M4.75 19.5h14.5" />,
);

export const ShareIcon = createIcon(
  'share',
  'ShareIcon',
  <path d="M12 14.5V3.75M7.75 8L12 3.75 16.25 8M8.75 10.75h-3.5v9h13.5v-9h-3.5" />,
);

export const LockIcon = createIcon(
  'lock',
  'LockIcon',
  <>
    <path d="M5.25 10.75h13.5v9.5H5.25z" />
    <path d="M8.25 10.75v-3a3.75 3.75 0 0 1 7.5 0v3M12 14.5v2" />
  </>,
);

export const UserIcon = createIcon(
  'user',
  'UserIcon',
  <>
    <circle cx="12" cy="8" r="3.75" />
    <path d="M4.75 20.25c0-4 3.25-6.75 7.25-6.75s7.25 2.75 7.25 6.75" />
  </>,
);

export const SettingsIcon = createIcon(
  'settings',
  'SettingsIcon',
  <>
    <path d="M12.86 5.46l1.29-2.1 2.43 1.01-.56 2.39 1.22 1.22 2.39-.56 1.01 2.43-2.1 1.29v1.72l2.1 1.29-1.01 2.43-2.39-.56-1.22 1.22.56 2.39-2.43 1.01-1.29-2.1h-1.72l-1.29 2.1-2.43-1.01.56-2.39-1.22-1.22-2.39.56-1.01-2.43 2.1-1.29v-1.72l-2.1-1.29 1.01-2.43 2.39.56 1.22-1.22-.56-2.39 2.43-1.01 1.29 2.1z" />
    <circle cx="12" cy="12" r="2.75" />
  </>,
);

export const HomeIcon = createIcon('home', 'HomeIcon', <path d="M4.25 10.75L12 4.25l7.75 6.5v9H14.5v-5.5h-5v5.5H4.25z" />);

export const ActivityIcon = createIcon('activity', 'ActivityIcon', <path d="M3 12.5h4l2.5-6.5 5 12 2.5-5.5H21" />);

/** Stopwatch: routines. */
export const RoutineIcon = createIcon(
  'routine',
  'RoutineIcon',
  <>
    <circle cx="12" cy="13.25" r="7" />
    <path d="M12 13.25V9.5M9.75 3.5h4.5M12 3.5v2.75M17.5 6.75l1.5-1.5" />
  </>,
);

/** Line chart: progress. */
export const ProgressIcon = createIcon(
  'progress',
  'ProgressIcon',
  <path d="M4.25 4.25v15.5h15.5M7.75 15.25l3.5-4 3 2.5 4.5-6" />,
);

/** Booklet with an emblem: Risk Passport. */
export const PassportIcon = createIcon(
  'passport',
  'PassportIcon',
  <>
    <path d="M5.75 3.75h12.5v16.5H5.75z" />
    <circle cx="12" cy="10.25" r="2.75" />
    <path d="M9 16.25h6" />
  </>,
);

/** Two people: clinician / shared care (generic, no medical symbol). */
export const ClinicianIcon = createIcon(
  'clinician',
  'ClinicianIcon',
  <>
    <circle cx="9" cy="8.5" r="3.25" />
    <path d="M3 19.75c0-3.5 2.7-5.75 6-5.75s6 2.25 6 5.75" />
    <path d="M15.25 5.5a3.25 3.25 0 0 1 0 6M17.25 14.25c2.25.6 3.75 2.6 3.75 5.5" />
  </>,
);

export const SunIcon = createIcon(
  'sun',
  'SunIcon',
  <>
    <circle cx="12" cy="12" r="3.75" />
    <path d="M12 2.75v2M12 19.25v2M2.75 12h2M19.25 12h2M5.46 5.46l1.41 1.41M17.13 17.13l1.41 1.41M5.46 18.54l1.41-1.41M17.13 6.87l1.41-1.41" />
  </>,
);

export const MoonIcon = createIcon('moon', 'MoonIcon', <path d="M19.5 14.25A7.75 7.75 0 1 1 9.75 4.5a6.25 6.25 0 0 0 9.75 9.75z" />);

export const WifiOffIcon = createIcon(
  'wifi-off',
  'WifiOffIcon',
  <path d="M12 18.75v.01M8.75 15.5a4.6 4.6 0 0 1 6.5 0M5.5 12.25a9.2 9.2 0 0 1 13 0M2.75 9a13.1 13.1 0 0 1 18.5 0M4 4l16 16" />,
);

export const BatteryLowIcon = createIcon(
  'battery-low',
  'BatteryLowIcon',
  <>
    <path d="M2.75 7.25h16.5v9.5H2.75zM21.5 10.25v3.5" />
    <path d="M5.5 10.25h1.5v3.5H5.5z" fill="currentColor" />
  </>,
);

export const RefreshIcon = createIcon(
  'refresh',
  'RefreshIcon',
  <path d="M4.86 10.74A7.25 7.25 0 0 1 17.94 7.84M18.33 4.67l-.39 3.17-3.12-.72M19.14 13.26A7.25 7.25 0 0 1 6.06 16.16M5.67 19.33l.39-3.17 3.12.72" />,
);

export const TrashIcon = createIcon(
  'trash',
  'TrashIcon',
  <path d="M4.25 6.75h15.5M9.25 6.75v-3h5.5v3M6.25 6.75l.85 13.5h9.8l.85-13.5M10.25 10.5v6M13.75 10.5v6" />,
);

export const EyeIcon = createIcon('eye', 'EyeIcon', EYE_BODY);

export const EyeOffIcon = createIcon(
  'eye-off',
  'EyeOffIcon',
  <>
    {EYE_BODY}
    <path d="M4 4l16 16" />
  </>,
);

/** Use sparingly (DESIGN_SYSTEM: no meaningless animated arrows). */
export const ArrowRightIcon = createIcon('arrow-right', 'ArrowRightIcon', <path d="M4.25 12h15M13.5 6.25L19.25 12l-5.75 5.75" />);

/** Every icon by name (gallery, dynamic lookups). Prefer importing the named component. */
export const ICONS = {
  camera: CameraIcon,
  'camera-switch': CameraSwitchIcon,
  mic: MicIcon,
  'mic-off': MicOffIcon,
  speaker: SpeakerIcon,
  'speaker-off': SpeakerOffIcon,
  play: PlayIcon,
  pause: PauseIcon,
  'step-back': StepBackIcon,
  'step-forward': StepForwardIcon,
  replay: ReplayIcon,
  check: CheckIcon,
  alert: AlertIcon,
  info: InfoIcon,
  close: CloseIcon,
  menu: MenuIcon,
  search: SearchIcon,
  'chevron-left': ChevronLeftIcon,
  'chevron-right': ChevronRightIcon,
  'chevron-down': ChevronDownIcon,
  'chevron-up': ChevronUpIcon,
  external: ExternalIcon,
  copy: CopyIcon,
  download: DownloadIcon,
  share: ShareIcon,
  lock: LockIcon,
  user: UserIcon,
  settings: SettingsIcon,
  home: HomeIcon,
  activity: ActivityIcon,
  routine: RoutineIcon,
  progress: ProgressIcon,
  passport: PassportIcon,
  clinician: ClinicianIcon,
  sun: SunIcon,
  moon: MoonIcon,
  'wifi-off': WifiOffIcon,
  'battery-low': BatteryLowIcon,
  refresh: RefreshIcon,
  trash: TrashIcon,
  eye: EyeIcon,
  'eye-off': EyeOffIcon,
  'arrow-right': ArrowRightIcon,
} as const satisfies Record<string, IconComponent>;

export type IconName = keyof typeof ICONS;
export const ICON_NAMES = Object.keys(ICONS) as IconName[];
