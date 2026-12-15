# MASTER DEVELOPMENT PROMPT — MOVEGUARD

> Verbatim copy of the product brief supplied by the project owner (2026-12-14). This file is the source of truth for scope. Do not edit; record decisions in docs/ARCHITECTURE.md instead.

## Premium Biomechanics, Sports Science & AI-Powered Injury Prevention Platform

**ROLE:** Act as a senior product architect, healthcare UX designer, creative developer, computer-vision engineer, full-stack developer, 3D technical artist and application security engineer.

**MISSION:** Design and build the complete MoveGuard digital product, consisting of a premium cinematic landing website and a fully functional main application at a separate URL.

Do not deliver a static mockup, a collection of disconnected screens, or a superficial frontend demonstration. Build a coherent, functional, maintainable product with real interactions, proper data handling, camera processing, audio support, and defensive security.

---

# PART 1 — UNDERSTAND THE PRODUCT BEFORE CODING

## 1.1 What is MoveGuard?

MoveGuard is an AI-powered movement screening and injury-prevention platform.

It helps students, athletes, gym-goers and physiotherapists identify potentially risky movement patterns before they lead to injuries.

The application uses a phone or computer camera to analyse human movement during activities such as:

- Jumping and landing.
- Squatting.
- Running.
- Other guided movement assessments.

It tracks body landmarks, analyses joint movement and movement patterns, explains potential risks in understandable language and recommends personalised corrective exercises.

The application creates a continuous improvement cycle:

**Scan → Analyse → Understand → Correct → Coach → Re-test → Track.**

It is a screening and movement-awareness product, not a medical diagnosis system.

## 1.2 Two separate website destinations

Build two distinct destinations.

**Destination A: MoveGuard Landing Website**

A premium, cinematic marketing and product-introduction experience.

Its purpose is to explain the product, demonstrate its capabilities, build trust and direct users to the actual application.

**Destination B: MoveGuard Main Application**

The actual working product, containing authentication, camera-based assessment, movement analysis, risk results, exercise routines, voice coaching, progress tracking and the Risk Passport.

Use separate environment-configurable URLs:

- `MOVEGUARD_LANDING_URL`
- `MOVEGUARD_APP_URL`

The main landing CTA must navigate to the configured application URL.

Never make the landing page a substitute for the application.

Never make the main application a marketing-only dashboard.

---

# PART 2 — DESIGN SYSTEM AND CREATIVE DIRECTION

## 2.1 Default colour palette: Soda Pop

Use the following exact colours as the default brand palette.

| Colour        | HEX     |
| ------------- | ------- |
| Pink          | #F62979 |
| Coral         | #F36B83 |
| Orange        | #FF8129 |
| Golden yellow | #F2B936 |
| Lemon         | #F7E75C |
| Mint          | #A5E7C4 |
| Teal          | #42BFA9 |
| Sky blue      | #55C5E2 |
| Periwinkle    | #858DE4 |
| Lavender      | #B88CE7 |
| Purple        | #743DC1 |
| Deep indigo   | #40349D |

### Colour usage rules

Do not use all 12 colours simultaneously in every section.

Establish a coherent colour system with:

- Warm ivory and soft neutral surfaces.
- Deep charcoal for primary text and dark surfaces.
- Teal and mint for positive movement feedback.
- Coral and pink for selected highlights.
- Amber and yellow for attention and caution.
- Blue and indigo for technical visualisation.
- Purple for selected secondary accents.

Risk indicators must use consistent, accessible meanings and must never depend on colour alone.

Do not use the palette as an excuse for rainbow gradients.

## 2.2 Typography

Create a deliberate typography system.

Use a carefully selected professional typeface combination.

Suggested direction:

- A refined editorial display typeface for major headlines.
- A highly readable sans-serif for interface text.
- A restrained monospace font for measurements, timestamps and technical measurements.

Do not automatically default to Inter, Geist or Space Grotesk.

Establish clear sizes, line heights, weights and responsive typography.

## 2.3 Visual personality

MoveGuard should feel like a combination of:

- A premium sports-science laboratory.
- A modern performance-analysis platform.
- A trustworthy healthcare technology product.
- A beautifully designed professional software product.

The website should look art-directed by a professional creative-development studio.

It should not resemble a generic AI-generated SaaS template.

---

# PART 3 — LANDING PAGE: CINEMATIC SWAYLINE-INSPIRED EXPERIENCE

## 3.1 Reference

Study:

