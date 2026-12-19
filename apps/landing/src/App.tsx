/**
 * Landing-site shell: skip link, header, routes (/, /privacy, /terms, *), footer and site-wide features
 * (search, cookie consent, back to top, scroll progress, offline indicator, first-load screen).
 * Every piece of chrome sits in its own error boundary, so one failing widget cannot blank the page.
 */
import { useCallback, useEffect, useState } from 'react';
import { Route, Routes, useLocation } from 'react-router';
import { BackToTop, CookieConsent, ErrorBoundary, OfflineIndicator, ScrollProgress, SkipLink } from '@moveguard/ui';
import HomePage from './pages/HomePage';
import PrivacyPage from './pages/PrivacyPage';
import TermsPage from './pages/TermsPage';
import NotFoundPage from './pages/NotFoundPage';
import { Nav } from './sections/Nav';
import { Footer } from './sections/Footer';
import { FirstLoadScreen, FloatingContact } from './sections/SiteChrome';
import { SearchDialog } from './search/SearchDialog';
import { FooterFallback, HeaderFallback, Isolated } from './sections/ChromeFallbacks';
import { startAttribution } from './lib/attribution';

/** The query string the visitor landed with (attribution is captured from it only after consent). */
const LANDING_SEARCH = typeof window !== 'undefined' ? window.location.search : '';
const STARTED_ON_HOME = typeof window !== 'undefined' ? window.location.pathname === '/' : false;

export default function App() {
  const location = useLocation();
  const [searchOpen, setSearchOpen] = useState(false);
  const openSearch = useCallback(() => setSearchOpen(true), []);
  const closeSearch = useCallback(() => setSearchOpen(false), []);

  useEffect(() => startAttribution(LANDING_SEARCH), []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && !e.altKey && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setSearchOpen(true);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  return (
    <>
      <SkipLink href="#main">Skip to content</SkipLink>
      <Isolated>
        <ScrollProgress />
      </Isolated>
      <Isolated fallback={<HeaderFallback />}>
        <Nav onOpenSearch={openSearch} />
      </Isolated>
      <main id="main" tabIndex={-1}>
        <ErrorBoundary resetKeys={[location.pathname]} title="This page could not be displayed" body="Reload the page, or go back to the home page.">
          <Routes>
            <Route path="/" element={<HomePage />} />
            <Route path="/privacy" element={<PrivacyPage />} />
            <Route path="/terms" element={<TermsPage />} />
            <Route path="*" element={<NotFoundPage />} />
          </Routes>
        </ErrorBoundary>
      </main>
      <Isolated fallback={<FooterFallback />}>
        <Footer />
      </Isolated>
      <Isolated>
        <BackToTop focusTargetId="main" hideOver=".tf--pinned" />
      </Isolated>
      <Isolated>
        <OfflineIndicator offlineMessage="You are offline. This page stays readable; opening the app needs a connection." />
      </Isolated>
      <Isolated>
        <FloatingContact />
      </Isolated>
      <Isolated>
        <CookieConsent privacyHref="/privacy" />
      </Isolated>
      <Isolated>
        <SearchDialog open={searchOpen} onClose={closeSearch} />
      </Isolated>
      {STARTED_ON_HOME && (
        <Isolated>
          <FirstLoadScreen />
        </Isolated>
      )}
    </>
  );
}
