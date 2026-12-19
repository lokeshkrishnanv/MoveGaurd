# Testing MoveGuard on real phones

Status: checklist for the owner. Run it on one **iPhone with Safari** and one **Android phone with Chrome**, against the live sites:

- App: https://moveguard-app.vercel.app
- Landing: https://moveguard-rho.vercel.app

Everything below was first exercised in desktop Chrome with phone emulation and a fake camera fed by real recordings (see [What emulation could not cover](#what-emulation-could-not-cover)). Real phones are still needed for the camera, sound, screen lock and interruptions. Allow about 90 minutes per phone.

## Before you start

- [ ] Note the phone model, OS version and browser version (iPhone: Settings > General > About; Android: Settings > About phone; Chrome: menu > Settings > About Chrome).
- [ ] Use a normal browser tab, not a private one (a private tab may not be allowed to store data).
- [ ] Have 3.5 to 4 m of clear floor, good light, and something to stand the phone on at hip height (tripod, shelf or a stack of books).
- [ ] Have Bluetooth headphones, a second phone (to call and message you), and a treadmill if you can (otherwise jog in place).
- [ ] Media volume up. iPhone: Silent mode off, except in step I3.
- [ ] Start clean: open the app, Settings > Delete all data (skip this on the very first visit).

## How to report a failure

For every step that does not match the expected result, note:

1. Step number (for example F3).
2. Phone model, OS version, browser and version.
3. What you did, in order, and what you expected.
4. What happened instead, with a screenshot or a screen recording (iPhone: Control Centre > Screen Recording; Android: Quick Settings > Screen record).
5. Whether you were on Wi-Fi, mobile data or offline, and whether Low Power Mode or Battery Saver was on.
6. The time it happened, and whether it happens again when you repeat the step.

## A. Landing site (touch)

- [ ] **A1 First load.** Turn Wi-Fi off and open the landing URL on mobile data. *Expected:* the headline and buttons appear within about 3 seconds, the 3D hero follows, the page does not jump around while it loads.
- [ ] **A2 Drag the hanging object.** Put a finger on the hanging object and drag sideways, then let go. *Expected:* it swings and settles with momentum; the page does not scroll while you drag sideways.
- [ ] **A3 Scroll past the hero.** Swipe up starting beside the object, then swipe up starting on the object. *Expected:* the page scrolls both times.
- [ ] **A4 Tap the object.** *Expected:* a small push; nothing else happens (no link opens).
- [ ] **A5 Scroll animation.** Scroll slowly through the "movement analysis" section (phone to analysis animation). *Expected:* it follows your finger smoothly, no blank or frozen area, and scrolling continues normally after it.
- [ ] **A6 Menu.** Tap the menu button (top right). *Expected:* the menu opens; a section link closes the menu and jumps to that section; Get started opens the app.
- [ ] **A7 Theme.** Switch the theme in the menu. *Expected:* the whole page changes theme and keeps it after a reload.
- [ ] **A8 Cookie banner.** On the first visit choose Essential only. *Expected:* the banner closes and does not come back after a reload.
- [ ] **A8b Menu before the banner.** In a private tab (first visit), open the menu before answering the cookie banner. *Expected:* the menu covers the banner; Search, the theme switch and Get started can be tapped; closing the menu brings the banner back.
- [ ] **A9 FAQ, privacy, 404.** Open and close two FAQ questions; open the Privacy Policy from the footer; open the landing URL with `/no-such-page` added. *Expected:* answers expand and collapse; the policy is readable without zooming; the unknown address shows a "page not found" page with a way back.
- [ ] **A10 Landscape.** Rotate the phone on the home page and on the Privacy Policy. *Expected:* nothing is cut off and the page never scrolls sideways. iPhone with a notch or Dynamic Island: no text or button hides behind it.

## B. App first visit

- [ ] **B1** Open the app URL. *Expected:* "Step 1 of 3, About MoveGuard" with a name field.
- [ ] **B2** Tap Next, Next, then Start. *Expected:* activity step, then "Your camera, your data", then the dashboard with "Start your first assessment" and the bottom navigation (Dashboard, Assess, Routine, Progress, More).
- [ ] **B3 Optional, Add to Home Screen.** iPhone: Share > Add to Home Screen; Android: menu > Add to home screen or Install app. Open it from the icon. *Expected:* it opens on the dashboard, and the top bar is not hidden under the status bar or the notch.

## C. Camera permission and setup

- [ ] **C1 Deny.** Assess > Squat > answer No > Start camera setup > Turn on camera, then choose Don't Allow (iPhone) or Block (Android). *Expected:* "Camera access is blocked" with the steps for this browser and a Try again button; nothing else breaks.
- [ ] **C2 Allow.** Follow the steps shown (iPhone: Settings app > Safari > Camera > Ask or Allow; Android: the icon left of the address bar > Permissions > Camera > Allow), return, tap Try again and Allow. *Expected:* the live picture appears.
- [ ] **C3 Rear camera by default.** *Expected:* the picture comes from the back camera, is not mirrored, and the top bar offers "Flip" (Use front camera).
- [ ] **C4 Switch cameras.** Tap Flip twice. *Expected:* front camera (mirrored), then back camera again, within about 2 seconds each; the checks start again after each switch.
- [ ] **C5 Framing at 2.5 to 3.5 m.** Stand the phone at hip height, measure 3 m, stand facing it. *Expected:* every check turns to passed within about 10 seconds, then "Hold still", a spoken countdown and recording.
- [ ] **C6 Guidance.** Step closer than 2 m, then step out of the picture, then turn side-on. *Expected:* a short message for each problem ("You're too close to the camera", "Looking for you…", "You're turned at an angle"), shown on screen and spoken.
- [ ] **C7 Hold still.** Once the checks pass, move around during the 3-second countdown. *Expected:* the countdown stops and the checks run again; standing still lets it finish.
- [ ] **C8 Readability at distance.** From 3 m, read the main message and the rep counter. *Expected:* both readable.

## D. Assessments (voice cues audible)

For each assessment: answer the pain question with No, complete the setup, follow the spoken instructions. *Expected every time:* setup cues are spoken, the countdown is spoken, completed reps are counted on screen (and announced), the assessment finishes by itself, the processing screen leads to a results page with a score, a confidence level, a movement replay, measurements and the "Consistency over the set" rows. Note the Speed chip value (frames per second) on the capture screen.

- [ ] **D1 Squat** (camera in front): 8 squats.
- [ ] **D2 Jump landing** (camera in front): 3 landings from a low box or jumps in place.
- [ ] **D2b Jumps in place without holding.** Repeat D2 jumping again straight after each landing. *Expected:* landings held for about half a second are counted; a landing that goes straight into the next jump is not counted and the screen says why; the results say settling was not measured because you jumped again.
- [ ] **D2c Jumping during a squat assessment.** In a squat assessment, jump instead of squatting for a few reps. *Expected:* those reps are not counted, the screen explains that the feet left the floor, and the results ask for a retake instead of scoring the jumps.
- [ ] **D3 Single-leg squat** (camera in front): both legs.
- [ ] **D4 Running** (camera to the side): treadmill if possible, 30 to 45 seconds. *Expected:* the timer counts up and foot strikes are counted.
- [ ] **D5 Results actions.** On one results page tap Copy summary and paste it into Notes. *Expected:* a readable plain-text summary.
- [ ] **D6 Slow phone.** If "Tracking is running slowly" appears, tap Use the lighter model. *Expected:* the model reloads and tracking gets faster.

## E. The screen stays on

- [ ] **E1** Set auto-lock to its shortest (iPhone: Settings > Display & Brightness > Auto-Lock 30 seconds; Android: Display > Screen timeout 15 or 30 seconds). Start a squat setup and do not touch the phone for 2 minutes, through setup and recording. *Expected:* the screen stays on, and the capture screen does **not** show "This browser cannot keep the screen on". If that note appears, record it with the OS version.

## F. Interruptions during recording

Start a squat, complete 2 or 3 reps, then cause the interruption. *Expected each time, unless stated:* the assessment pauses (an "Assessment paused" or "Interrupted" screen), the reps already done are kept, Resume assessment turns the camera back on and repeats the checks, and recording continues only after the checks pass and you tap Continue assessment.

- [ ] **F1 Incoming call.** Have the second phone call you; decline it. Repeat once and answer it, talk for 20 seconds, hang up.
- [ ] **F2 Notification.** Have the second phone send you a message; do not touch the banner. *Expected:* recording carries on (a banner alone does not hide the page). Then tap the banner and come back: the expected pause applies.
- [ ] **F3 Switching apps.** Go to the home screen, open another app for 30 seconds, come back.
- [ ] **F4 Locking the screen.** Press the side button, wait 30 seconds, unlock.
- [ ] **F5 Bluetooth headphones.** Connect headphones during recording, then disconnect them. *Expected:* recording carries on; cues move to the headphones and back to the speaker; if the sound stops, a message offers Resume coaching (capture screen) or Resume audio (routine player), and tapping it brings the cues back.
- [ ] **F6 Alarm.** Set a 1-minute timer in the Clock app before starting; let it ring during recording and dismiss it.
- [ ] **F7 Low Power Mode / Battery Saver.** Turn it on and run a full squat assessment. *Expected:* it completes; it may say tracking is slow; note whether the screen stays on (E1).
- [ ] **F8 Reload.** Pull down to reload (or use the reload button) during recording. *Expected:* Android Chrome may ask whether to leave the page first. The reloaded page opens "Resume your assessment" directly (the address carries `?resume=`): *Turn on camera and resume*, the checks run again, *Continue assessment*, and the saved reps are kept.
- [ ] **F9 Returning after hours.** Start a squat, do 3 reps, tap Exit > Leave. Come back after 2 or more hours, and once the next day. *Expected:* Assess offers the unfinished session and it resumes with the reps kept (sessions can be resumed for 72 hours).
- [ ] **F10 iPhone only, returning after a week.** Do not open MoveGuard in Safari for 8 days, then open it. *Expected:* your assessments are still there. Safari may delete website data that was not used for 7 days of Safari use; MoveGuard asks the browser to keep its data after onboarding, and Settings > Data shows the answer under "Storage in this browser". If the data is gone, record it together with that line (it does not apply to the Home Screen version from B3).

## G. Voice commands (microphone)

- [ ] **G1 Allow.** Settings > turn Voice commands on. On a capture screen tap the microphone button; allow the microphone. Say "pause", then tap the microphone again and say "resume", then "repeat". *Expected:* each command works; listening stops by itself after a few seconds; the button shows when it is listening.
- [ ] **G2 Online speech service.** If MoveGuard asks before using the browser's online speech service, read the notice and accept or decline. *Expected:* declining keeps voice commands off without breaking anything else.
- [ ] **G3 Deny.** Reset the microphone permission (iPhone: Settings > Safari > Microphone; Android: site settings), tap the microphone button and choose Don't Allow or Block. *Expected:* a calm message that voice commands are not available, the button shows a problem state, and every on-screen button still works.

## H. AI coach on a results page

- [ ] **H1 Notice.** On a results page tap Explain my results. *Expected:* the "Before you use the AI coach" notice appears first and lists what is sent (an anonymous summary of this assessment, never video, landmarks or your name). Accept it. *Expected:* an explanation appears within about 15 seconds.
- [ ] **H2 Listen.** Tap Listen. *Expected:* the explanation is spoken. Turn coaching off (Settings > Audio > Mute coaching), tap Listen again. *Expected:* nothing plays and a message says that nothing was sent or played because audio is muted.
- [ ] **H3 Offline.** Turn on Airplane mode and tap Explain my results. *Expected:* "The coach could not be reached. Check your connection and try again." (or similar), no endless spinner.

## I. Routine player sounds

- [ ] **I1 Cues.** Routine > Start routine. *Expected:* "If you feel pain, stop and rest." at the start. Mark a set complete: "Rest for N seconds."; when the rest timer runs out, "Rest over. Start the next set." (spoken by the phone's own voice, so it sounds different from the other cues); Skip rest says the same. Moving on says "Next exercise.", and the end says "Routine complete. Nice work."
- [ ] **I2 Spoken cues switch and volume.** Turn Spoken cues off: nothing is spoken. Turn it on: cues come back. Move the volume slider: loudness changes.
- [ ] **I3 iPhone Silent mode.** Turn Silent mode on (ring/silent switch or Action button) and repeat I1. Record whether the cues are heard. Then turn Silent mode off.
- [ ] **I4 Locked screen during a rest.** Lock the phone during a rest and unlock after the rest should have ended. *Expected:* the player shows the right state (rest over or the next set); note whether anything was spoken while locked.

## J. Offline reopen

- [ ] **J1** After at least one online visit and one assessment, turn on Airplane mode, close the browser tab (and the Home Screen app, if installed) and open the app URL again. *Expected:* the app opens, the dashboard, results, routine and progress show, and an offline note explains what needs a connection.
- [ ] **J2** Still offline, start a squat assessment. *Expected:* the camera checks and recording work (the tracking model was downloaded earlier) and the results appear.
- [ ] **J3** Turn Airplane mode off. *Expected:* the offline note goes away without a reload.

## K. Display settings

- [ ] **K1 Larger text.** iPhone: Settings > Display & Brightness > Text Size (largest); Android: Settings > Display > Font size (largest). Check the dashboard, a capture screen and a results page. *Expected:* no overlapping or cut-off text, no sideways scrolling.
- [ ] **K2 Dark mode.** Switch the phone to dark mode. *Expected:* the app follows it unless a theme was chosen in the app.
- [ ] **K3 Landscape capture.** Turn the phone sideways on the capture screen (running is often filmed this way). *Expected:* the picture, the main message and the Pause and Finish buttons are all visible.

## What emulation could not cover

The emulated runs used desktop Chrome 159 with an iPhone (390 x 844, landscape 844 x 390) or Android (412 x 915, 360 x 740, landscape 915 x 412) screen, touch input, a fake camera playing real recordings of other people, CPU and network throttling, and spies on speech, sound, wake lock and camera calls. They could not cover:

- **Your own movement.** The recordings show a half squat filmed at an angle, jump squats and jogging in place. The squat recording never holds still for the 3-second countdown, so a copy of the jump recording with a still start stood in for the squat. Scores from these clips say nothing about accuracy, and slow speeds (CPU throttling) left too few frames for a scored result.

- **Safari itself.** The "iPhone" runs were Chrome with an iPhone screen size and user agent. WebKit's camera, audio, speech, storage and service-worker behaviour were not tested at all.
- **Camera hardware and permission prompts.** The fake camera has no front or rear lens, so the rear-camera default was only checked from the request MoveGuard sends (it asks for the rear camera), and Flip was not exercised. Real permission dialogs, denial flows in Settings, autofocus and exposure were not seen.
- **Sound.** Cues were confirmed only by watching the calls that play them; nothing was heard. Speaker and Bluetooth routing, iPhone Silent mode, volume and the device voices were not tested.
- **Keeping the screen on.** MoveGuard asked for the screen wake lock during setup and recording, held it, and asked again after the page came back from the background; when the lock was refused it showed the "cannot keep the screen on" note. Whether a real screen actually stays on (E1), on iOS in particular, is untested.
- **Real interruptions.** Calls, notifications, alarms, switching apps and locking the screen were imitated with a hidden-page event and a stopped camera track. Real phones may also freeze or discard the page, or stop the camera without telling the page.
- **Offline reopen, in part.** The app reopened and worked offline from its service worker, but the emulated browser reports itself online after a reload, so the offline note after reopening (J1) was not seen.
- **Performance and heat.** Tracking ran on the computer's CPU with software graphics; a phone uses its GPU. Speeds measured here say nothing about a real phone, and Low Power Mode and Battery Saver cannot be emulated.
- **Microphone and voice commands**, the AI coach (no network keys in the local build) and Listen.
- **Notch, Dynamic Island, larger text settings, and Safari deleting unused website data after 7 days.**
