export const SPLASH_BG_COLOR = '#0B1340';
export const SPLASH_ACCENT_GREEN = '#4CC417';

export const SPLASH_PLAYBACK_RATE = 0.5;

export const SPLASH_HOLD_MS = 5000;
export const SPLASH_FADE_DURATION_MS = 1000;
export const SPLASH_TOTAL_MS = SPLASH_HOLD_MS + SPLASH_FADE_DURATION_MS;

export const SPLASH_REDUCED_HOLD_MS = 2000;
export const SPLASH_REDUCED_FADE_MS = 700;

/**
 * Staggered delays (ms) from top wave [0] to bottom wave [5]
 * so the six waves ripple in smoothly from bottom to top within 0.0s - 1.6s (0.5x speed).
 */
export const WAVE_STAGGER_DELAYS_MS: readonly number[] = [760, 608, 456, 304, 152, 0];
export const WAVE_ANIMATION_DURATION_MS = 840;

export const SPLASH_PHASE_TIMINGS = {
  wavesStartMs: 0,
  wavesEndMs: 1600,
  waterDriftDelayMs: 1500,
  waterDriftDurationMs: 4800,
  bookUnfoldDelayMs: 1200,
  bookUnfoldDurationMs: 1320,
  turningPageDelayMs: 1560,
  turningPageDurationMs: 1280,
  crossRiseDelayMs: 1440,
  crossRiseDurationMs: 1520,
  crossGlowDelayMs: 1700,
  crossGlowDurationMs: 1300,
  wordmarkDelayMs: 2200,
  wordmarkDurationMs: 1100,
  subtitleDelayMs: 2800,
  subtitleDurationMs: 1160,
  bylineDelayMs: 3400,
  bylineDurationMs: 1000,
  fadeStartMs: SPLASH_HOLD_MS,
  fadeDurationMs: SPLASH_FADE_DURATION_MS,
  completeMs: SPLASH_TOTAL_MS,
} as const;

export interface SplashTimingPlan {
  fadeStartMs: number;
  fadeDurationMs: number;
  completeMs: number;
}

export function computeSplashTimingPlan(prefersReducedMotion: boolean): SplashTimingPlan {
  if (prefersReducedMotion) {
    return {
      fadeStartMs: SPLASH_REDUCED_HOLD_MS,
      fadeDurationMs: SPLASH_REDUCED_FADE_MS,
      completeMs: SPLASH_REDUCED_HOLD_MS + SPLASH_REDUCED_FADE_MS,
    };
  }
  return {
    fadeStartMs: SPLASH_HOLD_MS,
    fadeDurationMs: SPLASH_FADE_DURATION_MS,
    completeMs: SPLASH_TOTAL_MS,
  };
}
