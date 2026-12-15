/**
 * Full-body framing guide drawn in camera-frame units (viewBox = frame size, `meet` = same contain fit as the
 * video), so the zone sits exactly where the gate expects the body. It turns positive when the body checks pass.
 */
export function FramingGuide({ width, height, aligned }: { width: number; height: number; aligned: boolean }) {
  const W = width > 0 ? width : 1280;
  const H = height > 0 ? height : 720;
  const zoneH = H * 0.86;
  const zoneW = Math.min(W * 0.9, zoneH * 0.5);
  const x = (W - zoneW) / 2;
  const y = H * 0.07;
  const tick = Math.min(zoneW, zoneH) * 0.12;
  const headR = zoneH * 0.065;
  const cx = W / 2;
  return (
    <svg
      className={`cap-guide${aligned ? ' cap-guide--aligned' : ''}`}
      viewBox={`0 0 ${W} ${H}`}
      preserveAspectRatio="xMidYMid meet"
      aria-hidden="true"
    >
      <rect className="cap-guide__zone" x={x} y={y} width={zoneW} height={zoneH} rx={zoneW * 0.04} />
      {/* registration corners */}
      <path
        className="cap-guide__corner"
        d={[
          `M${x} ${y + tick}V${y}H${x + tick}`,
          `M${x + zoneW - tick} ${y}H${x + zoneW}V${y + tick}`,
          `M${x} ${y + zoneH - tick}V${y + zoneH}H${x + tick}`,
          `M${x + zoneW - tick} ${y + zoneH}H${x + zoneW}V${y + zoneH - tick}`,
        ].join('')}
      />
      {/* silhouette hint: head and floor line */}
      <circle className="cap-guide__hint" cx={cx} cy={y + headR * 1.6} r={headR} />
      <line className="cap-guide__hint" x1={x + zoneW * 0.2} x2={x + zoneW * 0.8} y1={y + zoneH * 0.97} y2={y + zoneH * 0.97} />
    </svg>
  );
}
