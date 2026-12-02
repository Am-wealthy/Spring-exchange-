import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  SPLASH_ACCENT_GREEN,
  SPLASH_BG_COLOR,
  SPLASH_PHASE_TIMINGS,
  WAVE_ANIMATION_DURATION_MS,
  WAVE_STAGGER_DELAYS_MS,
  computeSplashTimingPlan,
} from '../utils/splashSequence';

interface IntroSplashProps {
  onComplete: () => void;
}

const WAVE_CENTERS_Y = [148, 167, 186, 205, 224, 243] as const;

function buildWavePath(y0: number, isBottomCap: boolean): string {
  const topEdge = [
    `M 76 ${y0 - 1}`,
    `C 98 ${y0 - 1}, 115 ${y0 + 3}, 136 ${y0 + 3}`,
    `C 158 ${y0 + 3}, 178 ${y0 - 3.5}, 200 ${y0 - 3.5}`,
    `C 222 ${y0 - 3.5}, 242 ${y0 + 3}, 264 ${y0 + 3}`,
    `C 285 ${y0 + 3}, 302 ${y0 - 1}, 324 ${y0 - 1}`,
  ].join(' ');

  if (isBottomCap) {
    return `${topEdge} L 324 265 L 76 265 Z`;
  }

  const b = y0 + 11.5;
  const bottomEdge = [
    `L 324 ${b - 1}`,
    `C 302 ${b - 1}, 285 ${b + 3}, 264 ${b + 3}`,
    `C 242 ${b + 3}, 222 ${b - 3.5}, 200 ${b - 3.5}`,
    `C 178 ${b - 3.5}, 158 ${b + 3}, 136 ${b + 3}`,
    `C 115 ${b + 3}, 98 ${b - 1}, 76 ${b - 1} Z`,
  ].join(' ');

  return `${topEdge} ${bottomEdge}`;
}

