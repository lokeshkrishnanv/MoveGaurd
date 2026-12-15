/** Small explanatory diagrams for the capabilities list (decorative; the adjacent text carries the meaning). */

export function KneeDiagram() {
  return (
    <svg viewBox="0 0 96 120" className="lp-diagram" aria-hidden="true">
      <line x1="40" y1="12" x2="44" y2="108" className="lp-diagram__guide" />
      <polyline points="40,12 58,62 44,108" className="lp-diagram__limb" />
      <circle cx="40" cy="12" r="4" className="lp-diagram__joint" />
      <circle cx="58" cy="62" r="5" className="lp-diagram__joint lp-diagram__joint--flag" />
      <circle cx="44" cy="108" r="4" className="lp-diagram__joint" />
      <path d="M 54 51 A 12 12 0 0 1 52 73" className="lp-diagram__arc" />
      <text x="66" y="66" className="lp-diagram__label">θ</text>
    </svg>
  );
}

export function AsymmetryDiagram() {
  return (
    <svg viewBox="0 0 120 120" className="lp-diagram" aria-hidden="true">
      <line x1="60" y1="18" x2="60" y2="102" className="lp-diagram__guide" />
      <rect x="30" y="38" width="30" height="14" className="lp-diagram__left" />
      <rect x="60" y="38" width="44" height="14" className="lp-diagram__right" />
      <rect x="36" y="68" width="24" height="14" className="lp-diagram__left" />
      <rect x="60" y="68" width="27" height="14" className="lp-diagram__right" />
      <text x="14" y="50" className="lp-diagram__label">L</text>
      <text x="108" y="50" className="lp-diagram__label">R</text>
    </svg>
  );
}

export function LandingDiagram() {
  return (
    <svg viewBox="0 0 140 120" className="lp-diagram" aria-hidden="true">
      <line x1="12" y1="100" x2="132" y2="100" className="lp-diagram__guide" />
      <line x1="52" y1="16" x2="52" y2="100" className="lp-diagram__marker" />
      <path d="M 12 30 C 30 30 40 30 52 34 C 62 38 66 82 80 84 C 96 86 110 64 132 60" className="lp-diagram__curve" />
      <circle cx="80" cy="84" r="4" className="lp-diagram__joint lp-diagram__joint--flag" />
      <text x="56" y="22" className="lp-diagram__label lp-diagram__label--small">contact</text>
    </svg>
  );
}

export function FatigueDiagram() {
  const values = [30, 33, 31, 38, 41, 46, 50, 56];
  return (
    <svg viewBox="0 0 140 120" className="lp-diagram" aria-hidden="true">
      <line x1="12" y1="100" x2="132" y2="100" className="lp-diagram__guide" />
      <line x1="16" y1={100 - 28} x2="128" y2={100 - 58} className="lp-diagram__trend" />
      {values.map((v, i) => (
        <rect key={i} x={14 + i * 15} y={100 - v} width="6" height={v} className={i >= 5 ? 'lp-diagram__bar lp-diagram__bar--late' : 'lp-diagram__bar'} />
      ))}
      <text x="12" y="114" className="lp-diagram__label lp-diagram__label--small">rep 1</text>
      <text x="104" y="114" className="lp-diagram__label lp-diagram__label--small">rep 8</text>
    </svg>
  );
}
