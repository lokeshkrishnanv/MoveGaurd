# MoveGuard research collection protocol (draft for ethics review)

| Item | Value |
|---|---|
| Document | Protocol for collecting the consented MoveGuard movement dataset |
| Version | RCP-0.1 (draft), 2026-12-15 |
| Status | **Draft. Not approved. No recruitment or recording may take place until a research ethics committee has approved this protocol.** |
| Templates | [Consent form](research-collection/consent-form-template.md) · [Session metadata sheet](research-collection/session-metadata-sheet.md) · [Data management plan](research-collection/data-management-plan.md) |
| Related | [AI_TRAINING_SPEC.md](brief/AI_TRAINING_SPEC.md) §6, §7, §13 · [ML_ARCHITECTURE.md](ML_ARCHITECTURE.md) §2, §3, §9 · [ANALYSIS_SPEC.md](ANALYSIS_SPEC.md) §5, §13 · [datasets/INVENTORY.md](datasets/INVENTORY.md) §8 · `docs/ANNOTATION_GUIDE.md` (labelling guide for reviewers) |

## 0. How to use this draft

This is a working draft written by the MoveGuard project. It is not legal advice and it does not replace institutional procedures. Places that an ethics committee, a lawyer or the host institution must complete are marked:

- **[ETHICS: …]**: a decision or value the research ethics committee must set or confirm.
- **[LEGAL: …]**: a point for data protection or legal review.
- **[INSTITUTION: …]**: an institution-specific detail (names, contacts, procedures).

Values written as numbers without a marker (for example rest periods or repetition counts) are proposals that the committee may change. Statements about public datasets come from the dataset inventory and its dossiers.

## 1. Background and rationale

MoveGuard is a movement-screening application. It estimates 33 body landmarks on the user's device with MediaPipe Pose Landmarker from a single phone or webcam and computes movement measurements for squats, single-leg squats, jump landings and running ([ANALYSIS_SPEC.md](ANALYSIS_SPEC.md)). It does not diagnose.

The public research datasets reviewed for MoveGuard cannot train or validate models for MoveGuard's tasks on their own ([INVENTORY.md](datasets/INVENTORY.md) §8):
- none contains physiotherapist labels of observable movement deviations, such as the knee moving inward during a squat or landing;
- none was recorded with phone cameras in everyday conditions;
- none contains single-leg squats;
- the two that pair video with a motion-capture reference are small, or restricted to research use.

This study collects that missing data, with informed consent and appropriate privacy controls ([AI_TRAINING_SPEC.md](brief/AI_TRAINING_SPEC.md) §6).

## 2. Objectives

**Primary objective.** Build a consented dataset of phone-camera recordings of squats, single-leg squats, jump landings, running and single-leg balance, with MediaPipe landmarks and recording-condition metadata. Qualified physiotherapists annotate the recordings with the MoveGuard taxonomy so that models can be developed and evaluated for:
1. exercise classification;
2. movement-phase detection;
3. movement-quality classification;
4. observable deviation classification.

**Secondary objectives.**
- Measure how recording conditions (lighting, camera angle, height and distance, clothing, occlusion, movement speed) and body proportions affect landmark tracking and measurements.
- Measure agreement between reviewers on a double-annotated subset.
- Where a partner facility exists, compare phone measurements with a reference system on a subset of participants (§3.1).

**Not objectives.**
- Diagnosing any condition, or giving participants feedback about their health or injury risk.
- Training an injury-risk model. Defensible risk labels need outcome data that this study does not collect ([ML_ARCHITECTURE.md](ML_ARCHITECTURE.md) §6). A risk study would need a separate protocol and approval.
- Creating examples of faulty movement. Participants are never asked to move in a deliberately poor or dangerous way (§8.3).

## 3. Study design and sample size

### 3.1 Design

A cross-sectional study with one session of about 75–90 minutes per participant, including consent and debriefing (planning estimate; measured in the pilot). Each session has a **standard block** (all tasks recorded under the standard conditions of the MoveGuard product protocols) and a **variation block** (four extra recordings, each changing one recording condition) (§10, §11).

