/** Site footer: brand, navigation, product and legal links, cookie preferences, optional contact. */
import { Link } from 'react-router';
import { Logo, openConsentPreferences } from '@moveguard/ui';
import { SUPPORT_EMAIL } from '../config';
import { AppTextLink } from './AppLinkButton';
import { SectionLink } from './SectionLink';
import { NAV_ITEMS } from './siteNav';
import { SCREENING_STATEMENT } from './content';

export function Footer() {
  return (
    <footer className="lp-footer">
      <div className="lp-container lp-footer__grid">
        <div className="lp-footer__brand">
          <Link to="/" aria-label="MoveGuard home" className="lp-footer__logo">
            <Logo variant="lockup" size={30} decorative />
          </Link>
          <p>Camera-based movement screening for jumping, squatting and running, with plain-language explanations and corrective routines.</p>
        </div>
        <nav className="lp-footer__col" aria-label="Footer: site">
          <h2 className="lp-footer__title">Site</h2>
          <ul>
            {NAV_ITEMS.map((item) => (
              <li key={item.id}>
                <SectionLink to={item.id}>{item.label}</SectionLink>
              </li>
            ))}
          </ul>
        </nav>
        <nav className="lp-footer__col" aria-label="Footer: product">
          <h2 className="lp-footer__title">Product</h2>
          <ul>
            <li>
              <AppTextLink path="/">Open the app</AppTextLink>
            </li>
            <li>
              <AppTextLink path="/assess">Assessments</AppTextLink>
            </li>
          </ul>
        </nav>
        <nav className="lp-footer__col" aria-label="Footer: legal">
          <h2 className="lp-footer__title">Legal</h2>
          <ul>
            <li>
              <Link to="/privacy">Privacy policy</Link>
            </li>
            <li>
              <Link to="/terms">Terms of service</Link>
            </li>
            <li>
              <button type="button" className="lp-footer__button" onClick={() => openConsentPreferences()}>
                Cookie preferences
              </button>
            </li>
          </ul>
        </nav>
        {SUPPORT_EMAIL && (
          <div className="lp-footer__col">
            <h2 className="lp-footer__title">Contact</h2>
            <p>
              <a href={`mailto:${SUPPORT_EMAIL}`}>{SUPPORT_EMAIL}</a>
            </p>
          </div>
        )}
      </div>
      <div className="lp-container lp-footer__base">
        <p>{SCREENING_STATEMENT}</p>
        <p>© 2026 MoveGuard</p>
      </div>
    </footer>
  );
}
