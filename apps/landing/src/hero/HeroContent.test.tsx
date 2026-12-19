import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { HERO_COPY, STATEMENTS } from './copy';
import { HeroContent, type HeroContentProps } from './HeroContent';
import { getVariation, HERO_VARIATIONS } from './variations';

const base: HeroContentProps = {
  layer: 'a',
  selected: 'knee-alignment',
  shown: 'knee-alignment',
  objectLabel: 'Anatomical knee joint',
  analysisOn: false,
  objectAvailable: true,
  objectLive: true,
};

const pushButton = () => screen.getByRole('button', { name: HERO_COPY.pushLabel });
const analysisToggle = () => screen.getByRole('button', { name: HERO_COPY.analysisToggle });

/** Both layers as the hero renders them: State B is a visual-only, aria-hidden and inert twin. */
function renderLayers(props: Partial<HeroContentProps> = {}) {
  return render(
    <>
      <div>
        <HeroContent {...base} {...props} layer="a" />
      </div>
      <div aria-hidden="true" inert>
        <HeroContent {...base} {...props} layer="b" />
      </div>
    </>,
  );
}

/** In the accessibility tree: no aria-hidden or inert ancestor (visually hidden text counts). */
const exposed = (el: Element) => !el.closest('[aria-hidden="true"], [inert]');

describe('hero states for assistive technology', () => {
  afterEach(() => cleanup());

  it('exposes both the State A and the State B statements once', () => {
    renderLayers();
    for (const text of [STATEMENTS.a.headline, STATEMENTS.a.text, STATEMENTS.b.label, STATEMENTS.b.headline, STATEMENTS.b.text]) {
      const nodes = screen.getAllByText(text).filter(exposed);
      expect(nodes, text).toHaveLength(1);
    }
  });

  it('keeps one accessible copy of the controls and the selector', () => {
    renderLayers();
    expect(screen.getAllByRole('button', { name: HERO_COPY.analysisToggle })).toHaveLength(1);
    expect(screen.getAllByRole('tablist')).toHaveLength(1);
  });

  it('draws the same figure label on both layers, so the wipe edge never splices two labels', () => {
    for (const shown of ['knee-alignment', 'passport'] as const) {
      const { container } = renderLayers({ shown, selected: shown });
      const labels = [...container.querySelectorAll('.mg-hero__figure')].map((el) => el.textContent);
      expect(labels).toHaveLength(2);
      expect(labels[0]).toBe(labels[1]);
      cleanup();
    }
  });

  it('lays out every caption in the panel (constant height) but exposes only the shown one', () => {
    renderLayers({ shown: 'passport', selected: 'passport' });
    const panel = screen.getByRole('tabpanel');
    expect(panel.querySelectorAll('.mg-hero__caption-item')).toHaveLength(HERO_VARIATIONS.length);
    const exposedHeadlines = HERO_VARIATIONS.filter((v) => screen.queryAllByText(v.headline).some(exposed)).map((v) => v.id);
    expect(exposedHeadlines).toEqual(['passport']);
    expect(screen.getAllByText(getVariation('passport').text).filter(exposed)).toHaveLength(1);
  });

  it('without an object, hides the object label and its text alternative', () => {
    const { container } = renderLayers({ objectAvailable: false, objectLive: false });
    for (const fig of container.querySelectorAll('.mg-hero__figure')) expect(fig.hasAttribute('data-object-unavailable')).toBe(true);
    expect(screen.queryByText(/hanging from a thin line/)).toBeNull();
  });
});

describe('hero object controls', () => {
  afterEach(() => cleanup());

  it('push acts once the 3D object is drawn', () => {
    const onPush = vi.fn();
    const onNudge = vi.fn();
    render(<HeroContent {...base} onPush={onPush} onNudge={onNudge} />);
    expect(pushButton().getAttribute('aria-disabled')).toBeNull();
    fireEvent.click(pushButton());
    fireEvent.keyDown(pushButton(), { key: 'ArrowRight' });
    expect(onPush).toHaveBeenCalledTimes(1);
    expect(onNudge).toHaveBeenCalledWith(1);
  });

  it('while the model loads, push is disabled with the reason, never a silent dead button', () => {
    const onPush = vi.fn();
    const onNudge = vi.fn();
    render(<HeroContent {...base} objectLive={false} onPush={onPush} onNudge={onNudge} />);
    const push = pushButton();
    expect(push.getAttribute('aria-disabled')).toBe('true');
    const described = (push.getAttribute('aria-describedby') ?? '').split(' ').map((id) => document.getElementById(id)?.textContent);
    expect(described).toContain(HERO_COPY.loadingHint);
    fireEvent.click(push);
    fireEvent.keyDown(push, { key: 'ArrowLeft' });
    expect(onPush).not.toHaveBeenCalled();
    expect(onNudge).not.toHaveBeenCalled();
    // The analysis view does not depend on the 3D scene: it stays active.
    const onToggle = vi.fn();
    cleanup();
    render(<HeroContent {...base} objectLive={false} onToggleAnalysis={onToggle} />);
    fireEvent.click(analysisToggle());
    expect(onToggle).toHaveBeenCalledTimes(1);
  });

  it('without WebGL the push control is hidden but the analysis view toggle remains', () => {
    const onToggle = vi.fn();
    render(<HeroContent {...base} objectAvailable={false} objectLive={false} onToggleAnalysis={onToggle} />);
    expect(screen.queryByRole('button', { name: HERO_COPY.pushLabel })).toBeNull();
    fireEvent.click(analysisToggle());
    expect(onToggle).toHaveBeenCalledTimes(1);
    // Nothing is loading, so no loading note.
    expect(document.querySelector('.mg-hero__loading')).toBeNull();
  });
});
