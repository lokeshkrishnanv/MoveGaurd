# KIMORE dataset: dossier (`kimore`)

Investigated 2026-12-14 for MoveGuard, following `docs/briefs/ml-dataset-research.md`. Every statement carries a source tag:

- **[primary]**: the authors' official dataset page (archived copies), the paper's abstract and bibliographic metadata, or abstracts of the same group's related papers.
- **[third-party]**: papers or public code by other researchers who downloaded and used the dataset.
- **[inferred]**: my own inference from the sources cited next to it.

Anything that could not be confirmed is marked **Not verified**, with the reason. The paper's full text (IEEE, subscription only) was **not accessed**, so details that only the full text would hold are marked Not verified.

> **Fact-check, 2026-12-14/15.** An independent check re-read the primary sources and the cited third-party code and papers:
> - primary: the archived official page (all captures 2021–2026), the PubMed, Europe PMC, OpenAlex and Semantic Scholar abstracts, and Crossref;
> - third-party: `KiMoRe_wrapper` code, log and issues; the repetition-annotation files; the seven arXiv papers.
>
> Most claims were confirmed, including access status, licence position, counts, exercises, score columns, file formats and the AImageLab correction. Statements changed by the fact-check are marked **[FC]**, with evidence in §12, rows 39–56. The main corrections:
> 1. **Unofficial copies exist.** The original text said none were found. KIMORE-derived skeleton data are redistributed by third parties: on Zenodo (labelled CC-BY-4.0 by a third party), by the Rehab-Pile benchmark, on Kaggle and on GitHub. None comes from the owners, and none carries a licence from them.
> 2. **Faces in the RGB videos are reportedly blurred** "to preserve privacy". The same source describes the videos as low quality, with subjects far from the camera and imperfect lighting [third-party].
> 3. **The RGB videos are reported to run at 25 fps** [third-party], not at the skeleton's ~30 Hz.
> 4. **Smaller fixes:**
>    - attribution of the 0–50 scale quote;
>    - a 71-subject subset used by two benchmark archives;
>    - the squat control-factor list;
>    - the acquisition-date and file-name inferences;
>    - an unverified lead that RGB video may be available only on request.

> **Second fact-check, 2026-12-15 ([FC2]).** A further independent pass re-read the primary sources: the archived official page and its CDX timeline, the lab index captures, the SharePoint link, the Europe PMC abstract, Crossref and PubMed. It also re-ran the third-party checks: `KiMoRe_wrapper` code and log, the Abedi annotation files, nine arXiv papers, Zenodo, GitHub, Rehab-Pile and the Microsoft docs. Access status, licence position, counts, exercises, score columns and the example scores were confirmed again. Statements changed by this pass are marked **[FC2]**, with evidence in §12, rows 57–67. The corrections:
> 1. **A self-described mirror of the dataset itself is on Zenodo.** The earlier text said third parties redistribute only *derived* data. Record 20262128 (published 2026-05-17) calls itself "a mirror copy of the publicly available KIMORE dataset … Re-hosted here for research accessibility". It lists "Capecci, M." as creator, carries a CC-BY-4.0 label and holds five per-exercise zip files (209,744,497 bytes). Nothing in the record shows the owners' permission. **Do not use it.** Other Zenodo records hold synthetic KIMORE-like data and models trained on KIMORE (§6).
> 2. **The file-name description is not attributed to the paper.** In `KiMoRe_wrapper` it is an unattributed code comment. Only the Raw-folder sentence is introduced there as a quote from the paper (§1, §5.6).
> 3. **Smaller fixes:**
>    - the wording "71 subjects, including 40 healthy participants and 31 patients" is the Multiverse paper's; Rehab-Pile words it differently (§5.2);
>    - the last annotated repetition ends at most at 77.46 s, so the range is 12–77 s, not 12–78 s (§5.1);
>    - the survey's wording on PO and CF is now quoted verbatim (§5.4).

