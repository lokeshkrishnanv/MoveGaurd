# BioCV dataset: dossier (`biocv`)

Investigated 2026-12-14 for MoveGuard, following `docs/briefs/ml-dataset-research.md`. Every fact below was checked against the primary sources in the evidence log (section 12). Anything that could not be confirmed is marked **Not verified**, with the reason.

> **Independent fact-check, 2026-12-14.** A second pass re-fetched the archive record, README.md, LICENSE.md, the EPrints and DataCite exports, the DOI resolvers, Crossref, the *Scientific Data* article (text, Tables 1–5, Figs 1–2), the camera-mc-dev repositories, Needham et al. 2021 and Wade et al. 2023. Access, licence terms, file sizes, MD5s, participant counts, activities, event definitions and validation figures all matched. Statements that were changed are marked **[Fact-check: corrected]** and statements that were added are marked **[Fact-check: added]**. The evidence is in rows 28–36 of §12.

**Summary.** BioCV comes from CAMERA at the University of Bath. For 15 healthy adults performing countermovement jumps, walking, running and two-footed hopping, it provides:
- video from 9 hardware-synchronised cameras at 200 fps;
- Qualisys marker trajectories at 200 Hz, with joint centres from Visual3D;
- in-floor force plates and Visual3D gait and jump events;
- camera calibrations for each participant;
- photogrammetry scans.

Its main value for MoveGuard is **validating markerless tracking** (MediaPipe against synchronised mocap). That was the purpose it was built for; this dossier does not compare it with the other three datasets. It contains **no movement-quality, deviation, clinical or risk labels**. Access is **on request**, and use is governed by a custom Data Use Agreement that limits use to **research purposes only**. The University of Bath holds copyright, all rights are reserved, and the data may not be redistributed without permission. **The published terms allow neither commercial use nor training models for a product.** No data sample could be inspected: every data file returns HTTP 401 until access is approved.

> **Correction to the starting hint and to `docs/brief/AI_TRAINING_SPEC.md` §2B.** The DOI `10.1038/s41597-024-04137-4` does not exist. doi.org returns 404, and the DOI handle API returns `responseCode 100` (handle not found). The correct DOIs are:
> - BioCV article: **`10.1038/s41597-024-04077-3`**
> - dataset: **`10.15125/BATH-01258`**
>
> The spec file must not be edited, so record this in `docs/ML_ARCHITECTURE.md` or the inventory instead.

---

## 1. Identity

| Field | Value |
|---|---|
| Full name | *BioCV Motion Capture Dataset* (archive title). The README is headed "BioCV Dataset: Synchronised motion, force and video". |
| dataset_id | `biocv` |
| Version / dates | Archive record **version 1**, published 27 September 2024. README.md and LICENSE.md are both dated 2024-06-20. Article received 2 Feb 2024, accepted 31 Oct 2024, published 28 Nov 2024. The archive gives collection dates of 2 Feb 2022 to 18 Mar 2022, but these are doubtful: the same cohort appears in a paper published 19 Oct 2021 (see §11, Q7). **[Fact-check: added]** That paper (Needham et al. 2021) was received by *Sci Rep* on 22 April 2021 and cites the same ethics approval, EP1819052. The data were therefore collected before April 2021. Ethics approval: University of Bath EP1819052 (25/07/19). |
| Maintainers / institution | Centre for the Analysis of Motion, Entertainment Research and Applications (CAMERA), University of Bath, spanning the Department of Computer Science and the Department for Health. The rights holder is the University of Bath. The archive names Murray Evans as contact person, but asks that "all matters concerning this item" go first to the Research Data Service (`research-data@bath.ac.uk`). Funding: RCUK CAMERA grants EP/M023281/1 and EP/T022523/1. |
| Primary citation (article) | Evans, M., Needham, L., Wade, L., Parsons, M., Colyer, S., McGuigan, P., Bilzon, J. & Cosker, D. "Synchronised Video, Motion Capture and Force Plate Dataset for Validating Markerless Human Movement Analysis". *Scientific Data* **11**, 1300 (2024). https://doi.org/10.1038/s41597-024-04077-3 |
| Dataset citation (as given by the archive) | Evans, M., Needham, L., Wade, L., Parsons, M., Colyer, S., McGuigan, P., Bilzon, J., Cosker, D., 2024. *BioCV Motion Capture Dataset*. Bath: University of Bath Research Data Archive. https://doi.org/10.15125/BATH-01258 |
| Companion code | https://github.com/camera-mc-dev, with repositories mc_core, mc_reconstruction, mc_opensim, mc_grabber, mc_base and mc_sds. The article also names `mc_annotator`, but no such repository was in the public organisation listing on 2026-12-14. |

## 2. Authenticity and sources

| Source | URL | Role |
|---|---|---|
| Article (version of record) | https://www.nature.com/articles/s41597-024-04077-3 | Peer-reviewed data descriptor in *Scientific Data* (Springer Nature). Open access under CC BY 4.0, which covers the article only. |
| Official data repository | https://researchdata.bath.ac.uk/1258/ (the DOI 10.15125/BATH-01258 resolves to `.../id/eprint/1258`, which redirects here) | University of Bath Research Data Archive (EPrints 3.4). This is the only official distribution point. |
| Dataset documentation | https://researchdata.bath.ac.uk/1258/1/README.md and https://researchdata.bath.ac.uk/1258/24/LICENSE.md | Public. |
| File listing with sizes and MD5 | https://researchdata.bath.ac.uk/cgi/export/eprint/1258/XML/bata-eprint-1258.xml | Public EPrints metadata export. |
| Companion tools | https://github.com/camera-mc-dev | Calibration, 3D fusion, OpenSim fitting, and the BioCV pipeline documentation. |

How authenticity was established:
1. **DOI checks.** The article DOI resolves to nature.com in both the DOI handle API and Crossref. Crossref metadata gives the title, the eight authors, *Sci Data* 11:1300 and a publication date of 2024-11-28.
2. **Article to archive.** The article's Data Records section names the archive record `https://researchdata.bath.ac.uk/id/eprint/1258` and cites the dataset DOI 10.15125/BATH-01258 as its ref. 25.
3. **Archive to article.** The dataset DOI resolves to the bath.ac.uk record. That record links back to the article ("Related papers"), and its DataCite metadata includes an `IsReferencedBy` relation to the article.
4. **Creators.** The record lists the same eight creators as the article, with ORCIDs.
5. **Checksums.** The MD5 hashes of the downloaded README.md (`b6a49ca183126edc556d23d8a05235d0`) and LICENSE.md (`61f4489013efc2fa06d97a9cd6191f90`) match the hashes the archive publishes.
6. **Independent corroboration.** Two earlier peer-reviewed papers from the same group describe the same cohort and setup:
   - Needham et al. 2021, *Sci Rep* 11:20673, https://doi.org/10.1038/s41598-021-00212-x. It gives identical anthropometrics and the same 9 JAI cameras and 15 Qualisys Oqus cameras, frame-locked at 200 Hz.
   - Wade et al. 2023, *PLOS ONE* 18(11), https://doi.org/10.1371/journal.pone.0293917. It cites the same ethics number, EP1819052.

   The BioCV article lists both papers as having used a pre-release version of the dataset.

**Conclusion:** the dataset is authentic. Obtain it only from the University of Bath archive record 1258. **[Fact-check: corrected]** The earlier text said "No other official mirror exists", which is an absence claim that cannot be proven. What was verified is that neither the article nor the archive names any other official distribution point. Do not use unofficial copies.

## 3. Access

**Access type: on request, with acceptance of a Data Use Agreement (DUA).** There is no direct download and no self-service registration.

Evidence:
- **Archive record:**
  - Wording: "Request Access to restricted data — Access on request: The data are provided freely, but to adhere to our ethical commitments we must ensure [...] We ask that users explicitly agree to suitable terms before downloading."
  - EPrints metadata: `access_types` is `request`, `full_text_status` is `restricted`, and every data file has `security` set to `staffonly`.
- **Article ("Usage Notes / Accessing the data"):** "[...] they will be presented with information about the dataset and a button to request access. Access to the data is unlikely to be denied - the request process exists to satisfy ethical requirements [...]".
- **LICENSE.md:** "The dataset is available on request from the University of Bath Research Data Archive [...]; you will be asked to agree to the above terms before access is granted".
- **HEAD requests on 2026-12-14** to `.../1258/6/P03.tar`, `.../1258/25/calibrationUpdate.tar` and `.../1258/27/participantData.csv` all returned `401 Unauthorized` with `WWW-Authenticate: Basic realm="University of Bath Research Data Archive"`. Only README.md and LICENSE.md are public.

