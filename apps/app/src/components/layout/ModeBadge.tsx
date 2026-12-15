import { LockIcon } from '@moveguard/ui';

/** The device-only label (ARCHITECTURE §3): local mode is never presented as an account. */
export function ModeBadge({ compact = false }: { compact?: boolean }) {
  return (
    <span className={compact ? 'app-mode-badge app-mode-badge--compact' : 'app-mode-badge'}>
      <LockIcon aria-hidden="true" size={14} />
      <span>On this device only</span>
    </span>
  );
}
