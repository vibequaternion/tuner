Build a web guitar tuner: a static site for GitHub Pages that runs in the browser on phones and desktops. The core goal is to show, quickly and steadily, which way to turn the peg, and to look beautiful doing it.

## Stack
- Plain HTML/CSS/JS (ES modules). No build step, backend, CDN or runtime dependencies. Dev dependencies for tests are fine.
- All paths must be relative, including the AudioWorklet module: the site will live at /<repo>/, not at the domain root.
- Audio never leaves the device. No analytics.

## Audio and pitch detection
- getUserMedia with echoCancellation, noiseSuppression and autoGainControl set to false. If the browser ignores them, keep working.
- Start the AudioContext from a "Start" button (required by iOS Safari). Read the actual sampleRate from the context; do not hardcode it.
- Capture through an AudioWorklet. Heavy computation must not block the audio thread or rendering.
- Algorithm: McLeod Pitch Method or YIN with parabolic interpolation. Do not use FFT peak picking: it is not accurate enough on the low strings. Window of about 85 ms (4096 samples at 48 kHz), a new estimate every 20–30 ms, range 60–1000 Hz.
- Handle octave errors: on a phone mic, the fundamental of the low E is often weaker than its overtones.
- Gate out silence and noise by level and detector confidence. Remove outliers with a median filter, then apply light smoothing in cents. The first ~50–100 ms after a pluck must not jerk the indicator.
- Keep the detector a pure function, (samples, sampleRate) -> {freq, confidence}, separate from the UI.

## Features
- Automatic string detection with hysteresis so the selection does not jump, plus manual string lock by tapping.
- Tunings: Standard, Drop D, Eb, D Standard, DADGAD, Open G. Also a chromatic mode.
- A4 calibration from 430 to 450 Hz, default 440.
- "In tune" means within ±3 cents for at least 0.6 s. The string gets a check mark; when all six are done, celebrate it beautifully.
- Confirm with visuals and vibration only, no sound: it would feed back into the mic.
- Persist settings in localStorage. Keep the screen awake (Wake Lock, where supported).
- Clear states for: mic permission denied, no mic found, unsupported browser, silence.

## Localization
- Full English and Russian UI. No user-facing strings hardcoded in markup or logic: keep them in one dictionary per language, so that adding a language means adding one file.
- On first visit, use Russian if the browser's preferred language is Russian, otherwise English. Provide a visible EN/RU switch that applies instantly, without a reload or interrupting the mic, and remember the choice.
- Localize everything: errors, hints, tuning names where appropriate, aria-labels, page title and meta description. Update the html lang attribute.
- Note names stay as letters (E, A, D…) in both languages. Format numbers by locale.
- Write natural Russian, not a literal translation: the peg directions are «подтяни» (tune up) and «ослабь» (tune down).
- The layout must hold with longer Russian strings. Fonts must support Cyrillic; if you use a custom font, self-host it.

## Visualization (main screen)
- Centerpiece: a live Canvas graph of deviation from the target over time. Horizontal axis is cents (−50…+50), with a vertical center line as the target. The current point is at the top, and the last 5–6 seconds of history drift smoothly downward.
- Line color changes with deviation, and the ±3 cent zone is highlighted. The line visibly "lights up" when it is on target.
- On silence the line breaks instead of dropping to zero. Beyond 50 cents, pin the point to the edge with an arrow.
- Large: note and deviation in cents. Smaller: frequency in Hz. Next to them, a "tune up" or "tune down" text, so meaning never depends on color alone.
- Show the strings as a stylized headstock or a row of six strings; the active one vibrates in proportion to loudness.
- 60 fps on an ordinary phone, sharp on retina screens, respects prefers-reduced-motion.
- Design: dark, with its own character, readable from a meter away. Do not copy GuitarTuna, and avoid the generic look of purple gradients and cards. Mobile portrait first, then desktop.

## Verification: do this yourself before handing over
1. Unit-test the detector on synthetic signals: sums of decaying harmonics, every string of every tuning, 44.1 and 48 kHz, offsets of ±5, ±20 and ±45 cents. Separately test a weak fundamental and added noise. On clean signals the error must be at most 1 cent; there must be no octave errors anywhere.
2. End-to-end test in Chromium with Playwright: feed a WAV in place of the mic using --use-fake-ui-for-media-stream, --use-fake-device-for-media-stream and --use-file-for-fake-audio-capture. Check the note, the cents and the in-tune confirmation.
3. Test localization: both dictionaries have identical keys, language auto-detection works, and switching works while the tuner is running.
4. Take screenshots at 390×844 and 1440×900 in the states "start", "flat", "in tune" and "permission denied", in both languages. Look at them and fix whatever looks bad.
5. Check that the site works from the /guitar-tuner/ subpath, not only from the root.

## Delivery
- A short README in English: what it is, running locally, deployment.
- Commit your work, including this prompt as docs/PROMPT.md. Code, comments and commit messages in English.
- If gh is authenticated, create a public repository named guitar-tuner, enable Pages from main, and verify that the site opens. If not, give me the exact commands.
- Finish with a report in Russian: what was verified, what can only be checked on a real guitar and an iPhone, and which constants to adjust if the indicator is jittery or laggy.

Make small decisions yourself without asking. Start with the detector and its tests, then build the UI.