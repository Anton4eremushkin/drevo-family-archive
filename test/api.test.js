import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { fileURLToPath } from 'node:url';
import { createDatabase, createRepository } from '../src/database.js';
import { createHandler } from '../src/app.js';

async function withServer(fn) {
  const db = createDatabase(':memory:', { seed: true });
  const server = createServer(createHandler({ repo: createRepository(db), publicDir: fileURLToPath(new URL('../public', import.meta.url)) }));
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  try { await fn(base, db); }
  finally { await new Promise((resolve) => server.close(resolve)); db.close(); }
}

function createClient(base) {
  let cookie = '';
  return {
    async request(path, options = {}) {
      const headers = { ...options.headers };
      if (cookie) headers.cookie = cookie;
      if (options.body && !(options.body instanceof Uint8Array) && !headers['content-type']) headers['content-type'] = 'application/json';
      const response = await fetch(base + path, { ...options, headers });
      const setCookie = response.headers.get('set-cookie');
      if (setCookie) cookie = setCookie.split(';')[0];
      const contentType = response.headers.get('content-type') || '';
      const body = contentType.includes('application/json') ? await response.json() : Buffer.from(await response.arrayBuffer());
      return { status: response.status, body, headers: response.headers };
    },
    signup(data = {}) {
      return this.request('/api/auth/signup', { method: 'POST', body: JSON.stringify({ display_name: 'Анна Воронцова', email: 'anna@example.test', password: 'secure-family-password', ...data }) });
    }
  };
}

test('импорт через API проверяет права, предпросмотр и повтор подтверждения', () => withServer(async (base) => {
  const client = createClient(base);
  const input = { text:'Вера Петрова | 1910\nМихаил Петров | 1940\nВера Петрова -> Михаил Петров', mode:'template' };
  assert.equal((await client.request('/api/import/preview', { method:'POST', body:JSON.stringify(input) })).status, 401);
  await client.signup();
  const preview = await client.request('/api/import/preview', { method:'POST', body:JSON.stringify(input) });
  assert.equal(preview.status, 200);
  assert.equal((await client.request('/api/tree')).body.data.persons.length, 6);
  const confirm = { draft:preview.body.data, request_id:'test-import-request-123' };
  for (let i=0; i<2; i++) assert.equal((await client.request('/api/import/confirm', { method:'POST', body:JSON.stringify(confirm) })).status, 201);
  assert.equal((await client.request('/api/tree')).body.data.persons.length, 8);
  assert.equal((await client.request('/api/persons', { method:'POST', body:'{}' })).status, 400);
}));

test('закрытый API требует авторизацию', () => withServer(async (base) => {
  const result = await createClient(base).request('/api/tree');
  assert.equal(result.status, 401);
  assert.equal(result.body.error.code, 'UNAUTHORIZED');
}));

test('обзор и настройки принадлежат владельцу', () => withServer(async (base) => {
  const a = createClient(base), b = createClient(base);
  await a.signup();
  await b.signup({ email:'other@example.test' });
  assert.equal((await a.request('/api/summary')).body.data.persons, 6);
  assert.equal((await b.request('/api/summary')).body.data.persons, 0);
  const update = await a.request('/api/tree', { method:'PATCH', body:JSON.stringify({ title:'Семья Ивановых', description:'Семейная память' }) });
  assert.equal(update.status, 200);
  assert.equal((await a.request('/api/tree')).body.data.title, 'Семья Ивановых');
  assert.notEqual((await b.request('/api/tree')).body.data.title, 'Семья Ивановых');
  assert.equal((await a.request('/api/tree', { method:'PATCH', body:'{"title":"","description":""}' })).status, 400);
}));

test('медиа поддерживает диапазоны и не кешируется после выхода', () => withServer(async (base) => {
  const a = createClient(base), b = createClient(base);
  await a.signup(); await b.signup({ email:'media-other@example.test' });
  const upload = await a.request('/api/persons/1/media', { method:'POST', body:Buffer.from('0123456789'), headers:{'content-type':'audio/mpeg','x-file-name':'audio.mp3'} });
  const url = '/api/media/' + upload.body.data.id;
  const range = await a.request(url, { headers:{range:'bytes=2-5'} });
  assert.equal(range.status, 206);
  assert.equal(range.body.toString(), '2345');
  assert.equal(range.headers.get('content-range'), 'bytes 2-5/10');
  assert.equal(range.headers.get('cache-control'), 'no-store');
  assert.equal((await a.request(url, { headers:{range:'bytes=100-'} })).status, 416);
  assert.equal((await b.request(url)).status, 404);
  assert.equal((await b.request(url, { method:'DELETE' })).status, 404);
  await a.request('/api/auth/logout', { method:'POST' });
  assert.equal((await a.request(url)).status, 401);
}));

