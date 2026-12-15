import { Link, useLocation } from 'react-router';
import { ButtonLink } from '../../components/ButtonLink';
import { PageMessage } from '../../components/PageMessage';

/** 404 with helpful ways back in. */
export default function NotFoundPage() {
  const { pathname } = useLocation();
  return (
    <div className="app-notfound">
      <PageMessage eyebrow="Error 404" title="We could not find that page" actions={<ButtonLink to="/">Go to MoveGuard</ButtonLink>}>
        <p>
          There is nothing at <code className="mg-data app-notfound__path">{pathname}</code>. The address may be mistyped, or the
          page may have moved.
        </p>
      </PageMessage>
      <nav aria-label="Helpful links" className="app-notfound__links">
        <h2 className="mg-label">You might be looking for</h2>
        <ul>
          <li>
            <Link to="/dashboard">Your dashboard</Link>
          </li>
          <li>
            <Link to="/assess">Start an assessment</Link>
          </li>
          <li>
            <Link to="/routine">Your routine</Link>
          </li>
          <li>
            <Link to="/settings">Settings</Link>
          </li>
        </ul>
      </nav>
    </div>
  );
}
