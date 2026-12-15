import { useState, type FormEvent } from 'react';
import { Link } from 'react-router';
import { Banner, Button, Checkbox, TextField } from '@moveguard/ui';
import { PRIVACY_URL, TERMS_URL } from '../../config';
import { useAuth } from '../../services/auth';
import { userMessage } from '../../services/data/userMessage';
import { emailError, newPasswordError, passwordStrength, STRENGTH_HINT } from './authForms';

/** Cloud mode sign-up with explicit, unchecked-by-default consent. Not reachable in device-only mode. */
export default function SignUpPage() {
  const auth = useAuth();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [consent, setConsent] = useState(false);
  const [errors, setErrors] = useState<{ email?: string; password?: string; consent?: string }>({});
  const [failure, setFailure] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const strength = password ? passwordStrength(password) : null;

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (busy) return;
    const next = {
      email: emailError(email) ?? undefined,
      password: newPasswordError(password) ?? undefined,
      consent: consent ? undefined : 'Please accept the Terms and Privacy Policy to create an account.',
    };
    setErrors(next);
    if (next.email || next.password || next.consent) return;
    setBusy(true);
    setFailure(null);
    try {
      // On success the session changes and the route guard opens onboarding.
      await auth.signUp(email, password);
    } catch (err) {
      setFailure(userMessage(err));
      setBusy(false);
    }
  };

  return (
    <div className="app-authcard">
      <h1 className="mg-display-m">Create your account</h1>
      <p className="mg-body-l mg-muted">MoveGuard is a movement screening tool, not a medical diagnosis.</p>
      {failure && (
        <Banner tone="attention" title="Could not create the account" live>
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
          autoComplete="new-password"
          value={password}
          hint={strength ? STRENGTH_HINT[strength] : STRENGTH_HINT.too_short}
          error={errors.password}
          onChange={(e) => setPassword(e.target.value)}
          required
        />
        <Checkbox
          checked={consent}
          onChange={(e) => setConsent(e.target.checked)}
          error={errors.consent}
          label={
            <>
              I accept the{' '}
              <a href={TERMS_URL} target="_blank" rel="noopener noreferrer">
                Terms
              </a>{' '}
              and the{' '}
              <a href={PRIVACY_URL} target="_blank" rel="noopener noreferrer">
                Privacy Policy
              </a>
              , and understand that MoveGuard screens movement and does not diagnose injuries.
            </>
          }
        />
        <Button type="submit" fullWidth loading={busy} loadingText="Creating your account">
          Create account
        </Button>
      </form>
      <p className="app-authcard__links">
        <span>
          Already have an account? <Link to="/sign-in">Sign in</Link>
        </span>
      </p>
    </div>
  );
}
