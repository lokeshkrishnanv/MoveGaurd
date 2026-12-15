/**
 * Base for MoveGuard's original icon set: 24 px grid, 1.5 px stroke, square caps, mitred joins, currentColor.
 * Decorative by default (aria-hidden). Pass `title` to give the icon an accessible name (role="img").
 */
import { useId, type ReactNode, type Ref, type SVGProps } from 'react';
import './icons.css';

export interface IconProps extends Omit<SVGProps<SVGSVGElement>, 'children' | 'ref'> {
  /** Accessible name. Without it the icon is hidden from assistive technology. */
  title?: string;
  /** Width and height (px number or CSS length). Default 24. */
  size?: number | string;
  ref?: Ref<SVGSVGElement>;
}

export type IconComponent = ((props: IconProps) => ReactNode) & { displayName?: string; iconName: string };

function IconBase({ title, size = 24, className, iconName, body, ...rest }: IconProps & { iconName: string; body: ReactNode }) {
  const titleId = `${useId().replace(/[^a-zA-Z0-9_-]/g, '')}-title`;
  const a11y = title ? { role: 'img', 'aria-labelledby': titleId } : { 'aria-hidden': true as const };
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 24 24"
      width={size}
      height={size}
      fill="none"
      stroke="currentColor"
      strokeWidth={1.5}
      strokeLinecap="square"
      strokeLinejoin="miter"
      focusable="false"
      className={className ? `mg-icon ${className}` : 'mg-icon'}
      data-icon={iconName}
      {...a11y}
      {...rest}
    >
      {title && <title id={titleId}>{title}</title>}
      {body}
    </svg>
  );
}

/** Builds a named icon component from its SVG body (paths drawn on the 24 px grid). */
export function createIcon(iconName: string, displayName: string, body: ReactNode): IconComponent {
  const Icon = ((props: IconProps) => <IconBase {...props} iconName={iconName} body={body} />) as IconComponent;
  Icon.displayName = displayName;
  Icon.iconName = iconName;
  return Icon;
}