test('валидация не допускает пустые поля и невозможные даты', () => withServer(async (base) => {
  const client = createClient(base); await client.signup();
  for (const body of [{}, { first_name:'Анна',birth_date:'2001-02-29' }, { first_name:'Анна',birth_date:'2000-00-02' }, { first_name:'Анна', accent_color:'red;position:fixed' }, { first_name:'Анна',birth_date:'2001',death_date:'2000' }]) {
    assert.equal((await client.request('/api/persons', { method:'POST',body:JSON.stringify(body) })).status,400);
  }
  assert.equal((await client.request('/api/persons', { method:'POST',body:'{"first_name":"Анна","birth_date":"2000-02-29"}' })).status,201);
  assert.equal((await client.request('/api/persons/1/events', {method:'POST',body:'{}'})).status,400);
}));

test('права проверяются для событий и связей, удаление связи сохраняет людей', () => withServer(async (base) => {
  const a=createClient(base),b=createClient(base);
  await a.signup();await b.signup({email:'isolation@example.test'});
  const event=await a.request('/api/persons/1/events',{method:'POST',body:'{"title":"Переезд"}'});
  assert.equal((await b.request('/api/events/'+event.body.data.id,{method:'PATCH',body:'{"title":"Чужое"}'})).status,404);
  assert.equal((await b.request('/api/events/'+event.body.data.id,{method:'DELETE'})).status,404);
  const graph=(await a.request('/api/tree')).body.data;
  assert.equal((await b.request('/api/relationships/'+graph.relationships[0].id,{method:'DELETE'})).status,404);
  await a.request('/api/relationships/'+graph.relationships[0].id,{method:'DELETE'});
  assert.equal((await a.request('/api/tree')).body.data.persons.length,6);
}));

test('защита Origin, повреждённая cookie и отсутствующие ресурсы', () => withServer(async (base) => {
  const client=createClient(base);
  assert.equal((await client.request('/api/auth/signup',{method:'POST',headers:{origin:'https://other.example'},body:'{}'})).status,403);
  assert.equal((await client.request('/api/tree',{headers:{cookie:'drevo_session=%broken'}})).status,401);
  assert.equal((await client.request('/missing.js')).status,404);
  assert.equal((await client.request('/api/auth/signup',{method:'POST',body:'broken json'})).status,400);
}));

test('защита от перебора паролей ограничивает повторные запросы', () => withServer(async (base) => {
  const client=createClient(base);
  let result;
  for(let i=0;i<26;i++) result=await client.request('/api/auth/signin',{method:'POST',body:'{}'});
  assert.equal(result.status,429);
}));

test('слишком большой JSON возвращает понятный ответ 413', () => withServer(async (base) => {
  const client=createClient(base); await client.signup();
  const result=await client.request('/api/persons',{method:'POST',body:JSON.stringify({first_name:'А'.repeat(600000)})});
  assert.equal(result.status,413);
}));

test('главная открыта, а страницы архива требуют аккаунт', () => withServer(async (base) => {
  const client = createClient(base);
  assert.equal((await client.request('/')).status, 200);
  for (const path of ['/tree', '/person/1']) {
    const guest = await client.request(path, { redirect: 'manual' });
    assert.equal(guest.status, 302);
    assert.equal(guest.headers.get('location'), '/signup?from=archive');
  }
  assert.equal((await client.request('/signup?from=archive')).status, 200);
  assert.equal((await client.request('/signin')).status, 200);
  await client.signup();
  assert.equal((await client.request('/tree', { redirect: 'manual' })).status, 200);
  assert.equal((await client.request('/person/1', { redirect: 'manual' })).status, 200);
  await client.request('/api/auth/logout', { method: 'POST' });
  assert.equal((await client.request('/tree', { redirect: 'manual' })).status, 302);
}));

test('регистрация создает сессию и не хранит открытый пароль', () => withServer(async (base, db) => {
  const client = createClient(base);
  const signup = await client.signup();
  assert.equal(signup.status, 201);
  const me = await client.request('/api/auth/me');
  assert.equal(me.body.data.user.email, 'anna@example.test');
  const row = db.prepare('SELECT password_hash, password_salt FROM users WHERE email=?').get('anna@example.test');
  assert.notEqual(row.password_hash, 'secure-family-password');
  assert.ok(row.password_hash.length >= 64);
  assert.ok(row.password_salt.length >= 16);
}));

test('вход принимает верный пароль и отклоняет неверный', () => withServer(async (base) => {
  const creator = createClient(base); await creator.signup(); await creator.request('/api/auth/logout', { method: 'POST' });
  const wrong = await creator.request('/api/auth/signin', { method: 'POST', body: JSON.stringify({ email: 'anna@example.test', password: 'not-the-password' }) });
  assert.equal(wrong.status, 401);
  const correct = await creator.request('/api/auth/signin', { method: 'POST', body: JSON.stringify({ email: 'anna@example.test', password: 'secure-family-password' }) });
  assert.equal(correct.status, 200);
}));