Procedure. This was documented but **not executed**. A human (the project owner) must carry it out and describe the intended use accurately.
1. Open https://doi.org/10.15125/BATH-01258, which leads to https://researchdata.bath.ac.uk/1258/.
2. Read README.md and LICENSE.md.
3. Click **"Request Access to restricted data"**. On 2026-12-14 this was a `mailto:` link to `research-data@bath.ac.uk` with the subject "Request access to restricted data (Dataset ID: 1258)".
4. In the request, state truthfully:
   - who is asking and on behalf of which organisation;
   - that MoveGuard is a commercial product;
   - the exact intended use (for example, internal validation of markerless tracking, with no redistribution).

   Include the licensing questions from §11 in the same message.
5. Accept the terms when asked. How access is then delivered is **Not verified**: it could be credentials for the HTTP Basic realm, time-limited links, or something else.
6. Once approved, download the files below to `MOVEGUARD_DATA_DIR/raw/biocv/v1/`, which is outside the OneDrive-synced repository (`docs/ML_ARCHITECTURE.md` §2):
   - the participant archives you need;
   - `calibrationUpdate.tar`, `markerNotes.tar`, `participantData.csv` and `MarkerNames.xlsx`.

   Then:
   - verify each file's MD5 against §6;
   - record sha256 values in `MANIFEST.json`;
   - extract in place, as the article recommends: put the participant archives and `calibrationUpdate.tar` in one `biocv/` directory and extract them there, which writes the updated calibrations into each participant directory.
7. Keep the raw videos and any extracted frames access-controlled, and never in synced or shared folders, because the terms forbid sharing.

## 4. Licence and permitted use

**Licence:** a custom *"BioCV dataset: License and Usage Agreement"* (LICENSE.md, dated 2024-06-20), which users must accept as a Data Use Agreement.
- The archive's licence field for every data and documentation file is `all_rights_reserved` ("All Rights Reserved").
- Copyright: "The University of Bath".
- The CC BY 4.0 licence applies **only to the Scientific Data article**, not to the dataset.

Key terms, quoted verbatim from LICENSE.md:
> "Participants have given informed written consent to have images and motion data included in this dataset and made public, on the understanding that the data is used responsibly and respectfully for research purposes only."
>
> "The dataset remains copyright "The University of Bath". Distribution of the dataset is only with the permission of "The University of Bath" and the researchers responsible for the creation/management of the dataset. Users of the dataset must accept this Data Use Agreement."
>
> "The dataset must not be used in any way which could be deemed disrespectful or demeaning to the participants, and no attempt may be made to identify the people shown in the video footage. Any models or visualisations created using the dataset must remain at all times respectful of the participants and must not be shared without a genuine research interest."

Archive access statement (verbatim): "[...] participants have granted permission for their data to be used in the context of biomechanics and machine vision research, that the data are not to be shared outwith the dataset itself, and are not to be used for any purposes which could be considered demeaning, or cause embarrassment or harm to any participant."

Article (verbatim): "[...] and that the data is to be used only for its intended purpose (the validation and development of markerless and marker based motion capture technologies)."

**[Fact-check: added]** README.md (verbatim, section "Data"): "It is important that users of the dataset respect the participants and use the data only within the context of human motion capture studies." This is a further scope limit, alongside LICENSE.md's "research purposes only".