export const IntroSplash: React.FC<IntroSplashProps> = ({ onComplete }) => {
  const prefersReducedMotion = useMemo(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return false;
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  }, []);

  const timing = useMemo(
    () => computeSplashTimingPlan(prefersReducedMotion),
    [prefersReducedMotion]
  );

  const [isReady, setIsReady] = useState(false);
  const [isFadingOut, setIsFadingOut] = useState(false);
  const onCompleteRef = useRef(onComplete);
  onCompleteRef.current = onComplete;

  useEffect(() => {
    if (typeof window === 'undefined') return;

    let fadeTimer: number | undefined;
    let completeTimer: number | undefined;
    let frameId: number | undefined;
    let started = false;

    const startSequence = () => {
      if (started) return;
      started = true;
      frameId = window.requestAnimationFrame(() => {
        setIsReady(true);
      });
      fadeTimer = window.setTimeout(() => {
        setIsFadingOut(true);
      }, timing.fadeStartMs);
      completeTimer = window.setTimeout(() => {
        onCompleteRef.current();
      }, timing.completeMs);
    };

    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', startSequence, { once: true });
    } else {
      startSequence();
    }

    return () => {
      document.removeEventListener('DOMContentLoaded', startSequence);
      if (frameId !== undefined) window.cancelAnimationFrame(frameId);
      if (fadeTimer !== undefined) window.clearTimeout(fadeTimer);
      if (completeTimer !== undefined) window.clearTimeout(completeTimer);
    };
  }, [timing.fadeStartMs, timing.completeMs]);

  return (
    <div
      className={`fixed inset-0 z-50 h-dvh w-full overflow-hidden flex items-center justify-center px-4 sm:px-8 select-none transition-opacity ease-out ${
        isFadingOut ? 'opacity-0 pointer-events-none' : 'opacity-100'
      }`}
      style={{
        backgroundColor: SPLASH_BG_COLOR,
        transitionDuration: `${timing.fadeDurationMs}ms`,
      }}
      role="dialog"
      aria-modal="true"
      aria-label="Spring Exchange by Wordspring Global Assembly splash screen"
    >
      <div className="relative flex flex-row items-center justify-center gap-3.5 sm:gap-6 md:gap-8 w-full max-w-[356px] sm:max-w-[600px] md:max-w-[780px]">
        {/* Left Emblem: Waves + Open Book + Turning Page + Rising Cross */}
        <div className="relative shrink-0 flex items-center justify-center">
          {/* Soft GPU-composited radial green halo behind the rising cross */}
          <div
            aria-hidden="true"
            className={`pointer-events-none absolute -top-2 left-1/2 -translate-x-1/2 w-24 h-24 sm:w-36 sm:h-36 md:w-44 md:h-44 rounded-full ${
              isReady ? 'ws-anim-cross-glow' : 'opacity-0'
            }`}
            style={{
              background:
                'radial-gradient(circle, rgba(76, 196, 23, 0.3) 0%, rgba(76, 196, 23, 0.08) 44%, rgba(11, 19, 64, 0) 72%)',
              ...(isReady
                ? {
                    animationDelay: `${SPLASH_PHASE_TIMINGS.crossGlowDelayMs}ms`,
                    animationDuration: `${SPLASH_PHASE_TIMINGS.crossGlowDurationMs}ms`,
                  }
                : undefined),
            }}
          />

          {/* Crisp Scalable Inline SVG Logo Emblem */}
          <svg
            viewBox="64 20 272 242"
            className="relative z-10 w-[104px] sm:w-[168px] md:w-[218px] h-auto overflow-visible"
            aria-hidden="true"
          >
            <defs>
              <clipPath id="ws-semicircle-clip">
                <circle cx="200" cy="144" r="108" />
              </clipPath>
            </defs>

            {/* 1. Six White Semicircle Waves (0.0s - 1.6s at 0.5x, rippling bottom to top) */}
            <g clipPath="url(#ws-semicircle-clip)">
              <g
                className={isReady ? 'ws-anim-water-drift' : undefined}
                style={
                  isReady
                    ? {
                        animationDelay: `${SPLASH_PHASE_TIMINGS.waterDriftDelayMs}ms`,
                        animationDuration: `${SPLASH_PHASE_TIMINGS.waterDriftDurationMs}ms`,
                      }
                    : undefined
                }
              >
                {WAVE_CENTERS_Y.map((y0, index) => (
                  <path
                    key={y0}
                    d={buildWavePath(y0, index === WAVE_CENTERS_Y.length - 1)}
                    fill="#FFFFFF"
                    className={isReady ? 'ws-anim-wave' : 'opacity-0'}
                    style={
                      isReady
                        ? {
                            animationDelay: `${WAVE_STAGGER_DELAYS_MS[index]}ms`,
                            animationDuration: `${WAVE_ANIMATION_DURATION_MS}ms`,
                          }
                        : undefined
                    }
                  />
                ))}
              </g>
            </g>

            {/* 2. Lime-Green Open Book, Turning Right Page & Rising Cross (1.2s - 3.0s at 0.5x) */}
            <g>
              {/* Left Open Book Page */}
              <path
                d="M 91 101 C 128 93, 167 97, 196 124 L 200 135 C 168 112, 129 112, 90 120 Z"
                fill={SPLASH_ACCENT_GREEN}
                className={isReady ? 'ws-anim-book-left' : 'opacity-0'}
                style={
                  isReady
                    ? {
                        animationDelay: `${SPLASH_PHASE_TIMINGS.bookUnfoldDelayMs}ms`,
                        animationDuration: `${SPLASH_PHASE_TIMINGS.bookUnfoldDurationMs}ms`,
                      }
                    : undefined
                }
              />

              {/* Right Open Book Page */}
              <path
                d="M 309 101 C 272 93, 233 97, 204 124 L 200 135 C 232 112, 271 112, 310 120 Z"
                fill={SPLASH_ACCENT_GREEN}
                className={isReady ? 'ws-anim-book-right' : 'opacity-0'}
                style={
                  isReady
                    ? {
                        animationDelay: `${SPLASH_PHASE_TIMINGS.bookUnfoldDelayMs}ms`,
                        animationDuration: `${SPLASH_PHASE_TIMINGS.bookUnfoldDurationMs}ms`,
                      }
                    : undefined
                }
              />

              {/* Turning Right Page Arc */}
              <path
                d="M 202 128 C 212 91, 245 60, 290 59 C 293 59, 294 65, 290 66 C 250 68, 222 97, 206 131 Z"
                fill={SPLASH_ACCENT_GREEN}
                className={isReady ? 'ws-anim-turning-page' : 'opacity-0'}
                style={
                  isReady
                    ? {
                        animationDelay: `${SPLASH_PHASE_TIMINGS.turningPageDelayMs}ms`,
                        animationDuration: `${SPLASH_PHASE_TIMINGS.turningPageDurationMs}ms`,
                      }
                    : undefined
                }
              />

              {/* Rising Center Cross */}
              <g
                className={isReady ? 'ws-anim-cross' : 'opacity-0'}
                style={
                  isReady
                    ? {
                        animationDelay: `${SPLASH_PHASE_TIMINGS.crossRiseDelayMs}ms`,
                        animationDuration: `${SPLASH_PHASE_TIMINGS.crossRiseDurationMs}ms`,
                      }
                    : undefined
                }
              >
                <rect
                  x="193.5"
                  y="25"
                  width="13"
                  height="110"
                  rx="1.5"
                  fill={SPLASH_ACCENT_GREEN}
                />
                <rect
                  x="174.5"
                  y="46.5"
                  width="51"
                  height="12.5"
                  rx="1.5"
                  fill={SPLASH_ACCENT_GREEN}
                />
              </g>
            </g>
          </svg>
        </div>

        {/* 3. Right Lockup: "SPRING" / "EXCHANGE" / "BY WORDSPRING GLOBAL ASSEMBLY" (2.2s - 4.4s at 0.5x) */}
        <div className="relative z-10 inline-flex flex-col items-start text-left">
          <h1
            className={`font-sans font-extrabold text-white uppercase leading-[0.86] tracking-[0.01em] whitespace-nowrap ${
              isReady ? 'ws-anim-wordmark' : 'opacity-0'
            }`}
            style={{
              fontSize: 'clamp(2.65rem, 11.8vw, 5.95rem)',
              ...(isReady
                ? {
                    animationDelay: `${SPLASH_PHASE_TIMINGS.wordmarkDelayMs}ms`,
                    animationDuration: `${SPLASH_PHASE_TIMINGS.wordmarkDurationMs}ms`,
                  }
                : undefined),
            }}
          >
            SPRING
          </h1>
          <p
            className={`mt-1 sm:mt-1.5 font-sans font-extrabold uppercase leading-none whitespace-nowrap ${
              isReady ? 'ws-anim-subtitle' : 'opacity-0'
            }`}
            style={{
              color: SPLASH_ACCENT_GREEN,
              fontSize: 'clamp(1.32rem, 5.85vw, 2.95rem)',
              letterSpacing: '0.215em',
              ...(isReady
                ? {
                    animationDelay: `${SPLASH_PHASE_TIMINGS.subtitleDelayMs}ms`,
                    animationDuration: `${SPLASH_PHASE_TIMINGS.subtitleDurationMs}ms`,
                  }
                : undefined),
            }}
          >
            EXCHANGE
          </p>
          <p
            className={`mt-1.5 sm:mt-2.5 font-sans font-bold text-white uppercase leading-none whitespace-nowrap ${
              isReady ? 'ws-anim-byline' : 'opacity-0'
            }`}
            style={{
              fontSize: 'clamp(0.48rem, 2.12vw, 1.04rem)',
              letterSpacing: '0.095em',
              ...(isReady
                ? {
                    animationDelay: `${SPLASH_PHASE_TIMINGS.bylineDelayMs}ms`,
                    animationDuration: `${SPLASH_PHASE_TIMINGS.bylineDurationMs}ms`,
                  }
                : undefined),
            }}
          >
            BY WORDSPRING GLOBAL ASSEMBLY
          </p>
        </div>
      </div>
    </div>
  );
};