An optional **reference subset** can be added only if a partner facility with a reference system (for example marker-based motion capture) is available: **[INSTITUTION: partner facility, if any]**. It needs its own information section and consent item, because markers are placed on the skin or clothing.

### 3.2 Sample size and stratification

- **At least 40 adult participants.** This follows the development target in [MODEL.md](MODEL.md) (about 400 clips from about 40 volunteers). Leave-one-participant-out evaluation is the primary protocol, so every participant becomes a test fold. The number is a development target, not the result of a formal power calculation. **[ETHICS: confirm, or ask for a statistical justification.]**
- **Stratification targets** (recommendations):
  - sex, self-described: roughly balanced between women and men; other identities are welcome and recorded only as the participant chooses;
  - age bands 18–29, 30–44, 45–64 with at least 8 participants in each; participants aged 65 or over where the safety screening allows (§7);
  - body proportions: a spread of heights and body-mass-index bands, from measured height and mass;
  - activity level: from inactive to regularly training.
  No combination of sex and age band should be left empty.
- Recruitment is monitored against these targets with pseudonymous counts only (§5).

### 3.3 Pilot and interim review

- **Pilot.** The first 5 participants form a pilot. It checks timing, set-up, file sizes, metadata completeness and annotation time. **[ETHICS: may pilot data be kept in the dataset when the procedure did not change?]**
- **Interim review after 15 participants.** The study lead reviews:
  - the count of each observable-deviation label and status in the annotated standard-block recordings;
  - agreement between reviewers on double-annotated recordings;
  - tracking quality by recording condition.

  Outcomes: continue; rebalance the condition assignment; or request an ethics amendment to extend recruitment if a label is too rare. **Faulty movements are never induced to raise a label count.** Labels that remain too rare are reported as "insufficient data".

## 4. Eligibility

**Inclusion criteria**
- Aged 18 or over **[ETHICS: upper age limit, if any]**.
- Able to perform bodyweight squats, single-leg squats next to a support, a low drop landing (20–30 cm) or a countermovement jump, single-leg standing, and treadmill running at a self-chosen comfortable speed. Any task can be skipped (§8.4).
- Able to read the information sheet and give informed consent personally, in **[INSTITUTION: study language(s)]**.
- Willing to be video-recorded.

**Exclusion criteria**
- Current pain in the back or lower limbs.
- Injury or surgery of the back or lower limbs within **[ETHICS: period, for example the last 6 months]**.
- A positive result on the pre-participation screening questionnaire chosen by the committee (for example PAR-Q+), unless cleared as the committee specifies **[ETHICS: questionnaire and clearance rule]**.
- Dizziness, balance disorders or other conditions that make jumping, single-leg standing or treadmill running unsafe.
- Pregnancy **[ETHICS: confirm whether excluded or allowed with adaptations]**.
- Inability to give informed consent personally.
- Under 18, unless a separately approved amendment applies (§7).

People in a dependent relationship with the research team (for example their students or employees) are recruited only if the committee allows it and with safeguards against pressure **[ETHICS]**.

## 5. Recruitment

- **Channels:** **[INSTITUTION: for example university notice boards, sports clubs, gyms, and posters in physiotherapy clinic waiting rooms]**. Clinicians do not approach their own patients, to avoid pressure.
- **No recruitment through the MoveGuard product.** Product sign-up, terms and assessments are never used to recruit, and research participation is never a condition of using MoveGuard (§20).
- **Information sheet in advance:** given at least **[ETHICS: for example 24 hours]** before the session.
- **Compensation:** **[ETHICS: amount and form]**. It must not be large enough to pressure anyone, and it is paid even if the participant withdraws or skips tasks.
- **Screening log:** only pseudonymous counts by stratum (§3.2) and the reasons for ineligibility. No health details are stored in the research dataset.

