/**
 * Tone glyphs shared by Banner, Toast and form errors. Each tone has its own shape so meaning never rests on
 * colour alone: info = circle "i", success = check, caution = triangle "!", attention = diamond "!", offline = wifi off.
 */
import { createIcon, type IconComponent } from '../../icons/Icon';
import { AlertIcon, CheckIcon, InfoIcon, WifiOffIcon } from '../../icons/icons';

export const AttentionIcon = createIcon(
  'attention',
  'AttentionIcon',
  <>
    <path d="M12 3.25l8.75 8.75L12 20.75 3.25 12z" />
    <path d="M12 8.25v4.75M12 15.9v.01" />
  </>,
);

export type Tone = 'info' | 'success' | 'caution' | 'attention' | 'offline';

export const TONE_ICON: Record<Tone, IconComponent> = {
  info: InfoIcon,
  success: CheckIcon,
  caution: AlertIcon,
  attention: AttentionIcon,
  offline: WifiOffIcon,
};

/** Spoken prefix so the tone is announced, not only shown. */
export const TONE_LABEL: Record<Tone, string> = {
  info: 'Information',
  success: 'Success',
  caution: 'Caution',
  attention: 'Attention',
  offline: 'Offline',
};
