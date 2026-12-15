"""UI-PRMD layout constants (docs/datasets/ui_prmd.md §5.5) and the fixed participant-level split."""
from __future__ import annotations

from pathlib import Path

FS_VICON = 100.0  # Hz

# 39 Plug-in Gait markers, column order of the Vicon positions files (x, y, z per marker, mm, z up).
MARKERS = (
    "LFHD", "RFHD", "LBHD", "RBHD", "C7", "T10", "CLAV", "STRN", "RBAK",
    "LSHO", "LUPA", "LELB", "LFRM", "LWRA", "LWRB", "LFIN",
    "RSHO", "RUPA", "RELB", "RFRM", "RWRA", "RWRB", "RFIN",
    "LASI", "RASI", "LPSI", "RPSI",
    "LTHI", "LKNE", "LTIB", "LANK", "LHEE", "LTOE",
    "RTHI", "RKNE", "RTIB", "RANK", "RHEE", "RTOE",
)
M = {name: i for i, name in enumerate(MARKERS)}

# 39 angle triplets of the Vicon angles files (degrees). Index of the triplet, 0-based.
ANGLE_TRIPLETS = (
    "Head", "LHead", "RHead", "LNeck", "RNeck", "LClavicle", "RClavicle", "Thorax", "LThorax", "RThorax",
    "Pelvis", "LPelvis", "RPelvis", "LHip", "RHip", "LFemur", "RFemur", "LKnee", "RKnee", "LTibia", "RTibia",
    "LAnkle", "RAnkle", "LFoot", "RFoot", "LToe", "RToe", "LShoulder", "RShoulder", "LElbow", "RElbow",
    "LRadius", "RRadius", "LWrist", "RWrist", "LUpperhand", "RUpperhand", "LHand", "RHand",
)


def angle_channel(triplet: str, axis: str) -> int:
    """0-based column of a triplet component; e.g. ('LTibia', 'x') -> 57 (1-based channel 58)."""
    return ANGLE_TRIPLETS.index(triplet) * 3 + "xyz".index(axis)


# The dossier (§7) found "Left/Right tibia" x tracks knee flexion (r >= 0.99 vs a marker proxy) and
# "Left/Right femur" x behaves like hip flexion. We use exactly these channels and say so in the report.
CH_KNEE_L = angle_channel("LTibia", "x")  # 57
CH_KNEE_R = angle_channel("RTibia", "x")  # 60
CH_HIP_L = angle_channel("LFemur", "x")  # 45
CH_HIP_R = angle_channel("RFemur", "x")  # 48

EXERCISES = {
    "m01": "m01 deep squat",
    "m02": "m02 hurdle step",
    "m03": "m03 inline lunge",
    "m04": "m04 side lunge",
    "m05": "m05 sit to stand",
    "m06": "m06 standing active straight leg raise",
    "m07": "m07 standing shoulder abduction",
    "m08": "m08 standing shoulder extension",
    "m09": "m09 standing shoulder internal-external rotation",
    "m10": "m10 standing shoulder scaption",
}
SUBJECTS = tuple(f"s{i:02d}" for i in range(1, 11))

# Participant-level split, fixed BEFORE any modelling by a simple rule: the last two subject ids.
# s09 (F, right-dominant) and s10 (M, left-dominant) -> one of each sex, and one participant who used the
# left side for most unilateral exercises, which makes the test a harder, more honest laterality check.
TEST_SUBJECTS = ("s09", "s10")
TRAIN_SUBJECTS = tuple(s for s in SUBJECTS if s not in TEST_SUBJECTS)

MIN_FRAMES = 30  # 0.3 s; shorter episodes are recorded as defective and skipped (m10_s05_e09_inc has 1 frame)
MAX_MISSING_FRACTION = 0.2  # a marker/angle column missing in more frames than this is treated as unavailable

DEFAULT_RAW_DIR = Path(r"D:\MoveGuardData\raw\ui_prmd\zenodo-23104965")
DEFAULT_EXTRACTED_DIR = DEFAULT_RAW_DIR / "extracted"
DEFAULT_PROCESSED_DIR = Path(r"D:\MoveGuardData\processed\ui_prmd")
DEFAULT_RUNS_DIR = Path(r"D:\MoveGuardData\runs\adaption")
DEFAULT_SECRETS_FILE = Path(r"D:\MoveGuardData\secrets\moveguard.env")
