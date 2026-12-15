import type { ReactNode } from 'react';
import { Link } from 'react-router';
import { isActiveSection, type NavItem } from './nav';

export interface NavListProps {
  items: NavItem[];
  pathname: string;
  variant: 'side' | 'tab' | 'sheet';
  onNavigate?: () => void;
  /** Extra list items (e.g. the mobile "More" control). */
  children?: ReactNode;
}

const ITEM_CLASS = { side: 'app-navlink', tab: 'app-tab', sheet: 'app-sheetlink' } as const;

/** A list of navigation links; the current section is marked with `aria-current="page"` and a visible indicator. */
export function NavList({ items, pathname, variant, onNavigate, children }: NavListProps) {
  const base = ITEM_CLASS[variant];
  return (
    <ul className={`app-navlist app-navlist--${variant}`}>
      {items.map((item) => {
        const active = isActiveSection(pathname, item.to);
        const Icon = item.icon;
        return (
          <li key={item.to}>
            <Link
              to={item.to}
              className={active ? `${base} ${base}--active` : base}
              aria-current={pathname === item.to ? 'page' : active ? 'true' : undefined}
              onClick={onNavigate}
            >
              <Icon size={variant === 'tab' ? 22 : 20} />
              <span>{item.label}</span>
            </Link>
          </li>
        );
      })}
      {children}
    </ul>
  );
}
