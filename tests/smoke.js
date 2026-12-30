/* Fruity McLoops — headless smoke tests.
   Loads the pure-logic <script> block out of app/index.html and tests:
   grid encode/decode, project round-trip, WAV encoder bytes,
   sound-registry completeness, and every synth sound against a
   stubbed Web Audio context. Run: node tests/smoke.js */
"use strict";
const fs = require("fs");
const path = require("path");

const html = fs.readFileSync(path.join(__dirname, "..", "app", "index.html"), "utf8");
const blocks = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(m => m[1]);
if (!blocks.length) { console.error("FAIL: no script blocks found"); process.exit(1); }
const mod = { exports: {} };
new Function("module", "exports", blocks[0])(mod, mod.exports);
const FM = mod.exports;

let pass = 0, fail = 0;
function check(name, cond, extra){
  if (cond){ pass++; console.log("PASS " + name); }
  else { fail++; console.log("FAIL " + name + (extra ? " -- " + extra : "")); }
}

/* ---------- registry completeness ---------- */
const SPEC_SOUNDS = ["kick","snare","clap","hat","openhat","tom","rim","808",
                     "sub","wobble","stab","pluck","laser","riser","crash"];
SPEC_SOUNDS.forEach(s => check("sound exists: " + s, !!FM.SOUNDS[s] && typeof FM.SOUNDS[s].play === "function"));
check("registry has >= 15 sounds", FM.SOUND_NAMES.length >= 15, "got " + FM.SOUND_NAMES.length);

/* presets only reference real sounds, rows are 64 steps */
Object.keys(FM.PRESETS).forEach(pname => {
  const trs = FM.presetToTracks(pname);
  check("preset " + pname + " builds tracks", Array.isArray(trs) && trs.length >= 8);
  trs.forEach(tr => {
    check("preset " + pname + " sound ok: " + tr.sound, !!FM.SOUNDS[tr.sound]);
    check("preset " + pname + " row is 128 steps (" + tr.sound + ")", tr.steps.length === 128);
    check("preset " + pname + " row has hits (" + tr.sound + ")", tr.steps.some(Boolean));
  });
});
check("default tracks = 10 rows, all valid sounds",
  FM.defaultTracks().length === 10 && FM.defaultTracks().every(t => !!FM.SOUNDS[t.sound]));

/* ---------- grid encode/decode round-trip ---------- */
for (let trial = 0; trial < 25; trial++){
  const steps = Array.from({ length: 64 }, () => Math.random() < 0.4);
  const back = FM.stringToSteps(FM.stepsToString(steps), 64);
  if (JSON.stringify(back) !== JSON.stringify(steps)){
    check("steps round-trip trial " + trial, false); break;
  }
  if (trial === 24) check("steps encode/decode round-trip (25 random grids)", true);
}
const pat = FM.pattern("x...x...x...x...", "................", "....x.......x...", "................");
check("pattern() builds 128 steps (8 bars)", pat.length === 128);
check("pattern() lands hits", pat[0] === true && pat[4] === true && pat[36] === true && pat[1] === false);

/* ---------- project serialize/parse round-trip ---------- */
const stateIn = { bpm: 147, swing: 12,
  fx: Object.assign({}, FM.DEFAULT_FX, { drive: 40, reverb: 25 }),
  tracks: FM.presetToTracks("dubstep") };
stateIn.tracks[0].pan = -0.5; stateIn.tracks[1].mute = true; stateIn.tracks.push(
  { sound: FM.MP3_SOUND, steps: FM.pattern("x...............","................","................","................"),
    volume: 0.7, pan: 0.25, mute: false, solo: false });
const json = FM.serializeProject(stateIn);
const parsed = JSON.parse(json);
check("project JSON stamps app name", parsed.app === "FruityMcLoops");
check("project steps stored as 128-char strings",
  parsed.tracks.every(t => typeof t.steps === "string" && t.steps.length === 128));
const stateOut = FM.parseProject(json);
check("project round-trip bpm", stateOut.bpm === 147);
check("project round-trip swing", stateOut.swing === 12);
check("project round-trip fx", stateOut.fx.drive === 40 && stateOut.fx.reverb === 25);
check("project round-trip track count", stateOut.tracks.length === stateIn.tracks.length);
check("project round-trip grids identical",
  stateOut.tracks.every((t, i) => FM.stepsToString(t.steps) === FM.stepsToString(stateIn.tracks[i].steps)));
check("project round-trip pan/mute/mp3-row",
  stateOut.tracks[0].pan === -0.5 && stateOut.tracks[1].mute === true &&
  stateOut.tracks[stateOut.tracks.length - 1].sound === "mp3");
let threw = false;
try { FM.parseProject('{"hello":1}'); } catch(e){ threw = true; }
check("parseProject rejects junk", threw);

/* ---------- WAV encoder ---------- */
function fakeBuffer(nCh, frames, rate){
  const chans = [];
  for (let c = 0; c < nCh; c++){
    const d = new Float32Array(frames);
    for (let i = 0; i < frames; i++) d[i] = Math.sin(i / 9 + c) * 0.5;
    chans.push(d);
  }
  return { numberOfChannels: nCh, sampleRate: rate, length: frames,
           getChannelData: c => chans[c] };
}
const wav = FM.encodeWAV(fakeBuffer(2, 4410, 44100));
const wv = new DataView(wav);
const strAt = (o, n) => { let s = ""; for (let i = 0; i < n; i++) s += String.fromCharCode(wv.getUint8(o + i)); return s; };
check("WAV starts with RIFF", strAt(0, 4) === "RIFF");
check("WAV has WAVE tag", strAt(8, 4) === "WAVE");
check("WAV has fmt chunk", strAt(12, 4) === "fmt ");
check("WAV is PCM16 stereo 44.1k",
  wv.getUint16(20, true) === 1 && wv.getUint16(22, true) === 2 &&
  wv.getUint32(24, true) === 44100 && wv.getUint16(34, true) === 16);
check("WAV data chunk size matches frames",
  wv.getUint32(40, true) === 4410 * 2 * 2 && wav.byteLength === 44 + 4410 * 2 * 2);
check("WAV RIFF size field consistent", wv.getUint32(4, true) === wav.byteLength - 8);
const wavMono = FM.encodeWAV(fakeBuffer(1, 100, 22050));
check("WAV mono works", new DataView(wavMono).getUint16(22, true) === 1 && wavMono.byteLength === 44 + 200);

/* ---------- curves ---------- */
const dc = FM.makeDistortionCurve(50);
let mono = true, sat = true;
for (let i = 1; i < dc.length; i++){ if (dc[i] < dc[i-1] - 1e-6) mono = false; }
for (let i = 200; i < dc.length; i++){ if (Math.abs(dc[i] - dc[255]) > 0.05) sat = false; }
check("distortion curve monotonic + saturating (MDN curve)",
  dc.length === 256 && mono && sat && dc[0] < -0.25 && dc[255] > 0.25 && Math.abs(dc[0] + dc[255]) < 0.02);
const dc0 = FM.makeDistortionCurve(0);
check("distortion curve at 0 is identity", Math.abs(dc0[64] - -0.5) < 0.01 && Math.abs(dc0[192] - 0.5) < 0.01);
const cc = FM.makeCrushCurve(2);
check("crush curve quantizes (2-bit grid = 9 points)", new Set(Array.from(cc)).size === 9,
  "levels=" + new Set(Array.from(cc)).size);
const cc6 = FM.makeCrushCurve(6);
check("crush curve 6-bit is finer than 2-bit", new Set(Array.from(cc6)).size > 100,
  "levels=" + new Set(Array.from(cc6)).size);

/* ---------- stub Web Audio context: run every sound ---------- */
class FakeParam {
  constructor(){ this.value = 0; }
  setValueAtTime(){ return this; } linearRampToValueAtTime(){ return this; }
  exponentialRampToValueAtTime(){ return this; } setTargetAtTime(){ return this; }
  cancelScheduledValues(){ return this; }
}
function fakeNode(){
  const base = { connect(){}, disconnect(){}, start(){}, stop(){} };
  return new Proxy(base, {
    get(t, p){
      if (p in t) return t[p];
      t[p] = new FakeParam(); return t[p];
    },
    set(t, p, v){ t[p] = v; return true; }
  });
}
function fakeCtx(){
  return {
    currentTime: 0, sampleRate: 44100, state: "running", destination: fakeNode(),
    createOscillator: fakeNode, createGain: fakeNode, createBiquadFilter: fakeNode,
    createBufferSource: fakeNode, createWaveShaper: fakeNode,
    createStereoPanner: fakeNode, createDelay: fakeNode, createConvolver: fakeNode,
    createDynamicsCompressor: fakeNode,
    createBuffer(ch, len, rate){
      const data = Array.from({ length: ch }, () => new Float32Array(len));
      return { numberOfChannels: ch, length: len, sampleRate: rate,
               duration: len / rate, getChannelData: c => data[c] };
    },
    resume(){ return Promise.resolve(); }
  };
}
{
  const fctx = fakeCtx(), dest = fakeNode();
  FM.SOUND_NAMES.forEach(name => {
    let ok = true;
    try { FM.SOUNDS[name].play(fctx, dest, 0.25, { dur: 0.4, rate: 8, pitch: 1, freq: 520 }); }
    catch(e){ ok = false; }
    check("sound runs on stub ctx: " + name, ok);
  });
  check("triggerSound rejects unknown sound", FM.triggerSound(fctx, dest, 0, "nope", null) === false);
  check("triggerSound mp3 without buffer is a no-op false", FM.triggerSound(fctx, dest, 0, "mp3", null) === false);
  const fakeMp3Buf = fakeCtx().createBuffer(1, 4410, 44100);
  check("triggerSound mp3 with buffer plays", FM.triggerSound(fctx, dest, 0, "mp3", fakeMp3Buf) === true);
  check("triggerSound synth plays", FM.triggerSound(fctx, dest, 0, "kick", null) === true);
}

/* ---------- v2.0: registry size + categories ---------- */
check("v2 registry total >= 65 sounds", FM.SOUND_NAMES.length >= 65, "got " + FM.SOUND_NAMES.length);
check("v2 at least 50 NEW sounds beyond the original 15",
  FM.SOUND_NAMES.filter(n => !SPEC_SOUNDS.includes(n)).length >= 50,
  "new=" + FM.SOUND_NAMES.filter(n => !SPEC_SOUNDS.includes(n)).length);
FM.SOUND_NAMES.forEach(n =>
  check("v2 sound has a valid category: " + n,
    !!FM.SOUNDS[n].cat && FM.SOUND_CATEGORIES.includes(FM.SOUNDS[n].cat) && FM.soundCategory(n) === FM.SOUNDS[n].cat));
["Drums", "Bass", "Synths", "Pads", "Keys", "FX"].forEach(c =>
  check("v2 category has >= 5 sounds: " + c,
    FM.SOUND_NAMES.filter(n => FM.SOUNDS[n].cat === c).length >= 5,
    "count=" + FM.SOUND_NAMES.filter(n => FM.SOUNDS[n].cat === c).length));
check("v2 library UI category filter exists",
  html.includes('id="libCatFilter"') && html.includes('id="libGrid"') && html.includes("renderLibrary"));

/* ---------- v2.0: demo songs (Downloads tab) ---------- */
check("v2 demo songs >= 6", Array.isArray(FM.DEMO_SONGS) && FM.DEMO_SONGS.length >= 6,
  "got " + (FM.DEMO_SONGS || []).length);
check("v2 demo genres >= 5 distinct",
  new Set(FM.DEMO_SONGS.map(d => d.genre)).size >= 5);
FM.DEMO_SONGS.forEach(d => {
  check("v2 demo has name/genre/bpm: " + d.id, !!d.name && !!d.genre && d.bpm >= 60 && d.bpm <= 200);
  check("v2 demo references only existing sounds: " + d.id,
    d.tracks.every(row => !!FM.SOUNDS[row[0]]));
  const st = FM.demoToState(d);
  check("v2 demo builds a full project: " + d.id,
    !!st && st.tracks.length >= 5 && st.tracks.every(t => t.steps.length === 128));
  check("v2 demo every row has hits: " + d.id,
    st.tracks.every(t => t.steps.some(Boolean)));
  const back = FM.parseProject(FM.serializeProject(st));
  check("v2 demo survives project round-trip: " + d.id, back.tracks.length === st.tracks.length);
});
check("v2 Downloads panel + demo buttons exist",
  html.includes('id="demoList"') && html.includes("renderDownloads") &&
  html.includes("downloadDemoWav") && html.includes('id="ownSaveBtn"') && html.includes('id="ownWavBtn"'));

/* ---------- v2.0: custom sound import / extension slot ---------- */
const customTag = (html.match(/<input[^>]*id="customFile"[^>]*>/) || [""])[0];
const acceptExts = (customTag.match(/\.[a-z0-9]+/g) || []).map(x => x.slice(1));
["mp3","wav","ogg","opus","flac","m4a","aac","aif","aiff","webm","mp4","amr","caf","mid","midi","wma"]
  .forEach(ext => check("v2 custom accept includes ." + ext, acceptExts.includes(ext)));
check("v2 custom input allows multiple files", /id="customFile"[^>]*multiple/.test(customTag));
check("v2 CUSTOM_ACCEPT export is broad (>= 15 extensions)",
  typeof FM.CUSTOM_ACCEPT === "string" && (FM.CUSTOM_ACCEPT.match(/\./g) || []).length >= 15);