## 6. Informed consent

- **Separate from MoveGuard's product terms and privacy policy.** Consent is given on the study's own form ([template](research-collection/consent-form-template.md)) to the research team. A MoveGuard account is neither needed nor created.
- **Voluntary.** Participants may decline, skip any task, or withdraw at any time without giving a reason and without any consequence (§18).
- **Informed.** The information sheet explains in plain language:
  - the purpose and the **commercial context**: data are used to develop and evaluate MoveGuard movement-analysis models, which may be used in a commercial product;
  - the tasks and their risks;
  - that the video shows the participant's face and body and is therefore identifiable;
  - who can see which data (§16), where they are stored (§15), and for how long (§17);
  - that the study gives no diagnosis and no health feedback;
  - what withdrawal means, honestly: data already built into a frozen dataset version, a trained model or a published aggregate result cannot be removed from it (§18);
  - the participant's data protection rights **[LEGAL: rights, legal basis, data controller and contact details]**.
- **Who takes consent:** a trained member of the research team, in person, before any screening measurement or recording. One signed copy is kept with the study records and one goes to the participant.
- **Required and optional items.** The template separates the items needed to take part from optional ones (for example longer video retention, images in publications, sharing with academic collaborators, future contact, the reference subset). Optional items default to "no" and declining them does not affect participation. **[ETHICS: confirm whether use for training MoveGuard product models is a required item, because it is the study's purpose, or a separate optional item.]**
- **Recording consent in the data.** The capture tool's consent checklist confirms that the form was signed and records the study code and participant pseudonym (§12). The consent form version and option codes are recorded on the session metadata sheet so that the ML pipeline can honour them ([data management plan](research-collection/data-management-plan.md) §5).
- **Re-consent** is sought if the protocol changes in a way that affects participants.

## 7. Age groups and safeguards

- **Adults (18 or over)** are the default population.
- **Older adults** (65 or over) take part only if the screening allows. They get a spotter for single-leg and landing tasks and may skip the jump and running tasks.
- **Minors are excluded** from this protocol. Including adolescents would need a separate ethics amendment that, at a minimum, provides for:
  - written guardian consent and the minor's own assent in age-appropriate language;
  - staff with safeguarding training and the background checks local law requires;
  - a guardian present throughout;
  - a review of every task for age-appropriateness;
  - stricter data minimisation, retention and publication rules.

  **[ETHICS: whether and how an adolescent cohort could be added.]**

## 8. Safety

### 8.1 Before the session
- Screening questionnaire (§4) completed after consent and before any task.
- At least one team member trained in first aid; a first-aid kit; an emergency procedure **[INSTITUTION: emergency contacts and procedure]**.
- Space: a non-slip floor, a clear area around each task, no obstacles in any movement path, camera cables taped down.
- Equipment checks: the box is stable, 20–30 cm high, with a non-slip top; the treadmill has a working emergency stop, a safety clip and reachable handrails; a sturdy support (wall bar or chair) is beside single-leg tasks.
- Footwear is recorded (shod or barefoot). Participants wear what they would normally exercise in.

### 8.2 During the session
- **Warm-up:** about 5 minutes of light activity (for example marching on the spot, bodyweight squats to a comfortable depth, gentle ankle and hip mobility).
- **Rest:** at least 60 seconds between recordings, longer whenever asked. Water available.
- **Spotter** next to the participant during single-leg tasks and landings for anyone who wants one, and always for participants aged 65 or over.
- **Treadmill:** at least 2 minutes of familiarisation, building from walking to running; the participant chooses the speed; a researcher stays at the controls.

### 8.3 Natural movement only
- Instructions are neutral, for example "do the squats at your own pace, as deep as is comfortable". Researchers never ask a participant to let the knees fall inward, land stiffly, lean or move in any other faulty or risky way ([AI_TRAINING_SPEC.md](brief/AI_TRAINING_SPEC.md) §6).
- No technique coaching during recordings, apart from safety instructions, so that movement stays natural.
- If a participant spontaneously moves in a way the researcher considers unsafe, the task is stopped. No pattern is ever encouraged.
- Speed variations (§10) stay within what the participant reports as comfortable.

### 8.4 Stopping rules
- The participant may stop or skip any task at any time.
- The researcher stops the task, and does not continue with further tasks, on pain, dizziness, unusual breathlessness, loss of balance that suggests a risk of falling, or visible distress.
- Pain or any other adverse event is recorded in the adverse-event log (not in the research dataset). The participant is advised to consult a qualified healthcare professional, and the event is reported as the committee requires **[ETHICS: reporting rules and time limits]**.

## 9. Equipment and camera positions

### 9.1 Equipment
- **Two capture devices** (phones, tablets or laptops with cameras) running the **Collect mode** of the MoveGuard annotation tool (`apps/annotate`). It uses the same MediaPipe model as the MoveGuard app, records video locally on the device together with landmarks, and exports a session bundle. It never uploads anything ([ML_ARCHITECTURE.md](ML_ARCHITECTURE.md) §9). The devices are dedicated research devices configured as in §15.
- Tripods or stable stands; a tape measure; floor tape marking the participant's start position and the camera positions; a spirit-level app to keep camera roll within 8° (the product's framing check, [ANALYSIS_SPEC.md](ANALYSIS_SPEC.md) §13).
- Lamps to create the lighting conditions in §10; a plain background where possible.
- Box (20–30 cm), treadmill, single-leg support, first-aid kit, stopwatch, printed metadata sheets, encrypted storage media.
- Neutral loose garments for the clothing condition, laundered between participants, unless participants bring their own **[INSTITUTION]**.

