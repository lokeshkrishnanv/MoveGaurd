/**
 * App root (owned by the app-foundation agent): providers, global error boundary, router with layouts and guards.
 * Pages are lazy-loaded chunks; their file paths and default exports are the contract with the feature agents.
 */
import { lazy } from 'react';
import { Route, Routes } from 'react-router';
import { Button, CopyButton, ErrorBoundary, ErrorState, ToastProvider, type ErrorBoundaryFallbackProps } from '@moveguard/ui';
import AppShell from './components/layout/AppShell';
import AuthLayout from './components/layout/AuthLayout';
import CaptureLayout from './components/layout/CaptureLayout';
import FocusLayout from './components/layout/FocusLayout';
import MinimalLayout from './components/layout/MinimalLayout';
import { errorDetailsText } from './components/layout/RouteBoundary';
import { Guard, type Decide } from './components/routing/Guard';
import { APP_MODE } from './config';
import SetupRequiredPage from './features/system/SetupRequiredPage';
import { AuthProvider, decideAuthRoute, decideClinician, decideConsent, decideOnboarding, decideProtected, decideRoot } from './services/auth';
import { RepositoryProvider } from './services/data';

const WelcomeLocalPage = lazy(() => import('./features/auth/WelcomeLocalPage'));
const SignInPage = lazy(() => import('./features/auth/SignInPage'));
const SignUpPage = lazy(() => import('./features/auth/SignUpPage'));
const ResetPasswordPage = lazy(() => import('./features/auth/ResetPasswordPage'));
const OnboardingPage = lazy(() => import('./features/onboarding/OnboardingPage'));
const ConsentPage = lazy(() => import('./features/auth/ConsentPage'));
const DashboardPage = lazy(() => import('./features/dashboard/DashboardPage'));
const SelectAssessmentPage = lazy(() => import('./features/assessment/SelectAssessmentPage'));
const RecoverSessionPage = lazy(() => import('./features/assessment/RecoverSessionPage'));
const ProcessingPage = lazy(() => import('./features/assessment/ProcessingPage'));
const ProtocolPage = lazy(() => import('./features/assessment/ProtocolPage'));
const CapturePage = lazy(() => import('./features/assessment/CapturePage'));
const ResultsPage = lazy(() => import('./features/assessment/ResultsPage'));
const RoutinePage = lazy(() => import('./features/exercises/RoutinePage'));
const RoutinePlayerPage = lazy(() => import('./features/exercises/RoutinePlayerPage'));
const LibraryPage = lazy(() => import('./features/exercises/LibraryPage'));
const ExerciseDetailPage = lazy(() => import('./features/exercises/ExerciseDetailPage'));
const ProgressPage = lazy(() => import('./features/progress/ProgressPage'));
const PassportPage = lazy(() => import('./features/passport/PassportPage'));
const PassportReportPage = lazy(() => import('./features/passport/PassportReportPage'));
const ClaimSharedPage = lazy(() => import('./features/clinician/ClaimSharedPage'));
const ClinicianDashboardPage = lazy(() => import('./features/clinician/ClinicianDashboardPage'));
const ClinicianAthletePage = lazy(() => import('./features/clinician/ClinicianAthletePage'));
const ClinicianAssessmentPage = lazy(() => import('./features/clinician/ClinicianAssessmentPage'));
const SettingsPage = lazy(() => import('./features/settings/SettingsPage'));
const NotFoundPage = lazy(() => import('./features/system/NotFoundPage'));
// Developer simulation (app-results, QA only). Vite replaces the env expression at build time, so builds without
// VITE_DEV_TOOLS=true drop both this chunk and its route.
const SimulateSessionPage =
  import.meta.env.VITE_DEV_TOOLS === 'true' ? lazy(() => import('./features/assessment/dev/SimulateSessionPage')) : null;

const signedIn: Decide = (s) => decideProtected(s, { requireOnboarded: false });
const onboarded: Decide = (s) => decideProtected(s, { requireOnboarded: true });
const cloudOnly: Decide = (s) => decideProtected(s, { requireOnboarded: true, cloudOnly: true });
const welcomeRoute: Decide = (s) => decideAuthRoute(s, 'welcome');
const signInRoute: Decide = (s) => decideAuthRoute(s, 'sign-in');
const signUpRoute: Decide = (s) => decideAuthRoute(s, 'sign-up');
const resetRoute: Decide = (s) => decideAuthRoute(s, 'reset-password');