check("v2 IndexedDB persistence functions exist",
  typeof FM.openCustomDB === "function" && typeof FM.saveCustomSoundRecord === "function" &&
  typeof FM.loadCustomSoundRecords === "function" && typeof FM.deleteCustomSoundRecord === "function");
check("v2 app uses IndexedDB + decodeAudioData for imports",
  html.includes("indexedDB") && html.includes("loadCustomSoundRecords") &&
  html.includes("decodeAudioData") && html.includes("handleCustomFiles"));
check("v2 triggerSound resolves custom: ids via buffer registry",
  html.includes('indexOf("custom:")') && html.includes("CUSTOM_BUFFERS"));
{
  const fctx = fakeCtx(), dest = fakeNode();
  check("v2 triggerSound custom id without buffer is a safe no-op",
    FM.triggerSound(fctx, dest, 0, "custom:missing", null) === false);
  const stc = FM.parseProject(JSON.stringify({ tracks: [
    { sound: "custom:abc123", steps: "x" + ".".repeat(63), volume: 0.8, pan: 0, mute: false, solo: false }] }));
  check("v2 parseProject keeps custom: track sounds", stc.tracks[0].sound === "custom:abc123");
}
check("v2 version text present", html.includes("v2.0") || html.includes("v2.1"));

/* ---------- v2.1: scales & pitch ---------- */
["chromatic","major","naturalMinor","harmonicMinor","majorPent","minorPent","blues","dorian","mixolydian"]
  .forEach(k => check("v2.1 scale exists: " + k,
    !!FM.SCALES[k] && Array.isArray(FM.SCALES[k].intervals) && FM.SCALE_NAMES.includes(k)));
check("v2.1 major intervals exact",
  JSON.stringify(FM.SCALES.major.intervals) === JSON.stringify([0,2,4,5,7,9,11]));
check("v2.1 blues has the flat-5", FM.SCALES.blues.intervals.includes(6) && FM.SCALES.blues.intervals.length === 6);
check("v2.1 pentatonics have 5 notes",
  FM.SCALES.majorPent.intervals.length === 5 && FM.SCALES.minorPent.intervals.length === 5);
check("v2.1 chromatic has all 12", FM.SCALES.chromatic.intervals.length === 12);
check("v2.1 noteToFreq A4 = 440", Math.abs(FM.noteToFreq(69) - 440) < 0.01);
check("v2.1 noteToFreq C4 ≈ 261.63", Math.abs(FM.noteToFreq(60) - 261.63) < 0.05);
check("v2.1 noteToFreq octave doubles", Math.abs(FM.noteToFreq(72) / FM.noteToFreq(60) - 2) < 1e-9);
check("v2.1 noteName", FM.noteName(60) === "C4" && FM.noteName(69) === "A4" && FM.noteName(48) === "C3");
check("v2.1 scale degree 0 = root",
  Math.abs(FM.scaleDegreeFreq(60, "major", 0) - FM.noteToFreq(60)) < 1e-9);
check("v2.1 scale degree wraps to octave",
  Math.abs(FM.scaleDegreeFreq(60, "major", 7) - FM.noteToFreq(72)) < 1e-9);
check("v2.1 major degree 2 from C is E",
  Math.abs(FM.scaleDegreeFreq(60, "major", 2) - FM.noteToFreq(64)) < 1e-9);
check("v2.1 minor degree 2 from A is C (flattened 3rd)",
  Math.abs(FM.scaleDegreeFreq(57, "naturalMinor", 2) - FM.noteToFreq(60)) < 1e-9);
check("v2.1 scaleContains: E in C major, Eb not",
  FM.scaleContains(0, "major", 64) === true && FM.scaleContains(0, "major", 63) === false);
check("v2.1 scaleContains: Eb in C minor",
  FM.scaleContains(0, "naturalMinor", 63) === true);
{
  const tr = FM.mkTrack("sub");
  check("v2.1 mkTrack pitch defaults (C major, root C3, no shift)",
    tr.key === 0 && tr.scale === "major" && tr.rootNote === 48 && tr.octave === 0 && tr.transpose === 0);
  check("v2.1 default pitch factor is exactly 1", FM.trackPitchFactor(tr) === 1);
  check("v2.1 default root freq is C3", Math.abs(FM.trackRootFreq(tr) - FM.noteToFreq(48)) < 1e-9);
  tr.transpose = 12;
  check("v2.1 transpose +12 doubles the factor", Math.abs(FM.trackPitchFactor(tr) - 2) < 1e-9);
  tr.transpose = 0; tr.octave = -1;
  check("v2.1 octave -1 halves the factor", Math.abs(FM.trackPitchFactor(tr) - 0.5) < 1e-9);
  tr.octave = 0; tr.rootNote = 60;
  check("v2.1 root C4 doubles the factor", Math.abs(FM.trackPitchFactor(tr) - 2) < 1e-9);
  const dirty = FM.sanitizeTrackPitch({ key: 99, scale: "nope", rootNote: 500, octave: -9, transpose: 40 });
  check("v2.1 sanitizeTrackPitch clamps junk",
    dirty.key === 11 && dirty.scale === "major" && dirty.rootNote === 96 && dirty.octave === -2 && dirty.transpose === 12);
}

/* ---------- v2.1: morph & tone defaults + persistence ---------- */
{
  const tr = FM.mkTrack("kick");
  check("v2.1 mkTrack morph defaults", tr.morph === 0 && tr.morphTarget === "");
  check("v2.1 mkTrack tone defaults are neutral",
    tr.tone.cutoff === 18000 && tr.tone.drive === 0 && tr.tone.attack === 1 && tr.tone.decay === 1);
  check("v2.1 sanitizeTone clamps",
    FM.sanitizeTone({ cutoff: 50 }).cutoff === 100 && FM.sanitizeTone({ attack: 99 }).attack === 4 &&
    FM.sanitizeTone(null).cutoff === 18000);
  tr.key = 7; tr.scale = "dorian"; tr.rootNote = 55; tr.octave = 1; tr.transpose = -3;
  tr.morph = 65; tr.morphTarget = "wobble";
  tr.tone = { cutoff: 1200, resonance: 8, drive: 40, attack: 2, decay: 0.5 };
  const st = { bpm: 128, swing: 4, fx: Object.assign({}, FM.DEFAULT_FX), tracks: [tr] };
  const out = FM.parseProject(FM.serializeProject(st));
  const o = out.tracks[0];
  check("v2.1 project round-trip pitch fields",
    o.key === 7 && o.scale === "dorian" && o.rootNote === 55 && o.octave === 1 && o.transpose === -3);
  check("v2.1 project round-trip morph fields", o.morph === 65 && o.morphTarget === "wobble");
  check("v2.1 project round-trip tone fields",
    o.tone.cutoff === 1200 && o.tone.resonance === 8 && o.tone.drive === 40 && o.tone.attack === 2 && o.tone.decay === 0.5);
  check("v2.1 serialize stamps format version 3", JSON.parse(FM.serializeProject(st)).version === 4);
  /* backward compatibility: a v2-format file (no new fields) parses to defaults */
  const v2file = JSON.stringify({ app: "FruityMcLoops", version: 2, bpm: 130, swing: 0,
    fx: FM.DEFAULT_FX, tracks: [{ sound: "kick", steps: "x".repeat(64), volume: 0.9, pan: 0, mute: false, solo: false }] });
  const back = FM.parseProject(v2file).tracks[0];
  check("v2.1 v2-format projects load with pitch/morph/tone defaults",
    back.key === 0 && back.scale === "major" && back.rootNote === 48 && back.morph === 0 &&
    back.morphTarget === "" && back.tone.cutoff === 18000 && back.tone.attack === 1);
  const badTarget = FM.parseProject(JSON.stringify({ tracks: [
    { sound: "kick", steps: "x".repeat(64), morphTarget: "not-a-sound" }] }));
  check("v2.1 parseProject drops an invalid morph target", badTarget.tracks[0].morphTarget === "");
}
/* morph/tone execution on the stub ctx */
{
  const fctx = fakeCtx(), dest = fakeNode();
  const chain = FM.buildToneChain(fctx, FM.mkTrack("kick"), dest);
  check("v2.1 buildToneChain returns input/filter/gain",
    !!chain.input && !!chain.filter && !!chain.gain);
  const plain = FM.mkTrack("kick");
  check("v2.1 playTrackSound morph=0 plays", FM.playTrackSound(fctx, dest, 0, plain, null, {}) === true);
  const morphed = FM.mkTrack("kick");
  morphed.morph = 50; morphed.morphTarget = "snare";
  check("v2.1 playTrackSound morph>0 blends both sounds",
    FM.playTrackSound(fctx, dest, 0, morphed, null, {}) === true);
  const toned = FM.mkTrack("kick");
  toned.tone.attack = 3; toned.tone.decay = 0.3;
  check("v2.1 playTrackSound with attack/decay shaping plays",
    FM.playTrackSound(fctx, dest, 0, toned, null, {}) === true);
  const pf = FM.mkTrack("sub");
  check("v2.1 triggerSound accepts pitchFactor opts",
    FM.triggerSound(fctx, dest, 0, "sub", null, { pitchFactor: 2 }) === true);
}

/* ---------- v2.1: stem math ---------- */
check("v2.1 stem full mix is identity",
  JSON.stringify(FM.stemSample(0.8, -0.3, "full")) === JSON.stringify([0.8, -0.3]));
{
  const [l, r] = FM.stemSample(0.8, 0.2, "instrumental");
  check("v2.1 instrumental = (L-R)/2 duplicated", Math.abs(l - 0.3) < 1e-9 && Math.abs(r - 0.3) < 1e-9);
  const [l2, r2] = FM.stemSample(0.8, 0.2, "vocals");
  check("v2.1 vocals = (L+R)/2 duplicated", Math.abs(l2 - 0.5) < 1e-9 && Math.abs(r2 - 0.5) < 1e-9);
  const [l3] = FM.stemSample(0.6, 0.6, "instrumental");
  check("v2.1 centered signal cancels in instrumental mode", Math.abs(l3) < 1e-9);
  const [l4] = FM.stemSample(0.6, 0.6, "vocals");
  check("v2.1 centered signal survives in vocals mode", Math.abs(l4 - 0.6) < 1e-9);
  check("v2.1 stem gains: karaoke inverts the right channel",
    FM.stemGains("instrumental").lr === -0.5 && FM.stemGains("vocals").ll === 0.5);
  /* graph builds on a stub ctx with channel split/merge */
  const fctx2 = Object.assign(fakeCtx(), {
    createChannelSplitter: fakeNode, createChannelMerger: fakeNode });
  const chain = FM.buildStemChain(fctx2, "vocals");
  check("v2.1 buildStemChain returns input/output + setMode",
    !!chain.input && !!chain.output && typeof chain.setMode === "function");
  chain.setMode("instrumental");
  check("v2.1 stem chain exposes all four mixing gains + survives setMode",
    !!chain.gains.ll && !!chain.gains.lr && !!chain.gains.rl && !!chain.gains.rr &&
    typeof chain.gains.lr.gain.setTargetAtTime === "function");
}

/* ---------- v2.1: decks & crossfader ---------- */
check("v2.1 four decks A-D", JSON.stringify(FM.DECK_LETTERS) === JSON.stringify(["A","B","C","D"]));
check("v2.1 crossfader smooth: hard left = L full, R silent",
  Math.abs(FM.crossfaderGain("L", -1) - 1) < 1e-9 && Math.abs(FM.crossfaderGain("R", -1)) < 1e-9);
check("v2.1 crossfader smooth: center is equal power ~0.707",
  Math.abs(FM.crossfaderGain("L", 0) - Math.SQRT1_2) < 1e-3 &&
  Math.abs(FM.crossfaderGain("R", 0) - Math.SQRT1_2) < 1e-3);
check("v2.1 crossfader cut: center keeps both, far side kills",
  FM.crossfaderGain("L", 0, "cut") > 0.49 && FM.crossfaderGain("R", 1, "cut") === 1 &&
  FM.crossfaderGain("L", 1, "cut") === 0);
check("v2.1 crossfader sharp: stays hot past center",
  FM.crossfaderGain("L", 0.5, "sharp") > 0.7 && FM.crossfaderGain("L", -0.5, "sharp") === 1);
check("v2.1 syncRate matches BPM ratio", FM.syncRate(128, 64) === 2 && FM.syncRate(120, 120) === 1);
check("v2.1 syncRate needs both BPMs", FM.syncRate(0, 120) === null && FM.syncRate(120, 0) === null);
check("v2.1 syncRate clamps", FM.syncRate(200, 50) === 2 && FM.syncRate(50, 200) === 0.5);
check("v2.1 deck UI is generated (4 decks, crossfader, play all)",
  html.includes('id="decksWrap"') && html.includes("buildDeckUI") &&
  html.includes('id="xfader"') && html.includes('id="playAllBtn"') && html.includes('id="stopAllBtn"'));
check("v2.1 pitch & scale panel + piano exist",
  html.includes('id="labTrackSel"') && html.includes('id="pianoWrap"') &&
  html.includes('id="labKey"') && html.includes('id="labScale"') && html.includes("pianoTap"));
check("v2.1 morph & tone controls exist",
  html.includes('id="labMorph"') && html.includes('id="labMorphTarget"') &&
  html.includes('id="labCutoff"') && html.includes('id="labAttack"') && html.includes('id="labDecay"'));