### 9.2 Standard camera positions

The standard condition follows the camera guidance of the MoveGuard product assessment protocols (protocol version recorded on the metadata sheet). Check it against the implemented protocol definitions in `packages/core` before the study starts. When this draft was written, the product protocols specified:

| Task | Primary view | Camera height | Camera distance |
|---|---|---|---|
| Squat | Frontal | About hip height | Whole body in frame throughout |
| Single-leg squat | Frontal | About hip height | Whole body in frame throughout |
| Jump landing | Frontal | About hip height | 2.5–3.5 m |
| Running (treadmill) | Sagittal (side view) | About hip height | Whole body in frame throughout |

Rules for every standard recording:
- **Two views at once.** The second device records the sagittal view (for squats, single-leg tasks and landings) or the rear view (for running, so that pelvic drop is visible).
- **Height:** lens at about the participant's hip height. In the product, the view check expects the mid-hip point between 0.35 and 0.75 of the image height ([ANALYSIS_SPEC.md](ANALYSIS_SPEC.md) §13).
- **Distance:** the whole body, including the feet, stays in frame during the movement, with the body filling 0.50–0.90 of the image height (the product's distance check, [ANALYSIS_SPEC.md](ANALYSIS_SPEC.md) §13).
- **Angles** are measured from the participant's facing direction: 0° frontal, 90° sagittal, 180° rear, 45° oblique. The side of the sagittal camera (participant's left or right) alternates between participants so both sides are covered.
- **Measure and record** the actual height (floor to lens centre), distance (lens to start position), angle and orientation (portrait or landscape) on the metadata sheet.
- **Synchronisation:** both devices' clocks are set to network time. At the start of each recording a visible event (for example one hand clap in view of both cameras) is made and noted, so the views can be aligned later.
- **Start of every recording:** about 3 seconds of quiet standing in the start position. MoveGuard's view detection uses the first 1.5 seconds of standing ([ANALYSIS_SPEC.md](ANALYSIS_SPEC.md) §5).
- **No bystanders in frame.** Anyone who has not consented must stay out of view. If someone appears, stop, delete that recording and record it again.

## 10. Condition variation matrix

