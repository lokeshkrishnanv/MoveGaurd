import { useState, type FormEvent } from 'react';
import { Link } from 'react-router';
import { Banner, Button, TextField } from '@moveguard/ui';
import { AuthError, useAuth } from '../../services/auth';
import { userMessage } from '../../services/data/userMessage';
import { emailError } from './authForms';

const SENT_MESSAGE =
  'If an account exists for that email, a reset link is on its way. Check your inbox and spam folder.';

/** Cloud mode password reset. Shows the same message whether or not the account exists. */
export default function ResetPasswordPage() {
  const auth = useAuth();
  const [email, setEmail] = useState(auth.user?.email ?? '');
  const [error, setError] = useState<string | undefined>();
  const [failure, setFailure] = useState<string | null>(null);
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (busy) return;
    const issue = emailError(email) ?? undefined;
    setError(issue);
    if (issue) return;
    setBusy(true);
    setFailure(null);
    try {
      await auth.sendPasswordReset(email);
      setSent(true);
    } catch (err) {
      // Only connection or rate problems are reported; "no such account" is never revealed.
      if (err instanceof AuthError && (err.code === 'network' || err.code === 'too_many_requests' || err.code === 'invalid_email')) {
        setFailure(userMessage(err));
      } else {
        setSent(true);
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="app-authcard">
      <h1 className="mg-display-m">Reset your password</h1>
      {sent ? (
        <>
          <Banner tone="success" title="Check your email" live>
            {SENT_MESSAGE}
          </Banner>
          <p className="app-authcard__links">
            <Link to="/sign-in">Back to sign in</Link>
          </p>
        </>
      ) : (
        <>
          <p className="mg-body-l mg-muted">Enter your account email and we will send you a link to choose a new password.</p>
          {failure && (
            <Banner tone="attention" title="Could not send the link" live>
              {failure}
            </Banner>
          )}
          <form className="app-authform" onSubmit={(e) => void submit(e)} noValidate>
            <TextField
              label="Email"
              type="email"
              autoComplete="email"
              value={email}
              error={error}
              onChange={(e) => setEmail(e.target.value)}
              required
            />
            <Button type="submit" fullWidth loading={busy} loadingText="Sending">
              Send reset link
            </Button>
          </form>
          <p className="app-authcard__links">
            <Link to="/sign-in">Back to sign in</Link>
          </p>
        </>
      )}
    </div>
  );
}
