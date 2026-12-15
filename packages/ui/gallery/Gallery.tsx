/**
 * Development-only gallery of every @moveguard/ui primitive, in whichever theme is active (toggle at the top or
 * ?theme=light|dark). ?section=<id> renders a single section for focused screenshots.
 */
import type { ReactNode } from 'react';
import { BackToTop, Logo, OfflineIndicator, ScrollProgress, SkipLink, ToastProvider } from '../src/components/index';
import { CookieConsent } from '../src/consent/index';
import { ThemeToggle } from '../src/theme/index';
import { SECTIONS } from './sections';

const params = new URLSearchParams(window.location.search);
const requested = params.get('view') === 'toggle' ? 'theme' : params.get('section');
const visible = SECTIONS.filter((s) => !requested || requested === 'all' || s.id === requested);

export function GallerySection({ id, title, note, children }: { id: string; title: string; note?: ReactNode; children: ReactNode }) {
  return (
    <section id={id} className="gallery-section" aria-labelledby={`${id}-title`}>
      <div className="gallery-section__head">
        <h2 id={`${id}-title`}>{title}</h2>
        {note && <p className="gallery-note">{note}</p>}
      </div>
      {children}
    </section>
  );
}

export function Gallery() {
  return (
    <ToastProvider>
      <SkipLink />
      <ScrollProgress />
      <div className="gallery">
        <header className="gallery-bar">
          <div className="gallery-bar__brand">
            <Logo variant="lockup" size={28} />
            <span className="mg-eyebrow gallery-bar__tag">UI gallery · development only</span>
          </div>
          <ThemeToggle />
        </header>
        <nav className="gallery-nav" aria-label="Gallery sections">
          <ul>
            {SECTIONS.map((s) => (
              <li key={s.id}>
                <a href={`?section=${s.id}`} aria-current={requested === s.id ? 'page' : undefined}>
                  {s.title}
                </a>
              </li>
            ))}
            <li>
              <a href="?section=all" aria-current={!requested || requested === 'all' ? 'page' : undefined}>
                Everything
              </a>
            </li>
          </ul>
        </nav>
        <main id="main">
          {visible.map(({ id, title, note, Content }) => (
            <GallerySection key={id} id={id} title={title} note={note}>
              <Content />
            </GallerySection>
          ))}
        </main>
      </div>
      <BackToTop focusTargetId="main" />
      <OfflineIndicator />
      <CookieConsent privacyHref="?section=consent" />
    </ToastProvider>
  );
}
