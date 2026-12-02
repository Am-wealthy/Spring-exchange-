export const SOUND_ENABLED_STORAGE_KEY = 'gpc_sound_enabled_v1';

export function parseSoundEnabledFlag(raw: string | null | undefined): boolean {
  return raw === 'true' || raw === '1';
}

export function loadSoundEnabledPreference(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return parseSoundEnabledFlag(window.localStorage.getItem(SOUND_ENABLED_STORAGE_KEY));
  } catch {
    return false;
  }
}

export function saveSoundEnabledPreference(enabled: boolean): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(SOUND_ENABLED_STORAGE_KEY, enabled ? 'true' : 'false');
  } catch {
    // Ignore storage quota errors
  }
}

/**
 * Unlocks browser speaker output inside a user gesture and plays a gentle,
 * low-latency welcome chime (with optional speech greeting when supported).
 */
export async function enableCampusSpeakers(options?: {
  speakGreeting?: boolean;
  greetingText?: string;
}): Promise<{ enabled: boolean; audioUnlocked: boolean; speechSupported: boolean }> {
  saveSoundEnabledPreference(true);
  let audioUnlocked = false;

  if (typeof window !== 'undefined') {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;

    if (AudioCtx) {
      try {
        const ctx = new AudioCtx();
        if (ctx.state === 'suspended') {
          await ctx.resume();
        }
        const now = ctx.currentTime;
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(523.25, now); // C5
        osc.frequency.exponentialRampToValueAtTime(659.25, now + 0.12); // E5
        gain.gain.setValueAtTime(0.001, now);
        gain.gain.exponentialRampToValueAtTime(0.08, now + 0.03);
        gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.28);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(now);
        osc.stop(now + 0.3);
        audioUnlocked = true;
      } catch {
        // Browser may restrict AudioContext in headless/sandbox environments
      }
    }

    const speechSupported = 'speechSynthesis' in window && typeof SpeechSynthesisUtterance !== 'undefined';
    if (options?.speakGreeting && speechSupported) {
      try {
        window.speechSynthesis.cancel();
        const utterance = new SpeechSynthesisUtterance(
          options.greetingText || 'Welcome to Spring Market'
        );
        utterance.rate = 1.0;
        utterance.pitch = 1.0;
        utterance.volume = 0.85;
        window.speechSynthesis.speak(utterance);
      } catch {
        // Non-fatal if speech synthesis is blocked
      }
    }

    return {
      enabled: true,
      audioUnlocked,
      speechSupported,
    };
  }

  return { enabled: true, audioUnlocked: false, speechSupported: false };
}

export function disableCampusSpeakers(): void {
  saveSoundEnabledPreference(false);
  if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
    try {
      window.speechSynthesis.cancel();
    } catch {
      // Ignore
    }
  }
}
