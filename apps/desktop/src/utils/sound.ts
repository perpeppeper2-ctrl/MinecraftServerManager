export interface SoundPrefs {
  enabled: boolean;
  volume: number; // 0..1
}

export type UiSoundKind = 'click' | 'nav' | 'success' | 'error';

const STORAGE_KEY = 'msm_sound_prefs_v1';

let audioCtx: AudioContext | null = null;

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const Ctor =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctor) return null;
  if (!audioCtx) {
    audioCtx = new Ctor();
  }
  if (audioCtx.state === 'suspended') {
    void audioCtx.resume().catch(() => {});
  }
  return audioCtx;
}

export function loadSoundPrefs(): SoundPrefs {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return { enabled: false, volume: 0.35 };
    const parsed = JSON.parse(raw) as Partial<SoundPrefs>;
    return {
      enabled: Boolean(parsed.enabled),
      volume: typeof parsed.volume === 'number' ? Math.max(0, Math.min(1, parsed.volume)) : 0.35,
    };
  } catch {
    return { enabled: false, volume: 0.35 };
  }
}

export function saveSoundPrefs(prefs: SoundPrefs): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(prefs));
  } catch {
    // Ignore storage errors (private mode, etc.).
  }
}

export function playUiSound(kind: UiSoundKind, prefs: SoundPrefs, force = false): void {
  if ((!prefs.enabled && !force) || prefs.volume <= 0.005) return;
  const ctx = getAudioContext();
  if (!ctx) return;

  const now = ctx.currentTime;
  const vol = Math.max(0.01, Math.min(1, prefs.volume)) * 0.14;

  const playTone = (
    freqStart: number,
    freqEnd: number,
    duration: number,
    delay: number,
    type: OscillatorType
  ) => {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freqStart, now + delay);
    if (freqEnd !== freqStart) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(40, freqEnd), now + delay + duration);
    }
    gain.gain.setValueAtTime(0.0001, now + delay);
    gain.gain.linearRampToValueAtTime(vol, now + delay + 0.01);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + delay + duration);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now + delay);
    osc.stop(now + delay + duration + 0.02);
  };

  if (kind === 'click') {
    playTone(320, 210, 0.06, 0, 'triangle');
  } else if (kind === 'nav') {
    playTone(420, 310, 0.07, 0, 'square');
  } else if (kind === 'success') {
    playTone(523.25, 523.25, 0.09, 0, 'sine');
    playTone(659.25, 783.99, 0.14, 0.07, 'triangle');
  } else if (kind === 'error') {
    playTone(190, 125, 0.16, 0, 'sawtooth');
  }
}