University of Bath archive licence policy (verbatim, https://researchdata.bath.ac.uk/protocols/licences/): "The most restrictive condition is to reserve all rights. This allows end users to view data to confirm research findings, but restricts the use of data for other purposes." It adds: "Additional permissions may be granted to specific data users, [...] may require the user to sign an agreement before re-using the data."

| Use | Status | Basis |
|---|---|---|
| Research use (biomechanics or machine vision, including markerless validation) | **Permitted** once the request is approved and the DUA accepted | LICENSE.md, archive, article |
| Commercial use | **Not permitted** under the published terms ("research purposes only"). No commercial licence is offered. **[Fact-check: corrected]** It would need separate permission from the University of Bath. The archive's licence policy says "Additional permissions may be granted to specific data users, and may require the user to sign an agreement before re-using the data". The earlier wording, "written permission", was an inference. | LICENSE.md, archive licence policy |
| Training models for a product | **Not permitted** under the published terms: use is research-only, and models "must not be shared without a genuine research interest". Deploying a model trained or tuned on BioCV in MoveGuard would need separate permission from the University of Bath. **[Fact-check: added]** The creators do expect *research* training: the article suggests annotating the markerless trials "and use it as training data to specialise their detectors". The archive says those trials let practitioners "augment the training of any relevant algorithms". That grants nothing for product use. | LICENSE.md, article, archive |
| Redistribution of raw or derived copies | **Not permitted** without permission ("Distribution [...] only with the permission of The University of Bath [...]"; "not to be shared outwith the dataset itself") | LICENSE.md, archive |
| Attribution | LICENSE.md has no explicit attribution clause. The archive gives a "Cite this dataset as" text, so cite both the article DOI and the dataset DOI. | Archive record |
| Showing participants | No attempt may be made to identify participants, and visualisations must not be shared without a genuine research interest. Therefore no BioCV frames in marketing material, the product UI or public demos. | LICENSE.md |

**MoveGuard registry classification** (`docs/ML_ARCHITECTURE.md` §0.3 licence gate):
- licence id: custom DUA, all rights reserved;
- permitted purpose: **`research` only**, and only after approval;
- **`product`: refused**.

**Ambiguities to clarify with the owners** (also listed in §11):
1. Does internal validation of a commercial product's tracking accuracy count as "research purposes" and as the article's "intended purpose"? **[Fact-check: added]** One point is relevant to the question but grants no rights: the article's Usage Notes say "It may also be possible to use this dataset with commercial software such as Theia3D (Theia Markerless, Inc)".
2. May aggregate results, such as error statistics or plots without participant imagery, be published or used in product documentation?
3. Are derived data covered by the redistribution restriction? Examples are MediaPipe landmarks extracted from BioCV videos, reprojected joint-centre tracks and computed features. MoveGuard should assume they are.
4. May thresholds or parameters tuned on BioCV (for example, tracking-confidence cut-offs) ship in the product?
5. May contracted reviewers or physiotherapists view the videos?
6. What retention, deletion and security obligations apply? None are stated.

**Companion code licence.** mc_base's `CITATION.cff` declares `license: GPL-3.0`. No LICENSE file was found in the roots of mc_core, mc_reconstruction, mc_opensim or mc_base, and GitHub detects no licence for any repository in the organisation. The licence of each repository is therefore **Not verified**. **[Fact-check: added]** A recursive search of every repository tree found only one licence file. It is a vendored third-party `LICENSE.txt` in `mc_core/src/imgproc/idiapMSER/`, and it is the GNU GPL version 3 text for the bundled MSER code, so mc_core contains GPL-3.0 code whatever the repository's own licence turns out to be. Do not copy this code into MoveGuard product code: GPL-3.0 is a copyleft licence, and the actual licence is unconfirmed. The calibration text format is simple enough to reimplement.

## 5. Contents

### 5.1 Modalities, capture systems and rates

| Modality | System (article Tables 2–4, archive notes) | Rate / resolution | Format |
|---|---|---|---|
| RGB video | 9 × JAI SP-5000C-CXP2-C cameras (CoaXPress). Lenses: 7 × KOWA LM6HC (6 mm) and 2 × LM8HC (8 mm), all wide angle. 3 × SISO microEnable 5 AQ8-CXP6D frame grabbers and a SISO OptoTrigger 5, running custom CAMERA recording software. Cameras sit in a circle at about waist height, with the force plates at the centre. The volume is lit by LED floodlights with diffusers plus bounced fill light. | **200 fps**. The article gives a centre crop at "HD resolution (1920 x 1080, 2 MP)", and Wade et al. 2023 also gives 1920x1080. The archive's technical notes say "1920x1280": **discrepancy** (Q9). | MP4 container, **H.265/HEVC, yuv444p**, encoded with FFmpeg. Files are numbered 0–8 to match the calibration files (article). **[Fact-check: corrected]** The tool documentation (`mocapPipe.md`) shows only `00.mp4`, for camera 00. It does not show `00.mp4` … `08.mp4` as previously stated, so the names `01.mp4`–`08.mp4` are an inference and **Not verified**. Some players cannot decode yuv444p. FFmpeg, VLC and OpenCV with the FFmpeg backend work. |
| Optical marker mocap | 15 × Qualisys Oqus cameras with Qualisys Track Manager (QTM) v2019.3. Labelling and gap filling were done in QTM (spline fill for gaps of 10 frames or fewer). Processing was in Visual3D v6: low-pass filter (4th-order Butterworth, 12 Hz), then a 6DoF model. | **200 Hz**, hardware frame-locked to the video | `.c3d` files: `raw.c3d` (raw markers plus analog channels, as exported by QTM), `markers.c3d` (processed markers, joint-centre "markers" and analog channels) and `led.c3d` (trajectory of the synchronisation LED) |
| Force plates | 4 × Kistler 9287CA plates set into the floor and recorded in QTM. For event processing the authors zeroed the force data at the start of each trial; whether the stored analog channels are also zeroed is **Not verified**. | **1000 Hz** analog according to the archive; the article does not state the rate | Analog channels inside the `.c3d` files (README). Channel layout **Not verified**. |
| Events | Visual3D `automatic_gait_events` for walking and running; force-based events for jumps | Given both as times and as frame numbers | `markers.events.frames` and `markers.events.time`, which are text tables with metadata rows followed by data |
| Camera calibration | Circle-grid board, OpenCV intrinsics and Ceres bundle adjustment. The calibration was aligned to Qualisys using annotations of the L-frame plus a single marker moved through the volume. An updated, recommended calibration is in `calibrationUpdate.tar`. | One per participant session (cameras may have moved between sessions) | Text file containing the image size, K (3×3), L (4×4, mapping world to camera coordinates: `p_c = L p_w`) and five distortion values `[r2, r4, t0, t1, r6]` in OpenCV/Bouguet order. Also `.grid` detection files and the `calib_00` videos. Board circle spacing is 78.5 mm (README). |
| Photogrammetry | 64 DSLRs (50 × Canon EOS 1300D and 14 × EOS 2000D, with EF-S 18–55 mm lenses), CaptureGrid triggering and Agisoft PhotoScan | A-pose and C-pose scans per participant, plus an optional calibration-target set | Images (format **Not verified**) and Wavefront `.obj` point clouds. Origin markers on the floor plate are at (0,0,0) and (±200, ±200, 0) mm. |
| Participant data | n/a | n/a | `participantData.csv` (height and mass), `MarkerNames.xlsx` (each marker, and whether it is raw or produced by processing) and `markerNotes.tar`. **[Fact-check: corrected]** The earlier text described `markerNotes.tar` as "one text file per participant", which no source says. The article describes "Detailed notes for every trial, outlining marker gaps and sizes" (especially gaps during force-plate contact). The archive's internal file layout and format are **Not verified**. |

### 5.2 Participants
- **15 healthy volunteers.** All gave written informed consent both to take part and "to have video/image data of themselves included in a public dataset".
- **Sex: 8 female and 7 male**, according to the abstract ("7 males, 8 females"), Methods, README and archive. The article's Background list says "(7 female, 8 male)", which contradicts this (Q8). **[Fact-check: added]** Needham et al. 2021 and Wade et al. 2023, which describe the same cohort, both report 7 males and 8 females. This supports 8 female and 7 male.
- **Anthropometrics** (from the article): males 1.82 ± 0.11 m and 85.7 ± 11.1 kg; females 1.65 ± 0.08 m and 63.2 ± 6.0 kg.
- **Age:** not reported in the dataset article, README or archive. Wade et al. 2023 used the same 15 participants (7 male, 8 female; same ethics approval; pre-release data) and reports **26 ± 5 years**. This is a secondary source and should be confirmed.
- **Participant IDs:** P03, P04, P06, P08, P09, P10, P13, P16, P17, P18, P19, P24, P26, P27, P28 (not contiguous).
- **Health status:** healthy only. There is no clinical group, and no injury history or leg dominance is published.
- **Clothing and shoes:** foot markers were placed on the shoes, so participants were shod. The Fig. 2 sample frames show tight-fitting athletic clothing.

### 5.3 Activities and recording counts
Per participant, from the article's Table 1 and the README:

| Tag | Trials | Description |
|---|---|---|
| `CMJM` | 5 | Countermovement jump, maximal effort, **hands held on the waist** |
| `CMJS` | 5 | Countermovement jump, sub-maximal effort (the README says "self selected effort") |
| `WALK` | 10 | Straight-line overground walk at a self-selected pace, crossing the capture volume |
| `RUN` | 10 | Straight-line overground run at a self-selected pace |
| `HOP` | 1 | Two-footed hopping in place on the force plates (10 hops) |
| `ML_*` | 5 | Markerless trials: one each of CMJM, CMJS, WALK, RUN and HOP, with **video only** (no markers, mocap or force data) and not cropped |
| static | 1 | Mocap-only static trial (README; trial name **Not verified**) |
| `calib_00` | 1 | Calibration-board videos (9) plus `.grid` files |

- Movement order was randomised between participants. Each participant completed everything in one session, with all trials of one movement done consecutively.
- **Derived totals.** These come from the documented structure and errata and are **Not verified** against archive contents.

  | Item | Count |
  |---|---|
  | Planned primary trials | 465 (15 × 31) |
  | Primary trials that exist (P28_RUN_10 is missing) | 464 |
  | Primary trials with both video and mocap (P04_WALK_05 lost its video) | 463 |
  | Markerless trials | 75 |
  | Countermovement jumps | 150 (75 maximal, 75 sub-maximal) |
  | Walking trials | 150 |
  | Running trials | 149 |
  | Hop trials | 15 (about 150 hops) |

  Each trial has 9 videos.
- **Mocap labelling window:**
  - Walking and running: labelled only from the heel strike before the first stance on the force plate to the toe-off after the last stance on the force plate. Only the steps around the plates have labelled markers.
  - Jumping and hopping: the entire trial is labelled.

### 5.4 Annotations, labels and reference measurements
- There are **no** movement-quality scores, deviation labels, clinical scores, expert ratings, risk labels or human phase annotations.
- **Events** (Visual3D):

  | Activity | Event codes | Meaning |
  |---|---|---|
  | Walking and running | `RON` / `LON` / `ROFF` / `LOFF` | Touch-down and toe-off taken from the force plates |
  | Walking and running | `RHS` / `LHS` / `RTO` / `LTO` | Touch-down and toe-off taken from mocap |
  | Jumps | `First_Movement` | Vertical force below body weight for 20 consecutive frames during the countermovement |
  | Jumps | `Stable` | Vertical force stays within 3 SD of body weight after landing |

  - Hop events: **Not verified** (they are not mentioned).
  - Explicit take-off or landing (initial contact) events for jumps are not listed, but they can be derived from the force data.
- **Joint centres** (Visual3D, in `markers.c3d`):
  - ankle, knee, elbow and wrist: the point 50% of the way between the medial and lateral markers;
  - hip: regression of Bell et al.;
  - shoulder: 2.5 cm below the acromion markers. The article calls this "non-standard" and advises building your own model from `raw.c3d` for shoulder analysis;
  - MTP: midpoint of MTP1 and MTP5.
- **Who produced them:** the dataset authors, through instrumented and semi-automated processing (marker labelling in QTM, then Visual3D). These are not human ratings, so inter-rater reliability does not apply.
- **No joint angles or OpenSim kinematics** are listed among the files. mc_opensim provides `configs/biocv_fullbody_markers.osim` plus scaling and IK setups (`scale_markers.xml`, `ik_markers.xml`) for computing them.

### 5.5 Coordinate systems, units and time
- **World frame:** the lab frame is set by the Qualisys L-frame (origin and ground plane), and the video calibration is aligned to it.
- **Vertical axis: z points up, and the floor is the x–y plane.**
  - The mc_opensim config says "Here in CAMERA we like to use z-up and and x-y ground plane".
  - Needham et al. 2021 give Z as superior–inferior. **[Fact-check: added]** Their Fig. 1 caption, which describes the pre-release setup, says "The origin of a right-handed coordinate system was set in the centre of the force plates at position O with the positive z-axis set normal to the X–Y floor plane". Whether the published data keep this origin is **Not verified**.
  - The article's validation cuboid runs from (−750, −1500, 0) to (750, 1500, 2000) mm above the plates.
- **Direction of travel:** which horizontal axis it runs along is **Not verified**. Needham et al. 2021 give X as anterior–posterior in the Methods but as medial–lateral in a figure caption. The article's Fig. 2a shows the x and y axes on the floor at the force plates. Compute the direction from the data.
- **Units: millimetres.** The article gives coordinates in mm, and mc_opensim converts mm to m when writing `.trc` files. The `POINT:UNITS` value in the c3d files is **Not verified**.
- **Camera model:** `p_c = L · p_w`, with intrinsics K. The distortion vector `[r2, r4, t0, t1, r6]` is OpenCV's `(k1, k2, p1, p2, k3)`.
- **Time:** primary trials are cropped and aligned so that video frame *n* is mocap frame *n* at 200 Hz. Mind 0- versus 1-based indexing. Validation found that mocap lags the video by **less than one frame**, with the minimum error between −1 and 0 frames. Markerless trials are not cropped.
- **Left/right:** the `_L` and `_R` suffixes are the participant's anatomical left and right.

### 5.6 Marker set
- **The marker counts disagree between sources:**
  - BioCV article: **38 individual markers plus eight 4-marker clusters** (Methods and Fig. 1);
  - archive: "full set of 42 motion capture markers";
  - Needham et al. 2021 and Wade et al. 2023, describing the same cohort: "44 individual markers and eight clusters".

  `MarkerNames.xlsx` is authoritative but restricted (Q10).
- **Labels shown in the article's Fig. 1** (right side; the left side uses `_L`):
  - individual markers: `ACROM_R`, `CLAV`, `XIP_PROC`, `C7`, `T10`, `ELB_LAT_R`, `ELB_MID_R`, `WRI_LAT_R`, `WRI_MID_R`, `HAND_R`, `ILCREST_R`, `ASIS_R`, `PSIS_R`, `KNEE_LAT_R`, `KNEE_MID_R`, `MAL_LAT_R`, `MAL_MID_R`, `HEEL_R`, `MTP1_R`, `MTP5_R`, `TOE_R`;
  - clusters: `UA_{PR,DI}_{ANT,POST}_R` (upper arm), `LA_…` (forearm), `UL_…` (thigh) and `LL_…` (shank).
- **The authors' OpenSim IK setup** (`mc_opensim/configs/ik_markers.xml`) uses the same names, with two differences:
  - it writes **`_MED_`** where Fig. 1 has `_MID_` (`ELB_MED_R`, `WRI_MED_R`, `KNEE_MED_R`, `MAL_MED_R`);
  - it also references the joint-centre labels `LEFT_SHO`, `RIGHT_SHO`, `LEFT_HIP` and `RIGHT_HIP` with weight 0.

  The exact labels in the published c3d files are **Not verified**.
- **Count check.** The IK setup has 38 individual labels: 6 trunk and shoulder, 5 per arm, 6 pelvis and 8 per leg and foot. This agrees with the article's 38.
- **No head or face markers.** The foot markers are on the shoes. The only hand marker is on the third MCP joint.

### 5.7 Synchronisation and calibration quality (from the article)
- **Synchronisation:**
  - all 9 cameras are hardware-triggered by a TTL pulse from the primary frame grabber;
  - the same pulse triggers Qualisys, and a common stop signal ends both recordings;
  - an Arduino-driven LED pair (visible and near-infrared) corrects the stop offset;
  - where the LED was not visible, the median end-frame offset was applied and checked visually;
  - the force plates are synchronised inside QTM.
- **Spatial resolution:** a point must move about **4 mm** on average to shift 1 pixel in the action area.
- **Alignment error, original calibration:** mean absolute error 6.41 mm (3.8 mm above the plates, about 8 mm elsewhere). For toe markers at mid-stance it was 6.7 mm.
- **Alignment error, updated calibration** (`calibrationUpdate.tar`):
  - RUN_01 annotations: 4.3 mm overall (2.95 mm above the plates, 5.16 mm elsewhere);
  - WALK_01 check: 3.62 mm (2.31 mm above the plates, 4.17 mm elsewhere), against 6.34 mm with the original calibration.
- **Person size:** participants are about **500 pixels tall** when standing at the centre of the volume.

### 5.8 File formats and folder structure (as documented; not inspected)
```
biocv/                              (layout recommended by the article)
  participantData.csv               height and mass per participant
  MarkerNames.xlsx                  marker descriptions
  markerNotes.tar                   marker-gap notes for every trial (internal layout Not verified) [Fact-check: corrected]
  calibrationUpdate.tar             updated calibrations, extracted into each participant directory
  P03/ ... P28/                     one directory per participant (15)
    9 camera calibration files      Table 5 says "2x 9 .calib files" once the update is extracted
    calib_00/                       9 calibration videos and 9 .grid files
    P03_CMJM_01/ ...                primary trial: 9 videos (only 00.mp4 shown in tool docs; 01-08 inferred) [Fact-check: corrected], raw.c3d, markers.c3d,
                                    led.c3d (sometimes missing), markers.events.frames, markers.events.time
    <markerless trials>             9 videos only (the README names them ML_CMJM, ML_CMJS, ML_RUN, ML_WALK, ML_HOP)
    <static trial>                  mocap only
    photogrammetry/                 a.obj, c.obj, a/ and c/ (64 images each), optional t/ (calibration target)
```
- **Trial naming** `Pxx_<TAG>_<nn>` comes from the companion tool documentation (for example `P03_CMJM_01` and `P04_CMJM_01/00.mp4`) and from the errata (`P04_WALK_05`, `P28_RUN_10`).
- The exact names of the markerless, static and calibration files are **Not verified**.
- **Trial directory count:** both the README and the article's Table 5 say each participant has "37 trial directories". The README's own breakdown adds up to 38 or 39 (Q17).
- **Photogrammetry naming:** Table 5 and the README name the files `a.obj`/`c.obj` and the folders `a/`/`c/`. The article text says `a.obj`/`b.obj` and `a/`/`b/`.

### 5.9 Total size
- **The 15 participant archives total 184,700,272,640 bytes** (184.70 GB, or 172.02 GiB). They range from 4.77 GB to 14.52 GB (mean 12.31 GB); the archive itself says "typically 15 GB each".
- **P06 (5.18 GB), P10 (4.77 GB) and P16 (8.92 GB) are much smaller** than the other twelve (12.44–14.52 GB). The reason is unknown (Q11).
- **All 24 files** listed in the record total 184,700,949,651 bytes.

### 5.10 Known missing data and problems (article and README errata)
- `P04_WALK_05`: the videos were corrupted and lost; motion data still exists.
- `P28_RUN_10`: the trial is missing.
- `P08`: some videos have capture errors, where frames are missing and playback seems to jump back in time. Motion data is unaffected.
- Some trials, and **one whole participant**, have no `led.c3d`, so their time alignment is approximate.
- Marker gaps longer than 10 frames were left unfilled; `markerNotes.tar` has the details.
- Earlier CAMERA papers used pre-release data with different cropping, alignment and calibration, so their numbers may not reproduce exactly.

## 6. Download inventory

Source: the EPrints XML export (fields `filename`, `filesize`, `hash` (MD5) and `security`), retrieved 2026-12-14. GB means 10^9 bytes. "Restricted" means EPrints security `staffonly`, which returned HTTP 401 without approved access. The base URL is `https://researchdata.bath.ac.uk/1258/`.

| Doc | File | Bytes | GB | MD5 | Access |
|---|---|---:|---:|---|---|
| 1 | `README.md` | 9,493 | 0.00 | `b6a49ca183126edc556d23d8a05235d0` | Public (verified) |
| 24 | `LICENSE.md` | 1,156 | 0.00 | `61f4489013efc2fa06d97a9cd6191f90` | Public (verified) |
| 6 | `P03.tar` | 14,405,867,520 | 14.41 | `227f5769044cde4868006c7394bd53e3` | Restricted |
| 10 | `P04.tar` | 14,183,792,640 | 14.18 | `ce76bce4995b1061aa248268e66514da` | Restricted |
| 11 | `P06.tar` | 5,183,784,960 | 5.18 | `6b518d68e9e1e3361290ab0e67a23944` | Restricted |
| 12 | `P08.tar` | 13,715,251,200 | 13.72 | `a0c83f7707326f5a861fc0cabeb1604c` | Restricted |
| 13 | `P09.tar` | 14,199,408,640 | 14.20 | `3bdb6fb9c9c128289a951c0d55cbebf2` | Restricted |
| 14 | `P10.tar` | 4,773,693,440 | 4.77 | `d5f4bc49f8e19c75f94c9887d611053c` | Restricted |
| 15 | `P13.tar` | 14,284,779,520 | 14.28 | `c153833dcc376683d0dae1d2355d6caf` | Restricted |
| 16 | `P16.tar` | 8,920,975,360 | 8.92 | `69b75aa6fc9ed92d0761aca299f1602a` | Restricted |
| 17 | `P17.tar` | 13,758,812,160 | 13.76 | `1b5c8c1b4109acd72130cbc5fa629536` | Restricted |
| 18 | `P18.tar` | 13,825,413,120 | 13.83 | `e75a51a4f49f144a1482b2a4e85e7662` | Restricted |
| 19 | `P19.tar` | 14,521,354,240 | 14.52 | `7bcac068a3431b7f3dec80ce6dd207ed` | Restricted |
| 20 | `P24.tar` | 13,896,345,600 | 13.90 | `de8ef3a5ad30806056cfb08fef70de68` | Restricted |
| 21 | `P26.tar` | 13,070,182,400 | 13.07 | `4b3dd8ba4eb323003a9d8e4083815502` | Restricted |
| 22 | `P27.tar` | 13,517,905,920 | 13.52 | `3348d486fed9ee8207fc491097d0c4c4` | Restricted |
| 23 | `P28.tar` | 12,442,705,920 | 12.44 | `59601a1027e9d52b308a01fdb794fa48` | Restricted |
| 25 | `calibrationUpdate.tar` | 143,360 | 0.00 | `12bd32deee3bbc7e85dca8631f8b59ed` | Restricted |
| 26 | `markerNotes.tar` | 61,440 | 0.00 | `4489e0c9712c6d400ee41b5747def27c` | Restricted |
| 27 | `participantData.csv` | 500 | 0.00 | `1e72c44a2a875ad637016f3a6cbe0062` | Restricted |
| 28 | `MarkerNames.xlsx` | 305,666 | 0.00 | `868348df0b0862246b60c4b5894c3008` | Restricted |
| 2 | `bioCV-Consent-Form_Final.docx` | 71,291 | 0.00 | `bb3ebed285931560abfb159ff68c3511` | Restricted (ethics document) |
| 3 | `bioCV-data-management-plan.docx` | 25,462 | 0.00 | `5609ba5d8ec29a01f6f065ac5320a00a` | Restricted (data management plan) |
| 4 | `bioCV-participant-information-sheet_Final.docx` | 58,643 | 0.00 | `ebea534b04de85b9af76c1827b998fb0` | Restricted (ethics document) |
| | **Total (24 files)** | **184,700,949,651** | **184.70** | | |

Each file's URL is `https://researchdata.bath.ac.uk/1258/<Doc>/<File>`, for example `.../1258/6/P03.tar`. **[Fact-check: added]** This EPrints pattern is confirmed for the two public files only. For a restricted document, the server returns 401 for *any* file name: a made-up name under `/1258/6/` also returned 401, while a non-existent document number returned 404. A 401 therefore confirms that the document is access-controlled. It does not confirm the exact file URL. The file names come from the EPrints XML export.
- The archive publishes **MD5** checksums. Compute and store sha256 at acquisition time for `MANIFEST.json`.
- Whether approved users receive the three `.docx` ethics and data-management documents is **Not verified**.
- The record was last modified on 2026-12-14 at 15:52:52 (revision 497), so re-check this listing before acquiring.

## 7. Sample inspection

**Not performed.** No data file can be downloaded publicly: every data file returns HTTP 401 without approved access, and the brief forbids bypassing access controls. Nothing was saved under `.agent-builds/dataset-samples/biocv/`. Only the public `README.md` (9,493 B) and `LICENSE.md` (1,156 B) were downloaded, to a temporary scratch folder for reading, and both MD5s matched the archive.

Checklist for the first inspection once access is granted. Start with the smallest archive, `P10.tar` (4.77 GB), and check MD5 first.
- **Video:** decode with FFmpeg or OpenCV (HEVC, yuv444p). Record:
  - width and height, which settles 1080 versus 1280 (Q9);
  - frame count and fps metadata;
  - whether the video frame count equals the c3d frame count.
- **c3d** (parse with ezc3d as data only). Record:
  - `POINT:RATE` (expect 200) and `POINT:UNITS` (expect mm);
  - the full label list, including `_MID_` versus `_MED_` and the joint-centre labels;
  - `ANALOG:RATE` (expect 1000) and the force-plate channel names and types;
  - first and last frame numbers and gap ratios.
- **Event files:** column names, units and metadata rows. Check whether hops or jump take-off and landing appear.
- **Calibration:** parse it and reproject a few markers into images to confirm alignment. Compare the original and updated calibrations.
- **`participantData.csv`:** which columns exist (height and mass; any age or sex?).

## 8. Compatibility with MoveGuard

### 8.1 Landmark mapping: MediaPipe 33 to BioCV reference

| MediaPipe | BioCV reference (marker or Visual3D joint centre) | Mapping quality |
|---|---|---|
| 0 nose, 1–6 eyes, 7–8 ears, 9–10 mouth | **None** (no head markers) | Missing |
| 11/12 left/right shoulder | Shoulder joint centre, 2.5 cm below the acromion marker (non-standard definition; the label may be `LEFT_SHO`/`RIGHT_SHO`, **Not verified**), or the raw `ACROM_L`/`ACROM_R` markers | Approximate. Neither is the same point as the learned MediaPipe shoulder. |
| 13/14 elbows | Midpoint of `ELB_LAT_*` and `ELB_MID_*`/`ELB_MED_*` (epicondyles) | Good |
| 15/16 wrists | Midpoint of `WRI_LAT_*` and `WRI_MID_*`/`WRI_MED_*` (styloid processes) | Good |
| 17–22 pinky, index, thumb | **None** (`HAND_*` sits on the third MCP joint; nothing corresponds to these points) | Missing |
| 23/24 hips | Hip joint centre from Bell et al. regression on ASIS and PSIS markers | Approximate, with a known systematic offset. On this cohort, mean 3D hip differences for OpenPose, AlphaPose and DeepLabCut were 29–53 mm, with the detectors placing the hip more lateral and inferior (Needham et al. 2021). |
| 25/26 knees | Midpoint of `KNEE_LAT_*` and `KNEE_MID_*`/`KNEE_MED_*` | Good. Other detectors placed the knee about 20–30 mm below the marker-based centre (Needham et al. 2021). |
| 27/28 ankles | Midpoint of `MAL_LAT_*` and `MAL_MID_*`/`MAL_MED_*` | Good. Smallest errors in Needham et al. 2021 (1–15 mm). |
| 29/30 heels | `HEEL_*` marker on the shoe over the posterior calcaneus | Good to approximate (a surface marker, not MediaPipe's heel point) |
| 31/32 foot index | `TOE_*` marker on the shoe over the hallux distal phalanx, or the MTP centre (midpoint of MTP1 and MTP5) | Approximate |

Coverage against MoveGuard's landmark sets:
- **`REQUIRED_FOR_ANALYSIS` (11, 12, 23–32):** all 12 landmarks have a reference. Shoulders and hips are approximate.
- **`FULL_BODY_GATE`:** it also needs landmark 0 (nose), which has no reference.
- **MG15 (`ML_ARCHITECTURE.md` §4):** the head point is missing; every other MG15 joint is available.
- **Missing points used by MoveGuard features:**
  - MoveGuard's running direction rule uses the nose and `midEar`, which have no reference. Use the pelvis velocity from mocap instead.
  - Mid-points: `midHip`, `midShoulder` and `midAnkle` can be computed; `midEar` cannot.

MediaPipe has not been evaluated on BioCV in anything found here. A quick search turned up no published MediaPipe result on this dataset (not exhaustive). Because the hip and knee biases above come from label definitions, similar biases are plausible for MediaPipe, but they must be measured, not assumed.

### 8.2 Coordinate, time and image conversion
- **2D validation (primary method):**
  1. Project the mocap joint centres into each camera: `p_c = L·[X Y Z 1]ᵀ` (in mm).
  2. Normalise by depth and apply the OpenCV distortion `(k1, k2, p1, p2, k3)`.
  3. Multiply by K to get pixel coordinates in the original, distorted frame that MediaPipe sees.
  4. Divide by the image width and height to compare with MediaPipe's normalised landmarks.
  5. Compute MoveGuard's pixel-space features on both series with the same `moveguard_core` code.
- **3D comparison:** MediaPipe world landmarks are hip-centred metric estimates, while BioCV gives lab-frame coordinates in mm with z up. Compare orientation-free quantities (three-point joint angles, length ratios), or apply an explicit per-frame similarity alignment. Keep the original coordinates for traceability.
- **Time:** frame *n* of the video is frame *n* of the mocap at 200 Hz, so set `t = n / 200` s.
  - For parity with MoveGuard, resample both series to the 30 Hz grid (`ANALYSIS_SPEC.md` §3.4).
  - Also test decimating the video from 200 to 30 fps before running pose estimation, to emulate phone capture. 200 is not an integer multiple of 30, so pick frames by nearest timestamp.
- **Left/right:** both systems are anatomical. Check for MediaPipe left/right swaps, especially in side and rear views.
- **Image framing:**
  - Participants are about 500 px tall in a 1080 px frame (about 0.46 of the frame height). That is **below MoveGuard's quality-gate distance band** of 0.50 to 0.90 (`ANALYSIS_SPEC.md` §13). Either evaluate uncropped frames and document the mismatch, or crop around the person, recording and undoing the crop.
  - The lenses are wide angle, so distortion matters near the frame edges.
  - The cameras sit at about waist height, which matches MoveGuard's "camera at about hip height" guidance.
- **View angle:** each of the 9 cameras gives a different view of each trial. Derive `camera_angle` for each recording from the calibration plus the pelvis heading from mocap, and label it as derived. This also allows MoveGuard's frontal/sagittal view detection (§5, SWR thresholds) to be tested on the standing period at the start of each CMJ.

### 8.3 Which MoveGuard features (ANALYSIS_SPEC §7) can be referenced

| MoveGuard feature | BioCV activity / camera | Reference computable? |
|---|---|---|
| `knee_flexion_peak` | CMJ, hop, run, walk | **Yes.** A 3D angle from the mocap hip, knee and ankle joint centres, with the same three-point definition. The hip definition differs from MediaPipe's. |
| `knee_flexion_initial_contact`, `knee_flexion_excursion`, `time_to_peak_flexion` | CMJ and hop landings | **Yes.** Initial contact can be taken from the vertical force on the plates. MoveGuard must define the threshold, because the dataset's jump events are only `First_Movement` and `Stable`. |
| `knee_in_angle_peak` (2D frontal-plane projection angle) | CMJ and hop, from the most frontal camera | **Yes, in 2D.** Apply the same formula to joint centres reprojected into that camera. This isolates landmark error. Whether the 2D angle reflects true 3D knee abduction would need a segment model (OpenSim via mc_opensim, or MoveGuard's own). |
| `knee_ankle_separation_ratio`, `knee_medial_offset`, `lateral_weight_shift` | CMJ and hop, frontal camera | **Yes** (reprojected 2D) |
| `trunk_lateral_lean_peak` | CMJ and hop | **Yes, with a caveat:** the mocap shoulder centre is non-standard. Use the acromion markers as a check. |
| `landing_deceleration` | CMJ and hop | **Partly.** A kinematic reference comes from the mocap hip centres; force-plate acceleration is a different construct. |
| `time_to_stabilize` | CMJ | **Partly.** The dataset's `Stable` event is force-based (within 3 SD of body weight), unlike MoveGuard's hip-speed rule. Compare the two but do not treat them as equal. |
| `landing_contact_asymmetry` | CMJ and hop | **Only if** the feet land on separate plates (**Not verified**), or from heel and toe marker kinematics |
| `squat_depth`, `trunk_forward_lean_peak` (squat), `pelvic_drop_peak` (single-leg squat), squat `form_drift_*` | none | **No.** There are no squats or single-leg squats. |
| `knee_flexion_at_strike`, `overstride`, `trunk_forward_lean_mean` | RUN, from the most sagittal camera | **Yes, per strike**, with strike times from the plates (`RON`/`LON`) and from mocap (`RHS`/`LHS`). There are only a few labelled strikes per trial, around the plates. |
| `cadence`, `step_time_asymmetry`, `vertical_oscillation`, `form_drift_overstride` | RUN | **No or limited.** Each overground pass has too few strides, while MoveGuard's running protocol needs at least 8 strikes per side on a treadmill over 30–45 s. |
| Segmentation (jump initial-contact detection, running strike detection) | CMJ, hop, RUN | **Yes.** Compare MoveGuard's heuristic events with the force-plate and Visual3D events. |
| `movement_consistency` | CMJ (5 per effort level) | **Partly.** It would be computed across separate trials rather than repetitions within one recording. |
| Tracking confidence and occlusion | All | **Yes.** Relate MediaPipe visibility to error against mocap, for each view and for the visible versus occluded side. With OpenPose, Wade et al. 2023 found that the SD of bias and the limits of agreement for occluded-side sagittal hip and knee angles were double those of the visible side. |

### 8.4 ML tasks (AI_TRAINING_SPEC §9)

| Task | Supported? | Why |
|---|---|---|
| 1. Exercise classification | **Weak, research only** | There are 5 classes (maximal CMJ, sub-maximal CMJ, walk, run, hop), and only jump and run overlap MoveGuard's exercises. There are no squats, the cohort is 15 people, and the licence forbids product use. |
| 2. Movement-phase detection | **Partial (evaluation)** | Instrumented events provide genuine phase boundaries: stance and swing from touch-down and toe-off, and jump phases from first movement, force-derived take-off and landing, and stabilisation. This is useful for evaluating MoveGuard's segmentation. Training a product model is not permitted. |
| 3. Movement-quality classification | **No** | There are no quality labels or scores. |
| 4. Observable deviation classification | **No** | There are no deviation labels. Participants are healthy and showed natural variation only, with no intentional errors. |
| 5. Risk categorisation | **No** | There are no risk or outcome labels. |
| Markerless tracking validation | **Yes (primary purpose)** | Video and mocap are hardware-synchronised at 200 Hz, with 9 calibrated views. With the updated calibration, video-to-mocap alignment error is 2.3–3.0 mm above the plates and 3.6–4.3 mm overall. Trials are repeated, and force-plate events are included. |

### 8.5 Can it validate markerless tracking?
**Yes. This is what the dataset was built for.** Proposed research-only design, to run only after approval:
1. Run MediaPipe Pose Landmarker with the same `.task` models as the web app on each camera and each primary trial.
2. Compare the 2D landmarks with mocap joint centres reprojected using the updated calibration. Report errors in pixels and normalised by torso length.
3. Compute MoveGuard's features on both series.
4. Report Bland–Altman bias and limits of agreement for each feature, view angle, activity and participant.
5. Repeat on frames decimated to 30 fps, and on cropped and uncropped frames.

No model is trained, so participant-level splits do not apply. One limit to keep in mind: markerless trials without markers have no reference, so every validation trial has visible markers and clusters on the body.

Precedent: Wade et al. 2023 used one frontal and one sagittal BioCV camera (OpenPose) to compare 2D joint angles during walking.

## 9. Limitations
- **Population:** 15 healthy adults (about 26 ± 5 years, per a secondary source) with a narrow anthropometric range. There are no clinical participants, children, adolescents or older adults.
- **Activities:** there are no squats, single-leg squats, box drop landings or treadmill running. The CMJs are done with **hands on the waist**, which differs from free arm swing and may hide the hips in some views.
- **Labels:** variation is natural only, with no intentional errors. There are no quality, deviation, clinical or risk labels, and no human annotations to assess for reliability.
- **Reference quality:**
  - marker mocap is not ground truth (skin artefact);
  - the hip centre comes from a regression and the shoulder centre is non-standard;
  - foot markers are on the shoes;
  - no joint angles are provided, so MoveGuard must compute and document its own angle definitions.
- **Domain gap from phone video with MediaPipe:**
  - 200 fps machine-vision cameras with wide-angle lenses, studio floodlights and a dark lab background;
  - participants are only about 500 px tall;
  - every trial with a reference has markers and clusters visible on the body;
  - other people sometimes appear in the volume (Needham et al. 2021 reported person-switching for a single-person detector), so MediaPipe's single-person mode may lock onto the wrong person. Use the reprojected mocap to pick the participant.
- **Coverage gaps:** walking and running are labelled only around the force plates. `P28_RUN_10` is missing, `P04_WALK_05` has no video, `P08` has frame skips, and some `led.c3d` files are missing.
- **Inconsistent documentation:** sex split, resolution (1080 vs 1280), marker counts (38, 42 or 44), marker label spellings, photogrammetry naming, collection dates and trial-directory count.
- **Practical:** the data totals about 185 GB, and the HEVC yuv444p video needs an FFmpeg build that can decode it.
- **Licence:** research only, no product use, no redistribution, and access needs approval.

## 10. Recommended use in MoveGuard

1. **Request access** through the procedure in §3, using an honest description of the commercial context, and ask the questions in §11 at the same time. Proceed only if the owners confirm the use counts as permitted research. Register BioCV as **`research`-only**: the loader must refuse it for `product` experiments.
2. **Use it as a research validation benchmark** for MoveGuard's markerless pipeline:
   - accuracy of MediaPipe's lower-limb and trunk landmarks against mocap joint centres;
   - accuracy of MoveGuard's jump-landing features (CMJ and hop) and per-strike running features;
   - accuracy of segmentation against the force-plate events;
   - sensitivity to view angle (9 cameras), occluded side, frame rate (200 fps vs decimated 30 fps) and person size or cropping;
   - the relationship between MediaPipe visibility and error, as evidence for the tracking-reliability logic. Thresholds derived from BioCV must not ship without permission (Q4).
3. **Do not use it for:** training product models; quality, deviation or risk training; product exercise classification; redistributing raw or derived data; or showing any frames outside the research team.
4. **Adapter requirements** (`ml/moveguard_ml/adapters/biocv`):
   - read c3d files with ezc3d;
   - read the calibration text files (reimplement rather than copying GPL code);
   - decode HEVC yuv444p video;
   - store `reference_measurements` as `mocap_markers_3d`, `mocap_joint_centres_3d`, `force_plates`, `gait_events`, `jump_events` and `camera_calibration`;
   - set `recording_format` to `rgb_video` (×9 cameras) plus `mocap_markers`;
   - set `annotation_source` to `dataset_original`, applied only to instrumented events.

**Additional data and annotation needed** (BioCV cannot supply these):
- Squats, single-leg squats, box drop landings (20–30 cm) and treadmill running of at least 30 s, recorded with phone cameras **and** a reference (mocap or a validated multi-camera system). This is the job of the MoveGuard collection (`docs/RESEARCH_COLLECTION_PROTOCOL.md`).
- Physiotherapist quality and deviation annotations on data MoveGuard owns. Annotating BioCV would not create usable product labels under its licence.
- Phone-domain recordings (30/60 fps, rolling shutter, compression, varied lighting, clothing and backgrounds) to measure the domain gap.
- A wider demographic range and clinical populations.
- If BioCV is used, a documented and versioned set of definitions for: 3D joint angles (for example via mc_opensim's `biocv_fullbody_markers.osim`), force thresholds for initial contact and take-off, and view classification.

## 11. Open questions for the dataset owners

Ask the Research Data Service (`research-data@bath.ac.uk`) or the corresponding author, Murray Evans.

**Licence and use**
1. May a commercial organisation (MoveGuard) use BioCV for internal validation of its markerless tracking, and does that count as "research purposes only" and the stated "intended purpose"? Is a commercial licence available?
2. May models trained or fine-tuned on BioCV, or parameters and thresholds calibrated on it, be deployed in a commercial product?
3. May aggregate validation results without participant imagery be published, for example in a validation report or white paper?
4. Are derived data (MediaPipe landmarks extracted from BioCV video, reprojected joint-centre tracks, features) treated as "the dataset" for distribution, and may they be kept after the project ends?
5. May contracted physiotherapists or reviewers outside the requesting team view the videos?
6. What storage, security, retention and deletion obligations apply? Are the three `.docx` ethics and data-management documents released to approved users?

**Dataset facts**

7. **Collection dates:** the archive gives 2022-02-02 to 2022-03-18, yet the same cohort was published on 19 Oct 2021 (Needham et al., *Sci Rep*; manuscript received 22 April 2021). Which dates are correct?
8. **Sex split:** the article's Background says 7 female and 8 male; everywhere else says 8 female and 7 male. Which is right?
9. **Video resolution:** the article says 1920×1080; the archive's technical notes say 1920×1280. Which is right?
10. **Marker set:** the article says 38 individual markers plus 8 clusters, the archive says 42, and Needham 2021 and Wade 2023 say 44 plus 8. Do the c3d files use `_MID_` (Fig. 1) or `_MED_` (mc_opensim) for medial markers? What are the joint-centre labels in `markers.c3d`?
11. Why are `P06.tar` (5.18 GB), `P10.tar` (4.77 GB) and `P16.tar` (8.92 GB) much smaller than the others? Are trials, videos or photogrammetry missing?
12. Which participant has no `led.c3d` at all, and which other trials lack it?
13. Can participant ages, leg dominance and footwear be provided? Does `participantData.csv` contain anything besides height and mass?
14. Are hop events provided? Are take-off and landing events provided for CMJs? Did each foot land on a separate force plate during CMJs and hops?
15. Which way did participants face during CMJs and hops, and along which world axis is the walkway?
16. Are people other than the participant visible in the videos, and in which trials?
17. The README says "37 trial directories", but its own breakdown sums to 38–39. What exactly is in each participant directory?
18. Is GPL-3.0 (declared only in mc_base's `CITATION.cff`) the licence for every camera-mc-dev repository? Where is `mc_annotator`?

## 12. Evidence log (all accessed 2026-12-14)

| # | URL | What was observed |
|---|---|---|
| 1 | https://doi.org/10.1038/s41597-024-04137-4 | HTTP 404. `https://doi.org/api/handles/10.1038/s41597-024-04137-4` returned `{"responseCode":100}` (handle not found). **The hint DOI is invalid.** |
| 2 | WebSearch "BioCV dataset synchronized video motion capture Scientific Data" | Found the Bath archive record and the article, DOI 10.1038/s41597-024-04077-3. |
| 3 | https://doi.org/api/handles/10.1038/s41597-024-04077-3 | Resolves to https://www.nature.com/articles/s41597-024-04077-3. |
| 4 | https://api.crossref.org/works/10.1038/s41597-024-04077-3 | Title and 8 authors (Evans … Cosker); *Scientific Data* vol. 11, article 1300; published 2024-11-28; licence CC BY 4.0, applying to the article. |
| 5 | https://www.nature.com/articles/s41597-024-04077-3 | Full text read: Abstract, Background, Methods (participants, hardware, synchronisation, calibration, motion-capture processing), Data Records, Missing data, Technical Validation, Usage Notes (Accessing the data, Preparing the data), Code availability, Rights (CC BY 4.0), author contributions and funding. Received 02 Feb 2024, accepted 31 Oct 2024, published 28 Nov 2024. |
| 6 | https://www.nature.com/articles/s41597-024-04077-3/tables/1 to `/tables/5` | Table 1: movements (CMJM 5, CMJS 5, WALK 10, RUN 10, HOP 1, ML 5). Table 2: machine-vision hardware. Table 3: mocap hardware (15 Oqus, 4 Kistler 9287CA, QTM 2019.3, 38 markers, 8 clusters). Table 4: photogrammetry hardware. Table 5: participant IDs and directory structure (37 trial directories). |
| 7 | https://media.springernature.com/full/springer-static/image/art%3A10.1038%2Fs41597-024-04077-3/MediaObjects/41597_2024_4077_Fig1_HTML.png and `..._Fig2_HTML.png` | Fig. 1: marker labels, with medial markers spelled `*_MID_*`. Fig. 2: ring of 9 cameras (0–8) around the force plates, with x/y floor axes and sample views. |
| 8 | https://doi.org/api/handles/10.15125/BATH-01258 | Resolves to https://researchdata.bath.ac.uk/id/eprint/1258, which redirects to https://researchdata.bath.ac.uk/1258/. |
| 9 | https://researchdata.bath.ac.uk/1258/ | Record page:<br>• "Access on request" statement and a "Request Access to restricted data" link (`mailto:research-data@bath.ac.uk`, subject "Request access to restricted data (Dataset ID: 1258)").<br>• "The 15 .tar archive files are typically 15 GB each".<br>• Creators and ORCIDs; rights holder University of Bath; collection dates 2022-02-02 to 2022-03-18.<br>• Technical notes: 200 fps video, 200 Hz mocap, 1000 Hz force plates, "1920x1280", "42 motion capture markers".<br>• Public documentation: README.md and LICENSE.md, both "All Rights Reserved".<br>• Version 1, published 27 Sep 2024; funders. |
| 10 | https://researchdata.bath.ac.uk/1258/1/README.md | HEAD: 200, 9,493 bytes, last modified 25 Jul 2024. Content: per-archive structure, trial types, calibration format, board spacing of 78.5 mm, errata, tools. Document date 2024-06-20. MD5 matches the archive. |
| 11 | https://researchdata.bath.ac.uk/1258/24/LICENSE.md | HEAD: 200, 1,156 bytes. Full licence text, quoted in §4; dated 2024-06-20. MD5 matches the archive. |
| 12 | https://researchdata.bath.ac.uk/cgi/export/eprint/1258/XML/bata-eprint-1258.xml | All 24 documents with filename, MIME type, size in bytes, MD5 and security (`public` or `staffonly`). `access_types` is `request`, `full_text_status` is `restricted`, licence is `all_rights_reserved`. Last modified 2026-12-14 15:52:52, revision 497. |
| 13 | https://researchdata.bath.ac.uk/cgi/export/eprint/1258/DataCiteXML/bata-eprint-1258.xml | Dates "Collected" 2022-02-02/2022-03-18 and "Issued" 2024-09-27. Related identifiers (README, LICENSE, article and Needham 2022 J Biomech). Rights: "All rights reserved". |
| 14 | HEAD https://researchdata.bath.ac.uk/1258/6/P03.tar, `/1258/25/calibrationUpdate.tar`, `/1258/27/participantData.csv` | All returned `401 Unauthorized` with `WWW-Authenticate: Basic realm="University of Bath Research Data Archive"`. No login was attempted. |
| 15 | https://researchdata.bath.ac.uk/protocols/licences/ | Archive policy on "all rights reserved" and on additional permissions or agreements (quoted in §4). |
| 16 | https://library.bath.ac.uk/research-data/archiving-and-sharing/sharing-data | Restricted access: requests are managed by archive administrators; access can be limited to bona fide researchers under terms and conditions. |
| 17 | https://api.github.com/orgs/camera-mc-dev/repos | Repositories: mc_core, mc_grabber, mc_base, mc_opensim, mc_reconstruction, mc_sds, .github. GitHub detects no licence for any of them, and there is no `mc_annotator`. |
| 18 | https://raw.githubusercontent.com/camera-mc-dev/mc_base/master/CITATION.cff | `license: GPL-3.0` (software "mc-dev"). |
| 19 | https://raw.githubusercontent.com/camera-mc-dev/.github/main/profile/README.md and https://raw.githubusercontent.com/camera-mc-dev/.github/main/profile/mocapPipe.md | Org profile says the tools are for the BioCV dataset. Pipeline docs use the `P03_CMJM_01` trial and `P04_CMJM_01/00.mp4`, with calibration videos in `P03/calib_00`. Pose fusion expects OpenPose-style JSON. |
| 20 | https://raw.githubusercontent.com/camera-mc-dev/mc_opensim/main/configs/ik_markers.xml | IK marker list: 38 individual labels (medial spelled `_MED_`), 32 cluster markers, and `LEFT_SHO`, `RIGHT_SHO`, `LEFT_HIP`, `RIGHT_HIP` with weight 0. |
| 21 | https://raw.githubusercontent.com/camera-mc-dev/mc_opensim/main/config.py and https://raw.githubusercontent.com/camera-mc-dev/mc_opensim/main/utils/trc_utils.py | "Here in CAMERA we like to use z-up and and x-y ground plane"; a −90° rotation about x is applied for OpenSim; mm-to-m conversion helper. |
| 22 | https://raw.githubusercontent.com/camera-mc-dev/mc_opensim/main/paper2_scripts/loader_utils.py | Event columns used: `First_Movement`, `Stable`, `LON`/`RON`, `LTO`/`RTO`, `RHS`/`LHS`, with fs = 200. It loads a file named `EVENTS.txt`, which does not match the published `markers.events.*` names (possibly a pre-release convention; this is an inference). |
| 23 | https://www.nature.com/articles/s41598-021-00212-x | Needham et al. 2021, *Sci Rep*, published 19 Oct 2021. Same cohort (identical anthropometrics), same 200 Hz frame-locked setup, "44 individual markers and eight clusters". Systematic hip and knee differences of about 30–50 mm (hip placed more lateral and inferior; knee 20–30 mm lower); ankle 1–15 mm. People in the background caused person-switching. |
| 24 | https://journals.plos.org/plosone/article?id=10.1371/journal.pone.0293917 | Wade et al. 2023, *PLOS ONE*. 15 participants (7 male, 8 female, 26 ± 5 years), ethics EP1819052, two JAI cameras at 1920x1080 (frontal and sagittal) for walking, OpenPose. The SD of bias and the limits of agreement for occluded-side sagittal hip and knee angles were double those of the visible side. Frontal bias and limits of agreement (−4.6 to 1.6 ± 3.7 to 4.2°) were "similar to previously reported marker-based error values", but ankle limits of agreement (±12°) were too high for practical use. "44 individual retroreflective markers and eight [...] clusters". |
| 25 | WebSearch "\"BioCV\" dataset MediaPipe OR BlazePose markerless validation" | No published evaluation of MediaPipe or BlazePose on BioCV found (a quick search, not exhaustive). |
| 26 | https://pmc.ncbi.nlm.nih.gov/articles/PMC11604968/ | PubMed Central mirror of the article. A direct fetch returned a page of about 21 KB without the article text, so it was not used; nature.com is the version of record. |
| 27 | https://pmc.ncbi.nlm.nih.gov/articles/PMC12477944/ | Search result checked and excluded: the Data in Brief 2025 article (10.1016/j.dib.2025.112044) neither uses nor redistributes BioCV. |

**Independent fact-check rows (2026-12-14, second pass).** Rows 1–25 and 27 were re-checked and matched; row 26 (the PMC mirror fetch) was not re-tested. In detail:
- the 24 file names, byte sizes and MD5s in the EPrints XML;
- `access_types` = `request`, `security` = `staffonly` for every file except the two public ones;
- the `mailto:` request link and subject;
- the licence text (README.md and LICENSE.md MD5s recomputed: `b6a49ca1…` and `61f44890…`);
- every quote in §4;
- Tables 1–5;
- the Fig. 1 labels (`_MID_`) and the Fig. 2 camera ring 0–8;
- the validation figures (6.41, 6.7, 4.3, 3.62 and 6.34 mm; 4 mm per pixel; about 500 px tall);
- the event definitions;
- the ik_markers.xml counts (38 individual, 32 cluster, 4 joint-centre labels at weight 0);
- the Needham 2021 and Wade 2023 figures.

| # | URL | What was observed |
|---|---|---|
| 28 | https://raw.githubusercontent.com/camera-mc-dev/.github/main/profile/mocapPipe.md | The only video file names shown are `00.mp4` (OpenPose command "for camera 00", and `renderSparsePose 00.mp4`). There is no `08.mp4`. Basis for the §5.1 and §5.8 corrections. |
| 29 | https://www.nature.com/articles/s41597-024-04077-3 (section "Motion trials"; Data Records) | "Detailed notes for every trial, outlining marker gaps and sizes [...] are available in the markerNotes.tar file". No source describes `markerNotes.tar` as one text file per participant. Basis for the §5.1 and §5.8 corrections. Usage Notes: "It may also be possible to use this dataset with commercial software such as Theia3D". Markerless section: researchers "may wish to annotate this data and use it as training data to specialise their detectors". |
| 30 | https://researchdata.bath.ac.uk/1258/ ("Data collection method") | "A further smaller set of trials was conducted without wearing the markers, so that these trials could be used by practitioners who wish to make use of the marker-free video data to augment the training of any relevant algorithms." |
| 31 | https://researchdata.bath.ac.uk/1258/1/README.md (section "Data") | "It is important that users of the dataset respect the participants and use the data only within the context of human motion capture studies." Added to §4. |
| 32 | https://researchdata.bath.ac.uk/protocols/licences/ | Full sentence: "Additional permissions may be granted to specific data users, and may require the user to sign an agreement before re-using the data." Basis for replacing "written permission" in §4. |
| 33 | `https://api.github.com/repos/camera-mc-dev/<repo>/git/trees/<branch>?recursive=1` for all 7 repositories (none truncated) | The only licence or citation files are `mc_base/CITATION.cff` (`license: GPL-3.0`) and `mc_core/src/imgproc/idiapMSER/LICENSE.txt`, which is the GNU GPL version 3 text for vendored MSER code. No repository has a root LICENSE file. |
| 34 | https://www.nature.com/articles/s41598-021-00212-x | Needham et al. 2021: received 22 April 2021, accepted 07 Oct 2021, published 19 Oct 2021. Ethics EP1819052 25/07/19. Seven males and 8 females. Fig. 1 caption: right-handed system with the origin "in the centre of the force plates" and positive z "normal to the X–Y floor plane". |
| 35 | HEAD `https://researchdata.bath.ac.uk/1258/6/nonexistent.tar` and `https://researchdata.bath.ac.uk/1258/99/nonexistent.tar` | The first returned 401 (Basic realm) and the second 404. A 401 confirms that the document is restricted, not that a specific file URL exists. |
| 36 | WebSearch "\"BioCV\" dataset MediaPipe OR BlazePose markerless validation" and "\"BioCV\" Bath dataset pose estimation evaluation 2025 2026 MediaPipe"; https://arxiv.org/html/2603.02499v1; https://thesai.org/Downloads/Volume17No10/Paper_65-Accuracy_and_Reliability_of_Monocular_3D_Pose.pdf | Still no MediaPipe or BlazePose evaluation on BioCV found (not exhaustive). Pemasiri et al. (arXiv 2603.02499, March 2026, a preprint) use BioCV with OpenPose, MMPose and YOLO pose, not MediaPipe. The THESAI BlazePose paper uses its own 10-participant dataset, not BioCV. |
