import { ErrorBoundary } from '@moveguard/ui';
import Hero from '../hero/Hero';
import TransformSection from '../transform/TransformSection';
import { Why } from '../sections/Why';
import { Capabilities } from '../sections/Capabilities';
import { Demo } from '../sections/Demo';
import { HowItWorks } from '../sections/HowItWorks';
import { PrivacySection } from '../sections/PrivacySection';
import { About } from '../sections/About';
import { FinalCta } from '../sections/FinalCta';
import { Faq } from '../sections/Faq';
import { HeroFallback, SectionFallback } from '../sections/HeroFallback';
import { SITE_DESCRIPTION } from '../config';
import { usePageMeta } from '../lib/meta';
import { useHashScroll } from '../lib/scroll';

export default function HomePage() {
  usePageMeta({ title: 'MoveGuard | Understand how you move', description: SITE_DESCRIPTION, path: '/' });
  useHashScroll();
  return (
    <>
      <ErrorBoundary fallback={() => <HeroFallback />}>
        <Hero />
      </ErrorBoundary>
      <ErrorBoundary fallback={() => <SectionFallback id="movement-analysis" title="Movement analysis" />}>
        <TransformSection />
      </ErrorBoundary>
      <Why />
      <Capabilities />
      <Demo />
      <HowItWorks />
      <PrivacySection />
      <About />
      <FinalCta />
      <Faq />
    </>
  );
}
