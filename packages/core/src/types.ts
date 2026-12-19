/**
 * MoveGuard shared domain types.
 *
 * These are the contracts between capture (camera + pose), analysis, risk scoring,
 * persistence, the API (mirrored in Python with camelCase aliases) and the UI.
 * See docs/ANALYSIS_SPEC.md and docs/API.md. Change with care: every module depends on them.
 */

// ───────────────────────────── Primitives ─────────────────────────────

export type Side = 'left' | 'right';
export type AssessmentType = 'jump_landing' | 'squat' | 'single_leg_squat' | 'running';
export type CameraView = 'frontal' | 'sagittal';
export type DetectedView = CameraView | 'ambiguous';
export type ConfidenceLevel = 'high' | 'medium' | 'low';
export type ISODateString = string;

/** MediaPipe-style landmark. Image landmarks: x,y normalised to [0,1] (may slightly exceed), z relative depth.
 *  World landmarks: metres, origin between the hips. `visibility` in [0,1]. */
export interface Landmark {
  x: number;
  y: number;
  z: number;
  visibility: number;
}

/** One pose sample. Landmarks are RAW detector output (never smoothed) when recorded. */
export interface PoseFrame {
  /** ms since session start, strictly increasing */
  t: number;
  /** 33 normalised image landmarks, or null when no pose was detected */
  landmarks: Landmark[] | null;
  /** 33 world landmarks (metres, hip-centred), or null */
  world: Landmark[] | null;
}

export interface VideoGeometry {
  width: number;
  height: number;
  /** true when the on-screen preview is mirrored (front camera). Landmarks are always raw-frame coordinates. */
  mirrored: boolean;
}

// ───────────────────────────── Sessions ─────────────────────────────

export interface RepSegment {
  index: number;
  startT: number;
  endT: number;
  /** Event times (ms) by name, e.g. bottomT, flightStartT, initialContactT, initialContactLeftT,
   *  initialContactRightT, peakFlexionLeftT, peakFlexionRightT, stabilizedT, strikeT */
  events: Record<string, number>;
  /** Stance side for single-leg reps; foot for running strikes */
  side?: Side;
  valid: boolean;
  invalidReason?: string;
}

/** A recorded assessment as captured on device (keypoints only, never video). */
export interface RecordedSession {
  clientSessionId: string;
  type: AssessmentType;
  protocolVersion: string;
  view: CameraView;
  startedAt: ISODateString;
  completedAt?: ISODateString;
  video: VideoGeometry;
  frames: PoseFrame[];
  /** Reps detected live during recording (completed reps only) */
  reps: RepSegment[];
  painReported: boolean;
}

export type SessionStatus =
  | 'setup'
  | 'ready'
  | 'recording'
  | 'paused'
  | 'interrupted'
  | 'processing'
  | 'completed'
  | 'failed'
  | 'abandoned';

export type InterruptionReason =
  | 'visibility_hidden'
  | 'page_hidden'
  | 'camera_ended'
  | 'camera_muted'
  | 'device_removed'
  | 'permission_revoked'
  | 'tracking_lost'
  | 'user_paused'
  | 'error';

export interface SessionCheckpoint {
  clientSessionId: string;
  type: AssessmentType;
  protocolVersion: string;
  status: SessionStatus;
  startedAt: ISODateString;
  updatedAt: ISODateString;
  interruption?: { reason: InterruptionReason; at: ISODateString };
  completedRepCount: number;
  /** Frames up to the end of the last completed rep (in-progress rep frames are discarded on interruption) */
  session: RecordedSession;
  /** Set once processing produced a stored assessment (prevents duplicate submissions) */
  assessmentId?: string;
  error?: string;
  /**
   * Account that recorded the session (cloud mode). Sessions of other accounts are never listed, resumed or
   * submitted, and are deleted at sign-out or when another account signs in. Unset in device-only mode.
   */
  ownerUid?: string;
  /** Capture page that currently writes this session; another page (a stale or second tab) may not overwrite it. */
  writerId?: string;
  /** Failed analysis attempts (the session becomes `failed` after repeated or deterministic failures). */
  attempts?: number;
}

// ───────────────────────────── Quality gate ─────────────────────────────

export type QualityCheckId =
  | 'person_present'
  | 'full_body'
  | 'distance'
  | 'framing'
  | 'lighting'
  | 'occlusion'
  | 'stability'
  | 'camera_motion'
  | 'view_angle';

