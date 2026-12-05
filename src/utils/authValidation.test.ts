import test from 'node:test';
import assert from 'node:assert/strict';
import type { StudentProfile } from '../types.ts';
import {
  buildStudentProfileFromBackendAuth,
  isSupabaseFallbackError,
  validateAuthFormInputs,
} from './authValidation.ts';

const BASE_PROFILE: StudentProfile = {
  name: 'Guest Member',
  email: '',
  gender: 'Male',
  department: 'Wordspring Member',
  level: 'ND1',
  matricNumber: '',
  hostelZone: 'School Hostel',
  roomNumber: '',
  phone: '',
  availability: 'Free Now',
  avatarUrl: '',
};

test('validateAuthFormInputs enforces confirm password match on signup', () => {
  const missingConfirm = validateAuthFormInputs({
    mode: 'signup',
    fullName: 'Ikeolisa',
    email: 'boboike600@gmail.com',
    password: 'sample_password_1',
    confirmPassword: '',
  });
  assert.equal(missingConfirm.valid, false);
  assert.equal(missingConfirm.error, 'Please confirm your password.');

  const mismatch = validateAuthFormInputs({
    mode: 'signup',
    fullName: 'Ikeolisa',
    email: 'boboike600@gmail.com',
    password: 'sample_password_1',
    confirmPassword: 'sample_password_2',
  });
  assert.equal(mismatch.valid, false);
  assert.equal(
    mismatch.error,
    'Passwords do not match. Please enter the same password in both fields.'
  );

  const matched = validateAuthFormInputs({
    mode: 'signup',
    fullName: ' Ikeolisa ',
    email: ' BOBOIKE600@GMAIL.COM ',
    password: 'sample_password_1',
    confirmPassword: 'sample_password_1',
  });
  assert.equal(matched.valid, true);
  assert.equal(matched.trimmedEmail, 'boboike600@gmail.com');
  assert.equal(matched.trimmedFullName, 'Ikeolisa');
});

test('validateAuthFormInputs validates email, full name, and min password length', () => {
  const badEmail = validateAuthFormInputs({
    mode: 'signin',
    email: 'invalid-email',
    password: 'sample_password_1',
  });
  assert.equal(badEmail.valid, false);

  const shortName = validateAuthFormInputs({
    mode: 'signup',
    fullName: 'A',
    email: 'member@gmail.com',
    password: 'sample_password_1',
    confirmPassword: 'sample_password_1',
  });
  assert.equal(shortName.valid, false);

  const shortPassword = validateAuthFormInputs({
    mode: 'signup',
    fullName: 'Ikeolisa',
    email: 'member@gmail.com',
    password: '12345',
    confirmPassword: '12345',
  });
  assert.equal(shortPassword.valid, false);

  const validSignIn = validateAuthFormInputs({
    mode: 'signin',
    email: 'member@gmail.com',
    password: 'sample_password_1',
  });
  assert.equal(validSignIn.valid, true);
});

test('isSupabaseFallbackError triggers backend fallback only for network/credential misses', () => {
  assert.equal(isSupabaseFallbackError(new TypeError('Failed to fetch'), 'signup'), true);
  assert.equal(isSupabaseFallbackError(new Error('ERR_TUNNEL_CONNECTION_FAILED'), 'signin'), true);
  assert.equal(isSupabaseFallbackError(new Error('Invalid login credentials'), 'signin'), true);
  assert.equal(isSupabaseFallbackError(new Error('Invalid login credentials'), 'signup'), false);
  assert.equal(isSupabaseFallbackError(new Error('User already registered'), 'signup'), false);
});

test('buildStudentProfileFromBackendAuth maps backend user roles and preserves matching profile state', () => {
  const created = buildStudentProfileFromBackendAuth(BASE_PROFILE, {
    id: -100,
    uid: 'supa_admin_default',
    email: ' BOBOIKE600@GMAIL.COM ',
    fullName: 'Ikeolisa',
    role: 'super_admin',
    avatarUrl: null,
  });
  assert.equal(created.id, 'supa_admin_default');
  assert.equal(created.email, 'boboike600@gmail.com');
  assert.equal(created.name, 'Ikeolisa');
  assert.equal(created.role, 'super_admin');
  assert.equal(created.isGoogleSignedIn, true);
  assert.equal(created.registrationCompleted, false);

  const updated = buildStudentProfileFromBackendAuth(
    { ...created, registrationCompleted: true, department: 'Media' },
    {
      id: -100,
      uid: 'supa_admin_default',
      email: 'boboike600@gmail.com',
      fullName: 'Ikeolisa',
      role: 'super_admin',
    }
  );
  assert.equal(updated.registrationCompleted, true);
  assert.equal(updated.department, 'Media');

  const regular = buildStudentProfileFromBackendAuth(updated, {
    id: 12,
    uid: 'stu_123',
    email: 'newmember@gmail.com',
    fullName: 'Adaeze',
    role: 'student',
    level: 'HND1',
  });
  assert.equal(regular.role, 'student');
  assert.equal(regular.level, 'HND1');
  assert.equal(regular.registrationCompleted, false);
});

