import type { AssessmentProtocol } from '@moveguard/core';

export interface CameraDiagramProps {
  setup: AssessmentProtocol['cameraSetup'];
}

/**
 * Original two-panel diagram of the camera placement: from above (distance and facing direction) and from the side
 * (camera height). Frontal protocols face the camera; side-view protocols stand side-on to it. The panels sit side by
 * side on wide screens and stack on narrow ones so the labels stay legible. The visible caption carries the meaning.
 */
export function CameraDiagram({ setup }: CameraDiagramProps) {
  const frontal = setup.view === 'frontal';
  const [near, far] = setup.distanceMeters;
  const distance = `${near} to ${far} m`;
  const description = `Seen from above, the camera stands ${distance} away ${
    frontal ? 'directly in front of you, and you face it' : 'to your side, and you face across its view'
  }. Seen from the side, the camera lens is ${setup.heightLabel.toLowerCase()}.`;

  return (
    <figure className="cam-diagram">
      <div className="cam-diagram__panels" aria-hidden="true">
        <svg viewBox="0 0 300 220" className="cam-diagram__svg" focusable="false">
          <text x="14" y="20" className="cam-diagram__caption">
            FROM ABOVE
          </text>
          <rect x="4" y="30" width="292" height="186" rx="4" className="cam-diagram__frame" />
          <path d="M228 120 L86 76 L86 164 Z" className="cam-diagram__fov" />
          <g transform={`translate(70 120) rotate(${frontal ? 0 : -90})`}>
            <ellipse cx="0" cy="0" rx="10" ry="26" className="cam-diagram__body" />
            <circle cx="2" cy="0" r="9" className="cam-diagram__head" />
            <path d="M14 -6 L24 0 L14 6" className="cam-diagram__ink" />
          </g>
          <text x="16" y="56" className="cam-diagram__label">
            {frontal ? 'You, facing the camera' : 'You, side-on'}
          </text>
          <g transform="translate(240 120)">
            <rect x="-10" y="-14" width="22" height="28" rx="3" className="cam-diagram__camera" />
            <circle cx="-10" cy="0" r="5" className="cam-diagram__lens" />
          </g>
          <text x="284" y="92" textAnchor="end" className="cam-diagram__label">
            Camera
          </text>
          <path d="M70 196 L230 196 M70 189 L70 203 M230 189 L230 203" className="cam-diagram__dim" />
          <text x="150" y="186" textAnchor="middle" className="cam-diagram__value">
            {distance}
          </text>
        </svg>
        <svg viewBox="0 0 300 220" className="cam-diagram__svg" focusable="false">
          <text x="14" y="20" className="cam-diagram__caption">
            FROM THE SIDE
          </text>
          <rect x="4" y="30" width="292" height="186" rx="4" className="cam-diagram__frame" />
          <path d="M16 204 L284 204" className="cam-diagram__floor" />
          <g className="cam-diagram__ink">
            <circle cx="62" cy="58" r="10" className="cam-diagram__head" />
            <path d="M62 68 L62 126 M62 82 L48 112 M62 82 L76 112 M62 126 L54 166 L56 204 M62 126 L70 166 L68 204" />
          </g>
          <circle cx="62" cy="126" r="4" className="cam-diagram__joint" />
          <path d="M248 126 L248 204 M248 180 L234 204 M248 180 L262 204" className="cam-diagram__ink" />
          <rect x="236" y="114" width="24" height="24" rx="3" className="cam-diagram__camera" />
          <circle cx="236" cy="126" r="5" className="cam-diagram__lens" />
          <path d="M74 126 L226 126" className="cam-diagram__dim cam-diagram__dim--dashed" />
          <text x="160" y="114" textAnchor="middle" className="cam-diagram__value">
            {setup.heightLabel}
          </text>
        </svg>
      </div>
      <figcaption className="mg-body-s mg-muted">{description}</figcaption>
    </figure>
  );
}
