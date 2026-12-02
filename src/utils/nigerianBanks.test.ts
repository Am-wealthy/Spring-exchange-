import test from 'node:test';
import assert from 'node:assert/strict';
import {
  escapeHtml,
  isValidNubanAccountNumber,
  resolveAllowedCallbackUrl,
  validateVendorWithdrawalInput,
} from './nigerianBanks.ts';
import { verifySquadWebhookSignature } from '../security/crypto.ts';
import { buildSkillChatRoomId } from './skillChat.ts';
import { parseSkillRoomParticipants, userMatchesRoomParticipant } from '../lib/chatStore.ts';

test('escapeHtml neutralizes HTML and attribute injection payloads', () => {
  const dirty = `<img src=x onerror="alert('xss')">&<b>'hi'</b>`;
  const escaped = escapeHtml(dirty);
  assert.equal(escaped.includes('<'), false);
  assert.equal(escaped.includes('>'), false);
  assert.equal(escaped.includes('"'), false);
  assert.equal(escaped.includes("'"), false);
  assert.equal(escaped.includes('&lt;img'), true);
});

test('resolveAllowedCallbackUrl blocks open redirects while permitting same-origin callbacks', () => {
  const allowed = ['https://gozie-poly.onrender.com', 'http://localhost:3000'];
  const fallback = 'https://gozie-poly.onrender.com';

  assert.equal(
    resolveAllowedCallbackUrl('https://evil-phisher.com/steal', allowed, fallback),
    fallback
  );
  assert.equal(
    resolveAllowedCallbackUrl('//evil-phisher.com/steal', allowed, fallback),
    fallback
  );
  assert.equal(
    resolveAllowedCallbackUrl('javascript:alert(1)', allowed, fallback),
    fallback
  );
  assert.equal(
    resolveAllowedCallbackUrl('https://gozie-poly.onrender.com/orders', allowed, fallback),
    'https://gozie-poly.onrender.com/orders'
  );
});

test('validateVendorWithdrawalInput enforces NUBAN, bank allow-list, verified name, and amount bounds', () => {
  assert.equal(isValidNubanAccountNumber('0123456789'), true);
  assert.equal(isValidNubanAccountNumber('01234'), false);
  assert.equal(isValidNubanAccountNumber('012345678a'), false);

  assert.equal(
    validateVendorWithdrawalInput({
      amountNaira: 400,
      bankCode: '000014',
      accountNumber: '0123456789',
      accountName: 'Adaeze Okafor',
    }).ok,
    false
  );

  assert.equal(
    validateVendorWithdrawalInput({
      amountNaira: 2500,
      bankCode: '999999',
      accountNumber: '0123456789',
      accountName: 'Adaeze Okafor',
    }).ok,
    false
  );

  assert.equal(
    validateVendorWithdrawalInput({
      amountNaira: 2500,
      bankCode: '000014',
      accountNumber: '0123456789',
      accountName: '',
    }).ok,
    false
  );

  const valid = validateVendorWithdrawalInput({
    amountNaira: 3500,
    bankCode: '000014',
    accountNumber: '0123456789',
    accountName: 'Adaeze Okafor',
  });
  assert.equal(valid.ok, true);
  if (valid.ok) {
    assert.equal(valid.bankName, 'Access Bank');
    assert.equal(valid.amountNaira, 3500);
  }
});

test('Squad webhook rejects missing signatures', () => {
  assert.equal(verifySquadWebhookSignature('{"Event":"charge_successful"}', undefined, 'secret'), false);
  assert.equal(verifySquadWebhookSignature('{"Event":"charge_successful"}', '', 'secret'), false);
});

test('Skill chat room membership enforces strict participant matching', () => {
  const room = buildSkillChatRoomId('skill-123', 'buyer@poly.edu.ng', 'tailor@poly.edu.ng');
  const parsed = parseSkillRoomParticipants(room);
  assert.ok(parsed);
  assert.equal(parsed?.listingId, 'skill-123');

  assert.equal(userMatchesRoomParticipant(room, { email: 'buyer@poly.edu.ng' }), true);
  assert.equal(userMatchesRoomParticipant(room, { email: 'TAILOR@poly.edu.ng' }), true);
  assert.equal(userMatchesRoomParticipant(room, { email: 'snooper@poly.edu.ng' }), false);
});