check("v2.1 stem UI + honest help text",
  html.includes("Vocals Only") && html.includes("karaoke") &&
  html.includes("not AI separation") && html.includes("Download stem") === false &&
  html.includes("downloadDeckStem"));

/* ---------- v2.1 DJ: settings, EQ, FX registry, loop/tap math ---------- */
check("v2.1 DJ settings defaults",
  FM.DEFAULT_DJ_SETTINGS.xfCurve === "smooth" && FM.DEFAULT_DJ_SETTINGS.pitchRange === 16 &&
  FM.DEFAULT_DJ_SETTINGS.quantize === true && FM.DEFAULT_DJ_SETTINGS.limiter === true);
check("v2.1 sanitizeDJSettings keeps valid + repairs junk",
  FM.sanitizeDJSettings({ xfCurve: "cut", pitchRange: 50, quantize: false, limiter: false }).xfCurve === "cut" &&
  FM.sanitizeDJSettings({ xfCurve: "wild", pitchRange: 33 }).xfCurve === "smooth" &&
  FM.sanitizeDJSettings({ xfCurve: "wild", pitchRange: 33 }).pitchRange === 16 &&
  FM.sanitizeDJSettings(null).quantize === true);
check("v2.1 settings storage key is stable", FM.DJ_SETTINGS_KEY === "fm_dj_settings_v1");
check("v2.1 settings persist via localStorage in app code",
  html.includes("localStorage.setItem(DJ_SETTINGS_KEY") && html.includes('id="djXfCurve"') &&
  html.includes('id="djQuantize"') && html.includes('id="djLimiter"'));
check("v2.1 EQ: center is 0 dB, boost is +24 max",
  FM.eqDbFromSlider(0) === 0 && Math.abs(FM.eqDbFromSlider(50) - 24) < 1e-9);
check("v2.1 EQ: bottom of travel is a full kill",
  FM.eqDbFromSlider(-50) <= -40 && FM.isEqKill(-50) === true && FM.isEqKill(-49) === false);
check("v2.1 deck FX registry has the dubstep core set",
  ["filter","echo","reverb","wobble","crush","flanger"].every(id => FM.DECK_FX_IDS.includes(id)));
check("v2.1 wobble divisions include dotted + triplet",
  FM.divisionBeats("1/8d") === 0.75 && Math.abs(FM.divisionBeats("1/8t") - 1/3) < 1e-9 &&
  FM.divisionBeats("1/4") === 1 && FM.divisionBeats("1/2") === 2);
check("v2.1 wobbleHz: 140 BPM quarter-note cycle = 2.33 Hz",
  Math.abs(FM.wobbleHz(140, "1/4") - 140 / 60) < 1e-9);
check("v2.1 wobbleHz: 140 BPM 1/8 = double rate",
  Math.abs(FM.wobbleHz(140, "1/8") - 2 * 140 / 60) < 1e-9);
check("v2.1 echoSeconds: dotted quarter at 120 = 0.75s",
  Math.abs(FM.echoSeconds(120, "1/4d") - 0.75) < 1e-9);
check("v2.1 beatSeconds", Math.abs(FM.beatSeconds(120) - 0.5) < 1e-9);
check("v2.1 autoLoopEnd: 4 beats at 120 from 1.0 = 3.0",
  Math.abs(FM.autoLoopEnd(1.0, 4, 120, 100) - 3.0) < 1e-9);
check("v2.1 autoLoopEnd clamps to song end", FM.autoLoopEnd(9.0, 8, 120, 10) === 10);
check("v2.1 clampLoopRegion keeps a sane region",
  FM.clampLoopRegion(-5, 999, 10).start === 0 && FM.clampLoopRegion(-5, 999, 10).end === 10 &&
  FM.clampLoopRegion(5, 5, 10).end > FM.clampLoopRegion(5, 5, 10).start);
check("v2.1 quantizeTime snaps to the beat grid",
  Math.abs(FM.quantizeTime(1.24, 120, 0) - 1.0) < 1e-9 &&
  Math.abs(FM.quantizeTime(1.26, 120, 0) - 1.5) < 1e-9 &&
  FM.quantizeTime(1.24, 0, 0) === 1.24);
check("v2.1 calcTapBpm from 500ms taps = 120",
  FM.calcTapBpm([0, 500, 1000, 1500]) === 120 && FM.calcTapBpm([0]) === null);
check("v2.1 pitchFaderRate maps slider through range",
  FM.pitchFaderRate(0, 16) === 1 && Math.abs(FM.pitchFaderRate(100, 16) - 1.16) < 1e-9 &&
  Math.abs(FM.pitchFaderRate(-100, 50) - 0.5) < 1e-9);
check("v2.1 deck UI includes EQ, hot cues, loops, tap, brake",
  html.includes("cuePad") && html.includes("hotCuePress") && html.includes("setAutoLoop") &&
  html.includes("calcTapBpm") && html.includes("BRAKE") && html.includes("SPINBACK") &&
  html.includes("eqLow") && html.includes("buildDeckFx"));
check("v2.1 master recording wired to Downloads",
  html.includes('id="recMixBtn"') && html.includes("createMediaStreamDestination") &&
  html.includes("MediaRecorder") && html.includes("toggleMixRec"));
check("v2.1 hot cue storage shape: 4 slots, null or seconds",
  JSON.stringify(FM.defaultHotCues()) === "[null,null,null,null]" &&
  JSON.stringify(FM.sanitizeHotCues([1.5, -2, "x", 30], 10)) === "[1.5,null,null,null]" &&
  FM.sanitizeHotCues([2, 3], 10)[1] === 3);

/* ---------- v2.1 sampling: URL validation, slice math, naming ---------- */
check("v2.1 validateSampleUrl accepts a direct audio file",
  FM.validateSampleUrl("https://example.com/loops/kick.mp3").ok === true &&
  FM.validateSampleUrl("https://example.com/a/break.wav?dl=1").ok === true);
check("v2.1 validateSampleUrl rejects streaming pages",
  FM.validateSampleUrl("https://www.youtube.com/watch?v=abc").ok === false &&
  FM.validateSampleUrl("https://soundcloud.com/x/y").ok === false);
check("v2.1 validateSampleUrl rejects non-http + non-audio",
  FM.validateSampleUrl("ftp://x.com/a.mp3").ok === false &&
  FM.validateSampleUrl("https://x.com/page.html").ok === false &&
  FM.validateSampleUrl("").ok === false);
check("v2.1 validateSampleUrl explains itself",
  /direct audio/.test(FM.validateSampleUrl("https://youtu.be/abc").reason));
check("v2.1 sliceRange clamps to the buffer",
  FM.sliceRange(-5, 999, 30).start === 0 && FM.sliceRange(-5, 999, 30).end === 30 &&
  FM.sliceRange(12.5, 16.25, 30).start === 12.5 && FM.sliceRange(12.5, 16.25, 30).end === 16.25);
check("v2.1 sliceRange enforces a minimum slice",
  FM.sliceRange(10, 10, 30).end - FM.sliceRange(10, 10, 30).start >= 0.05);
check("v2.1 deckSampleName format",
  FM.deckSampleName("A", 12, 16.4) === "Deck A sample 0:12–0:16" &&
  FM.deckSampleName("C", 65, 69).startsWith("Deck C sample 1:05"));
check("v2.1 sampling UI exists (mic, URL, deck chop)",
  html.includes('id="micRecBtn"') && html.includes('id="sampleUrl"') &&
  html.includes("grabSampleUrl") && html.includes("getUserMedia") &&
  html.includes("chopDeckSample") && html.includes("addCustomSound"));
check("v2.1 Android wrapper grants mic to the page",
  fs.readFileSync(path.join(__dirname, "..", "manual-build", "android", "app", "src", "main", "AndroidManifest.xml"), "utf8")
    .includes("RECORD_AUDIO") &&
  fs.readFileSync(path.join(__dirname, "..", "manual-build", "android", "app", "src", "main", "java", "com", "delukz", "fruitymcloops", "MainActivity.java"), "utf8")
    .includes("onPermissionRequest"));
check("v2.2 version text present", html.includes("v2.2"));

/* ---------- v2.2: loop bars, bar tools, channel strips, new sounds & FX ---------- */
check("v2.2 loop bar options are 1/2/3/4/6/8",
  JSON.stringify(FM.LOOP_BARS_OPTIONS) === JSON.stringify([1, 2, 3, 4, 6, 8]));
check("v2.2 grid is 8 bars / 128 steps",
  FM.MAX_BARS === 8 && FM.MAX_STEPS === 128 && FM.STEPS_PER_BAR === 16);
check("v2.2 sanitizeLoopBars keeps valid, defaults junk to 4",
  FM.sanitizeLoopBars(1) === 1 && FM.sanitizeLoopBars(8) === 8 &&
  FM.sanitizeLoopBars(5) === 4 && FM.sanitizeLoopBars(0) === 4 && FM.sanitizeLoopBars("x") === 4);
check("v2.2 loopStepsFor", FM.loopStepsFor(1) === 16 && FM.loopStepsFor(4) === 64 && FM.loopStepsFor(8) === 128);
check("v2.2 stepInLoop / barOfStep",
  FM.stepInLoop(15, 1) === true && FM.stepInLoop(16, 1) === false &&
  FM.stepInLoop(127, 8) === true && FM.barOfStep(0) === 0 && FM.barOfStep(127) === 7);
{
  const base = FM.pattern("x...x...x...x...", "................", "................", "................");
  const copied = FM.copyBarSteps(base, 0, 3);
  check("v2.2 copyBarSteps copies bar 1 into bar 4",
    copied[48] === true && copied[52] === true && copied[49] === false);
  check("v2.2 copyBarSteps does not mutate the input",
    base[48] === false && base[0] === true);
  const cleared = FM.clearBarSteps(copied, 0);
  check("v2.2 clearBarSteps clears only that bar",
    cleared[0] === false && cleared[48] === true);
  const filled = FM.fillLoopFromBar(base, 0, 8);
  check("v2.2 fillLoopFromBar fills all 8 bars from bar 1",
    filled[16] === true && filled[112] === true && filled[127] === false);
  const filled2 = FM.fillLoopFromBar(base, 0, 2);
  check("v2.2 fillLoopFromBar respects the loop length",
    filled2[16] === true && filled2[32] === false);
}
/* channel strip model */
{
  const tr = FM.mkTrack("kick");
  check("v2.2 mkTrack steps are 128", tr.steps.length === 128);
  check("v2.2 mkTrack channel defaults are neutral",
    tr.chan.eqLow === 0 && tr.chan.eqMid === 0 && tr.chan.eqHigh === 0 &&
    tr.chan.delaySend === 0 && tr.chan.reverbSend === 0);
  check("v2.2 sanitizeChannel clamps junk",
    FM.sanitizeChannel({ eqLow: -99 }).eqLow === -50 &&
    FM.sanitizeChannel({ delaySend: 250 }).delaySend === 100 &&
    FM.sanitizeChannel(null).reverbSend === 0);
  tr.chan = { eqLow: -30, eqMid: 12, eqHigh: 40, delaySend: 35, reverbSend: 65 };
  tr.transpose = 5;
  const st = { bpm: 140, swing: 0, loopBars: 8, fx: Object.assign({}, FM.DEFAULT_FX), tracks: [tr] };
  const out = FM.parseProject(FM.serializeProject(st));
  check("v2.2 project round-trip loopBars", out.loopBars === 8);
  check("v2.2 project round-trip channel strip",
    out.tracks[0].chan.eqLow === -30 && out.tracks[0].chan.eqMid === 12 &&
    out.tracks[0].chan.eqHigh === 40 && out.tracks[0].chan.delaySend === 35 &&
    out.tracks[0].chan.reverbSend === 65);
  check("v2.2 serialize stamps format version 4",
    JSON.parse(FM.serializeProject(st)).version === 4);
  /* backward compatibility: a v3 file (64-char steps, no loopBars/chan) */
  const v3file = JSON.stringify({ app: "FruityMcLoops", version: 3, bpm: 130, swing: 0,
    fx: FM.DEFAULT_FX, tracks: [{ sound: "kick", steps: "x".repeat(64), volume: 0.9, pan: 0, mute: false, solo: false }] });
  const back = FM.parseProject(v3file);
  check("v2.2 v3 projects load with loop/channel defaults + padded steps",
    back.loopBars === 4 && back.tracks[0].steps.length === 128 &&
    back.tracks[0].steps[0] === true && back.tracks[0].steps[100] === false &&
    back.tracks[0].chan.delaySend === 0 && back.tracks[0].chan.eqMid === 0);
}
/* channel chain: EQ + sends build and update on the stub ctx */
{
  const fctx = fakeCtx(), dest = fakeNode();
  const buses = FM.buildSeqFxBuses(fctx, dest);
  check("v2.2 buildSeqFxBuses returns delay + reverb inputs",
    !!buses.delay && !!buses.reverb && !!buses.delayNode && !!buses.conv);
  const tr = FM.mkTrack("snare");
  tr.chan.delaySend = 50; tr.chan.reverbSend = 25; tr.chan.eqLow = -50;
  const chain = FM.buildToneChain(fctx, tr, dest, { delay: buses.delay, reverb: buses.reverb });
  check("v2.2 buildToneChain exposes EQ + send nodes",
    !!chain.eqLow && !!chain.eqMid && !!chain.eqHigh && !!chain.delaySend && !!chain.reverbSend);
  check("v2.2 channel EQ kill reaches the chain",
    chain.eqLow.gain.value === FM.eqDbFromSlider(-50));
  tr.chan.delaySend = 80;
  FM.applyChannelToChain(chain, tr);
  check("v2.2 applyChannelToChain updates sends live",
    Math.abs(chain.delaySend.gain.value - 0.8) < 1e-9);
  check("v2.2 playTrackSound through a channel chain plays",
    FM.playTrackSound(fctx, chain.input, 0, tr, null, {}) === true);
  const noSends = FM.buildToneChain(fctx, FM.mkTrack("kick"), dest);
  check("v2.2 buildToneChain without sends still works",
    !!noSends.input && noSends.delaySend === null);
}
/* new sounds */
check("v2.2 exactly 30 new sounds in NEW_SOUNDS_V22",
  Object.keys(FM.NEW_SOUNDS_V22).length === 30,
  "got " + Object.keys(FM.NEW_SOUNDS_V22).length);
