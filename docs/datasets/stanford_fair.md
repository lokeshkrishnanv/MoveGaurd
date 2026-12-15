# Stanford FAIR movement biomechanics datasets: dossier (`stanford_fair`)

Investigated on 2026-12-14 for MoveGuard, following `docs/briefs/ml-dataset-research.md`. Every fact below was checked against the primary sources in the evidence log (section 12). Anything that could not be confirmed is marked **Not verified**, with the reason.

> **Adversarial fact-check (2026-12-15).** The dossier's key claims were re-verified against primary sources: access procedures, licences and permitted use, modalities, participant counts, activities, labels, file formats, sizes and URLs. The method used page text, APIs, HEAD requests and ZIP central directories read by HTTP Range; no dataset was downloaded. Section 12.1 logs each source and what it showed.
> - Statements changed by this check are marked **[Corrected 2026-12-15]**. New facts are marked **[Added 2026-12-15]**.
> - The main corrections: 52 of the 1,137 AddBiomechanics `.b3d` files are empty (0 bytes); a Field Study quote was attributed to the wrong source; the SimTK "click-through" and "free account" wording was not confirmed; the Drive folder dates were adjusted.
> - Claims not listed in section 12.1 were not re-checked and rest on the 2026-12-14 evidence.

**Summary.** The collection URL in the brief (`https://fair.stanford.edu/`) **does not exist**. The genuine resource behind the name is the **Stanford FAIR Center** (*Center for Foundational Artificial Intelligence for Rehabilitation*) at **`https://faircenter.stanford.edu/`**. Its "Movement Biomechanics Datasets" page lists exactly three datasets. None of the three contains raw video:

| dataset_id (this dossier) | Name | On the FAIR page? | Data type | Access | Licence (as published) |
|---|---|---|---|---|---|
| `stanford_fair_addbiomechanics` | AddBiomechanics Dataset 1.0 (core), plus a user-generated snapshot | Yes | Optical-mocap markers, force plates, scaled OpenSim models, IK and ID results, in `.b3d` binary files | Direct download (Google Drive, or one SimTK zip) | **CC BY 4.0** for data; software GPL-3.0 |
| `stanford_fair_marker_enhancer` | Marker Enhancer training data | Yes | **Synthetic** 3D video keypoints (20) and anatomical markers (43) generated from mocap, as HDF5 + pickled `.npy` | Direct download (13 public Google Drive folders) | Code Apache-2.0; **no data licence stated** |
| `stanford_fair_fshd_dm` | Kinematics and timed function tests of FSHD and myotonic dystrophy (Zenodo 13788592) | Yes | OpenCap smartphone-video 3D keypoints, augmented markers, OpenSim IK and models, clinician-timed function tests | Direct download (Zenodo) | **CC BY 4.0** |

The same Stanford group (the Delp lab: OpenCap and AddBiomechanics) also publishes two related datasets on SimTK. They are **not listed** on the FAIR datasets page. They are included here as the closest genuine Stanford resources for MoveGuard's needs, because one of them pairs **smartphone video with synchronised marker-based mocap** for squats and drop jumps:

| dataset_id | Name | Data | Access | Licence |
|---|---|---|---|---|
| `stanford_fair_opencap_labvalidation` | OpenCap LabValidation (with or without videos) | RGB video (5× iPhone 12 Pro, 60 Hz), marker mocap at 100 Hz, force plates at 2000 Hz, EMG, OpenSim results | **SimTK account login** required, then download. Each package carries an "Apache 2.0 Use Agreement"; any acceptance step behind the login is **Not verified**. **[Corrected 2026-12-15]** | "Apache 2.0 Use Agreement" |
| `stanford_fair_opencap_fieldstudy` | OpenCap Field Study | OpenCap (2-camera) OpenSim models, IK and muscle-driven simulations; **no video** | SimTK account login required **[Corrected 2026-12-15]** | "Apache 2.0 Use Agreement" |

**Bottom line for MoveGuard.**
- None of these datasets has movement-quality, physiotherapist, deviation or injury-risk labels.
- Their value lies in three things:
  - reference 3D kinematics and kinetics, with force-plate contact events, for running, jumping, squatting and sit-to-stand;
  - instruction-based "natural vs modified" conditions (asymmetric squat, asymmetric drop jump, trunk-sway walking, trunk-flexion sit-to-stand) in the OpenCap data;
  - **markerless validation**, possible only with `stanford_fair_opencap_labvalidation` (videos + mocap), which needs a SimTK login. It was not downloaded and its internal structure is **Not verified**.
- Licensing:
  - CC BY 4.0 and Apache 2.0 permit commercial use with attribution, as written.
  - Open points remain:
    - the Marker Enhancer data has no licence;
    - AddBiomechanics relicenses 15 third-party sources, and only 4 were checked;
    - whether the participant consents cover commercial use of the identifiable OpenCap videos.

> **Correction to the brief and to `docs/brief/AI_TRAINING_SPEC.md` §2C.** The host `fair.stanford.edu` does not resolve. DNS-over-HTTPS answers return NXDOMAIN with the stanford.edu SOA as authority, and the local resolver plus 8.8.8.8, 1.1.1.1 and 9.9.9.9 agree. The Internet Archive holds no capture of that host. The correct collection URL is **`https://faircenter.stanford.edu/resources/datasets/`**. The spec file must not be edited, so record this in `docs/ML_ARCHITECTURE.md` or in the inventory instead.

---

## 1. Identity

### 1.0 The collection (`stanford_fair`)

| Field | Value |
|---|---|
| URL in the brief | `https://fair.stanford.edu/`: **does not exist** (section 2.1) |
| Actual resource | Stanford FAIR Center: "The Center for **F**oundational **A**rtificial **I**ntelligence for **R**ehabilitation (the FAIR Center)" |
| URL | https://faircenter.stanford.edu/ ; datasets page https://faircenter.stanford.edu/resources/datasets/ |
| Institution | Stanford University, Clark Center, 318 Campus Drive, Stanford, CA 94305 |
| Leadership | Scott Delp ("co-director of the FAIR Center", per a home-page news item dated 2026-12-01). The other co-director was not identified on the pages read. |
| Funding | NIH grant **P50HD118632** (NICHD, NINDS, NIBIB); part of the Medical Rehabilitation Research Resource (MR3) Network |
| Contact | fair-center@stanford.edu |
| What the datasets page claims | "The current release of the data includes 300 hours of high-quality, lab-based experimental movement data (i.e., marker data from optical motion capture, ground reaction forces, and/or IMU data) and demographic and diagnosis information from over 1,300 individuals, along with the corresponding models and 3D simulations of movement (i.e., joint kinematics and kinetics)." |
| Version/date | The page states no dataset version. No licence or citation instructions appear on the FAIR page. |

### 1.1 `stanford_fair_addbiomechanics`

| Field | Value |
|---|---|
| Full name | AddBiomechanics Dataset 1.0 ("High Quality Core Data"). There is also a "User-Generated AddBiomechanics Dataset", Snapshot 1 of May 15, 2024. |
| Version/date | 1.0. The SimTK zip is `Last-Modified: Wed, 02 Apr 2025`. Drive folder dates: top-level `train` 2024-01-21 and `test` 2024-06-03; the `No_Arm`/`With_Arm` and source subfolders 2024-06-03 to 2024-07-25 **[Corrected 2026-12-15]**. |
| Maintainers | Stanford University (paper authors include S. Delp, J. Hicks and C. K. Liu); web app at app.addbiomechanics.org; forum on SimTK |
| Dataset citation (per FAQ) | Werling K, Kaneda J, Tan T, Agarwal R, Skov S, Van Wouwe T, Uhlrich S, Bianco N, Ong C, Falisse A, Sapkota S, Chandra A, Carter J, Preatoni E, Fregly B, Hicks J, Delp S, Liu CK. *AddBiomechanics Dataset: Capturing the Physics of Human Motion at Scale.* ECCV 2024, LNCS, pp. 490–508, Springer 2025. **DOI 10.1007/978-3-031-73223-2_27**; arXiv 2406.18537 |
| Tool citation | Werling K et al. *AddBiomechanics: Automating model scaling, inverse kinematics, and inverse dynamics…* PLOS ONE 18(11): e0295152 (2023). DOI 10.1371/journal.pone.0295152 |
| FAIR page figures | 461 participants; 8,139 trials (71 hours); "Mocap, 80% with GRFs" |
| AddBiomechanics page and paper figures | **273** participants; 71.47 h total (57.55 h with GRF); 15 sources; 12 labs; ">24 million frames". **The two participant counts disagree** (section 11). |

### 1.2 `stanford_fair_marker_enhancer`

| Field | Value |
|---|---|
| Full name | Training data of the OpenCap "marker enhancer" (repository `stanfordnmbl/marker-enhancer`) |
| Version/date | Repo created 2025-01-12, last push 2025-04-11. Drive files are dated 2023-04-26. |
| Citation | Falisse A, Uhlrich SD, Chaudhari AS, Hicks JL, Delp SL. *Marker Data Enhancement for Markerless Motion Capture.* IEEE Trans Biomed Eng 72(6):2013–2022 (2025). **DOI 10.1109/TBME.2025.3530848**; PMID 40031222; PMCID PMC12198419; preprint bioRxiv 10.1101/2024.07.13.603382 |
| FAIR page figures | 1,071 participants; 23,636 trials (221 hours) |
| Paper figures | 16 datasets, **1176 subjects**, ">221 hours" (1,433 h after augmentation) |
| Public portion | 13 datasets; `nSubjects` in the repo's `datasets.py` sum to **646** |

### 1.3 `stanford_fair_fshd_dm`

| Field | Value |
|---|---|
| Full name | *Kinematics and timed function tests of facioscapulohumeral muscular dystrophy and myotonic dystrophy* |
| Version/date | v1.0, published 2024-09-19 (Zenodo record created 2024-09-24, updated 2026-11-16) |
| DOI | **10.5281/zenodo.13788592** (concept DOI 10.5281/zenodo.13788591) |
| Creators | Ruth P, Uhlrich S, de Monts C, Falisse A, Muccini J, Covitz S, Vogt-Domke S, Karman L, Ismail S, Ataide P, Ong C, Day J, Duong T, Delp S (Stanford / Stanford Medicine; Uhlrich at University of Utah) |
| Paper | Ruth PS, Uhlrich SD, et al. *Video-Based Biomechanical Analysis Captures Disease-Specific Movement Signatures of Different Neuromuscular Diseases.* **NEJM AI**, DOI **10.1056/AIoa2401137** (published 2025-08-28); preprint bioRxiv 10.1101/2024.09.26.613967 |
| Code | https://github.com/stanfordnmbl/opencap-fshd-dm-analysis (cited in the README; not inspected) |

### 1.4 `stanford_fair_opencap_labvalidation` and `stanford_fair_opencap_fieldstudy` (related, not on the FAIR page)

| Field | Value |
|---|---|
| Host | SimTK project "OpenCap" (group_id 2385): https://simtk.org/projects/opencap |
| Team | Scott Uhlrich, Antoine Falisse, Jennifer Hicks, Scott Delp |
| Releases | FieldStudy v0.1 (file dated Oct 06, 2022); LabValidation_withoutVideos v0.1 (file dated Dec 20, 2022); LabValidation_withVideos v0.1 (file dated Jul 29, 2023) |
| Paper | Uhlrich SD\*, Falisse A\*, Kidziński Ł\*, Muccini J, Ko M, Chaudhari AS, Hicks JL, Delp SL. *OpenCap: Human movement dynamics from smartphone videos.* PLoS Comput Biol 19(10): e1011462 (2023). **DOI 10.1371/journal.pcbi.1011462**. Ethics: Stanford IRB00000351 |

---

## 2. Authenticity and sources

### 2.1 What `https://fair.stanford.edu/` actually is

