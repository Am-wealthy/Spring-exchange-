import test from 'node:test';
import assert from 'node:assert/strict';
import {
  SPLASH_ACCENT_GREEN,
  SPLASH_BG_COLOR,
  SPLASH_PHASE_TIMINGS,
  SPLASH_PLAYBACK_RATE,
  WAVE_ANIMATION_DURATION_MS,
  WAVE_STAGGER_DELAYS_MS,
  computeSplashTimingPlan,
} from './splashSequence';

test('brand colors match #0B1340 navy and #4CC417 lime green', () => {
  assert.equal(SPLASH_BG_COLOR, '#0B1340');
  assert.equal(SPLASH_ACCENT_GREEN, '#4CC417');
  assert.equal(SPLASH_PLAYBACK_RATE, 0.5);
});

test('six waves ripple in from bottom to top within 0.0s - 1.6s at 0.5x speed', () => {
  assert.equal(WAVE_STAGGER_DELAYS_MS.length, 6);
  // Bottom wave (index 5) starts at 0ms and each wave above starts strictly later
  assert.equal(WAVE_STAGGER_DELAYS_MS[5], 0);
  for (let i = 0; i < WAVE_STAGGER_DELAYS_MS.length - 1; i++) {
    assert.ok(WAVE_STAGGER_DELAYS_MS[i] > WAVE_STAGGER_DELAYS_MS[i + 1]);
  }
  // Top wave finishes at or before 1600ms (0.5x speed)
  assert.ok(WAVE_STAGGER_DELAYS_MS[0] + WAVE_ANIMATION_DURATION_MS <= 1600);
});

test('book, cross, typography, and fade-out follow the 0.5x (6.0s) choreography', () => {
  assert.equal(SPLASH_PHASE_TIMINGS.bookUnfoldDelayMs, 1200);
  assert.ok(
    SPLASH_PHASE_TIMINGS.crossRiseDelayMs + SPLASH_PHASE_TIMINGS.crossRiseDurationMs <= 3000
  );
  assert.equal(SPLASH_PHASE_TIMINGS.wordmarkDelayMs, 2200);
  assert.ok(
    SPLASH_PHASE_TIMINGS.subtitleDelayMs > SPLASH_PHASE_TIMINGS.wordmarkDelayMs
  );
  assert.ok(
    SPLASH_PHASE_TIMINGS.bylineDelayMs > SPLASH_PHASE_TIMINGS.subtitleDelayMs
  );
  assert.ok(
    SPLASH_PHASE_TIMINGS.bylineDelayMs + SPLASH_PHASE_TIMINGS.bylineDurationMs <= 4400
  );

  const normalPlan = computeSplashTimingPlan(false);
  assert.equal(normalPlan.fadeStartMs, 5000);
  assert.equal(normalPlan.fadeDurationMs, 1000);
  assert.equal(normalPlan.completeMs, 6000);

  const reducedPlan = computeSplashTimingPlan(true);
  assert.ok(reducedPlan.fadeStartMs < normalPlan.fadeStartMs);
  assert.ok(reducedPlan.completeMs < normalPlan.completeMs);
});
