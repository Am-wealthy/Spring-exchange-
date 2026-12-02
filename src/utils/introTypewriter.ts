export const SCHOOL_LOGO_SRC = '/assets/aistudio/images__3__42e862eb.jpeg';
export const INTRO_TITLE = 'Spring Market';
export const INTRO_SUBTITLE = 'Welcome to Wordspring';

export interface IntroTypewriterState {
  visibleTitle: string;
  visibleSubtitle: string;
  activeLine: 'title' | 'subtitle' | 'done';
  isComplete: boolean;
  totalSteps: number;
}

export function computeIntroTypewriterState(
  step: number,
  title: string = INTRO_TITLE,
  subtitle: string = INTRO_SUBTITLE
): IntroTypewriterState {
  const titleChars = Array.from(title);
  const subtitleChars = Array.from(subtitle);
  const totalSteps = titleChars.length + subtitleChars.length;
  const clampedStep = Math.max(0, Math.min(Math.floor(step), totalSteps));

  if (clampedStep <= titleChars.length) {
    return {
      visibleTitle: titleChars.slice(0, clampedStep).join(''),
      visibleSubtitle: '',
      activeLine: clampedStep === titleChars.length && subtitleChars.length > 0 ? 'subtitle' : 'title',
      isComplete: clampedStep >= totalSteps,
      totalSteps,
    };
  }

  const subCount = clampedStep - titleChars.length;
  const isComplete = clampedStep >= totalSteps;

  return {
    visibleTitle: title,
    visibleSubtitle: subtitleChars.slice(0, subCount).join(''),
    activeLine: isComplete ? 'done' : 'subtitle',
    isComplete,
    totalSteps,
  };
}

const NATURAL_CADENCE_PATTERN = [135, 118, 152, 126, 170, 122, 144];

/**
 * Deterministic human-like cinematic typewriter cadence:
 * - Opening breath before the very first letter
 * - Natural variation per keystroke so it never feels metronomic/robotic
 * - Expressive pause at word spaces & between headline and subtitle
 */
export function getIntroCharacterDelayMs(
  step: number,
  title: string = INTRO_TITLE,
  subtitle: string = INTRO_SUBTITLE
): number {
  const titleChars = Array.from(title);
  const subtitleChars = Array.from(subtitle);
  const totalSteps = titleChars.length + subtitleChars.length;

  if (step <= 0) {
    return 440;
  }
  if (step === titleChars.length && subtitleChars.length > 0) {
    return 540;
  }
  if (step >= totalSteps) {
    return 0;
  }

  const prevChar =
    step <= titleChars.length
      ? titleChars[step - 1]
      : subtitleChars[step - titleChars.length - 1];

  const base = NATURAL_CADENCE_PATTERN[step % NATURAL_CADENCE_PATTERN.length];
  // Slightly slower deliberate pacing on the main headline, smoother flow on subtitle
  const lineAdjusted = step < titleChars.length ? base : Math.round(base * 0.85);
  return prevChar === ' ' ? lineAdjusted + 145 : lineAdjusted;
}