- **DNS:** NXDOMAIN, consistently:
  - from the system resolver and from 8.8.8.8, 1.1.1.1 and 9.9.9.9 (`nslookup`);
  - from DNS-over-HTTPS at dns.google and cloudflare-dns.com, both returning `Status: 3` (NXDOMAIN). The authority section carries the stanford.edu SOA `argus.stanford.edu. hostmaster.stanford.edu. 2026201033`, with DNSSEC `AD: true`.
- **`www.fair.stanford.edu`:** also NXDOMAIN.
- **Fetch attempts:** WebFetch reports `getaddrinfo ENOTFOUND fair.stanford.edu`; curl reports `Could not resolve host`.
- **Internet Archive:** `archive.org/wayback/available` returns no snapshots. The CDX domain query finds one record under the name, `http://spice.fair.stanford.edu/multimedia/Chinese-railroad-workers-north-America-project` (2022-08-18). It is an unrelated SPICE page, apparently a mis-typed host. No capture of `fair.stanford.edu` itself exists.
- **Certificate Transparency:** crt.sh returned `[]` for `fair.stanford.edu` and `%.fair.stanford.edu`. A control query for another domain returned an HTTP 404 page, so this check is **inconclusive** and is not relied upon.
- **Conclusion:** the brief's URL is not a real site and never hosted a dataset collection. The name "Stanford FAIR Movement Biomechanics Datasets" matches the **FAIR Center's** page "Movement Biomechanics Datasets" at `faircenter.stanford.edu`, found by web search and confirmed by fetching the page directly (HTTP 200).

### 2.2 How authenticity was established for each dataset

- **FAIR Center:** the stanford.edu domain and NIH grant number appear in the page footer. The datasets page links each dataset to its source: `addbiomechanics.org/download_data.html`, `github.com/stanfordnmbl/marker-enhancer` and `zenodo.org/records/13788592`.
- **AddBiomechanics:**
  - The official site `addbiomechanics.org` links the ECCV paper DOI.
  - Its download button redirects (meta refresh in `redirect/main_dataset_download.html`) to a public Google Drive folder.
  - The page names `http://archive.simtk.org/addbiomechanics/addbiomechanics.zip` as the command-line source.
  - **The Drive copy and the SimTK zip were shown to hold the same files:** the downloaded `subject01.b3d` (Hamner2013, train, No_Arm) has CRC32 `546bd7a0` and 10,048,647 bytes, exactly matching the zip's central-directory entry.
- **Marker Enhancer:**
  - The GitHub organisation `stanfordnmbl` also hosts `opencap-core`, which the OpenCap SimTK page and the PLOS paper link to.
  - The README links the TBME paper. The paper's PMC/Europe PMC record confirms the bibliographic details.
  - The bioRxiv full text describes the dataset construction.
- **FSHD/DM:**
  - The Zenodo record carries a DOI and lists Stanford creators.
  - All 5 small files downloaded match the MD5 checksums Zenodo publishes.
  - The NEJM AI article is confirmed through Crossref.
- **OpenCap SimTK data:**
  - The SimTK project lists the OpenCap authors as team members.
  - The PLOS Comp Biol Data Availability statement says: "The data from the laboratory validation and field studies are available at https://simtk.org/projects/opencap."

---

## 3. Access

