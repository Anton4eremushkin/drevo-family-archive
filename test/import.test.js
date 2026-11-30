import test from 'node:test';
import assert from 'node:assert/strict';
import { createDatabase, createRepository } from '../src/database.js';
import { parseText, validateDraft, previewText } from '../src/import.js';
import { botReply, runBot } from '../src/bot.js';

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

test('бот отвечает в личном чате и выполняет polling без настоящего токена', async () => {
  assert.equal(botReply({ chat:{ type:'group' }, text:'/start' }, 'https://example.test'), null);
  assert.match(botReply({ chat:{ type:'private' }, text:'/template' }, 'https://example.test'), /Ольга/);
  const controller = new AbortController();
  const calls = [];
  await runBot({ TELEGRAM_BOT_TOKEN:'test', PUBLIC_URL:'https://example.test' }, async (url, options) => {
    calls.push({ url, body:JSON.parse(options.body) });
    if (url.endsWith('getUpdates')) return { ok:true, json:async () => ({ ok:true, result:[{ update_id:7, message:{ chat:{ id:42, type:'private' }, text:'/start' } }] }) };
    controller.abort();
    return { ok:true, json:async () => ({ ok:true, result:{} }) };
  }, controller.signal);
  assert.equal(calls.length, 2);
  assert.match(calls[1].body.text, /https:\/\/example.test/);
});
