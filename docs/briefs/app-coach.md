# Brief: app-coach (apps/app — audio coaching, voice commands, exercise library, routine player)

**Owns:** `apps/app/src/services/audio/**` (implement `getAudioCoach`, `createVoiceCommands`; keep `types.ts` contract), `components/VoiceCommandButton.tsx`, `features/exercises/**`, `features/settings/AudioSettingsPanel.tsx`, tests.
**Read:** MASTER_PROMPT Parts 9, 10, 17 (audio interruptions), 21, 22; `docs/reference/ai-voice-apis.md`; `services/audio/types.ts`; `services/data/types.ts` (`synthesizeCue`, routines, logs, adherence, exercises, capabilities); `@moveguard/core` (`getCue`, `listCues`, `listExercises`, `getExercise`, `sampleDemo`, `poseFromRig`, `projectToImage`); `@moveguard/ui` (PoseCanvas, ProgressBar, Steps, Switch, Select, ConfirmDialog, Banner, EmptyState, Toast).
**Port:** preview 4192 (`MG_VITE_CACHE_DIR=node_modules/.vite-app-coach`, outDir `.agent-builds/app-coach`).

## Speaker output: AudioCoach (`services/audio`)
- Singleton `getAudioCoach()`. Priority queue; exactly one utterance at a time (no overlap); higher-priority/system cues may `interrupt`; `dropIfBusy` for frequent cues; per-cue minimum spacing to avoid chatter.
- Providers: ElevenLabs via `repository.synthesizeCue(cueId, voiceId)` when `capabilities.tts.provider === 'elevenlabs'` (cloud), with blobs cached in IndexedDB `moveguard-audio` keyed by provider+voice+cue; otherwise the device voice (`speechSynthesis`) speaking the catalogued cue text. Fallback chain on errors; provider/voice/mute/volume persisted in localStorage `mg-audio`.
- Autoplay: `needsUnlock` until `unlock()` is called from a user gesture (resume AudioContext / prime audio element).
- Interruptions: stop speech when the page is hidden; on audio output device changes or element errors (e.g. Bluetooth headphones disconnected) stop the queue, surface `error` ("Audio output changed. Tap to resume coaching."), and reinitialise on the next gesture.
- Only catalogued cue ids are spoken (privacy + API allow-list).

## Microphone input: VoiceCommands
- `createVoiceCommands({ commands, onCommand })` with **push-to-talk** `listenOnce(timeoutMs)` using SpeechRecognition (incl. `webkit` prefix), `continuous = false`, short window, never continuous recording, nothing stored or uploaded by MoveGuard.
- Privacy labelling: use on-device recognition when the browser offers it (label `on_device`); otherwise label `browser_service` and require an explicit one-time opt-in explaining that the browser's speech service may process the audio on its servers (for Chrome, Google). `unavailable` when unsupported.
- Permission only when the user first activates voice commands; handle denial, `audio-capture` errors (mic disconnected), no-speech timeouts, network errors; keyword mapping (pause/hold/stop/resume/continue/go/repeat/again/next/skip) with tests.
- `VoiceCommandButton`: push-to-talk control with a clear microphone-active indicator (visible ring/label "Listening…", `aria-live` status), compact variant for the camera screen, disabled state with an explanation when unsupported or not opted in. Every voice command has an on-screen button elsewhere; never make voice the only way.

## Settings panel (`features/settings/AudioSettingsPanel.tsx`)
Mute coaching, volume (slider + "Play a test cue"), provider and voice selection (ElevenLabs voices from capabilities in cloud mode; device voices), voice commands toggle with the privacy explanation/opt-in, current status and errors.

## Exercises and routines (`features/exercises`)
- `LibraryPage` (`/exercises`): list/filter by target pattern and category; banner "This exercise library is a development draft pending review by a qualified physiotherapist."
- `ExerciseDetailPage` (`/exercises/:exerciseId`): name, **demonstration** (animated figure: `sampleDemo` → `poseFromRig` → `projectToImage` → `PoseCanvas`, play/pause, honours reduced motion), description, target movement patterns, step-by-step instructions, sets/reps/hold, rest, precautions, equipment.
- `RoutinePage` (`/routine`): the current routine from the repository (items with reasons and rationale, ≈ six minutes total, source planner/clinician with "Assigned by your physiotherapist" when relevant), Start; empty state (routines come from an assessment, CTA to assess); withheld state when pain was reported (advice to consult a professional).
- `RoutinePlayerPage` (`/routine/play`): step through items with the demonstration, instructions, set counter, hold/rest timers, Pause/Resume (progress persisted to localStorage `mg-routine-progress` so a reload, call or tab switch can resume; pause automatically when the page is hidden), mark set complete, skip exercise, previous/next, audio cues (next exercise, rest, switch sides, complete) via the AudioCoach, voice commands (pause/resume/next/repeat) with buttons for all, Finish → `repository.logRoutine` with an idempotent `clientLogId` and `completed`/`partial` status; success only after the save succeeds (offline → keep locally and retry); adherence summary after completion.

## Tests and verification
AudioCoach queue/priority/interrupt/dropIfBusy with fake providers; keyword → command mapping; routine player reducer (pause/resume/skip/complete/restore). Screenshots: library, detail (demo frame), routine (empty and planned: use a local assessment created via the results agent's `/dev/simulate` if available in a `VITE_DEV_TOOLS=true` build, otherwise unit-level checks), player states, audio settings, at 1440×900 and 390×844, light and dark. `npx tsc -p apps/app --noEmit`, `npx vitest run apps/app` clean.

## ElevenLabs voice (hackathon prize feature) — REQUIRED
- **Voice-cue pack:** the app-ai agent generates ElevenLabs MP3s for every catalogued cue into `apps/app/public/voice/<voiceKey>/<cueId>.mp3` with `apps/app/public/voice/manifest.json` (`{ model, generatedAt, attribution, voices: [{ key, label, voiceId }], cues: [cueId...] }`). Implement provider `'elevenlabs-pack'` in the AudioCoach: when the manifest exists and contains the cue, play the MP3 (preload the cues of the current screen; cache in memory); it is the **default provider** when the pack exists (works offline and in local mode, no key in the client). Fall back to the device voice per cue if a file is missing. If the manifest is absent (not generated yet), behave exactly as before (device voice) without errors.
- Implement `playAudio(source, options)` in the AudioCoach (added to the contract): plays dynamic audio such as ElevenLabs speech of the AI coach's explanation through the same priority queue, never overlapping cue speech.
- Audio settings: voice selection lists the pack voices (labelled "ElevenLabs") plus device voices; show "Voice by ElevenLabs" attribution when a pack voice is selected.