export type QualityStatus = 'pass' | 'warn' | 'fail' | 'pending';
export type BodyRegion = 'head' | 'shoulders' | 'arms' | 'hips' | 'knees' | 'ankles' | 'feet';
export type FrameEdge = 'top' | 'bottom' | 'left' | 'right';

export interface QualityCheckResult {
  id: QualityCheckId;
  status: QualityStatus;
  /** Required checks block the assessment; non-required checks only warn */
  required: boolean;
  /** Short plain-language status, e.g. "Feet not visible" */
  message: string;
  /** Concrete instruction to fix, e.g. "Move the camera back or tilt it down" */
  fix?: string;
  value?: number;
  regions?: BodyRegion[];
  edge?: FrameEdge;
}

/** Pixel statistics computed by the app from downscaled camera frames */
export interface FrameStats {
  t: number;
  /** 0..255 */
  meanLuma: number;
  lumaStd: number;
  personLuma?: number;
  backgroundLuma?: number;
  /** mean absolute difference vs previous sample, background region only, 0..255 */
  backgroundMotion?: number;
}

export interface QualityInput {
  /** Rolling window of recent (live-smoothed) frames, oldest first */
  frames: PoseFrame[];
  stats: FrameStats[];
  video: VideoGeometry;
  protocol: { view: CameraView; type: AssessmentType };
  /** Whether the user is expected to stand still right now (setup phase) */
  expectStill: boolean;
}

export interface QualityReport {
  checks: QualityCheckResult[];
  allRequiredPass: boolean;
  detectedView: DetectedView;
  /** The most important failing check to show first */
  primaryIssue?: QualityCheckResult;
}

// ───────────────────────────── Tracking (live) ─────────────────────────────

export interface TrackingState {
  status: 'tracking' | 'degraded' | 'lost' | 'no_person';
  /** mean visibility of required landmarks in the latest frame (0..1) */
  confidence: number;
  lowerLimbConfidence: number;
  /** landmarks currently held from a recent good value (short dropout) */
  heldLandmarks: number[];
  /** landmarks flagged as glitches in the latest frame */
  glitchLandmarks: number[];
  /** ms since the last frame where all required landmarks were usable */
  msSinceGood: number;
}

// ───────────────────────────── Analysis output ─────────────────────────────

export type MetricId =
  | 'knee_in_angle_peak'
  | 'knee_flexion_peak'
  | 'knee_flexion_initial_contact'
  | 'knee_flexion_excursion'
  | 'time_to_peak_flexion'
  | 'knee_ankle_separation_ratio'
  | 'knee_medial_offset'
  | 'trunk_lateral_lean_peak'
  | 'trunk_forward_lean_peak'
  | 'trunk_forward_lean_mean'
  | 'lateral_weight_shift'
  | 'landing_deceleration'
  | 'time_to_stabilize'
  | 'landing_contact_asymmetry'
  | 'squat_depth'
  | 'pelvic_drop_peak'
  | 'cadence'
  | 'vertical_oscillation'
  | 'overstride'
  | 'knee_flexion_at_strike'
  | 'step_time_asymmetry'
  | 'knee_in_angle_asymmetry'
  | 'knee_flexion_asymmetry'
  | 'movement_consistency'
  | 'form_drift_knee_in'
  | 'form_drift_depth'
  | 'form_drift_trunk'
  | 'form_drift_overstride';

/** deg, ratio, percent, seconds, steps per minute, torso-lengths/s², leg lengths, hip widths */
export type MetricUnit = 'deg' | 'ratio' | 'percent' | 's' | 'spm' | 'tl_per_s2' | 'll' | 'hw';
export type MetricReason = 'insufficient_tracking' | 'not_applicable_for_view' | 'not_detected' | 'insufficient_reps';

export interface MetricValue {
  id: MetricId;
  side?: Side;
  /** null when unavailable; never invented */
  value: number | null;
  unit: MetricUnit;
  perRep?: (number | null)[];
  reason?: MetricReason;
  method?: '2d' | '3d';
}

export interface TrackingSummary {
  frameCount: number;
  durationMs: number;
  validFrameRatio: number;
  meanVisibility: number;
  lowerLimbVisibility: number;
  longestGapMs: number;
  jitter: number;
  detectedView: DetectedView;
  viewScore: number;
  validReps: number;
  requiredReps: number;
  confidence: number;
  confidenceLevel: ConfidenceLevel;
}

