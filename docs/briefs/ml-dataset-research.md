# Brief: dataset investigation (one agent per dataset)

Context: MoveGuard is a camera-based movement-screening product (squats, jump landings, running; knee alignment, asymmetry, landing mechanics). Read `docs/brief/AI_TRAINING_SPEC.md` §2–§4 and §15 (mandatory), and skim `docs/ANALYSIS_SPEC.md` §1–§2 and §7 (MoveGuard's 33-landmark MediaPipe topology and the features it computes) so you can judge compatibility.

Your job: produce a **verified** dossier for one dataset. This is the input to the dataset inventory and compatibility report, so it must be factual and sourced.

## Rules
- Verify from primary sources: the original publication (DOI, journal page, PDF if accessible), the official dataset page/repository (Zenodo, institutional archive, GitHub), the licence text. Record every URL you used with what you observed (evidence log).
- **Never fabricate** URLs, file names, sizes, counts, labels, licences or availability. If something cannot be verified, write "Not verified" and explain what you tried.
- **Do not bypass access controls.** If access needs registration, a request form, an agreement or approval, document the exact procedure and stop there.
- Do **not** download the full dataset. You may download small sample files (≤ 50 MB in total) **only** when they are publicly downloadable without registration and the licence permits use for research and development; save them under `C:\Users\Lokesh\OneDrive\Desktop\MoveGaurd\.agent-builds\dataset-samples\<dataset_id>\` and inspect their real format (headers, columns, units, frame rate, joint/marker names). Do not execute anything from downloaded files; parse them as data (Python with `-I` and paths as arguments, scripts kept under `.agent-builds\dataset-tools\`).
- Use HEAD requests or published file listings to record file sizes where possible.
- Licensing matters: MoveGuard intends to train models for a product. Distinguish clearly between research-only / non-commercial terms, attribution requirements, redistribution limits, and commercial use, quoting the licence wording.
- Write only `docs/datasets/<dataset_id>.md` (and the samples/tools folders above).

## Dossier template (`docs/datasets/<dataset_id>.md`)
1. **Identity**: full name, dataset_id (use: `ui_prmd`, `biocv`, `stanford_fair` (or more specific ids for each Stanford dataset you find), `kimore`), version/date, maintainers/institution, primary citation (authors, title, venue, year, DOI).
2. **Authenticity and sources**: official pages/repositories (URLs) and how authenticity was established.
3. **Access**: direct download / registration / request form / agreement / unavailable, with the exact steps and any conditions.
4. **Licence and permitted use**: licence name and quoted key terms; research use, commercial use, model training for a product, redistribution, attribution; anything ambiguous to clarify with the owners.
5. **Contents**: modalities (RGB video, depth, skeleton/joints, optical motion-capture markers, force plates, IMU, OpenSim kinematics, clinical scores), capture systems and frame rates, participants (count, demographics, health status), activities/exercises (list), recordings/repetitions counts, annotations and scores (what they mean, who produced them, scale), coordinate systems, units, joint/marker definitions, file formats and folder structure, total size.
6. **Download inventory**: files/archives with sizes (and checksums if published).
7. **Sample inspection** (if you downloaded samples): what the files actually contain (columns, units, rates, joint names, value ranges).
8. **Compatibility with MoveGuard**: mapping of its joints/markers to MoveGuard's 33 MediaPipe landmarks (which map, which are missing, coordinate conversion needed), which MoveGuard features can be computed (knee flexion, knee frontal-plane angle, trunk lean, asymmetry, landing metrics…), which ML tasks it can genuinely support (exercise classification, movement-phase detection, movement-quality classification, observable deviation classification, risk categorisation) and why or why not (label compatibility), and whether it can validate markerless tracking (video + reference mocap).
9. **Limitations**: participant coverage, healthy vs clinical, intentionally performed errors vs natural variation, annotation quality/inter-rater reliability, sensor domain gap vs phone-camera MediaPipe landmarks, missing labels.
10. **Recommended use in MoveGuard** and **what additional data/annotation would be required**.
11. **Open questions** for the dataset owners.
12. **Evidence log**: URL, date accessed (2026-12-14), what was observed.