check("v2.2 total registry >= 105 sounds", FM.SOUND_NAMES.length >= 105, "got " + FM.SOUND_NAMES.length);
Object.keys(FM.NEW_SOUNDS_V22).forEach(n =>
  check("v2.2 new sound registered + categorized: " + n,
    !!FM.SOUNDS[n] && FM.SOUND_CATEGORIES.includes(FM.SOUNDS[n].cat)));
["Drums", "Bass", "Synths", "Pads", "Keys", "FX"].forEach(c =>
  check("v2.2 category grew or held (>= 6): " + c,
    FM.SOUND_NAMES.filter(n => FM.SOUNDS[n].cat === c).length >= 6,
    "count=" + FM.SOUND_NAMES.filter(n => FM.SOUNDS[n].cat === c).length));
/* new effects */
check("v2.2 deck FX registry adds phaser/gate/ringmod/chorus",
  ["phaser", "gate", "ringmod", "chorus"].every(id => FM.DECK_FX_IDS.includes(id)));
check("v2.2 master FX defaults include gate + phaser at 0",
  FM.DEFAULT_FX.gate === 0 && FM.DEFAULT_FX.phaser === 0);
check("v2.2 master FX UI has gate, phaser + restored deck volume",
  html.includes('id="fxGate"') && html.includes('id="fxPhaser"') &&
  html.includes('id="deckVol"') && html.includes('id="deckVolVal"'));
check("v2.2 loop UI exists (selector, info, bar tools)",
  html.includes('id="loopBarsSel"') && html.includes('id="loopInfo"') &&
  html.includes('id="copyBarBtn"') && html.includes('id="fillLoopBtn"') && html.includes('id="clearBarBtn"'));
check("v2.2 mixer UI exists (strips, returns, folders)",
  html.includes('id="mixerStrips"') && html.includes("renderMixer") &&
  html.includes('id="mixDelayRet"') && html.includes('id="mixReverbRet"') &&
  html.includes("setupFolders") && html.includes('data-fold="closed"') &&
  html.includes("openChannelStrip") && html.includes('id="jumpNav"') &&
  html.includes('id="statusBar"'));
check("v2.2 sequencer schedules against the variable loop",
  html.includes("loopStepsFor(loopBars)") && html.includes("outLoop"));

/* ---------- v2.3: per-step melodic notes ---------- */
check("v2.3 melody patterns exist (7 incl. off)",
  FM.MELODY_PATTERN_NAMES.length === 7 && FM.MELODY_PATTERN_NAMES.includes("rise") &&
  FM.MELODY_PATTERN_NAMES.includes("walk"));
{
  const tr = FM.mkTrack("supersawlead", FM.pattern(
    "x...x...x...x...", "................", "................", "................"));
  check("v2.3 new track starts with all-zero notes + melody off",
    tr.notes.length === 128 && tr.notes.every(n => n === 0) && tr.melody === "off");
  check("v2.3 degree 0 keeps the old track-root pitch",
    Math.abs(FM.stepPitchFactor(tr, 0) - FM.trackPitchFactor(tr)) < 1e-9 &&
    Math.abs(FM.stepRootFreq(tr, 0) - FM.trackRootFreq(tr)) < 1e-9);
  check("v2.3 degree 7 in major is one octave up (pitch factor 2)",
    Math.abs(FM.stepPitchFactor(Object.assign(FM.mkTrack("supersawlead"), {
      notes: (() => { const n = FM.defaultNotes(); n[0] = 7; return n; })()
    }), 0) - 2) < 1e-9);
  const rise = FM.applyMelodyPattern(tr, "rise");
  check("v2.3 rise stamps 0,1,2,3… on active steps only",
    rise[0] === 0 && rise[4] === 1 && rise[8] === 2 && rise[12] === 3 &&
    rise[1] === 0 && rise[5] === 0);
  const fall = FM.applyMelodyPattern(tr, "fall");
  check("v2.3 fall stamps descending degrees",
    fall[0] === 3 && fall[4] === 2 && fall[8] === 1 && fall[12] === 0);
  const arp = FM.applyMelodyPattern(tr, "arp");
  check("v2.3 arp cycles chord tones 0,2,4,7",
    arp[0] === 0 && arp[4] === 2 && arp[8] === 4 && arp[12] === 7);
  const updown = FM.applyMelodyPattern(tr, "updown");
  check("v2.3 updown climbs then falls",
    updown[0] === 0 && updown[4] === 1 && updown[8] === 1 && updown[12] === 0);
  const r1 = FM.applyMelodyPattern(tr, "random"), r2 = FM.applyMelodyPattern(tr, "random");
  check("v2.3 random is deterministic (same steps → same notes)",
    JSON.stringify(r1) === JSON.stringify(r2) && [0, 4, 8, 12].some(s => r1[s] !== 0));
  const w = FM.applyMelodyPattern(tr, "walk");
  check("v2.3 walk moves by at most one degree per step",
    [0, 4, 8, 12].every((s, i, a) => i === 0 || Math.abs(w[s] - w[a[i - 1]]) <= 1));
  check("v2.3 off pattern returns all-zero notes",
    FM.applyMelodyPattern(tr, "off").every(n => n === 0));
  check("v2.3 unknown pattern returns all-zero notes",
    FM.applyMelodyPattern(tr, "nope").every(n => n === 0));
  check("v2.3 notes sanitize clamps + pads to 128",
    FM.sanitizeNotes([0, 99, -99, "x"]).length === 128 &&
    FM.sanitizeNotes([0, 99, -99, "x"])[1] === 14 &&
    FM.sanitizeNotes([0, 99, -99, "x"])[2] === -14);
  check("v2.3 notes sparse pairs round-trip",
    JSON.stringify(FM.pairsToNotes(FM.notesToPairs(rise))) === JSON.stringify(rise));
  const mel = FM.mkTrack("fm808");
  mel.melody = "rise"; mel.notes = FM.applyMelodyPattern(mel, "rise");
  const st = { bpm: 120, swing: 0, loopBars: 4, fx: Object.assign({}, FM.DEFAULT_FX), tracks: [mel, FM.mkTrack("kick")] };
  const back = FM.parseProject(FM.serializeProject(st));
  check("v2.3 melody + notes survive project round-trip",
    back.tracks[0].melody === "rise" &&
    JSON.stringify(back.tracks[0].notes) === JSON.stringify(mel.notes));
  check("v2.3 old project without notes loads with zero notes",
    FM.parseProject(JSON.stringify({ app: "FruityMcLoops", version: 4, bpm: 120, swing: 0,
      loopBars: 4, fx: FM.DEFAULT_FX,
      tracks: [{ sound: "kick", steps: "x".padEnd(128, ".") }] }))
      .tracks[0].notes.every(n => n === 0));
  const fctx = fakeCtx(), dest = fakeNode();
  check("v2.3 melodic step plays through the channel chain",
    FM.playTrackSound(fctx, dest, 0, mel, null, { pitchFactor: FM.stepPitchFactor(mel, 0) }) === true);
}
check("v2.3 demo songs >= 8", FM.DEMO_SONGS.length >= 8, "got " + FM.DEMO_SONGS.length);
check("v2.3 demo genres >= 7 distinct",
  new Set(FM.DEMO_SONGS.map(d => d.genre)).size >= 7);
{
  const neon = FM.DEMO_SONGS.find(d => d.id === "neon-skyline");
  const garage = FM.DEMO_SONGS.find(d => d.id === "garage-door");
  check("v2.3 new demos exist", !!neon && !!garage);
  const neonState = FM.demoToState(neon);
  const lead = neonState.tracks.find(t => t.sound === "supersawlead");
  check("v2.3 demo melody stamps notes on the lead track",
    !!lead && lead.melody === "rise" && lead.notes.some(n => n !== 0));
  const garageState = FM.demoToState(garage);
  const arpTr = garageState.tracks.find(t => t.sound === "squarearp");
  check("v2.3 demo melody stamps notes on the garage arp track",
    !!arpTr && arpTr.melody === "updown" && arpTr.notes.some(n => n !== 0));
  const back = FM.parseProject(FM.serializeProject(neonState));
  check("v2.3 demo melody survives project round-trip",
    back.tracks.find(t => t.sound === "supersawlead").notes.some(n => n !== 0));
}
check("v2.3 melody UI exists (per-track dropdown, degree badges, explainer)",
  html.includes("melSel") && html.includes("applyMelodyPattern") &&
  html.includes("noteAtStep") && html.includes("Melody — makes this row play a tune") &&
  html.includes("cell.mel"));
check("v2.3 sequencer passes per-step pitch into playback",
  html.includes("stepPitchFactor(tr, step)") && html.includes("stepRootFreq(tr, step)"));

/* ---------- v2.3: 12 new sounds ---------- */
check("v2.3 exactly 12 new sounds in NEW_SOUNDS_V23",
  Object.keys(FM.NEW_SOUNDS_V23).length === 12,
  "got " + Object.keys(FM.NEW_SOUNDS_V23).length);
check("v2.3 total registry >= 117 sounds", FM.SOUND_NAMES.length >= 117, "got " + FM.SOUND_NAMES.length);
Object.keys(FM.NEW_SOUNDS_V23).forEach(n =>
  check("v2.3 new sound registered + categorized: " + n,
    !!FM.SOUNDS[n] && FM.SOUND_CATEGORIES.includes(FM.SOUNDS[n].cat)));
{
  const fctx = fakeCtx(), dest = fakeNode();
  Object.keys(FM.NEW_SOUNDS_V23).forEach(n => {
    let ok = false;
    try { FM.SOUNDS[n].play(fctx, dest, 0.25, { dur: 0.4, rate: 8, pitch: 1, freq: 520 }); ok = true; }
    catch (e) { ok = false; }
    check("v2.3 new sound runs on stub ctx: " + n, ok);
  });
}
check("v3.2 in-app version text is 3.2",
  html.includes("v3.2") && html.includes("Fruity McLoops v3.2") &&
  html.includes("mix it all • v3.2"));

/* ---------- v2.4: echo-out on pause ---------- */
check("v2.4 ECHO_OUT constants sane",
  FM.ECHO_OUT.feedback > FM.ECHO_OUT.restoreFeedback &&
  FM.ECHO_OUT.feedback > 0 && FM.ECHO_OUT.feedback < 1 &&
  FM.ECHO_OUT.holdMs > 0 && FM.ECHO_OUT.restoreFeedback >= 0,
  JSON.stringify(FM.ECHO_OUT));
{
  const buses = FM.buildSeqFxBuses(fakeCtx(), fakeNode());
  check("v2.4 FX buses expose feedback gain node", !!buses.fb && !!buses.fb.gain);
  const calls = [];
  const rec = { gain: { setTargetAtTime(v, t, tc){ calls.push([v, t, tc]); return this; } } };
  const full = { fb: rec, delayWet: rec, revWet: rec };
  check("v2.4 applyEchoOut ramps feedback up then restores",
    FM.applyEchoOut(full, 10) === true &&
    calls.length >= 2 &&
    calls[0][0] === FM.ECHO_OUT.feedback && calls[0][1] === 10 &&
    calls.some(c => c[0] === FM.ECHO_OUT.restoreFeedback && c[1] === 10 + FM.ECHO_OUT.holdMs / 1000),
    "calls=" + JSON.stringify(calls));
  check("v2.4 applyEchoOut rejects missing buses",
    FM.applyEchoOut(null, 0) === false && FM.applyEchoOut({}, 0) === false);
  check("v2.4 stopSeq wires echo-out + toggle exists",
    html.includes("applyEchoOut(N.seqFx, ctx.currentTime") &&
    html.includes("echoOutChk") && html.includes("Echo-out on stop"));
  check("v2.4 echoOut defaults on and sanitizes",
    FM.DEFAULT_DJ_SETTINGS.echoOut === true &&
    FM.sanitizeDJSettings({}).echoOut === true &&
    FM.sanitizeDJSettings({ echoOut: false }).echoOut === false);
}

