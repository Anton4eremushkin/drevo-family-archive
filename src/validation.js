import { validationError } from './errors.js';

export const GENDERS = new Set(['female', 'male', 'other', 'unknown']);
export const LIFE_STATUSES = new Set(['alive', 'deceased', 'unknown']);
export const RELATIONSHIP_TYPES = new Set(['parent', 'spouse', 'sibling']);

function text(value, field, { required = false, max = 5000 } = {}) {
  if (value === undefined) {
    if (required) throw validationError(`Заполните поле «${field}»`, { field });
    return undefined;
  }
  if (value === null && !required) return '';
  if (typeof value !== 'string') throw validationError(`Поле «${field}» должно быть строкой`, { field });
  const result = value.trim();
  if (required && !result) throw validationError(`Заполните поле «${field}»`, { field });
  if (result.length > max) throw validationError(`Поле «${field}» слишком длинное`, { field, max });
  return result;
}

function date(value, field) {
  const result = text(value, field, { max: 10 });
  if (!result) return result;
  if (!/^\d{4}(?:-\d{2}(?:-\d{2})?)?$/.test(result)) {
    throw validationError(`Поле «${field}» должно быть датой в формате ГГГГ, ГГГГ-ММ или ГГГГ-ММ-ДД`, { field });
  }
  const [year, month, day] = result.split('-').map(Number);
  const hasMonth = result.length >= 7;
  const hasDay = result.length === 10;
  const leap = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
  const days = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  if (year < 1 || year > 2200 || (hasMonth && (month < 1 || month > 12)) || (hasDay && (day < 1 || day > days[month - 1]))) {
    throw validationError(`Поле «${field}» содержит некорректную дату`, { field });
  }
  return result;
}

function enumValue(value, field, allowed) {
  if (value === undefined) return undefined;
  if (!allowed.has(value)) throw validationError(`Недопустимое значение поля «${field}»`, { field, allowed: [...allowed] });
  return value;
}

export function validatePerson(input, { partial = false } = {}) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw validationError('Ожидается объект персоны');
  if (input.accent_color !== undefined && !/^#[0-9a-f]{6}$/i.test(input.accent_color)) throw validationError('Укажите цвет в формате #0f5a47');
  const result = {
    first_name: text(input.first_name, 'Имя', { required: !partial, max: 100 }),
    last_name: text(input.last_name, 'Фамилия', { max: 100 }),
    middle_name: text(input.middle_name, 'Отчество', { max: 100 }),
    gender: enumValue(input.gender, 'Пол', GENDERS),
    life_status: enumValue(input.life_status, 'Статус жизни', LIFE_STATUSES),
    birth_date: date(input.birth_date, 'Дата рождения'),
    birth_date_text: text(input.birth_date_text, 'Уточнение даты рождения', { max: 120 }),
    birth_place: text(input.birth_place, 'Место рождения', { max: 240 }),
    death_date: date(input.death_date, 'Дата смерти'),
    death_date_text: text(input.death_date_text, 'Уточнение даты смерти', { max: 120 }),
    death_place: text(input.death_place, 'Место смерти', { max: 240 }),
    occupation: text(input.occupation, 'Занятие', { max: 240 }),
    biography: text(input.biography, 'Биография', { max: 12000 }),
    accent_color: text(input.accent_color, 'Цвет карточки', { max: 20 })
  };
  if (result.birth_date && result.death_date && result.death_date < result.birth_date && !result.birth_date.startsWith(result.death_date)) throw validationError('Дата смерти не может предшествовать дате рождения');
  return Object.fromEntries(Object.entries(result).filter(([, value]) => value !== undefined));
}

export function validateRelationship(input) {
  if (!input || typeof input !== 'object') throw validationError('Ожидается объект связи');
  const from = Number(input.person_from_id);
  const to = Number(input.person_to_id);
  if (!Number.isInteger(from) || !Number.isInteger(to) || from < 1 || to < 1) {
    throw validationError('Выберите двух персон для связи');
  }
  if (from === to) throw validationError('Нельзя связать персону с самой собой');
  const type = enumValue(input.type, 'Тип связи', RELATIONSHIP_TYPES);
  if (!type) throw validationError('Выберите тип связи');
  return { person_from_id: from, person_to_id: to, type, note: text(input.note, 'Примечание', { max: 500 }) || '' };
}

export function validateEvent(input, { partial = false } = {}) {
  if (!input || typeof input !== 'object') throw validationError('Ожидается объект события');
  const result = {
    title: text(input.title, 'Название события', { required: !partial, max: 160 }),
    event_date: date(input.event_date, 'Дата события'),
    event_date_text: text(input.event_date_text, 'Уточнение даты', { max: 120 }),
    place: text(input.place, 'Место', { max: 240 }),
    description: text(input.description, 'Описание', { max: 4000 })
  };
  return Object.fromEntries(Object.entries(result).filter(([, value]) => value !== undefined));
}