Body proportions and age groups vary through recruitment (§3.2). The other factors vary through the variation block: four extra recordings per participant, **each changing exactly one factor** from the standard condition. Scene factors (lighting, clothing, occlusion, speed) apply to both cameras. Camera factors (angle, height, distance) apply to the camera named on the metadata sheet, and the other camera stays standard. The actual conditions of every clip are recorded, whichever block it belongs to.

| Factor | Standard level | Non-standard levels (12 in total) | Restrictions | Metadata key |
|---|---|---|---|---|
| Lighting | Even, bright (`even_bright`) | Dim (`dim`); light behind the participant (`backlit`); strong light from one side (`side_lit`) | `dim` only for squats and single-leg stance (trip risk) | `lighting` |
| Camera angle | 0° frontal or 90° sagittal as in §9.2 | Oblique 45° (`oblique`) | — | `camera_angle`, `camera_angle_deg` |
| Camera height | About hip height (`hip`) | About knee height (`low`); about chest height or higher (`high`) | — | `camera_height_level`, `camera_height_m` |
| Camera distance | Body fills 0.50–0.90 of the image height (`standard`) | Closer than standard, so the body fills about 0.90 of the image height or more (`near`); farther than standard, so it fills about 0.50 or less (`far`) | Never place a camera inside a movement path | `camera_distance_level`, `camera_distance_m` |
| Clothing | Fitted athletic clothing (`fitted`) | Loose clothing (`loose`) | Running: loose upper garments only (nothing that could catch on the treadmill) | `clothing` |
| Occlusion | None (`none`) | An object partly between camera and participant (`object_partial`) | The object stays near the camera, never in or beside the movement area | `occlusion` |
| Movement speed | Self-selected (`self_selected`) | Slow, controlled tempo (`slow_controlled`); faster but comfortable (`faster_comfortable`) | Squats: both. Single-leg squats: `slow_controlled` only. Running: `faster_comfortable` means a second speed the participant chooses as comfortable. Landings and single-leg stance: not varied | `movement_speed` |
| Environment | Laboratory or clinic room (`lab_or_clinic`) | Home-like room at the research site (`home_like_room`); gym (`gym`) | Varies by session, not by recording. Aim for at least a quarter of sessions outside the lab-type room if facilities allow **[INSTITUTION]** | `environment` |

**Assignment.** Before the study starts, the study lead prepares an assignment table that gives each participant number:
- the order of tasks T1–T4 (counterbalanced);
- the side of the sagittal camera;
- the four variation recordings (task and non-standard level).

It is balanced so that each of the 12 non-standard levels appears for **at least 10 participants**, spread across tasks and strata. With 40 participants and 4 variation recordings each, the 160 variation recordings give about 13 participants per level.

## 11. Tasks and session blocks

### 11.1 Tasks

| ID | Task | Instruction to the participant (neutral) | Volume | Views | Equipment and safety |
|---|---|---|---|---|---|
| T1 | Squat | As in the product squat protocol: bodyweight squats at a controlled pace, as deep as is comfortable | 8 repetitions | Frontal + sagittal | — |
| T2 | Single-leg squat | Squat on one leg next to the support, as deep as is comfortable; touching the support is fine | 5 per leg, in one recording | Frontal + sagittal | Support within reach; spotter on request; record support use |
| T3 | Single-leg stance | Stand on one leg next to the support; put the other foot down whenever you need to | 30 s per leg, in one recording | Frontal + sagittal | Support within reach; record touch-downs |
| T4 | Jump landing | Step off the box, land on both feet, then stand still for about 2 seconds. A countermovement jump replaces the box when the box is unsuitable or the participant prefers | 3 landings per set; 2 sets, each a separate recording; at least 60 s rest between sets | Frontal + sagittal | Stable 20–30 cm box; clear landing area; spotter on request |
| T5 | Running | Run on the treadmill at a speed that feels comfortable | 30–45 s recorded after familiarisation | Sagittal + rear | Emergency stop, safety clip, researcher at the controls |