/* ---------- v2.4: melody re-roll + per-step note editor ---------- */
{
  const tr = FM.mkTrack("pluck", FM.pattern("x...x...x...x...", "................", "................", "................"));
  tr.melody = "rise";
  const a = FM.rerollMelody(tr, 12345);
  const notesA = tr.notes.slice();
  check("v2.4 reroll keeps rise? no — switches deterministic pattern to random",
    a === "random" && tr.melody === "random" && notesA.some(n => n !== 0));
  const b = FM.rerollMelody(tr, 12345);
  check("v2.4 reroll is deterministic for the same seed",
    JSON.stringify(tr.notes) === JSON.stringify(notesA));
  FM.rerollMelody(tr, 999);
  check("v2.4 reroll with a new seed changes the notes",
    JSON.stringify(tr.notes) !== JSON.stringify(notesA));
  tr.melody = "walk";
  FM.rerollMelody(tr, 777);
  check("v2.4 reroll keeps walk pattern", tr.melody === "walk");
  tr.melody = "off";
  FM.rerollMelody(tr, 5);
  check("v2.4 reroll from off switches to random", tr.melody === "random");
  check("v2.4 rerollMelody returns off for a bad track", FM.rerollMelody(null, 1) === "off");
}
{
  const tr = FM.mkTrack("pluck", FM.pattern("x...............", "................", "................", "................"));
  tr.melody = "rise";
  tr.notes = FM.applyMelodyPattern(tr, "rise");
  const ivLen = FM.scaleIntervals(FM.sanitizeTrackPitch(tr).scale).length;
  check("v2.4 cycleStepDegree starts at root degree 0", FM.noteAtStep(tr, 0) === 0);
  const d1 = FM.cycleStepDegree(tr, 0);
  check("v2.4 cycleStepDegree steps up one degree", d1 === 1 && FM.noteAtStep(tr, 0) === 1);
  for (let i = 0; i < ivLen; i++) FM.cycleStepDegree(tr, 0);
  check("v2.4 cycleStepDegree wraps from the octave back to root",
    FM.noteAtStep(tr, 0) === 0, "ivLen=" + ivLen + " deg=" + FM.noteAtStep(tr, 0));
  check("v2.4 cycleStepDegree ignores out-of-range steps",
    FM.cycleStepDegree(tr, -1) === 0 && FM.cycleStepDegree(tr, 999) === 0);
  check("v2.4 cycleStepDegree plays through the channel chain",
    FM.playTrackSound(fakeCtx(), fakeNode(), 0, tr, null,
      { pitchFactor: FM.stepPitchFactor(tr, 0), freq: FM.stepRootFreq(tr, 0) }) === true);
}
check("v2.4 melody UI has re-roll button + tap-to-cycle wiring",
  html.includes("rerollMelody(tr)") && html.includes("cycleStepDegree(tr, i)") &&
  html.includes("notesEdited") && html.includes("🎲") &&
  html.includes("Shift-click") && html.includes("contextmenu"));
check("v3.2 PWA cache bumped to v3.2",
  fs.readFileSync(path.join(__dirname, "..", "app", "sw.js"), "utf8")
    .includes("fruity-mcloops-v3.2"));

/* ---------- v2.5: step velocity ---------- */
check("v2.5 velocity levels are soft 0.45 / normal 1 / accent 1.5",
  JSON.stringify(FM.VEL_LEVELS) === JSON.stringify([0.45, 1, 1.5]) &&
  JSON.stringify(FM.VEL_NAMES) === JSON.stringify(["soft", "normal", "accent"]));
check("v2.5 defaultVelocities is 128 normal levels",
  FM.defaultVelocities().length === 128 && FM.defaultVelocities().every(v => v === 1));
check("v2.5 sanitizeVelocities clamps junk + pads to 128",
  FM.sanitizeVelocities([0, 2, 9, -1, "x"]).length === 128 &&
  FM.sanitizeVelocities([0, 2, 9, -1, "x"])[0] === 0 &&
  FM.sanitizeVelocities([0, 2, 9, -1, "x"])[1] === 2 &&
  FM.sanitizeVelocities([0, 2, 9, -1, "x"])[2] === 1 &&
  FM.sanitizeVelocities([0, 2, 9, -1, "x"])[3] === 1 &&
  FM.sanitizeVelocities(null).every(v => v === 1));
{
  const tr = FM.mkTrack("kick");
  check("v2.5 mkTrack carries 128 normal velocities",
    Array.isArray(tr.vel) && tr.vel.length === 128 && tr.vel.every(v => v === 1));
  check("v2.5 velocityAtStep / velocityGain default to normal",
    FM.velocityAtStep(tr, 0) === 1 && FM.velocityGain(tr, 0) === 1);
  check("v2.5 cycleStepVelocity walks normal -> accent -> soft -> normal",
    FM.cycleStepVelocity(tr, 0) === 2 && FM.velocityGain(tr, 0) === 1.5 &&
    FM.cycleStepVelocity(tr, 0) === 0 && FM.velocityGain(tr, 0) === 0.45 &&
    FM.cycleStepVelocity(tr, 0) === 1 && FM.velocityGain(tr, 0) === 1);
  check("v2.5 cycleStepVelocity ignores out-of-range steps",
    FM.cycleStepVelocity(tr, -1) === 1 && FM.cycleStepVelocity(tr, 999) === 1);
  check("v2.5 velocities sparse pairs round-trip",
    JSON.stringify(FM.pairsToVelocities(FM.velocitiesToPairs(
      (() => { const v = FM.defaultVelocities(); v[0] = 2; v[7] = 0; return v; })()
    ))) === JSON.stringify((() => { const v = FM.defaultVelocities(); v[0] = 2; v[7] = 0; return v; })()));
  check("v2.5 velocitiesToPairs stores only non-normal levels",
    JSON.stringify(FM.velocitiesToPairs(
      (() => { const v = FM.defaultVelocities(); v[3] = 2; v[9] = 0; return v; })()
    )) === JSON.stringify([[3, 2], [9, 0]]));
  const base = FM.defaultVelocities(); base[0] = 2; base[4] = 0;
  check("v2.5 copyBarVel copies bar 1 into bar 4",
    FM.copyBarVel(base, 0, 3)[48] === 2 && FM.copyBarVel(base, 0, 3)[52] === 0 &&
    FM.copyBarVel(base, 0, 3)[0] === 2);
  check("v2.5 copyBarVel does not mutate the input", base[48] === 1);
  check("v2.5 clearBarVel resets only that bar",
    FM.clearBarVel(FM.copyBarVel(base, 0, 3), 3)[48] === 1 &&
    FM.clearBarVel(FM.copyBarVel(base, 0, 3), 3)[0] === 2);
  const filled = FM.fillLoopVel(base, 0, 2);
  check("v2.5 fillLoopVel fills bar 2 from bar 1, not bar 3",
    filled[16] === 2 && filled[20] === 0 && filled[32] === 1);
  /* project round-trip: velocity + melody seed survive; old files default */
  const vtr = FM.mkTrack("pluck", FM.pattern("x...x...x...x...", "................", "................", "................"));
  vtr.melody = "random"; vtr.melodySeed = 424242;
  vtr.notes = FM.applyMelodyPattern(vtr, "random", 424242);
  FM.cycleStepVelocity(vtr, 0); /* accent on the downbeat */
  FM.cycleStepVelocity(vtr, 4); FM.cycleStepVelocity(vtr, 4); /* soft on step 5 */
  const vst = { bpm: 120, swing: 0, loopBars: 4, fx: Object.assign({}, FM.DEFAULT_FX), tracks: [vtr] };
  const vback = FM.parseProject(FM.serializeProject(vst)).tracks[0];
  check("v2.5 velocity survives project round-trip",
    vback.vel[0] === 2 && vback.vel[4] === 0 && vback.vel[8] === 1);
  check("v2.5 melody seed survives project round-trip",
    vback.melodySeed === 424242 && vback.melody === "random" &&
    JSON.stringify(vback.notes) === JSON.stringify(vtr.notes));
  const oldFile = FM.parseProject(JSON.stringify({ app: "FruityMcLoops", version: 4, bpm: 120, swing: 0,
    loopBars: 4, fx: FM.DEFAULT_FX,
    tracks: [{ sound: "kick", steps: "x".padEnd(128, ".") }] })).tracks[0];
  check("v2.5 old project without vel/seed loads with normal velocities + no seed",
    oldFile.vel.every(v => v === 1) && oldFile.melodySeed === undefined);
  /* playback: velocity gain scales the hit (stub ctx) */
  const fctx = fakeCtx(), dest = fakeNode();
  const plain = FM.mkTrack("kick");
  check("v2.5 playTrackSound with velGain 1 plays",
    FM.playTrackSound(fctx, dest, 0, plain, null, { velGain: 1 }) === true);
  const acc = FM.mkTrack("kick");
  check("v2.5 playTrackSound with accent velGain plays",
    FM.playTrackSound(fctx, dest, 0, acc, null, { velGain: 1.5 }) === true);
  const soft = FM.mkTrack("kick");
  check("v2.5 playTrackSound with soft velGain plays",
    FM.playTrackSound(fctx, dest, 0, soft, null, { velGain: 0.45 }) === true);
  const morphed = FM.mkTrack("kick");
  morphed.morph = 50; morphed.morphTarget = "snare";
  check("v2.5 playTrackSound morph + velGain plays",
    FM.playTrackSound(fctx, dest, 0, morphed, null, { velGain: 1.5 }) === true);
}
check("v2.5 velocity UI exists (mode button, CSS classes, click wiring)",
  html.includes('id="velModeBtn"') && html.includes("Velocity: OFF") &&
  html.includes("velSoft") && html.includes("velAccent") &&
  html.includes("cycleStepVelocity(tr, i)") && html.includes("velMode") &&
  html.includes("🎚️ Velocity mode"));
check("v2.5 bar tools carry velocity (copy / fill / clear)",
  html.includes("copyBarVel(tr.vel") && html.includes("fillLoopVel(tr.vel") &&
  html.includes("clearBarVel(tr.vel"));

/* ---------- v2.5: echo-out tail length ---------- */
check("v2.5 echoOutMs defaults to 2600 and sanitizes",
  FM.DEFAULT_DJ_SETTINGS.echoOutMs === 2600 &&
  FM.sanitizeDJSettings({}).echoOutMs === 2600 &&
  FM.sanitizeDJSettings({ echoOutMs: 100 }).echoOutMs === 500 &&
  FM.sanitizeDJSettings({ echoOutMs: 99999 }).echoOutMs === 6000 &&
  FM.sanitizeDJSettings({ echoOutMs: 1200 }).echoOutMs === 1200);
{
  const calls = [];
  const rec = { gain: { setTargetAtTime(v, t, tc){ calls.push([v, t, tc]); return this; } } };
  const full = { fb: rec, delayWet: rec, revWet: rec };
  check("v2.5 applyEchoOut with custom tail restores at t + holdMs",
    FM.applyEchoOut(full, 10, 1200) === true &&
    calls.some(c => c[0] === FM.ECHO_OUT.restoreFeedback && Math.abs(c[1] - 11.2) < 1e-9),
    "calls=" + JSON.stringify(calls));
  check("v2.5 applyEchoOut without tail still uses the 2.6 s default",
    FM.applyEchoOut(full, 20) === true &&
    calls.some(c => c[0] === FM.ECHO_OUT.restoreFeedback && Math.abs(c[1] - 22.6) < 1e-9));
  check("v2.5 stopSeq passes the DJ tail setting",
    html.includes("applyEchoOut(N.seqFx, ctx.currentTime, djSettings.echoOutMs)"));
}
check("v2.5 echo tail slider UI exists",
  html.includes('id="echoOutMs"') && html.includes('id="echoOutMsVal"') &&
  html.includes("echoOutMs") && html.includes("Tail"));


/* ---------- v2.6: step probability + humanize ---------- */
check("v2.6 prob levels are 100/75/50/25",
  JSON.stringify(FM.PROB_LEVELS) === JSON.stringify([100, 75, 50, 25]));
check("v2.6 defaultProbabilities is 128 x 100%",
  FM.defaultProbabilities().length === 128 && FM.defaultProbabilities().every(v => v === 100));
