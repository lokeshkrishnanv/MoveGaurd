# MOVEGUARD — COMPREHENSIVE DATASET ACQUISITION, INTEGRATION AND AI TRAINING SPECIFICATION

> Verbatim copy of the dataset and AI training specification supplied by the project owner (2026-12-14). Source of truth for the ML pipeline scope. Do not edit; record decisions in docs/ML_ARCHITECTURE.md.

## 1. Objective

Build a complete, reproducible dataset preparation and machine-learning development pipeline for MoveGuard.

The objective is to develop a computer-vision-based movement-analysis system capable of identifying observable movement deviations, evaluating movement quality, detecting asymmetry and providing appropriate corrective exercise recommendations.

Do not treat dataset integration as simply downloading files. Inspect, understand, validate, preprocess, standardise and integrate the datasets into a unified training and evaluation workflow.

## 2. Mandatory Research Datasets

Investigate and incorporate the following four research datasets wherever their actual contents and licensing permit.

### A. UI-PRMD — University of Idaho Physical Rehabilitation Movement Dataset

Official website: https://webpages.uidaho.edu/ui-prmd/

Dataset repository: https://zenodo.org/

Requirements:
- Investigate all available rehabilitation exercise recordings and motion-capture data.
- Identify supported exercise categories.
- Inspect correct and incorrect movement examples where available.
- Extract relevant skeletal and movement information.
- Investigate available movement-quality scores and reference measurements.
- Map the dataset's movement representations into MoveGuard's common feature format.
- Document its limitations, participant coverage and annotation quality.

### B. BioCV Dataset

Research paper and dataset access: https://doi.org/10.1038/s41597-024-04137-4

Requirements:
- Investigate synchronized video and optical motion-capture recordings.
- Identify available activities, including walking, running, jumping and hopping.
- Examine available reference motion measurements.
- Use the dataset to investigate and evaluate markerless computer-vision movement tracking.
- Compare estimated pose landmarks with available reference measurements where compatible.
- Document participant coverage and limitations.

### C. Stanford FAIR Movement Biomechanics Datasets

Dataset collection: https://fair.stanford.edu/

Requirements:
- Investigate the available biomechanics and human-movement datasets.
- Identify relevant walking, running, jumping, squatting and other movement activities.
- Inspect motion-capture, biomechanical and skeletal data formats.
- Extract relevant joint and movement measurements where available.
- Investigate whether reference biomechanics measurements can support validation of MoveGuard's movement features.
- Document compatibility, licensing and limitations.

### D. KIMORE Dataset

Research and dataset information: https://aimagelab.ing.unimore.it/imagelab/researchActivity.asp?idActivity=13

Requirements:
- Investigate rehabilitation exercise recordings.
- Inspect RGB, depth and skeletal information where available.
- Identify available exercise categories and clinical movement-performance scores.
- Extract relevant temporal movement features.
- Investigate its suitability for rehabilitation movement-quality assessment.
- Document the original annotation system and limitations.

IMPORTANT:
These datasets are not necessarily interchangeable. Some contain RGB video, some contain depth information, some contain skeletal coordinates, and others contain motion-capture or biomechanical measurements.

Never assume that all four provide the same data types, exercises, labels or clinical annotations.

## 3. Dataset Acquisition and Inspection

Before downloading or integrating any dataset:

1. Locate the original research publication and official dataset repository.
2. Verify the dataset's authenticity and source.
3. Inspect the available downloadable files and formats.
4. Identify licensing conditions, research-only restrictions and redistribution limitations.
5. Identify participant count, exercise count, recording count and available annotations.
6. Determine whether the dataset contains RGB videos, depth videos, skeletal landmarks, motion-capture measurements or clinical scores.
7. Identify missing labels and incompatible formats.
8. Produce a dataset inventory documenting all findings.

Do not fabricate dataset contents, download links, labels or availability.

Download only datasets that can legally be accessed and used for the intended development purpose.

If access requires registration, approval or a research agreement, document the requirement instead of bypassing it.