The product protocols record 3 landings. This study records two sets of 3, because jump landings are a priority and 20–30 cm landings are low-risk. **[ETHICS: confirm.]**

### 11.2 Session blocks

- **Standard block, 6 recordings:** T1, T2, T3, T4 set 1, T4 set 2 and T5, all under standard conditions, each with two views. T1–T4 follow the counterbalanced order from the assignment table; T5 comes last.
- **Variation block, 4 recordings:** two squat recordings, one single-leg squat or single-leg stance recording, and one jump-landing set (3 landings) or running bout, each with its assigned non-standard level. Each variation recording follows the standard recording of the same task, after a rest.

Per participant this gives **10 recordings** and **20 single-view clips**. For 40 participants that is about 400 recordings and 800 clips. The standard block alone gives 320 squat repetitions, 400 single-leg squat repetitions (200 per side), 240 landings, 40 running bouts and 80 single-leg stance trials.

## 12. Session procedure

1. **Before the session.** The participant has had the information sheet for the agreed time (§5). The study lead assigns the participant pseudonym and the assignment-table row. The capture devices are charged, clock-synchronised, encrypted and logged in to the research account only. The space and equipment are checked (§8.1). Blank metadata sheets are printed.
2. **Arrival and consent.** Explain the study, answer questions, and take written consent (§6). Record the consent form version and the option codes.
3. **Screening** (§4). If the participant is not eligible: thank them, pay any compensation due, and record nothing else. No video is recorded.
4. **Descriptors.** Measure height and, if the participant agrees, body mass. Record age band, self-described sex (optional), dominant leg (the leg they would kick a ball with), activity level, footwear and clothing on the metadata sheet. Never record names, dates of birth or contact details on it.
5. **Capture tool set-up.** In Collect mode, complete the consent checklist (signed form, study code, participant pseudonym), then the condition form for each recording.
6. **Warm-up** (§8.2).
7. **Standard and variation recordings** (§11). For each recording:
   1. set up the cameras for the assigned condition and measure height, distance and angle;
   2. complete the metadata fields;
   3. start both devices; make the synchronisation event;
   4. have the participant stand quietly for about 3 seconds, then give the neutral instruction;
   5. stop the recording and check that both files saved;
   6. note any deviation from the protocol.
8. **Cool-down and debrief.** Ask about discomfort; record adverse events (§8.4). Remind the participant how to withdraw and whom to contact. Pay compensation.
9. **After the session.** Export the session bundles; transfer them to research storage with checksums (§15); verify the transfer; then clear the device copies, including the capture tool's browser storage. File the paper sheets and consent forms separately (§14).

## 13. Data captured

| Data | Captured | Notes |
|---|---|---|
| Video | Yes, **video only, no audio**, recorded locally on the research device | Never uploaded to the MoveGuard product, its servers or any cloud or AI service. Container and codec as produced by the capture device are recorded. |
| Landmarks | Yes | MediaPipe 33 image and world landmarks per frame, with visibility and presence and strictly increasing timestamps; model file name and hash |
| Recording metadata | Yes | Session metadata sheet: task, block, camera position, angle, height and distance, lighting, clothing, occlusion, movement speed, environment, device, protocol versions, quality-check results if shown |
| Participant descriptors | Yes, minimal | Age band (not date of birth), self-described sex (optional), height, body mass (optional), dominant leg, activity level, footwear |
| Consent records | Yes, separately | Signed forms and the pseudonym key, kept apart from research data (§14) |
| Screening answers | Outcome only in research data | The research dataset stores "eligible: yes". Answers stay with the consent records or are destroyed as the committee decides **[ETHICS]** |
| Adverse events | Separate log | Not part of the research dataset |
| Not captured | — | Names or contact details in research files, dates of birth, audio, location data, medical history beyond eligibility |

## 14. Pseudonymisation

