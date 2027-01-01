# Guitar Tuner

A guitar tuner that runs in the browser, on phones and desktops. Pluck a string, and a glowing line shows how far off it is and which way to turn the peg.

- Standard, Drop D, E♭, D Standard, DADGAD, Open G and a chromatic mode
- Automatic string detection, or tap a string to lock it
- A4 from 430 to 450 Hz
- English and Russian
- No backend, no analytics: the sound never leaves the device

Plain HTML, CSS and JavaScript modules. No build step and no runtime dependencies.

## Running locally

```sh
npm start        # http://localhost:8080/guitar-tuner/
```

Any static server works too, for example `python3 -m http.server`. Browsers allow the microphone only on `localhost` or over HTTPS, so to try it on a phone, deploy it first.

## Tests

Needs Node 22 or newer.

```sh
npm install
npx playwright install chromium
npm test                 # detector, logic and dictionaries, then Chromium with a WAV as the microphone
npm run screenshots      # every state, both languages, into screenshots/
```

## Deployment

Push to GitHub and choose **Settings → Pages → Deploy from a branch → main, / (root)**. All paths are relative, so the site works from any subpath.

## How it works

`capture-worklet.js` (audio thread) → `pitch-worker.js` with `detector.js` (worker, McLeod Pitch Method) → `tracker.js` (gating, median, smoothing) → `session.js` (which string, is it in tune) → `main.js`, `graph.js`, `headstock.js` (screen).

Every tunable constant, with comments, is in [`js/config.js`](js/config.js).

**Adding a language:** copy `js/locales/en.js`, translate it, and add it to the list in `js/locales/index.js`. The tests check that no key is missing.

## Fonts

[Sofia Sans](https://github.com/lettersoup/Sofia-Sans), SIL Open Font License, see `fonts/OFL.txt`. It has no ♭ and ♯, so those are drawn by `tools/make-accidentals.py`.
