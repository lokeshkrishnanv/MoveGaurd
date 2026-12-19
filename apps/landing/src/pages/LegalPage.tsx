/** Shared layout for the privacy policy and the terms: title, last updated, editor's note, contents, print. */
import { Link } from 'react-router';
import { formatLegalDate, SUPPORT_EMAIL } from '../config';
import { usePageMeta, type PageMeta } from '../lib/meta';
import { useHashScroll } from '../lib/scroll';
import type { LegalSection } from './legalContent';

export interface LegalPageProps {
  /** Visible page heading */
  title: string;
  /** Document title, description and path (PAGE_META in pageMeta.ts) */
  meta: PageMeta;
  /** ISO date (yyyy-mm-dd) of the last content change, from LEGAL_UPDATED in config.ts */
  updated: string;
  intro: string;
  sections: readonly LegalSection[];
  related: { label: string; to: string };
}

export function LegalPage({ title, meta, updated, intro, sections, related }: LegalPageProps) {
  usePageMeta(meta);
  useHashScroll();
  return (
    <article className="lp-legal" aria-labelledby="legal-title">
      <div className="lp-container lp-legal__grid">
        <header className="lp-legal__head">
          <p className="mg-eyebrow lp-eyebrow">Legal</p>
          <h1 id="legal-title" className="lp-legal__title">
            {title}
          </h1>
          <p className="lp-legal__updated mg-data">
            Last updated: <time dateTime={updated}>{formatLegalDate(updated)}</time>
          </p>
          <p className="lp-body-l lp-legal__intro">{intro}</p>
          <div className="lp-legal__note" role="note">
            <strong>Editor’s note.</strong> Before public launch, the operating entity’s legal name and contact details must be completed and this
            document must be reviewed by legal counsel.
          </div>
          <div className="lp-legal__tools mg-no-print">
            <button type="button" className="lp-legal__print" onClick={() => window.print()}>
              Print this page
            </button>
            <Link to={related.to}>{related.label}</Link>
          </div>
        </header>

        <nav className="lp-legal__toc" aria-label="Contents">
          <h2 className="lp-legal__toc-title mg-eyebrow">Contents</h2>
          <ol>
            {sections.map((s) => (
              <li key={s.id}>
                <a href={`#${s.id}`}>{s.title}</a>
              </li>
            ))}
          </ol>
        </nav>

        <div className="lp-legal__body">
          {sections.map((s, i) => (
            <section key={s.id} id={s.id} className="lp-legal__section" aria-labelledby={`${s.id}-h`}>
              <h2 id={`${s.id}-h`} className="lp-legal__h2">
                <span className="lp-legal__num mg-data" aria-hidden="true">
                  {String(i + 1).padStart(2, '0')}
                </span>
                {s.title}
              </h2>
              {s.blocks.map((b, j) =>
                b.kind === 'p' ? (
                  <p key={j}>{b.text}</p>
                ) : (
                  <ul key={j}>
                    {b.items.map((item) => (
                      <li key={item.slice(0, 32)}>{item}</li>
                    ))}
                  </ul>
                ),
              )}
              {s.id === 'contact' && SUPPORT_EMAIL && (
                <p>
                  Support: <a href={`mailto:${SUPPORT_EMAIL}`}>{SUPPORT_EMAIL}</a>
                </p>
              )}
            </section>
          ))}
        </div>
      </div>
    </article>
  );
}
