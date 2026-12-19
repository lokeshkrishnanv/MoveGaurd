import { Link, useLocation } from 'react-router';
import { usePageMeta } from '../lib/meta';
import { PAGE_META } from '../pageMeta';
import { AppTextLink } from '../sections/AppLinkButton';

export default function NotFoundPage() {
  const location = useLocation();
  usePageMeta({ ...PAGE_META.notFound, path: location.pathname });
  return (
    <section className="lp-notfound" aria-labelledby="nf-title">
      <div className="lp-container lp-notfound__inner">
        <p className="lp-notfound__code mg-data" aria-hidden="true">
          404
        </p>
        <div>
          <h1 id="nf-title" className="lp-notfound__title">
            This page does not exist.
          </h1>
          <p className="lp-body-l">
            The address <code className="lp-notfound__path">{location.pathname}</code> does not match any page on this site. It may have moved, or
            the link may contain a typo.
          </p>
          <ul className="lp-notfound__links">
            <li>
              <Link to="/">Go to the home page</Link>
            </li>
            <li>
              <AppTextLink path="/">Open the app</AppTextLink>
            </li>
            <li>
              <Link to="/#faq">Read the FAQ</Link>
            </li>
          </ul>
        </div>
      </div>
    </section>
  );
}