**Summary.** KIMORE was published in 2019 by the Università Politecnica delle Marche (UNIVPM, Ancona, Italy). The publishers are the VRAI group in the Department of Information Engineering, working with the Department of Clinical and Experimental Medicine. The dataset contains:
- **Kinect v2 recordings**: RGB video, depth video, and a 25-joint skeleton (3D positions in metres plus orientation quaternions) with timestamps, at about 30 Hz;
- **78 participants**: 44 healthy controls (expert and non-expert) and 34 patients with motor dysfunction (stroke, Parkinson's disease, low back pain);
- **5 low-back-pain rehabilitation exercises**: lifting of the arms, lateral tilt of the trunk, trunk rotation, pelvis rotations and squatting;
- **clinician scores** from a clinical questionnaire, one set per participant and exercise: a total score (TS, 0 to 50 according to third-party papers) together with a "primary outcome" (PO) part and a "control factors" (CF) part. TS = PO + CF in the only example row seen [inferred]. **[FC]** The full scoring rule is **Not verified**;
- MATLAB scripts that compute the physician-defined kinematic features.

**Status for MoveGuard.**
- **Download: currently unavailable.**
  - The official public SharePoint link returns HTTP 404 (2026-12-14).
  - The official page has returned HTTP 403 since at least 6 June 2026.
  - KIMORE disappeared from the lab's dataset index between 9 March and 16 May 2026.
- **Licence: none was ever published.** The owners call it "a free dataset" for benchmarking and ask only for a citation. Commercial use, training models for a product and redistribution are **not granted**; any of them needs written permission from the owners.
- **Unofficial copies exist but must not be used** [FC]. Third parties redistribute derived KIMORE skeleton data on Zenodo, in the Rehab-Pile archive, on Kaggle and on GitHub (§2, §6). **[FC2]** A Zenodo record (20262128, 2026-05-17) also presents itself as "a mirror copy" of the dataset itself. It carries a CC-BY-4.0 label and lists "Capecci, M." as creator. Nothing shows that any of these copies comes from the owners or has their permission. A third party's CC-BY-4.0 label cannot grant rights the owners never granted [inferred], so these copies do not change the access or licence position.
- **Fit with MoveGuard is narrow.**
  - Only the squat (Es5) overlaps MoveGuard's movements.
  - There is no motion-capture reference, so it **cannot validate markerless tracking**.
  - It has no movement-phase or deviation labels.
  - The scores are rehabilitation scores for a whole recording, not for each repetition.
- **No samples were downloaded**: there was no official source to download from and no licence.

> **Correction to the starting hint and to `docs/brief/AI_TRAINING_SPEC.md` §2D.** The URL `https://aimagelab.ing.unimore.it/imagelab/researchActivity.asp?idActivity=13` belongs to AImageLab at the University of Modena and Reggio Emilia (UNIMORE), and it does **not** describe KIMORE.
> - It redirects (301) to `aimagelab-legacy.ing.unimore.it`. There the page is an empty "Research Activity Info" shell: 8,931 bytes, navigation only.
> - AImageLab's dataset index (33 datasets) and research index do not mention KIMORE, rehabilitation or activity 13.
> - The Wayback Machine has no capture of that URL.
>
> KIMORE belongs to **UNIVPM (Ancona)**, and its official page was `https://vrai.dii.univpm.it/content/kimore-dataset`. The spec file must not be edited, so record this correction in `docs/ML_ARCHITECTURE.md` or in the inventory.

---

## 1. Identity

| Field | Value |
|---|---|
| Full name | *The KIMORE Dataset: KInematic Assessment of MOvement and Clinical Scores for Remote Monitoring of Physical REhabilitation* (paper title) [primary] |
| dataset_id | `kimore` |
| Version / dates | **No version number or changelog was found.** The paper was published online on 14 June 2019 and in the July 2019 issue [primary: PubMed, Crossref]. Raw files are named `<Type>DDMMYY_XXXXXX.csv`. **[FC2]** An unattributed comment in third-party code (`KiMoRe_wrapper/matlab/get_file_listing.m`) says that "DDMMYY refers to the acquisition date and XXXXXX are associated numbers for each recording". Whether this wording comes from the paper is **Not verified**. The six digits look like times of day (hhmmss) [inferred]. **[FC]** The third-party code and log show only five recordings (15 file names), with five distinct dates: `271114` (27 Nov 2014), `011214`, `060616`, `070616` and `040716` (4 Jul 2016). So at least some recordings date from Nov 2014 to Jul 2016 [third-party; inferred]. The full acquisition period is **Not verified**. The dataset was listed on the lab's index from at least Feb 2020 to Mar 2026 [primary, archived]. |
| Maintainers / institution | VRAI (Vision, Robotics and Artificial Intelligence), Department of Information Engineering (DII), Università Politecnica delle Marche, Via Brecce Bianche 12, 60131 Ancona, Italy [primary: page footer]. The clinical co-authors are from the Department of Clinical and Experimental Medicine, UNIVPM [primary: Crossref affiliations]. The page gives **no contact address**; it says only "do not hesitate to contact us". |
| Primary citation | Capecci M., Ceravolo M. G., Ferracuti F., Iarlori S., Monteriù A., Romeo L., Verdini F. "The KIMORE Dataset: KInematic Assessment of MOvement and Clinical Scores for Remote Monitoring of Physical REhabilitation." *IEEE Transactions on Neural Systems and Rehabilitation Engineering* **27**(7):1436–1448, July 2019. DOI [10.1109/TNSRE.2019.2923060](https://doi.org/10.1109/TNSRE.2019.2923060). PMID 31217121. IEEE Xplore document 8736767. ISSN 1534-4320 / 1558-0210. |
| Citation requested by the owners | "Please cite our work using the following bib". The page gives a BibTeX entry with key `Kimore2019` and the fields above [primary]. |
| Related papers by the same group | Capecci et al. 2018, *J Biomech* 69:70–80, DOI 10.1016/j.jbiomech.2018.01.008. This is the clinician-questionnaire approach; Liao et al. cite it as the questionnaire's source. <br>Capecci et al. 2018, *J Biomed Inform* 78:1–11 (HSMM scoring). <br>Capecci et al. 2016, IEEE EMBC (Kinect v2 accuracy against a 6-camera stereophotogrammetric system). <br>Capecci et al. 2015, IEEE EMBC. [primary: PubMed abstracts] |

Note: the review by Liao et al. (arXiv 2003.08767) gives the pages as "1433–1448" and expands the name as "KInect-based MOvement Rehabilitation dataset". Both disagree with Crossref and the paper title, so use the Crossref values.

## 2. Authenticity and sources

| Source | URL | Role |
|---|---|---|
| Official dataset page (offline now) | https://vrai.dii.univpm.it/content/kimore-dataset (search engines also index it as https://vrai.dii.univpm.it/node/204704). Archived copy: http://web.archive.org/web/20260218082845id_/https://vrai.dii.univpm.it/content/kimore-dataset | Description, download link, sub-folder advice, citation request. |
| Official download (dead) | https://univpm-my.sharepoint.com/:f:/g/personal/p008099_staff_univpm_it/EiwbKIzk6N9NoJQx4J8aubIBx0o7tIa1XwclWp1NmRkA-w?e=F3jtBk | Shared folder on UNIVPM's Microsoft 365 (SharePoint / OneDrive for Business) tenant. |
| Paper (version of record) | https://doi.org/10.1109/TNSRE.2019.2923060 | Subscription access; the abstract is public. |
| Abstract | PubMed 31217121 (read through NCBI E-utilities) and Europe PMC | The abstract prints the SharePoint URL as footnote 1. |
| Group publication record (archived) | http://web.archive.org/web/20260520011722id_/https://vrai.dii.univpm.it/content/kimore-dataset-kinematic-assessment-movement-and-clinical-scores-remote-monitoring-physical | Lists the paper as a VRAI journal article. |
| Author-deposited copy | IRIS UNIVPM handle 11566/267561, indexed by CORE as output 297904941 | **Not accessed.** IRIS returned 403 (Cloudflare challenge) and the CORE PDF download returned 403. **[FC]** OpenAlex lists two more submitted-version copies, also not accessed: handle 11389/73623 (iris.uniecampus.it, untrusted TLS certificate) and handle 11393/301719 (u-pad.unimc.it, 403). |

How authenticity was established:
1. **Paper to download link.** The abstract in PubMed and Europe PMC prints the SharePoint URL as footnote 1. That is the same URL the VRAI page linked to in every archived capture from 2021-09-25 to 2026-02-18.
2. **Institution.**
   - Crossref lists all seven authors at UNIVPM: Department of Information Engineering, or Department of Clinical and Experimental Medicine.
   - The page was served from UNIVPM's DII web server (`vrai.dii.univpm.it` is a DNS alias of `drupal2.dii.univpm.it`).
   - The share is on UNIVPM's own tenant (`univpm-my.sharepoint.com`).
3. **Page to paper.** The page repeats the abstract text, and its BibTeX matches Crossref: volume 27, issue 7, pages 1436–1448, same DOI.
4. **Independent corroboration.**
   - Third-party papers from 2020–2025 describe the same 78-subject, 5-exercise structure: the Liao et al. review, two papers by Abedi et al. (2023), Tele-EvalNet (2021), Nguyen et al. (2024), D-STGCNT (2024) and an action-quality-assessment survey (2025). **[FC]** Of these, Abedi et al., Tele-EvalNet and D-STGCNT report experiments on the data. The review and the survey only describe it.
   - A third-party code repository from 2019 (`KiMoRe_wrapper`) parsed the downloaded files and logged 78 subject folders.
5. **Unofficial copies [FC].** The original text said no copy existed on Zenodo, Kaggle, figshare or Hugging Face. **That is wrong.** Third parties redistribute derived KIMORE data and, **[FC2]** in one case, what is presented as the dataset itself:
   - **[FC2] Zenodo, the dataset itself:** record 20262128, published 2026-05-17. It describes itself as "a mirror copy of the publicly available KIMORE dataset, originally hosted at the UNIVPM VRAI Lab … Re-hosted here for research accessibility". It lists "Capecci, M." as creator, is labelled CC-BY-4.0 and holds five per-exercise zip files. The uploader is not identified.
   - **[FC2] Zenodo, synthetic data and models:** records 20671628, 23484869 and 23460079 (2026) hold synthetic KIMORE-like data and models trained on KIMORE, labelled CC-BY-NC-4.0 by their uploaders.
   - **Zenodo, derived series:** five records, `KIMORE-LA-C`, `-LT-C`, `-TR-C`, `-PR-C` and `-Sq-C`. They were published 2026-02-06 by "TSML Archive Maintainers" for the "Multiverse" time-series archive and are labelled CC-BY-4.0.
   - **Rehab-Pile / AHSOKA benchmark:** processed KIMORE skeleton sequences served from a researcher's website.
   - **Kaggle:** a dataset named `ex_kimore_dataset_full`.
   - **GitHub:** a derived frame-level CSV, plus pointers to Google Drive copies.

   No copy was found on Hugging Face or figshare. Details are in §6. **[FC2]** Nothing shows that any of these copies comes from the owners, and none carries a licence from them. **Do not use them.**

**Conclusion:** the dataset is authentic. The only official distribution point that could be verified was the UNIVPM SharePoint folder linked from the VRAI page, and it is currently offline. **[FC]** A possible second official route is unverified; see the lead in §3.

## 3. Access

**Access type: unavailable at present.** From 2019 to February 2026 it was a direct public download with no registration.

**Timeline**

| Date | Observation | Source |
|---|---|---|
| 2019-06-14 | Paper published online, with the SharePoint link in the abstract | PubMed / Europe PMC [primary] |
| 2020-02-21 to 2026-03-09 | The VRAI dataset index lists "KIMORE dataset", linking to `/content/kimore-dataset` | Wayback captures checked from 2020, 2021, 2023, 2025 and 2026 [primary, archived] |
| 2021-09-25 to 2026-02-18 | The KIMORE page returns HTTP 200 with the same SharePoint link and no licence text | Wayback captures checked from 2021, 2022, 2023, 2024, 2025 and Feb 2026 |
| 2026-05-16 | The VRAI dataset index no longer lists KIMORE | Wayback capture |
| 2026-06-06 and 2026-09-18 | The KIMORE page returns HTTP 403: "You don't have permission to access /content/kimore-dataset on this server." | Wayback CDX and capture |
| 2026-12-14/15 | `vrai.dii.univpm.it` resolves to 193.205.129.54 (alias of `drupal2.dii.univpm.it`). HTTPS is refused (WebFetch: `ECONNREFUSED`) or times out (curl), and HTTP times out. **[FC]** `www.univpm.it` also timed out from this network, so the time-outs may partly be a local network effect. The 403 captures above do not depend on this network. | This investigation and fact-check |
| 2026-12-14 | SharePoint link: HEAD returns 404; GET returns 404 with the body `404 FILE NOT FOUND` | This investigation |

**Historical procedure** (from the archived page) [primary]:
1. Open the page. It says: "The KIMORE dataset can be downloaded here." The link leads to the SharePoint folder.
2. If the full download fails: "If you are incurring in a problem to donwload the overall dataset we suggest that you should download separately each of the four sub-folder (i.e., Expert and NotExpert within the CG folder and BackPain, Parkinson, Stroke within the GPP). For any further assistance/clarification, do not hesitate to contact us."

The text says "four" sub-folders but names five. There was no registration, request form or agreement.

**Unverified lead: RGB video on request [FC].**
- **The lead.** Web-search summaries (2026-12-15) attributed some wording to the IEEE Xplore listing of the paper; exact-phrase searches also matched the CORE copy of the author's manuscript. The wording says that depth and skeleton data download from a Google Drive folder, and that "for the RGB data, interested researchers can contact Prof. Marianna Capecci and Prof. Luca Romeo".
- **Why it could not be checked.** Neither source could be opened: IEEE Xplore was not fetched in this session, and the CORE PDF returned 403.
- **What the readable sources say.** Every primary source that could be read shows only the SharePoint link, with no restriction on RGB: the abstract in PubMed, Europe PMC, OpenAlex and Semantic Scholar, and every VRAI page capture from 2021 to 2026.
- **A possible confusion.** A third-party repository (`bruceyo/EGCN`) links its own segmented KIMORE skeleton data on Google Drive, which may have been conflated with the paper.
- **[FC2] Re-check, 2026-12-15.**
  - IEEE Xplore's document page returned HTTP 202 with a bot-challenge page and no content. It was not pursued further.
  - Two more web searches found no source for the wording.
  - The Zenodo mirror's file names (`Kimore exN-20260118T…Z-1-001.zip`) follow the pattern of Google Drive folder downloads. This suggests that someone downloaded per-exercise folders from a Google Drive location on 2026-01-18 [inferred]. Whose Drive it was is unknown, so this does not confirm the lead.
- **Status: Not verified.** Ask the owners (§11).

**What to do now**
1. Do not obtain KIMORE from third parties. **[FC]** Unofficial derived copies do exist (§2, §6), but none carries a licence from the owners. **[FC2]** This includes the Zenodo record that presents itself as a mirror of the full dataset (§6).
2. Write to the UNIVPM authors (VRAI group, Department of Information Engineering). Ask whether KIMORE was withdrawn or moved, whether it can still be obtained, and under what written terms (see §11).
   - The page gives no contact address.
   - The 2019 paper's corresponding author is **Not verified**, because the full text was not accessed.
   - The authors' institutional contact details appear in the PubMed records of the group's related papers.
3. Stop there until there is a written reply, and record the outcome in the inventory.

Whether the withdrawal was deliberate (for example a consent or GDPR review) or only a hosting change is **Not verified**; ask the owners.

## 4. Licence and permitted use

**Licence: none published.**
- The official page states no licence or terms of use. This was checked in captures from 2021 to 2026.
- The abstract states none either.
- The article itself is under IEEE's standard copyright (Crossref licence URL `https://ieeexplore.ieee.org/Xplorehelp/downloads/license-information/IEEE.html`; Europe PMC records it as not open access). That covers the article, not the data.

What the owners did state [primary]:
- "This paper proposes a free dataset, available at the following link" (abstract).
- "The dataset presented is intended to be used as a benchmark for human movement assessment in a rehabilitation scenario in order to test the effectiveness and the reliability of different computational approaches." (abstract and page)
- "Please cite our work using the following bib" (page).

| Use | Status | Basis |
|---|---|---|
| Research use (benchmarking computational methods) | Implied by the owners' stated purpose, but **not formally licensed** | "free dataset"; "intended to be used as a benchmark … to test … different computational approaches" |
| Attribution | **Required**: cite the paper | Citation request on the page |
| Commercial use | **Unclear, not granted.** Treat it as not permitted without written permission. | No licence; "free" describes the price, not usage rights |
| Training models for a commercial product | **Unclear, not granted** | Same |
| Redistribution of raw or derived data (for example extracted landmarks, features, trained weights) | **Unclear, not granted.** Do not redistribute. | No licence. Under copyright and EU database rights, rights are reserved by default. |
| Third-party wording such as "free and open-source" (Tele-EvalNet, arXiv 2112.03168) | **Not authoritative** | It is a third party's description, not a licence |
| **[FC]** CC-BY-4.0 label on the Zenodo `KIMORE-*-C` records ("TSML Archive Maintainers", 2026) | **Not authoritative** | It was applied by a third party that re-packaged the data. No permission from the owners is recorded, and a redistributor cannot license rights it does not hold [inferred]. |
| **[FC2]** CC-BY-4.0 label on the Zenodo mirror 20262128 (2026-05-17), which lists "Capecci, M." as creator | **Not authoritative** | The record describes itself as a re-hosted "mirror copy". No permission from the owners is recorded, and the owners never published a licence. Naming the first author as creator does not show that she uploaded the record or chose its licence [inferred]. |

**Personal and health data.**
- KIMORE contains RGB and depth video of patients with stroke, Parkinson's disease and low back pain, and of healthy volunteers.
- **[FC]** Abedi et al. report "blurred faces in the dataset to preserve privacy" [third-party, arXiv 2304.09735]. Bodies, clothing and surroundings remain visible. Blurring does not necessarily anonymise video, so whether individuals can be identified is **Not verified**. Whether every video is blurred is also **Not verified**.
- Each subject's diagnosis group, age and gender are recorded in a metadata spreadsheet [third-party]. Video linked to a diagnosis group is health data.
- Health data are a special category under the GDPR.
- What the participants consented to is **Not verified**: public release, secondary use or commercial use. Even with a licence, MoveGuard must confirm that the consent covers product development.

**Third-party material.**
- The `KiMoRe_wrapper` code is MIT-licensed (2019, Petteri Teikari). Its `matlab/matlab_original/` folder, however, appears to copy the dataset's own scripts: they have Italian comments and `addpath('../Raw')`. The MIT label does **not** give rights to those scripts.
- The repetition annotations in `abediai/repetition-segmentation` have **no licence** (GitHub API `license: null`), so their authors keep all rights.

Points to clarify with the owners are listed in §11.

## 5. Contents

### 5.1 Modalities, capture system and rates

| Modality | Details | Source |
|---|---|---|
| RGB video | Recorded by the RGB-D sensor. The Kinect v2 colour camera's native size is 1920×1080. **[FC]** Abedi et al.'s annotation readme states "Frame rate of each video sample is 25" [third-party]. Abedi et al. describe "low quality of videos", "high distance of the subjects to the camera", "imperfect lighting conditions" and "blurred faces in the dataset to preserve privacy" [third-party]. KIMORE's container, resolution and encoding are **Not verified**; the 25 fps figure is not verified by inspection. | [primary] page; Microsoft docs; [third-party] arXiv 2304.09735 and the annotation readme |
| Depth video | Kinect v2 depth images are natively 512×424. KIMORE's format is **Not verified**. | [primary] page; Microsoft docs |
| Skeleton joint positions | CSV `JointPosition<DDMMYY_XXXXXX>.csv` (**[FC]** six-digit recording number, see §1). 25 joints × 4 columns = 100 columns: camera-space X, Y, Z in metres plus a tracking state. | [third-party] KiMoRe_wrapper code; original scripts |
| Joint orientations | CSV `JointOrientation<…>.csv`. 25 joints × quaternion (x, y, z, w) = 100 columns. Seven leaf joints are always zero. | [third-party] code and issue #1 (includes the authors' explanation) |
| Timestamps | CSV `TimeStamp<…>.csv`, one column of Kinect relative time in 100 ns ticks. Consecutive frames differ by about 330,000 ticks (33 ms), i.e. 30 fps. | [third-party] code |
| Clinical scores | `ClinicalAssessment_<ID>.xlsx`: TS, PO and CF for each exercise | [third-party] code |
| Subject metadata | `SuppInfo_<ID>.xlsx`: Subject ID, Group, Age, Gender | [third-party] code |
| Features | "a set of features, specifically defined by the physicians" [primary]. They are distributed as MATLAB scripts for each exercise: preprocessing, feature extraction, and a 3rd-order Butterworth low-pass filter (1 Hz cut-off at 30 Hz, `filtfilt`). Whether precomputed feature values are also included is **Not verified**. | [primary] page; [third-party] copy of the scripts |
| Stereophotogrammetric (marker mocap) data | **Not part of the described contents.** The features were "validated with respect to a stereophotogrammetric system" in separate work: an EMBC 2016 study against a system "characterized by 6 infrared cameras". | [primary] KIMORE and EMBC 2016 abstracts |
| Force plates, IMU, OpenSim kinematics | None | — |

**Capture system.**
- The official wording is only "a RGB-D sensor".
- The sensor was Microsoft **Kinect v2**, according to the group's related abstracts and third-party papers. The 25-joint layout is Kinect v2's.

**Camera placement.**
- Sensor height, distance and tilt are **Not verified**.
- The original feature scripts compute lateral trunk tilt in the camera X–Y plane and knee and arm angles in the Y–Z plane. This implies that participants **face the sensor (frontal view)** [inferred].
- **[FC]** This is consistent with Abedi et al.'s annotation readme. It labels sub-repetitions of Es2 and Es3 by the "direction of subject movement from the front camera perspective" [third-party]. It is still not confirmed by the owners.

**Recording length.**
- Third-party repetition annotations put the end of the last repetition at a median of 26 s per recording. **[FC2]** The range is 12–77 s (11.96–77.46 s), not 12–78 s [third-party; see §5.3].
- An action-quality-assessment survey (arXiv 2502.02817) gives contradictory average durations: 29.9 s in its text and 4.1 s in its table.

### 5.2 Participants

| Group (folder) | n | Source |
|---|---|---|
| Healthy controls (`CG`) | **44** | [primary] |
| ├ Expert (`CG/Expert`, IDs `E_ID1`–`E_ID17`) | 17 subject folders | [third-party] KiMoRe_wrapper log |
| └ Non-expert (`CG/NotExpert`, IDs `NE_ID1`–`NE_ID27`) | 27 subject folders | [third-party] same |
| Motor dysfunction (`GPP`) | **34** | [primary] |
| ├ Stroke (`GPP/Stroke`, `S_ID1`–`S_ID10`) | 10 | [third-party] log; Tele-EvalNet table |
| ├ Parkinson's disease (`GPP/Parkinson`, `P_ID1`–`P_ID16`) | 16 | [third-party] same |
| └ Low back pain (`GPP/BackPain`, `B_ID1`–`B_ID8`) | 8 | [third-party] same. Tele-EvalNet says "due to Spondylosis". |
| **Total** | **78** | [primary] |

Discrepancies and gaps:
- **Expert / non-expert split.** D-STGCNT (arXiv 2401.06150) says the control group has "12 being physiotherapists and experts in rehabilitation and 32 being non-expert". That conflicts with the 17 / 27 folder counts. **Not resolved.**
- **[FC] A 71-subject subset.** Two benchmark archives describe KIMORE with 71 subjects (40 healthy, 31 patients). **[FC2]** Their wordings differ:
  - the Multiverse archive (arXiv 2603.20352): "71 subjects, including 40 healthy participants and 31 patients", with 64 + 7 = 71 series per exercise;
  - Rehab-Pile (arXiv 2507.21018): it "comprises 71 patients, including 40 healthy patients and 31 unhealthy subjects (patients)".

  This is probably the subset they kept [inferred]. Neither paper explains which seven subjects were dropped.
- **Sex.** Tele-EvalNet gives the healthy group as "44 (29-M, 15-W)". Its Parkinson's row, "16 (15-M,19-W)", is internally inconsistent. **Not verified.**
- **Age.** Each subject's age and gender are stored in `SuppInfo_<ID>.xlsx`; the example row in third-party code is `E_ID1 | E | 50 | F`. Group-level age statistics are **Not verified**: the paper was not accessed, and figures seen in search-engine summaries could not be traced to any source.
- **Inclusion and exclusion criteria, clinical severity measures, ethics approval and consent wording:** **Not verified**.
- **Patient group description.** "Motor dysfunctions" [primary] or "chronic motor disabilities" (Liao et al.) [third-party].
- **Site.** A single centre in Ancona, Italy [inferred from the affiliations].
- The "GPP" folder is described by D-STGCNT as the "pain/postural disorder" group [third-party].

### 5.3 Exercises and recordings

The five exercises are "specific for low back pain and accurately selected by physicians" [primary]. The names below come from third-party code and papers, which agree with each other. The primary-outcome computations come from the original scripts [third-party copy].

| Folder | Exercise | Primary-outcome computation in the original script |
|---|---|---|
| `Es1` | Lifting of the arms | Arm elevation: `atan2` of SpineShoulder–Elbow in camera Z–Y |
| `Es2` | Lateral tilt of the trunk with the arms in extension | Trunk lateral angle: Shoulder–Hip in camera X–Y |
| `Es3` | Trunk rotation | Horizontal elbow separation, `\|X(ElbowLeft) − X(ElbowRight)\|` |
| `Es4` | Pelvis rotations on the transverse plane | SpineBase displacement in X and Z about its mean |
| `Es5` | Squatting | Left and right knee angle from Hip–Knee–Ankle in camera Y–Z, with per-repetition peak detection |

The control-factor features in the scripts include:
- elbow and knee angles, and the "angle C" between SpineBase and each hip;
- trunk area (Heron's formula on shoulder and hip triangles);
- distance between the hands and distance between the ankles;
- shoulder-girdle and pelvic-segment tilt, arm height and axilla angle;
- constancy of segment lengths;
- repetition regularity (interval between peaks).

For the squat specifically, the control factors are:
- shoulder-girdle stability on the X and Z axes;
- a fixed hand–shoulder distance;
- ankle distance;
- trunk area;
- hip and shoulder width;
- **[FC]** the distance between the hands (section "LINK MANI" in `feat_extract_Ex5.m`; omitted from the original list);
- the knee height difference;
- regularity.

**Recording counts**
- There is one folder per participant and exercise, normally holding one recording with multiple repetitions. That gives at most 78 × 5 = **390 recordings**, called "sessions" below.
- **Skeleton data.** A third-party parse of a 2019 download found no Raw files in 7 sessions: `E_ID8/Es2`, `NE_ID11/Es3`, `NE_ID11/Es5`, `NE_ID24/Es2`, `B_ID8/Es4`, `P_ID7/Es5` and `S_ID5/Es3`. That leaves **383 sessions with skeleton data** [third-party].
- **RGB video.** Abedi et al. used **353 RGB video samples**: 72, 66, 68, 72 and 75 for Es1–Es5. They call this "the total 353 samples in the dataset" [third-party]. The reason for the gap between 383 and 353 is **Not verified**.
  - **[FC]** Their mapping file (`video_person_exercise_mapping.csv`) lists 37 sessions without annotated video: 6, 12, 10, 6 and 3 for Es1–Es5.
  - These are not the same as the sessions without skeleton data. `NE_ID24/Es2` and `P_ID7/Es5` have video, although the 2019 wrapper parse found no Raw CSVs there.
  - So the video and skeleton gaps do not nest [third-party; inferred].
- **Repetitions.** KIMORE provides no repetition labels. Third-party annotations (Abedi et al., 353 videos, 2,074 repetition rows) give the figures below. The CSV labels exercises `Exercise_0`–`Exercise_4`. **[FC]** The annotators' readme confirms that these are Es1–Es5 in order: "Exercises are zero-indexed (0,4) while Kimore dataset Exercises were one-indexed (1-5)". The times were annotated on the RGB videos.

  | Exercise | Median repetitions per video | Median repetition duration |
  |---|---|---|
  | Es1 | 6 | 4.2 s |
  | Es2 | 5 | 5.8 s |
  | Es3 | 5 | 5.6 s |
  | Es4 | 10 | 2.8 s |
  | Es5 (squat) | 5 (range 3–7) | 3.2 s |

  Across all exercises the range is 2–16 repetitions per video. The paper by Abedi et al. states a mean of 4.70 (SD 2.21) repetitions per sample, but the published CSV gives a mean of 5.9. This discrepancy is unresolved.
- Some session folders hold 2–4 takes of the same exercise, and some CSVs contain several stacked blocks (201 or 301 columns) [third-party].
- The prescribed protocol (number of repetitions, instructions, pace) is **Not verified**.

### 5.4 Annotations and scores (the original annotation system)

**What.** Each subject and exercise has a `ClinicalAssessment_<ID>.xlsx` file with one row and 16 columns [third-party: KiMoRe_wrapper `parse_clin_assment`]:
- `Subject ID`;
- `clinical TS Ex#1` … `clinical TS Ex#5`;
- `clinical PO Ex#1` … `clinical PO Ex#5`;
- `clinical CF Ex#1` … `clinical CF Ex#5`.

Example row reproduced in the code, for `E_ID1`:

| | Ex1 | Ex2 | Ex3 | Ex4 | Ex5 |
|---|---|---|---|---|---|
| TS | 48.33 | 45 | 48.33 | 50 | 48.33 |
| PO | 14.67 | 13.67 | 15 | 15 | 15 |
| CF | 33.67 | 31.33 | 33.33 | 35 | 33.33 |

**Meaning.**
- TS is the total clinical score, PO the "primary outcome" and CF the "control factors". These names come from the column labels and from the section headers in the original scripts ("PRIMARY OUTCOME" and "Control factor").
- In the example, **TS = PO + CF** for every exercise.

**Scale.**
- **TS is 0–50** according to several third-party papers. **[FC]** The quote was originally attributed to two papers but is only Tele-EvalNet's. The papers' own wordings:
  - Tele-EvalNet: performance is "evaluated on a scale of [0, 50] by clinicians";
  - Abedi, Malmirian and Khan: "annotated by clinical experts in terms of exercise quality as a number in the range of 0 to 50";
  - D-STGCNT: "Range of Quality Scores … 0-50".
- The ranges of PO and CF are **Not verified**. The example's maxima (PO 15, CF 35) suggest PO is 0–15 and CF is 0–35 [inferred].
- **[FC2]** An action-quality-assessment survey (arXiv 2502.02817) says the dataset "was annotated with scores, including POS and CFS, with values in the range 0 to 50 for each action". If this means PO and CF each range over 0–50, it contradicts TS = PO + CF ≤ 50.
- **[FC]** Rehab-Pile (arXiv 2507.21018) and the Multiverse archive (arXiv 2603.20352) describe "an expert-assigned score between 0 and 100". Rehab-Pile's own squat metadata gives `score_range` [6.66667, 100.0]. That is consistent with TS values in thirds multiplied by 2, i.e. a rescaled TS [inferred], rather than a different original scale.

**Who scored, and how.**
- "The dataset also contains an evaluation of the same performance provided by the clinicians, through a clinical questionnaire" [primary].
- The group's earlier study compared algorithm scores "with respect to blinded judgment provided by clinicians through filling a specific questionnaire" [primary-related: abstract of J Biomech 2018].
- Number of raters: Nguyen et al. (2024) list KIMORE as having "3 Med" annotators [third-party]. Scores move in steps of one third (48.33, 14.67), which fits averaging over three raters [inferred].
- **Not verified:** the raters' professions, whether they scored live or from video, the questionnaire items, how PO and CF are aggregated, and inter-rater reliability.

**Granularity.** One set of scores per exercise recording. There are **no scores for each repetition or each frame**.

**Missing labels.**
- No movement-phase labels.
- No repetition boundaries.
- No labels for individual deviations.
- No time-localised errors. Nguyen et al.: "Kimore does not yet provide with the temporal information of errors".

**Group labels.** `CG-E`, `CG-NE`, `GPP-S`, `GPP-P` and `GPP-B`. These encode diagnosis or expertise, not movement quality. The codes are not written consistently inside the files: `CG_E` sometimes appears as `E`, and so on [third-party].

**Labels made by others.** These are not official KIMORE labels:
- the repetition start and end times by Abedi et al. (manual, Aegisub, checked by two co-authors, no licence);
- the "2-level categorical label" derived from the scores by EGCN++ (reported in arXiv 2502.02817);
- **[FC]** Rehab-Pile's binary labels: score ≤ 50 is "incorrect" and > 50 is "correct", on its rescaled 0–100 scale (arXiv 2507.21018);
- **[FC]** automated per-repetition "pseudo-labels" in `YattaHab/KiMoRe_standardized_datasets`: z-scores against the expert group, no licence.

### 5.5 Coordinate system, units and joint definitions

**Kinect v2 camera space** [primary: Microsoft docs]:
- "The origin (x=0, y=0, z=0) is located at the center of the IR sensor on Kinect";
- "X grows to the sensor's left";
- "Y grows up (note that this direction is based on the sensor's tilt)";
- "Z grows out in the direction the sensor is facing";
- "1 unit = 1 meter";
- it is a right-handed system.

Skeletal tracking stores its results in camera space. Bodies are "oriented as if the player were looking into a mirror", so the Left/Right joint names refer to the person's own side.

**Tracking-state column.** 2 means tracked and 1 means inferred [third-party reading]. **[FC]** This matches the Kinect SDK's `TrackingState` enumeration: NotTracked = 0, Inferred = 1, Tracked = 2 [primary: Microsoft docs, §12 row 54]. Microsoft notes that inferred joints have more spike noise.

**Joint column order.** Columns `4j+1 … 4j+4` hold joint `j`, using the Kinect JointType values 0–24 (the original scripts' index table matches Microsoft's enumeration) [third-party; primary]:

| j | Joint | j | Joint | j | Joint |
|---|---|---|---|---|---|
| 0 | SpineBase | 9 | ElbowRight | 18 | AnkleRight |
| 1 | SpineMid | 10 | WristRight | 19 | FootRight |
| 2 | Neck | 11 | HandRight | 20 | SpineShoulder |
| 3 | Head | 12 | HipLeft | 21 | HandTipLeft |
| 4 | ShoulderLeft | 13 | KneeLeft | 22 | ThumbLeft |
| 5 | ElbowLeft | 14 | AnkleLeft | 23 | HandTipRight |
| 6 | WristLeft | 15 | FootLeft | 24 | ThumbRight |
| 7 | HandLeft | 16 | HipRight | | |
| 8 | ShoulderRight | 17 | KneeRight | | |

**Orientations.** Seven joints always have zero quaternions: Head, FootLeft, FootRight, HandTipLeft, ThumbLeft, HandTipRight and ThumbRight. The authors' explanation, quoted in KiMoRe_wrapper issue #1: "They are the last joint of the kinematic chain and they are close to the parent's joint. Thus it is normal that the related quatermion/angle is zero."

**No 2D image coordinates.** The CSVs hold 100 columns (25 × 4), with no colour-space or depth-space joint positions [third-party]. Camera intrinsics are not documented (**Not verified**).

**Raw data.** The data are raw, unfiltered Kinect output [third-party].

### 5.6 File formats and folder structure (described by third parties; not inspected)

```
KiMoRe/                     (root folder name used by third-party code)
  CG/
    Expert/      E_ID1 … E_ID17/
    NotExpert/   NE_ID1 … NE_ID27/
  GPP/
    BackPain/    B_ID1 … B_ID8/
    Parkinson/   P_ID1 … P_ID16/
    Stroke/      S_ID1 … S_ID10/
      <subject>/Es1 … Es5/
        Label/   ClinicalAssessment_<ID>.xlsx, SuppInfo_<ID>.xlsx
        Raw/     JointPosition<DDMMYY_XXXXXX>.csv, JointOrientation<…>.csv, TimeStamp<…>.csv
                 [FC] RGB and depth videos: location Not verified (see the notes below). The wrapper only
                 has empty placeholder branches for file names containing "RGB" / "depth".
        Script/  main_ExN.m, preproc_ExN.m, feat_extract_ExN.m, filtering.m  (MATLAB)
```

Sources:
- the official page, for the `CG` and `GPP` sub-folders;
- `KiMoRe_wrapper/matlab/get_file_listing.m`, its issue thread and its log, for the rest.

Notes:
- **[FC2]** The file name convention is described in an **unattributed** comment in the third-party code: "(TimeStampDDMMYY XXXXXX), where DDMMYY refers to the acquisition date and XXXXXX are associated numbers for each recording". The code does not say where this wording comes from. Only the next quotation is introduced as coming from the paper ("% KiMoRe paper:").
- The same code quotes the paper: "the Raw folder includes raw data acquired directly from the Kinect v2 sensor that are related to the RGB video, depth video, the joint positions and orientations, and the time stamp with the acquisition times."
- Whether the videos sit inside each `Raw` folder or were distributed separately is **Not verified**: the wrapper expected exactly three CSV files per `Raw` folder. **[FC]** Its log shows no "more than 3 files" warning. However, it was produced after the author manually removed extra takes, so it does not settle the question.
- **CSV quirks:** blank rows at the start of files; an occasional extra trailing column (101 columns instead of 100, or 2 instead of 1 for timestamps) [third-party].

### 5.7 Known data problems (third-party, from a 2019 download)

- **7 sessions with no Raw files**, listed in §5.3.
- **4 sessions with stacked blocks**: `E_ID8/Es1` (201 columns), `P_ID3/Es1` (301), `P_ID5/Es1` (201) and `S_ID6/Es5` (201). The timestamp files in these sessions have 3–4 columns.
- **Several folders hold 2–4 takes** of the same exercise; the wrapper's author kept the longest.
- **Undocumented "Exercise 6" folders** in some subjects.
- **An empty `Prova` folder** ("test" in Italian) in one subject. Different comments in the same thread give the subject as `NE_ID5` and as `E_ID5`.
- **Inconsistent group codes** inside the files.
- **Seven orientation joints are always zero** (expected; see §5.5).

Whether a later release fixed any of these is **Not verified**.

### 5.8 Total size

**Not verified.**
- The page published no file listing, sizes or checksums.
- The SharePoint folder now returns 404, so per-file HEAD requests were impossible.
- The page's advice to download sub-folders separately suggests a large download [inferred].
- **[FC2]** The third-party Zenodo mirror (§6) totals 209,744,497 bytes in five per-exercise zip files. Its contents and completeness were not inspected, so it does not establish the official size.

## 6. Download inventory

| Item | Official location | Size | Checksum | Status on 2026-12-14 |
|---|---|---|---|---|
| Whole dataset (folder share) | SharePoint link in §2 | Not verified | None published | **HTTP 404** for both HEAD and GET |
| Sub-folders `CG/Expert`, `CG/NotExpert`, `GPP/BackPain`, `GPP/Parkinson`, `GPP/Stroke` | Inside the share | Not verified | None published | Unavailable |

No official mirror was found.

**[FC] Unofficial copies of derived KIMORE data.** The original text said no unofficial mirror existed; that was wrong. **[FC2]** One Zenodo record presents itself as a mirror of the dataset itself (first row below).
- **[FC2]** Nothing shows that any of these copies comes from the owners or has their permission, and none was downloaded.
- They are listed so that nobody mistakes them for an authorised source. **Do not use them.**
- All were checked through metadata, directory listings or READMEs only.

| Copy | Location | What it holds (as described by its publisher) | Size | Licence shown | Evidence |
|---|---|---|---|---|---|
| **[FC2]** Self-described mirror of the dataset | Zenodo record 20262128 (DOI 10.5281/zenodo.20262128), titled "IMORE Dataset – KInematic Assessment of MOvement and Clinical Scores for Remote Monitoring of Physical REhabilitation" (sic). Published 2026-05-17. Creator field "Capecci, M." (no affiliation); uploader not identified. | "a mirror copy of the publicly available KIMORE dataset, originally hosted at the UNIVPM VRAI Lab … Re-hosted here for research accessibility". Five zips, `Kimore ex1` … `Kimore ex5`, with `-20260118T…Z-1-001` suffixes (the pattern of Google Drive folder downloads [inferred]). Contents **not inspected**: Zenodo's file-listing API returned 403. | 39,165,851 (ex1) + 44,128,953 (ex2) + 47,968,446 (ex3) + 47,373,872 (ex4) + 31,107,375 (ex5) = 209,744,497 bytes. MD5 per file in §12 row 59. | CC-BY-4.0, applied by the uploader; no permission from the owners shown; not authoritative | §12 row 59 |
| **[FC2]** Synthetic data and trained models | Zenodo 20671628 ("RehabMotion", 2026-06-12), 23484869 (ISBI, 2026-10-19), 23460079 ("FG", 2026-10-19) | Synthetic KIMORE-like motion data and models trained on KIMORE, for example `synthetic_kimore.zip`, `kimore_generator.ckpt` and `rehabmotion-motiongpt3-kimore-finetuned.zip`. Not KIMORE recordings. | e.g. `synthetic_kimore.zip` 487,427,446 bytes | CC-BY-NC-4.0, applied by the uploaders | §12 row 60 |
| TSML "Multiverse" archive | Zenodo records 18510879 (`KIMORE-LA-C`), 18510884 (`-LT-C`), 18510893 (`-TR-C`), 18510887 (`-PR-C`), 18510889 (`-Sq-C`); published 2026-02-06 by "TSML Archive Maintainers" | `.ts` train/test files derived from Rehab-Pile: 64 + 7 series per exercise, 54 channels (18 joints × 3), binary labels | `-Sq-C`: 37,938,314 + 4,135,256 bytes. Each of the other four: 54.6–63.9 MB in total. | CC-BY-4.0, applied by the third party; not authoritative | §12 rows 40–41 |
| Rehab-Pile / "AHSOKA" archive (Ismail-Fawaz, Devanne et al.) | `https://maxime-devanne.com/datasets/RehabPile/KIMORE_reg/` and `…/KIMORE_clf_bn/`, fetched by `get_datasets.sh` in GitHub `MSD-IRIMAS/DeepRehabPile` (code GPL-3.0) | Per-exercise folders (LA, LT, PR, Sq, TR) with 5 folds each. 18 joints × 3D, resampled to the mean length (squat: 557 frames). Scores rescaled to 0–100 and binary labels. | Not verified (listings show no file sizes at folder level) | None found for KIMORE | §12 row 42 |
| Kaggle `ex_kimore_dataset_full` (user `cpm121`) | `https://www.kaggle.com/datasets/cpm121/ex-kimore-dataset-full` | **Not verified**: the page exists (HTTP 200), but its contents need JavaScript | Not verified | Not verified | §12 row 43 |
| GitHub `YattaHab/KiMoRe_standardized_datasets` (created 2026-09-07) | GitHub | `kimore_frames_standardized.csv` (88,907,289 bytes): derived joint angles for 78 subjects. Also scores, derived per-repetition labels, and a file pointing to a Google Drive folder described as the "kimore original dataset" (not opened). | ~89 MB | None | §12 row 44 |
| GitHub `bruceyo/EGCN` README | Google Drive and Baidu links | "segmented skeleton data" of KIMORE (links not opened) | Not verified | Code BSD-2-Clause; no data licence | §12 row 45 |

The following are related third-party material, **not KIMORE files**:
- `Kimore Segmentation Annotations/kimore_annotations_all_exercises.csv`: 86,978 bytes, GitHub, no licence. It was read only to describe it and is kept outside the project.
- The `KiMoRe_wrapper` repository (MIT-licensed code).

## 7. Sample inspection

**No samples were downloaded.**
1. The only official source returns 404.
2. No licence confirms permission for research and development use, which the brief requires before downloading samples.

No unofficial copies were downloaded or inspected. **[FC]** The fact-check identified several from their metadata only (§6). Everything about file formats in §5 comes from third-party code, logs and papers, **not from our own inspection**.

A future inspection, if access is granted, must confirm:
- the CSV column count and order;
- the tracking-state values (0, 1, 2);
- the timestamp unit;
- the RGB and depth container, resolution, frame rate and synchronisation with the skeleton. **[FC]** 25 fps is reported for RGB by a third party;
- **[FC]** whether faces are blurred in every video, as Abedi et al. report;
- the xlsx layouts and score ranges;
- the problems listed in §5.7.

## 8. Compatibility with MoveGuard

### 8.1 Landmark mapping: MediaPipe 33 to Kinect v2 25

| MediaPipe (MoveGuard index) | Kinect v2 joint (JointType) | Mapping |
|---|---|---|
| 0 nose | none (3 Head is the centre of the head) | **Missing**; only an approximate proxy exists |
| 1–6 eyes, 7–8 ears, 9–10 mouth | none | **Missing** |
| 11 left_shoulder / 12 right_shoulder | 4 ShoulderLeft / 8 ShoulderRight | Direct by name |
| 13 left_elbow / 14 right_elbow | 5 ElbowLeft / 9 ElbowRight | Direct |
| 15 left_wrist / 16 right_wrist | 6 WristLeft / 10 WristRight | Direct |
| 17 left_pinky / 18 right_pinky | none (7 / 11 HandLeft and HandRight are hand centres) | **Missing** |
| 19 left_index / 20 right_index | 21 HandTipLeft / 23 HandTipRight | Approximate |
| 21 left_thumb / 22 right_thumb | 22 ThumbLeft / 24 ThumbRight | Approximate |
| 23 left_hip / 24 right_hip | 12 HipLeft / 16 HipRight | Direct by name. The definitions differ, so a systematic offset must be measured, not assumed. |
| 25 left_knee / 26 right_knee | 13 KneeLeft / 17 KneeRight | Direct |
| 27 left_ankle / 28 right_ankle | 14 AnkleLeft / 18 AnkleRight | Direct |
| 29 left_heel / 30 right_heel | none | **Missing** |
| 31 left_foot_index / 32 right_foot_index | 15 FootLeft / 19 FootRight | Approximate: Kinect "Foot" is not the tip of the toes |
| (no equivalent) | 0 SpineBase, 1 SpineMid, 2 Neck, 20 SpineShoulder, 7 HandLeft, 11 HandRight | Kinect only |

Against MoveGuard's landmark sets (`ANALYSIS_SPEC.md` §2):
- **`REQUIRED_FOR_ANALYSIS`** (11, 12, 23–32): 8 landmarks map directly (11, 12, 23–28), 2 map approximately (31, 32) and **2 are missing** (29 and 30, the heels).
- **`FULL_BODY_GATE`** also needs 0 (nose), which is missing.

So a Kinect skeleton cannot pass MoveGuard's gates unchanged. Any adapter that substitutes joints (for example Head for the nose) must be explicit and documented, as `AI_TRAINING_SPEC.md` §5 requires.

**Better route for MoveGuard-native landmarks:** run MediaPipe on KIMORE's RGB videos. Abedi et al. (2023) did exactly this for all 353 videos. The Kinect skeleton then becomes a second, independent markerless estimate rather than ground truth.

**[FC] Caveats on the RGB route** [third-party]:
- Abedi et al. report that faces are blurred and that the videos are low quality, with subjects far from the camera and imperfect lighting.
- OpenPose "had difficulty extracting body joints" from these videos.
- MediaPipe found pelvis rotation (Es4) "relatively difficult to capture".
- Blurred faces are likely to degrade MediaPipe's face landmarks, including 0 (nose) [inferred]. Landmark 0 is part of `FULL_BODY_GATE`.
- Expect lower tracking quality than on MoveGuard's own captures, and verify it on the real files before relying on this route.

### 8.2 Coordinate, time and confidence conversion

- **3D vector metrics** (`knee_flexion_peak`, which is 180° minus the angle between hip−knee and ankle−knee): these do not depend on orientation, so they can be computed directly in Kinect camera space (metres). Shifting the origin to mid-hip is optional. For signed metrics, apply MoveGuard's convention of a medial direction defined for each side.
- **2D pixel-space metrics** (`knee_in_angle_peak`, trunk lean against the image vertical, separation ratios) need image coordinates, which the CSVs do not contain. The options are:
  1. project camera-space X–Y orthographically onto the frontal plane;
  2. project in perspective, which needs Kinect camera intrinsics that are not supplied;
  3. use MediaPipe on the RGB videos (recommended).
- **Axes.** Kinect Y points up, while MoveGuard's image Y points down. Check the sign of X and any image mirroring against the RGB frames; do not assume them.
- **Time.** The Kinect skeleton runs at about 30 Hz, and MoveGuard resamples to a uniform 30 Hz grid. Convert timestamp ticks with ms = (t − t₀) / 10⁴. **[FC]** The RGB videos are reported to be 25 fps [third-party]. MediaPipe landmarks from the RGB must therefore be resampled to 30 Hz, and aligned with the skeleton by time rather than by frame index. How video and skeleton are synchronised is **Not verified**.
- **Confidence.** The Kinect tracking state (tracked or inferred) is not a probability. Mapping it onto MoveGuard's visibility threshold (≥ 0.5) is an assumption that must be documented. Flag inferred joints; do not treat them like MediaPipe visibility scores.
- **Joint definitions.** Kinect estimates joint centres from depth; MediaPipe predicts learned keypoints from RGB. Expect systematic offsets, especially at the hips and feet. Quantify them on KIMORE (MediaPipe on RGB compared with the Kinect skeleton) before mixing the two sources.

### 8.3 MoveGuard features (`ANALYSIS_SPEC.md` §7) that KIMORE can support

This applies **only to the squat (Es5)**, which appears to be recorded in frontal view [inferred]. It is a slow, clinically supervised rehabilitation squat with control factors on arm position and foot distance, not an athletic squat.

| MoveGuard metric | Computable? | Notes |
|---|---|---|
| `knee_flexion_peak`, `knee_flexion_asymmetry` | **Yes** | From Kinect 3D or from MediaPipe world landmarks on the RGB |
| `squat_depth` | **Yes** | Pixel space through MediaPipe; from Kinect it needs a projection |
| `knee_in_angle_peak`, `knee_in_angle_asymmetry`, `knee_medial_offset`, `knee_ankle_separation_ratio` | **Yes, frontal view** | The view is inferred, not verified |
| `trunk_lateral_lean_peak`, `lateral_weight_shift` | **Yes, frontal view** | Same |
| `trunk_forward_lean_peak` | **No** in 2D | Needs sagittal view. A 3D estimate from Kinect is possible but does not match MoveGuard's definition. |
| `movement_consistency` (≥ 3 repetitions) | **Mostly** | Es5 recordings have 3–7 repetitions according to the third-party annotations |
| `form_drift_knee_in`, `form_drift_depth`, `form_drift_trunk` (squat needs ≥ 6 repetitions) | **Rarely** | The Es5 median is 5 repetitions |
| Jump-landing metrics (initial contact, excursion, time to peak, deceleration, stabilisation, contact asymmetry) | **No** | No jumps |
| Running metrics | **No** | No running |
| `pelvic_drop_peak` (single-leg) | **No** | No single-leg task |

Es2 (lateral trunk tilt) and Es4 (pelvis rotation) contain trunk and pelvis motion, but they are not MoveGuard protocols.

### 8.4 ML tasks (`AI_TRAINING_SPEC.md` §9)

| Task | Supported? | Why |
|---|---|---|
| 1. Exercise classification | **Partly** | The five exercise classes come reliably from the folder structure, but only the squat overlaps MoveGuard (squats, jump landings, running). The other four could serve at most as negative or other-movement examples. |
| 2. Movement-phase detection | **No** (native) | KIMORE has no phase or repetition labels. Third-party repetition start and end times exist but have no licence. Squat phases (descent, bottom, ascent) could be derived from the knee angle, but that would be algorithmic, not ground truth. |
| 3. Movement-quality classification | **Limited, and only for rehabilitation scoring** | The scores are continuous (TS, PO, CF), given per recording by clinicians against rehabilitation goals for low back pain. They are not MoveGuard quality definitions. There are about 75 squat recordings, and quality is confounded with group (patients against healthy controls), so a model may learn the diagnosis rather than the technique. Any thresholding into classes would be a derived label and must be documented as such. |
| 4. Observable deviation classification | **No** | There are no labels for knee valgus, trunk lean, asymmetry and so on. CF is an aggregate score, and its sub-items are not provided. |
| 5. Risk categorisation | **No** | The scores rate how well a rehabilitation exercise was performed, and the groups are clinical diagnoses. Neither is an injury-risk label, and using them as one would be indefensible. |

### 8.5 Can it validate markerless tracking?

**No.**
- The dataset contains no stereophotogrammetric or marker-based reference. The 6-camera validation was a separate study, and its data are not part of KIMORE as described.
- The Kinect v2 skeleton is itself a markerless, depth-based estimate with known noise, especially for inferred joints.
- KIMORE therefore supports only an **agreement** study (MediaPipe on RGB against the Kinect skeleton), not a validation against a gold standard.
- Use BioCV or the Stanford datasets for validation.

## 9. Limitations

**Participants**
- 78 participants from a single centre in Italy.
- The patient groups are small: 10 stroke, 16 Parkinson's disease, 8 low back pain.
- Age and sex distributions are not verified.
- The groups are clinical (rehabilitation), not the athletic or fitness population MoveGuard targets.

**Healthy versus clinical variation**
- Differences in quality come from natural impairment and expertise (patients, experts, non-experts).
- They are **not deliberately performed errors**, and specific deviations are not labelled.
- Scores and diagnosis are entangled.

**Annotation quality**
- The scores cover a whole recording.
- The questionnaire items, the rater count and profession (three raters per one third-party source), live or video scoring, and inter-rater reliability are all **Not verified**.
- Secondary sources disagree on the PO and CF ranges and on the expert / non-expert split. **[FC]** They also disagree on the TS scale: 0–50 in most papers, 0–100 in Rehab-Pile and the Multiverse archive, probably rescaled (§5.4).

**Data quality**
- 7 sessions have no skeleton data.
- Multi-take folders, stacked CSVs, undocumented "Exercise 6" folders and inconsistent group codes are reported (§5.7).
- **[FC]** Abedi et al. report 353 RGB video samples "in the dataset", out of 390 possible sessions [third-party]. The sessions missing video differ from the 7 sessions missing skeleton data (§5.3).

**Sensor domain gap**
- Kinect v2: time-of-flight depth plus a 1080p colour camera on a fixed mount, in a clinic, frontal view [inferred]. **[FC]** Recordings date from at least Nov 2014 to Jul 2016 [inferred].
- **[FC]** The RGB videos are reportedly low quality, at 25 fps, with blurred faces, subjects far from the camera and imperfect lighting [third-party].
- MoveGuard: RGB from a phone with varied placement, lighting and clothing, using MediaPipe landmarks.
- The Kinect skeleton lacks heels and face landmarks and defines hips and feet differently.
- Kinect tracking states are not visibility probabilities.

**Movement coverage**
- Five rehabilitation exercises for low back pain. Only the squat is relevant to MoveGuard.
- No jumps, landings, running or single-leg tasks.

**Missing labels**
- No phases, repetition boundaries, per-repetition quality or deviation labels.
- No reference biomechanics (mocap, force plates).

**Availability and legal**
- No official download at present, and no licence.
- **[FC]** Unofficial derived copies circulate (Zenodo, Rehab-Pile, Kaggle, GitHub). Their existence does not make KIMORE usable. **[FC2]** One Zenodo record presents itself as a mirror of the dataset itself, under a CC-BY-4.0 label (§6). That does not make KIMORE usable either.
- Patient video linked to a diagnosis is health data, a special category under the GDPR. **[FC]** Faces are reportedly blurred, but whether the videos are fully anonymised is Not verified, and the scope of consent is unknown.

## 10. Recommended use in MoveGuard

**Priority: low.** KIMORE is blocked by access and licensing, and only Es5 (squat) is relevant.

**Before any use:**
1. Obtain the dataset from the owners.
2. Obtain written terms covering the intended use.
3. Confirm that the participants' consent covers it.

**If research-only permission is granted**, use KIMORE only for internal evaluation that is not part of the product:
1. **Robustness check of the MoveGuard pose pipeline** on clinical and older participants doing a frontal squat (Es5). Run MediaPipe on the RGB and report the tracking metrics from `ANALYSIS_SPEC.md` §4: valid-frame ratio, lower-limb visibility, jitter. **[FC]** Interpret the results with the reported video limitations in mind: blurred faces, low quality, distance, lighting and 25 fps (§8.1).
2. **Agreement study** of knee flexion and squat depth between MediaPipe and the Kinect skeleton. Report it as agreement between two markerless systems, never as validation.
3. **Research experiments on scoring a whole squat recording** (regression on TS, PO, CF):
   - keep these models separate from MoveGuard's own labels and models;
   - split by subject;
   - control for the patient-versus-healthy confound.
4. **Tests of repetition counting and segmentation**, using Abedi et al.'s annotations only after getting their permission (the annotations have no licence).

**If commercial or product-training permission is granted in writing** and consent covers it, KIMORE could at most serve as auxiliary pre-training data for temporal skeleton encoders. Its value is limited by the domain gap.

**Do not use KIMORE for:**
- **[FC]** anything based on the unofficial third-party copies (§6), whatever licence label they show;
- markerless-accuracy validation;
- deviation classifiers;
- risk models;
- jump or running models;
- mixing its scores into MoveGuard's quality labels.

**Additional data and annotation required:**
- **Re-annotation of Es5 by a physiotherapist** using MoveGuard's taxonomy (`AI_TRAINING_SPEC.md` §7):
  - knee-alignment deviation, trunk lateral lean, asymmetry and depth, for each repetition;
  - confidence, plus the "insufficient evidence" and "unreliable tracking" options.
  This needs the owners' permission.
- **Phase labels for each repetition** (descent, bottom, ascent).
- **The questionnaire's item definitions and rubric** from the owners, to interpret PO and CF.
- **MoveGuard's own phone-camera dataset** for squats, jump landings and running (`AI_TRAINING_SPEC.md` §6).
- **A mocap-referenced dataset** (BioCV, Stanford) for validation.

## 11. Open questions for the dataset owners

1. **Availability.** Has KIMORE been withdrawn, moved, or taken offline temporarily? The share returns 404 and the page has returned 403 since June 2026. Is there a new official location?
   - **[FC]** Was RGB video ever available only on request (from Prof. Capecci and Prof. Romeo), with depth and skeleton on Google Drive? This is an unverified lead (§3).
   - **[FC]** Did the owners authorise the third-party redistributions? These are the TSML `KIMORE-*-C` records on Zenodo (labelled CC-BY-4.0), Rehab-Pile / AHSOKA, Kaggle `ex_kimore_dataset_full` and the GitHub copies (§6).
   - **[FC2]** Did any of the authors upload Zenodo record 20262128? It presents itself as a mirror of the full dataset, is labelled CC-BY-4.0 and lists Prof. Capecci as creator. If not, did the owners authorise it?
2. **Licence.** What terms apply to:
   - research use;
   - commercial use;
   - training models used in a commercial product;
   - redistributing derived data (MediaPipe landmarks, features, trained weights)?
   What form of attribution is required?
3. **Consent and GDPR.**
   - Did participants consent to public release and to secondary or commercial use of their RGB and depth video?
   - **[FC]** Are faces blurred in every RGB video, as Abedi et al. report? Do the owners consider the blurred videos anonymised?
   - Who is the data controller, and what is the legal basis?
4. **Clinical questionnaire.**
   - What are the items, and the ranges of PO and CF (0–15 and 0–35?)? How is TS computed?
   - How many raters were there, and what were their professions?
   - Was scoring live or from video, and was it blinded?
   - What is the inter-rater reliability, and are individual raters' scores available?
5. **Groups.**
   - What defines "Expert" versus "NotExpert"? **[FC]** One source (D-STGCNT) says 12 and 32, while the folders hold 17 and 27.
   - What were the patients' inclusion criteria, and are clinical severity measures available?
   - What are the age and sex distributions?
6. **Protocol.**
   - What instructions, number of repetitions and pace were used?
   - What were the sensor's height, distance and tilt?
   - Did participants face the sensor in all five exercises?
7. **Files.**
   - What are the RGB and depth containers, resolutions, frame rates and compression? **[FC]** Is the RGB frame rate 25 fps, as a third party reports?
   - How are the videos synchronised with the skeleton timestamps?
   - What is the total size, and are checksums available?
   - Are the CSVs' tracking-state values 0, 1, 2?
8. **Known issues.**
   - The 7 sessions without Raw data, the multi-take folders and stacked CSVs, and the "Exercise 6" folders.
   - Why are there 353 video samples but 383 skeleton sessions? **[FC]** Why do two benchmark archives use only 71 subjects (40 healthy, 31 patients)?
   - Is there a corrected version?
9. **Validation data.** Can the stereophotogrammetric validation data from the EMBC 2016 study be shared?

## 12. Evidence log (rows 1–38 accessed 2026-12-14; fact-check rows 39–56 accessed 2026-12-14/15; second fact-check rows 57–67 accessed 2026-12-15)

| # | URL | What was observed |
|---|---|---|
| 1 | https://aimagelab.ing.unimore.it/imagelab/researchActivity.asp?idActivity=13 | 301 redirect to `https://aimagelab-legacy.ing.unimore.it/imagelab/researchActivity.asp?idActivity=13`. That page returns 200 (8,931 bytes) with only navigation and the heading "Research Activity Info". No KIMORE content. |
| 2 | https://aimagelab-legacy.ing.unimore.it/imagelab/datasets.asp | AImageLab dataset index with 33 datasets. No KIMORE, rehabilitation or activity 13. |
| 3 | https://aimagelab-legacy.ing.unimore.it/imagelab/research.asp | Research index. No link to `idActivity=13`, no "kimore" or "rehabilit". |
| 4 | http://web.archive.org/cdx/search/cdx?url=imagelab.ing.unimore.it/imagelab/researchActivity.asp?idActivity=13 (and the `aimagelab.` host) | No captures. |
| 5 | https://vrai.dii.univpm.it/node/204704 | WebFetch: `connect ECONNREFUSED 193.205.129.54:443`. |
| 6 | http://vrai.dii.univpm.it/node/204704, https://vrai.dii.univpm.it/, https://vrai.dii.univpm.it/content/kimore-dataset | curl: port 80 timed out after 21 s; later requests to all three gave no connection (HTTP 000). `nslookup`: `vrai.dii.univpm.it` is an alias of `drupal2.dii.univpm.it` (193.205.129.54). |
| 7 | http://web.archive.org/cdx/search/cdx?url=vrai.dii.univpm.it/content/kimore* | KIMORE page captures return HTTP 200 from 2021-09-25 to 2026-02-18, and HTTP 403 on 2026-06-06 and 2026-09-18. The publication-record page has 200 captures up to 2026-05-20. |
| 8 | http://web.archive.org/web/20260218082845id_/https://vrai.dii.univpm.it/content/kimore-dataset | Full official page text. "free dataset"; three data inputs (RGB, depth videos, skeleton joint positions); five exercises for low back pain; physician-defined features validated against stereophotogrammetry; clinician questionnaire scores; 78 subjects (44 healthy, 34 with motor dysfunctions). "The KIMORE dataset can be downloaded here" links to the SharePoint folder. Sub-folder advice (CG: Expert, NotExpert; GPP: BackPain, Parkinson, Stroke). BibTeX `Kimore2019`. **No licence or terms.** |
| 9 | Same page, captures 20210925004128, 20220628003308, 20231203145446, 20240528174156, 20250319063738, 20251216184222, 20260218164249; variant https://vrai.dii.univpm.it/content/KiMoRe-dataset/ at 20250820111610 | Identical SharePoint link in every capture; same text; no licence. |
| 10 | http://web.archive.org/web/20260918021001id_/https://vrai.dii.univpm.it/content/kimore-dataset | Apache "403 Forbidden — You don't have permission to access /content/kimore-dataset on this server." |
| 11 | http://web.archive.org/web/20260520011722id_/https://vrai.dii.univpm.it/content/kimore-dataset-kinematic-assessment-movement-and-clinical-scores-remote-monitoring-physical | VRAI publication record: journal article, 2019, seven authors, volume 27, pages 1436–1448. |
| 12 | VRAI dataset index captures: http://web.archive.org/web/20200221162908id_/https://vrai.dii.univpm.it/datasets (also 20210125205513, 20230604145318, 20250322125527, 20250910150313, 20251109200422, 20251207103147, 20260309062629, 20260516084801) | Every capture checked up to 2026-03-09 contains the link "KIMORE dataset" to `/content/kimore-dataset`. The 2026-05-16 capture lists 30 dataset entries with no KIMORE. |
| 13 | https://univpm-my.sharepoint.com/:f:/g/personal/p008099_staff_univpm_it/EiwbKIzk6N9NoJQx4J8aubIBx0o7tIa1XwclWp1NmRkA-w?e=F3jtBk | HEAD: `HTTP/1.1 404 Not Found` (SharePoint 16.0, 2026-12-14T17:48:20Z). GET: 404, body `404 FILE NOT FOUND` (18 bytes). |
| 14 | https://api.crossref.org/works/10.1109/TNSRE.2019.2923060 | Title, seven authors with UNIVPM affiliations, *IEEE TNSRE* 27(7):1436–1448, July 2019, ISSN 1534-4320 / 1558-0210. Licence URLs: IEEE standard licence and STM policies 029 and 037. No abstract. |
| 15 | https://www.ebi.ac.uk/europepmc/webservices/rest/search?query=DOI:%2210.1109/TNSRE.2019.2923060%22&resultType=core&format=json | PMID 31217121; `isOpenAccess: N`; first published 2019-06-14. Full abstract with footnote 1 = the SharePoint URL. Full text listed as "Subscription required". |
| 16 | https://eutils.ncbi.nlm.nih.gov/entrez/eutils/efetch.fcgi?db=pubmed&id=31217121,29277330,28269481&rettype=abstract&retmode=text | KIMORE abstract (published online 14 June 2019). HSMM paper abstract (J Biomed Inform 2018). EMBC 2016 abstract: Kinect v2 accuracy against "a stereophotogrammetric system, characterized by 6 infrared cameras". |
| 17 | https://eutils.ncbi.nlm.nih.gov/entrez/eutils/efetch.fcgi?db=pubmed&id=29398000,26738157&rettype=abstract&retmode=text | J Biomech 2018 abstract: five tasks (lateral trunk tilt, lifting of the arms, trunk rotation, pelvis rotation, squatting) tracked with Kinect v2; 28 healthy subjects and 29 patients; "blinded judgment provided by clinicians through filling a specific questionnaire". Also the EMBC 2015 abstract. Author institutional addresses are listed. |
| 18 | https://pubmed.ncbi.nlm.nih.gov/31217121/ | Cookie wall; not readable by the fetch tool. E-utilities were used instead. |
| 19 | https://ieeexplore.ieee.org/document/8736767 | Rendered by JavaScript; no content returned. |
| 20 | https://api.core.ac.uk/v3/outputs/297904941 | CORE record harvested from IRIS UNIVPM (`oai:iris.univpm.it:11566/267561`), deposited 2020-01-12. `fullText: "Not available for public API users."` The download URL is behind a bot challenge, so the full text was **not accessed**. |
| 21 | https://iris.univpm.it/handle/11566/267561 | HTTP 403 (also for WebFetch). |
| 22 | https://api.github.com/search/repositories?q=kimore | 23 results. Relevant: `petteriTeikari/KiMoRe_wrapper` (MIT). The original text dismissed the others as having "little content". **[FC]** That understates them: the results include `YattaHab/KiMoRe_standardized_datasets`, which redistributes derived KIMORE data (row 44), plus several analysis repositories (row 46). |
| 23 | https://github.com/petteriTeikari/KiMoRe_wrapper (tree via https://api.github.com/repos/petteriTeikari/KiMoRe_wrapper/git/trees/HEAD?recursive=1; files via `https://raw.githubusercontent.com/petteriTeikari/KiMoRe_wrapper/HEAD/…`) | MIT licence (2019). `get_joint_names.m` lists the 25 Kinect joints. `define_kimore_classes.m` gives the 5 groups and 5 exercise names. `get_file_listing.m` gives the folder hierarchy, Label xlsx files (ClinicalAssessment with TS, PO and CF; SuppInfo with group, age and gender), the Raw CSVs (100 columns; X, Y, Z in metres and confidence state; quaternions; timestamps in 100 ns ticks; 30 fps) and the example scores for E_ID1. `matlab_original/` holds per-exercise scripts with Italian comments (primary-outcome and control-factor features; Butterworth 1 Hz at 30 Hz). `problems_with_dataset.log` lists 78 subjects (E 17, NE 27, B 8, P 16, S 10), 7 sessions without Raw files and 4 with stacked blocks. **[FC]** The README was rewritten on 2026-02-16 (row 56). It describes "Kinect JSON skeletal data", which contradicts the 2019 code; only the code was relied on. |
| 24 | https://api.github.com/repos/petteriTeikari/KiMoRe_wrapper/issues?state=all and https://api.github.com/repos/petteriTeikari/KiMoRe_wrapper/issues/1/comments | Issue #1 "Problems with the Data Quality" (2019): missing sessions, extra columns, "Exercise 6" folders, empty `Prova` folder, inconsistent group naming, 2–4 takes per folder. Authors' explanation of the zero quaternions for 7 leaf joints. Issue #2: positions are raw; confidence state 1 = estimated, 2 = tracked; camera X, Y, Z in metres. |
| 25 | https://github.com/abediai/repetition-segmentation (redirected from `abedicodes/repetition-segmentation`) and https://raw.githubusercontent.com/abediai/repetition-segmentation/main/Kimore%20Segmentation%20Annotations/kimore_annotations_all_exercises.csv | No licence (`license: null`); last push 2023-05-23. The CSV (86,978 bytes) has columns `Exercise, Video, Repetition, Start, End, Incomplete` and 2,074 rows over 353 videos (72, 66, 68, 72, 75 per exercise). Repetition statistics are in §5.3. |
| 26 | https://arxiv.org/pdf/2304.09735 (Abedi et al., repetition segmentation) | "KIMORE, however, does not contain such annotations." Two co-authors annotated repetition start and end from RGB playback in Aegisub, checked by two others. Mean (SD) of 4.70 (2.21) repetitions over 353 samples. |
| 27 | https://arxiv.org/pdf/2306.09546 (Abedi, Malmirian, Khan 2023) | MediaPipe run on KIMORE's RGB videos; "353 samples with an average of 70 samples per exercise"; scores 0 to 50. Pelvis rotation (Ex4) along the z axis is "relatively difficult to capture by the MediaPipe". |
| 28 | https://arxiv.org/pdf/2003.08767 (Liao, Vakanski, Xian, Paul, Baker; review) | Kinect v2; 78 subjects; names of the 5 exercises; 44 healthy and 34 "patients with chronic motor disabilities"; clinician-defined feature rules; scores from a clinical questionnaire (its ref. [126], J Biomech 2018). Gives pages as 1433–1448. |
| 29 | https://arxiv.org/pdf/2112.03168 (Tele-EvalNet, 2021) | Scores "evaluated on a scale of [0, 50] by clinicians". Population table: healthy 44 (29 M, 15 W), stroke 10, Parkinson's 16 "(15-M,19-W)" (inconsistent), back pain due to spondylosis 8. 25 joints with quaternions. Calls KIMORE "free and open-source". |
| 30 | https://arxiv.org/pdf/2407.00521 (Nguyen et al., IJCNN 2024, Keraal) | KIMORE row: low back pain, whole body, 5 exercises, 34 patients, 78 total, Kinect2, "3 scores", "3 Med" annotators. "Kimore does not yet provide with the temporal information of errors." |
| 31 | https://arxiv.org/pdf/2502.02817 (action-quality-assessment survey, 2025) | 353 samples. The text gives an average duration of 29.9 s and the table 4.1 s (inconsistent). Says PO_S and CF_S are each 0–50 (conflicts with TS = PO + CF). EGCN++ relabelled KIMORE into a 2-level category. |
| 32 | https://arxiv.org/pdf/2401.06150 (D-STGCNT, Mourchid & Slama) | Control group: "12 being physiotherapists and experts in rehabilitation and 32 being non-expert" (conflicts with the folder counts). Score range 0–50. |
| 33 | https://www.mdpi.com/2306-5729/6/5/46 (IntelliRehabDS, Miron et al. 2021) | KIMORE: 78 subjects (44 controls, 34 patients), joint positions plus RGB and depth video, limited to 5 low-back-pain exercises. |
| 34 | https://learn.microsoft.com/en-us/previous-versions/windows/kinect/dn785530(v=ieb.10) | Definition of camera space (origin at the IR sensor, X to the sensor's left, Y up, Z forward, metres, right-handed). Depth 512×424; colour 1920×1080. |
| 35 | https://learn.microsoft.com/en-us/previous-versions/windows/kinect/dn758662(v=ieb.10) | JointType enumeration, values 0–24 (matches the column order of the original scripts). |
| 36 | https://learn.microsoft.com/en-us/previous-versions/windows/kinect/dn799273(v=ieb.10) | Bodies "oriented as if the player were looking into a mirror"; inferred joints carry more spike noise. |
| 37 | https://developers.google.com/edge/mediapipe/solutions/vision/pose_landmarker (redirected from ai.google.dev) | The 33 pose landmarks (0 nose … 32 right_foot_index). World landmarks are in metres with the origin at the midpoint of the hips. |
| 38 | Web searches for KIMORE mirrors on Kaggle, Zenodo, figshare and Hugging Face, for its size in GB, and for a new VRAI link | No published total size and no new official link found. The original text also said "No mirror"; **[FC]** that was wrong. Unofficial derived copies exist on Zenodo and Kaggle, in Rehab-Pile and on GitHub (rows 40–46). |
| 39 | Fact-check re-run of rows 1–37 (same URLs) | Same observations. SharePoint: HEAD and GET 404 (`404 FILE NOT FOUND`, 18 bytes, SharePoint 16.0.0.28002, 2026-12-14T18:15:06Z). The CDX lists match row 7. Every KIMORE page capture checked (16, from 2021-09-25 to 2026-02-18) links only the SharePoint URL and contains no licence, terms or contact address. "terms" and "mailto" occur only in RDFa, search-box and analytics code. The index captures match row 12; the 2026-05-16 capture lists 30 entries, counting a duplicated "Vehicle Trajectory Dataset". Crossref, PubMed (Epub 14 June 2019, footnote 1 = SharePoint URL) and Europe PMC (`isOpenAccess: N`, "Subscription required") match. PubMed records of the 2018 papers give institutional e-mail addresses for the authors. All wrapper facts, issue texts and repetition statistics reproduce exactly; the CSV's 86,978 bytes include CRLF line endings. Microsoft, MediaPipe and AImageLab observations match. |
| 40 | https://zenodo.org/api/records?q=kimore; https://zenodo.org/api/records/18510879, 18510884, 18510887, 18510889, 18510893 (metadata only) | Five records `KIMORE-LA-C`, `-LT-C`, `-PR-C`, `-Sq-C` and `-TR-C`. Creator "TSML Archive Maintainers"; published 2026-02-06; licence field `cc-by-4.0`; open access; empty description; no related identifiers; Zenodo community "tsml" (Time Series Machine Learning). File sizes in bytes (`_TRAIN.ts` + `_TEST.ts`): LA 49,194,583 + 5,376,460; LT 53,883,896 + 5,911,398; PR 57,570,022 + 6,280,134; Sq 37,938,314 + 4,135,256; TR 55,214,136 + 6,037,828. Not downloaded. |
| 41 | https://arxiv.org/pdf/2603.20352 (*The Multiverse of Time Series Machine Learning*, 2026) | Includes `KIMORE-LA-C` … `-TR-C` from Rehab-Pile: 64 train and 7 test series, 54 channels (18 joints × 3), lengths 725 / 798 / 847 / 557 / 813. KIMORE "contains data from 71 subjects, including 40 healthy participants and 31 patients". "expert-assigned score between 0 and 100". Rehab-Pile labels "scores greater than 50 … good and scores of 50 or lower … bad". |
| 42 | https://arxiv.org/pdf/2507.21018 (Rehab-Pile, Ismail-Fawaz et al. 2025); https://github.com/MSD-IRIMAS/DeepRehabPile (GPL-3.0; `datasets/get_datasets.sh` read as text, not run); https://maxime-devanne.com/datasets/RehabPile/KIMORE_reg/ and `…/KIMORE_clf_bn/` (directory listings); `…/KIMORE_reg/Sq/info.json` and `…/KIMORE_clf_bn/Sq/info.json` (186 and 150 bytes of metadata) | "KIMORE REG … comprises 71 patients, including 40 healthy patients and 31 unhealthy subjects", with a "continuous score between 0 and 100". Binary version: ≤ 50 incorrect, > 50 correct. Datasets "publicly available". The script downloads from maxime-devanne.com. Listings show LA, LT, PR, Sq and TR folders, each with fold0–fold4 (dated 2024-07-24 to 2025-09-25). Squat `info.json`: `length_TS` 557, 18 joints, 3 dimensions, `score_range` [6.66667, 100.0]. Archive root titled "AHSOKA: Archive for Human Skeleton Observations and Kinematic Assessment". No licence or permission statement for KIMORE found. |
| 43 | https://www.kaggle.com/datasets/cpm121/ex-kimore-dataset-full | HTTP 200, title "ex_kimore_dataset_full \| Kaggle", canonical URL as given. A made-up slug under the same user returns 404. Owner details, files, size and licence need JavaScript: **Not verified**. A search-engine summary mentioned "kimore_exercise_dataset.pkl (396.93 MB)" with an unknown licence; not verified. |
| 44 | https://github.com/YattaHab/KiMoRe_standardized_datasets (API repository record and tree; `README.md` and `kimore_og_dataset` read) | Created 2026-09-07, no licence. Files: `kimore_frames_standardized.csv` (88,907,289 bytes; derived joint angles, "284,882 rows across 78 subjects"), `kimore_scores_standardized.csv`, `kimore_reps_labeled.csv` (derived per-repetition labels) and logs. `kimore_og_dataset`: "you can find kimore original dataset here:" followed by a Google Drive folder URL (not opened). The README contains doubtful statements, for example "100 Hz Kinect capture". |
| 45 | https://github.com/bruceyo/EGCN (README) | Code BSD-2-Clause. "KIMORE can be downloaded from their website" (the VRAI page). "The segmented skeleton data could be downloaded from Google Drive and Baidu Wangpan" (links not opened). |
| 46 | https://huggingface.co/api/datasets?search=kimore; https://huggingface.co/api/models?search=kimore; https://api.figshare.com/v2/articles/search (`search_for` "kimore"); https://api.github.com/search/repositories?q=kimore | Hugging Face: only unrelated items from user `kimoreo` and one unrelated model. figshare: 0 results. GitHub: 23 repositories, including `YattaHab/KiMoRe_standardized_datasets`, `Fanstory/Kimore` ("dataset preprocessing"), `leowei31/KIMORE_Data_Visualization`, `Dav1dch/TimesNet_kimore`, `wjdgus6480/kimore-rehab-analysis` and `KanKusakabe/Rehab-NF`. |
| 47 | https://arxiv.org/pdf/2304.09735 (re-read) | "Due to the low quality of videos in the KIMORE dataset, the high distance of the subjects to the camera, imperfect lighting conditions, and blurred faces in the dataset to preserve privacy, OpenPose [23] had difficulty extracting body joints". "the total 353 samples in the dataset". |
| 48 | https://raw.githubusercontent.com/abediai/repetition-segmentation/main/Kimore%20Segmentation%20Annotations/readme.txt and `…/video_person_exercise_mapping.csv` (read as text) | Readme quotes: "Exercises are zero-indexed (0,4) while Kimore dataset Exercises were one-indexed (1-5)"; annotations "created using RBG videos"; "Frame rate of each video sample is 25". Es2/Es3 sub-repetition labels give the "direction of subject movement from the front camera perspective". Mapping: 353 rows. Sessions without annotated video: Es1 6, Es2 12, Es3 10, Es4 6, Es5 3. `NE_ID24/Es2` and `P_ID7/Es5` have video although row 23 found no Raw files there. |
| 49 | https://api.openalex.org/works/doi:10.1109/TNSRE.2019.2923060; https://api.semanticscholar.org/graph/v1/paper/DOI:10.1109/TNSRE.2019.2923060; https://api.core.ac.uk/v3/outputs/297904941; https://core.ac.uk/download/297904941.pdf; hdl.handle.net/11389/73623, 11393/301719, 11566/267561 | OpenAlex and Semantic Scholar: same abstract as PubMed, footnote 1 = the SharePoint URL, closed access. CORE: deposited 2020-01-12, `fullText` "Not available for public API users"; PDF download 403. Handles resolve to iris.uniecampus.it (untrusted TLS certificate, not accessed), u-pad.unimc.it (403) and iris.univpm.it (403, `Cf-Mitigated: challenge`). |
| 50 | Web searches: "KIMORE dataset download"; "\"KIMORE dataset can be downloaded here\" \"depth and skeleton\""; "KIMORE \"For the RGB data\" interested researchers contact" | Search-engine summaries attributed this wording to the IEEE Xplore listing: depth and skeleton data download from a Google Drive folder, and "for the RGB data, interested researchers can contact Prof. Marianna Capecci and Prof. Luca Romeo". The top exact-phrase hit was the CORE PDF. Neither page could be opened: IEEE Xplore was not fetched in this session, and CORE returned 403. **Not verified.** |
| 51 | https://arxiv.org/pdf/2306.09546 and https://arxiv.org/pdf/2401.06150 (re-read) | Abedi, Malmirian, Khan: "annotated by clinical experts in terms of exercise quality as a number in the range of 0 to 50". This is not the "[0, 50] by clinicians" wording, which is Tele-EvalNet's. D-STGCNT Table 2: "Range of Quality Scores … 0-50". |
| 52 | https://vrai.dii.univpm.it/ and `/content/kimore-dataset` (curl and WebFetch); https://www.univpm.it/; https://www.dii.univpm.it/ | WebFetch: `connect ECONNREFUSED 193.205.129.54:443`. curl: HTTPS and HTTP both timed out after 15–20 s. `www.univpm.it` also timed out; `www.dii.univpm.it` answered 301. |
| 53 | https://raw.githubusercontent.com/petteriTeikari/KiMoRe_wrapper/HEAD/matlab/matlab_original/feat_extract_Ex5.m (and Ex1–Ex4, `filtering.m`, `main_Ex5.m`, `preproc_Ex5.m`) | Squat control-factor sections: CINTA SCAPOLARE NON BASCULANTE ASSE Z / ASSE X, DISTANZA MANO SPALLA FISSA, LINK TRA LE CAVIGLIE, AEREA TRONCO, LINK ANCHE, LINK SPALLE, **LINK MANI** (hand-to-hand distance), DELTA Y GINOCCHI and REGOLARITA'. The primary-outcome formulas for Es1–Es5 match §5.3. `filtering.m`: `butter(3, (2*1)/30, 'low')` with `filtfilt`. |
| 54 | https://learn.microsoft.com/en-us/previous-versions/windows/kinect/dn758896(v=ieb.10) | TrackingState enumeration: NotTracked = 0, Inferred = 1, Tracked = 2. |
| 55 | KiMoRe_wrapper `matlab/problems_with_dataset.log` and `matlab/get_file_listing.m` | The only acquisition dates in file names are 271114, 011214, 060616, 070616 and 040716. They come from five recordings: four in the log (12 file names) and one in code comments (3 file names). The issue thread adds only six-digit recording suffixes without dates (e.g. `_124703`). |
| 56 | https://api.github.com/repos/petteriTeikari/KiMoRe_wrapper/commits | Code commits from 2019-07-23 to 2019-08-30. A single later commit on 2026-02-16, "docs: professional README with architecture diagram", rewrote the README. |
| 57 | http://web.archive.org/web/20260218082845id_/https://vrai.dii.univpm.it/content/kimore-dataset; http://web.archive.org/cdx/search/cdx?url=vrai.dii.univpm.it/content/kimore-dataset; `…/web/20260309062629id_/https://vrai.dii.univpm.it/datasets` and `…/web/20260516084801id_/…`; the SharePoint URL (HEAD); https://vrai.dii.univpm.it/content/kimore-dataset (HTTPS and HTTP); `nslookup vrai.dii.univpm.it` | **[FC2]** Page text re-read: "proposes a free dataset, named KIMORE"; "Three data inputs including RGB, depth videos, and skeleton joint positions"; "78 subjects, divided into 2 groups with 44 healthy subjects and 34 with motor dysfunctions"; the SharePoint link; the sub-folder advice; BibTeX `Kimore2019` (27(7):1436-1448, ISSN 1534-4320). The HTML contains no `mailto:` and none of "licence", "license", "terms of use", "copyright", "creative commons" or "non-commercial". CDX: 200 from 2021-09-25 to 2026-02-18 (with some 301s), 403 on 2026-06-06 and 2026-09-18, no later capture. Index: "KIMORE" present on 2026-03-09 and absent on 2026-05-16; no index capture after 2026-05-16. SharePoint HEAD: `404 Not Found`, SharePoint 16.0.0.28002, 2026-12-15T01:14:08Z. VRAI host: HTTPS and HTTP both timed out after 15 s. DNS: `vrai.dii.univpm.it` is an alias of `drupal2.dii.univpm.it` (193.205.129.54). |
| 58 | https://www.ebi.ac.uk/europepmc/webservices/rest/search?query=DOI:%2210.1109/TNSRE.2019.2923060%22&resultType=core&format=json; https://api.crossref.org/works/10.1109/TNSRE.2019.2923060; https://eutils.ncbi.nlm.nih.gov/entrez/eutils/efetch.fcgi?db=pubmed&id=29398000,29277330,28269481,26738157&rettype=abstract&retmode=text; https://ieeexplore.ieee.org/document/8736767; https://aimagelab.ing.unimore.it/imagelab/researchActivity.asp?idActivity=13 | **[FC2]** Europe PMC: PMID 31217121, first published 2019-06-14, `isOpenAccess: N`, abstract as quoted in §4, footnote 1 = the SharePoint URL. Crossref: seven authors with the UNIVPM affiliations in §1; 27(7):1436-1448; July 2019; ISSN 1534-4320 and 1558-0210; IEEE licence URL and STM policies 029 and 037; full-text link with `arnumber=8736767`. PubMed: J Biomech 2018;69:70-80 (doi 10.1016/j.jbiomech.2018.01.008; "28 healthy subjects and on 29 patients"; "blinded judgment provided by clinicians through filling a specific questionnaire"); J Biomed Inform 2018;78:1-11 (doi 10.1016/j.jbi.2017.12.012); EMBC 2016:5409-5412 ("6 infrared cameras"); EMBC 2015:8034-7. IEEE Xplore: HTTP 202, a 2,060-byte bot-challenge page with an empty title, no content; not pursued. AImageLab: 301 to `aimagelab-legacy…`, final 200 with 8,931 bytes. |
| 59 | https://zenodo.org/api/records?q=kimore&size=25; https://zenodo.org/api/records/20262128; https://zenodo.org/api/records/20262128/files/Kimore%20ex5-20260118T201527Z-1-001.zip/container | **[FC2]** The search returns 15 hits. The five TSML records reproduce row 40 exactly (IDs, 2026-02-06, `cc-by-4.0`, file sizes). **Record 20262128:** title "IMORE Dataset – KInematic Assessment of MOvement and Clinical Scores for Remote Monitoring of Physical REhabilitation"; DOI 10.5281/zenodo.20262128 (concept 20262127); resource type dataset; creator "Capecci, M.", affiliation null; licence `cc-by-4.0`; open access; created and published 2026-05-17 (21:56:52 UTC); owner given only as a numeric account id. Full description: "This is a mirror copy of the publicly available KIMORE dataset, originally hosted at the UNIVPM VRAI Lab (https://vrai.dii.univpm.it/content/kimore-dataset). Re-hosted here for research accessibility. Please cite the original paper: Capecci et al. (2019), IEEE TNSRE, DOI: 10.1109/TNSRE.2019.2923060". Files (bytes; MD5): `Kimore ex1-20260118T201447Z-1-001.zip` 39,165,851, 949f4498b450d14e077fe581a939f6e2; `Kimore ex2-20260118T201506Z-1-001.zip` 44,128,953, 3ed7366f1d6b1794b96ed0ca982bbc14; `Kimore ex3-20260118T201514Z-1-001.zip` 47,968,446, 7575e87d259998c5e3f9f927211fce07; `Kimore ex4-20260118T201518Z-1-001.zip` 47,373,872, 2d1256e9b90b9faa699783ae5ed12011; `Kimore ex5-20260118T201527Z-1-001.zip` 31,107,375, c500b7408955a548a4e873a9b97e2875. Stats: 339 downloads, 208 views. The container (zip listing) endpoint returned 403 (nginx) and was not pursued. Nothing was downloaded. |
| 60 | Same Zenodo search | **[FC2]** Other KIMORE-related records: <br>20671628, "RehabMotion - synthetic datasets and fine-tuned checkpoints" (2026-06-12, `cc-by-nc-4.0`): `rehabmotion-RehabMotion-KIMORE-Baseline.zip` (134,928,329 bytes), `…-KIMORE-Finetuned.zip` and `rehabmotion-motiongpt3-kimore-finetuned.zip` (2,875,724,014 bytes). <br>23484869, ISBI, "…Rehabilitation Motion Synthesis: results, models and synthetic datasets" (2026-10-19, `cc-by-nc-4.0`): `synthetic_kimore.zip` (487,427,446 bytes); references DOI 10.1109/TNSRE.2019.2923060. <br>23460079, "FG - Synthetic Rehabilitation Motion Data and Model Weights" (2026-10-19, `cc-by-nc-4.0`): `kimore_generator.ckpt`, `kimore_vae.ckpt`, `synthetic_banks_kimore_uiprmd.zip`. <br>25126688 (2026-12-12): a "behavioral audit" of models on rehabilitation datasets (905,627-byte zip). <br>The other hits are unrelated. |
| 61 | `https://raw.githubusercontent.com/petteriTeikari/KiMoRe_wrapper/HEAD/matlab/` files `get_file_listing.m`, `problems_with_dataset.log`, `define_kimore_classes.m`, `get_joint_names.m`, `matlab_original/filtering.m`, `feat_extract_Ex3.m`, `feat_extract_Ex4.m`, `feat_extract_Ex5.m`; https://api.github.com/repos/petteriTeikari/KiMoRe_wrapper/license and `/issues/1/comments` | **[FC2]** `get_file_listing.m` lines 222–226: the file-name convention is a plain comment with **no attribution**. The only comment introduced as a paper quote is "% KiMoRe paper:" (line 327), before the Raw-folder sentence. Reproduced: <br>- the E_ID1 score row and the 16 column names; SuppInfo `E_ID1 E 50 F`; <br>- confidence state "2 if the joints is tracked, 1 if the joint is estimated"; timestamp delta 330,047 (100 ns ticks); <br>- the five group codes and exercise names; the 25 joint names in JointType order; <br>- `butter(3, (2*filtCutOff)/sample, 'low')` with `filtCutOff = 1`, `sample = 30` and `filtfilt`; <br>- Es3 primary outcome `abs(Elbow_L(:,1)-Elbow_R(:,1))`; Es4 SpineBase X and Z minus their means; Es5 control-factor sections as in row 53. <br>Log: 78 distinct IDs (E 17, NE 27, B 8, P 16, S 10); 7 "No RAW files" warnings, matching the 7 sessions in §5.3; 201- and 301-column blocks in E_ID8/Es1, P_ID3/Es1, P_ID5/Es1 and S_ID6/Es5; file-name dates 271114, 060616, 070616 and 040716, plus 011214 in the code. Issue #1 contains the authors' quoted explanation of the zero quaternions. Licence MIT. |
| 62 | `https://raw.githubusercontent.com/abediai/repetition-segmentation/main/Kimore%20Segmentation%20Annotations/` `readme.txt`, `kimore_annotations_all_exercises.csv`, `video_person_exercise_mapping.csv`; https://api.github.com/repos/abediai/repetition-segmentation | **[FC2]** The readme quotes in §5.1 and §5.3 reproduce: "Frame rate of each video sample is 25"; zero-indexed exercises; "created using RBG videos". CSV: 86,978 bytes, 2,074 rows, 353 videos (72, 66, 68, 72, 75). Median repetitions 6, 5, 5, 10, 5; median durations 4.2, 5.8, 5.6, 2.8, 3.2 s; squat range 3–7; overall range 2–16, mean 5.88. Last-repetition end: median 26 s, minimum 11.96 s, **maximum 77.46 s** (the earlier "78 s" was wrong). Mapping: 353 rows; sessions without annotated video 6, 12, 10, 6, 3 (37); `NE_ID24/Es2` and `P_ID7/Es5` present. Repository: `license: null`, last push 2023-05-23. |
| 63 | https://arxiv.org/pdf/2304.09735, 2306.09546, 2112.03168, 2401.06150, 2407.00521, 2502.02817, 2003.08767, 2507.21018 and 2603.20352 (text extracted locally; nothing executed) | **[FC2]** These quotes reproduce verbatim: <br>- 2304.09735: blurred faces and low-quality videos; "the total 353 samples in the dataset"; 4.70 (2.21). <br>- 2306.09546: "range of 0 to 50"; "relatively difficult to capture by the MediaPipe"; "353 samples with an average of 70 samples per exercise". <br>- 2112.03168: "[0, 50] by clinicians"; "free and open-source"; "44(29-M,15-W) … 16 (15-M,19-W)". <br>- 2401.06150: "12 being physiotherapists and experts in rehabilitation and 32 being non-expert"; "Range of Quality Scores … 0-50". <br>- 2407.00521: "3 Med"; "temporal information of errors". <br>- 2502.02817: 29.9 s against 4.1 s; EGCN++ "2-level categorical label"; "annotated with scores, including P OS and CFS, with values in the range 0 to 50 for each action". <br>- 2003.08767: pages "1433–1448"; "KInect-based MOvement Rehabilitation dataset"; questionnaire ref. [126] = J Biomech 69:70–80. <br>- Rehab-Pile (2507.21018): "comprises 71 patients, including 40 healthy patients and 31 unhealthy subjects (patients)"; "continuous score between 0 and 100". <br>- Multiverse (2603.20352): "71 subjects, including 40 healthy participants and 31 patients"; "expert-assigned score between 0 and 100"; table rows `KIMORE-Sq-C 64 7 54 557` and `KIMORE-TR-C 64 7 54 813`; lengths 725 / 798 / 847 / 557 / 813. |
| 64 | https://maxime-devanne.com/datasets/RehabPile/KIMORE_reg/ and `…/KIMORE_reg/Sq/` (listings), `…/KIMORE_reg/Sq/info.json`, `…/KIMORE_clf_bn/`; https://www.kaggle.com/datasets/cpm121/ex-kimore-dataset-full; https://api.github.com/repos/YattaHab/KiMoRe_standardized_datasets (record and tree), its `README.md` and `kimore_og_dataset`; https://api.github.com/repos/bruceyo/EGCN and its README | **[FC2]** Rehab-Pile: folders LA, LT, PR, Sq and TR; Sq holds fold0–fold4 and `info.json` (`length_TS` 557, `n_joints` 18, `n_dim` 3, `score_range` [6.66667, 100.0]); `KIMORE_clf_bn/` answers 200 (listing dates not re-checked). Kaggle: HTTP 200, title "ex_kimore_dataset_full \| Kaggle". YattaHab: created 2026-09-07T21:00:30Z, `license: null`; `kimore_frames_standardized.csv` 88,907,289 bytes; README "284,882 rows across 78 subjects, 5 exercises, 100 Hz Kinect capture"; `kimore_og_dataset` = "you can find kimore original dataset here:" plus a Google Drive folder URL (not opened). EGCN: BSD-2-Clause; "KIMORE can be downloaded from their website" (the VRAI page); "The segmented skeleton data could be downloaded from Google Drive". |
| 65 | https://learn.microsoft.com/en-us/previous-versions/windows/kinect/dn785530(v=ieb.10); https://learn.microsoft.com/en-us/previous-versions/windows/kinect/dn758896(v=ieb.10) | **[FC2]** The camera-space wording in §5.5 reproduces verbatim, including "right-handed". TrackingState: Inferred 1, NotTracked 0, Tracked 2. |
| 66 | Web searches (2026-12-15): `KIMORE dataset "For the RGB data" interested researchers contact Capecci Romeo Google Drive depth skeleton`; `"KIMORE" dataset download Google Drive RGB request Capecci` | **[FC2]** No result mentions a Google Drive route or RGB on request. The only KIMORE-related results were the VRAI page (`/node/204704`), iris.uniecampus.it handle 11389/73623 (row 49) and an unopened uniecampus.unifind.cineca.it item. The lead in §3 stays **Not verified**. |
| 67 | `docs/ANALYSIS_SPEC.md` §1, §2 and §7; `docs/brief/AI_TRAINING_SPEC.md` §2D, §5 and §9 | **[FC2]** These match the dossier's references in §8: <br>- `REQUIRED_FOR_ANALYSIS = TRUNK ∪ LOWER_LIMB` = 11, 12, 23–32, and `FULL_BODY_GATE` adds 0; <br>- a usable landmark needs `visibility ≥ 0.5`; resampling uses a uniform 30 Hz grid; pixel Y grows downward; <br>- the metric names and the repetition minimums in §8.3 (`movement_consistency` ≥ 3 reps; squat form drift ≥ 6). <br>AI_TRAINING_SPEC §2D gives the AImageLab URL; §5 requires separate adapters with explicit mapping and coordinate normalisation; §9 lists the five tasks used in §8.4. |

Tools written for this investigation, which parse data only: `.agent-builds/dataset-tools/kimore/html2text.py`, `summarize_wrapper_log.py` and `summarize_repseg_csv.py`. No files were saved under `.agent-builds/dataset-samples/kimore/`. **[FC2]** The second fact-check parsed text only, with temporary scripts kept in a session scratch folder outside the project. In the project it changed only this file, and it saved nothing under `dataset-samples`.
