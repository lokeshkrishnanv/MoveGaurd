import type { VariationModelProps } from '../../types';
import { RigModel } from '../RigModel';
import { LandingOverlays, SquatOverlays, SymmetryOverlays } from './AssemblyOverlays';
import { JUMP_LANDING_DEF } from './limbRig';
import { SQUAT_DEF, SYMMETRY_DEF } from './pelvisRig';

type AssemblyProps = Omit<VariationModelProps, 'id'>;

/** 01 Jump & Landing: right lower limb at ground contact, hung from the femoral head. */
export function JumpLandingModel(props: AssemblyProps) {
  return <RigModel {...props} def={JUMP_LANDING_DEF} collarRadius={0.024} overlay={(rt) => <LandingOverlays runtime={rt} />} />;
}

/** 02 Squat: pelvis and both legs in a deep squat, hung from the sacrum. */
export function SquatModel(props: AssemblyProps) {
  return <RigModel {...props} def={SQUAT_DEF} collarRadius={0.026} overlay={(rt) => <SquatOverlays runtime={rt} />} />;
}

/** 05 Symmetry: pelvis and both legs standing on left/right load plates, hung from the sacrum. */
export function SymmetryModel(props: AssemblyProps) {
  return <RigModel {...props} def={SYMMETRY_DEF} collarRadius={0.022} overlay={(rt) => <SymmetryOverlays runtime={rt} />} />;
}