export interface BodyScale {
  torsoLengthPx: number;
  legLengthPx: number;
  hipWidthPx: number;
}

export interface FeatureSet {
  /** e.g. "analysis-v1"; bump when ANALYSIS_SPEC changes */
  analysisVersion: string;
  assessmentType: AssessmentType;
  view: CameraView;
  metrics: MetricValue[];
  reps: RepSegment[];
  tracking: TrackingSummary;
  scale: BodyScale | null;
  failure?: { reason: RetakeReason; message: string };
}

// ───────────────────────────── Risk ─────────────────────────────

export type RiskCategory = 'low' | 'moderate' | 'elevated';
export type RiskSource = 'model' | 'heuristic-dev';
export type ErrorTagId =
  | 'knee_valgus'
  | 'stiff_landing'
  | 'slow_stabilization'
  | 'trunk_lean'
  | 'asymmetry'
  | 'limited_range'
  | 'form_drift'
  | 'inconsistent_movement'
  | 'pelvic_drop'
  | 'overstride'
  | 'low_cadence'
  | 'vertical_oscillation';

export type RetakeReason =
  | 'low_confidence'
  | 'insufficient_metrics'
  | 'insufficient_tracking'
  | 'no_valid_reps'
  | 'view_mismatch';

export interface MovementTag {
  id: ErrorTagId;
  side?: Side;
  /** concern 0..1 */
  severity: number;
  metricIds: MetricId[];
}

export interface RiskResult {
  status: 'scored' | 'retake_required' | 'unavailable';
  /** 0..100, present only when status === 'scored' */
  score?: number;
  category?: RiskCategory;
  /** 0..1: tracking confidence (heuristic) or calibrated model confidence */
  confidence: number;
  confidenceLevel: ConfidenceLevel;
  tags: MovementTag[];
  source: RiskSource;
  modelVersion?: string;
  /** Always shown with the score */
  limitations: string[];
  retakeReasons?: RetakeReason[];
}

export interface ErrorTagDefinition {
  id: ErrorTagId;
  label: string;
  /** Plain-language observation template; may contain {side} and {value} */
  observation: string;
  /** Why it matters, non-alarming */
  context: string;
  /** Exercise library ids that target this pattern, in priority order */
  exerciseTargets: string[];
}

export interface ExplanationObservation {
  tagId: ErrorTagId;
  side?: Side;
  text: string;
}

export interface Explanation {
  source: 'template' | 'gemini';
  summary: string;
  observations: ExplanationObservation[];
  nextSteps: string[];
  disclaimer: string;
}

export type BaselineDirection = 'improved' | 'worsened' | 'stable';

export interface BaselineComparisonItem {
  metricId: MetricId;
  side?: Side;
  unit: MetricUnit;
  baseline: number;
  current: number;
  delta: number;
  direction: BaselineDirection;
}

export interface BaselineComparison {
  baselineAssessmentId: string;
  baselineDate: ISODateString;
  items: BaselineComparisonItem[];
  scoreDelta?: number;
}

/** Threshold entry from data/thresholds.json */
export interface MetricThreshold {
  metricId: MetricId;
  /** assessment types this entry applies to */
  types: AssessmentType[];
  polarity: 'higher_is_worse' | 'lower_is_worse';
  concernStart: number;
  concernFull: number;
  weight: number;
  tag: ErrorTagId;
  /** minimal detectable change used for baseline comparison */
  mdc: number;
}

/**
 * Comparison-only entry (thresholds.json `comparisons`): a measurement that is compared with the baseline (movement
 * range) but never scored, so it does not change the risk score or the at-least-3-metrics retake rule.
 */
export interface MetricComparison {
  metricId: MetricId;
  types: AssessmentType[];
  polarity: 'higher_is_worse' | 'lower_is_worse';
  mdc: number;
}

// ───────────────────────────── Records ─────────────────────────────

export type KeyFrameKind =
  | 'initial_contact'
  | 'peak_knee_in'
  | 'bottom'
  | 'peak_flexion'
  | 'stabilized'
  | 'foot_strike';