export function AppRoutes() {
  return (
    <Routes>
      <Route index element={<Guard decide={decideRoot} />} />

      <Route element={<AuthLayout />}>
        <Route path="welcome" element={<Guard decide={welcomeRoute}><WelcomeLocalPage /></Guard>} />
        <Route path="sign-in" element={<Guard decide={signInRoute}><SignInPage /></Guard>} />
        <Route path="sign-up" element={<Guard decide={signUpRoute}><SignUpPage /></Guard>} />
        <Route path="reset-password" element={<Guard decide={resetRoute}><ResetPasswordPage /></Guard>} />
      </Route>

      <Route element={<Guard decide={decideOnboarding} />}>
        <Route element={<FocusLayout />}>
          <Route path="onboarding" element={<OnboardingPage />} />
        </Route>
      </Route>

      {/* Updated Terms or Privacy Policy: asked again once, before the onboarded pages (Settings stays open). */}
      <Route element={<Guard decide={decideConsent} />}>
        <Route element={<FocusLayout />}>
          <Route path="consent" element={<ConsentPage />} />
        </Route>
      </Route>

      <Route element={<Guard decide={signedIn} />}>
        <Route element={<AppShell />}>
          <Route path="settings" element={<SettingsPage />} />
          <Route element={<Guard decide={onboarded} />}>
            <Route path="dashboard" element={<DashboardPage />} />
            <Route path="assess" element={<SelectAssessmentPage />} />
            <Route path="assess/recover" element={<RecoverSessionPage />} />
            <Route path="assess/:type" element={<ProtocolPage />} />
            <Route path="results/:assessmentId" element={<ResultsPage />} />
            <Route path="routine" element={<RoutinePage />} />
            <Route path="exercises" element={<LibraryPage />} />
            <Route path="exercises/:exerciseId" element={<ExerciseDetailPage />} />
            <Route path="progress" element={<ProgressPage />} />
            <Route path="passport" element={<PassportPage />} />
            <Route path="shared" element={<Guard decide={cloudOnly}><ClaimSharedPage /></Guard>} />
            <Route path="clinician" element={<Guard decide={decideClinician}><ClinicianDashboardPage /></Guard>} />
            <Route path="clinician/athletes/:grantId" element={<Guard decide={decideClinician}><ClinicianAthletePage /></Guard>} />
            <Route path="clinician/athletes/:grantId/assessments/:assessmentId" element={<Guard decide={decideClinician}><ClinicianAssessmentPage /></Guard>} />
            {SimulateSessionPage && <Route path="dev/simulate" element={<SimulateSessionPage />} />}
          </Route>
        </Route>

        <Route element={<Guard decide={onboarded} />}>
          <Route element={<FocusLayout />}>
            <Route path="assess/session/:clientSessionId/processing" element={<ProcessingPage />} />
          </Route>
          <Route element={<FocusLayout exitTo="/routine" exitLabel="Exit routine" />}>
            <Route path="routine/play" element={<RoutinePlayerPage />} />
          </Route>
          <Route element={<CaptureLayout />}>
            <Route path="assess/:type/capture" element={<CapturePage />} />
          </Route>
          <Route element={<MinimalLayout print />}>
            <Route path="passport/report" element={<PassportReportPage />} />
          </Route>
        </Route>
      </Route>

      <Route element={<MinimalLayout />}>
        <Route path="*" element={<NotFoundPage />} />
      </Route>
    </Routes>
  );
}

function reload() {
  window.location.reload();
}

/** Last-resort fallback outside the route boundaries. "Copy error details" copies the error message only. */
export function AppErrorFallback({ error, reset }: ErrorBoundaryFallbackProps) {
  const details = errorDetailsText(error);
  return (
    <main id="main" className="app-fatal">
      <ErrorState
        title="MoveGuard stopped working"
        body={<p>Your saved data is safe. Reload the app to continue.</p>}
        onRetry={reload}
        retryLabel="Reload the app"
        secondaryAction={
          <>
            <Button variant="secondary" onClick={reset}>
              Try again without reloading
            </Button>
            <CopyButton text={details} label="Copy error details" size="md" />
          </>
        }
        details={details}
      />
    </main>
  );
}

export default function App() {
  if (APP_MODE === 'unconfigured') return <SetupRequiredPage />;
  return (
    <ErrorBoundary fallback={(props) => <AppErrorFallback {...props} />}>
      <RepositoryProvider>
        <AuthProvider>
          <ToastProvider>
            <AppRoutes />
          </ToastProvider>
        </AuthProvider>
      </RepositoryProvider>
    </ErrorBoundary>
  );
}
