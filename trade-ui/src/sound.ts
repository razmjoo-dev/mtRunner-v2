/**
 * The alert's sound, made on the page. Android sends a page's sound where the phone's sound goes: to the
 * headset while one is plugged in or paired, and to the speaker only when none is there. So nothing here
 * chooses an output; the headset takes the sound by itself.
 */
let audio: AudioContext | null = null;

/** The page's sound, made or woken up. Browsers let a page make sound only after a tap, so the first one unlocks it. */
function ready(): AudioContext | null {
  if (!audio) {
    const Context = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Context) return null;
    audio = new Context();
  }
  if (audio.state === 'suspended') void audio.resume();
  return audio;
}

/** Call once at start: the first tap anywhere makes the alerts' sound possible. */
export function unlockSound(): void {
  document.addEventListener('pointerdown', () => void ready(), { capture: true, passive: true });
}

/** Three short tones, the last one higher. */
export function playAlert(): void {
  const context = ready();
  if (!context) return;
  const start = context.currentTime + 0.02;
  [0, 0.35, 0.7].forEach((offset, i) => {
    const at = start + offset;
    const tone = context.createOscillator();
    const gain = context.createGain();
    tone.type = 'sine';
    tone.frequency.value = i === 2 ? 1320 : 880;
    gain.gain.setValueAtTime(0.0001, at);
    gain.gain.exponentialRampToValueAtTime(0.4, at + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, at + 0.25);
    tone.connect(gain).connect(context.destination);
    tone.start(at);
    tone.stop(at + 0.3);
  });
}