## 4. Unified Dataset Architecture

Create a common dataset representation so compatible information from different datasets can be used within the same MoveGuard pipeline.

Organise the dataset using a consistent structure:

- dataset_id
- participant_id
- recording_id
- exercise_type
- movement_phase
- recording_format
- frame_timestamp
- camera_angle
- pose_landmarks
- landmark_confidence
- movement_features
- annotation_source
- movement_quality_label
- observable_deviation_labels
- reference_measurements
- annotation_confidence
- dataset_source
- licence_information

Use separate optional fields when particular datasets do not provide certain information.

Never invent missing measurements or labels to make datasets appear compatible.

Maintain the original dataset files separately from processed data.

## 5. Video Preprocessing and Pose Extraction

For datasets containing compatible video:

- Implement video ingestion and validation.
- Extract frames using configurable sampling rates.
- Preserve timestamps and temporal ordering.
- Detect corrupted, incomplete or unusable recordings.
- Apply consistent frame resizing and preprocessing.
- Run MediaPipe Pose or an appropriate equivalent to estimate 33 body landmarks.
- Preserve landmark visibility and confidence information.
- Handle missing landmarks without silently treating them as valid measurements.
- Support temporal segmentation of complete movements into meaningful phases.
- Store extracted landmarks separately from the original video.

For datasets containing pre-existing skeletal or motion-capture measurements, build separate adapters instead of unnecessarily converting them into video.

Do not assume that landmarks from different systems use identical coordinate systems, joint definitions or reference conventions. Implement appropriate mapping and coordinate normalisation, retaining original measurements for traceability.

## 6. MoveGuard-Specific Dataset Collection

In addition to the four public research datasets, establish a workflow for collecting a dedicated MoveGuard dataset.

Prioritise:

- Squats.
- Jump landings.
- Running.
- Movement symmetry.
- Knee alignment.
- Hip and knee movement.
- Trunk movement.
- Balance and stabilisation.
- Movement consistency across repetitions.

Include appropriate variations in:
- Participant body proportions.
- Age groups, subject to appropriate consent and research safeguards.
- Recording environments.
- Lighting conditions.
- Camera positions.
- Camera distances.
- Clothing and partial occlusion.
- Movement speeds.

Obtain informed consent and use appropriate privacy and data-retention controls.

Do not ask participants to deliberately perform dangerous movements to create faulty examples.

## 7. Physiotherapist Annotation Workflow

Build a structured annotation system for qualified reviewers.

Allow reviewers to:

- View recordings and individual frames.
- Review pose landmarks and movement trajectories.
- Identify movement phases.
- Label observable movement deviations.
- Record movement-quality assessments.
- Record confidence and uncertainty.
- Add comments and supporting observations.
- Review and resolve conflicting annotations.

Where appropriate, distinguish between:
- Correct or expected movement.
- Observable movement deviation.
- Insufficient evidence.
- Unreliable camera tracking.
- Unclassifiable movement.

Do not treat every movement variation as an injury or medical abnormality.

Maintain annotation provenance and reviewer information securely.

## 8. Feature Extraction

Develop a reusable feature-extraction pipeline for:

- Joint angles.
- Knee and hip alignment.
- Left/right symmetry.
- Range of motion.
- Trunk inclination.
- Movement velocity.
- Movement consistency.
- Landing mechanics.
- Stabilisation characteristics.
- Temporal changes across repetitions.
- Landmark confidence and tracking reliability.

Use temporal features rather than relying exclusively on individual frames.

Account for differences in camera orientation, coordinate systems, body proportions and movement speeds.

Do not claim that 2D camera measurements provide fully accurate 3D biomechanics without appropriate validation.

## 9. AI Model Development and Training

Develop a modular model architecture.

Investigate and compare suitable models, including:

- Temporal 1D-CNN.
- GRU.
- LSTM.
- Other appropriate temporal sequence models.
- Suitable graph-based approaches where justified by the available skeletal data.

