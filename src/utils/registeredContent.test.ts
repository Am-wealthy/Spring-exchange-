import test from 'node:test';
import assert from 'node:assert/strict';
import {
  collectMissingProfileIds,
  filterByRegisteredCreator,
  filterRealPersistedOrders,
  isValidUuid,
} from './registeredContent';
import { PublicProfileRow } from './supabaseMappers';

const REGISTERED_USER_ID = '22ba9b88-70da-4e23-b068-9f2f874c44b6';
const SECOND_USER_ID = '11111111-1111-4111-8111-111111111111';
const UNREGISTERED_USER_ID = '99999999-9999-4999-8999-999999999999';

test('isValidUuid accepts standard v1-v5 UUIDs and rejects demo/string IDs', () => {
  assert.equal(isValidUuid(REGISTERED_USER_ID), true);
  assert.equal(isValidUuid('listing-1'), false);
  assert.equal(isValidUuid('flash-1'), false);
  assert.equal(isValidUuid(''), false);
  assert.equal(isValidUuid(null), false);
});

test('collectMissingProfileIds returns only valid creator UUIDs absent from profileById', () => {
  const profileById = new Map<string, PublicProfileRow>([
    [REGISTERED_USER_ID, { id: REGISTERED_USER_ID, full_name: 'Ike Bobo', avatar_url: null }],
  ]);

  const missing = collectMissingProfileIds(
    [REGISTERED_USER_ID, SECOND_USER_ID, SECOND_USER_ID, 'demo-id', null, undefined],
    profileById
  );

  assert.deepEqual(missing, [SECOND_USER_ID]);
});

test('filterByRegisteredCreator excludes any item whose creator is not a registered user', () => {
  const profileById = new Map<string, PublicProfileRow>([
    [REGISTERED_USER_ID, { id: REGISTERED_USER_ID, full_name: 'Ike Bobo', avatar_url: null }],
  ]);

  const rows = [
    { id: 'p-1', seller_id: REGISTERED_USER_ID, title: 'Piano' },
    { id: 'p-2', seller_id: UNREGISTERED_USER_ID, title: 'Ghost Listing' },
    { id: 'p-3', seller_id: 'demo-seller', title: 'Sample Listing' },
    { id: 'p-4', seller_id: null, title: 'Orphan Listing' },
  ];

  const registeredOnly = filterByRegisteredCreator(rows, (r) => r.seller_id, profileById);
  assert.equal(registeredOnly.length, 1);
  assert.equal(registeredOnly[0].title, 'Piano');
});

test('filterByRegisteredCreator returns empty array when no registered records exist', () => {
  const profileById = new Map<string, PublicProfileRow>();
  const rows = [{ id: 'v-1', uploader_id: UNREGISTERED_USER_ID, title: 'Unregistered Video' }];
  assert.deepEqual(
    filterByRegisteredCreator(rows, (r) => r.uploader_id, profileById),
    []
  );
});

test('filterRealPersistedOrders strips legacy demo orders without valid dbOrderUuid', () => {
  const validDbOrder = {
    id: REGISTERED_USER_ID,
    dbOrderUuid: SECOND_USER_ID,
    orderNumber: 'GPC-1001',
  };
  const legacyDemoOrder = {
    id: 'ord-1',
    orderNumber: 'GPC-4182',
  };

  const result = filterRealPersistedOrders([legacyDemoOrder, validDbOrder, null]);
  assert.equal(result.length, 1);
  assert.equal(result[0].orderNumber, 'GPC-1001');
  assert.deepEqual(filterRealPersistedOrders(null), []);
});