test('первый аккаунт получает демонстрационное древо', () => withServer(async (base) => {
  const client = createClient(base); await client.signup();
  const result = await client.request('/api/tree');
  assert.equal(result.status, 200);
  assert.equal(result.body.data.persons.length, 6);
  assert.ok(result.body.data.relationships.length >= 7);
}));

test('полный жизненный цикл персоны сохраняется в БД', () => withServer(async (base) => {
  const client = createClient(base); await client.signup();
  const created = await client.request('/api/persons', { method: 'POST', body: JSON.stringify({ first_name: 'Ольга', last_name: 'Орлова', birth_date: '1988' }) });
  assert.equal(created.status, 201); const id = created.body.data.id;
  const updated = await client.request(`/api/persons/${id}`, { method: 'PATCH', body: JSON.stringify({ occupation: 'Историк' }) });
  assert.equal(updated.body.data.occupation, 'Историк');
  assert.equal((await client.request(`/api/persons/${id}`)).body.data.first_name, 'Ольга');
  assert.equal((await client.request(`/api/persons/${id}`, { method: 'DELETE' })).status, 200);
  assert.equal((await client.request(`/api/persons/${id}`)).status, 404);
}));

test('данные двух пользователей изолированы', () => withServer(async (base) => {
  const first = createClient(base); await first.signup();
  const firstTree = (await first.request('/api/tree')).body.data;
  const second = createClient(base); await second.signup({ display_name: 'Петр Соколов', email: 'petr@example.test' });
  const secondTree = (await second.request('/api/tree')).body.data;
  assert.equal(secondTree.persons.length, 0);
  assert.equal((await second.request(`/api/persons/${firstTree.persons[0].id}`)).status, 404);
}));

test('симметричная связь нормализуется и не дублируется', () => withServer(async (base) => {
  const client = createClient(base); await client.signup();
  const graph = (await client.request('/api/tree')).body.data; const [a, b] = graph.persons.slice(0, 2).map((p) => p.id);
  const first = await client.request('/api/relationships', { method: 'POST', body: JSON.stringify({ person_from_id: Math.max(a, b), person_to_id: Math.min(a, b), type: 'sibling' }) });
  assert.equal(first.status, 201);
  const duplicate = await client.request('/api/relationships', { method: 'POST', body: JSON.stringify({ person_from_id: Math.min(a, b), person_to_id: Math.max(a, b), type: 'sibling' }) });
  assert.equal(duplicate.status, 409);
}));

test('события и связи удаляются вместе с персоной', () => withServer(async (base, db) => {
  const client = createClient(base); await client.signup();
  const person = (await client.request('/api/tree')).body.data.persons[0];
  assert.equal((await client.request(`/api/persons/${person.id}/events`, { method: 'POST', body: JSON.stringify({ title: 'Переезд', event_date: '1990' }) })).status, 201);
  await client.request(`/api/persons/${person.id}`, { method: 'DELETE' });
  assert.equal(db.prepare('SELECT COUNT(*) AS count FROM life_events WHERE person_id=?').get(person.id).count, 0);
  assert.equal(db.prepare('SELECT COUNT(*) AS count FROM relationships WHERE person_from_id=? OR person_to_id=?').get(person.id, person.id).count, 0);
}));

test('крупное медиа сжимается, восстанавливается и удаляется', () => withServer(async (base, db) => {
  const client = createClient(base); await client.signup();
  const person = (await client.request('/api/tree')).body.data.persons[0];
  const original = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg"><text>${'семейная история '.repeat(25000)}</text></svg>`);
  const uploaded = await client.request(`/api/persons/${person.id}/media`, { method: 'POST', body: original, headers: { 'content-type': 'image/svg+xml', 'x-file-name': encodeURIComponent('archive.svg'), 'x-media-caption': encodeURIComponent('Семейный архив') } });
  assert.equal(uploaded.status, 201);
  assert.equal(uploaded.body.data.compression, 'brotli');
  assert.ok(uploaded.body.data.stored_size < uploaded.body.data.original_size);
  const downloaded = await client.request(`/api/media/${uploaded.body.data.id}`);
  assert.deepEqual(downloaded.body, original);
  await client.request(`/api/media/${uploaded.body.data.id}`, { method: 'DELETE' });
  assert.equal(db.prepare('SELECT COUNT(*) AS count FROM media_files').get().count, 0);
}));

test('ошибки имеют единый контракт', () => withServer(async (base) => {
  const client = createClient(base); await client.signup();
  const result = await client.request('/api/persons', { method: 'POST', body: JSON.stringify({ first_name: '' }) });
  assert.equal(result.status, 400); assert.equal(result.body.ok, false); assert.equal(result.body.error.code, 'VALIDATION_ERROR');
}));
