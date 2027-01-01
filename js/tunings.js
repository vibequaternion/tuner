// MIDI note numbers, from the 6th (thickest) string to the 1st.
export const TUNINGS = [
  { id: 'standard', strings: [40, 45, 50, 55, 59, 64] },
  { id: 'dropD', strings: [38, 45, 50, 55, 59, 64] },
  { id: 'eFlat', strings: [39, 44, 49, 54, 58, 63], flats: true },
  { id: 'dStandard', strings: [38, 43, 48, 53, 57, 62] },
  { id: 'dadgad', strings: [38, 45, 50, 55, 57, 62] },
  { id: 'openG', strings: [38, 43, 50, 55, 59, 62] },
  { id: 'chromatic', strings: null },
];

const SHARPS = ['C', 'C♯', 'D', 'D♯', 'E', 'F', 'F♯', 'G', 'G♯', 'A', 'A♯', 'B'];
const FLATS = ['C', 'D♭', 'D', 'E♭', 'E', 'F', 'G♭', 'G', 'A♭', 'A', 'B♭', 'B'];

export const getTuning = (id) => TUNINGS.find((t) => t.id === id) ?? TUNINGS[0];

export function noteName(midi, flats = false) {
  return (flats ? FLATS : SHARPS)[((midi % 12) + 12) % 12];
}

export const noteOctave = (midi) => Math.floor(midi / 12) - 1;

export const midiToFreq = (midi, a4 = 440) => a4 * 2 ** ((midi - 69) / 12);

export const freqToMidi = (freq, a4 = 440) => 69 + 12 * Math.log2(freq / a4);

export const centsBetween = (freq, reference) => 1200 * Math.log2(freq / reference);
