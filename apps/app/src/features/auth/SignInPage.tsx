import { useState, type FormEvent } from 'react';
import { Link, useLocation, useNavigate } from 'react-router';
import { Banner, Button, TextField } from '@moveguard/ui';
import { safeReturnPath, useAuth } from '../../services/auth';
import { wasDeviceDataDeleted } from '../../services/data/deviceData';
import { userMessage } from '../../services/data/userMessage';
import { emailError } from './authForms';

/** Cloud mode sign-in (email + password). Not reachable in device-only mode. */
export default function SignInPage() {
  const auth = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [errors, setErrors] = useState<{ email?: string; password?: string }>({});
  const [failure, setFailure] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [deleted] = useState(wasDeviceDataDeleted);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (busy) return;
    const next = { email: emailError(email) ?? undefined, password: password ? undefined : 'Enter your password.' };
    setErrors(next);
    if (next.email || next.password) return;
    setBusy(true);
    setFailure(null);
    try {
      await auth.signIn(email, password);
      navigate(safeReturnPath((location.state as { from?: unknown } | null)?.from) ?? '/', { replace: true });
    } catch (err) {
      setFailure(userMessage(err));
      setBusy(false);
    }
  };

  return (
    <div className="app-authcard">
      <h1 className="mg-display-m">Sign in</h1>
      <p className="mg-body-l mg-muted">Welcome back to MoveGuard.</p>
      {deleted && (
        <Banner tone="success" title="Account deleted">
          Your MoveGuard account and its data were deleted.
        </Banner>
      )}
      {failure && (
        <Banner tone="attention" title="Could not sign in" live>
          {failure}
        </Banner>
      )}
      <form className="app-authform" onSubmit={(e) => void submit(e)} noValidate>
        <TextField
          label="Email"
          type="email"
          autoComplete="email"
          value={email}
          error={errors.email}
          onChange={(e) => setEmail(e.target.value)}
          required
        />
        <TextField
          label="Password"
          type="password"
          autoComplete="current-password"
          value={password}
          error={errors.password}
          onChange={(e) => setPassword(e.target.value)}
          required
        />
        <Button type="submit" fullWidth loading={busy} loadingText="Signing in">
          Sign in
        </Button>
      </form>
      <p className="app-authcard__links">
        <Link to="/reset-password">Forgot your password?</Link>
        <span>
          New to MoveGuard? <Link to="/sign-up">Create an account</Link>
        </span>
      </p>
    </div>
  );
}
