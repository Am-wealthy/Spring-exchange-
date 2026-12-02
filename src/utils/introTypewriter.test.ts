import test from 'node:test';
import assert from 'node:assert/strict';
import {
  INTRO_SUBTITLE,
  INTRO_TITLE,
  SCHOOL_LOGO_SRC,
  computeIntroTypewriterState,
  getIntroCharacterDelayMs,
} from './introTypewriter';

test('computes alphabet-by-alphabet progression for Spring Market and Welcome to Wordspring', () => {
  assert.equal(SCHOOL_LOGO_SRC, '/assets/aistudio/images__3__42e862eb.jpeg');
  assert.equal(INTRO_TITLE, 'Spring Market');
  assert.equal(INTRO_SUBTITLE, 'Welcome to Wordspring');

  const s0 = computeIntroTypewriterState(0);
  assert.equal(s0.visibleTitle, '');
  assert.equal(s0.visibleSubtitle, '');
  assert.equal(s0.activeLine, 'title');
  assert.equal(s0.isComplete, false);

  const s1 = computeIntroTypewriterState(1);
  assert.equal(s1.visibleTitle, 'S');
  assert.equal(s1.visibleSubtitle, '');

  const s2 = computeIntroTypewriterState(2);
  assert.equal(s2.visibleTitle, 'Sp');

  const s3 = computeIntroTypewriterState(3);
  assert.equal(s3.visibleTitle, 'Spr');

  const sTitleDone = computeIntroTypewriterState(INTRO_TITLE.length);
  assert.equal(sTitleDone.visibleTitle, 'Spring Market');
  assert.equal(sTitleDone.visibleSubtitle, '');
  assert.equal(sTitleDone.activeLine, 'subtitle');

  const sSubStep7 = computeIntroTypewriterState(INTRO_TITLE.length + 7);
  assert.equal(sSubStep7.visibleTitle, 'Spring Market');
  assert.equal(sSubStep7.visibleSubtitle, 'Welcome');
  assert.equal(sSubStep7.activeLine, 'subtitle');
  assert.equal(sSubStep7.isComplete, false);

  const sDone = computeIntroTypewriterState(INTRO_TITLE.length + INTRO_SUBTITLE.length + 10);
  assert.equal(sDone.visibleTitle, 'Spring Market');
  assert.equal(sDone.visibleSubtitle, 'Welcome to Wordspring');
  assert.equal(sDone.activeLine, 'done');
  assert.equal(sDone.isComplete, true);
});

test('getIntroCharacterDelayMs produces slower organic cinema cadence with word & line pauses', () => {
  assert.equal(getIntroCharacterDelayMs(0), 440);
  assert.equal(getIntroCharacterDelayMs(INTRO_TITLE.length), 540);
  assert.equal(getIntroCharacterDelayMs(INTRO_TITLE.length + INTRO_SUBTITLE.length), 0);

  // Keystrokes after letters should vary naturally (not a flat robotic interval)
  const letterDelays = [1, 2, 3, 4].map((step) => getIntroCharacterDelayMs(step));
  assert.ok(new Set(letterDelays).size >= 3);
  assert.ok(letterDelays.every((ms) => ms >= 110 && ms <= 185));

  // Space boundary after "Spring " (step 7) should breathe longer than normal letters
  assert.ok(getIntroCharacterDelayMs(7) > 230);
});
