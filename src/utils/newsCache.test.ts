import test from 'node:test';
import assert from 'node:assert/strict';
import {
  filterValidPortalNewsCache,
  filterValidSchoolNewsCache,
  isNewsCacheFresh,
  NEWS_SWR_TTL_MS,
} from './newsCache';

test('isNewsCacheFresh honors SWR TTL window', () => {
  const now = 1_700_000_000_000;
  assert.equal(isNewsCacheFresh(now - 60_000, now, NEWS_SWR_TTL_MS), true);
  assert.equal(isNewsCacheFresh(now - NEWS_SWR_TTL_MS - 1000, now, NEWS_SWR_TTL_MS), false);
  assert.equal(isNewsCacheFresh(0, now, NEWS_SWR_TTL_MS), false);
});

test('filterValidPortalNewsCache validates and truncates malformed items', () => {
  const valid = filterValidPortalNewsCache({
    cachedAt: 1000,
    lastUpdated: '2026-05-01T10:00:00Z',
    items: [
      { id: 'n1', headline: 'NELFUND Loan Update' },
      { id: '', headline: 'Missing ID' },
      null,
    ],
  });
  assert.ok(valid);
  assert.equal(valid.items.length, 1);
  assert.equal(valid.items[0].id, 'n1');
});

test('filterValidSchoolNewsCache validates and keeps pinned bulletins first', () => {
  const valid = filterValidSchoolNewsCache({
    cachedAt: 2000,
    lastUpdated: null,
    items: [
      {
        id: 's1',
        title: 'Regular Notice',
        body: 'Body',
        category: 'Announcement',
        isPinned: false,
        authorName: 'Admin',
        publishedAt: '2026-05-02T10:00:00Z',
      },
      {
        id: 's2',
        title: 'Pinned Exam Timetable',
        body: 'Starts Monday',
        category: 'Academics',
        isPinned: true,
        authorName: 'Admin',
        publishedAt: '2026-05-01T10:00:00Z',
      },
    ],
  });
  assert.ok(valid);
  assert.equal(valid.items.length, 2);
  assert.equal(valid.items[0].id, 's2');
});
