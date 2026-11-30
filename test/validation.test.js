import test from 'node:test';
import assert from 'node:assert/strict';
import { validatePerson, validateRelationship } from '../src/validation.js';
import { hashPassword, validateCredentials, verifyPassword } from '../src/auth.js';

test('персона требует имя', () => {
  assert.throws(() => validatePerson({ first_name: ' ' }), /Заполните поле/);
});

test('персона принимает частичную дату', () => {
  assert.equal(validatePerson({ first_name: 'Анна', birth_date: '1945-05' }).birth_date, '1945-05');
});

test('персона отклоняет невозможный месяц', () => {
  assert.throws(() => validatePerson({ first_name: 'Анна', birth_date: '1945-19' }), /некорректную дату/);
});

test('связь с самой собой запрещена', () => {
  assert.throws(() => validateRelationship({ person_from_id: 1, person_to_id: 1, type: 'parent' }), /самой собой/);
});

test('регистрация проверяет email и длину пароля', () => {
  assert.throws(() => validateCredentials({ display_name: 'Анна', email: 'не-email', password: '12345678' }, { signup: true }), /корректный email/);
  assert.throws(() => validateCredentials({ display_name: 'Анна', email: 'a@b.ru', password: 'short' }, { signup: true }), /от 8 до 128/);
});

test('scrypt проверяет пароль без хранения исходной строки', () => {
  const result = hashPassword('very-secure-password');
  assert.notEqual(result.hash, 'very-secure-password');
  assert.equal(verifyPassword('very-secure-password', result.salt, result.hash), true);
  assert.equal(verifyPassword('wrong-password', result.salt, result.hash), false);
});
