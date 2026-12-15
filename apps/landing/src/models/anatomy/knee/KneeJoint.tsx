import type { VariationModelProps } from '../../types';
import { RigModel } from '../RigModel';
import { KNEE_ALIGNMENT_DEF, KNEE_SCALE, KNEE_SPECIMEN_DEF } from './kneeRig';
import { KneeOverlays } from './KneeOverlays';
import { FEMUR_CANAL_RADIUS } from '../bones/knee';

export interface KneeJointProps extends Omit<VariationModelProps, 'id'> {
  /**
   * 'specimen' (default, the hero's default object): slight flexion, lateral goniometer arc and a
   * hip-knee-ankle axis hint. 'alignment': frontal hip-knee-ankle axis with the knee-in angle.
   */
  variant?: 'specimen' | 'alignment';
}

/** Anatomical knee joint specimen (right knee), hung from a steel eyelet plugged into the femoral canal. */
export function KneeJoint({ variant = 'specimen', ...props }: KneeJointProps) {
  const def = variant === 'alignment' ? KNEE_ALIGNMENT_DEF : KNEE_SPECIMEN_DEF;
  return (
    <RigModel
      {...props}
      def={def}
      collarRadius={FEMUR_CANAL_RADIUS * 0.86 * KNEE_SCALE}
      overlay={(rt) => <KneeOverlays runtime={rt} kind={def.overlayKind} />}
    />
  );
}
