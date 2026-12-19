/**
 * Privacy policy, terms and not-found page of the build-time static page, with the markup, classes and copy of
 * pages/LegalPage.tsx (legal text from pages/legalContent.ts, dates from config.ts) and pages/NotFoundPage.tsx.
 * Server-safe: no router, no browser APIs.
 */
import { formatLegalDate, LEGAL_UPDATED, SUPPORT_EMAIL, appLink } from '../config';
import { PRIVACY_SECTIONS, TERMS_SECTIONS, type LegalSection } from '../pages/legalContent';

export interface ShellLegalPage {
  title: string;
  /** ISO date of the last content change (LEGAL_UPDATED). */
  updated: string;
  intro: string;
  sections: readonly LegalSection[];
  related: { label: string; to: string };
}

/** The props PrivacyPage.tsx and TermsPage.tsx give LegalPage (kept equal by parity.test.tsx). */
export const LEGAL_PAGES: Record<'privacy' | 'terms', ShellLegalPage> = {
  privacy: {
    title: 'Privacy policy',
    updated: LEGAL_UPDATED.privacy,
    intro:
      'This policy explains what MoveGuard processes, where it is stored and the choices you have. In short: camera video never leaves your device, and the hosted version keeps your profile, assessments and routines in your browser. The optional AI coach sends a summary of one result to Google Gemini, and its answer to ElevenLabs, only when you ask it to.',
    sections: PRIVACY_SECTIONS,
    related: { label: 'Read the terms of service', to: '/terms' },
  },
  terms: {
    title: 'Terms of service',
    updated: LEGAL_UPDATED.terms,
    intro:
      'These terms set out how you may use MoveGuard and what you can expect from it. Please read the health and safety section before your first assessment.',
    sections: TERMS_SECTIONS,
    related: { label: 'Read the privacy policy', to: '/privacy' },
  },
};

/** LegalPage's markup. The print button needs JavaScript, so it stays inert until React takes over. */
export function ShellLegal({ page }: { page: ShellLegalPage }) {
  const { title, updated, intro, sections, related } = page;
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
            <button type="button" className="lp-legal__print" inert>
              Print this page
            </button>
            <a href={related.to}>{related.label}</a>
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

/**
 * Copy of NotFoundPage. One sentence differs: the static 404.html is served for every unknown address, so it cannot
 * name the address it was opened at; React shows the address as soon as it takes over.
 */
export const NOT_FOUND_COPY = {
  title: 'This page does not exist.',
  body: 'This address does not match any page on this site. It may have moved, or the link may contain a typo.',
} as const;

export function ShellNotFound() {
  return (
    <section className="lp-notfound" aria-labelledby="nf-title">
      <div className="lp-container lp-notfound__inner">
        <p className="lp-notfound__code mg-data" aria-hidden="true">
          404
        </p>
        <div>
          <h1 id="nf-title" className="lp-notfound__title">
            {NOT_FOUND_COPY.title}
          </h1>
          <p className="lp-body-l">{NOT_FOUND_COPY.body}</p>
          <ul className="lp-notfound__links">
            <li>
              <a href="/">Go to the home page</a>
            </li>
            <li>
              <a href={appLink('/')}>Open the app</a>
            </li>
            <li>
              <a href="/#faq">Read the FAQ</a>
            </li>
          </ul>
        </div>
      </div>
    </section>
  );
}