[https://www.scrolltide.co/templates/swayline](https://www.scrolltide.co/templates/swayline)

Use the reference for its interaction principles:

- Real 3D hanging objects.
- Natural pendulum movement.
- Object interaction.
- A line-controlled visual wipe.
- Multiple content variations.
- Cinematic transitions.

Do not copy the original template's branding, graphics, text or complete composition.

Create an original MoveGuard interpretation.

The landing page must communicate human movement, biomechanics and injury prevention.

## 3.2 Main hero: The Movement Pendulum

Create a full-screen interactive hero.

The central object should be a sophisticated 3D biomechanical representation.

Recommended primary object:

A premium, scientifically informed anatomical knee-joint model combined with subtle motion-analysis markers.

Alternative: a sophisticated motion-analysis sensor pod connected to a 3D lower-limb movement representation.

The model must have realistic proportions, materials, depth and lighting.

It must not look like an emoji, flat icon or generic illustration.

### Hero composition

Display:

**Main headline:**

"Move better. Understand your movement."

**Supporting copy:**

"Understand how your body moves, identify potential movement risks and build better movement habits with intelligent, camera-based analysis."

Primary CTA: `Explore MoveGuard`

Secondary CTA: `See how it works`

The primary CTA navigates to the actual main application.

The secondary CTA scrolls to the product explanation section.

### 3.3 Pendulum movement

Suspend the 3D object from a thin, visible line.

Implement:

- Natural pendulum movement.
- Angular displacement.
- Inertia.
- Damped oscillation.
- Natural acceleration and deceleration.
- Subtle rotational movement.
- Cursor influence.
- Pointer and touchscreen dragging.
- Momentum after release.

The line must connect physically to the object.

Use an actual physics implementation or a properly simulated pendulum model.

Do not use a repetitive CSS rotation loop and call it physics.

### 3.4 The line is the wipe

This is the signature interaction.

Create two overlapping hero states.

**State A — Understanding movement**

Headline:

"Every movement tells a story."

Supporting text:

"Small changes in the way you move can reveal important information about your movement patterns."

**State B — Improving movement**

Headline:

"Turn insight into better movement."

Supporting text:

"Understand your movement, receive personalised guidance and track your progress over time."

As the pendulum swings:

1. Its line moves across the viewport.
2. The line controls the visual wipe.
3. State A gradually transitions into State B.
4. The 3D object remains physically connected to the line.
5. Reversing the swing reveals State A again.

Use a custom WebGL shader, dynamic clipping mask or an equivalent performant rendering approach.

The wipe must respond to the actual pendulum position, not an unrelated autoplay timeline.

### 3.5 User interaction

Allow visitors to:

- Grab the object.
- Drag it.
- Release it.
- Observe natural momentum.
- Click to initiate an interaction.
- Switch between visual variations.
- Use touch gestures on mobile.

Provide tactile feedback without excessive interface decoration.

Do not allow this decorative interaction to obstruct navigation or the primary CTA.

## 3.6 Eight MoveGuard variations

Adapt the original eight-variation concept into eight genuine MoveGuard capabilities.

Create these eight variations:

1. **Jump & Landing Analysis** — A 3D lower-limb biomechanical model showing landing movement.
2. **Squat Mechanics** — A 3D lower-body movement representation.
3. **Running Analysis** — A dynamic 3D running movement model.
4. **Knee Alignment** — A joint-alignment visualisation.
5. **Movement Symmetry** — A balanced left/right movement representation.
6. **Fatigue & Form Drift** — A model illustrating changes in movement quality over time.
7. **Live Movement Coaching** — A movement model with real-time feedback indicators.
8. **Progress & Risk Passport** — A connected visualisation of assessment history and progress.

Each variation must have:

- Its own 3D visual object or distinct 3D configuration.
- Its own headline.
- Its own supporting text.
- Its own carefully chosen accent treatment.
- A meaningful relationship to the relevant MoveGuard capability.

Changing a category must transition the 3D object naturally.

Do not simply swap static images.

Do not claim that an animation is a live analysis of the visitor's body.

Include a clear action to enter the actual application.

---

# PART 4 — SECOND SIGNATURE EXPERIENCE: SCROLL-DRIVEN 3D TRANSFORMATION

This section is mandatory.

Create a continuous cinematic 3D experience explaining how MoveGuard turns camera input into useful movement insights.

Use a 3D smartphone camera device as the original object.

## Stage 1 — The camera

Show a fully assembled premium smartphone/camera device.

Headline:

"Everything starts with movement."

Supporting copy:

"MoveGuard uses your camera to understand how your body moves."

The device must be visually recognisable and fully assembled.

## Stage 2 — Exploded view

As the visitor scrolls:

Gradually separate the device into its major components:

- Camera lens.
- Lens assembly.
- Image sensor representation.
- Processing module.
- Outer casing.
- Supporting electronic components.

Maintain realistic relative positions.

Use technical connector lines and carefully designed labels.

The components must move continuously rather than disappearing.

## Stage 3 — Movement intelligence

Transform the camera components into a visual representation of the MoveGuard processing pipeline.

Show the evolution:

Camera input → Human pose tracking → 33 landmarks → Movement features → Risk model → Explanation.

Visualise a human movement skeleton with clearly identifiable joints.

Show the 33-point pose-tracking concept.

The model should communicate how body movement becomes structured data.

## Stage 4 — Connected MoveGuard experience

Transform the separated components into a complete visual representation of MoveGuard.

The final composition should include:

- Human pose skeleton.
- Movement measurements.
- Risk assessment interface.
- Exercise recommendation visual.
- Progress tracking representation.
- Risk Passport preview.

Headline:

"From movement to meaningful insight."

Supporting text:

"Understand your movement patterns, build better habits and track your progress through one connected experience."

## Scroll behaviour

- Pin the 3D canvas during the experience.
- Link transformation progress to scroll position.
- Support smooth forward and reverse transitions.
- Use continuously interpolated object positions.
- Maintain consistent camera movement.
- Reveal text and labels at appropriate points.
- Prevent sudden jumps.
- Do not hijack normal scrolling.
- Provide a reduced-motion alternative.

This must be an actual 3D transformation.

Do not replace it with a sequence of unrelated images, GIFs or video frames.

---

# PART 5 — COMPLETE LANDING PAGE STRUCTURE

The following sections must be implemented.

## Section 1: Navigation

Include:

- MoveGuard logo.
- Home.
- How it works.
- Features.
- Movement analysis.
- Privacy.
- About.
- FAQ.
- Sign in.
- Get started.

The header should be transparent over the initial hero and transition appropriately when scrolling.

The primary action should navigate to the main application.

Use a responsive mobile navigation menu.

## Section 2: Cinematic hero

Implement the complete pendulum experience.

## Section 3: 3D transformation

Implement the four-stage scroll-controlled transformation.

## Section 4: Why MoveGuard?

Explain the problem:

- Movement mistakes can accumulate.
- People frequently train without objective movement feedback.
- Traditional movement assessments are difficult to scale.
- One-off assessments do not always provide continuous feedback.
- People need a way to understand and improve movement patterns.

Use meaningful editorial layouts and visual explanations.

Do not invent statistics.

## Section 5: Core capabilities

Present:

- Full-body movement tracking.
- Jump-landing assessment.
- Squat assessment.
- Running analysis.
- Knee alignment.
- Left/right movement asymmetry.
- Landing mechanics.
- Fatigue-related movement changes.
- Personalised corrective exercises.
- Live audio coaching.
- Reassessment and progress tracking.

Use an intentionally varied layout.

Avoid repeating identical cards.

## Section 6: Product demonstration

Create an actual interactive MoveGuard product demonstration.

Display a simulated movement-analysis session with clearly labelled demonstration data.

Include:

- Human pose skeleton.
- Body landmark indicators.
- Movement timeline.
- Knee alignment measurement.
- Left/right movement distribution.
- Landing analysis.
- Risk indicator.
- Confidence indicator.

The user should be able to interact with the demonstration.

Clearly distinguish demonstration data from actual user assessments.

## Section 7: How it works

Explain:

1. Set up the camera.
2. Perform a guided movement.
3. Allow the system to track your body.
4. Review the analysis.
5. Follow corrective exercises.
6. Re-test and track progress.

## Section 8: Privacy and responsible AI

Explain:

- On-device video processing.
- Keypoint-based analysis.
- No unnecessary video uploads.
- Transparent confidence scoring.
- User control over data.
- Physiotherapist involvement.

Do not claim privacy or medical certifications that have not been established.

## Section 9: Final CTA

Headline:

"Your movement deserves attention."

Supporting text:

"Start understanding how you move and take a more informed approach to movement improvement."

Primary CTA: `Start with MoveGuard`

Navigate to the main application URL.

## Section 10: FAQ

Create accessible expandable questions covering:

- What is MoveGuard?
- How does movement tracking work?
- Which movements can be assessed?
- Does the application need a camera?
- Does video leave the device?
- What does the risk score mean?
- What happens when tracking confidence is low?
- Can physiotherapists review results?
- Is MoveGuard a medical diagnosis tool?
- How can I delete my data?

Use accurate answers grounded in the actual implementation.

## Section 11: Footer

Include:

- Brand.
- Navigation.
- Product links.
- Privacy policy.
- Terms of service.
- Contact information.
- Copyright.
- Social links where real accounts exist.

Do not invent contact information or social accounts.

---

# PART 6 — MAIN MOVEGUARD APPLICATION

The main application is the most important functional component.

It must be a real working product, not a dashboard that merely resembles one.

## 6.1 Authentication

Build:

- Sign up.
- Login.
- Logout.
- Password reset.
- Password visibility toggle.
- Session persistence.
- Authentication error handling.
- Appropriate user consent.

Use Firebase Authentication.

Implement secure session handling and server-side authorization.

## 6.2 User onboarding

After login, introduce users to the application.

Collect only information genuinely needed for the application.

Provide:

- Welcome screen.
- Basic profile setup.
- Experience and activity context.
- Camera permission explanation.
- Microphone permission explanation.
- Privacy explanation.
- Movement assessment introduction.

Do not request unnecessary sensitive information.

## 6.3 Main dashboard

Create a polished dashboard containing:

- Welcome message.
- Start new assessment.
- Last assessment.
- Latest movement score.
- Confidence level.
- Progress overview.
- Recommended routine.
- Upcoming reassessment.
- Exercise adherence.
- Recent activity.

Use real user data.

If there is no assessment history, display a useful empty state and a clear first-assessment CTA.

Never generate fake historical results.

## 6.4 Assessment selection

Allow users to select:

- Jump landing.
- Squat.
- Running.
- Additional supported movement assessments.

Each assessment must explain:

- What will be measured.
- How to position the camera.
- How to perform the movement.
- Approximate assessment duration.
- Relevant safety considerations.

## 6.5 Camera setup and body visibility

This is one of the most important parts of the entire product.

The computer-vision system must accurately capture and track the person's body.

The system must not begin an assessment until camera quality and body visibility are adequate.

### Camera requirements

- Request camera permission explicitly.
- Use the rear camera when available on mobile for suitable full-body framing, with an option to switch cameras.
- Support front and rear cameras where available.
- Display a live camera preview.
- Provide a full-body framing guide.
- Display a body-position guide.
- Detect whether the person is too close or too far.
- Detect whether the head, shoulders, arms, torso, knees, ankles or feet are outside the frame.
- Detect insufficient lighting.
- Detect poor framing.
- Detect severe occlusion.
- Detect camera movement where possible.
- Detect when the person leaves the frame.
- Check whether landmarks are sufficiently stable.

### Body tracking requirements

Use MediaPipe BlazePose or an equivalent supported pose-tracking implementation.

Track all 33 body landmarks.

The system must:

- Track left and right body sides independently.
- Track arms and legs.
- Track shoulders, elbows and wrists.
- Track hips.
- Track knees and ankles.
- Track feet and other available landmarks.
- Maintain temporal continuity.
- Handle temporary landmark loss.
- Smooth tracking without hiding real movement changes.
- Detect confidence degradation.
- Distinguish an actual movement change from a tracking failure.

The system must pay particular attention to the lower limbs because knee alignment, landing mechanics and left/right asymmetry are central to MoveGuard.

### Quality gate

Before an assessment begins, validate:

1. Full body visible.
2. Camera angle suitable for the selected assessment.
3. Sufficient lighting.
4. Adequate landmark confidence.
5. Stable framing.
6. Person correctly positioned.

If a check fails, explain the exact issue and show how to correct it.

Do not silently proceed with unreliable tracking.

### Important camera-angle limitation

Some movements cannot be reliably assessed from every 2D camera angle.

Use guided camera positions and explain when a second view is required.

Do not pretend that a single 2D camera provides perfect 3D biomechanics.

---

# PART 7 — MOVEMENT ANALYSIS ENGINE

## 7.1 Feature extraction

Extract relevant movement features from pose landmarks.

Include:

- Knee-in angle.
- Knee flexion.
- Hip and knee alignment.
- Left/right movement asymmetry.
- Landing stiffness indicators.
- Time to stabilise.
- Trunk lean.
- Movement range.
- Movement consistency.
- Fatigue-related form drift.

Calculate features using appropriate geometry and temporal analysis.

Use NumPy/SciPy where applicable.

Do not invent measurements when landmarks are unavailable.

## 7.2 Personal baseline

Allow users to establish their own movement baseline.

Compare future assessments against that baseline.

Track:

- Changes in movement quality.
- Changes in asymmetry.
- Changes in movement range.
- Fatigue-related form breakdown.
- Progress across assessments.

Do not compare every user against one universal ideal movement pattern.

## 7.3 Risk scoring

Implement the Adaption-trained risk model according to the project architecture.

The output should include:

- Risk score from 0–100.
- Risk category.
- Movement error tags.
- Confidence level.
- Relevant measurement explanations.

The model must not return fabricated certainty.

If the model has insufficient confidence, request a retake.

The numerical score must be accompanied by a clear explanation of its limitations.

Do not describe the score as a probability of injury unless the model has been specifically validated for that interpretation.

---

# PART 8 — RESULTS AND EXPLANATIONS

Create a detailed but understandable assessment-results screen.

Include:

- Overall risk score.
- Confidence indicator.
- Detected movement patterns.
- Annotated skeleton replay.
- Important movement frames.
- Knee alignment measurements.
- Left/right movement distribution.
- Landing mechanics.
- Trunk lean.
- Baseline comparison.
- Suggested next steps.

Allow users to replay the relevant movement.

Use clear labels and contextual explanations.

Example explanation:

"Your left knee moved inward during the landing phase. Review the movement demonstration and the recommended exercises."

Do not use alarming language.

Do not present a screening result as a diagnosis.

If pain, swelling or an existing injury is reported, encourage the user to consult a qualified healthcare professional rather than relying on the application.

---

# PART 9 — EXERCISE PLANNER

Create a personalised exercise-planning system.

The planner must select exercises from a vetted, structured exercise library.

Each exercise should contain:

- Exercise name.
- Demonstration.
- Description.
- Target movement pattern.
- Instructions.
- Repetitions.
- Sets.
- Rest duration.
- Relevant precautions.
- Completion tracking.

Create the six-minute corrective routine described in the project concept.

The exercise planner must use approved rules and structured data.

Gemini must not invent medical treatments or unrestricted exercise prescriptions.

The user should be able to:

- Start a routine.
- View each exercise.
- Follow the instructions.
- Mark completion.
- Pause and resume.
- Track adherence.

---

# PART 10 — MICROPHONE AND AUDIO EXPERIENCE

MoveGuard must support voice-based interaction and audio coaching.

Separate microphone input from speaker output.

### Microphone functionality

- Ask for permission only when a microphone-dependent feature is activated.
- Provide a clear microphone-active indicator.
- Support appropriate voice commands where implemented.
- Handle permission denial.
- Handle microphone disconnection.
- Handle browser and device compatibility differences.
- Provide a non-voice alternative for every essential interaction.

### Voice coaching

Use ElevenLabs or the configured speech provider for audio output.

Support short, relevant movement cues.

Examples:

- "Keep your knees aligned."
- "Maintain a controlled movement."
- "Try a softer landing."
- "Good, that movement was more consistent."

Audio coaching must be synchronised with the relevant assessment or exercise.

Do not play instructions over important spoken explanations.

Allow users to mute coaching, adjust volume and select a supported voice.

### Audio privacy

Do not continuously record conversations.

Do not upload microphone recordings by default.

Process voice commands using an appropriate privacy-conscious implementation.

Clearly explain any audio processing that requires an external service.

---

# PART 11 — PROGRESS TRACKING AND RISK PASSPORT

## 11.1 Progress

Build a detailed progress section.

Include:

- Assessment history.
- Risk-score trends.
- Movement measurement trends.
- Exercise completion.
- Routine adherence.
- Baseline comparisons.
- Reassessment reminders.

Use charts only when actual data exists.

Clearly label missing data.

## 11.2 Risk Passport

Create a shareable, professional report.

Include:

- User-approved identifying information.
- Assessment date.
- Assessment type.
- Relevant measurements.
- Risk category.
- Confidence level.
- Movement observations.
- Progress comparison.
- Completed routines.

Provide:

- View report.
- Download report.
- Share with physiotherapist.
- Revoke access where applicable.

The Risk Passport must not expose private information without explicit user permission.

## 11.3 Physiotherapist dashboard

Create a separate role-based interface for authorised physiotherapists.

Include:

- Patient or athlete list.
- Shared Risk Passports.
- Assessment history.
- Movement trends.
- Clinician notes.
- Routine assignment.
- Review and override capabilities.

Only authorised clinicians should access this information.

Do not invent professional credentials or claim that a user is a verified physiotherapist without an actual verification process.

---

# PART 12 — APPLICATION DESIGN AND UI COMPONENTS

Apply the same MoveGuard brand identity throughout the main application.

However, the application must prioritise clarity and usability over marketing-style animations.

Create:

- Professional dashboard.
- Clear side navigation on desktop.
- Mobile navigation.
- Assessment progress indicators.
- Measurement cards where appropriate.
- Accessible charts.
- Consistent buttons.
- Contextual tooltips.
- Meaningful empty states.
- Clear error states.
- Appropriate confirmation dialogs.

Avoid filling every screen with cards.

The camera assessment screen should be especially clean and distraction-free.

The live camera preview, body skeleton and movement guidance must receive visual priority.

---

# PART 13 — SPECIFIC LIGHT/DARK MODE TOGGLE

Implement the custom pill-shaped theme switch specified below.

This is a bespoke branded component, not a generic theme toggle.

### Track

- Horizontal pill shape.
- Subtle recessed rim.
- Dark charcoal/slate background in dark mode.
- Crisp off-white/light-grey background in light mode.
- Smooth colour interpolation.

### Circular sliding thumb

- Slides from left in dark mode to right in light mode.
- Circular design.
- Subtle rim highlight.
- Smooth tactile motion.

### Dot-matrix moon

In dark mode:

- White circular-dot crescent moon.
- Small star dots.
- Cool blue/violet rim highlight.
- Dark circular thumb background.

### Particle morph

During transition:

- Dots dynamically scatter and swirl.
- Dots move through a warm amber/violet glow.
- An intermediate sunrise motif appears.
- Dots reorganise into the sun pattern.

### Dot-matrix sun

In light mode:

- Bright white circular thumb.
- Dark charcoal dot-matrix sun.
- Radiating ray dots.
- Subtle warm amber outer glow.

### Animation

- Approximately 500–700 ms.
- Smooth easing.
- Reversible animation.
- Actual particle movement.
- No simple crossfade between two ordinary SVG icons.

### Accessibility

- Keyboard support.
- Visible focus.
- Screen-reader labels.
- Correct accessible state.
- Reduced-motion support.

### Persistence

- Save theme preference.
- Restore it on subsequent visits.
- Prevent initial theme flashing.
- Apply theme consistently to the landing page and application where appropriate.

---

# PART 14 — ANIMATION SYSTEM

## Required reference technologies

Anime.js:

[https://animejs.com/](https://animejs.com/)

Scrolltide:

[https://www.scrolltide.co/](https://www.scrolltide.co/)

Use Anime.js v4 as the primary animation orchestration library.

Use Three.js and React Three Fiber for 3D rendering.

Use a physics simulation for the pendulum.

### Anime.js responsibilities

Use Anime.js for:

- Hero transitions.
- Coordinated timelines.
- Scroll-linked section animations.
- Text reveals.
- Particle movement.
- Dot-matrix theme transitions.
- Navigation interactions.
- Component transitions.
- Carefully controlled micro-interactions.

Use the documented Anime.js timeline and scroll APIs.

Use its draggable functionality where appropriate, while ensuring the 3D object's actual physical response is handled by the pendulum simulation.

### 3D responsibilities

Use Three.js / React Three Fiber for:

- 3D objects.
- Materials.
- Lighting.
- Camera movement.
- Exploded views.
- Object transformations.
- Visual wipe integration.
- Human movement visualisations.

### Animation quality rules

Every animation must serve a purpose.

Avoid:

- Unnecessary bouncing.
- Constant movement everywhere.
- Excessive parallax.
- Random floating objects.
- Long transitions that delay user actions.
- Animations that interfere with camera tracking.
- Scroll hijacking.

Animations must remain smooth and reversible where required.

Respect reduced-motion preferences.

Do not animate decorative elements at the expense of actual application responsiveness.

---

# PART 15 — THE 30 ANTI-VIBECODING DESIGN RULES

The following are mandatory quality constraints.

Avoid the following generic design patterns:

1. Harsh gradients.
2. Unnecessary Lucide icons.
3. Pure-white backgrounds everywhere.
4. Rainbow colouring.
5. Excessive drop shadows.
6. Repetitive three-feature-card layouts.
7. Unnecessary emojis.
8. Liquid-glass effects everywhere.
9. Excessive em-dash usage.
10. Automatically defaulting to Inter, Geist or Space Grotesk.
11. Decorative coloured left stripes.
12. Fake testimonials.
13. Generic bento grids everywhere.
14. Unnecessary terminal windows.
15. Generic "It's not X, it's Y" marketing copy.
16. Repetitive checkmark bullets.
17. Arbitrary three-tier pricing sections.
18. Landing pages without a genuine product demonstration.
19. Excessively soft corner radii.
20. Generic purple-and-black AI aesthetics.
21. Skeleton loaders used unnecessarily.
22. Decorative radial orbs.
23. Random dot grids.
24. Sparkle icons without purpose.
25. Meaningless animated arrows.
26. Missing terms of service.
27. Missing privacy policy.
28. Excessive hover animations.
29. Neon colours everywhere.
30. Generic pastel colouring without a defined system.

These rules do not prohibit purposeful use of a particular component.

For example, a genuine product demonstration, useful dot-matrix visualisation or appropriately rounded control is allowed.

The goal is intentional design rather than arbitrary avoidance.

### Quality expectations

- Every section must have its own composition.
- Maintain a consistent visual identity.
- Use meaningful whitespace.
- Make typography expressive but readable.
- Use real visual assets.
- Use realistic 3D models.
- Avoid repetitive layouts.
- Avoid filler content.
- Make every element purposeful.

---

# PART 16 — ESSENTIAL WEBSITE FUNCTIONALITY

Implement the following features wherever relevant.

| Feature             | Requirement                           |
| ------------------- | ------------------------------------- |
| Dark mode           | Custom dot-matrix toggle              |
| Cookie banner       | Simple, unobtrusive consent interface |
| Site search         | Search relevant website content       |
| Back to top         | Appears when appropriate              |
| Mobile menus        | Fully functional                      |
| Loading animations  | Contextual and lightweight            |
| Hover states        | Consistent feedback                   |
| Scroll progress     | Shows reading progress                |
| Copy button         | Copies relevant content               |
| Print stylesheet    | Clean printable reports               |
| Sticky headers      | No obstruction of content             |
| Skip to content     | Keyboard accessibility                |
| Password visibility | Show/hide password                    |
| UTM tracking        | Privacy-conscious attribution         |
| Form success        | Clear success confirmation            |
| Form errors         | Useful validation                     |
| Confirmation modals | Important actions                     |
| Last updated        | Accurate dates                        |
| Expandable FAQ      | Accessible disclosure                 |
| Floating contact    | Genuine support contact               |

Additional requirements:

- Proper 404 page.
- Error boundary.
- Offline or connection-loss handling where supported.
- Browser compatibility.
- Proper favicon.
- Custom loading screen.
- Page metadata.
- Social sharing metadata.
- Accessible form labels.
- Appropriate focus states.
- Keyboard navigation.

---

# PART 17 — MOBILE INTERRUPTION AND SESSION RECOVERY

The product relies on camera and audio sessions.

It must be designed for real mobile-device interruptions.

Handle:

1. Incoming phone calls.
2. Notifications.
3. Authentication interruptions.
4. Camera permission failures.
5. Microphone permission failures.
6. Switching applications.
7. Browser tab switching.
8. Operating-system suspension.
9. Bluetooth/audio disconnection.
10. Alarms.
11. Low Power Mode.
12. Low battery.
13. Device shutdown.
14. Returning after several days.

### Required behaviour

- Pause the assessment when camera access is interrupted.
- Never pretend that tracking continued while the camera was unavailable.
- Preserve the latest safely recorded assessment state.
- Preserve completed repetitions.
- Resume only after camera and tracking quality are revalidated.
- Reinitialise audio appropriately.
- Prevent duplicate submissions.
- Avoid corrupted assessment records.
- Distinguish paused, interrupted, failed and completed sessions.
- Recover unfinished sessions appropriately.
- Explain when a fresh assessment is necessary.

Persist data at meaningful checkpoints.

Do not rely exclusively on in-memory state.

Use platform-specific lifecycle handling where native mobile applications are implemented.

For browsers, handle visibility changes, page suspension and camera-track termination.

---

# PART 18 — SECURITY AND PRIVACY

Security is a core implementation requirement, not a final polishing step.

The application must be developed defensively against common web, API, authentication and data-access vulnerabilities.

### Authentication

- Secure authentication flows.
- Proper session validation.
- Server-side authorization.
- Secure token handling.
- Protection against authentication bypass.
- Appropriate rate limits.
- Secure password reset.
- Session expiration and revocation.

### API security

- Server-side input validation.
- Output encoding.
- Protection against injection vulnerabilities.
- Request-size limits.
- Rate limiting.
- Safe error messages.
- Appropriate access controls.
- Secure API configuration.

### Database security

- Firebase security rules.
- Role-based access.
- User ownership checks.
- Clinician access restrictions.
- Protection against unauthorized record access.
- Validation of every privileged operation.

### Web security

- Appropriate content security policy.
- Secure HTTP headers.
- CSRF protection where applicable.
- Safe file processing.
- Dependency vulnerability checks.
- Secure WebSocket authentication and authorization.
- No exposed secret keys.
- No sensitive data in browser logs.

### AI and model security

- Validate model inputs.
- Validate model outputs.
- Do not blindly trust generated explanations.
- Use structured outputs.
- Restrict exercise recommendations to the vetted library.
- Prevent model-generated medical claims from bypassing application rules.

### Privacy

- Video remains on the device.
- Only required keypoint and feature data may be transmitted.
- No raw video uploads by default.
- Do not store microphone recordings by default.
- Obtain clear consent.
- Allow users to delete their data.
- Secure Risk Passport sharing.
- Provide access revocation.
- Minimise collection of personal information.

Never claim that a system is fully secure or immune to attacks.

Perform appropriate testing and document remaining risks.

---

# PART 19 — TECHNICAL ARCHITECTURE

Preserve the original MoveGuard technical architecture.

## Landing page and main web application

- React.
- TypeScript.
- Vite or Next.js.
- Responsive CSS architecture.
- Anime.js v4.
- Three.js.
- React Three Fiber.
- Drei.

Keep the landing and application routes or deployments clearly separated.

## Movement processing

Original intended stack:

- MediaPipe BlazePose.
- 33 body landmarks.
- TensorFlow Lite.
- NumPy.
- SciPy.
- On-device feature extraction.

For the browser-based application, select a compatible browser implementation of the pose model.

Do not assume that native TensorFlow Lite code can execute directly in a browser.

Keep the feature definitions and model behaviour consistent between web and native implementations.

## Backend

- FastAPI.
- Python.
- Structured REST APIs.
- Authenticated endpoints.
- Assessment processing.
- Exercise planner.
- Physiotherapist dashboard endpoints.

## AI

- Adaption-trained risk model.
- Gemini API for grounded explanations.
- ElevenLabs for voice output.

## Database

- Firebase Authentication.
- Firebase Firestore.
- Role-based access.
- Assessment sessions.
- Movement keypoints.
- Personal baselines.
- Exercise routines.
- Progress records.
- Risk Passports.

## Hosting

- Google Cloud Run.
- Secure environment configuration.
- Appropriate logging.
- Monitoring.
- Scalable backend deployment.

## Architecture principle

Separate:

1. Camera capture.
2. Pose estimation.
3. Feature extraction.
4. Risk scoring.
5. Explanation.
6. Exercise planning.
7. Audio coaching.
8. Persistence.
9. Reporting.

Do not combine all application logic into one oversized component.

Use modular, maintainable code.

---

# PART 20 — DATA, MODEL AND TESTING REQUIREMENTS

Follow the intended model-development plan.

The project presentation proposes:

- Public movement datasets such as UI-PRMD and KIMORE.
- Approximately 400 clips from approximately 40 volunteers.
- Physiotherapist-labelled movement errors.
- Approximately 60 frames per analysis window.
- A compact temporal model using 1D-CNN or GRU.
- Three risk classes.
- Multi-label movement-error tags.
- Person-level train/test separation.
- Leave-one-person-out evaluation.
- Confidence calibration.

These are proposed development targets, not already completed model results.

Do not invent a trained model or claim validated accuracy if the model has not been trained and tested.

When the real model is unavailable:

- Implement a clearly labelled development/demo mode.
- Keep the model integration interface ready.
- Never fabricate a production risk score.
- Display unavailable functionality honestly.

Testing should include:

- Camera-angle variation.
- Lighting variation.
- Different clothing.
- Occlusion.
- Different body proportions.
- Landmark loss.
- Tracking stability.
- Movement replay consistency.
- Model confidence.
- User-level data isolation.

---

# PART 21 — RESPONSIVENESS AND ACCESSIBILITY

## Desktop

Deliver the full cinematic experience.

Support:

- Large-scale 3D.
- Pointer interaction.
- Pendulum dragging.
- Full scroll-driven transformation.
- Detailed dashboards.

## Tablet

Adapt:

- Camera framing.
- 3D object scale.
- Typography.
- Navigation.
- Touch interaction.

## Mobile

Prioritise usability and reliability.

Support:

- Touch interactions.
- Camera permissions.
- Microphone permissions.
- Full-body framing.
- Responsive skeleton overlays.
- Reduced-complexity 3D rendering.
- Proper mobile navigation.
- Session recovery.

Do not simply shrink the desktop interface.

### Accessibility

- Keyboard navigation.
- Visible focus.
- Screen-reader labels.
- Appropriate contrast.
- Reduced-motion support.
- Non-colour-only risk indicators.
- Accessible form validation.
- Alternative ways to interact without voice.

---

# PART 22 — LOADING, ERROR AND EMPTY STATES

Implement meaningful states for every major operation.

Examples:

**Camera initialisation:** Explain that the camera is being prepared.

**Pose model loading:** Show a clear progress state.

**Tracking unavailable:** Explain the tracking problem.

**Low confidence:** Request a retake.

**Network unavailable:** Explain what can continue offline.

**Assessment interrupted:** Show a recovery option.

**No assessment history:** Show a first-assessment action.

**No clinician connection:** Explain how sharing works.

**Exercise unavailable:** Show a useful fallback.

Do not use fake progress percentages.

Do not leave blank screens.

Do not show infinite loaders.

Do not display successful states before operations actually succeed.

---

# PART 23 — IMPLEMENTATION RULES FOR THE CODING AGENT

Follow these rules throughout development.

1. Inspect the repository before changing files.
2. Identify the existing framework and dependencies.
3. Preserve existing working functionality.
4. Do not overwrite unrelated project files.
5. Create a clear component architecture.
6. Use reusable design tokens.
7. Keep business logic separate from presentation.
8. Use typed data structures.
9. Use environment variables for secrets and deployment configuration.
10. Do not hardcode fake API responses as production functionality.
11. Do not invent backend endpoints.
12. Do not leave buttons without actions.
13. Do not leave navigation links pointing nowhere.
14. Do not use missing image or model paths.
15. Do not silently replace requested 3D interactions with static images.
16. Do not claim that camera tracking works without testing it.
17. Do not claim that AI analysis works without a connected model.
18. Do not fabricate assessment history.
19. Do not generate fake testimonials or medical statistics.
20. Document anything requiring external credentials or services.

If a required service is not configured, implement a clean integration boundary and a clearly labelled unavailable/demo state.

Do not simulate successful production behaviour.

---

# PART 24 — FINAL ACCEPTANCE CHECKLIST

The project is not complete until the following have been checked.

## Landing page

- [ ] Original MoveGuard branding.
- [ ] Soda Pop palette implemented.
- [ ] Professional typography.
- [ ] Responsive navigation.
- [ ] Working hero CTA.
- [ ] Real interactive 3D pendulum.
- [ ] Pendulum line controls the wipe.
- [ ] Eight MoveGuard variations.
- [ ] Full 3D scroll transformation.
- [ ] Reversible scroll behaviour.
- [ ] Interactive product demonstration.
- [ ] Privacy section.
- [ ] FAQ.
- [ ] Footer.
- [ ] Cookie preferences.
- [ ] Dark/light mode.
- [ ] Mobile layout.

## Main application

- [ ] Separate main URL.
- [ ] Authentication.
- [ ] Onboarding.
- [ ] Camera permission flow.
- [ ] Microphone permission flow.
- [ ] Full-body tracking.
- [ ] All 33 pose landmarks.
- [ ] Camera quality gate.
- [ ] Movement assessment selection.
- [ ] Movement feature extraction.
- [ ] Risk scoring integration.
- [ ] Confidence validation.
- [ ] Results visualisation.
- [ ] Personalised exercise routines.
- [ ] Audio coaching.
- [ ] Progress tracking.
- [ ] Risk Passport.
- [ ] Physiotherapist dashboard.
- [ ] User data controls.

## Reliability and security

- [ ] Mobile interruption handling.
- [ ] Assessment recovery.
- [ ] Camera failure handling.
- [ ] Audio failure handling.
- [ ] Network failure handling.
- [ ] Authentication security.
- [ ] Database access controls.
- [ ] API validation.
- [ ] Secure configuration.
- [ ] Data deletion.
- [ ] Accessibility.
- [ ] Reduced-motion support.

## Technical quality

- [ ] No broken routes.
- [ ] No dead buttons.
- [ ] No missing assets.
- [ ] No critical console errors.
- [ ] No fabricated production data.
- [ ] No unhandled permission failures.
- [ ] No broken responsive layouts.
- [ ] No unnecessary performance bottlenecks.
- [ ] No fake 3D functionality.
- [ ] No incomplete loading states.

---

# PART 25 — FINAL CREATIVE DIRECTION

Create MoveGuard as an award-worthy sports-science and healthcare technology product.

The landing page should make people curious through its cinematic 3D movement experiences.

The main application should make people confident through its accuracy, usability, transparency and reliable movement analysis.

The 3D pendulum must become the signature brand interaction.

The scroll-driven transformation must explain how camera input becomes movement intelligence.

The main application must deliver the actual product experience.

The Soda Pop palette must create a recognisable brand identity without sacrificing healthcare credibility.

The entire website must feel professionally designed, engineered and tested.

**Do not prioritise visual spectacle over working functionality. Do not prioritise functionality at the expense of thoughtful design. Deliver both.**

Build the complete product, not merely a homepage.

**Begin by inspecting the existing project, defining the architecture and identifying required assets and integrations. Then implement, test and refine the complete experience.**

Reference Documentation:

- https://www.scrolltide.co/#t-swayline
- https://animejs.com/
- https://threejs.org/
- https://developers.google.com/edge/mediapipe/solutions/vision/pose_landmarker