/** Compact replay data: downsampled raw keypoints for skeleton replay (never video) */
export interface ReplayData {
  fps: number;
  t: number[];
  /** 132 numbers per frame (33 × x,y,z,visibility) or null when no pose */
  landmarks: (number[] | null)[];
  keyFrames: { t: number; label: string; kind: KeyFrameKind; side?: Side }[];
  video: VideoGeometry;
}

export interface ClinicianReview {
  id: string;
  assessmentId: string;
  createdAt: ISODateString;
  decision: 'agree' | 'override';
  overrideCategory?: RiskCategory;
  rationale: string;
  /** display label only, e.g. "Your physiotherapist"; never an invented credential */
  reviewerLabel: string;
}

export interface AssessmentRecord {
  id: string;
  clientSessionId: string;
  type: AssessmentType;
  view: CameraView;
  protocolVersion: string;
  createdAt: ISODateString;
  startedAt: ISODateString;
  completedAt: ISODateString;
  status: 'completed' | 'retake_required';
  features: FeatureSet;
  risk: RiskResult;
  explanation: Explanation;
  baselineComparison?: BaselineComparison;
  replay: ReplayData;
  painReported: boolean;
  routineId?: string;
  review?: ClinicianReview;
}

export interface AssessmentSummary {
  id: string;
  type: AssessmentType;
  view: CameraView;
  createdAt: ISODateString;
  status: AssessmentRecord['status'];
  risk: Pick<RiskResult, 'status' | 'score' | 'category' | 'confidenceLevel' | 'confidence' | 'source'>;
  tagIds: ErrorTagId[];
}

/** Wire format for POST /v1/assessments and parity fixtures */
export interface AssessmentSubmission {
  clientSessionId: string;
  type: AssessmentType;
  protocolVersion: string;
  view: CameraView;
  startedAt: ISODateString;
  completedAt: ISODateString;
  video: VideoGeometry & { fpsEstimate: number };
  frames: {
    t: number[];
    /** 132 numbers per frame (33 × x,y,z,visibility) or null */
    landmarks: (number[] | null)[];
    world: (number[] | null)[] | null;
  };
  reps: RepSegment[];
  clientFeatures?: FeatureSet;
  painReported: boolean;
}

export interface Baseline {
  type: AssessmentType;
  assessmentId: string;
  setAt: ISODateString;
}

// ───────────────────────────── Protocols & cues ─────────────────────────────

export type CueId = string;
export type CueCategory = 'setup' | 'form' | 'encouragement' | 'routine' | 'system';

export interface CoachingCue {
  id: CueId;
  text: string;
  category: CueCategory;
  /** higher plays first; system/safety cues interrupt lower priority */
  priority: number;
}

export interface AssessmentProtocol {
  type: AssessmentType;
  version: string;
  title: string;
  shortTitle: string;
  summary: string;
  /** What will be measured, plain language */
  measures: string[];
  cameraSetup: {
    view: CameraView;
    distanceMeters: [number, number];
    heightLabel: string;
    instructions: string[];
    /** Which patterns this single camera view can and cannot measure (no second recording exists in this version) */
    secondViewNote?: string;
  };
  movementInstructions: string[];
  requiredReps: number;
  maxDurationSec: number;
  approxDurationMin: number;
  safety: string[];
  /** Live cue ids that may play during this assessment */
  liveCues: CueId[];
  /** Equipment needed, e.g. "a sturdy box 20 to 30 cm high" */
  equipment: string[];
}

// ───────────────────────────── Exercises & routines ─────────────────────────────

export type ExerciseCategory = 'mobility' | 'activation' | 'strength' | 'control' | 'landing';