Use pretrained pose-estimation models for landmark extraction rather than assuming a custom pose-estimation model must be trained from scratch.

Train custom models for the movement-analysis tasks that are supported by sufficiently labelled data.

Separate the following tasks:

1. Exercise classification.
2. Movement-phase detection.
3. Movement-quality classification.
4. Observable deviation classification.
5. Movement-risk categorisation, only where defensible labels and validation support it.

Do not combine unrelated datasets into one model without checking label compatibility and measurement consistency.

## 10. Training, Validation and Testing

Implement:

- Participant-level training, validation and testing splits.
- Protection against participant and recording leakage.
- Cross-dataset evaluation where compatible.
- Leave-one-participant-out evaluation where appropriate.
- Class-imbalance analysis.
- Data augmentation where scientifically justified.
- Hyperparameter tracking.
- Model versioning.
- Reproducible training configurations.

Evaluate using:

- Precision.
- Recall.
- F1-score.
- Confusion matrices.
- Per-class performance.
- Calibration.
- Performance across different recording conditions.
- Generalisation to unseen participants.

Never report training or validation results as independent test results.

Never invent accuracy, model performance, dataset sizes or training completion.

## 11. Real-Time MoveGuard Integration

Integrate the validated movement-analysis pipeline into the actual application.

Expected flow:

Camera input → Pose estimation → Landmark validation → Movement segmentation → Feature extraction → Trained model inference → Confidence evaluation → Movement feedback → Exercise recommendation.

The application must:

- Distinguish tracking failure from an actual movement deviation.
- Avoid producing confident feedback from insufficient evidence.
- Show understandable explanations of model outputs.
- Display relevant movement measurements.
- Provide appropriate confidence information.
- Store genuine assessment results only.
- Keep simulated demonstrations clearly labelled as simulated.

## 12. Fitness Planner Integration

Connect the movement-analysis output to MoveGuard's fitness planner.

The planner must:
- Use validated movement findings.
- Select exercises from a vetted exercise library.
- Provide exercise demonstrations.
- Display instructions, sets, repetitions and rest periods.
- Support progress tracking.
- Offer suitable modifications and precautions.
- Support the six-minute corrective routine concept.
- Avoid generating unsupported medical treatments.

Gemini may explain validated findings, but must not independently invent movement measurements, diagnoses or exercise prescriptions.

## 13. Dataset and Model Management

Implement:
- Dataset versioning.
- Dataset source tracking.
- Licence and consent tracking.
- Preprocessing version tracking.
- Annotation versioning.
- Model checkpoints.
- Training configuration records.
- Evaluation reports.
- Model deployment versioning.
- Reproducible experiments.

Protect participant data and restrict access according to user roles.

Do not automatically use users' assessment videos for model training. Require explicit, informed consent and an approved data-handling workflow.

## 14. Required Development Deliverables

Produce the following:

1. Dataset inventory and compatibility report.
2. Dataset acquisition scripts or documented acquisition procedures.
3. Dataset inspection and validation tools.
4. Video preprocessing pipeline.
5. Pose-landmark extraction pipeline.
6. Unified dataset schema.
7. Physiotherapist annotation workflow.
8. Feature extraction implementation.
9. Model training scripts.
10. Training and validation reports.
11. Independent evaluation reports.
12. Model inference API.
13. MoveGuard application integration.
14. Dataset and model documentation.

## 15. Implementation Rules

Do not pretend all datasets have been downloaded or integrated simply because their names appear in the code.

Do not generate artificial research results.

Do not silently substitute synthetic data for genuine research data.

Do not claim a trained AI model exists when only a pretrained pose-estimation model or demonstration has been integrated.

If a dataset is inaccessible, incompatible or insufficiently labelled, document the limitation and identify what additional data or annotation work is required.

Build the pipeline incrementally, validate each stage and maintain a clear distinction between completed, partially completed and planned capabilities.

The final objective is a reproducible, scientifically defensible computer-vision and machine-learning system that supports MoveGuard's real movement-analysis and fitness-planning functionality.
