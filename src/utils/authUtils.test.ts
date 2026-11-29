import test from 'node:test';
import assert from 'node:assert/strict';
import {
  isValidEmail,
  normalizeEmail,
  sha256Hex,
  validateSuperAdminSetupForm,
} from './authUtils.ts';
import { normalizeUserRole, toFirestoreRole } from '../types/fest.ts';

test('normalizeUserRole maps Firestore snake_case and display roles without fallback', () => {
  assert.equal(normalizeUserRole('super_admin'), 'Super Admin');
  assert.equal(normalizeUserRole('Super Admin'), 'Super Admin');
  assert.equal(normalizeUserRole('admin'), 'Admin');
  assert.equal(normalizeUserRole('event_manager'), 'Event Manager');
  assert.equal(normalizeUserRole('counter_operator'), 'Counter Operator');
  assert.equal(normalizeUserRole('volunteer'), 'Volunteer');
  assert.equal(normalizeUserRole('staff'), 'Staff');
  assert.equal(normalizeUserRole('cleaner'), 'Cleaner');

  assert.equal(normalizeUserRole('unknown_role'), null);
  assert.equal(normalizeUserRole(''), null);
  assert.equal(normalizeUserRole(null), null);
  assert.equal(normalizeUserRole(undefined), null);
});

test('toFirestoreRole produces canonical snake_case roles', () => {
  assert.equal(toFirestoreRole('Super Admin'), 'super_admin');
  assert.equal(toFirestoreRole('Admin'), 'admin');
  assert.equal(toFirestoreRole('Event Manager'), 'event_manager');
  assert.equal(toFirestoreRole('Counter Operator'), 'counter_operator');
  assert.equal(toFirestoreRole('Volunteer'), 'volunteer');
  assert.equal(toFirestoreRole('Staff'), 'staff');
  assert.equal(toFirestoreRole('Cleaner'), 'cleaner');
});

test('validateSuperAdminSetupForm enforces valid email, >= 6 chars, and exact match', () => {
  assert.equal(
    validateSuperAdminSetupForm({
      email: 'invalid-email',
      password: 'password123',
      confirmPassword: 'password123',
    }).valid,
    false
  );

  assert.equal(
    validateSuperAdminSetupForm({
      email: 'admin@institution.edu',
      password: '12345',
      confirmPassword: '12345',
    }).valid,
    false
  );

  const mismatch = validateSuperAdminSetupForm({
    email: 'admin@institution.edu',
    password: 'password123',
    confirmPassword: 'password456',
  });
  assert.equal(mismatch.valid, false);
  assert.match(mismatch.error || '', /match/i);

  assert.equal(
    validateSuperAdminSetupForm({
      email: 'admin@institution.edu',
      password: 'secret',
      confirmPassword: 'secret',
    }).valid,
    true
  );
});

test('normalizeEmail, isValidEmail, and sha256Hex behave deterministically', async () => {
  assert.equal(normalizeEmail('  User@Example.EDU '), 'user@example.edu');
  assert.equal(isValidEmail('user@example.edu'), true);
  assert.equal(isValidEmail('bad-email'), false);

  const hashA = await sha256Hex(normalizeEmail('  User@Example.EDU '));
  const hashB = await sha256Hex('user@example.edu');
  assert.equal(hashA, hashB);
  assert.match(hashA, /^[a-f0-9]{64}$/);
});