/** Joint-angle pose for the synthetic rig (degrees unless noted). All fields optional; 0 = neutral standing. */
export interface RigPose {
  /** vertical pelvis drop in leg lengths (0 standing) */
  pelvisDrop?: number;
  /** lateral pelvis shift in hip widths (+ toward the person's left) */
  pelvisShift?: number;
  /** frontal-plane pelvic tilt, deg (+ = right side drops) */
  pelvisTilt?: number;
  /** body yaw, deg (+ = turn to the person's left) */
  yaw?: number;
  /** whole-body vertical offset in metres (flight phase) */
  rootLift?: number;
  /** whole-body forward translation in metres */
  rootForward?: number;
  trunkFlexion?: number;
  trunkLateral?: number;
  trunkRotation?: number;
  neckFlexion?: number;
  hipFlexionL?: number;
  hipFlexionR?: number;
  hipAbductionL?: number;
  hipAbductionR?: number;
  hipRotationL?: number;
  hipRotationR?: number;
  kneeFlexionL?: number;
  kneeFlexionR?: number;
  /** frontal-plane knee-in, deg (+ = knee moves medially) */
  kneeValgusL?: number;
  kneeValgusR?: number;
  /** dorsiflexion positive */
  ankleFlexionL?: number;
  ankleFlexionR?: number;
  shoulderFlexionL?: number;
  shoulderFlexionR?: number;
  shoulderAbductionL?: number;
  shoulderAbductionR?: number;
  elbowFlexionL?: number;
  elbowFlexionR?: number;
}

export interface ExerciseDemo {
  view: 'frontal' | 'sagittal';
  durationSec: number;
  loop: boolean;
  /** t in [0,1] across durationSec; poses are interpolated */
  keyframes: { t: number; pose: RigPose }[];
}

export interface Exercise {
  id: string;
  name: string;
  summary: string;
  description: string;
  category: ExerciseCategory;
  targets: ErrorTagId[];
  instructions: string[];
  precautions: string[];
  equipment: string[];
  dosage: {
    sets: number;
    reps?: number;
    holdSec?: number;
    perSide: boolean;
    restSec: number;
    /** time per rep used for duration estimates */
    secPerRep: number;
  };
  level: 'beginner' | 'intermediate';
  demo: ExerciseDemo;
  /** The library is a development draft until reviewed by a qualified physiotherapist */
  reviewStatus: 'pending_clinical_review' | 'approved';
}

export interface RoutineItem {
  exerciseId: string;
  sets: number;
  reps?: number;
  holdSec?: number;
  perSide: boolean;
  restSec: number;
  estimatedSec: number;
  reason: ErrorTagId | 'warm_up' | 'general';
}

export interface RoutinePlan {
  id: string;
  createdAt: ISODateString;
  source: 'planner' | 'clinician';
  sourceAssessmentId?: string;
  rulesVersion: string;
  libraryVersion: string;
  totalSec: number;
  targetSec: number;
  items: RoutineItem[];
  rationale: { tagId: ErrorTagId | 'general'; side?: Side; exerciseIds: string[] }[];
  note?: string;
  /** label only, e.g. "Assigned by your physiotherapist" */
  assignedByLabel?: string;
}

export interface PlannerInput {
  tags: MovementTag[];
  painReported: boolean;
  experienceLevel?: ExperienceLevel;
  excludeExerciseIds?: string[];
  /** default 360 (six-minute routine) */
  targetSec?: number;
  sourceAssessmentId?: string;
  /** deterministic id/ordering seed */
  seed?: string;
  /** injected clock for deterministic tests */
  now?: () => Date;
}

export interface PlannerResult {
  status: 'planned' | 'withheld';
  plan?: RoutinePlan;
  /** when withheld (e.g. pain reported), a plain-language reason */
  withheldReason?: string;
}

export interface RoutineLogItem {
  exerciseId: string;
  setsCompleted: number;
  skipped: boolean;
}

export interface RoutineLogInput {
  clientLogId: string;
  startedAt: ISODateString;
  completedAt: ISODateString | null;
  status: 'completed' | 'partial' | 'skipped';
  items: RoutineLogItem[];
}

export interface RoutineLog extends RoutineLogInput {
  id: string;
  routineId: string;
}

export interface AdherenceSummary {
  days: number;
  plannedSessions: number;
  completedSessions: number;
  partialSessions: number;
  streakDays: number;
  byDay: { date: string; status: 'completed' | 'partial' | 'none' }[];
}

// ───────────────────────────── Users, passports, clinicians ─────────────────────────────

export type ActivityContext =
  | 'running'
  | 'team_sport'
  | 'court_sport'
  | 'gym'
  | 'dance'
  | 'general_fitness'
  | 'returning_to_activity';

export type ExperienceLevel = 'new' | 'regular' | 'competitive';