check("v2.6 sanitizeProbabilities clamps junk + pads",
  FM.sanitizeProbabilities([25, 50, 33, "x"]).length === 128 &&
  FM.sanitizeProbabilities([25, 50, 33, "x"])[0] === 25 &&
  FM.sanitizeProbabilities([25, 50, 33, "x"])[2] === 100 &&
  FM.sanitizeProbabilities(null).every(v => v === 100));
{
  const tr = FM.mkTrack("hat");
  check("v2.6 mkTrack carries prob 100 + humanize 0",
    tr.prob.every(v => v === 100) && tr.humanize === 0);
  check("v2.6 cycleStepProbability walks 100->75->50->25->100",
    FM.cycleStepProbability(tr, 0) === 75 && FM.cycleStepProbability(tr, 0) === 50 &&
    FM.cycleStepProbability(tr, 0) === 25 && FM.cycleStepProbability(tr, 0) === 100);
  check("v2.6 cycleStepProbability ignores out-of-range",
    FM.cycleStepProbability(tr, -1) === 100 && FM.cycleStepProbability(tr, 999) === 100);
  FM.cycleStepProbability(tr, 4); FM.cycleStepProbability(tr, 4); /* 50% */
  check("v2.6 stepFires: 100% always, 50% follows the roll",
    FM.stepFires(tr, 0, 0.999) === true &&
    FM.stepFires(tr, 4, 0.49) === true && FM.stepFires(tr, 4, 0.5) === false &&
    FM.stepFires(tr, 4, 0.99) === false);
  check("v2.6 probabilities sparse pairs round-trip, only non-100 stored",
    JSON.stringify(FM.probabilitiesToPairs(tr.prob)) === JSON.stringify([[4, 50]]) &&
    JSON.stringify(FM.pairsToProbabilities(FM.probabilitiesToPairs(tr.prob))) === JSON.stringify(tr.prob));
  const base = FM.defaultProbabilities(); base[0] = 25; base[4] = 75;
  check("v2.6 copyBarProb / clearBarProb / fillLoopProb",
    FM.copyBarProb(base, 0, 3)[48] === 25 && FM.copyBarProb(base, 0, 3)[52] === 75 &&
    base[48] === 100 &&
    FM.clearBarProb(FM.copyBarProb(base, 0, 3), 3)[48] === 100 &&
    FM.fillLoopProb(base, 0, 2)[16] === 25 && FM.fillLoopProb(base, 0, 2)[32] === 100);
  /* project round-trip + old files */
  tr.humanize = 40;
  const st = { bpm: 120, swing: 0, loopBars: 4, fx: Object.assign({}, FM.DEFAULT_FX), tracks: [tr] };
  const back = FM.parseProject(FM.serializeProject(st)).tracks[0];
  check("v2.6 prob + humanize survive project round-trip",
    back.prob[4] === 50 && back.prob[0] === 100 && back.humanize === 40);
  const old = FM.parseProject(JSON.stringify({ app: "FruityMcLoops", version: 4, bpm: 120, swing: 0,
    loopBars: 4, fx: FM.DEFAULT_FX,
    tracks: [{ sound: "kick", steps: "x".padEnd(128, ".") }] })).tracks[0];
  check("v2.6 old project defaults prob 100 + humanize 0",
    old.prob.every(v => v === 100) && old.humanize === 0);
}
check("v2.6 sanitizeHumanize clamps 0..100",
  FM.sanitizeHumanize(-5) === 0 && FM.sanitizeHumanize(250) === 100 &&
  FM.sanitizeHumanize("x") === 0 && FM.sanitizeHumanize(33.6) === 34);
{
  const tr = FM.mkTrack("kick");
  check("v2.6 humanize 0 is exact (no offset, gain 1)",
    JSON.stringify(FM.humanizeHit(tr, 0.125, () => 0.9)) === JSON.stringify({ offset: 0, gainMul: 1 }));
  tr.humanize = 100;
  const hi = FM.humanizeHit(tr, 0.125, () => 1);
  const lo = FM.humanizeHit(tr, 0.125, () => 0);
  check("v2.6 humanize max offset capped at 20ms, gain jitter +/-25%",
    Math.abs(hi.offset - 0.02) < 1e-9 && Math.abs(hi.gainMul - 1.25) < 1e-9 &&
    Math.abs(lo.offset + 0.02) < 1e-9 && Math.abs(lo.gainMul - 0.75) < 1e-9,
    JSON.stringify([hi, lo]));
  const fast = FM.humanizeHit(tr, 0.04, () => 1);
  check("v2.6 humanize offset scales down at fast step durations",
    Math.abs(fast.offset - 0.014) < 1e-9, "offset=" + fast.offset);
  tr.humanize = 50;
  const half = FM.humanizeHit(tr, 0.125, () => 1);
  check("v2.6 humanize 50 is half strength",
    Math.abs(half.offset - 0.01) < 1e-9 && Math.abs(half.gainMul - 1.125) < 1e-9);
}
check("v2.6 chance UI exists (mode button, CSS, click wiring)",
  html.includes('id="probModeBtn"') && html.includes("Chance: OFF") &&
  html.includes("prob75") && html.includes("cycleStepProbability(tr, i)") &&
  html.includes("🎯 Chance mode"));
