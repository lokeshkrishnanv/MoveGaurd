# MoveGuard dataset inventory and compatibility report

Deliverable 1 of [AI_TRAINING_SPEC.md](../brief/AI_TRAINING_SPEC.md) §14: "Dataset inventory and compatibility report".

| Item | Value |
|---|---|
| Status | Synthesis of the four verified dataset dossiers. **No dataset has been acquired** (§1). |
| Date | 2026-12-15 |
| Inputs | The dossiers below; [AI_TRAINING_SPEC.md](../brief/AI_TRAINING_SPEC.md); [ML_ARCHITECTURE.md](../ML_ARCHITECTURE.md); [ANALYSIS_SPEC.md](../ANALYSIS_SPEC.md) §2, §7, §13; [MODEL.md](../MODEL.md) |
| Rule | This report adds no dataset facts beyond the dossiers. Where a dossier says **Not verified**, so does this report. Statements marked *Recommendation* or *inference* are this report's own analysis, not dataset facts. Nothing here is legal advice. |
| Companion documents | [RESEARCH_COLLECTION_PROTOCOL.md](../RESEARCH_COLLECTION_PROTOCOL.md) and the templates in [research-collection/](../research-collection/) |

**Citation codes.** Square brackets point to dossier sections. "header" means the summary block at the top of a dossier.

| Code | Source | Verification status of the source |
|---|---|---|
| [U §x] | [ui_prmd.md](ui_prmd.md) | Adversarial fact-check 2026-12-15 (FC1–FC16). No correction changed access, licence or recommendation [U header]. |
| [B §x] | [biocv.md](biocv.md) | Independent fact-check 2026-12-14 [B header]. |
| [K §x] | [kimore.md](kimore.md) | Two fact-checks, 2026-12-14/15 ([FC], [FC2]) [K header]. The IEEE full text was not accessed [K header]. |
| [S §x] | [stanford_fair.md](stanford_fair.md) | Adversarial fact-check 2026-12-15 [S header]. |
| [AIS §x], [MLA §x], [AS §x], [MODEL] | AI_TRAINING_SPEC.md, ML_ARCHITECTURE.md, ANALYSIS_SPEC.md, MODEL.md | Project specifications |

## Contents

