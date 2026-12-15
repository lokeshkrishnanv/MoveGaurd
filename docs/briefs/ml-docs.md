> # DEFERRED BY OWNER DECISION (2026-12-15, submission deadline)
> The owner narrowed the submission to the landing page and the device-only app. **Do not implement anything from this brief. Make no file changes.** Immediately return the structured report with summary "Deferred by owner decision (deadline): no work done", empty filesChanged, and the brief's scope listed under incomplete. The full brief is kept below for later.

# Brief: ml-docs (dataset inventory and compatibility report, research collection protocol)

Runs after the dataset research (all `docs/datasets/*.md` dossiers exist and were fact-checked).

**Owns:** `docs/datasets/INVENTORY.md`, `docs/RESEARCH_COLLECTION_PROTOCOL.md`, `docs/research-collection/consent-form-template.md`, `docs/research-collection/session-metadata-sheet.md`, `docs/research-collection/data-management-plan.md`.
**Read:** `docs/brief/AI_TRAINING_SPEC.md` (all), `docs/ML_ARCHITECTURE.md`, every dossier in `docs/datasets/`, `docs/ANALYSIS_SPEC.md` §7 (MoveGuard features), `docs/MODEL.md`.

## INVENTORY.md (deliverable 1: dataset inventory and compatibility report)
Synthesise the dossiers without adding unverified facts (cite the dossier sections; carry over "Not verified" where applicable):
1. Summary table: dataset, access, licence + permitted purposes (research / product training / redistribution), modalities, participants, activities, annotations/scores, size, acquisition status (none acquired yet unless the registry says otherwise).
2. Data-type matrix (RGB video, depth, skeleton, optical mocap markers, kinematics, force, clinical scores) per dataset.
3. Activity coverage vs MoveGuard priorities (squat, jump landing, running, symmetry, knee alignment, hip/knee, trunk, balance/stabilisation, consistency).
4. Task support matrix (exercise classification, phase detection, quality classification, observable deviation classification, risk categorisation, markerless validation) with the reason for each cell (genuine labels available? compatible scales?).
5. Joint/marker compatibility with MediaPipe 33 and MG15; coordinate system differences.
6. Label compatibility analysis: which labels can be pooled across datasets and which must never be pooled.
7. Licensing implications for a product model; what needs owner clarification.
8. Gaps: what MoveGuard-specific data and physiotherapist annotation are required (e.g. observable deviation labels for knee valgus in squats/landings from phone-camera views), with an estimate of what the collection protocol must produce.
9. Recommended acquisition order and use of each dataset.

## Research collection protocol and templates
- `RESEARCH_COLLECTION_PROTOCOL.md`: objectives, eligibility, recruitment, informed consent (separate from product terms; voluntary; withdrawal), age groups only with appropriate safeguards (minors only with guardian consent and ethics approval), safety (warm-up, stop on pain, **no deliberately dangerous or faulty movements**; natural variation only), equipment and camera positions (frontal/sagittal, distances, heights), condition variation matrix (body proportions, environments, lighting, camera positions/distances, clothing/occlusion, speeds), exercises (squats, jump landings, running, single-leg tasks, balance), session procedure, data captured (video stored locally on the research device, landmarks, metadata), pseudonymisation, storage/encryption, access roles, retention and deletion, annotation workflow linkage, ethics review note, and the explicit rule that product users' assessments are never used for training without explicit, informed, separate consent and an approved workflow.
- Consent form template, session metadata sheet (fields matching the `Collect` mode form and `RecordingMeta.conditions`), data management plan.
- Neutral, honest language; mark places where an ethics committee/legal review must fill in institution-specific details.