export interface UserProfile {
  displayName: string;
  activityContexts: ActivityContext[];
  experienceLevel: ExperienceLevel;
  units: 'metric' | 'imperial';
  reassessmentIntervalDays: number;
  consents: {
    termsVersion: string;
    privacyVersion: string;
    acceptedAt: ISODateString;
  };
  attribution?: Partial<Record<'utm_source' | 'utm_medium' | 'utm_campaign' | 'utm_term' | 'utm_content', string>>;
  onboardingCompletedAt?: ISODateString;
}

export interface MeResponse {
  uid: string;
  email: string | null;
  emailVerified: boolean;
  role: 'athlete' | 'clinician';
  clinicianVerified: boolean;
  profile: UserProfile | null;
}

/**
 * What a report or share link includes beyond the assessments' results. Each flag is on only when explicitly true.
 * The identifying details apply to reports and share links; `replay` and `painReported` apply to share links only.
 */
export interface PassportInclude {
  displayName: boolean;
  activityContexts: boolean;
  experienceLevel: boolean;
  /** Share links: the clinician can play each shared assessment's movement replay (body keypoints, never video). Default false. */
  replay?: boolean;
  /** Share links: the clinician sees whether pain was reported during each shared assessment. Default false. */
  painReported?: boolean;
}

export interface PassportCreate {
  scope: 'selected' | 'all';
  assessmentIds: string[];
  include: PassportInclude;
  expiresInDays: number;
  label?: string;
}

export interface PassportGrant {
  id: string;
  createdAt: ISODateString;
  expiresAt: ISODateString;
  status: 'active' | 'revoked' | 'expired';
  scope: 'selected' | 'all';
  assessmentIds: string[];
  include: PassportInclude;
  label?: string;
  claimed: boolean;
  /** when the first verified clinician opened the link (absent until then) */
  claimedAt?: ISODateString;
  /** when that clinician last opened the report */
  lastViewedAt?: ISODateString;
  /** returned exactly once, at creation */
  token?: string;
}

export interface PassportReport {
  generatedAt: ISODateString;
  subject: { displayName?: string; activityContexts?: ActivityContext[]; experienceLevel?: ExperienceLevel };
  assessments: {
    id: string;
    type: AssessmentType;
    view: CameraView;
    createdAt: ISODateString;
    risk: Pick<RiskResult, 'status' | 'score' | 'category' | 'confidence' | 'confidenceLevel' | 'source' | 'limitations'>;
    keyMeasurements: MetricValue[];
    tags: { id: ErrorTagId; label: string; side?: Side }[];
    explanationSummary: string;
  }[];
  progress: {
    byType: {
      type: AssessmentType;
      firstScore?: number;
      latestScore?: number;
      deltaScore?: number;
      firstAt?: ISODateString;
      latestAt?: ISODateString;
      count: number;
    }[];
  };
  routines: { completedSessions: number; lastCompletedAt?: ISODateString; adherence28d?: number };
  reviews: ClinicianReview[];
  notice: string;
}

export interface ClinicianAthlete {
  grantId: string;
  athleteLabel: string;
  sharedAt: ISODateString;
  expiresAt: ISODateString;
  status: PassportGrant['status'];
  latest: AssessmentSummary | null;
  assessmentCount: number;
}

export interface ClinicianNote {
  id: string;
  createdAt: ISODateString;
  text: string;
}

/**
 * One shared assessment as its verified clinician sees it (GET /v1/clinician/athletes/{grantId}/assessments/{id}):
 * the assessment's own result and measurements, never the record's session id, exact recording times or routine.
 * `replay` and `painReported` are present only when the share includes them; `review` is the review written under
 * this share, if any.
 */
export interface ClinicianAssessment {
  id: string;
  type: AssessmentType;
  view: CameraView;
  createdAt: ISODateString;
  status: AssessmentRecord['status'];
  features: Pick<FeatureSet, 'analysisVersion' | 'assessmentType' | 'view' | 'metrics' | 'tracking' | 'failure'>;
  risk: RiskResult;
  explanation: Pick<Explanation, 'source' | 'summary' | 'observations' | 'disclaimer'>;
  baselineComparison?: BaselineComparison;
  replay?: ReplayData;
  painReported?: boolean;
  review?: ClinicianReview;
}

export interface Capabilities {
  auth: { configured: boolean };
  riskModel: { available: boolean; version: string | null };
  explanations: { provider: 'gemini' | 'template' };
  tts: { provider: 'elevenlabs' | null; voices: { id: string; label: string }[] };
  limits: { maxAssessmentBytes: number };
}
