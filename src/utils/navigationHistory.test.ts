import test from 'node:test';
import assert from 'node:assert/strict';
import {
  areSnapshotsSamePlace,
  clampScrollPosition,
  createHistorySnapshot,
  isValidHistorySnapshot,
} from './navigationHistory';

test('createHistorySnapshot normalizes defaults and clamps scrollY', () => {
  const snap = createHistorySnapshot({ scrollY: -45 });
  assert.equal(snap.activeTab, 'feed');
  assert.equal(snap.profileSubPage, 'listings');
  assert.equal(snap.scrollY, 0);
  assert.ok(snap.entryId.startsWith('nav-'));
  assert.equal(isValidHistorySnapshot(snap), true);
});

test('areSnapshotsSamePlace detects identical destinations ignoring scroll and entryId', () => {
  const a = createHistorySnapshot({
    entryId: 'nav-1',
    activeTab: 'feed',
    selectedCategory: 'Food & Snacks',
    scrollY: 120,
  });
  const b = createHistorySnapshot({
    entryId: 'nav-2',
    activeTab: 'feed',
    selectedCategory: 'Food & Snacks',
    scrollY: 850,
  });
  const c = createHistorySnapshot({
    entryId: 'nav-3',
    activeTab: 'profile',
    profileSubPage: 'wallet',
    scrollY: 0,
  });

  assert.equal(areSnapshotsSamePlace(a, b), true);
  assert.equal(areSnapshotsSamePlace(a, c), false);
});

test('areSnapshotsSamePlace distinguishes modal and seller transitions', () => {
  const feed = createHistorySnapshot({ activeTab: 'feed' });
  const modal = createHistorySnapshot({ activeTab: 'feed', selectedListingId: 'listing-1' });
  const sellerA = createHistorySnapshot({
    activeTab: 'seller',
    selectedSeller: { name: 'Amaka Eze', department: 'Food Tech', level: 'ND2' },
  });
  const sellerB = createHistorySnapshot({
    activeTab: 'seller',
    selectedSeller: { name: 'Emeka Okafor', department: 'CS', level: 'HND2' },
  });

  assert.equal(areSnapshotsSamePlace(feed, modal), false);
  assert.equal(areSnapshotsSamePlace(sellerA, sellerB), false);
});

test('clampScrollPosition clamps negative or oversized positions safely', () => {
  assert.equal(clampScrollPosition(-10, 1200), 0);
  assert.equal(clampScrollPosition(480.6, 1200), 481);
  assert.equal(clampScrollPosition(2000, 1200), 1200);
});