check("v2.6 scheduler + WAV export apply chance and humanize",
  (html.match(/stepFires\(tr, /g) || []).length >= 2 &&
  (html.match(/humanizeHit\(tr, sd\)/g) || []).length >= 2);
check("v2.6 Human slider per track + bar tools carry prob",
  html.includes('"Human"') && html.includes("copyBarProb(tr.prob") &&
  html.includes("fillLoopProb(tr.prob") && html.includes("clearBarProb(tr.prob"));
check("v3.2 version text updated",
  html.includes("v3.2</div>") && html.includes("Fruity McLoops v3.2"));


/* ---------- v2.7: beginner layout reorganization ---------- */
{
  const order = ["seqPanel","deckPanel","libPanel","mySoundsPanel","mixerPanel","labPanel","fxPanel","dlPanel","savePanel"]
    .map(id => html.indexOf('id="' + id + '"'));
  check("v2.7 panels in beginner order (sequencer first, songs last)",
    order.every((v, i) => v > 0 && (i === 0 || v > order[i - 1])),
    "positions=" + order.join(","));
  check("v2.7 five numbered plain-language sections",
    ["1 · 🥁 Sequencer — make your beat here",
     "2 · 🎧 Scratch Decks",
     "3 · 🎹 Sounds &amp; Instruments",
     "4 · 🎛️ Mixer &amp; Effects",
     "5 · 🎵 Songs &amp; Saving"].every(t => html.includes(t)));
  check("v2.7 only the sequencer starts open",
    html.includes('id="seqPanel" data-fold="open"') &&
    ["deckPanel","libPanel","mySoundsPanel","mixerPanel","labPanel","fxPanel","dlPanel","savePanel"]
      .every(id => html.includes('id="' + id + '" data-fold="closed"')));
  check("v2.7 plain control labels (no cryptic abbreviations)",
    html.includes('bM.textContent = "Mute"') && html.includes('bS.textContent = "Solo"') &&
    html.includes('bCH.textContent = "Mix"') && html.includes('bC.textContent = "Clear"') &&
    html.includes('"Loud"') && html.includes('"Human"') &&
    !html.includes('bM.textContent = "M"') && !html.includes('"HUM"') &&
    !html.includes('"VOL"') && !html.includes('"CLR"'));
  check("v2.7 beginner hints + how-to present",
    html.includes("New here?") && html.includes("Sound for this row") &&
    html.includes("Melody (tune)") && html.includes("Drag round to scratch") &&
    html.includes("Jump points") && html.includes("Crossfader side: "));
  check("v2.7 jump nav opens the target panel",
    html.includes('querySelectorAll("#jumpNav a")') &&
    html.includes('t.classList.remove("closed")'));
  check("v2.7 every script block parses (no broken UI strings)",
    blocks.every(b => { try { new Function(b); return true; } catch(e){ return false; } }));
  check("v2.7 all panels still present (no features removed)",
    ["decksWrap","xfader","fxDrive","libGrid","customDrop","labTrackSel","pianoWrap",
     "mixerStrips","tracks","seqPlayBtn","demoList","saveProjBtn","exportWavBtn","recMixBtn"]
      .every(id => html.includes('id="' + id + '"')));
}


/* ---------- v2.8: step ratchet / retrigger + Trap Door demo ---------- */
check("v2.8 ratchet levels are 1/2/3/4",
  JSON.stringify(FM.RATCHET_LEVELS) === JSON.stringify([1, 2, 3, 4]));
check("v2.8 defaultRatchets is 128 x 1",
  FM.defaultRatchets().length === 128 && FM.defaultRatchets().every(v => v === 1));
check("v2.8 sanitizeRatchets clamps junk + pads",
  FM.sanitizeRatchets([2, 3, 9, "x"]).length === 128 &&
  FM.sanitizeRatchets([2, 3, 9, "x"])[0] === 2 &&
  FM.sanitizeRatchets([2, 3, 9, "x"])[2] === 1 &&
  FM.sanitizeRatchets(null).every(v => v === 1));
{
  const tr = FM.mkTrack("hat");
  check("v2.8 mkTrack carries ratchet 1 everywhere",
    tr.ratchet.length === 128 && tr.ratchet.every(v => v === 1));
  check("v2.8 cycleStepRatchet walks 1->2->3->4->1",
    FM.cycleStepRatchet(tr, 0) === 2 && FM.cycleStepRatchet(tr, 0) === 3 &&
    FM.cycleStepRatchet(tr, 0) === 4 && FM.cycleStepRatchet(tr, 0) === 1);
  check("v2.8 cycleStepRatchet ignores out-of-range",
    FM.cycleStepRatchet(tr, -1) === 1 && FM.cycleStepRatchet(tr, 999) === 1 &&
    FM.ratchetAtStep(null, 0) === 1 && FM.ratchetAtStep({}, 0) === 1);
  FM.cycleStepRatchet(tr, 14); FM.cycleStepRatchet(tr, 14); /* 3x */
  check("v2.8 ratchets sparse pairs round-trip, only non-1 stored",
    JSON.stringify(FM.ratchetsToPairs(tr.ratchet)) === JSON.stringify([[14, 3]]) &&
    JSON.stringify(FM.pairsToRatchets(FM.ratchetsToPairs(tr.ratchet))) === JSON.stringify(tr.ratchet));
  const base = FM.defaultRatchets(); base[0] = 4; base[4] = 2;
  check("v2.8 copyBarRatchet / clearBarRatchet / fillLoopRatchet",
    FM.copyBarRatchet(base, 0, 3)[48] === 4 && FM.copyBarRatchet(base, 0, 3)[52] === 2 &&
    base[48] === 1 &&
    FM.clearBarRatchet(FM.copyBarRatchet(base, 0, 3), 3)[48] === 1 &&
    FM.fillLoopRatchet(base, 0, 2)[16] === 4 && FM.fillLoopRatchet(base, 0, 2)[32] === 1);
  const st = { bpm: 140, swing: 0, loopBars: 4, fx: Object.assign({}, FM.DEFAULT_FX), tracks: [tr] };
  const back = FM.parseProject(FM.serializeProject(st)).tracks[0];
  check("v2.8 ratchet survives project round-trip",
    back.ratchet[14] === 3 && back.ratchet[0] === 1);
  const old = FM.parseProject(JSON.stringify({ app: "FruityMcLoops", version: 4, bpm: 120, swing: 0,
    loopBars: 4, fx: FM.DEFAULT_FX,
    tracks: [{ sound: "kick", steps: "x".padEnd(128, ".") }] })).tracks[0];
  check("v2.8 old project defaults ratchet 1",
    old.ratchet.every(v => v === 1));
}
check("v2.8 ratchetOffsets splits the slot evenly, stays inside it",
  JSON.stringify(FM.ratchetOffsets(1, 0.12)) === JSON.stringify([0]) &&
  JSON.stringify(FM.ratchetOffsets(2, 0.12)) === JSON.stringify([0, 0.06]) &&
  FM.ratchetOffsets(3, 0.12).length === 3 &&
  Math.abs(FM.ratchetOffsets(3, 0.12)[2] - 0.08) < 1e-9 &&
  FM.ratchetOffsets(4, 0.12).every(o => o >= 0 && o < 0.12) &&
  JSON.stringify(FM.ratchetOffsets(9, 0.12)) === JSON.stringify([0]));
{
  const demo = FM.DEMO_SONGS.find(d => d.id === "trap-door");
  check("v2.8 Trap Door demo exists (11 demos now)",
    !!demo && FM.DEMO_SONGS.length === 11 && demo.genre === "Trap");
  const st = FM.demoToState(demo);
  const hat = st.tracks.find(t => t.sound === "hat");
  const clap = st.tracks.find(t => t.sound === "clapstack");
  check("v2.8 Trap Door ratchets land on lit steps",
    hat.ratchet[14] === 3 && hat.ratchet[46] === 4 && hat.steps[14] && hat.steps[46] &&
    clap.ratchet[60] === 2 && clap.steps[60] &&
    st.tracks.every(t => t.ratchet.every((v, i) => v === 1 || t.steps[i])));
  check("v2.8 every demo still builds a valid state",
    FM.DEMO_SONGS.every(d => { const s2 = FM.demoToState(d);
      return s2 && s2.tracks.length > 0 && s2.tracks.every(t => t.ratchet.length === 128); }));
}
check("v2.8 repeat UI exists (mode button, CSS, click wiring)",
  html.includes('id="ratchetModeBtn"') && html.includes("Repeat: OFF") &&
  html.includes(".cell.on.ratchet") && html.includes("cycleStepRatchet(tr, i)") &&
  html.includes("🔁 Repeat mode"));
check("v2.9 scheduler + WAV export apply ratchet hits (offsets + ramp gains)",
  (html.match(/ratchetHits\(ratchetAtStep\(tr, /g) || []).length >= 2);
check("v2.8 bar tools + row clear carry ratchet",
  html.includes("copyBarRatchet(tr.ratchet") &&
  html.includes("fillLoopRatchet(tr.ratchet") && html.includes("clearBarRatchet(tr.ratchet") &&
  html.includes("tr.ratchet = defaultRatchets()"));
check("v2.8 edit modes are mutually exclusive",
  html.includes("if (ratchetMode && velMode") && html.includes("if (probMode && ratchetMode") &&
  html.includes("if (velMode && ratchetMode"));

/* ---------- v2.9: ratchet ramp + morph pairs + Roll Call demo ---------- */
check("v2.9 ramp levels are flat/up/down",
  JSON.stringify(FM.RAMP_LEVELS) === JSON.stringify([0, 1, -1]) &&
  FM.defaultRamps().length === 128 && FM.defaultRamps().every(v => v === 0));
check("v2.9 sanitizeRamps clamps junk + pads",
  FM.sanitizeRamps([1, -1, 7, "x"]).length === 128 &&
  FM.sanitizeRamps([1, -1, 7, "x"])[0] === 1 &&
  FM.sanitizeRamps([1, -1, 7, "x"])[1] === -1 &&
  FM.sanitizeRamps([1, -1, 7, "x"])[2] === 0 &&
  FM.sanitizeRamps(null).every(v => v === 0));
{
  const tr = FM.mkTrack("hat");
  check("v2.9 mkTrack carries flat ramp everywhere",
    tr.ramp.length === 128 && tr.ramp.every(v => v === 0));
  check("v2.9 cycleStepRamp walks flat->up->down->flat",
    FM.cycleStepRamp(tr, 0) === 1 && FM.cycleStepRamp(tr, 0) === -1 &&
    FM.cycleStepRamp(tr, 0) === 0);
  check("v2.9 cycleStepRamp ignores out-of-range",
    FM.cycleStepRamp(tr, -1) === 0 && FM.cycleStepRamp(tr, 999) === 0 &&
    FM.rampAtStep(null, 0) === 0 && FM.rampAtStep({}, 0) === 0);
  FM.cycleStepRamp(tr, 14); /* up */
  FM.cycleStepRamp(tr, 30); FM.cycleStepRamp(tr, 30); /* down */
  check("v2.9 ramps sparse pairs round-trip, only non-flat stored",
    JSON.stringify(FM.rampsToPairs(tr.ramp)) === JSON.stringify([[14, 1], [30, -1]]) &&
    JSON.stringify(FM.pairsToRamps(FM.rampsToPairs(tr.ramp))) === JSON.stringify(tr.ramp));
  const base = FM.defaultRamps(); base[0] = 1; base[4] = -1;
  check("v2.9 copyBarRamp / clearBarRamp / fillLoopRamp",
    FM.copyBarRamp(base, 0, 3)[48] === 1 && FM.copyBarRamp(base, 0, 3)[52] === -1 &&
    base[48] === 0 &&
    FM.clearBarRamp(FM.copyBarRamp(base, 0, 3), 3)[48] === 0 &&
    FM.fillLoopRamp(base, 0, 2)[16] === 1 && FM.fillLoopRamp(base, 0, 2)[32] === 0);
  const st = { bpm: 142, swing: 0, loopBars: 4, fx: Object.assign({}, FM.DEFAULT_FX), tracks: [tr] };
  const back = FM.parseProject(FM.serializeProject(st)).tracks[0];
  check("v2.9 ramp survives project round-trip",
    back.ramp[14] === 1 && back.ramp[30] === -1 && back.ramp[0] === 0);
  const old = FM.parseProject(JSON.stringify({ app: "FruityMcLoops", version: 4, bpm: 120, swing: 0,
    loopBars: 4, fx: FM.DEFAULT_FX,
    tracks: [{ sound: "kick", steps: "x".padEnd(128, ".") }] })).tracks[0];
  check("v2.9 old project defaults flat ramp", old.ramp.every(v => v === 0));
}
check("v2.9 ramp gains: flat is all 1, single hit is 1",
  JSON.stringify(FM.ratchetRampGains(4, 0)) === JSON.stringify([1, 1, 1, 1]) &&
  JSON.stringify(FM.ratchetRampGains(1, 1)) === JSON.stringify([1]) &&
  JSON.stringify(FM.ratchetRampGains(9, 1)) === JSON.stringify([1]));
{
  const up = FM.ratchetRampGains(4, 1), down = FM.ratchetRampGains(4, -1);
  check("v2.9 ramp gains swell 0.45->1.15 and fade in reverse",
    Math.abs(up[0] - 0.45) < 1e-9 && Math.abs(up[3] - 1.15) < 1e-9 &&
    up[0] < up[1] && up[1] < up[2] && up[2] < up[3] &&
    Math.abs(down[0] - 1.15) < 1e-9 && Math.abs(down[3] - 0.45) < 1e-9 &&
    down[0] > down[1] && down[1] > down[2] && down[2] > down[3] &&
    JSON.stringify(FM.ratchetRampGains(2, 1)) === JSON.stringify([0.45, 1.15]));
  const hits = FM.ratchetHits(4, 0.12, 1);
  check("v2.9 ratchetHits pairs offsets with ramp gains",
    hits.length === 4 && hits[0].offset === 0 &&
    Math.abs(hits[3].offset - 0.09) < 1e-9 &&
    Math.abs(hits[0].gain - 0.45) < 1e-9 && Math.abs(hits[3].gain - 1.15) < 1e-9 &&
    FM.ratchetHits(1, 0.12, -1).length === 1 && FM.ratchetHits(1, 0.12, -1)[0].gain === 1);
}
check("v2.9 ramp UI exists (mode button, CSS, click wiring)",
  html.includes('id="rampModeBtn"') && html.includes("Ramp: OFF") &&
  html.includes(".cell.on.rampUp") && html.includes(".cell.on.rampDown") &&
  html.includes("cycleStepRamp(tr, i)") && html.includes("📈 Ramp mode"));
check("v2.9 bar tools + row clear carry ramp",
  html.includes("copyBarRamp(tr.ramp") && html.includes("fillLoopRamp(tr.ramp") &&
  html.includes("clearBarRamp(tr.ramp") && html.includes("tr.ramp = defaultRamps()"));
check("v2.9 ramp mode is mutually exclusive with the other edit modes",
  html.includes("if (rampMode && velMode") && html.includes("if (rampMode && probMode") &&
  html.includes("if (rampMode && ratchetMode") && html.includes("if (velMode && rampMode") &&
  html.includes("if (probMode && rampMode") && html.includes("if (ratchetMode && rampMode"));

/* morph pairs */
check("v2.9 four curated morph pairs with plain labels",
  FM.MORPH_PAIRS.length === 4 &&
  FM.MORPH_PAIRS.every(p => p.id && p.label.includes("→") && p.fromLabel && p.toLabel) &&
  FM.morphPairById("techno-dubstep").label === "Techno → Dubstep" &&
  FM.morphPairById("nope") === null);
check("v2.9 every morph pair maps every base track to a real, different sound",
  FM.MORPH_PAIRS.every(pair => {
    const st = FM.morphPairToState(pair.id, 0);
    return st && st.tracks.length > 0 && st.tracks.every(tr =>
      pair.map[tr.sound] && FM.SOUNDS[pair.map[tr.sound]] &&
      pair.map[tr.sound] !== tr.sound && tr.morphTarget === pair.map[tr.sound]);
  }));
check("v2.9 morph amount 0 = first genre, 100 = second (sounds + tempo + swing)",
  FM.MORPH_PAIRS.every(pair => {
    const a = FM.morphPairToState(pair.id, 0), b = FM.morphPairToState(pair.id, 100);
    return a.bpm === pair.bpmFrom && a.swing === pair.swingFrom &&
      a.tracks.every(tr => tr.morph === 0) &&
      b.bpm === pair.bpmTo && b.swing === pair.swingTo &&
      b.tracks.every(tr => tr.morph === 100);
  }));
{
  const mid = FM.morphPairToState("techno-dubstep", 50);
  check("v2.9 morph midpoint blends halfway and glides tempo",
    mid.bpm === 136 && mid.swing === 5 &&
    mid.tracks.every(tr => tr.morph === 50) && mid.pairId === "techno-dubstep");
  check("v2.9 morph amount is sanitized, unknown pair is null",
    FM.sanitizeMorphAmount(-5) === 0 && FM.sanitizeMorphAmount(250) === 100 &&
    FM.sanitizeMorphAmount("x") === 0 && FM.morphPairToState("nope", 50) === null &&
    FM.setMorphPairAmount([], null, 50) === null);
  const st = FM.morphPairToState("house-trap", 0);
  const tempo = FM.setMorphPairAmount(st.tracks, FM.morphPairById("house-trap"), 100);
  check("v2.9 setMorphPairAmount re-blends live tracks in place",
    tempo.bpm === 140 && tempo.swing === 0 &&
    st.tracks.every(tr => tr.morph === 100 && tr.morphTarget));
  const back = FM.parseProject(FM.serializeProject(
    FM.morphPairToState("boombap-jungle", 75)));
  check("v2.9 morphed state survives project round-trip",
    back.bpm === 153 && back.tracks.every(tr => tr.morph === 75 && tr.morphTarget));
}
check("v2.9 morph pair UI exists (select, load button, slider, wiring)",
  html.includes('id="morphPairSel"') && html.includes('id="morphPairLoadBtn"') &&
  html.includes('id="morphPairSlider"') && html.includes("morphPairToState(mpSel.value, 0)") &&
  html.includes("setMorphPairAmount(tracks, pair, +mpSlider.value)") &&
  html.includes("🧬 Morph Pair"));

/* Roll Call demo */
{
  const demo = FM.DEMO_SONGS.find(d => d.id === "roll-call");
  check("v2.9 Roll Call demo exists (11 demos now)",
    !!demo && FM.DEMO_SONGS.length === 11 && demo.genre === "Trap" && demo.bpm === 142);
  const st = FM.demoToState(demo);
  const hat = st.tracks.find(t => t.sound === "hat");
  const shaker = st.tracks.find(t => t.sound === "shaker");
  check("v2.9 Roll Call ramps land on lit repeating steps",
    hat.ratchet[14] === 4 && hat.ramp[14] === 1 && hat.steps[14] &&
    hat.ratchet[30] === 3 && hat.ramp[30] === -1 && hat.steps[30] &&
    shaker.ratchet[15] === 3 && shaker.ramp[15] === -1 && shaker.steps[15] &&
    st.tracks.every(t => t.ramp.every((v, i) => v === 0 || (t.steps[i] && t.ratchet[i] > 1))));
  check("v2.9 every demo still builds a valid state with ramp arrays",
    FM.DEMO_SONGS.every(d => { const s2 = FM.demoToState(d);
      return s2 && s2.tracks.length > 0 &&
        s2.tracks.every(t => t.ramp.length === 128 && t.ratchet.length === 128); }));
}

/* ---------- v3.0: groove templates + 6 new sounds + Groove Theory ---------- */
check("v3.0 six groove templates with plain labels + sane ranges",
  FM.GROOVE_TEMPLATES.length === 6 &&
  FM.GROOVE_TEMPLATES.every(g => g.id && g.label && g.desc &&
    g.swing >= 0 && g.swing <= 50 && g.humanize >= 0 && g.humanize <= 100) &&
  new Set(FM.GROOVE_TEMPLATES.map(g => g.id)).size === 6 &&
  FM.grooveTemplateById("mpc-swing").label === "MPC Swing" &&
  FM.grooveTemplateById("nope") === null);
{
  const trs = FM.defaultTracks();
  trs.forEach(t => { t.humanize = 77; });
  const applied = FM.applyGrooveTemplate(trs, "loose-funk");
  check("v3.0 applyGrooveTemplate sets swing + every track humanize",
    applied.swing === 14 && applied.humanize === 38 &&
    applied.template.id === "loose-funk" &&
    trs.every(t => t.humanize === 38));
  const straight = FM.applyGrooveTemplate(trs, "straight-techno");
  check("v3.0 straight-techno resets swing + humanize to zero",
    straight.swing === 0 && straight.humanize === 0 &&
    trs.every(t => t.humanize === 0));
  check("v3.0 unknown groove / bad tracks return null, tracks untouched",
    FM.applyGrooveTemplate(trs, "nope") === null &&
    FM.applyGrooveTemplate(null, "mpc-swing") === null &&
    trs.every(t => t.humanize === 0));
  const st = { bpm: 104, swing: applied.swing, loopBars: 4,
    fx: Object.assign({}, FM.DEFAULT_FX), tracks: trs };
  FM.applyGrooveTemplate(trs, "boom-bap-bounce");
  st.swing = 18;
  const back = FM.parseProject(FM.serializeProject(st));
  check("v3.0 groove survives project round-trip (swing + humanize)",
    back.swing === 18 && back.tracks.every(t => t.humanize === 20));
}
check("v3.0 groove UI exists (select, apply button, wiring)",
  html.includes('id="grooveSel"') && html.includes('id="grooveApplyBtn"') &&
  html.includes("applyGrooveTemplate(tracks, grooveSel.value)") &&
  html.includes("🕺 Groove Template"));
check("v3.0 six new sounds registered + categorized (123 total)",
  Object.keys(FM.NEW_SOUNDS_V30).length === 6 &&
  FM.SOUND_NAMES.length === 123 &&
  ["funkkick","ghostsnare","slapbass","wahkeys","hornstab","vinylpop"]
    .every(n => FM.SOUNDS[n] && typeof FM.SOUNDS[n].play === "function" &&
      FM.SOUND_CATEGORIES.includes(FM.soundCategory(n))));
{
  const demo = FM.DEMO_SONGS.find(d => d.id === "groove-theory");
  check("v3.0 Groove Theory demo exists (11 demos now)",
    !!demo && FM.DEMO_SONGS.length === 11 && demo.genre === "Funk" &&
    demo.bpm === 104 && demo.swing === 14);
  const st = FM.demoToState(demo);
  check("v3.0 Groove Theory uses the new sounds + melodies",
    ["funkkick","ghostsnare","slapbass","wahkeys","hornstab","vinylpop"]
      .every(n => st.tracks.some(t => t.sound === n)) &&
    st.tracks.find(t => t.sound === "slapbass").melody === "walk" &&
    st.swing === 14 && st.bpm === 104);
  check("v3.0 every demo still builds a valid state",
    FM.DEMO_SONGS.every(d => { const s2 = FM.demoToState(d);
      return s2 && s2.tracks.length > 0 &&
        s2.tracks.every(t => FM.SOUNDS[t.sound] && t.steps.length === 128); }));
}
check("v3.0 version strings bumped",
  html.includes("v3.2") && html.includes("123 instruments") &&
  html.includes("Groove Templates"));

/* ---------- v3.1: CDJ DJ decks ---------- */
check("v3.1 CDJ tempo rate + effective BPM",
  FM.cdjTempoRate(0) === 1 && Math.abs(FM.cdjTempoRate(16) - 1.16) < 1e-9 &&
  Math.abs(FM.cdjTempoRate(-16) - 0.84) < 1e-9 &&
  Math.abs(FM.cdjTempoRate(99) - 1.16) < 1e-9 &&
  Math.abs(FM.cdjEffectiveBpm(120, 10) - 132) < 1e-9 &&
  FM.cdjEffectiveBpm(0, 10) === 0);
check("v3.1 CDJ sync pct within range only",
  Math.abs(FM.cdjSyncPct(132, 120) - 10) < 1e-9 &&
  FM.cdjSyncPct(200, 100) === null && FM.cdjSyncPct(0, 120) === null &&
  FM.cdjSyncPct(120, 0) === null);
check("v3.1 CDJ crossfade equal-power A/B",
  FM.cdjCrossfade("L", -1) === 1 && FM.cdjCrossfade("R", -1) === 0 &&
  FM.cdjCrossfade("L", 1) < 1e-9 && FM.cdjCrossfade("R", 1) === 1 &&
  Math.abs(FM.cdjCrossfade("L", 0) - Math.SQRT1_2) < 1e-9);
check("v3.1 CDJ hot cues land on bar starts",
  FM.cdjHotCuePos(0, 4, 8) === 0 && FM.cdjHotCuePos(1, 4, 8) === 2 &&
  FM.cdjHotCuePos(3, 4, 8) === 6 && FM.cdjHotCuePos(9, 4, 8) === 6 &&
  FM.cdjHotCuePos(2, 4, 0) === 0);
{
  const loop = FM.cdjBeatLoop(1.2, 4, 120, 8); /* beat = 0.5s */
  check("v3.1 CDJ beat loop snaps to beat grid",
    loop && loop.start === 1 && loop.end === 3 &&
    FM.cdjBeatLoop(0, 1, 120, 8).end === 0.5 &&
    FM.cdjBeatLoop(0, 4, 0, 8) === null);
  check("v3.1 CDJ position wraps in loop and full track",
    FM.cdjWrapPos(3.5, 8, loop) === 1.5 &&
    FM.cdjWrapPos(0.5, 8, loop) === 2.5 &&
    FM.cdjWrapPos(9, 8, null) === 1 &&
    FM.cdjWrapPos(-1, 8, null) === 7);
}
check("v3.1 CDJ booth UI exists (panel, decks, mixer, wiring)",
  html.includes('id="cdjPanel"') && html.includes('id="cdjBooth"') &&
  html.includes("buildCdjUI()") && html.includes("cdjRenderState") &&
  html.includes("cdjXfader") && html.includes("HOT ") &&
  html.includes("SYNC TO OTHER DECK") && html.includes("CUE SOLO") &&
  html.includes("My Beat (current pattern)") &&
  html.includes("berlin-4am") && html.includes("sunset-groove"));
check("v3.1 CDJ section sits after scratch decks, before sounds",
  html.indexOf('id="deckPanel"') < html.indexOf('id="cdjPanel"') &&
  html.indexOf('id="cdjPanel"') < html.indexOf('id="libPanel"'));

/* ---------- v3.1: voice changer ---------- */
check("v3.1 voice presets match standalone app (10 presets)",
  FM.VOICE_PRESETS.length === 10 &&
  FM.voicePresetById("chipmunk").pitch === 12 &&
  FM.voicePresetById("demon").pitch === -12 &&
  FM.voicePresetById("demon").distortion && FM.voicePresetById("demon").thicken &&
  FM.voicePresetById("robot").ringMod && FM.voicePresetById("robot").scale === "single" &&
  FM.voicePresetById("slowmo").speed === 0.6 &&
  FM.voicePresetById("fast").speed === 1.6 &&
  FM.voicePresetById("nope") === null);
check("v3.1 voice pitch/speed rate math",
  FM.voicePitchRate(0, 1) === 1 && FM.voicePitchRate(12, 1) === 2 &&
  FM.voicePitchRate(-12, 1) === 0.5 &&
  Math.abs(FM.voicePitchRate(0, 0.5) - 0.5) < 1e-9 &&
  FM.voicePitchRate(99, 99) === 4);
check("v3.1 autotune snaps midi to key/scale",
  FM.snapMidiToScale(61, 0, "major") === 60 &&
  FM.snapMidiToScale(66, 0, "major") === 65 &&
  FM.snapMidiToScale(61, 0, "chromatic") === 61 &&
  FM.snapMidiToScale(63, 0, "single") === 60 &&
  FM.snapMidiToScale(70, 0, "minor") === 70 &&
  Math.abs(FM.autotuneRate(440, 9, "single") - 1) < 1e-9 &&
  FM.autotuneRate(0, 0, "major") === 1);
{
  const sr = 44100, tone = new Float32Array(sr / 2);
  for (let i = 0; i < tone.length; i++) tone[i] = Math.sin(2 * Math.PI * 220 * i / sr) * 0.6;
  const f = FM.detectPitchAutocorr(tone, sr);
  check("v3.1 pitch detection finds 220Hz tone, silence is null",
    f && Math.abs(f - 220) < 6 &&
    FM.detectPitchAutocorr(new Float32Array(4096), sr) === null);
}
check("v3.1 voice UI exists (record/play/presets/deck load/live)",
  html.includes('id="voicePanel"') && html.includes('id="voiceRecBtn"') &&
  html.includes('id="voicePresetSel"') && html.includes("buildVoiceUI()") &&
  html.includes("voiceRender") && html.includes("LOAD ON DJ DECK A") &&
  html.includes("ADD TO MY SOUNDS") && html.includes("LIVE VOICE (PITCH + FX)") &&
  html.includes("Microphone permission denied"));
check("v3.1 voice section after CDJ decks, before sounds",
  html.indexOf('id="cdjPanel"') < html.indexOf('id="voicePanel"') &&
  html.indexOf('id="voicePanel"') < html.indexOf('id="libPanel"'));


/* ---------- v3.2: key-lock / WSOLA / per-note autotune / live pitch ---------- */
{
  const sr = 44100;
  const sine = (f, sec) => { const x = new Float32Array(Math.round(sr * sec));
    for (let i = 0; i < x.length; i++) x[i] = Math.sin(2 * Math.PI * f * i / sr) * 0.6; return x; };
  const estFreq = (x, a, b) => { let c = 0;
    for (let i = a + 1; i < b; i++) if (x[i - 1] <= 0 && x[i] > 0) c++;
    return c / ((b - a) / sr); };
  const mid = x => estFreq(x, Math.floor(x.length * 0.3), Math.floor(x.length * 0.9));

  const stretched = FM.wsolaTimeStretch([sine(220, 1)], sr, 1.5);
  check("v3.2 WSOLA stretch 1.5x: length grows, pitch stays 220Hz",
    Math.abs(stretched[0].length / sr - 1.5) < 0.01 && Math.abs(mid(stretched[0]) - 220) < 8);
  const keyLocked = FM.wsolaTimeStretch([sine(220, 2), sine(220, 2)], sr,
    FM.cdjKeyLockStretch(1.16), 4096);
  check("v3.2 key-lock +16% tempo: shorter loop, pitch unchanged",
    Math.abs(keyLocked[0].length / sr - 2 / 1.16) < 0.01 &&
    Math.abs(mid(keyLocked[0]) - 220) < 8 && keyLocked.length === 2);
  check("v3.2 WSOLA identity + clamp guards",
    FM.wsolaTimeStretch([sine(220, 0.2)], sr, 1)[0].length === Math.round(sr * 0.2) &&
    FM.wsolaTimeStretch([new Float32Array(0)], sr, 2)[0].length === 0);
  const up = FM.pitchShiftChannels([sine(220, 1)], sr, 12);
  check("v3.2 voice pitch +12: 440Hz, duration preserved",
    Math.abs(up[0].length / sr - 1) < 0.01 && Math.abs(mid(up[0]) - 440) < 14);
  const down = FM.pitchShiftChannels([sine(440, 1)], sr, -12);
  check("v3.2 voice pitch -12: 220Hz, duration preserved",
    Math.abs(down[0].length / sr - 1) < 0.01 && Math.abs(mid(down[0]) - 220) < 8);
  const slow = FM.speedChangeChannels([sine(220, 1)], sr, 0.6);
  check("v3.2 voice speed 0.6x: longer, pitch stays 220Hz",
    Math.abs(slow[0].length / sr - 1 / 0.6) < 0.02 && Math.abs(mid(slow[0]) - 220) < 8);
  const fast = FM.speedChangeChannels([sine(220, 1)], sr, 1.6);
  check("v3.2 voice speed 1.6x: shorter, pitch stays 220Hz",
    Math.abs(fast[0].length / sr - 1 / 1.6) < 0.02 && Math.abs(mid(fast[0]) - 220) < 8);

  /* per-note autotune: sharp A (~226Hz) then flat F (~340Hz), key C major */
  const two = new Float32Array(sr);
  for (let i = 0; i < sr / 2; i++) two[i] = Math.sin(2 * Math.PI * 226 * i / sr) * 0.6;
  for (let i = sr / 2; i < sr; i++) two[i] = Math.sin(2 * Math.PI * 345 * i / sr) * 0.6;
  const plan = FM.autotunePlan(two, sr, 0, "major", 1, 1);
  check("v3.2 autotune plan tracks notes per frame",
    plan.voicedFrames > 20 &&
    plan.frames[8].correction < -0.2 &&               /* 226Hz pulled down to A 220 */
    plan.frames[plan.frames.length - 4].correction > 0.12); /* 345Hz pushed up to F 349 */
  const tuned = FM.autotuneChannels([two], sr, 0, "major", 1, 1);
  const f1 = estFreq(tuned.channels[0], Math.floor(sr * 0.18), Math.floor(sr * 0.42));
  const f2 = estFreq(tuned.channels[0], Math.floor(sr * 0.68), Math.floor(sr * 0.92));
  check("v3.2 per-note autotune snaps both notes, length preserved",
    tuned.channels[0].length === sr && Math.abs(f1 - 220) < 7 && Math.abs(f2 - 349.23) < 10);
  const gentle = FM.autotunePlan(two, sr, 0, "major", 0.5, 1);
  check("v3.2 autotune strength scales correction",
    Math.abs(gentle.frames[8].correction) < Math.abs(plan.frames[8].correction) &&
    Math.abs(gentle.frames[8].correction) > 0.05);
  check("v3.2 autotune silence = no voiced frames, no crash",
    FM.autotunePlan(new Float32Array(sr / 2), sr, 0, "major", 1, 1).voicedFrames === 0);

  /* live granular pitch shifter */
  const liveTest = st => {
    const sh = new FM.GranularPitchShifter(sr, st);
    const inp = sine(220, 1), out = new Float32Array(inp.length);
    for (let i = 0; i < inp.length; i += 4096)
      sh.process(inp.subarray(i, i + 4096), out.subarray(i, i + 4096));
    return mid(out);
  };
  check("v3.2 live pitch shifter +12/-12/0 semitones",
    Math.abs(liveTest(12) - 440) < 22 && Math.abs(liveTest(-12) - 110) < 10 &&
    Math.abs(liveTest(0) - 220) < 8);
  const sh2 = new FM.GranularPitchShifter(sr, 0);
  sh2.setSemitones(7);
  check("v3.2 live shifter ratio follows semitone change",
    Math.abs(sh2.ratio - Math.pow(2, 7 / 12)) < 1e-9);

  /* reverse scratch + split cue mapping */
  const rev = FM.reverseChannels([Float32Array.from([1, 2, 3, 4])]);
  check("v3.2 reverse buffer + offset mapping",
    rev[0][0] === 4 && rev[0][3] === 1 &&
    FM.cdjReverseOffset(2, 8) === 6 && FM.cdjReverseOffset(0, 8) === 8 &&
    FM.cdjReverseOffset(9, 8) === 0);
  check("v3.2 key-lock offset + split-cue pan mapping",
    Math.abs(FM.cdjKeyLockOffset(4, 1.16) - 4 / 1.16) < 1e-9 &&
    FM.cdjSplitPan(true, true, true) === -1 && FM.cdjSplitPan(false, true, true) === 1 &&
    FM.cdjSplitPan(true, false, true) === 0 && FM.cdjSplitPan(true, true, false) === 0);
}
check("v3.2 UI: key lock, split cue, autotune sliders, live pitch",
  html.includes("KEY LOCK") && html.includes("cdjRenderKeyLock") &&
  html.includes("SPLIT CUE") && html.includes("cdjSplitCue") &&
  html.includes("revBuffer") && html.includes("scratchDir") &&
  html.includes('id="voiceStrength"') && html.includes('id="voiceRetune"') &&
  html.includes("autotuneChannels") && html.includes("pitchShiftChannels") &&
  html.includes("voiceMakePitchNode") && html.includes("AudioWorklet") &&
  html.includes("createScriptProcessor"));

console.log("\n" + pass + " passed, " + fail + " failed");
process.exit(fail ? 1 : 0);
