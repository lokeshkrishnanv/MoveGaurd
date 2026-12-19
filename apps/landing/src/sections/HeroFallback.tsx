/** Shown only if a 3D section fails to render (for example, WebGL is unavailable): the page stays usable. */
import { AppLinkButton } from './AppLinkButton';
import { SectionLink } from './SectionLink';

export function HeroFallback() {
  return (
    <section id="home" className="lp-hero-fallback" aria-labelledby="hero-fallback-title">
      <div className="lp-container">
        <p className="mg-eyebrow lp-eyebrow">Camera-based movement screening</p>
        <h1 id="hero-fallback-title" className="lp-hero-fallback__title">
          Move better. Understand your movement.
        </h1>
        <p className="lp-body-l lp-hero-fallback__text">
          Understand how your body moves, identify potential movement risks and build better movement habits with intelligent, camera-based
          analysis.
        </p>
        <div className="lp-hero-fallback__actions">
          <AppLinkButton size="lg">Explore MoveGuard</AppLinkButton>
          <SectionLink to="how-it-works" className="lp-hero-fallback__link">
            See how it works
          </SectionLink>
        </div>
      </div>
    </section>
  );
}

const ILLUSTRATION_FAILED = 'This interactive illustration could not be displayed in this browser. The rest of the page works as usual.';

/** Stands in for a section that failed to render; keeps its id so links to it still land. */
export function SectionFallback({ id, title, text = ILLUSTRATION_FAILED }: { id: string; title: string; text?: string }) {
  return (
    <section id={id} className="lp-section lp-section-fallback" aria-label={title}>
      <div className="lp-container">
        <p className="lp-body-l">{text}</p>
      </div>
    </section>
  );
}
