import type { ReactNode } from 'react';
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
import { SECTIONS } from '../sections/content';
import { PAGE_META } from '../pageMeta';
import { usePageMeta } from '../lib/meta';
import { useHashScroll } from '../lib/scroll';

const SECTION_FAILED = 'This section could not be displayed. The rest of the page works as usual; reloading the page may help.';

/** Each home-page section in its own boundary, so one failing section cannot replace the whole page. */
function Guarded({ id, title, children }: { id: string; title: string; children: ReactNode }) {
  return <ErrorBoundary fallback={() => <SectionFallback id={id} title={title} text={SECTION_FAILED} />}>{children}</ErrorBoundary>;
}

export default function HomePage() {
  usePageMeta(PAGE_META.home);
  useHashScroll();
  return (
    <>
      <ErrorBoundary fallback={() => <HeroFallback />}>
        <Hero />
      </ErrorBoundary>
      <ErrorBoundary fallback={() => <SectionFallback id="movement-analysis" title="Movement analysis" />}>
        <TransformSection />
      </ErrorBoundary>
      <Guarded id={SECTIONS.why.id} title={SECTIONS.why.eyebrow}>
        <Why />
      </Guarded>
      <Guarded id={SECTIONS.features.id} title={SECTIONS.features.eyebrow}>
        <Capabilities />
      </Guarded>
      <Guarded id={SECTIONS.demo.id} title={SECTIONS.demo.eyebrow}>
        <Demo />
      </Guarded>
      <Guarded id={SECTIONS.how.id} title={SECTIONS.how.eyebrow}>
        <HowItWorks />
      </Guarded>
      <Guarded id={SECTIONS.privacy.id} title={SECTIONS.privacy.eyebrow}>
        <PrivacySection />
      </Guarded>
      <Guarded id={SECTIONS.about.id} title={SECTIONS.about.eyebrow}>
        <About />
      </Guarded>
      <Guarded id="get-started" title="Get started">
        <FinalCta />
      </Guarded>
      <Guarded id={SECTIONS.faq.id} title={SECTIONS.faq.eyebrow}>
        <Faq />
      </Guarded>
    </>
  );
}