| dataset_id | Access type | Exact procedure | Conditions |
|---|---|---|---|
| `stanford_fair_addbiomechanics` | **Direct** | (a) https://addbiomechanics.org/download_data.html, then "Download Core Dataset", which redirects to Drive folder `1X3OEJXF5gzvjR5vRG7VO7h58bRwYTV0a` (public, no sign-in; files can be fetched individually). (b) Whole archive: `curl -o AddBiomechanicsDataset.zip http://archive.simtk.org/addbiomechanics/addbiomechanics.zip` (417,665,422,113 bytes; HTTP Range supported). (c) User-generated snapshot: Drive folders `1JE4kUDXWRDq6yjkTxH6-VAkLRGodKtr6` (with arms) and `12CStQmsNVx_UEr9mkBkUApKZgjKOfGUq` (without arms), each with a `LICENSE.txt`. | No registration. The nimblephysics docs ask users not to repeatedly script downloads from the servers. The page's estimate of "~4 hours with a 50 Mbps connection" is inconsistent with the 417.7 GB archive (~18.6 h at 50 Mbps). |
| `stanford_fair_marker_enhancer` | **Direct** | README section "Data": 13 public Drive folders (Dataset0, 1, 5, 7, 8, 9, 10, 11, 23, 24, 25, 26, 27), each holding `infoData.npy` and `time_sequences.h5`. Every `time_sequences.h5` (271 MB to 28 GB) is served behind Drive's "can't scan this file for viruses" confirmation page. The smaller `infoData.npy` files download directly. | No registration. **No data licence is stated.** The README says only "Links to the public datasets are below". Datasets used in the paper but not in this list are not released (one is an "unpublished dataset shared with the authors"). |
| `stanford_fair_fshd_dm` | **Direct** | https://zenodo.org/records/13788592. Files at `https://zenodo.org/api/records/13788592/files/<name>/content`. | Open access, no registration. |
| `stanford_fair_opencap_labvalidation` | **Registration** (SimTK account; registration form at https://simtk.org/account/register.php; no fee is mentioned on the pages read) **plus a use agreement** ("Apache 2.0 Use Agreement"). Whether a click-through acceptance step follows the login is **Not verified**, because `download_confirm.php` is behind the login. **[Corrected 2026-12-15]** | https://simtk.org/frs/?group_id=2385: choose `LabValidation_withVideos.zip` (19,051 MB) or `LabValidation_withoutVideos.zip` (2,889 MB). The link `/frs/download_confirm.php/file/6689/...` returns `window.top.location='/account/login.php?triggered=1&return_to=...'`, so a **SimTK login is required**. Each package shows a "View License" pop-up titled "Apache 2.0 Use Agreement". | **Stopped at the login redirect; not downloaded** (brief: do not bypass access controls). |
| `stanford_fair_opencap_fieldstudy` | **Registration** (same as above) | `FieldStudy.zip` (1,645 MB), `/frs/download_confirm.php/file/6667/...` | Same as above. Not downloaded. |

---

## 4. Licence and permitted use

### 4.1 Licence texts (quoted)

**AddBiomechanics (data):**
- Download page: "Below are (currently) the world's largest datasets of physically validated human motion, available for free under a Creative Commons BY 4.0 license."
- Data Sharing Mission page: "we are sharing AddBiomechanics freely with anyone who would like to use it, under the GPL v3.0 License. By uploading data to AddBiomechanics you agree to share it with a Creative Commons BY 4.0 License". Also: "The Creative Commons BY 4.0 License requires that users acknowledge you when they use the data. We also provide a list of citations in a DATA_CITATIONS.txt file with each downloaded dataset".
- User-generated snapshot `LICENSE.txt` (36,103 bytes, read): "Data Licensed as Creative Commons BY 4.0 (See https://creativecommons.org/licenses/by/4.0/ for details)". About 380 "Credits" lines follow, naming uploaders (many listed as "Anonymous") with profile URLs.
- Terms of Service (these apply to the web *Service*):
  - "This software is a demonstration of a research result and can't be used for diagnostics or any other clinical purposes."
  - "content submitted to this website is stored on Amazon Web Services (AWS) Cloud servers and that it'll be available under a CC BY 4.0 license".
  - "This Agreement provides no license under any patent."

**CC BY 4.0 deed** (creativecommons.org):
- "Share — copy and redistribute the material in any medium or format for any purpose, even commercially. Adapt — remix, transform, and build upon the material for any purpose, even commercially."
- "Attribution — You must give appropriate credit, provide a link to the license, and indicate if changes were made".
- "No warranties are given. The license may not give you all of the permissions necessary for your intended use. For example, other rights such as publicity, privacy, or moral rights may limit how you use the material."

**Original licences of AddBiomechanics sources (spot check, 4 of 15):**
- Hamner 2013 (SimTK `nmbl_running`): "MIT Use Agreement". It reads: "Copyright (c) 2014, Stanford University. Permission is hereby granted, free of charge, … to deal in the Software without restriction, including without limitation the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies…".
- Carter et al. (University of Bath, DOI 10.15125/BATH-01341, cited by the paper as ref. [37]): "Creative Commons: Attribution 4.0".
- Camargo et al. 2021, Mendeley Data Part 1 (10.17632/fcgm3chfff.2): "CC BY 4.0".
- Uhlrich 2023: Apache 2.0 on SimTK (see below).
- The other **11 sources were not checked**.

**Marker Enhancer:**
- The GitHub repository licence is **Apache-2.0**: `LICENSE`, 11,357 bytes, a standard Apache License 2.0 text.
- The README does not say which licence covers the Drive-hosted data. The published paper (TBME full text, PMC12198419) says only that the authors "shared code and public data", and states no data licence **[Corrected 2026-12-15]**. The earlier bioRxiv wording ("shared code and data") was not re-checked.
- The source datasets include the CMU mocap database and other third-party data, each under its own terms (not checked).

**FSHD/DM (Zenodo):** metadata `license: cc-by-4.0`.

**OpenCap SimTK (FieldStudy, LabValidation with and without videos):** "Apache 2.0 Use Agreement". The text reads: "Copyright (c) [2022], [Stanford University] Licensed under the Apache License, Version 2.0 (the "License"); you may not use this file except in compliance with the License. … Unless required by applicable law or agreed to in writing, software distributed under the License is distributed on an "AS IS" BASIS, WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND…".
- The PLOS article adds: "Identifiable video data is shared for the laboratory validation study. Participants whose identifiable videos are shared provided written consent to the release of these videos."
- For the Field Study, the **SimTK project page** says: "RGB videos are not provided with this dataset, due to the more restrictive IRB protocol that we used for this portion of the study." **[Corrected 2026-12-15]**: this sentence was previously attributed to the PLOS article, which does not contain it.

### 4.2 Permitted-use matrix (as written; not legal advice)

| dataset_id | Research use | Commercial use | Training a model for a product | Redistribution | Attribution | Ambiguities |
|---|---|---|---|---|---|---|
| `stanford_fair_addbiomechanics` | Yes | Yes per CC BY 4.0 ("even commercially") | Yes per CC BY 4.0 | Yes, with attribution, licence link and change notice | Required: cite the ECCV paper; credit uploaders via `LICENSE.txt` / `DATA_CITATIONS.txt` | 15 third-party sources relicensed as CC BY 4.0 by AddBiomechanics, only 4 checked; the Service ToS "can't be used for diagnostics or any other clinical purposes" (applies to the Service; impact on data use is unclear); no patent licence |
| `stanford_fair_marker_enhancer` | Probably (shared publicly for reproduction) | **Unclear** | **Unclear** | **Unclear** | Cite the TBME paper | No data licence; contains derivatives of third-party datasets (CMU, Lencioni 2019, others) and minors' data (ACL injury-prevention cohort) |
| `stanford_fair_fshd_dm` | Yes | Yes (CC BY 4.0) | Yes (CC BY 4.0) | Yes, with attribution | Required (Zenodo DOI and NEJM AI paper) | Clinical population; privacy and consent beyond copyright (CC deed note) |
| `stanford_fair_opencap_labvalidation` | Yes | Apache 2.0 permits it | Apache 2.0 permits it | Yes, under Apache 2.0 conditions (keep the licence and notices, state changes) | Keep the notices; cite the PLOS paper | A software licence applied to **identifiable video of people**: does the consent ("release of these videos") cover commercial ML training and product development? |
| `stanford_fair_opencap_fieldstudy` | Yes | Apache 2.0 permits it | Apache 2.0 permits it | Yes, under Apache 2.0 conditions | As above | Consent scope under the "more restrictive IRB protocol" |

---

## 5. Contents

### 5.1 `stanford_fair_addbiomechanics`

**Modalities**
- Experimental optical marker trajectories and raw force-plate data (force, torque and centre of pressure per plate).
- A scaled, mass-tuned OpenSim skeleton (full `.osim` XML embedded per processing pass).
- Per frame and per pass: joint positions, velocities and accelerations; joint torques (inverse dynamics); ground-contact wrenches, forces and centre of pressure; centre-of-mass kinematics; joint centres in world and root frames; residuals; marker RMS.
- IMU, EMG and exoskeleton slots exist in the format. **Both inspected files had zero IMU and EMG channels.** IMU presence in other files is **Not verified**.

**Sources (download page and paper Table 1):**

| Source | Subjects | Hours | GRF hours |
|---|---|---|---|
| Lencioni 2019 | 50 | 0.52 | 0.37 |
| Carter 2023 | 50 | 21.60 | 19.80 |
| Santos 2017 | 49 | 4.90 | 4.90 |
| Camargo 2021 | 22 | 19.87 | 10.10 |
| Tan 2023 | 17 | 4.40 | 4.40 |
| Moore 2015 | 12 | 6.22 | 6.03 |
| Falisse 2016 | 11 | 0.49 | 0.10 |
| Hamner 2013 | 10 | 0.02 | 0.02 |
| Van der Zee 2022 | 10 | 5.46 | 5.31 |
| Uhlrich 2023 | 10 | 0.24 | 0.05 |
| Tan 2022 | 9 | 3.73 | 3.73 |
| Wang 2023 | 9 | 1.84 | 1.84 |
| Han 2023 | 7 | 1.70 | 0.52 |
| Fregly 2012 | 6 | 0.14 | 0.04 |
| Li 2021 | 1 | 0.34 | 0.34 |
| **Total** | **273** | **71.47** | **57.55** |

**Participants:** "mean age of 30.7 (+/- 15.8) years (range: 6-84), and mean BMI of 22.8 (+/- 3.4) (range: 11.7-34.4). The majority of the subjects are male (73%), and 23% are female". Age is missing for 9% and sex for 4%. Subject tags exist; both inspected files are tagged `healthy`.

**Activities**
- The paper says the dataset "includes nine different activity types". The per-class breakdown appears only as a figure (Fig. 2) and was not transcribed. Fig. 1 shows a drop jump, tai chi, running, ballet and squatting.
- The FAIR page summarises: "Walking, jumping, cutting, squatting, sit-to-stand, stair traversal, and many others."
- Carter 2023 is treadmill running at various speeds and gradients (Bath record). Hamner 2013 is running at 2, 3, 4 and 5 m/s, confirmed in the sample.
- **Uhlrich 2023** is the OpenCap lab-validation mocap. Its header (subject2) lists trials `DJ1–3`, `STS1`, `STSweakLegs1`, `squats1`, `squatsAsym1`, `static1`, `walking1–3` and `walkingTS1/2/4`. No asymmetric drop-jump trial appears for this subject.

**Quality** (download page): marker error 2.17 ± 2.44 cm; linear residual 0.046 ± 0.027 BW (Hicks threshold 0.05 BW); angular residual 0.11 ± 0.02 BW·h (threshold 0.1 BW·h).

**Standard model**
- Standardised on the Rajagopal 2015 model. "No_Arm" variants have 23 DOFs: pelvis 6, hip 3, knee 1 and ankle, subtalar and mtp 1 each per leg, lumbar 3. Two knee "beta" coupler coordinates are also defined.
- The paper describes the full model as "22 body segments, 37 degrees of freedom".
- "With_Arm" variants exist for 10 of the 15 sources.

**Coordinates and units**
- Metres, m/s, m/s², N, N·m, radians (nimblephysics docs).
- World frame in the samples: **Y up** (hip joint centres at about 0.98 m, ankles at about 0.1 m). X is the progression direction and +Z points to the subject's right (right hip Z −0.277 vs left −0.440 in frame 0). This is consistent with the OpenSim ground convention, but **the axis convention per source lab is not documented**.

**Rates:** mocap timestep about 0.00995 s (~100 Hz) in both samples. Rates differ by source lab and come from `getTrialTimestep()`.

**Format and structure**
- `.b3d`: little-endian `int64` header length, then a protobuf `SubjectOnDiskHeader`, then fixed-size frames (sensor frame + one frame per processing pass). Schema: nimblephysics `dart/proto/SubjectOnDisk.proto`. The official reader is `nimblephysics.biomechanics.SubjectOnDisk`.
- Folder tree: `{train|test}/{No_Arm|With_Arm}/<Source>_Formatted_{No_Arm|With_Arm}/<subject>/<subject>.b3d`.
- Uhlrich2023 and Li2021 are **test-only**.

**Total size:** SimTK zip 417,665,422,113 bytes compressed, **567.6 GB uncompressed**, 1,137 `.b3d` files (No_Arm 674 files, 305.3 GB; With_Arm 463 files, 262.2 GB).
- **[Added 2026-12-15]** 52 of the 1,137 `.b3d` entries are **empty files** (0 bytes, CRC32 `00000000`): Carter2023 41, Han2023 6, Tiziana2019 5. Only **1,085** files hold data (No_Arm 630, With_Arm 455). Details are in section 6.1.

### 5.2 `stanford_fair_marker_enhancer`

**Construction (bioRxiv/TBME methods):**
- "We compiled a large dataset of expert-processed marker-based motion capture data, and synthesized corresponding 3D video keypoints (n=20) and anatomical markers (n=43)… We then added virtual markers to the scaled models corresponding to the video keypoints and anatomical markers… To augment the experimental data, we simulated shorter and taller subjects by uniformly scaling each OpenSim model in the dataset by 90, 95, 105, and 110%… we sampled the data at 60 Hz, split them into overlapping (50%) time-sequences of 1 s".
- **The "video keypoints" are therefore synthetic virtual markers, not detections from images. No video or images are included.**

**Keypoints (20)** (`utilities.py`): Neck, RShoulder, LShoulder, RHip, LHip, midHip, RKnee, LKnee, RAnkle, LAnkle, RHeel, LHeel, RSmallToe, LSmallToe, RBigToe, LBigToe, RElbow, LElbow, RWrist, LWrist. They come in `_openpose` and `_mmpose` variants.

**Anatomical markers (43)**
- Pelvis and lower limb: R/L ASIS; R/L PSIS; R/L knee (lateral) and MKnee (medial); R/L ankle (lateral) and MAnkle (medial); R/L Toe; R/L 5meta; R/L Calc.
- Trunk and arms: R/L Shoulder; C7; R/L elbow and MElbow; R/L wrist and MWrist.
- Tracking clusters and hip centres: R/L Thigh1–3; R/L Sh1–3; R/L HJC (hip joint centre).

**Activities:** the paper's "Other" category is 58% of the data and includes "dancing, cutting, stair climbing, squatting, jumping, rebounding in basketball, kicking and heading a soccer ball, performing hamstring exercises, balancing, sitting, boxing, and practicing yoga".

**Public datasets** (`datasets.py` comments and README links):

| ID | Description (`datasets.py`) | nSubjects | Source |
|---|---|---|---|
| Dataset0 | Multi activity ("diverse") | 11 | Falisse et al. 2017, IEEE TBME (also in AddBiomechanics as Falisse2017) |
| Dataset1 | Gait retraining (treadmill walking) | 10 | Uhlrich et al. 2022, Sci Rep |
| Dataset5 | Ankle exoskeleton (treadmill walking) | 12 | J R Soc Interface 2020 (rsif.2020.0487) |
| Dataset7 | Running | 16 | Swinnen et al. 2019, J Exp Biol |
| Dataset8 | Running | 19 | Swinnen et al. 2021, MSSE |
| Dataset9 | ACL ("acl") | 145 | Thompson et al. 2017 and Thompson-Kolesar et al. 2018, AJSM: ACL injury-prevention programme in **preadolescent female soccer athletes** |
| Dataset10 | CMU mocap ("diverse") | 104 | mocap.cs.cmu.edu |
| Dataset11 | Cycling | 35 | Gatti et al. 2021 (J Sci Med Sport; PubMed 32948450) and Gatti et al. 2022 (Eur J Sport Sci; PubMed 33691592) **[Added 2026-12-15]** |
| Dataset23 | Hamstring exercises | 10 | Van Hooren et al. 2022 |
| Dataset24 | Multimodal walking | 49 | Schreiber & Moissenet 2019, Sci Data |
| Dataset25 | Inclined (treadmill) walking | 11 | Koelewijn et al. 2019, PLoS One, "Metabolic cost calculations of gait using musculoskeletal energy models, a comparison study" (PMC6750598) **[Added 2026-12-15]** |
| Dataset26 | Toe-heel walking | 49 | Lencioni et al. 2019, Sci Data (also in AddBiomechanics) |
| Dataset27 | Karate | 175 | Sci Data 2021 (s41597-021-00801-5) |

**Format**
- `time_sequences.h5` (HDF5) and `infoData.npy`. The training code loads the latter with `np.load(..., allow_pickle=True).item()`, so **it is a pickled Python object**.
- Loading untrusted pickles can execute code. **Do not load these with `allow_pickle=True` outside a sandbox.** They were not downloaded.

**Total size:** about **73 GB** (section 6).

### 5.3 `stanford_fair_fshd_dm`

**Content**
- "OpenCap kinematics (body position and joint angles), clinician-scored timed function tests (TFTs), and extracted biomechanical metrics for 129 individuals: 28 … FSHD, 58 … DM, 43 … typical movement".
- **No videos.** Only video-derived keypoints and IK are shared.

**Sessions:** `participant_info.csv` has 162 rows, because 129 participants include repeat visits (`day` offset 0–455).

**Activities** (README):

| Code | Activity | Linked TFT |
|---|---|---|
| `run` | 10-meter run | `tft_10mwrt` |
| `walk` | 10-meter walk | `tft_10mwt` |
| `tug` | Timed up-and-go | `tft_tug` |
| `5xsts` | 5-time sit-to-stand | `tft_5xsts` |
| `brooke` | Arm abduction | `brooke_score` |
| `arm_rom` | Shoulder range of motion | — |
| `curls` | Elbow range of motion | — |
| `toe_stand` | 30-second toe stand | — |
| `jump` | Jump | — |

**There are no squats and no drop jumps.**

**Recordings (zip central directory):** 1,446 trials, each with `model.osim`, `<activity>.trc` and `<activity>.mot`. Per activity: walk 162, run 162, tug 162, 5xsts 162, brooke 162, arm_rom 162, curls 162, **jump 160**, toe_stand 152.

**TRC files**
- 60 Hz, metres.
- 63 markers: 20 HRNet keypoints, plus 43 OpenCap-augmented `_study` markers (README: "marker positions from the HRNet pose estimator, in addition to an augmented marker set produced by OpenCap").

**MOT files:** OpenSim IK, `inDegrees=yes`, 35 coordinates of the **LaiUhlrich2022** model (Rajagopal 2016 / Lai 2017 / Uhlrich 2022), including arm and `knee_angle_*_beta`.

**Labels and scores**
- Diagnosis group: FSHD, DM or TYP.
- Clinician-scored TFTs: 10MWRT, 10MWT, TUG, 5xSTS. **[Corrected 2026-12-15]** The README and Zenodo record state no unit. "Seconds" is an inference from the values (2.4–33.75), not a documented unit.
- Brooke score ("Brooke Upper Limb Scale" in the README; observed range 3–6).
- 34 video features (`feature_key.csv`). The single jump feature is `jump_max_com_vel`.

**Total size:** `opencap_data.zip` 1,818,107,919 bytes (5,990,562,967 bytes uncompressed), plus about 0.42 MB of other files.

### 5.4 `stanford_fair_opencap_labvalidation` (from the PLOS paper and SimTK page; package contents **Not verified**)

**Participants:** "ten healthy adults (sex: 6 female and 4 male; age = 27.7±3.8 [23–25] years; body mass = 69.2±11.6 [59.0–92.9] kg; height = 1.74±0.12 [1.60–1.96] m". The age range is printed this way in the article, apparently a typo.

**Video**
- "five smartphones (iPhone 12 Pro)… positioned 1.5 m off the ground, 3 m from the center of the force plates, and at ±70°, ±45°, and 0°, where 0° faces the participant."
- "Videos are recorded at a resolution of 720x1280 pixels, a frame rate of 60 Hz". The 0° camera gives a **frontal view**; the ±70° cameras are near-sagittal.

**Reference systems**
- "An eight-camera motion capture system (Motion Analysis Corp.) tracked the positions (100 Hz) of 31 retroreflective markers…". Markers sit on the 2nd and 5th metatarsal heads, calcanei, medial and lateral malleoli, medial and lateral femoral epicondyles, ASIS and PSIS, sternoclavicular joints, acromia, medial and lateral humeral epicondyles, radial and ulnar styloids, and C7. "Twenty additional markers were used to aid in segment tracking."
- Force plates: "three in-ground force plates (Bertec)" at 2000 Hz.
- EMG: Delsys at 2000 Hz. The article analyses vastus lateralis and medialis, and says "electromyography data from 14 other lower-extremity muscles are shared". The SimTK page says "electromyography from 10 lower-extremity muscles". **The two counts disagree.**

**Activities, natural and modified:**
- "walking naturally and with a trunk sway modification (trunk leaned laterally over stance leg)";
- "five squats naturally and then asymmetrically (reduced force under the left foot)";
- "five sit-to-stands naturally and then with increased trunk flexion (forward lean when rising)";
- "three drop jumps naturally and then asymmetrically (reduced force under the left foot when landing)".

**Processed data:** OpenSim models, IK, ID and muscle-driven simulations.

**Published OpenCap accuracy (2 cameras, HRNet) against mocap:** kinematics MAE 4.5° (range 1.7–10.3°) over 18 rotational DOFs; 12.3 mm translations; GRF MAE 6.2% bodyweight; joint moments 1.2% BW·height.

### 5.5 `stanford_fair_opencap_fieldstudy` (from the PLOS paper and SimTK page; package contents **Not verified**)

- **Participants:** 100 (41 female, 59 male; 29.6 ± 9.2 y [18–67]; 69.2 ± 12.0 kg; 1.74 ± 0.09 m).
- **Operator:** a clinician "who was not an expert in movement analysis".
- **Activities:** natural squats, and asymmetric squats where participants "were instructed to reduce the force under the left foot".
- **Data:** "OpenSim models, inverse kinematics, muscle driven simulations from OpenCap using two cameras". No video.
- **Result in the paper:** the asymmetry classifier on the knee-extension-moment symmetry index reached AUC 0.90 and accuracy 85%.

---

## 6. Download inventory

### 6.1 AddBiomechanics core: `http://archive.simtk.org/addbiomechanics/addbiomechanics.zip`

- HEAD: `Content-Length: 417665422113`, `Last-Modified: Wed, 02 Apr 2025 18:47:20 GMT`, `Accept-Ranges: bytes`.
- The ZIP64 central directory (331,662 bytes, read by Range request) lists 2,335 entries and 1,137 `.b3d` files.
- **[Corrected 2026-12-15]** The files are not all compressed with deflate. 1,085 use deflate (method 8). The other 52 are stored (method 0) because they are **zero-byte `.b3d` files** (CRC32 `00000000`):
  - Carter2023: train/No_Arm 41;
  - Han2023: train/No_Arm 1, train/With_Arm 4, test/With_Arm 1;
  - Tiziana2019: train/No_Arm 2, train/With_Arm 3.
- The file counts in the table below **include these empty files**.
- Per-member CRC32 values are saved in `.agent-builds/dataset-samples/stanford_fair/stanford_fair_addbiomechanics/simtk_archive_addbiomechanics_zip_listing.tsv`. No other checksums are published.

| Source folder | No_Arm files | No_Arm GB (uncompressed) | With_Arm files | With_Arm GB | Splits |
|---|---|---|---|---|---|
| Camargo2021 | 126 | 87.94 | 0 | — | train + test |
| Carter2023 | 329 | 125.65 | 322 | 204.28 | train + test |
| Falisse2017 | 11 | 0.37 | 11 | 0.46 | train + test |
| Fregly2012 | 6 | 0.55 | 4 | 0.43 | train + test |
| Hamner2013 (With_Arm folder spelled "Hammer2013") | 10 | 0.11 | 10 | 0.13 | train + test |
| Han2023 | 26 | 2.82 | 33 | 4.65 | train + test |
| Li2021 | 1 | 1.04 | 1 | 1.30 | test only |
| Moore2015 | 12 | 16.64 | 12 | 24.23 | train + test |
| Santos2017 | 49 | 14.66 | 0 | — | train + test |
| Tan2021 | 8 | 16.53 | 0 | — | train + test |
| Tan2022 | 17 | 12.70 | 0 | — | train + test |
| Tiziana2019 (= Lencioni 2019) | 50 | 1.50 | 50 | 1.96 | train + test |
| Uhlrich2023 | 10 | 0.75 | 10 | 0.87 | test only |
| vanderZee2022 | 10 | 18.87 | 10 | 23.93 | train + test |
| Wang2023 | 9 | 5.21 | 0 | — | train + test |
| **Total** | **674** | **305.3** | **463** | **262.2** | |

Notes:
- The file count does not equal the subject count. Carter2023 has 50 subjects but 329 No_Arm files, of which 41 are empty and 288 hold data **[Added 2026-12-15]**.
- Folder names differ from the page's citation labels: Tan2021/Tan2022 vs "Tan 2023/2022"; Falisse2017 vs "Falisse 2016"; Tiziana2019 vs "Lencioni 2019".
- Example individual files (Drive HEAD): Uhlrich2023 test/No_Arm `subject2.b3d` 56,380,813 B; `subject3.b3d` 80,912,371 B; Hamner2013 test/No_Arm `subject10.b3d` 11,644,062 B; train/No_Arm `subject01.b3d` 10,048,647 B.

### 6.2 AddBiomechanics user-generated snapshot (May 15, 2024)

- Drive folders "Rajagopal Model with Arms" and "without Arms". Each holds a `standardized/` folder and a `LICENSE.txt` (36,103 bytes in the with-arms folder).
- Total size: **Not verified**. Drive's folder view gives no sizes, and the folders were not crawled.

### 6.3 Marker Enhancer public data (Google Drive)

| Dataset | `infoData.npy` bytes (HEAD) | `time_sequences.h5` (size shown on Drive's interstitial page) |
|---|---|---|
| Dataset0 | 270,858 | 1.4G |
| Dataset1 | 1,110,464 | 4.8G |
| Dataset5 | 1,194,544 | 6.4G |
| Dataset7 | 132,458 | 585M |
| Dataset8 | 50,138 | 271M |
| Dataset9 | 202,298 | 895M |
| Dataset10 | 5,321,824 | 28G |
| Dataset11 | 592,778 | 3.2G |
| Dataset23 | 92,778 | 504M |
| Dataset24 | 311,978 | 1.7G |
| Dataset25 | 3,392,784 | 15G |
| Dataset26 | 115,658 | 511M |
| Dataset27 | 1,800,064 | 9.6G |
| **Total** | ~14.6 MB | **~72.9 GB** (rounded by Drive) |

- No checksums are published.
- The repository also contains `test_data/drop_vertical_jump.trc` (193,399 B), `sit_to_stand.trc` (349,197 B), `squats.trc` (373,593 B) and `Data/subjectSplit_curated.npy` (14,913 B; not downloaded, likely a pickle).

### 6.4 FSHD/DM (Zenodo; MD5 published by Zenodo, all verified for the files downloaded)

| File | Bytes | MD5 | Downloaded? |
|---|---|---|---|
| `opencap_data.zip` | 1,818,107,919 | 36c8fa10a9a6e98ef20854b12fb4810c | No. Central directory and one trial were read by Range request. |
| `video_features.csv` | 98,901 | 310587c52c605b5d986e9f5d2a41ed9c | Yes (MD5 OK) |
| `participant_info.csv` | 8,716 | e38c5f802c74650326b93eee828a6e53 | Yes (MD5 OK) |
| `feature_key.csv` | 2,951 | 58ac2b67f6a44d0d4bbec99fbae1585b | Yes (MD5 OK) |
| `README.md` | 7,098 | b010c7c6781caeeb1a645865d528ab61 | Yes (MD5 OK) |
| `opencap_markers.png` | 304,668 | eb7adc01c48899bdd159b5d0e0cf928b | Yes (MD5 OK) |

Inside the zip: 6,076 entries, 4,338 files, laid out as `opencap_data/<ID>/<day>/<activity>/{model.osim,<activity>.trc,<activity>.mot}`. The full listing with CRC32 is in `.agent-builds/dataset-samples/stanford_fair/stanford_fair_fshd_dm/opencap_data_zip_listing.tsv`. `jump.trc` sizes range from 278,710 to 2,763,854 bytes (median 725,015).

### 6.5 OpenCap SimTK packages (sizes as shown by SimTK; no checksums published)

| File | Size | Date | Licence tag |
|---|---|---|---|
| `FieldStudy.zip` | 1645 MB | Oct 06, 2022 | Apache 2.0 Use Agreement |
| `LabValidation_withoutVideos.zip` | 2889 MB | Dec 20, 2022 | Apache 2.0 Use Agreement |
| `LabValidation_withVideos.zip` | 19051 MB | Jul 29, 2023 | Apache 2.0 Use Agreement |

---

## 7. Sample inspection

**What was downloaded.** All files are public, need no registration, and are licensed for R&D use. Total on disk is 17,994,702 bytes including derived listings, under the 50 MB cap. Location: `C:\Users\Lokesh\OneDrive\Desktop\MoveGaurd\.agent-builds\dataset-samples\stanford_fair\`.

**Tools.** All files were parsed as data with `python -I`, using scripts in `.agent-builds\dataset-tools\stanford_fair\`:
- `inspect_tabular.py`
- `inspect_b3d.py` (pure-Python protobuf reader built from the nimblephysics schema)
- `zip_remote_listing.py` (reads ZIP central directories by HTTP Range request)
- `feature_feasibility.py`

| Folder | Files |
|---|---|
| `stanford_fair_addbiomechanics\` | `Hamner2013_train_No_Arm_subject01.b3d` (10,048,647 B; CC BY 4.0); `Uhlrich2023_test_No_Arm_subject2_HEADER_PREFIX_ONLY.b3d.part` (first 3,569,920 B of the 56,380,813 B file: header plus first frame, by Range request); `derived_model_text\…osim.xml` (model text extracted from the header); `simtk_archive_addbiomechanics_zip_listing.tsv` |
| `stanford_fair_fshd_dm\` | `README.md`, `participant_info.csv`, `feature_key.csv`, `video_features.csv`, `opencap_markers.png`, `opencap_data_zip_listing.tsv`, `opencap_data_sample_P109_119_jump\{jump.trc, jump.mot, model.osim}` (extracted by Range request, CRC32 verified) |
| `stanford_fair_marker_enhancer\` | `drop_vertical_jump.trc`, `squats.trc`, `sit_to_stand.trc`, `LICENSE_repo_Apache-2.0.txt` |

### 7.1 AddBiomechanics `.b3d` (Hamner2013 subject01; running)

**Header**
- 3,194,239 bytes; format `version` 4; `num_dofs` 23.
- Subject: `sex` "male", `height_m` 1.768, `mass_kg` 72.84; `age_years` not set.
- `subject_tags` ['healthy']; `ground_contact_body` ['calcn_r', 'calcn_l']; `notes` "Generated by AddBiomechanics".
- `href` is a dev.addbiomechanics.org URL.

**Markers (42):** C7, CLAV, LACR, LASI, LCAL, LFAradius, LFAsuperior, LFAulna, LLEL, LMEL, LMT5, LPSI, LTB1–3, LTH1–3, LTOE, LUA1–3, and the right-side equivalents. No marker is named for the knee or ankle. LLEL/LMEL sit in the arm group and appear to be lateral/medial elbow markers; their meaning is **Not verified**, as the source marker protocol was not read.

**Processing passes:** `kinematics`, `lowPassFilter` (30 Hz, order 2) and `dynamics`.

**Embedded model:** "optimized_scale_and_markers". It has 25 coordinates (the 23 DOF plus `knee_angle_r_beta` and `knee_angle_l_beta`) and 14 joints: ground_pelvis, hip, walker_knee, patellofemoral, ankle, subtalar and mtp for each side, and back.
- `knee_angle_r` range 0 to 2.0944 rad, so flexion is positive.

**Trials:** 4 trials, `run200`, `run300`, `run400` and `run500` (2–5 m/s).
- 233, 216, 205 and 186 frames; dt ≈ 0.00995 s (~100.5 Hz); 840 frames (8.36 s) in total.
- 2 force plates per trial; all 840 frames `notMissingGRF`.
- Kinematics-pass mean marker RMS 1.09–1.29 cm.

**Frame 0**
- Sensor frame: `marker_obs` 126 doubles (42 × 3, all finite, −0.65 to 1.59 m). Raw force-plate COP, torque and force are 6 doubles each (2 plates × 3).
- Pass frame:
  - `pos` 23, `vel` 23, `acc` 23, `tau` 23;
  - `ground_contact_wrench` 12 (2 × 6, torque first then force);
  - `com_pos` 3;
  - `root_frame_joint_centers` and `world_frame_joint_centers` 36 each (12 joints × 3).
- World joint centres (in the inferred order ground_pelvis, hip_r, knee_r, ankle_r, subtalar_r, mtp_r, the same for the left side, then back) are hips at about Y 0.98 m, knees about 0.55 m, ankles about 0.1 m and back about 1.15 m, confirming **Y up**.
- The DOF order (pelvis tilt, list, rotation, tx, ty, tz, then right leg, left leg, lumbar) is **inferred from the model coordinate order and value plausibility, not verified with nimblephysics**.

**Caveat:** the `trial_type` field reads as protobuf default 0 ("treadmill") even for overground drop jumps in the Uhlrich file. The field is effectively unset; do not rely on it.

### 7.2 AddBiomechanics `.b3d` header (Uhlrich2023 subject2; OpenCap lab mocap)

- Header 3,561,368 bytes; 23 DOFs; 55 markers, including epicondyle and malleolus markers (`r_knee`, `r_mknee`, `r_ankle`, `r_mankle`, …) and `R_HJC`/`L_HJC`.
- Subject: male, 1.96 m, 78.2 kg, tag `healthy`.
- 17 trials (6,291 frames, 62.77 s): `DJ1–DJ3` (each split into two segments; the first segment has no dynamics pass), `STS1`, `STSweakLegs1`, `squats1`, `squatsAsym1`, `static1`, `walking1–3`, `walkingTS1/2/4`.
- 3 force plates (2 in walking trials).
- `missing_GRF_reason` frame counts: notMissingGRF 3,899; footContactDetectedButNoForce 964; unmeasuredExternalForceDetected 698; missingBlip 609; forceDiscrepancy 121. **About 38% of frames have untrustworthy dynamics.**

### 7.3 FSHD/DM tabular files

**`participant_info.csv`**
- 162 rows × 12 columns: `ID` (129 distinct, P001–P129), `day` 0–455, `type` (DM 76 rows, TYP 51, FSHD 35).
- `weight` 35.8–138.3 kg (1 missing), `height` 1.41–1.95 m, `age` 11–81, `sex` (M 95, W 67 rows).
- TFTs (unit not stated; seconds inferred): `tft_10mwrt` 2.4–17.38 s, `tft_10mwt` 5.87–20 s, `tft_tug` 4.28–14.44 s, `tft_5xsts` 4.59–33.75 s, `brooke_score` 3–6.

**`video_features.csv`:** 162 rows × 36 columns (ID, day, 34 features).

**`feature_key.csv`:** 34 rows (Run 8, Walk 8, TUG 3, 5xSTS 3, Brooke 4, ArmRoM 1, Curls 2, ToeStand 4, Jump 1), with units such as º, m/s and m/m. Examples:
- `10mwrt_trunk_lean` "Mean absolute lateral trunk angle" (º);
- `5xsts_lean_max` "Maximum trunk angle";
- `jump_max_com_vel` "Max center-of-mass velocity" (m/s).

### 7.4 FSHD/DM trial sample (P109, day 119, `jump`)

**`jump.trc`**
- No `PathFileType` line; header `DataRate 60.0, CameraRate 60.0, NumFrames 138, NumMarkers 63, Units m`.
- 2.28 s long.
- Markers: the 20 keypoints (`Neck`, `RShoulder`, …, `RHeel`), then the 43 `_study` markers (`r.ASIS_study` … `L_mwrist_study`).
- Y range 0.010–1.575 m, so **Y is up with the origin at the floor**. Right-side markers have larger Z than left-side markers, so **+Z points right**.

**`jump.mot`**
- `inDegrees=yes`; 36 columns (`time` plus 35 coordinates); 138 rows.
- `knee_angle_r` 0.14–77.18°, `knee_angle_l` 0.51–81.02°; `hip_flexion_r` 4.6–47.3°; `lumbar_bending` −5.3 to 10.4°.

**`model.osim`:** `LaiUhlrich2022_scaled`, 35 coordinates, 43 markers defined, `knee_angle_r` range 0–2.4435 rad.

**Feasibility check** (`feature_feasibility.py`):
- The MoveGuard-style 3-point knee flexion (180° − ∠(H−K, A−K)) from the HRNet hip, knee and ankle keypoints tracks the IK knee angle with r = 0.875 (right) and 0.966 (left), and mean |difference| 8.1° and 6.2°.
- Peak flexion is **underestimated** by the keypoint angle: 73.0° vs 77.2° (right), 71.4° vs 81.0° (left).
- So keypoint-angle and IK-angle definitions must not be mixed when validating. Both values come from the same OpenCap pipeline, so this is a consistency check, not a ground-truth validation.

### 7.5 Marker Enhancer `test_data` TRCs (real video keypoints)

**Header path:** "…Session20210813_0001\MarkerData\mmpose_0.8\2-cameras\PreAugmentation_updated_benchmark_reprojection". These are MMPose keypoints from **2 cameras triangulated to 3D** by OpenCap. The README does not document which session they come from.

**Format:** 60 Hz; 20 markers (Neck, RShoulder, RElbow, RWrist, LShoulder, LElbow, LWrist, midHip, RHip, RKnee, RAnkle, LHip, LKnee, LAnkle, LBigToe, LSmallToe, LHeel, RBigToe, RSmallToe, RHeel); metres.

**Trial lengths:** `drop_vertical_jump` 301 frames (5.0 s), `squats` 581 (9.67 s), `sit_to_stand` 543 (9.03 s).

**Axes:** Y up (ankles at about −0.43 m in `squats.trc`, so the origin is not at floor level); X is the progression direction in the drop jump (about 1.0–1.3 m of travel depending on the keypoint; midHip 1.06 m) **[Corrected 2026-12-15]**; +Z points right.

**Peak 3-point knee flexion:** drop jump 98.5° (R) and 96.3° (L); squats 86.1° and 87.0°.

**Frontal projection:** frontal-plane projection angles (Y–Z plane) are computable, but they depend on the subject facing +X and were not interpreted.

---

## 8. Compatibility with MoveGuard

### 8.1 Landmark mapping: MediaPipe 33 to Stanford representations

| MediaPipe (index) | OpenCap / Marker-Enhancer keypoints (20) | OpenCap augmented markers (43) | AddBiomechanics joint centres (No_Arm) | Example lab markers in `.b3d` |
|---|---|---|---|---|
| 0 nose; 1–10 eyes, ears, mouth | **missing** (only `Neck`) | **missing** (C7 only) | **missing** | **missing** (no head markers in either sample) |
| 11/12 shoulders | LShoulder/RShoulder | L/r_shoulder_study | **missing** in No_Arm; With_Arm adds arm joints (Not verified) | LACR/RACR (Hamner), L_/R_Shoulder (Uhlrich) |
| 13/14 elbows | LElbow/RElbow | midpoint of lelbow and melbow | missing (No_Arm) | LLEL+LMEL; L_elbow_lat/med |
| 15/16 wrists | LWrist/RWrist | midpoint of lwrist and mwrist | missing (No_Arm) | LFAradius+LFAulna; L_wrist_radius/ulna |
| 17–22 pinky, index, thumb | **missing** | **missing** | **missing** | **missing** |
| 23/24 hips | LHip/RHip (COCO-style surface keypoint) | L/RHJC_study (+ ASIS/PSIS) | hip_l/hip_r (anatomical hip joint centre) | LASI/RASI, LPSI/RPSI; L_HJC |
| 25/26 knees | LKnee/RKnee | midpoint of knee and mknee | walker_knee_l/r | L_knee+L_mknee (Uhlrich); none in Hamner dynamic set |
| 27/28 ankles | LAnkle/RAnkle | midpoint of ankle and mankle | ankle_l/r | L_ankle+L_mankle (Uhlrich) |
| 29/30 heels | LHeel/RHeel | L/r_calc_study | (calcaneus body; subtalar centre is nearby but not the heel) | LCAL/RCAL; L_calc |
| 31/32 foot index | LBigToe/RBigToe (approximate) | L/r_toe_study (big toe) | mtp_l/r (proximal to the toe tip; approximate) | LTOE/RTOE; L_toe |
| (no MediaPipe equivalent) | Neck, midHip, SmallToe | ASIS, PSIS, C7, 5meta, thigh and shank clusters | pelvis origin, subtalar, back | CLAV, segment clusters |

**Coverage of MoveGuard's landmark sets**
- `REQUIRED_FOR_ANALYSIS` (11, 12, 23–32) is fully covered by the OpenCap keypoints and augmented markers.
- AddBiomechanics covers it in the With_Arm variants, or with marker substitutes: acromion for shoulders, calcaneus for heels, toe markers for foot index.
- `FULL_BODY_GATE` needs landmark 0 (nose), which is **missing in every Stanford dataset**.
- The running heading (`nose.X − midEar.X`) cannot be computed. Use the pelvis or foot direction instead.

**Definitional offsets to model:**
- MediaPipe and COCO hip points are not anatomical hip joint centres.
- Knee and ankle keypoints are not epicondyle or malleolus midpoints.
- MediaPipe "foot index" is not the MTP joint centre.

### 8.2 Coordinate and representation conversion

**Stanford 3D data**
- Metres. The OpenSim-style ground frame in the samples is Y up, X progression and +Z right. Per-lab orientation is **Not verified**.
- MoveGuard's world-landmark metrics are vector angles and do not depend on orientation (ANALYSIS_SPEC §1), so 3-point angles computed from Stanford joint centres or keypoints compare directly with MoveGuard's world-landmark metrics, **if the same landmark definitions are used**. Section 7.4 shows 6–8° mean disagreement between keypoint and IK knee angles.

**2D pixel metrics** (`knee_in_angle_peak`, `knee_medial_offset`, `knee_ankle_separation_ratio`, trunk-lean angles, `squat_depth`):
- Mocap-only data has to be projected through a **virtual camera** (pinhole model at a phone pose; frontal or sagittal; 30 Hz resampling per ANALYSIS_SPEC §3).
- Only LabValidation provides **real** phone video at 0°, ±45° and ±70°.

**Rates:** AddBiomechanics ~100 Hz (varies by source); OpenCap 60 Hz; Marker Enhancer 60 Hz; MoveGuard resamples to 30 Hz.

**Angle conventions:** OpenSim `knee_angle` is positive in flexion (0–120° or 0–140° range), which matches the sign of `knee_flexion_peak`. Hip adduction and lumbar bending need sign mapping to MoveGuard's frontal-plane conventions.

### 8.3 Which MoveGuard features (ANALYSIS_SPEC §7) can be computed

| Metric(s) | AddBiomechanics | FSHD/DM | OpenCap LabValidation (videos + mocap) | Marker Enhancer (synthetic) |
|---|---|---|---|---|
| `knee_flexion_peak`, `knee_flexion_asymmetry` | Yes (joint centres or IK) | Yes (keypoints or IK; run, walk, STS, jump) | Yes (mocap reference; video for MediaPipe) | Yes |
| Jump: `knee_flexion_initial_contact`, `_excursion`, `time_to_peak_flexion`, `landing_contact_asymmetry` | Yes where jumps exist (Uhlrich DJ; others not enumerated); IC from GRF | `jump` trials (160), kinematic IC only | Yes; IC from force plates; natural and asymmetric drop jumps | Possibly (ACL and other tasks; not enumerated) |
| `landing_deceleration`, `time_to_stabilize` | Yes (hip trajectory) | Approximate (keypoints) | Yes | Possibly |
| `knee_in_angle_peak`, `knee_medial_offset`, `knee_ankle_separation_ratio` (frontal 2D) | Only through virtual projection | Only through virtual projection | **Yes: real 0° frontal video, plus mocap projected with calibration** (calibration files Not verified) | Only through projection |
| `trunk_lateral_lean_peak`, `trunk_forward_lean_*` | Yes (With_Arm, or C7/acromion markers, or IK lumbar) | Yes (feature `10mwrt_trunk_lean` etc.) | Yes (trunk-sway walking; trunk-flexion STS) | Yes |
| `lateral_weight_shift` | Yes | Yes | Yes (asymmetric squats) | Yes |
| `squat_depth`, `form_drift_*` | Yes for squat trials | **No squats** | Yes (5 natural + 5 asymmetric squats) | Some |
| `pelvic_drop_peak` (single-leg squat) | No single-leg squat verified | No | No | Unknown |
| Running: `cadence`, `vertical_oscillation`, `overstride`, `knee_flexion_at_strike`, `step_time_asymmetry`, `trunk_forward_lean_mean` | Yes (Hamner 2–5 m/s; Carter treadmill speeds and gradients; others); strikes from GRF | Yes (10 m overground run, 60 Hz) | No running | Yes (two running datasets) |

### 8.4 ML tasks (AI_TRAINING_SPEC §9)

- **Exercise classification: partially.**
  - Activity labels exist only as trial names or activity codes (AddBiomechanics trial names vary by source lab; FSHD/DM activity codes; OpenCap trial names).
  - MoveGuard classes are covered as follows: squat (Uhlrich, LabValidation, FieldStudy), jump (Uhlrich DJ, FSHD/DM `jump`, likely the ACL cohort), running (Hamner, Carter, FSHD/DM `run`, Marker Enhancer running). The single-leg squat is not covered.
  - Training would use 3D kinematics or synthetic 2D projections, which leaves a domain gap to monocular MediaPipe.
- **Movement-phase detection: yes, as reference.** Force plates give ground-truth contact, initial contact, flight and stance for jumps and running (AddBiomechanics `missing_GRF_reason` flags must be respected). Squat phases come from kinematics.
- **Movement-quality classification: no.** No quality ratings, physiotherapist scores or rubric exist.
- **Observable-deviation classification: limited, and instruction-based only.** The OpenCap conditions are:
  - asymmetric squat (lateral weight shift / load asymmetry);
  - asymmetric drop jump (LabValidation; not present for subject2 in the AddBiomechanics copy);
  - trunk-sway walking (trunk lateral lean);
  - trunk-flexion sit-to-stand.
  
  These are healthy adults (10 lab + 100 field) performing deliberate modifications, labelled by instruction rather than rated. There are **no knee-valgus / medial-collapse labels**.
- **Risk categorisation: no.** There are no injury outcomes. FSHD/DM diagnosis labels are a neuromuscular-disease task, not MoveGuard's risk task.

### 8.5 Can it validate markerless tracking?

- **The three FAIR-listed datasets: no.** None has raw video:
  - AddBiomechanics is mocap only;
  - Marker Enhancer keypoints are synthetic;
  - FSHD/DM shares only OpenCap-derived keypoints.
- **`stanford_fair_opencap_labvalidation`: yes, in principle.**
  - Five iPhone 12 Pro videos (720×1280, 60 Hz; frontal 0°, oblique ±45°, near-sagittal ±70°) with synchronised mocap (100 Hz), force plates and EMG. Squats and drop jumps are each recorded natural and modified.
  - MoveGuard can run MediaPipe on the 0° and ±70° videos and compare its metrics against mocap-derived equivalents.
  - Caveats:
    - n = 10;
    - healthy adults;
    - the package structure, camera calibration files and video-to-mocap synchronisation details are **Not verified** (login required);
    - the phones were at fixed positions in a motion-capture lab (1.5 m high, 3 m away), not handheld.

---

## 9. Limitations

**Participant coverage**
- AddBiomechanics is 73% male with mean age 30.7, mostly unimpaired subjects (subject tags), from 15 heterogeneous lab studies.
- OpenCap LabValidation has 10 healthy young adults; FieldStudy has 100 community adults.
- FSHD/DM is a clinical neuromuscular cohort (86 patients and 43 typical), not MoveGuard's athletic or fitness population.
- The Marker Enhancer ACL cohort is preadolescent female soccer players.

**Healthy vs clinical:** FSHD/DM is the only clinical dataset, and its activities are not MoveGuard's (no squats; a single jump feature).

**Intentional vs natural variation:** the OpenCap "modified" trials are deliberately performed on instruction. They are not natural faults and are not clinically rated.

**Annotation quality**
- The FSHD/DM TFTs are clinician-administered timed tests. Their inter-rater and test–retest reliability is not reported in the files read. The NEJM AI article was not read in full.
- There are no inter-rater-reliable movement-quality labels anywhere.

**Sensor and domain gap**
- References are lab mocap, or multi-view triangulated HRNet/OpenPose/MMPose keypoints. MoveGuard uses monocular phone MediaPipe (33 BlazePose landmarks, 30 Hz) with self-occlusion and depth ambiguity.
- Marker Enhancer keypoints are noise-free virtual markers.

**Missing labels and landmarks**
- Head and face (nose), hands, and arms (in No_Arm) are absent.
- Activity labels are not harmonised across AddBiomechanics sources.
- The `trial_type` field is unreliable.

**Data overlap and leakage risk**
- Marker Enhancer Dataset0 (Falisse 2017) and Dataset26 (Lencioni 2019) are also AddBiomechanics sources.
- AddBiomechanics Uhlrich2023 is the LabValidation mocap.
- Split by subject across all Stanford sources.

**Practicalities**
- AddBiomechanics is 417.7 GB compressed, and `.b3d` needs nimblephysics, or the custom reader written here.
- 52 of the archive's 1,137 `.b3d` files are empty (0 bytes), so ingestion must skip them **[Added 2026-12-15]**.
- Marker Enhancer metadata are pickles.
- Count discrepancies exist between the FAIR page, the source pages and the papers.
- Licensing gaps are listed in section 4.

---

## 10. Recommended use in MoveGuard, and additional data needed

### Recommended use

1. **Markerless validation (highest value): `stanford_fair_opencap_labvalidation` (with videos).**
   - Create a SimTK account, accept the Apache 2.0 use agreement and download `LabValidation_withVideos.zip` (19 GB).
   - Run MoveGuard's MediaPipe pipeline on the 0° (frontal) and ±70° (near-sagittal) videos.
   - Compare against mocap-derived equivalents computed with the **same landmark definitions**: knee flexion peak, IC and excursion in drop jumps, squat depth, frontal knee projection angle, trunk lateral and forward lean, and lateral weight shift.
   - Use natural vs modified trials as detection tests: asymmetric squat, then `lateral_weight_shift` / asymmetry; trunk-sway walking, then `trunk_lateral_lean_peak`; asymmetric drop jump, then landing asymmetry.
   - Treat this as **evaluation only** (n = 10). Before use in a commercial context, confirm with the owners that the consent covers it.
2. **Reference kinematics, priors and synthetic pretraining: `stanford_fair_addbiomechanics` (CC BY 4.0).**
   - Select the relevant sources: Uhlrich2023 (squats, DJ, STS; test split), Hamner2013 and Carter2023 (running), plus other jump and cut data once enumerated.
   - Project joint centres and markers through virtual phone cameras to synthesise 2D MediaPipe-like sequences, for pretraining phase detection and activity classification.
   - Use GRF-derived contact events as phase ground truth.
   - Keep the attribution records (ECCV citation, `DATA_CITATIONS.txt` / `LICENSE.txt`).
   - Verify the licences of the remaining 11 source datasets before commercial use.
3. **OpenCap Field Study (Apache 2.0).** Use it to prototype a squat-asymmetry detector on 3D OpenCap kinematics (100 participants, instruction-labelled). The domain gap means it cannot replace MoveGuard data.
4. **FSHD/DM (CC BY 4.0): low priority.**
   - It may supplement running, walking and jump kinematics in the OpenCap keypoint domain, especially from the 43 typical participants.
   - It could support robustness testing on atypical movement.
   - Its labels (TFTs, diagnosis) do not match MoveGuard tasks.
5. **Marker Enhancer data: do not use for product training** until the data licence is confirmed. It may be useful for research on keypoint-to-marker mapping. Never load its pickles outside a sandbox.

### Additional data and annotation required (AI_TRAINING_SPEC §6–§7)

- MoveGuard's own phone-video corpus covering squat, single-leg squat, jump landing and running, filmed from frontal and sagittal views, at home and in the clinic, across a broad range of ages, sexes and BMIs.
- **Physiotherapist annotation**: movement-quality grade and deviation labels (knee valgus / medial collapse, trunk lean, asymmetry, depth, landing stiffness), with an inter-rater reliability study.
- A concurrent reference for a validation subset: marker mocap, or at least multi-phone OpenCap as a silver standard.
- Prospective injury or outcome data for any risk categorisation.
- Single-leg squat and pelvic-drop recordings, which are absent from every Stanford source.

---

## 11. Open questions for the dataset owners

1. **FAIR Center** (fair-center@stanford.edu):
   - Has `fair.stanford.edu` ever been an alias? (It does not resolve.)
   - Please reconcile the AddBiomechanics figures: 461 participants / 8,139 trials on the FAIR page vs 273 subjects on addbiomechanics.org and in the paper. Is there a newer release?
   - Please reconcile the Marker Enhancer figures: 1,071 participants / 23,636 trials vs 1,176 subjects in the paper vs 646 public subjects.
   - What licence and citation should be used for the "FAIR Center datasets" as a collection?
2. **AddBiomechanics:**
   - Do the licences of all 15 core sources permit relicensing under CC BY 4.0, including commercial use and model training?
   - Where is `DATA_CITATIONS.txt` in the core release?
   - Does the ToS clause "can't be used for diagnostics or any other clinical purposes" apply to the downloaded data, or only to the web service?
   - Please document the axis conventions for each source, the DOF and joint-centre ordering, and the activity labels (the nine classes).
   - Is IMU data present for any source?
   - Why are 52 `.b3d` files in the SimTK archive empty (0 bytes; 41 of them Carter2023 train/No_Arm), and is the missing data available elsewhere? **[Added 2026-12-15]**
3. **Marker Enhancer:**
   - What licence covers the Drive-hosted data?
   - Which datasets used in the paper are unreleased, and why?
   - Can `infoData` be provided in a non-pickle format (JSON or HDF5 attributes)?
   - What consent and terms apply to the minors' ACL-cohort data?
4. **FSHD/DM:**
   - Are raw videos available under a data use agreement?
   - Do participant consents allow commercial use and model training?
   - Is the jump protocol a countermovement jump or a vertical jump?
5. **OpenCap LabValidation and FieldStudy:**
   - Do the video-release consents cover commercial ML training and product development?
   - Are camera intrinsics and extrinsics, and the video-to-mocap time synchronisation, included?
   - Are asymmetric drop jumps included for all subjects?
   - EMG muscle count: 10 (SimTK page) or 16 (paper)?
   - Are per-camera 2D keypoints included in the FieldStudy release?

---

## 12. Evidence log (all accessed 2026-12-14)

| # | URL | What was observed |
|---|---|---|
| 1 | https://fair.stanford.edu/ | WebFetch `getaddrinfo ENOTFOUND`; curl "Could not resolve host"; `nslookup` NXDOMAIN via system resolver, 8.8.8.8, 1.1.1.1 and 9.9.9.9 |
| 2 | https://dns.google/resolve?name=fair.stanford.edu&type=A (also type=CNAME); https://cloudflare-dns.com/dns-query?name=fair.stanford.edu&type=A | `Status: 3` (NXDOMAIN); authority SOA `argus.stanford.edu. hostmaster.stanford.edu. 2026201033`; `AD: true`. Control: `stanford.edu` resolves (171.67.215.200) |
| 3 | `www.fair.stanford.edu` (nslookup at 8.8.8.8) | NXDOMAIN |
| 4 | https://archive.org/wayback/available?url=fair.stanford.edu ; https://web.archive.org/cdx/search/cdx?url=fair.stanford.edu&matchType=domain | No snapshots. One CDX record, `http://spice.fair.stanford.edu/multimedia/Chinese-railroad-workers-north-America-project` (2022-08-18), an unrelated SPICE page |
| 5 | https://crt.sh/?q=fair.stanford.edu&output=json | `[]`. A control query returned HTTP 404, so the check is inconclusive |
| 6 | Web search "Stanford FAIR" movement biomechanics datasets | Leads to faircenter.stanford.edu/resources/datasets/ |
| 7 | https://faircenter.stanford.edu/ | HTTP 200. "The Center for Foundational Artificial Intelligence for Rehabilitation (the FAIR Center)"; Scott Delp named co-director (news item 2026-12-01); NIH P50HD118632; MR3 Network |
| 8 | https://faircenter.stanford.edu/resources/datasets/ | HTTP 200 (85,257 B). Table of 3 datasets (AddBiomechanics 461 / 8,139 (71 h); Marker Enhancer 1,071 / 23,636 (221 h); FSHD/DM 129 / blank); "300 hours … over 1,300 individuals"; no licence or citation text |
| 9 | https://faircenter.stanford.edu/resources/ , /resources/model/ , /resources/software/ , /overview/ | No further datasets. Model page lists GaitDynamics (Tan et al., 2025); software page lists OpenCap, AddBiomechanics and OpenSim; mission text |
| 10 | https://addbiomechanics.org/download_data.html | CC BY 4.0 statement; core 1.0 source table (273 subjects, 71.47 h, 57.55 h GRF); curl/wget command for archive.simtk.org; quality metrics; demographics; user-generated Snapshot 1 (May 15, 2024); `LICENSE.txt` note |
| 11 | https://addbiomechanics.org/redirect/main_dataset_download.html (+ may_15 redirects) | Meta refresh to Drive folders `1X3OEJXF5gzvjR5vRG7VO7h58bRwYTV0a`, `1JE4kUDXWRDq6yjkTxH6-VAkLRGodKtr6`, `12CStQmsNVx_UEr9mkBkUApKZgjKOfGUq` |
| 12 | https://drive.google.com/embeddedfolderview?id=… (core folders) | Layout `train`/`test` → `No_Arm`/`With_Arm` → `<Source>_Formatted_<variant>` → `subjectN/subjectN.b3d`; Uhlrich2023 in test only |
| 13 | http://archive.simtk.org/addbiomechanics/addbiomechanics.zip | HEAD 200, 417,665,422,113 B, Last-Modified 2025-04-02, Accept-Ranges bytes. ZIP64 central directory read by Range request: 2,335 entries, 1,137 `.b3d`, 567.6 GB uncompressed |
| 14 | https://drive.usercontent.google.com/download?id=1lRCLt8P9LK-Jih4Jberph6-n8kgRO2Iq | `subject01.b3d` (Hamner2013 train No_Arm), 10,048,647 B, downloaded; CRC32 546bd7a0 equals the archive entry |
| 15 | https://drive.usercontent.google.com/download?id=14LOP7W1r7qh3B27ExI0qybnGNeFgpGUJ | Uhlrich2023 `subject2.b3d`, 56,380,813 B (HEAD); Range 0–3,569,919 fetched (header only) |
| 16 | Drive HEAD for other `.b3d` files | `subject3.b3d` 80,912,371 B; Hamner `subject10.b3d` 11,644,062 B |
| 17 | https://addbiomechanics.org/tos.html | ToS quotes (research demonstration, not for clinical use; CC BY 4.0; no patent licence) |
| 18 | https://addbiomechanics.org/data_sharing_mission.html | GPL v3.0 software; CC BY 4.0 for uploaded data; `DATA_CITATIONS.txt`; processed copies retained |
| 19 | https://addbiomechanics.org/faq.html | Citation instructions (PLOS ONE 2023; ECCV 2024 DOI); user-generated downloads contain `LICENSE.txt`; FAQ last updated May 09, 2025 |
| 20 | https://addbiomechanics.org/news.html | RehabWeek 2025 workshop notice; no dataset version news |
| 21 | Drive file `1VJsbchIVjT5wcJFMHnaUCvhiZOsYCI_0` (snapshot `LICENSE.txt`) | 36,103 B; "Data Licensed as Creative Commons BY 4.0…" plus ~380 credit lines |
| 22 | https://nimblephysics.org/docs/working-with-addbiomechanics-data.html | B3D concept, processing passes, Frame/FramePass fields, units, `SubjectOnDisk` API |
| 23 | https://raw.githubusercontent.com/keenon/nimblephysics/master/dart/proto/SubjectOnDisk.proto ; …/dart/biomechanics/SubjectOnDisk.cpp | Protobuf schema; file layout (int64 header size, header, fixed-size frames) |
| 24 | https://arxiv.org/html/2406.18537 | 273 subjects, ">24 million frames", "nine different activity types", 15 sources, 12 labs; ref. [37] = Carter et al., Bath archive (2023); arXiv paper licence CC BY 4.0 |
| 25 | https://simtk.org/projects/nmbl_running ; https://simtk.org/frs/?group_id=603 | Hamner & Delp 2013 data (10 male subjects, 2–5 m/s); "MIT Use Agreement" (Copyright (c) 2014, Stanford University) |
| 26 | https://researchdata.bath.ac.uk/1341/ | Carter et al. 50 runners, treadmill, Qualisys 250 Hz, Bertec 1000 Hz, Delsys IMU 519 Hz; "Creative Commons: Attribution 4.0"; DOI 10.15125/BATH-01341 |
| 27 | https://data.mendeley.com/public-api/datasets/fcgm3chfff?version=2 | Camargo et al. Part 1: CC BY 4.0 |
| 28 | https://api.github.com/repos/stanfordnmbl/marker-enhancer (+ /contents) | Apache-2.0; created 2025-01-12; pushed 2025-04-11; folders `Data`, `test_data`, `reference_models` |
| 29 | https://raw.githubusercontent.com/stanfordnmbl/marker-enhancer/main/README.md | 13 public Drive dataset links; data layout; TBME citation; no data licence |
| 30 | …/marker-enhancer/main/utilities.py, datasets.py, train_lstm_linear.py, LICENSE | 20 keypoints and 43 marker names; 13 dataset definitions (646 subjects); `np.load(..., allow_pickle=True).item()`; Apache 2.0 text |
| 31 | Drive folders for Marker Enhancer Dataset0–27 (embeddedfolderview, HEAD, interstitial page) | `infoData.npy` sizes by HEAD; `time_sequences.h5` sizes from Drive's "virus scan warning" page (271M–28G) |
| 32 | https://www.biorxiv.org/content/10.1101/2024.07.13.603382v1.full | Synthetic keypoint and marker construction, 16 datasets, 60 Hz, 1176 subjects, >221 h, "Other" 58%; unpublished Myer ACL dataset; data availability text |
| 33 | https://www.ebi.ac.uk/europepmc/webservices/rest/search?query=DOI:10.1109/TBME.2025.3530848 | TBME 72(6):2013–2022 (2025), PMID 40031222, PMCID PMC12198419, licence "cc by"; abstract (4.1° vs 9.6° vs 5.3° errors) |
| 34 | https://pmc.ncbi.nlm.nih.gov/articles/PMC12198419/ | Browser-verification page; not readable (used Europe PMC and bioRxiv instead) |
| 35 | https://eutils.ncbi.nlm.nih.gov/entrez/eutils/esummary.fcgi?db=pubmed&id=27793803,29281799,31270327,… | Identified Marker Enhancer sources (ACL prevention in preadolescent female soccer athletes; Schreiber & Moissenet 2019; Uhlrich 2022; Swinnen 2019/2021; Falisse 2017; Van Hooren 2022; Gatti 2021) |
| 36 | https://zenodo.org/api/records/13788592 | v1.0, 2024-09-19, `cc-by-4.0`, open; creators; 6 files with sizes and MD5 |
| 37 | https://zenodo.org/api/records/13788592/files/{README.md,participant_info.csv,feature_key.csv,video_features.csv,opencap_markers.png}/content | Downloaded; all MD5s match |
| 38 | https://zenodo.org/api/records/13788592/files/opencap_data.zip/content | HEAD 1,818,107,919 B; Range supported (206); central directory 628,309 B, 6,076 entries; extracted `P109/119/jump/{jump.trc,jump.mot,model.osim}` (CRC OK). One transient HTTP 504, then a successful retry |
| 39 | https://api.crossref.org/works?query.title=Video-based… | NEJM AI DOI 10.1056/AIoa2401137 (2025-08-28); bioRxiv 10.1101/2024.09.26.613967 |
| 40 | https://simtk.org/projects/opencap | LabValidation (10 individuals; squats, STS, DVJ, walking; mocap, GRF, EMG "from 10 lower-extremity muscles", RGB video from 5 cameras) and FieldStudy (100 individuals; no videos, IRB) descriptions |
| 41 | https://simtk.org/frs/?group_id=2385 | Package sizes (1645, 2889, 19051 MB), dates, v0.1; "Apache 2.0 Use Agreement" text "Copyright (c) [2022], [Stanford University]…" |
| 42 | https://simtk.org/frs/download_confirm.php/file/6688/LabValidation_withoutVideos.zip?group_id=2385 | 206-byte response with JS redirect to `/account/login.php?triggered=1…`, so login is required. Stopped |
| 43 | https://journals.plos.org/ploscompbiol/article?id=10.1371/journal.pcbi.1011462 | Methods quotes (participants, iPhone 12 Pro ×5, 720×1280 at 60 Hz, Motion Analysis 100 Hz, Bertec 2000 Hz, Delsys, modified activities, field study, MAE 4.5°); Data Availability; CC BY article licence; IRB00000351 |
| 44 | https://creativecommons.org/licenses/by/4.0/ | Deed text quoted in section 4 |

### 12.1 Re-verification log (adversarial fact-check, all accessed 2026-12-15)

No dataset was downloaded. Archive contents were checked by reading only the ZIP central directories (HTTP Range). Local sample files were used only after their MD5 or CRC32 matched the checksum the primary source publishes.

| # | URL / source | What was observed |
|---|---|---|
| 45 | https://dns.google/resolve?name=fair.stanford.edu&type=A ; `nslookup fair.stanford.edu 8.8.8.8` ; https://archive.org/wayback/available?url=fair.stanford.edu | `Status: 3` (NXDOMAIN), stanford.edu SOA as authority (serial now 2026201194), `AD: true`; nslookup "Non-existent domain"; Wayback `archived_snapshots: {}`. Confirms section 2.1 |
| 46 | https://faircenter.stanford.edu/resources/datasets/ | HTTP 200. Three datasets: AddBiomechanics 461 / 8,139 (71 h); Marker Enhancer 1,071 / 23,636 (221 h); FSHD/DM 129. Also the "300 hours … over 1,300 individuals" sentence and links to addbiomechanics.org/download_data.html, github.com/stanfordnmbl/marker-enhancer and zenodo.org/records/13788592. No licence or citation text. Footer: fair-center@stanford.edu, P50HD118632, NICHD/NINDS/NIBIB |
| 47 | https://faircenter.stanford.edu/ | News permalink `/2026/12/01/fair-center-director-scott-delp-…`; "Scott Delp, co-director of the FAIR Center" (lecture on December 2, 2026) |
| 48 | https://addbiomechanics.org/download_data.html ; …/redirect/{main_dataset_download, may_15_rajagopal_no_arms_download, may_15_rajagopal_with_arms_download}.html | Matches sections 1.1, 3 and 5.1: the CC BY 4.0 sentence; source table 273 / 71.47 / 57.55; "nine different activity types … 15 publicly available raw data sources … 12 different laboratories"; demographics; quality metrics; "~4 hours with a 50 Mbps connection"; curl/wget commands. Redirect targets are Drive folders `1X3OEJXF5gzvjR5vRG7VO7h58bRwYTV0a`, `12CStQmsNVx_UEr9mkBkUApKZgjKOfGUq` (no arms) and `1JE4kUDXWRDq6yjkTxH6-VAkLRGodKtr6` (with arms) |
| 49 | https://addbiomechanics.org/data_sharing_mission.html ; /tos.html ; /faq.html | All section 4.1 quotes confirmed verbatim: GPL v3.0 / CC BY 4.0, `DATA_CITATIONS.txt`, the ToS clinical-use clause, AWS / CC BY, "no license under any patent". FAQ: ECCV 2024 citation (2025), pp. 490–508, DOI 10.1007/978-3-031-73223-2_27; PLOS ONE citation; "Last updated: May 09, 2025" |
| 50 | http://archive.simtk.org/addbiomechanics/addbiomechanics.zip (HEAD + Range) | HEAD 200, 417,665,422,113 B, `Last-Modified: Wed, 02 Apr 2025 18:47:20 GMT`, `Accept-Ranges: bytes`. ZIP64 central directory (331,662 B at offset 417,665,090,353):<br>• 2,335 entries; 1,137 `.b3d`; 567,590,970,626 B uncompressed.<br>• Per-source file counts and GB match the section 6.1 table exactly.<br>• Hamner2013 train/No_Arm `subject01.b3d` is 10,048,647 B, CRC32 `546bd7a0`.<br>• **New:** 52 entries are zero-byte (method 0, CRC32 `00000000`); 1,085 hold data |
| 51 | Drive `embeddedfolderview` for the core folder (two levels) and both snapshot folders | Core folder: `test` 6/3/24, `train` 1/21/24, `No_Arm` 6/3/24, `With_Arm` 7/23/24, source folders 6/3/24 to 7/25/24 (section 1.1 corrected). Each snapshot folder holds `standardized` and `LICENSE.txt` (5/15/24) |
| 52 | Drive file `1VJsbchIVjT5wcJFMHnaUCvhiZOsYCI_0` (snapshot `LICENSE.txt`, 36 KB licence text) | 36,103 B; first line "Data Licensed as Creative Commons BY 4.0 (See https://creativecommons.org/licenses/by/4.0/ for details)"; 380 credit lines, 304 of them "Anonymous" |
| 53 | https://arxiv.org/abs/2406.18537 ; Crossref 10.1007/978-3-031-73223-2_27 | Abstract: 273 subjects, over 70 h, more than 24 million frames. LNCS pp. 490–508; online 2024-11-08; print 2025 |
| 54 | https://api.github.com/repos/stanfordnmbl/marker-enhancer (+ `/contents/test_data`, `/contents/Data`) | `Apache-2.0`; created 2025-01-12; pushed 2025-04-11. `test_data` sizes 193,399 / 349,197 / 373,593 B; `Data/subjectSplit_curated.npy` 14,913 B |
| 55 | raw.githubusercontent.com/stanfordnmbl/marker-enhancer/main/{README.md, datasets.py, utilities.py, LICENSE, train_lstm_linear.py} | README: 13 public Drive links, "Links to the public datasets are below", no data licence. `datasets.py`: 13 definitions; nSubjects 11+10+12+16+19+145+104+35+10+49+11+49+175 = **646**; `activities` labels confirm the table, including `treadmillwalking` for Datasets 1, 5 and 25. `utilities.py`: 20 keypoints (`getMarkersPoseDetector`) and 43 markers (`getMarkersAugmenter`), exactly as in section 5.2. LICENSE 11,357 B, MD5 equal to the local copy. `np.load(..., allow_pickle=True).item()` at lines 368–382 |
| 56 | Drive folders for Marker Enhancer Dataset0–27 (folder view; 1-byte Range on `infoData.npy`; size text on the `.h5` download interstitial) | All 13 `infoData.npy` byte sizes and all 13 `.h5` sizes identical to section 6.3 (totals ~14.6 MB and ~72.9 GB). All 26 files dated 4/26/23 |
| 57 | https://www.ebi.ac.uk/europepmc/webservices/rest/PMC12198419/fullTextXML (+ Europe PMC search by DOI) | TBME 72(6):2013–2022; PMID 40031222; CC BY 4.0. Methods confirm: 16 datasets; 1176 subjects; >221 h (1433 h with augmentation); "Other" 58% with the quoted activity list; 60 Hz, 1 s windows with 50% overlap; scaling 90/95/105/110%; n = 20 keypoints and n = 43 markers; the "added virtual markers" sentence. Ref. [39] (Myer, ACL) is an "unpublished dataset shared with the authors". The text says "shared code and public data" |
| 58 | https://eutils.ncbi.nlm.nih.gov/entrez/eutils/esummary.fcgi (PubMed 27875132, 35798755, 31704899, 33935233, 27793803, 29281799, 32948450, 33691592, 35307884, 31270327; PMC 6750598) | Marker Enhancer source papers match section 5.2. 33691592 is Gatti 2022, Eur J Sport Sci; PMC6750598 is Koelewijn 2019, PLoS One (both added) |
| 59 | https://zenodo.org/api/records/13788592 | v1.0; `publication_date` 2024-09-19; created 2024-09-24; updated 2026-11-16; `cc-by-4.0`; open; the 14 creators and affiliations of section 1.3. The six files' sizes and MD5s are identical to section 6.4, and the local copies of the five small files match these MD5s |
| 60 | https://zenodo.org/api/records/13788592/files/opencap_data.zip/content (Range) | Range returns 206 with a generic client user agent; a bare "Mozilla/5.0" user agent gets HTTP 403. Central directory 628,309 B: 6,076 entries; 4,338 files (1,446 each of `.osim`, `.trc`, `.mot`); 5,990,562,967 B uncompressed; per-activity counts as in section 5.3 (jump 160, toe_stand 152, the rest 162). `jump.trc` is 278,710–2,763,854 B (median 725,015). P109/119/jump CRC32s equal the local sample |
| 61 | Local samples, checksum-matched to rows 50, 55, 59 and 60 | FSHD/DM:<br>• `participant_info.csv` 162 × 12 with 129 IDs (DM 58, TYP 43, FSHD 28 participants); ranges as in section 7.3.<br>• `feature_key.csv` 34 rows; `video_features.csv` 162 × 36.<br>• `jump.trc` 60 Hz, 138 frames, 63 markers, metres, Y 0.010–1.575 m. `jump.mot` `inDegrees=yes`, 36 columns, includes `knee_angle_*_beta`. Model `LaiUhlrich2022_scaled`, 35 coordinates, 43 markers.<br>• Section 7.4 keypoint-vs-IK check reproduced (r 0.875 / 0.966; 8.1° / 6.2°; peaks 73.0 vs 77.2, 71.4 vs 81.0).<br>AddBiomechanics `.b3d`: header lengths 3,194,239 and 3,561,368 B, with the trial and marker strings as in sections 7.1–7.2.<br>Marker Enhancer test TRCs: session path, 60 Hz, 20 markers, 301 / 581 / 543 frames; peak knee flexion reproduced |
| 62 | https://simtk.org/projects/opencap ; https://simtk.org/frs/?group_id=2385 ; https://simtk.org/frs/download_confirm.php/file/6689/LabValidation_withVideos.zip?group_id=2385 | LabValidation: "10 individuals performing four activities", "electromyography from 10 lower-extremity muscles", "RGB video from 5 cameras". Field Study: "100 individuals performing natural and asymmetric squats" and "RGB videos are not provided with this dataset, due to the more restrictive IRB protocol…". Team: Uhlrich, Falisse, Hicks, Delp. Releases v0.1; 1645 / 2889 / 19051 MB; files dated Oct 06 2022 / Dec 20 2022 / Jul 29 2023; file IDs 6667 / 6688 / 6689. "Apache 2.0 Use Agreement" pop-over text as quoted. `download_confirm.php` returns a 203 B JavaScript redirect to `/account/login.php` |
| 63 | https://simtk.org/account/register.php ; https://simtk.org/ | A registration form; no fee and no "free" wording found, so "free account" was removed |
| 64 | https://journals.plos.org/ploscompbiol/article/file?id=10.1371/journal.pcbi.1011462&type=manuscript (JATS XML) | Confirms every section 5.4/5.5 quote:<br>• participants (age range printed as "[23–25]");<br>• video: 5 × iPhone 12 Pro, 1.5 m / 3 m / ±70°, ±45°, 0°; 720x1280 at 60 Hz;<br>• reference systems: Motion Analysis 100 Hz with 31 + 20 markers; Bertec 2000 Hz; Delsys 2000 Hz; "14 other lower-extremity muscles";<br>• activities: the four natural/modified tasks;<br>• field study: demographics (41 F / 59 M; 29.6 ± 9.2 [18–67] y; 69.2 ± 12.0 kg; 1.74 ± 0.09 m); AUC 0.90, accuracy 85%;<br>• accuracy: MAE 4.5° (1.7–10.3°), 12.3 mm, 6.2% BW, 1.2% BW·ht;<br>• Data Availability and identifiable-video consent sentences; IRB00000351.<br>The "RGB videos are not provided" sentence is **not** in the article (section 4.1 corrected) |
| 65 | https://api.crossref.org/works/ {10.1056/AIoa2401137, 10.1101/2024.09.26.613967, 10.1101/2024.07.13.603382, 10.1371/journal.pcbi.1011462, 10.1371/journal.pone.0295152, 10.1109/TBME.2025.3530848} | NEJM AI 2(9), 2025-08-28, linked to the bioRxiv preprint; PLOS CB 19(10) e1011462 (Uhlrich, Falisse, Kidziński, Muccini, Ko, Chaudhari, Hicks, Delp); PLOS ONE 18(11) e0295152; TBME authors Falisse, Uhlrich, Chaudhari, Hicks, Delp |
| 66 | https://simtk.org/frs/?group_id=603 ; https://researchdata.bath.ac.uk/1341/ ; https://data.mendeley.com/public-api/datasets/fcgm3chfff?version=2 ; https://creativecommons.org/licenses/by/4.0/ | Hamner: "MIT Use Agreement" (Copyright (c) 2013 and 2014, Stanford University); 10 male runners at 2–5 m/s. Bath: "Creative Commons: Attribution 4.0" (schema licence CC BY 4.0); 50 runners on a treadmill; Qualisys 250 Hz; GRF 1000 Hz; Delsys Trigno IMU 519 Hz. Mendeley v2: "CC BY 4.0". CC deed phrases as quoted in section 4.1 |
| 67 | https://nimblephysics.org/docs/working-with-addbiomechanics-data.html ; https://raw.githubusercontent.com/keenon/nimblephysics/master/dart/proto/SubjectOnDisk.proto | Download-etiquette note ("definitely do not download the same file over and over again from our servers in a script"). Units: meters, meters per second, Newton-meters, radians per second. Accelerometer, gyro, EMG and exoskeleton frame fields. Proto returns HTTP 200 |

**Not re-checked on 2026-12-15** (these rest on the 2026-12-14 evidence):
- the crt.sh query and the Wayback CDX record for `spice.fair.stanford.edu`;
- the ECCV figures (Fig. 1, Fig. 2) and the "22 body segments, 37 degrees of freedom" quote;
- the FAIR resources subpages (row 9);
- Drive HEAD sizes of individual `.b3d` files outside the zip directory (row 16);
- the bioRxiv wording.
