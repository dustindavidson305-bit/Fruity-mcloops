# Fruity McLoops — Feature Backlog

Ideas queue for the weekly expansion runs. Ship 1–3 per week, cross them
off here, and add at least one new idea each week.

## To do

- [ ] Formant preservation for voice pitch shift (chipmunk without the squeak, optional toggle).
- [ ] Beat-matched transitions — one-tap auto-crossfade between CDJ
  decks that syncs tempo/phase then rides the crossfader over 8/16 beats.
- [ ] More demo songs — keep growing the Downloads page (11 in v3.0).
- [ ] More sounds / instruments — keep growing the synthesized library
  (123 sounds in v3.0, zero samples).
- [ ] Morph pair pattern blend — morph pairs also crossfade the step
  patterns themselves (target-genre hits fade in via step chance as
  the slider moves), not just the sounds and tempo.
- [ ] Groove amount slider — blend a groove template in partially
  (e.g. 50% Loose Funk) instead of all-or-nothing.

## Shipped

- [x] v3.2 — 🔒 WSOLA DSP: key-lock/master tempo per CDJ deck,
  reverse scratch (reversed buffers), split-cue panning, independent
  voice pitch+speed, per-note autotune (strength/retune), live mic
  pitch shift (AudioWorklet + ScriptProcessor fallback). 816 tests.

- [x] v3.1 — 🎛️ DJ Decks: CDJ-style booth (Deck A · centre mixer ·
  Deck B) playing demo songs / current pattern as seamless rendered
  loops; jog-wheel scratch/hold, LCD screens + waveform, PLAY/CUE,
  hot cues (bars 1–4), 1/2/4/8-beat loops, ±16% tempo faders,
  SYNC + phase align, 3-band EQ + channel faders, crossfader,
  master meter, cue-solo. PWA cache bump.
- [x] v3.1 — 🎤 Voice Changer integrated: mic record, 10 presets
  (chipmunk/demon/robot/autotune…), pitch/speed sliders, autotune
  key+scale with pitch detection, save WAV / add to My Sounds /
  load onto DJ deck, live FX monitor.

- [x] v3.0 — groove templates (🕺 six one-tap swing+humanize presets:
  Straight Techno, MPC Swing, Loose Funk, Boom Bap Bounce, Garage
  Shuffle, Drunk Drums; sets global swing + every track's Human
  slider, survives save/load), 6 new sounds (funk kick, ghost snare,
  slap bass, wah keys, horn stab, vinyl pop — 123 total), new
  "Groove Theory" funk demo song (11 demos), PWA cache bump.

- [x] v2.1 — pitch & scale per track, morph & tone, stem decks, DJ
  workstation, sampling.
- [x] v2.2 — variable 1–8 bar loops + bar tools, per-track mixer channel
  strips (EQ / tone / morph / delay+reverb sends), 30 new sounds
  (105 total), new FX (master trance gate + phaser, deck phaser/gate/
  ringmod/chorus), folder UI + jump nav + sticky status, restored deckVol
  slider.
- [x] iOS/Android PWA packaging — manifest, offline service worker, icons
  (GitHub Pages).
- [x] v2.4 — echo-out on pause (delay feedback opens to 0.62 for 2.6 s on
  STOP, toggleable, persisted in DJ settings), melody re-roll 🎲 button
  per track (fresh seed; Random/Walk keep their pattern, anything else
  switches to Random; seed kept in memory), per-step note editor (tap a
  lit melodic step to cycle its scale degree up the scale and wrap from
  the octave to the root; Shift-click/right-click clears; hand edits
  stick until the pattern is re-applied), PWA cache bump.
- [x] v2.5 — step velocity (per-step soft / normal / accent loudness via
  a 🎚️ Velocity edit mode, visible on the cells, saved in project files,
  bar tools carry it), melody seed saved in project files (a 🎲 re-roll
  now survives save/load), echo-out tail length control (0.5–6 s slider,
  persisted in DJ settings), PWA cache bump.
- [x] v2.6 — step probability (🎯 Chance mode cycles 100/75/50/25%,
  dashed dimmer cells, saved in projects, bar tools carry it, applies
  to live playback and WAV export), per-track humanize (HUM slider:
  micro-timing up to ±20 ms + loudness jitter up to ±25%, saved in
  projects), PWA cache bump.
- [x] v2.7 — beginner UI reorganization (Delukz feedback: "a new guy's
  nightmare"): five numbered plain-language sections top-to-bottom —
  1 Sequencer (beat grid first, only section open on load), 2 Scratch
  Decks, 3 Sounds & Instruments (built-in + My Sounds), 4 Mixer &
  Effects (mixer, tune-a-track, master FX), 5 Songs & Saving. Cryptic
  labels renamed everywhere (M/S/CH/CLR → Mute/Solo/Mix/Clear,
  VOL/PAN/HUM → Loud/L/R/Human, CUE → Jump points, morph → blend,
  EQ → bass/middle/treble, etc.), hint text under non-obvious
  controls, version-history note wall replaced with a short how-to,
  jump nav opens its panel. No features removed. PWA cache bump.
- [x] v2.9 — ratchet ramp (📈 Ramp mode cycles a repeating step
  flat → swell up ↗ → fade down ↘; gains interpolate 0.45x–1.15x
  across the roll, saved in projects, bar tools carry it, live
  playback + WAV export), preset morph pairs (🧬 four curated
  genre pairs — Techno → Dubstep, House → Trap, Boom Bap →
  Jungle, Ambient → Synthwave; one slider blends every track into
  its paired sound while BPM/swing glide), new "Roll Call" demo
  song showcasing ramped hat rolls (10 demos), edit modes
  (Velocity/Chance/Repeat/Ramp) mutually exclusive, PWA cache bump.
- [x] v2.8 — step ratchet / retrigger (🔁 Repeat mode cycles a lit
  step 1x→2x→3x→4x inside its slot, ×N shown on the cell, saved in
  projects, bar tools carry it, live playback + WAV export), new
  "Trap Door" demo song showcasing hat ratchets (9 demos), edit
  modes (Velocity/Chance/Repeat) now mutually exclusive, PWA cache
  bump.