- **Participant pseudonym:** a random code (for example `P` followed by four random letters or digits), generated by the study lead and not derived from names, initials, dates or places.
- **Key log:** the only link between pseudonym and identity. It is kept with the signed consent forms, separately from all research data, in **[INSTITUTION: locked cabinet or separately encrypted store]**, accessible only to the study lead and a named deputy.
- **File and folder names** never contain names, dates of birth or locations.
- **In the ML pipeline** the participant identifier is `<dataset_id>:<pseudonym>`, following the unified schema ([ML_ARCHITECTURE.md](ML_ARCHITECTURE.md) §3), with the dataset id under which the collection is registered. Session bundles live under `collections/moveguard/<session_id>/` in the data directory ([ML_ARCHITECTURE.md](ML_ARCHITECTURE.md) §2).
- **Video is identifiable**, because it shows the face, body and surroundings. It is pseudonymised, not anonymous, and is treated as personal data throughout. Landmark sequences may also be identifying (for example by gait) and are treated as personal data too.
- **Face blurring** for review copies is optional **[ETHICS]**. Landmarks are always extracted from the unblurred original during capture, because blurred faces are likely to degrade MediaPipe's face landmarks, including the nose used in the product's full-body check ([kimore.md](datasets/kimore.md) §8.1).

## 15. Storage and encryption

| Location | Rules |
|---|---|
| Capture device | Full-disk encryption and a strong passcode; a dedicated user account; cloud backup and photo sync switched off; not used for anything else. Device copies and browser storage are cleared after a verified transfer. |
| Transfer | Encrypted removable media or an approved encrypted transfer **[INSTITUTION]**. Checksums (sha256) computed before and verified after transfer. |
| Research storage | An encrypted volume under `MOVEGUARD_DATA_DIR`, **outside the code repository and outside any synced folder** (the repository sits in a synced folder) ([ML_ARCHITECTURE.md](ML_ARCHITECTURE.md) §2). Access-controlled; backups encrypted, with the same access rules and retention. |
| Never | The code repository, OneDrive or other shared drives, email, chat tools, the MoveGuard product backend, or third-party AI services. |

Details, backups and incident handling are in the [data management plan](research-collection/data-management-plan.md).

## 16. Access roles

| Role | Can access | Cannot access |
|---|---|---|
| Study lead | Key log, consent forms, all research data, assignment table | — |
| Data collector | The capture device during sessions; paper metadata sheets until filed | Key log (beyond what is needed to run the session); research storage outside their sessions |
| Data manager | Research storage, transfers, checksums, backups, deletion log | Key log |
| Reviewer (qualified physiotherapist) | Annotation task packages (pseudonymous landmarks and metadata); video copies only as the committee allows, under a confidentiality agreement **[ETHICS / LEGAL]** | Key log, consent forms, participant descriptors not needed for annotation |
| ML engineer | Pseudonymous landmarks, metadata and adjudicated annotations; video only when needed for pose re-extraction, under the data manager's supervision | Key log, consent forms |
| Auditor or ethics committee | As required by the committee | — |

Access is granted for the least data needed, reviewed every **[ETHICS: for example 6 months]**, and removed when a person leaves their role. Reviewers are identified in annotation files by pseudonymous reviewer ids ([ML_ARCHITECTURE.md](ML_ARCHITECTURE.md) §9).

## 17. Retention and deletion

| Data | Retention | Deletion |
|---|---|---|
| Signed consent forms and key log | **[ETHICS / LEGAL: period required by institutional policy]** | Secure destruction, logged |
| Raw video | Only while needed for annotation and pose re-extraction, at most **[ETHICS: period]** after the end of data collection; longer only for participants who chose the extended-retention option, up to **[ETHICS: period]** | Secure deletion from storage and backups, logged in the deletion log |
| Landmarks, metadata and annotations | **[ETHICS: period]**, for reproducibility of dataset versions, models and evaluations ([ML_ARCHITECTURE.md](ML_ARCHITECTURE.md) §0) | Secure deletion, logged |
| Adverse-event log | **[ETHICS / LEGAL]** | As required |