0. [Key findings and corrections to the spec](#0-key-findings-and-corrections-to-the-spec)
1. [Summary table](#1-summary-table)
2. [Data-type matrix](#2-data-type-matrix)
3. [Activity coverage against MoveGuard priorities](#3-activity-coverage-against-moveguard-priorities)
4. [Task support matrix](#4-task-support-matrix)
5. [Joint and marker compatibility](#5-joint-and-marker-compatibility)
6. [Label compatibility](#6-label-compatibility)
7. [Licensing implications for a product model](#7-licensing-implications-for-a-product-model)
8. [Gaps and what the MoveGuard collection must produce](#8-gaps-and-what-the-moveguard-collection-must-produce)
9. [Recommended acquisition order and use](#9-recommended-acquisition-order-and-use)

---

## 0. Key findings and corrections to the spec

### 0.1 Key findings

1. **The four named datasets are eight datasets in practice.** "Stanford FAIR" resolves to three datasets on the FAIR Center page plus two related OpenCap datasets from the same group [S header]. Each is listed separately below.
2. **No dataset has physiotherapist labels of observable movement deviations** (knee valgus, trunk lean and so on), and none was recorded with phone cameras under home or gym conditions [U §8.4, B §8.4, K §8.4, S §8.4].
3. **No dataset has injury-outcome labels.** Risk categorisation cannot be trained from any of them. The product keeps the labelled development heuristic [MLA §6, MODEL].
4. **Only two datasets pair RGB video with a motion-capture reference**, which markerless validation needs: BioCV (research use only, access on request) [B §4, §8.5] and OpenCap LabValidation (SimTK login; the consent scope for commercial use is an open question) [S §4.2, §8.5].
5. **Licences that permit product-model training as published:** UI-PRMD (PDDL 1.0) [U §4], AddBiomechanics and FSHD/DM (CC BY 4.0) [S §4.2], and the two OpenCap packages ("Apache 2.0 Use Agreement") [S §4.2]. All except UI-PRMD carry open points (§7).
6. **Blocked or restricted:** KIMORE is unavailable and was never licensed [K §3, §4]. BioCV is research-only [B §4]. The Marker Enhancer data has no data licence [S §4.1].
7. **The MoveGuard collection is the only route** to phone-camera recordings with physiotherapist labels, and to single-leg squat and pelvic-drop data, which no public dataset contains (§8).

### 0.2 Corrections to `AI_TRAINING_SPEC.md` §2

The specification is a verbatim owner document and is not edited. The dossiers asked for these corrections to be recorded in the inventory.

| Spec item | What the dossier found | Use instead |
|---|---|---|
| §2A UI-PRMD website `https://webpages.uidaho.edu/ui-prmd/` | Offline: it redirects (301) to the university's 404 page [U §2]. | Current official page `https://www.idahofallshighered.org/vakanski/ui-prmd.html`. Practical download: Zenodo DOI `10.5281/zenodo.23104965`. The record is very likely the authors' own deposit, but formal confirmation is an open question [U §2, §11]. |
| §2B BioCV DOI `10.1038/s41597-024-04137-4` | Does not exist: doi.org returns 404 and the handle API returns "handle not found" [B header]. | Article DOI `10.1038/s41597-024-04077-3`; dataset DOI `10.15125/BATH-01258` [B header]. |
| §2C `https://fair.stanford.edu/` | Does not resolve (NXDOMAIN); the Internet Archive has no capture of it [S §2.1]. | Stanford FAIR Center datasets page `https://faircenter.stanford.edu/resources/datasets/` [S header]. |
| §2D KIMORE URL `https://aimagelab.ing.unimore.it/imagelab/researchActivity.asp?idActivity=13` | Belongs to AImageLab (UNIMORE) and does not describe KIMORE [K header]. | KIMORE belongs to the VRAI group, Università Politecnica delle Marche (Ancona). Its official page was `https://vrai.dii.univpm.it/content/kimore-dataset`, which has returned HTTP 403 since at least 2026-06-06 [K header, §3]. |

---

## 1. Summary table

The summary is split into two tables to keep the columns readable. Both use the same rows.

**Acquisition status.** The dataset registry (`ml/moveguard_ml/registry/datasets.yaml`, `registry_version` 2026-12-15.1) records every dataset as `not_acquired`, except KIMORE, which is `blocked`. Small inspection samples taken by the dataset researchers are not acquisitions. The registry's `status` field is authoritative; this column must follow it when it changes.

### 1a. Access, licence, size and status

| Dataset (`dataset_id`) | Access | Licence | Research | Product training | Redistribution | Size | Acquisition status |
|---|---|---|---|---|---|---|---|
| UI-PRMD (`ui_prmd`) | **Direct download, no registration.** Zenodo record with md5 checksums; or OneDrive links on the official page (OneDrive route not tested) [U §3]. | Open Data Commons PDDL 1.0, a public-domain dedication; citation requested, not required [U §4]. | Yes | Yes | Yes | 1.257 GB compressed (7 files); ≈ 6.09 GB uncompressed [U §5.8] | Not acquired. Inspection samples only: 57 files, 14.96 MB, some partial, in `.agent-builds/dataset-samples/ui_prmd/` [U §7]. |
| BioCV (`biocv`) | **On request.** Use the archive's "Request access" link (email to the University of Bath Research Data Service) and accept the Data Use Agreement. Every data file returns HTTP 401 until approval. Procedure documented, not executed [B §3]. | Custom "License and Usage Agreement" (DUA); all rights reserved; © University of Bath [B §4]. | Yes, after approval, within "research purposes only" | **No** under the published terms | **No** without permission | 184.70 GB in 24 files; participant archives 4.77–14.52 GB [B §5.9, §6] | Not acquired. No sample possible (HTTP 401) [B §7]. |
| KIMORE (`kimore`) | **Unavailable.** Official share returns HTTP 404; the page has returned 403 since at least 2026-06-06; removed from the lab's index between 2026-03-09 and 2026-05-16 [K §3]. Unofficial copies exist, including a self-described Zenodo mirror; **none may be used** [K §2, §6]. | **None published.** The owners call it "a free dataset" for benchmarking and ask for a citation [K §4]. | Implied by the stated purpose, not formally licensed | Not granted; treat as no | Not granted | **Not verified** [K §5.8] | Not acquired; blocked (no official source, no licence). No sample [K §7]. |
| AddBiomechanics (`stanford_fair_addbiomechanics`) | **Direct.** Public Google Drive folder (single files can be fetched), or one SimTK zip of 417,665,422,113 bytes [S §3]. | CC BY 4.0 for the data; the software is GPL-3.0 [S §4.1]. | Yes | Yes as published; only 4 of 15 source licences were checked [S §4.1, §4.2] | Yes, with attribution, licence link and change notice | 417.7 GB compressed, 567.6 GB uncompressed; 1,137 `.b3d` files, of which 52 are empty [S §5.1, §6.1] | Not acquired. Inspection sample: one `.b3d` file and one header prefix [S §7]. |
| Marker Enhancer data (`stanford_fair_marker_enhancer`) | **Direct.** 13 public Drive folders; the large `.h5` files sit behind Drive's virus-scan page [S §3]. | **No data licence stated**; repository code is Apache-2.0 [S §4.1]. | Probably (shared publicly for reproduction) | **Unclear** | **Unclear** | ≈ 72.9 GB (`.h5`, rounded by Drive) plus ≈ 14.6 MB (`infoData.npy`) [S §6.3] | Not acquired. Only the repository's three test TRC files were inspected [S §7]. |
| FSHD/DM kinematics (`stanford_fair_fshd_dm`) | **Direct.** Zenodo DOI `10.5281/zenodo.13788592` [S §3]. | CC BY 4.0 [S §4.1]. | Yes | Yes; privacy and consent limits beyond copyright still apply [S §4.2] | Yes, with attribution | 1,818,107,919-byte zip (5.99 GB uncompressed) plus ≈ 0.42 MB [S §5.3] | Not acquired. Small files and one trial inspected [S §7]. |
| OpenCap LabValidation (`stanford_fair_opencap_labvalidation`); related, not on the FAIR page | **Registration.** SimTK account login; each package shows an "Apache 2.0 Use Agreement". Any acceptance step behind the login is **Not verified** [S §3]. | "Apache 2.0 Use Agreement" [S §4.1]. | Yes | The licence permits it; whether the video-release consent covers commercial ML training is **open** [S §4.2] | Yes, under Apache 2.0 conditions | With videos 19,051 MB; without videos 2,889 MB [S §6.5] | Not acquired (stopped at the login redirect). Package contents **Not verified** [S §3, §5.4]. |
| OpenCap Field Study (`stanford_fair_opencap_fieldstudy`); related, not on the FAIR page | **Registration** (as above) [S §3]. | "Apache 2.0 Use Agreement" [S §4.1]. | Yes | The licence permits it; consent scope under a "more restrictive IRB protocol" is **open** [S §4.2] | Yes, under Apache 2.0 conditions | 1,645 MB [S §6.5] | Not acquired. Package contents **Not verified** [S §5.5]. |

### 1b. Modalities, participants, activities and labels

| Dataset | Modalities | Participants | Activities | Annotations and scores |
|---|---|---|---|---|
| UI-PRMD | Vicon marker trajectories (39 Plug-in Gait markers, 100 Hz, mm) and Vicon model joint angles (39 triplets); Kinect v2 skeleton recorded with Brekel (22 joints, 30 Hz). No video, no timestamps, no confidence values [U §5.1]. | 10 healthy adults (5 F, 5 M); mean age 29.3 years (SD 5.85) [U §5.2]. | 10 rehabilitation exercises: deep squat, hurdle step, inline lunge, side lunge, sit to stand, standing active straight-leg raise and four shoulder exercises. Each was done 10 times correctly and 10 times deliberately "incorrectly" [U §5.3]. | Correct or incorrect per episode, from **performer intent** (not clinician-rated). **Algorithmic** quality scores in [0, 1] for 663 + 663 reduced Vicon repetitions (Gaussian-mixture log-likelihood; Liao et al. 2020). Which deviation an incorrect episode contains is not recorded [U §5.4]. |
| BioCV | 9 hardware-synchronised RGB cameras at 200 fps (resolution 1920×1080 in the article and 1920×1280 in the archive: discrepancy); Qualisys markers at 200 Hz with Visual3D joint centres; 4 in-floor force plates (1000 Hz per the archive); events; per-session camera calibrations; photogrammetry scans [B §5.1]. | 15 healthy adults: 8 F, 7 M (the article's Background says 7 F, 8 M); 26 ± 5 years according to a secondary source [B §5.2]. | Per participant: 5 maximal and 5 sub-maximal countermovement jumps (hands on the waist), 10 walks, 10 overground runs, one two-footed hopping trial (10 hops), 5 video-only trials, a static trial and calibration videos [B §5.3]. | **No** quality, deviation, clinical or risk labels. Instrumented events only: touch-down and toe-off (force- and mocap-based); jump `First_Movement` and `Stable` [B §5.4]. |
| KIMORE | Kinect v2: RGB video (reportedly 25 fps, low quality and with blurred faces, per a third party; **Not verified**), depth video (format **Not verified**), a 25-joint skeleton (metres, tracking state) with orientations and timestamps (~30 Hz), and physician-defined feature scripts [K §5.1]. | 78: 44 healthy controls (17 "expert" and 27 "non-expert" folders) and 34 patients (10 stroke, 16 Parkinson's disease, 8 low back pain). Age and sex distributions **Not verified** [K §5.2]. | Five low-back-pain rehabilitation exercises: lifting of the arms, lateral trunk tilt, trunk rotation, pelvis rotations and squatting (Es5) [K §5.3]. | Clinician questionnaire scores per recording: TS (0–50 according to third parties), PO and CF. Scoring rule, raters and reliability **Not verified**. No per-repetition, phase or deviation labels [K §5.4]. |
| AddBiomechanics | Optical markers and raw force plates; scaled OpenSim model; inverse kinematics and dynamics per frame; joint centres. IMU and EMG slots exist but were empty in the inspected files [S §5.1]. | 273 according to the paper and project page, 461 according to the FAIR page (unresolved); 73% male, 23% female; mean age 30.7 ± 15.8 years (range 6–84) [S §1.1, §5.1]. | 15 lab sources; "nine different activity types" (breakdown only in a figure, not transcribed). Includes running (Hamner 2013 at 2–5 m/s; Carter 2023 treadmill) and Uhlrich 2023: drop jumps, sit to stand, squats, asymmetric squats, walking and trunk-sway walking [S §5.1]. | No quality, deviation or risk labels. Trial names (vary by source), subject tags and force-quality flags [S §5.1, §7.2]. |
| Marker Enhancer data | **Synthetic** 3D "video keypoints" (20) and anatomical markers (43) generated from mocap, as HDF5 plus pickled `.npy`. No video or images [S §5.2]. | Paper: 1,176 subjects in 16 datasets; public portion: 13 datasets, 646 subjects; FAIR page: 1,071 [S §1.2]. Includes a preadolescent female ACL-prevention cohort (minors) [S §5.2]. | Public datasets: walking variants, running, cycling, karate, hamstring exercises, multi-activity and CMU mocap, plus the ACL cohort [S §5.2]. | None. |
| FSHD/DM kinematics | OpenCap smartphone-derived 3D keypoints (20, HRNet) and 43 augmented markers (TRC, 60 Hz); OpenSim inverse kinematics (35 coordinates). **No videos** [S §5.3]. | 129 (28 FSHD, 58 DM, 43 typical movement); 162 sessions; age 11–81 [S §5.3, §7.3]. | 10 m run, 10 m walk, timed up-and-go, 5× sit to stand, arm abduction, shoulder and elbow range of motion, 30 s toe stand, jump (160 trials). No squats and no drop jumps [S §5.3]. | Diagnosis group; clinician-scored timed function tests (unit not stated; seconds inferred); Brooke score; 34 video features [S §5.3]. |
| OpenCap LabValidation | Five iPhone 12 Pro videos (720×1280, 60 Hz; cameras at 0°, ±45° and ±70°); mocap at 100 Hz (31 markers plus 20 tracking markers); 3 force plates at 2000 Hz; EMG (10 muscles per the SimTK page, 16 per the paper); OpenSim results [S §5.4]. | 10 healthy adults (6 F, 4 M; 27.7 ± 3.8 years) [S §5.4]. | Walking (natural and with trunk sway), 5 squats (natural and asymmetric), 5 sit-to-stands (natural and with trunk flexion), 3 drop jumps (natural and asymmetric) [S §5.4]. | Instruction-based "natural" and "modified" conditions only [S §8.4]. |
| OpenCap Field Study | OpenCap two-camera OpenSim models, inverse kinematics and muscle-driven simulations. **No video** [S §5.5]. | 100 (41 F, 59 M; 29.6 ± 9.2 years, range 18–67) [S §5.5]. | Natural squats and asymmetric squats ("reduce the force under the left foot") [S §5.5]. | Instruction-based natural or asymmetric condition [S §5.5, §8.4]. |

---

## 2. Data-type matrix

Values: **Yes**, **No**, **Derived** (computed from another modality), **Synthetic** (generated, not measured), **Not verified**.

| Dataset | RGB video | Depth | Skeleton (sensor joints or keypoints) | Optical mocap markers | Kinematics (joint angles, IK, joint centres) | Force | Clinical scores |
|---|---|---|---|---|---|---|---|
| UI-PRMD | No | No | **Yes**: Kinect v2 (Brekel), 22 joints, parent-relative. Units are cm in the samples although the paper says mm [U §5.1, §7] | **Yes**: Vicon, 39 markers, 100 Hz | **Yes**: Vicon model angles, 117 channels, semantics undocumented ("tibia x" behaves like knee flexion) [U §5.5] | No | No (algorithmic scores only) |
| BioCV | **Yes**: 9 views, 200 fps | No | No | **Yes**: Qualisys, 200 Hz. The marker count disagrees between sources (38 + 8 clusters, 42, or 44 + 8) [B §5.6] | Joint centres only (Visual3D). No joint angles; OpenSim set-ups exist in the companion code [B §5.4] | **Yes**: 4 plates | No |
| KIMORE | **Yes** (details **Not verified**) | **Yes** (format **Not verified**) | **Yes**: Kinect v2, 25 joints, orientations, tracking state | No. The stereophotogrammetric validation was a separate study and is not included [K §5.1] | No. Feature scripts only; whether precomputed values are included is **Not verified** [K §5.1] | No | **Yes**: TS, PO, CF per recording |
| AddBiomechanics | No | No | No | **Yes** | **Yes**: OpenSim IK and ID, joint centres | **Yes**: 57.55 of 71.47 hours have force data [S §1.1] | No |
| Marker Enhancer data | No | No | **Synthetic**: 20 virtual keypoints | **Synthetic**: 43 virtual markers placed on scaled models | Not documented | No | No |
| FSHD/DM | No (only video-derived data) | No | **Derived**: OpenCap 3D keypoints (20, HRNet) | No. The 43 "augmented" markers are model-predicted, not optical [S §5.3] | **Yes**: OpenSim IK, 35 coordinates | No | Timed function tests and Brooke score (functional tests, not movement-quality ratings) |
| OpenCap LabValidation | **Yes**: 5 phones, 60 Hz | No | **Not verified** (package contents) | **Yes**: 100 Hz | **Yes**: OpenSim IK and ID (package contents **Not verified**) | **Yes**: 3 plates, 2000 Hz | No |
| OpenCap Field Study | No | No | **Not verified** (whether per-camera 2D keypoints are included is an open question [S §11]) | No | **Yes**: OpenSim IK and muscle-driven simulations | No | No |

Other channels: BioCV has camera calibrations, events and photogrammetry [B §5.1]; KIMORE has subject metadata (group, age, gender) [K §5.1]; LabValidation has EMG [S §5.4]; FSHD/DM has demographics, diagnosis and 34 features [S §5.3].

---

## 3. Activity coverage against MoveGuard priorities

Priorities from [AIS §6]. Each cell gives what exists and the main qualifier.

| Dataset | Squats | Jump landings | Running | Symmetry | Knee alignment | Hip and knee movement | Trunk movement | Balance and stabilisation | Consistency across repetitions |
|---|---|---|---|---|---|---|---|---|---|
| UI-PRMD | Deep squat (m01); sit to stand (m05); lunges partly [U §8.3] | None | None | Left/right comparison in the bilateral m01 and m05 [U §8.3] | Knee valgus is listed as a possible error for m01, m04 and m05, but **not labelled per episode**. Frontal-plane angles are only approximate (lateral knee markers, estimated hips) [U §5.3, §8.3] | Yes, 3D; hip centres must be estimated [U §8.1] | Yes, from trunk markers [U §8.3] | No balance task; single-leg stance phases only within m02 and m06 [U §8.3] | Yes: 10 repetitions per subject and condition [U §8.3] |
| BioCV | None | Countermovement jumps (hands on the waist) and two-footed hops; **no box drop landings** [B §9] | Overground; only the strides around the force plates are labelled [B §5.3, §8.3] | Landing contact asymmetry only if the feet land on separate plates (**Not verified**) [B §8.3] | A 2D frontal knee angle can be computed from reprojected joint centres as an error reference; no labels [B §8.3] | Yes [B §8.3] | Yes, with a caveat: the shoulder centre is non-standard [B §8.3] | Force-based `Stable` event after jumps, a different construct from MoveGuard's rule [B §8.3] | Across separate trials (5 per jump effort level), not repetitions in one recording [B §8.3] |
| KIMORE | Rehabilitation squat (Es5), about 75 recordings; frontal view inferred; median 5 repetitions [K §5.3, §8.3] | None | None | Knee flexion and knee-in asymmetry in Es5 [K §8.3] | Frontal knee metrics computable (view inferred, not verified); no labels [K §8.3] | Yes (Es5) | Es2 lateral tilt and Es3 rotation, which are not MoveGuard protocols; trunk lean in Es5 [K §8.3] | None | Mostly (3–7 repetitions); form drift rarely, because it needs ≥ 6 [K §8.3] |
| AddBiomechanics | Uhlrich 2023 squats and asymmetric squats; other squat sources not enumerated [S §5.1] | Uhlrich 2023 drop jumps; other jump sources not enumerated [S §8.3] | Hamner 2013 (2–5 m/s), Carter 2023 (treadmill) [S §5.1] | Yes: bilateral kinematics; instructed asymmetric squat [S §8.3] | Only through virtual camera projection [S §8.3] | Yes (IK) | Yes (lumbar coordinates; With_Arm variants) [S §8.3] | Not enumerated | Where repeated trials exist |
| Marker Enhancer data | Not assessed for product use: no data licence and synthetic keypoints [S §10]. The paper's "Other" category (58% of its full, partly unreleased data) includes squatting, jumping and balancing [S §5.2] | | Two running datasets [S §5.2] | | | | | | |
| FSHD/DM | None | `jump`, 160 trials; whether countermovement or vertical jump is **Not verified** [S §5.3, §11] | 10 m overground run [S §5.3] | Bilateral kinematics | Only through virtual camera projection [S §8.3] | Yes | Trunk-lean features [S §8.3] | 30 s toe stand (clinical cohort) [S §5.3] | Mostly single trials per activity [S §5.3] |
| OpenCap LabValidation | 5 natural and 5 asymmetric squats [S §5.4] | 3 natural and 3 asymmetric drop jumps [S §5.4] | None | Instructed asymmetry in squats and drop jumps [S §5.4] | Real 0° frontal video with mocap; no valgus labels [S §8.3, §8.4] | Yes | Trunk-sway walking; trunk-flexion sit to stand [S §5.4] | None | 5 squats per condition |
| OpenCap Field Study | Natural and asymmetric squats, 100 people [S §5.5] | None | None | Instructed squat asymmetry [S §5.5] | No video | Yes (IK) | Not documented | None | Not documented |

**Not covered by any dataset:** single-leg squats and pelvic drop [U §8.3, B §8.3, K §8.3, S §10]; box drop landings recorded on phone video outside a lab (only LabValidation has phone video of drop jumps, in a lab, n = 10) [S §5.4]; treadmill running of 30 s or more on phone video [B §8.3, S §8.3]; dedicated balance tasks other than FSHD/DM's toe stand; and all of these in home or gym conditions.

---

## 4. Task support matrix

Tasks from [AIS §9] plus markerless validation [AIS §2B]. A task is supported only by **genuine** labels; heuristic or derived segments are never ground truth [MLA §3, §6].

### 4.1 Overview

| Dataset | 1. Exercise classification | 2. Phase detection | 3. Quality classification | 4. Observable deviation classification | 5. Risk categorisation | 6. Markerless validation |
|---|---|---|---|---|---|---|
| UI-PRMD | Partial (own domain) | Partial | Partial (pretraining or benchmark only) | **No** (as provided) | **No** | **No** |
| BioCV | Weak, research only | Evaluation only (research) | **No** | **No** | **No** | **Yes** (research only) |
| KIMORE | Partial, blocked by access | **No** (native) | Limited (rehabilitation scoring), blocked by access | **No** | **No** | **No** (agreement study only) |
| AddBiomechanics | Partial | Yes, as reference (force plates) | **No** | Limited (instruction-based, Uhlrich 2023) | **No** | **No** |
| Marker Enhancer data | Not recommended | **No** | **No** | **No** | **No** | **No** |
| FSHD/DM | Partial | **No** genuine labels | **No** | **No** | **No** | **No** |
| OpenCap LabValidation | Partial | Yes, as reference (force plates) | **No** | Limited (instruction-based) | **No** | **Yes, in principle** (evaluation only, n = 10) |
| OpenCap Field Study | Squat only | **No** genuine labels | **No** | Limited (instruction-based asymmetry) | **No** | **No** |

### 4.2 Reasons per task

**1. Exercise classification.** Exercise identity is a genuine label wherever it comes from file names, folders, trial names or activity codes.

| Dataset | Reason |
|---|---|
| UI-PRMD | Ten labelled exercises with about 200 episodes per exercise per system. Only the deep squat overlaps MoveGuard's protocols. Inputs are 3D mocap or Kinect skeletons, not MediaPipe, so a domain gap remains [U §8.4]. |
| BioCV | Five classes (maximal and sub-maximal jump, walk, run, hop); only jump and run overlap; 15 people; the licence forbids product use [B §8.4]. |
| KIMORE | Five reliable classes from the folder structure; only the squat overlaps; the others could at most serve as other-movement examples [K §8.4]. Unavailable [K §3]. |
| AddBiomechanics | Labels exist only as trial names, which vary by source lab. Covers squat (Uhlrich), jump (Uhlrich drop jumps) and running (Hamner, Carter) [S §8.4]. |
| Marker Enhancer | Synthetic keypoints and no data licence [S §5.2, §10]. |
| FSHD/DM | Activity codes; run and jump overlap; clinical cohort [S §5.3, §8.4]. |
| LabValidation | Trial names; squat and drop jump overlap [S §8.4]. |
| Field Study | Squats only [S §5.5]. |

**2. Movement-phase detection.** Within-repetition phases (descent, bottom, ascent; flight, contact, stabilisation) need genuine annotations or instrumented events.

| Dataset | Reason |
|---|---|
| UI-PRMD | Episode boundaries exist, but they are back-to-back cut points and the reduced set is re-trimmed. **No within-repetition phase labels** [U §5.4, §8.4]. |
| BioCV | Instrumented events give genuine phase boundaries (touch-down, toe-off, first movement, stabilisation; take-off and landing can be derived from force). Useful to evaluate MoveGuard's segmentation; product training not permitted [B §8.4]. |
| KIMORE | No phase or repetition labels. Third-party repetition times exist but carry no licence [K §8.4]. |
| AddBiomechanics, LabValidation | Force plates give ground-truth contact, initial contact, flight and stance for jumps and running. Frames flagged in `missing_GRF_reason` must be excluded; in one inspected subject about 38% of frames had untrustworthy dynamics. Squat phases come from kinematics only [S §7.2, §8.4]. |
| FSHD/DM, Field Study | No force plates are listed among their contents [S §5.3, §5.5], so phases could only be derived from kinematics, which is not ground truth (inference). |
| Marker Enhancer | No phase labels are documented [S §5.2]. |

**3. Movement-quality classification.** Labels must be genuine and on a compatible scale. Scales are never pooled [MLA §6].

| Dataset | Reason |
|---|---|
| UI-PRMD | Binary correct/incorrect is a **performer-intent** label from healthy subjects. The continuous scores are algorithmic pseudo-labels; each incorrect score depends on the index-paired correct repetition, and 79 of 663 incorrect repetitions score inside the correct range. Usable for pretraining or benchmarking, **not** as clinical ground truth; training to predict them would be partly circular [U §5.4, §8.4]. |
| KIMORE | Continuous clinician scores per recording against rehabilitation goals for low back pain, not MoveGuard definitions. About 75 squat recordings; quality is confounded with patient-versus-healthy group [K §8.4]. |
| All others | No quality ratings, physiotherapist scores or rubric [B §8.4, S §8.4]. |

**4. Observable deviation classification.** Requires labels of specific deviations (MoveGuard taxonomy) from genuine annotation.

| Dataset | Reason |
|---|---|
| UI-PRMD | Table 1 of the paper lists the possible deviations per exercise, but **which deviation each incorrect episode contains is not recorded**. New expert annotation of the Vicon kinematics could create such labels [U §8.4, §10]. |
| BioCV | No deviation labels; healthy participants with natural variation only [B §8.4]. |
| KIMORE | No deviation labels; the CF score is an aggregate whose sub-items are not provided [K §8.4]. |
| AddBiomechanics, LabValidation, Field Study | Only instruction-based conditions performed deliberately by healthy adults: asymmetric squat, asymmetric drop jump, trunk-sway walking, trunk-flexion sit to stand. **No knee valgus or medial-collapse labels** [S §8.4]. |
| FSHD/DM, Marker Enhancer | None [S §8.4]. |

**5. Risk categorisation.** No dataset has injury outcomes or clinical risk labels. Diagnosis groups (KIMORE, FSHD/DM) and rehabilitation scores are not risk labels, and using them as such would be indefensible [U §8.4, B §8.4, K §8.4, S §8.4]. The task stays untrained [MLA §6, MODEL].

**6. Markerless validation (MediaPipe against a reference).**

| Dataset | Reason |
|---|---|
| BioCV | **Yes; it was built for this.** Video and mocap are hardware-synchronised at 200 Hz with 9 calibrated views. With the updated calibration, video-to-mocap alignment error is 2.3–3.0 mm above the plates and 3.6–4.3 mm overall. Research only [B §8.4, §8.5]. |
| LabValidation | **Yes, in principle.** Phone video at 0°, ±45° and ±70° with synchronised mocap, force plates and EMG. n = 10; package structure, calibration files and synchronisation details **Not verified**; phones fixed in a lab [S §8.5]. |
| UI-PRMD | No video. The Kinect skeleton is not synchronised with Vicon and needs forward kinematics with an unconfirmed convention [U §8.5]. |
| KIMORE | No mocap reference; the Kinect skeleton is itself a markerless estimate. Supports only an agreement study between two markerless systems [K §8.5]. |
| AddBiomechanics, Marker Enhancer, FSHD/DM, Field Study | No raw video (mocap only, synthetic keypoints, or OpenCap-derived keypoints only) [S §8.5]. |

---

## 5. Joint and marker compatibility

MoveGuard's canonical topology is the MediaPipe 33-landmark set; sources fill only the joints they genuinely provide [MLA §4]. Two subsets matter most:

- `REQUIRED_FOR_ANALYSIS` = shoulders 11–12 plus the lower limb 23–32 (hips, knees, ankles, heels, foot index) [AS §2]. `FULL_BODY_GATE` adds landmark 0 (nose) [AS §2].
- `MG15`, the cross-source core set used by cross-dataset models: nose or head, shoulders, elbows, wrists, hips, knees, ankles and foot tips [MLA §4].

### 5.1 Mapping

"proxy" means only an approximate substitute exists. Each substitution must be explicit and documented in the adapter; none may be silent [AIS §5].

| MediaPipe landmark | MG15 | UI-PRMD Vicon (39 markers) [U §8.1] | UI-PRMD Kinect (Brekel 22, after forward kinematics) [U §8.1] | BioCV markers and Visual3D joint centres [B §8.1] | KIMORE Kinect v2 (25) [K §8.1] | OpenCap keypoints (20) [S §8.1] | OpenCap augmented markers (43) [S §8.1] | AddBiomechanics joint centres (No_Arm) [S §8.1] |
|---|---|---|---|---|---|---|---|---|
| 0 nose | head | Missing; head-marker proxy only (LFHD, RFHD, LBHD, RBHD) | Missing; Head / Head tip proxy only | **Missing** (no head markers) | Missing; Head (head centre) proxy only | Missing (Neck only) | Missing (C7 only) | Missing |
| 1–10 eyes, ears, mouth | — | Ears approximate from head markers; rest missing | Missing | Missing | Missing | Missing | Missing | Missing |
| 11, 12 shoulders | yes | LSHO, RSHO (surface markers) | Joints 8, 12 ("upper arm") | Joint centre 2.5 cm below the acromion (non-standard), or acromion markers | 4 ShoulderLeft, 8 ShoulderRight | LShoulder, RShoulder | Shoulder `_study` markers | Missing in No_Arm (With_Arm adds arm joints; **Not verified**) |
| 13, 14 elbows | yes | LELB, RELB (lateral) | 9, 13 ("forearm") | Epicondyle midpoint | 5, 9 | LElbow, RElbow | Lateral/medial midpoint | Missing (No_Arm) |
| 15, 16 wrists | yes | Midpoint of the two wrist markers | 10, 14 ("hand") | Styloid midpoint | 6, 10 | LWrist, RWrist | Lateral/medial midpoint | Missing (No_Arm) |
| 17–22 hand points | — | Index approximate (LFIN, RFIN) | Missing | Missing | Index and thumb approximate (HandTip, Thumb) | Missing | Missing | Missing |
| 23, 24 hips | yes | **No marker**: hip joint centres must be estimated from the pelvis markers; leg length and joint widths not provided | 15, 19 ("upper leg") | Bell et al. regression from ASIS and PSIS | 12, 16 (definition differs; offset must be measured) | LHip, RHip (COCO-style surface keypoints) | HJC `_study` markers | Anatomical hip joint centres |
| 25, 26 knees | yes | LKNE, RKNE (**lateral** markers) | 16, 20 ("lower leg") | Epicondyle midpoint | 13, 17 | LKnee, RKnee | Epicondyle midpoint | `walker_knee` |
| 27, 28 ankles | yes | LANK, RANK (**lateral** malleolus) | 17, 21 ("foot") | Malleolus midpoint | 14, 18 | LAnkle, RAnkle | Malleolus midpoint | Ankle |
| 29, 30 heels | — | LHEE, RHEE | **Missing** | HEEL markers (on the shoe) | **Missing** | LHeel, RHeel | Calcaneus markers | Calcaneus body (approximate) |
| 31, 32 foot index | foot tips | LTOE, RTOE (approximate) | 18, 22 ("leg toes", approximate) | TOE marker or MTP midpoint (approximate) | 15, 19 Foot (approximate; not the toe tip) | LBigToe, RBigToe (approximate) | Toe markers | MTP (approximate) |
| **`REQUIRED_FOR_ANALYSIS` coverage** | | All 12; hips estimated; knees and ankles are lateral surface points | 10 of 12 (no heels) | All 12; shoulders and hips approximate | 10 of 12: 8 direct, 2 approximate, no heels | All 12 | All 12 | Lower limb only; With_Arm or marker substitutes needed for shoulders |
| **MG15 coverage** | | 14 of 15; head by proxy | 14 of 15; head by proxy | 14 of 15; no head | 14 of 15; head by proxy | 14 of 15; no head | 14 of 15; no head | Lower body only (No_Arm) |

Notes:
- UI-PRMD Kinect joint positions are inferred from offset magnitudes in the samples, and global positions need forward kinematics under an Euler convention that is not settled. The authors state that their own visualiser "is not entirely correct for all lower body joints" [U §5.5, §5.7].
- OpenCap LabValidation provides phone video, so MediaPipe can be run on it directly. Its mocap marker set covers metatarsal heads, calcanei, both malleoli, both femoral epicondyles, ASIS, PSIS, sternoclavicular joints, acromia, humeral epicondyles, radial and ulnar styloids and C7 [S §5.4].
- **No source provides landmark 0 (nose).** `FULL_BODY_GATE` cannot be satisfied by any non-video source as specified. Adapters must bypass the gate explicitly and must never synthesise a nose [U §8.1, B §8.1, K §8.1, S §8.1]. The running-direction rule (`nose.X − midEar.X`) cannot be computed either; use pelvis or foot direction instead [B §8.1, S §8.1].
- **Definitional offsets must be measured, not assumed.** MediaPipe and COCO hip points are not anatomical hip joint centres; knee and ankle keypoints are not epicondyle or malleolus midpoints; MediaPipe "foot index" is neither the MTP joint centre nor the Kinect "Foot" [S §8.1, K §8.1]. On the BioCV cohort, other detectors placed the hip 29–53 mm from the marker-based centre (more lateral and inferior) and the knee about 20–30 mm below it (Needham et al. 2021); similar biases are plausible for MediaPipe but unmeasured [B §8.1].
- *Recommendation (for ml-foundation and ml-train-eval).* The MG15 head slot is missing or only a proxy in every source except phone video. Cross-dataset models should treat it as optional (masked when absent) or use the 14 non-head joints, rather than fill it.

### 5.2 Coordinate systems, units, rates and confidence

| Representation | Units | Axes and origin | Rate and time base | Confidence semantics |
|---|---|---|---|---|
| MoveGuard: MediaPipe image landmarks | Normalised [0, 1] of the raw (unmirrored) frame; analysis in pixel space | x right, y down; left/right anatomical [AS §1] | Resampled to a uniform 30 Hz grid [AS §3] | `visibility` in [0, 1]; usable at ≥ 0.5 [AS §3] |
| MoveGuard: MediaPipe world landmarks | Metres | Origin at the hip midpoint; +y down ([reference note](../reference/mediapipe-pose.md) §8) | As above | Same visibility as the image landmarks |
| UI-PRMD Vicon | mm | Global lab frame, z up; in the sampled trials the subject faced about +x with the left side toward +y; position varied by more than 1 m between trials [U §5.5] | 100 Hz; **no time column** [U §5.1] | None. Missing values appear as exact zeros, but structural zeros also exist [U §5.7] |
| UI-PRMD Kinect (Brekel) | cm in the samples; the paper says mm (open question) [U §5.7] | +X right, +Y up, +Z toward the viewer; waist absolute, other joints parent-relative [U §5.1, §5.5] | 30 Hz; no time column; not trimmed to a common time base with Vicon [U §5.3] | None |
| BioCV | mm | z up, floor in the x–y plane; origin from the Qualisys L-frame (centre of the force plates in a pre-release paper; **Not verified** for the published data); walkway axis **Not verified** [B §5.5] | Video and mocap frame-locked at 200 Hz (frame n = frame n; mocap lags by less than one frame); force 1000 Hz per the archive [B §5.1, §5.5] | Marker gaps longer than 10 frames left unfilled [B §5.10] |
| KIMORE (Kinect v2 camera space) | Metres | Origin at the IR sensor; X toward the sensor's left; Y up (depends on sensor tilt); Z out of the sensor; right-handed [K §5.5] | ~30 Hz; timestamps in 100 ns ticks; RGB reportedly 25 fps; skeleton–video synchronisation **Not verified** [K §5.1, §8.2] | Tracking state 0/1/2 (not tracked, inferred, tracked); **not a probability** [K §5.5, §8.2] |
| AddBiomechanics | m, rad, N | Y up, X progression, +Z right in the samples; per-lab conventions not documented [S §5.1] | ~100 Hz, varying by source [S §5.1] | `missing_GRF_reason` per frame; marker RMS and residuals [S §7] |
| OpenCap TRC files (FSHD/DM; Marker Enhancer test data) | m (IK in degrees) | Y up, +Z right; FSHD/DM origin at the floor; Marker Enhancer test origin not at floor level [S §7.4, §7.5] | 60 Hz [S §5.3, §7.5] | None documented |
| OpenCap LabValidation video | Pixels, 720×1280 | Phones 1.5 m high, 3 m from the plate centre, at 0°, ±45°, ±70° [S §5.4] | Video 60 Hz, mocap 100 Hz, force 2000 Hz; calibration and synchronisation **Not verified** [S §5.4, §8.5] | — |

Consequences for adapters [MLA §4; AIS §5]:
1. **Up axis differs** (z up: Vicon and BioCV; y up: Kinect and OpenSim; y down: MediaPipe). Normalise into the body frame (hip-centred, scaled by torso length, hip line → +x, up → +y) and keep the original coordinates [MLA §4].
2. **2D pixel features** (frontal knee angle, trunk lean against the image vertical, separation ratios) need real video or a virtual camera projection. Projections are derived or synthetic data and must be labelled as such [U §8.2, S §8.2, AIS §15].
3. **3D vector angles** transfer once the joints exist, because MoveGuard's world-landmark metrics are orientation-free [AS §1, U §8.2, S §8.2].
4. **Time.** Generate timestamps where none exist (frame index / nominal rate) and resample to 30 Hz. Align by time, not frame index, when rates differ (KIMORE RGB at a reported 25 fps against a ~30 Hz skeleton) [U §8.2, K §8.2].
5. **Confidence** semantics are not interchangeable. Never map Kinect tracking states, mocap gaps or zero-coded values onto MediaPipe visibility silently; each adapter documents its rule [MLA §4, K §8.2, U §8.2].
6. **Left/right** is anatomical in every source, but MediaPipe left/right swaps must be checked, especially in side and rear views [B §8.2].

---

## 6. Label compatibility

### 6.1 Label inventory

| Dataset | Label | What it represents | Scale | Produced by | Granularity |
|---|---|---|---|---|---|
| UI-PRMD | Exercise m01–m10 | Exercise identity | 10 classes | Authors (file names) | File |
| UI-PRMD | Correct / incorrect | Intent to perform optimally or "arbitrarily in a suboptimal manner"; error type not recorded | Binary | The performer (healthy, deliberate) | Episode |
| UI-PRMD | Quality score | Log-likelihood under a model of correct repetitions, logistic-mapped | [0, 1]; each incorrect score depends on the paired correct repetition | Algorithm (Liao et al. 2020) | Reduced repetition (Vicon) |
| UI-PRMD | Episode boundaries | Cut points, not motion onsets | Frame indices | Authors (method undocumented) | Episode |
| BioCV | Activity tag | Activity identity | CMJM, CMJS, WALK, RUN, HOP (plus video-only `ML_*`) | Authors | Trial |
| BioCV | Gait events | Touch-down and toe-off | Times and frames | Visual3D, from force plates and mocap | Event |
| BioCV | Jump events | `First_Movement`; `Stable` (vertical force within 3 SD of body weight) | Times and frames | Visual3D, force-based | Event |
| KIMORE | Exercise Es1–Es5 | Exercise identity | 5 classes | Folder structure | Session |
| KIMORE | TS, PO, CF | Clinician questionnaire rating of rehabilitation exercise performance | TS 0–50 (third parties); PO and CF ranges **Not verified** | Clinicians (three, according to one third-party source) | Recording |
| KIMORE | Group | Diagnosis or expertise | CG-E, CG-NE, GPP-S, GPP-P, GPP-B | Authors | Subject |
| AddBiomechanics | Trial name | Activity, free text per source lab | Varies | Source labs | Trial |
| AddBiomechanics | Force data and `missing_GRF_reason` | Ground contact and data trustworthiness | Per frame | Processing pipeline | Frame |
| FSHD/DM | Activity code | Activity identity | 9 codes | Authors | Trial |
| FSHD/DM | Diagnosis | FSHD, DM or typical | 3 classes | Clinical | Participant |
| FSHD/DM | Timed function tests, Brooke score | Time to complete tests; upper-limb function | Unit not stated (seconds inferred); Brooke observed 3–6 | Clinicians | Session |
| OpenCap Lab / Field | Natural or modified | Instructed modification (for example "reduce the force under the left foot") | Binary per trial type | Instruction | Trial |
| MoveGuard collection (planned) | Reviewer annotations | Observable deviations (the 12 `ErrorTagId`s) plus `correct_or_expected`, `insufficient_evidence`, `unreliable_tracking`, `unclassifiable`; quality on the guide's scale; phases; confidence | Defined in `docs/ANNOTATION_GUIDE.md` | Qualified reviewers, double-annotated subset, adjudicated [MLA §9] | Repetition and recording |

Third-party labels on KIMORE are **not official** and must not be used: repetition times by Abedi et al. (no licence), Rehab-Pile's 0–100 rescaling and binary labels, automated pseudo-labels, and EGCN++'s two-level label [K §5.4].

### 6.2 Labels that may be pooled, and the conditions

1. **Exercise identity at a coarse canonical level**, through the explicit mapping tables in `ml/moveguard_ml/labels/`, keeping the original label and the variant as separate fields:
   - squat: UI-PRMD deep squat, KIMORE rehabilitation squat, OpenCap natural squats, MoveGuard squat;
   - jump: BioCV countermovement jump and hop, OpenCap drop jump, FSHD/DM jump, MoveGuard jump landing;
   - running: BioCV overground run, Hamner 2013 and Carter 2023, FSHD/DM 10 m run, MoveGuard treadmill run.

   Conditions: for exercise classification only; MG15 input; results reported per dataset as well as pooled; "incorrect", "asymmetric" or "modified" variants are never turned into separate exercise classes. Variants that change mechanics (deep against rehabilitation squat; drop jump against countermovement jump against hop; overground against treadmill) are kept and can be used to stratify evaluation [U §8.4, B §8.4, K §8.4, S §8.4].
2. **Instrumented contact events** (initial contact, toe-off, flight) from BioCV, AddBiomechanics and OpenCap LabValidation, for phase-detection **evaluation** — only if MoveGuard recomputes the events from raw force with one documented threshold instead of mixing each dataset's own event definitions, and excludes frames flagged in `missing_GRF_reason` [B §8.3, S §7.2, §8.4]. BioCV remains research-only.
3. **Reference joint angles** across mocap datasets — only when recomputed from joint centres with MoveGuard's own definitions [AS §7], recording the joint-centre method (Bell regression, HJC markers, estimated Plug-in Gait centres). OpenSim IK angles and 3-point keypoint angles must not be mixed: in one FSHD/DM sample they differed by 6–8° on average and the keypoint angle underestimated peak flexion [S §7.4, §8.2].
4. **MoveGuard reviewer annotations** made with the same guide version and taxonomy, across MoveGuard sessions and across public recordings re-annotated by MoveGuard reviewers, but only where the dataset's licence permits the purpose: UI-PRMD yes; BioCV research only; KIMORE only with the owners' written permission [U §10, B §10, K §10].
5. **The asymmetric-squat instruction** shared by OpenCap LabValidation and the Field Study ("reduce the force under the left foot"), as a separate "instructed asymmetry" research task. AddBiomechanics Uhlrich 2023 is the LabValidation mocap, so those participants must be de-duplicated [S §5.4, §5.5, §9].

### 6.3 Labels that must never be pooled

1. **UI-PRMD algorithmic scores with KIMORE clinician scores.** Different constructs, producers, scales and populations [U §5.4, K §5.4].
2. **Any quality labels across datasets into one target**: UI-PRMD correct/incorrect (deliberate performer intent), KIMORE TS/PO/CF (rehabilitation questionnaire per recording) and MoveGuard reviewer quality (guide scale). No common normalised scale is to be invented for joint training [MLA §6].
3. **Diagnosis or group labels** (KIMORE groups, FSHD/DM diagnosis) with any quality, deviation or risk label. A model could learn the diagnosis instead of the movement [K §8.4, S §8.4].
4. **Deliberate or instructed performances with natural-variation deviation labels.** UI-PRMD "incorrect" episodes and OpenCap modified trials are not natural faults and are not clinically rated; asymmetric loading is not knee valgus. They may be separate tasks, never deviation ground truth [U §9, S §8.4, S §9].
5. **Anything as a risk label.** No dataset has injury outcomes [all dossiers §8.4].
6. **FSHD/DM timed tests or Brooke scores with quality labels.** They measure function in a clinical cohort [S §8.4].
7. **Event definitions that measure different constructs.** BioCV `Stable` (force within 3 SD of body weight) is not MoveGuard's `time_to_stabilize` (hip-speed rule) [B §8.3]; force-based and kinematic initial contact are not interchangeable without documented comparison.
8. **Third-party KIMORE labels** (§6.1) with anything [K §5.4].
9. **Derived or synthetic 2D data with real phone-camera MediaPipe landmarks in evaluation.** Virtual-camera projections of mocap and the Marker Enhancer's synthetic keypoints stay tagged; results on them are never reported as MoveGuard performance [U §10, S §10, AIS §15, MLA §0].
10. **Confidence channels.** Kinect tracking states, mocap gaps or zeros, and MediaPipe visibility are not one quantity [K §8.2, U §8.2, MLA §4].

### 6.4 Participant overlap (leakage risk)

- AddBiomechanics Uhlrich 2023 **is** the OpenCap LabValidation mocap [S §9].
- Marker Enhancer Dataset0 (Falisse 2017) and Dataset26 (Lencioni 2019) are also AddBiomechanics sources [S §9].
- The session behind the Marker Enhancer test TRC files is not documented [S §7.5].

Split by participant across all Stanford sources, with an identity map that links these records before any split is drawn [S §9; MLA §7].

---

## 7. Licensing implications for a product model

The registry's licence gate refuses datasets for `product` experiments when product use is `no` or `unclear`, unless a recorded override exists [MLA §0; ml-foundation brief]. The classification below follows the licence texts quoted in the dossiers. It is **not legal advice**; legal review is needed before any product model ships.

### 7.1 Licence classes

| Dataset | Licence as published | Research | Product training | Redistribution | Conditions | Recommended licence-gate values (*Recommendation*) |
|---|---|---|---|---|---|---|
| UI-PRMD | PDDL 1.0 | Yes | Yes | Yes | None legally; citation requested. Figure 3 of the article is Vicon copyright and must not be reused. The MATLAB visualiser has no clear licence [U §4]. | research yes · product yes · redistribution yes · `not_acquired` |
| BioCV | Custom DUA, all rights reserved | Yes, after approval | No | No | Research only; no identification of participants; no frames outside the research team; cite article and dataset DOIs [B §4]. | research yes (after approval) · product no · redistribution no · `not_acquired` |
| KIMORE | None | Not formally licensed | Not granted | Not granted | Health data, a special category under the GDPR; consent scope unknown; unofficial copies carry no owner licence [K §4, §9]. | research unclear · product unclear · redistribution unclear · `blocked` |
| AddBiomechanics | CC BY 4.0 | Yes | Yes as published | Yes, with attribution | Cite the ECCV paper and credit uploaders (`LICENSE.txt`, `DATA_CITATIONS.txt`); only 4 of 15 source licences checked (Hamner 2013 "MIT Use Agreement"; Carter CC BY 4.0; Camargo 2021 Part 1 CC BY 4.0; Uhlrich 2023 Apache 2.0); the web-service terms say "can't be used for diagnostics or any other clinical purposes" and their effect on the data is unclear [S §4.1, §4.2]. | research yes · product yes for the 4 checked sources and unclear for the other 11 until checked · redistribution yes · `not_acquired` |
| Marker Enhancer data | None stated | Probably | Unclear | Unclear | Contains derivatives of third-party datasets and minors' data; metadata are pickles [S §4.2, §5.2]. | research unclear · product unclear · redistribution unclear · `not_acquired` |
| FSHD/DM | CC BY 4.0 | Yes | Yes | Yes, with attribution | Cite the Zenodo DOI and the NEJM AI paper; clinical cohort, so privacy and consent limits beyond copyright apply [S §4.2]. | research yes · product yes · redistribution yes · `not_acquired` |
| OpenCap LabValidation | "Apache 2.0 Use Agreement" | Yes | The licence permits it | Under Apache 2.0 conditions | Keep the licence and notices; state changes; cite the PLOS paper. A software licence applied to identifiable video of people: whether the consent covers commercial ML training is **open** [S §4.2, §10]. | research yes · product unclear until consent scope is confirmed · redistribution: do not redistribute videos (privacy) · `not_acquired` |
| OpenCap Field Study | "Apache 2.0 Use Agreement" | Yes | The licence permits it | Under Apache 2.0 conditions | Consent scope under the "more restrictive IRB protocol" is **open** [S §4.2]. | research yes · product unclear until consent scope is confirmed · redistribution yes · `not_acquired` |
| MoveGuard collection (planned) | Participant consent under an approved protocol | Per consent | Only recordings whose participant consented to product-model training | No (not by default) | [RESEARCH_COLLECTION_PROTOCOL.md](../RESEARCH_COLLECTION_PROTOCOL.md) | Consent scope recorded per participant and enforced by the loader |

**Registry values today.** The registry (`registry_version` 2026-12-15.1) records the permissions as written in the licences. It sets product use to `true` for AddBiomechanics, OpenCap LabValidation and the OpenCap Field Study, and lists the open points above as ambiguities. The recommendation column is stricter for these three datasets: per-source gating for AddBiomechanics, and `unclear` for the OpenCap packages until the consent scope is confirmed. The licence gate enforces the registry values until the registry owner changes them.

### 7.2 Implications

1. **What a product model may train on today, as published:** UI-PRMD, FSHD/DM and the four checked AddBiomechanics sources. Everything else needs clarification first or is blocked.
2. **None of these product-eligible sets has phone video with MoveGuard labels.** Public data can serve pretraining, feature checks and reference kinematics; quality and deviation models for the product need the MoveGuard collection (§8).
3. **BioCV results stay in research.** Models or thresholds tuned on BioCV may not ship without permission; aggregate results need permission before publication; derived data (MediaPipe landmarks from BioCV video, reprojected joint centres, features) should be assumed to count as the dataset: not redistributed, and not kept after the project without permission [B §4, §10, §11].
4. **KIMORE stays blocked** whatever licence labels the unofficial copies show [K §4, §6].
5. **Attribution.** CC BY 4.0 needs credit, a licence link and an indication of changes; Apache 2.0 needs the licence and notices kept and changes stated; PDDL needs nothing legally, but citing is good practice and supports traceability [S §4.1, U §4]. Model cards record the training data and its licence class, and the API loads only registry entries whose licence class permits product use [MLA §8].
6. **Code licences.** Do not copy GPL-3.0 code into product code: the BioCV companion code (mc_core contains GPL-3.0 code; repository licences otherwise **Not verified**) and the AddBiomechanics software (GPL-3.0) [B §4, S §4.1]. The BioCV calibration format is simple enough to reimplement [B §4].
7. **Security.** The Marker Enhancer metadata are pickled Python objects; never load them with `allow_pickle=True` outside a sandbox [S §5.2].

### 7.3 What needs clarification

**Questions to dataset owners**, in order of impact on product use:

| # | Dataset | Question | Why it matters | Ref |
|---|---|---|---|---|
| 1 | OpenCap LabValidation and Field Study | Do the video-release consents cover commercial ML training and product development? Are camera intrinsics, extrinsics and video–mocap synchronisation included? | Decides product eligibility and whether validation is feasible | [S §11 item 5] |
| 2 | AddBiomechanics | Do all 15 source licences permit relicensing under CC BY 4.0, including commercial use and model training? Does the "clinical purposes" clause apply to downloaded data? Why are 52 `.b3d` files empty? | Decides product eligibility for 11 sources | [S §11 item 2] |
| 3 | BioCV | Does internal validation by a commercial organisation count as "research purposes"? May models, thresholds or aggregate results derived from it be used or published? Are derived data "the dataset"? May contracted reviewers view the videos? What retention and security obligations apply? | Decides whether BioCV can be used at all, and how results may be used | [B §11, Q1–Q6] |
| 4 | KIMORE | Has it been withdrawn or moved? What terms apply to research, commercial use, model training and derived data? Does the consent cover secondary or commercial use? Were the third-party copies authorised? | No use is possible without answers | [K §11, Q1–Q3] |
| 5 | Marker Enhancer | Which licence covers the Drive-hosted data? What consent covers the minors' data? Can metadata be provided without pickles? | Decides any use | [S §11 item 3] |
| 6 | FSHD/DM | Do the consents allow commercial use and model training? Is the jump a countermovement or vertical jump? | Consent beyond copyright; protocol mapping | [S §11 item 4] |
| 7 | UI-PRMD | Is the Zenodo deposit official? Does the IRB consent cover public release and commercial use? Kinect units, Euler convention and Vicon angle meanings? | Good practice; needed before using Kinect or Vicon angles as reference | [U §11] |
| 8 | Stanford FAIR Center | Collection-level licence and citation; reconcile participant counts | Documentation | [S §11 item 1] |

**Decisions for the MoveGuard owner and legal review** (agents must not take these steps):
1. Approve sending the BioCV access request, describing MoveGuard truthfully as a commercial product and including the questions above [B §3].
2. Create a SimTK account and read and accept the OpenCap use agreement, if the terms are acceptable [S §3, §10].
3. Decide whether to contact the KIMORE owners [K §3].
4. Legal review of: software-style licences applied to human-movement data; acceptance of residual risk for unchecked AddBiomechanics sources; attribution wording for model cards; the GDPR position on any health-related public data.
5. Name the institution and ethics committee for the MoveGuard research collection and submit the protocol (§8).

---

## 8. Gaps and what the MoveGuard collection must produce

### 8.1 Gaps

| Gap | Evidence | What the collection must provide |
|---|---|---|
| Observable deviation labels (for example knee valgus in squats and landings) from phone-camera views | No dataset has them; UI-PRMD lists valgus as a possible error but does not label it [U §5.3, §8.4]; no valgus labels in any Stanford set [S §8.4] | Per-repetition physiotherapist labels with the MoveGuard taxonomy, side, evidence frames, severity and confidence, plus the status options for insufficient evidence and unreliable tracking [MLA §9] |
| Movement-quality labels on MoveGuard's protocols | KIMORE scores rate rehabilitation exercises; UI-PRMD scores are algorithmic [K §8.4, U §8.4] | Quality ratings on the scale defined in `docs/ANNOTATION_GUIDE.md` |
| Inter-rater reliability | No dataset reports reliable movement-quality labels [S §9]; KIMORE's reliability is **Not verified** [K §5.4]; UI-PRMD has no raters [U §9] | A double-annotated subset with agreement statistics and adjudication [MODEL; MLA §9] |
| Single-leg squat and pelvic drop | Absent from all sources [U §8.3, B §8.3, K §8.3, S §10] | Single-leg squat recordings in frontal view (pelvic drop), plus sagittal |
| Jump landings with natural variation on phone video | BioCV has countermovement jumps with hands on the waist [B §9]; LabValidation has 10 healthy adults in a lab [S §5.4] | Drop landings from a stable 20–30 cm box (or countermovement jumps), frontal and sagittal [B §10] |
| Treadmill running of 30 s or more on phone video | BioCV runs are overground with few labelled strides [B §8.3]; Carter 2023 is mocap only [S §5.1]; no running in LabValidation [S §8.3] | Treadmill bouts of 30–45 s, side view plus a rear or front view for pelvic drop |
| Balance and stabilisation | Only BioCV's force-based `Stable` event and FSHD/DM's toe stand [B §5.4, S §5.3] | Single-leg stance trials and post-landing stabilisation in phone video |
| Phone-domain conditions | Lab cameras or fixed lab phones only [B §9, S §8.5]; BioCV dossier asks for 30/60 fps, rolling shutter, compression, varied lighting, clothing and backgrounds [B §10] | The condition variation matrix of the protocol |
| Demographic breadth | Small, mostly young healthy cohorts; AddBiomechanics 73% male; no adolescents or older adults in BioCV [B §9, U §9, S §9] | Stratified recruitment across sex, age bands, body proportions and activity levels; minors only with ethics approval and guardian consent |
| Concurrent reference for validation | Only BioCV (research only) and LabValidation (n = 10) [B §8.5, S §8.5] | Optional validation subset with marker mocap or a multi-camera silver standard [S §10] |
| Outcome data for risk | None anywhere [S §10] | **Not in scope.** Needs a separate, prospectively designed and approved study; until then risk stays heuristic [MLA §6] |

### 8.2 Estimate of what the collection protocol must produce

These are **planning estimates, not results**. They start from the development target in [MODEL.md](../MODEL.md) (about 400 clips from about 40 volunteers, physiotherapist labels, double labelling on a subset, leave-one-person-out evaluation) and from the session design in [RESEARCH_COLLECTION_PROTOCOL.md](../RESEARCH_COLLECTION_PROTOCOL.md) §3, §10 and §11. Final numbers belong to the approved protocol.

| Item | Estimate | Basis |
|---|---|---|
| Participants | ≥ 40 adults, stratified (protocol §3.2) | MODEL.md target; leave-one-person-out is the primary evaluation protocol, so every participant becomes a test fold [MODEL] |
| Recordings per participant | 6 in the standard block + 4 in the variation block = **10** | Protocol §11 |
| Views per recording | 2, recorded simultaneously (frontal and sagittal; rear and sagittal for running) | Product protocols use frontal or sagittal views [AS §5] |
| Recordings in total | ≈ **400** (≈ **800** single-view clips) | 40 × 10; matches the MODEL.md target whichever way "clip" is counted |
| Standard-block repetitions (40 participants) | Squat 320; single-leg squat 400 (200 per side); landings 240 (2 sets of 3 each); running ≥ 640 foot strikes (≥ 16 per bout); single-leg stance 80 trials (40 per side) | Protocol §11 |
| Variation-block recordings | ≈ 160 (4 per participant), spread so each non-standard level of the condition matrix appears in at least 10 participants | Protocol §10 |
| Primary annotations | Every recording annotated by one qualified reviewer, per repetition where applicable (≈ 400 recording annotations) | [MLA §9] |
| Double annotation | All recordings of ≥ 20% of participants (≥ 8 participants, ≈ 80 recordings) by a second reviewer, then adjudication | MODEL.md asks for double labelling on a subset; 20% is a *Recommendation* |
| Validation subset (optional) | ≥ 10 participants recorded with a concurrent reference system, only if a partner facility and separate consent exist | [S §10, B §10] |
| Storage | Video in the tens of GB; landmarks a few GB (DMP §2) | Estimate to be replaced by pilot measurements |

Two cautions:
- **Natural variation only.** Participants are never asked to move badly [AIS §6], so how often each deviation occurs is unknown in advance. Some labels may stay too rare to train. The protocol therefore includes an interim count after 15 participants (protocol §3.3). If a label is too rare, recruitment can be extended (with an ethics amendment) or the label reported as "insufficient data"; faulty movements are never induced.
- **Annotation time is unknown.** Measure it in the pilot and re-plan; this report does not guess it.

---

## 9. Recommended acquisition order and use

*Recommendation.* Order reflects value to MoveGuard and how easily each dataset can be obtained lawfully. Every acquisition is recorded in the registry and in a `MANIFEST.json` with checksums, under `MOVEGUARD_DATA_DIR`, never inside the repository [MLA §2].

### 9.1 Order

**Track A: no access gate.** Can start as soon as the acquisition tooling exists.
1. **UI-PRMD** from Zenodo, verifying md5 checksums. Pin the DOI because the original host is gone [U §9, §10].
2. **AddBiomechanics, selectively.** Fetch only the needed subject files from Drive, not the 417.7 GB zip: Uhlrich 2023 (test split), Hamner 2013, Carter 2023 subsets. Skip the 52 empty files; keep the attribution records [S §6.1, §10].
3. **FSHD/DM** from Zenodo, verifying md5 checksums. Low value, but small; its TRC and MOT files exercise the OpenCap readers [S §6.4, §10].

**Track B: owner action needed first** (§7.3).
4. **OpenCap LabValidation with videos** (19 GB) after the owner creates a SimTK account and accepts the use agreement. Highest value of all public sources for markerless validation; evaluation only; consent question answered before any commercial use [S §10].
5. **OpenCap Field Study** (1.6 GB), same gate [S §10].
6. **BioCV**: send the access request (honest commercial context, questions attached); register as research-only [B §10].
7. **KIMORE**: write to the owners; do nothing further without an official source and written terms; never use the unofficial copies [K §10].

**Not acquired:** Marker Enhancer data, until its data licence is confirmed [S §10].

**Track C: the MoveGuard collection.** Prepare the ethics submission now; capture starts only after approval. It is the only source for the gaps in §8.

### 9.2 Use of each dataset

| Dataset | Use for | Do not use for |
|---|---|---|
| UI-PRMD | Separate mocap adapter; deep-squat feature sanity checks and reference ranges (3D knee flexion, trunk lean, depth, asymmetry, consistency); repetition-segmentation tests on continuous recordings; optional pretraining on a reduced joint set with leave-one-subject-out evaluation; optional labelled synthetic 2D projections [U §10] | Risk models; deviation classifiers without new labels; markerless validation; landing or running features; treating the Liao et al. scores as clinical ground truth [U §10] |
| BioCV | Research-only validation of MediaPipe lower-limb and trunk landmarks; jump-landing and per-strike running features; segmentation against force events; sensitivity to view, occlusion, frame rate and cropping; visibility against error [B §10] | Product training; quality, deviation or risk training; product exercise classification; redistribution of raw or derived data; showing frames outside the research team [B §10] |
| KIMORE | Only if research permission is granted: robustness check of the pose pipeline on clinical and older participants (Es5), MediaPipe–Kinect agreement study, research scoring experiments split by subject with the group confound controlled [K §10] | Anything based on unofficial copies; markerless validation; deviation, risk, jump or running models; mixing its scores into MoveGuard labels [K §10] |
| AddBiomechanics | Reference kinematics and priors; force-derived contact events as phase ground truth; virtual-camera projections for pretraining phase detection and activity classification (tagged as derived) [S §10] | Product training from the 11 unchecked sources before their licences are checked; quality or deviation labels (none exist) |
| Marker Enhancer data | Research on keypoint-to-marker mapping, only after the licence is confirmed, in a sandbox [S §10] | Product training [S §10] |
| FSHD/DM | Supplementary running, walking and jump kinematics in the OpenCap keypoint domain (especially the 43 typical participants); robustness testing on atypical movement [S §10] | Quality, deviation or risk tasks; its labels do not match MoveGuard tasks [S §10] |
| OpenCap LabValidation | MediaPipe on the 0° and ±70° videos compared with mocap computed with the same landmark definitions; natural against modified trials as detection tests (asymmetric squat → lateral weight shift; trunk sway → trunk lean; asymmetric drop jump → landing asymmetry) [S §10] | Training (n = 10; evaluation only); commercial use before the consent question is answered |
| OpenCap Field Study | Research prototyping of a squat-asymmetry detector on 3D OpenCap kinematics [S §10] | Replacing MoveGuard data (domain gap) [S §10] |
| MoveGuard collection | All five tasks except risk; robustness slices; inter-rater agreement; participant-level splits [protocol] | Anything outside the consent given; risk categorisation without outcome data |

**Evaluation reminders for every use** [MLA §7; AIS §10]: participant-level splits with leakage checks; leave-one-participant-out where size permits; test folds never used for model selection or calibration; training, validation and independent test numbers reported separately; dataset versions, participant counts and limitations listed; no accuracy claims until evaluation is complete.

---

## Change log

| Date | Change |
|---|---|
| 2026-12-15 | First version, synthesised from the fact-checked dossiers for UI-PRMD, BioCV, KIMORE and the Stanford collection. |
