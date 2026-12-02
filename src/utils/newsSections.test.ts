import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_NEWS_DIVISION,
  GOZYPOLY_NEWS_CATEGORIES,
  NEWS_DIVISIONS,
  filterGozypolyNewsByCategory,
  getGozypolyCategoryCounts,
  mergePaginatedSchoolNews,
  sortGozypolyNews,
} from './newsSections';
import { SchoolNewsItem } from '../types';

const SAMPLE_BULLETINS: SchoolNewsItem[] = [
  {
    id: 'n1',
    title: 'Second Semester Exam Timetable Released',
    body: 'All ND and HND students should check their departmental noticeboards.',
    category: 'Academics',
    mediaUrl: null,
    mediaType: null,
    isPinned: false,
    publishedAt: '2026-05-01T10:00:00.000Z',
    authorName: 'Registrar Office',
  },
  {
    id: 'n2',
    title: 'URGENT: Hostel Gate Curfew Adjustment',
    body: 'Hostel gates now close at 10:30 PM during examination weeks.',
    category: 'Hostel Notice',
    mediaUrl: null,
    mediaType: null,
    isPinned: true,
    publishedAt: '2026-04-28T08:00:00.000Z',
    authorName: 'Student Affairs Dean',
  },
  {
    id: 'n3',
    title: 'Matriculation Rehearsal Schedule',
    body: 'Fresh ND1 and HND1 students must attend rehearsal at the auditorium.',
    category: 'Announcement',
    mediaUrl: null,
    mediaType: null,
    isPinned: false,
    publishedAt: '2026-05-03T09:00:00.000Z',
    authorName: 'School Administration',
  },
  {
    id: 'n4',
    title: 'SUG Cultural Week Parade',
    body: 'Join the SUG cultural parade this Friday at the main pavilion.',
    category: 'SUG / Campus Event',
    mediaUrl: 'https://res.cloudinary.com/demo/video/upload/campus.mp4',
    mediaType: 'video',
    isPinned: true,
    publishedAt: '2026-05-02T12:00:00.000Z',
    authorName: 'School Administration',
  },
];

test('NEWS_DIVISIONS puts Wordspring News first (default) and Christian & Church News second', () => {
  assert.equal(DEFAULT_NEWS_DIVISION, 'gozypoly');
  assert.equal(NEWS_DIVISIONS.length, 2);
  assert.equal(NEWS_DIVISIONS[0].id, 'gozypoly');
  assert.equal(NEWS_DIVISIONS[0].orderLabel, '01');
  assert.equal(NEWS_DIVISIONS[0].label, 'Wordspring News');

  assert.equal(NEWS_DIVISIONS[1].id, 'educational');
  assert.equal(NEWS_DIVISIONS[1].orderLabel, '02');
  assert.equal(NEWS_DIVISIONS[1].label, 'Christian & Church News');
});

test('sortGozypolyNews places pinned notices first, then newest publishedAt descending', () => {
  const sorted = sortGozypolyNews(SAMPLE_BULLETINS);
  assert.deepEqual(
    sorted.map((item) => item.id),
    ['n4', 'n2', 'n3', 'n1']
  );
});

test('filterGozypolyNewsByCategory filters cleanly and preserves sort order', () => {
  const all = filterGozypolyNewsByCategory(SAMPLE_BULLETINS, 'All');
  assert.equal(all.length, 4);
  assert.equal(all[0].id, 'n4');

  const academics = filterGozypolyNewsByCategory(SAMPLE_BULLETINS, 'Academics');
  assert.deepEqual(
    academics.map((i) => i.id),
    ['n1']
  );

  const hostel = filterGozypolyNewsByCategory(SAMPLE_BULLETINS, 'Hostel Notice');
  assert.deepEqual(
    hostel.map((i) => i.id),
    ['n2']
  );
});

test('getGozypolyCategoryCounts calculates counts for All and every School Admin category', () => {
  const counts = getGozypolyCategoryCounts(SAMPLE_BULLETINS);
  assert.equal(GOZYPOLY_NEWS_CATEGORIES[0], 'All');
  assert.equal(counts.All, 4);
  assert.equal(counts.Announcement, 1);
  assert.equal(counts.Academics, 1);
  assert.equal(counts['Hostel Notice'], 1);
  assert.equal(counts['SUG / Campus Event'], 1);
});

test('mergePaginatedSchoolNews deduplicates by id and keeps pinned-first ordering', () => {
  const page1 = [SAMPLE_BULLETINS[2], SAMPLE_BULLETINS[0]];
  const page2 = [SAMPLE_BULLETINS[0], SAMPLE_BULLETINS[1]];
  const merged = mergePaginatedSchoolNews(page1, page2);

  assert.equal(merged.length, 3);
  assert.deepEqual(
    merged.map((i) => i.id),
    ['n2', 'n3', 'n1']
  );
});