Retention is reviewed at the end of the study. Destroying the key log does not make video anonymous.

## 18. Withdrawal

- A participant can withdraw at any time, by any means (in person, by email or by phone, using their pseudonym or name), without giving a reason **[INSTITUTION: contact details]**.
- Within **[ETHICS: for example 30 days]**, the data manager deletes the participant's video, landmarks, metadata and annotations from working storage and excludes them from every future dataset version and retraining. Each step is logged.
- **Honest limits.** Data already included in a frozen dataset version, a trained model or a published aggregate result cannot be taken out of that version, model or result. The participant is told this before consenting **[LEGAL: confirm this is acceptable under the applicable law]**.
- Withdrawal does not affect compensation already due.

## 19. Annotation workflow linkage

1. Session bundles (video, landmarks JSON, metadata) are read by the ML adapter for the MoveGuard collection, which writes unified records (`RecordingMeta` with `conditions`) while the original files stay unchanged ([ML_ARCHITECTURE.md](ML_ARCHITECTURE.md) §3).
2. Annotation task packages are exported with `python -m moveguard_ml annotate export-tasks`. They contain pseudonymous landmarks and metadata; reviewers who are allowed to see video hold it locally, and it is never uploaded ([ML_ARCHITECTURE.md](ML_ARCHITECTURE.md) §9).
3. Qualified reviewers annotate in the MoveGuard annotation tool, following `docs/ANNOTATION_GUIDE.md`:
   - phases;
   - observable deviations from the MoveGuard taxonomy, with side, evidence frames and severity;
   - the statuses `correct_or_expected`, `insufficient_evidence`, `unreliable_tracking` and `unclassifiable`;
   - movement quality, confidence and comments.
4. All recordings of at least 20% of participants are annotated independently by two reviewers. Disagreements are adjudicated, with the decision and its rationale recorded, and agreement statistics are computed. Adjudicated labels enter the dataset as `annotation_source: adjudicated`.
5. Automatic heuristics and suggested segments are never treated as ground truth ([ML_ARCHITECTURE.md](ML_ARCHITECTURE.md) §3).
6. Training and evaluation use participant-level splits, so all recordings of one participant are in the same split ([ML_ARCHITECTURE.md](ML_ARCHITECTURE.md) §7).
7. Participants receive no individual movement feedback from the annotations.

## 20. Product user data

**Assessments made by MoveGuard product users are never used to train or evaluate models unless the user has given explicit, informed consent that is separate from the product terms and privacy policy, under a separately approved data-handling workflow.**

- The MoveGuard product app does not record video at all ([ML_ARCHITECTURE.md](ML_ARCHITECTURE.md) §9). Video capture for this study happens only in the research Collect mode, after signed study consent.
- No such product-data workflow exists or is approved today, so **no product user data is used**.
- Any future workflow would need, at a minimum: its own information and opt-in consent (not pre-ticked and not bundled with sign-up); withdrawal at any time; ethics approval and legal review; and the same pseudonymisation, storage, access and retention controls as this protocol.

## 21. Ethics review and governance

- **Approval** by **[INSTITUTION: research ethics committee]** before any recruitment. Amendments for any material change (for example an adolescent cohort, a reference subset, outcome follow-up or new uses of the data).
- **Data protection impact assessment** before the study starts, because the study processes identifiable video of people **[LEGAL]**.
- **Legal basis, data controller, processors and any international transfers** defined and documented **[LEGAL]**. None of the planned processing uses cloud or third-party AI services.
- **Commercial context and conflicts of interest** disclosed to the committee and to participants.
- **Monitoring:** adverse-event log, protocol-deviation log, recruitment against stratification targets, and the interim review (§3.3).
- **Registration** of the processing activity as institutional rules require **[INSTITUTION / LEGAL]**.

## 22. Document control

| Version | Date | Change | Approval reference |
|---|---|---|---|
| RCP-0.1 | 2026-12-15 | First draft for ethics review | **[ETHICS: reference once approved]** |
