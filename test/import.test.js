import test from 'node:test';
import assert from 'node:assert/strict';
import { createDatabase, createRepository } from '../src/database.js';
import { parseText, validateDraft, previewText } from '../src/import.js';

const example = 'Ольга Иванова | 1941 | Томск\nИван Иванов | 1964\nОльга Иванова -> Иван Иванов';

test('шаблон извлекает персон, дату, место и направленную связь', () => {
  const draft = parseText(example);
  assert.equal(draft.persons[0].birth_place, 'Томск');
  assert.equal(draft.persons[1].last_name, 'Иванов');
  assert.deepEqual(draft.relationships, [{ from: 0, to: 1, type: 'parent' }]);
  assert.throws(() => parseText('Иван -> Неизвестный'), /Черновик|ссылки/);
  assert.throws(() => parseText('Анна | 1941\nАнна | 1964'), /повторяются/);
  assert.throws(() => validateDraft({ persons: [{}], relationships: [] }));
});

test('импорт атомарен, повтор запроса не создаёт дубликаты, циклы запрещены', () => {
  const db = createDatabase(':memory:', { seed: false });
  const repo = createRepository(db);
  const user = repo.registerUser({ email:'test@example.test', display_name:'Проверка', password_hash:'x', password_salt:'y' });
  try {
    const draft = parseText(example);
    assert.deepEqual(repo.importDraft(user.id, draft, 'request-1'), { persons:2, relationships:1 });
    assert.deepEqual(repo.importDraft(user.id, draft, 'request-1'), { persons:2, relationships:1 });
    assert.equal(repo.getTreeGraph(user.id).persons.length, 2);
    const invalid = parseText('Вера | 1910\nМихаил | 1940\nВера -> Михаил\nМихаил -> Вера');
    assert.throws(() => repo.importDraft(user.id, invalid, 'request-2'), /цикл/);
    assert.equal(repo.getTreeGraph(user.id).persons.length, 2);
    assert.throws(() => repo.importDraft(user.id, draft, 'request-3'), /уже есть/);
  } finally { db.close(); }
});

test('LLM проверяет ответ, конфигурацию и ошибки провайдера', async () => {
  await assert.rejects(previewText('Рассказ', 'ai', {}), /ещё не настроил/);
  const config = { LLM_API_KEY:'test-only', LLM_BASE_URL:'https://example.test/v1', LLM_MODEL:'test' };
  let request;
  const fetcher = async (url, options) => {
    request = { url:String(url), ...options };
    return { ok:true, json:async () => ({ choices:[{ message:{ content:JSON.stringify(parseText(example)) } }] }) };
  };
  assert.equal((await previewText('Рассказ', 'ai', config, fetcher)).persons.length, 2);
  assert.equal(request.url, 'https://example.test/v1/chat/completions');
  await assert.rejects(previewText('Рассказ', 'ai', config, async () => { throw new Error('network'); }), /Не удалось/);
});

test('LLM различает ограничение бесплатной квоты и отказ доступа, не раскрывая ключ', async () => {
  const config={LLM_API_KEY:'test-secret',LLM_BASE_URL:'https://openrouter.ai/api/v1',LLM_MODEL:'openrouter/free'};
  for (const [status,code] of [[429,'LLM_RATE_LIMITED'],[401,'LLM_ACCESS_DENIED'],[403,'LLM_ACCESS_DENIED']]) {
    await assert.rejects(previewText('Вымышленная семья','ai',config,async()=>({ok:false,status})), error=>error.code===code && !error.message.includes(config.LLM_API_KEY));
  }
});
