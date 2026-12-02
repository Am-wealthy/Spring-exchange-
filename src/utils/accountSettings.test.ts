import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ACCOUNT_DELETE_CONFIRMATION_WORD,
  getOfflineFeedCacheKeys,
  isAccountDeletionConfirmed,
} from './accountSettings';

test('isAccountDeletionConfirmed validates exact DELETE confirmation keyword', () => {
  assert.equal(ACCOUNT_DELETE_CONFIRMATION_WORD, 'DELETE');
  assert.equal(isAccountDeletionConfirmed(''), false);
  assert.equal(isAccountDeletionConfirmed('DEL'), false);
  assert.equal(isAccountDeletionConfirmed('delete account'), false);
  assert.equal(isAccountDeletionConfirmed('DELETE'), true);
  assert.equal(isAccountDeletionConfirmed('  delete  '), true);
});

test('getOfflineFeedCacheKeys includes market, news, and video SWR cache keys', () => {
  const keys = getOfflineFeedCacheKeys();
  assert.equal(keys.length, 4);
  assert.equal(new Set(keys).size, 4);
});
