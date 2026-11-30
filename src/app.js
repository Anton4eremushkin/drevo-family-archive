import { createReadStream, existsSync, statSync } from 'node:fs';
import { extname, join, normalize, resolve, sep } from 'node:path';
import { AppError, notFound, unauthorized, validationError } from './errors.js';
import { validateEvent, validatePerson, validateRelationship } from './validation.js';
import {
  SESSION_COOKIE, SESSION_TTL_SECONDS, SessionCache, clearSessionCookie, createSessionToken,
  hashPassword, hashSessionToken, parseCookies, sessionCookie, validateCredentials, verifyPassword
} from './auth.js';
import { MAX_MEDIA_SIZE, prepareMedia, restoreMedia, validateMediaMeta } from './media.js';
import { exportGedcom } from './export.js';
import { previewText, validateDraft } from './import.js';

const types = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png',
  '.ico': 'image/x-icon', '.json': 'application/json; charset=utf-8'
};
const securityHeaders = {
  'x-content-type-options': 'nosniff', 'x-frame-options': 'DENY',
  'referrer-policy': 'same-origin',
  'content-security-policy': "default-src 'self'; img-src 'self' data: blob:; media-src 'self' blob:; style-src 'self' 'unsafe-inline'; script-src 'self'; connect-src 'self'; object-src 'none'; base-uri 'self'; frame-ancestors 'none'"
};
const dummyPassword = hashPassword('invalid-password-placeholder', '00000000000000000000000000000000');

function sendJson(res, status, payload, headers = {}) {
  const body = JSON.stringify(payload);
  res.writeHead(status, { ...securityHeaders, 'content-type': 'application/json; charset=utf-8', 'content-length': Buffer.byteLength(body), 'cache-control': 'no-store', ...headers });
  res.end(body);
}

async function readBuffer(req, maxBytes) {
  const chunks = []; let size = 0; let exceeded = false;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > maxBytes) exceeded = true;
    else chunks.push(chunk);
  }
  if (exceeded) throw new AppError(413, 'PAYLOAD_TOO_LARGE', `Размер запроса превышает ${Math.ceil(maxBytes / 1024 / 1024)} МБ`);
  return Buffer.concat(chunks);
}

async function readJson(req) {
  const buffer = await readBuffer(req, 1_000_000);
  if (!buffer.length) return {};
  try { return JSON.parse(buffer.toString('utf8')); }
  catch { throw validationError('Некорректный JSON в теле запроса'); }
}

function integer(value, entity) {
  const result = Number(value);
  if (!Number.isInteger(result) || result < 1) throw notFound(entity);
  return result;
}

function isSecure(req) {
  return req.socket.encrypted || req.headers['x-forwarded-proto'] === 'https';
}

function createSession(repo, cache, user) {
  const token = createSessionToken(); const tokenHash = hashSessionToken(token);
  const expiresAt = new Date(Date.now() + SESSION_TTL_SECONDS * 1000).toISOString();
  const session = repo.createSession(user.id, tokenHash, expiresAt);
  cache.set(tokenHash, session);
  return { token, session };
}

function getRequestSession(req, repo, cache, { required = true } = {}) {
  const token = parseCookies(req.headers.cookie || '')[SESSION_COOKIE];
  if (!token) { if (required) throw unauthorized(); return null; }
  const tokenHash = hashSessionToken(token);
  let session = cache.get(tokenHash);
  if (!session) {
    session = repo.getSession(tokenHash);
    if (session) cache.set(tokenHash, session);
  }
  if (!session) { if (required) throw unauthorized('Сессия истекла. Войдите снова'); return null; }
  return { ...session, tokenHash };
}

async function api(req, res, url, repo, cache) {
  const method = req.method || 'GET';
  if (method === 'GET' && url.pathname === '/api/health') return sendJson(res, 200, { ok: true, data: { status: 'ready' } });

  if (method === 'POST' && url.pathname === '/api/auth/signup') {
    const credentials = validateCredentials(await readJson(req), { signup: true });
    const password = hashPassword(credentials.password);
    const user = repo.registerUser({ email: credentials.email, display_name: credentials.display_name, password_hash: password.hash, password_salt: password.salt });
    const { token } = createSession(repo, cache, user);
    return sendJson(res, 201, { ok: true, data: { user } }, { 'set-cookie': sessionCookie(token, { secure: isSecure(req) }) });
  }
  if (method === 'POST' && url.pathname === '/api/auth/signin') {
    const credentials = validateCredentials(await readJson(req));
    const record = repo.findUserByEmail(credentials.email);
    const valid = verifyPassword(credentials.password, record?.password_salt || dummyPassword.salt, record?.password_hash || dummyPassword.hash);
    if (!record || !valid) throw unauthorized('Неверный email или пароль');
    const { token } = createSession(repo, cache, record);
    const user = { id: record.id, email: record.email, display_name: record.display_name, created_at: record.created_at };
    return sendJson(res, 200, { ok: true, data: { user } }, { 'set-cookie': sessionCookie(token, { secure: isSecure(req) }) });
  }
  if (method === 'GET' && url.pathname === '/api/auth/me') {
    const session = getRequestSession(req, repo, cache);
    return sendJson(res, 200, { ok: true, data: { user: session.user } });
  }
  if (method === 'POST' && url.pathname === '/api/auth/logout') {
    const session = getRequestSession(req, repo, cache, { required: false });
    if (session) { repo.deleteSession(session.tokenHash); cache.delete(session.tokenHash); }
    return sendJson(res, 200, { ok: true, data: { signed_out: true } }, { 'set-cookie': clearSessionCookie({ secure: isSecure(req) }) });
  }

  const session = getRequestSession(req, repo, cache);
  const userId = session.user.id;
  if (method === 'GET' && url.pathname === '/api/summary') return sendJson(res, 200, { ok: true, data: repo.summary(userId) });
  if (method === 'PATCH' && url.pathname === '/api/tree') {
    const input = await readJson(req);
    if (typeof input.title !== 'string' || !input.title.trim() || input.title.trim().length > 120) throw validationError('Название древа должно содержать от 1 до 120 символов');
    if (typeof input.description !== 'string' || input.description.length > 2000) throw validationError('Описание должно быть короче 2000 символов');
    return sendJson(res, 200, { ok:true, data:repo.updateTree(userId, { title:input.title.trim(), description:input.description.trim() }) });
  }
  if (method === 'POST' && url.pathname === '/api/import/preview') {
    const input = await readJson(req);
    return sendJson(res, 200, { ok: true, data: await previewText(input.text, input.mode) });
  }
  if (method === 'POST' && url.pathname === '/api/import/confirm') {
    const input = await readJson(req);
    if (typeof input.request_id !== 'string' || !/^[a-zA-Z0-9-]{16,80}$/.test(input.request_id)) throw validationError('Отсутствует идентификатор импорта');
    const result = repo.importDraft(userId, validateDraft(input.draft), input.request_id);
    return sendJson(res, 201, { ok: true, data: result });
  }
  if (method === 'GET' && url.pathname === '/api/export/gedcom') {
    const body = Buffer.from(exportGedcom(repo.getTreeGraph(userId)));
    res.writeHead(200, { ...securityHeaders, 'content-type': 'application/octet-stream', 'content-disposition': 'attachment; filename="family-tree.ged"', 'content-length': body.length, 'cache-control': 'no-store' });
    return res.end(body);
  }
  if (method === 'GET' && url.pathname === '/api/tree') return sendJson(res, 200, { ok: true, data: repo.getTreeGraph(userId) });

  let match = url.pathname.match(/^\/api\/persons\/(\d+)$/);
  if (match && method === 'GET') return sendJson(res, 200, { ok: true, data: repo.getPerson(userId, integer(match[1], 'Персона')) });
  if (url.pathname === '/api/persons' && method === 'POST') return sendJson(res, 201, { ok: true, data: repo.createPerson(userId, validatePerson(await readJson(req))) });
  if (match && method === 'PATCH') return sendJson(res, 200, { ok: true, data: repo.updatePerson(userId, integer(match[1], 'Персона'), validatePerson(await readJson(req), { partial: true })) });
  if (match && method === 'DELETE') return sendJson(res, 200, { ok: true, data: repo.deletePerson(userId, integer(match[1], 'Персона')) });

  if (url.pathname === '/api/relationships' && method === 'POST') return sendJson(res, 201, { ok: true, data: repo.createRelationship(userId, validateRelationship(await readJson(req))) });
  match = url.pathname.match(/^\/api\/relationships\/(\d+)$/);
  if (match && method === 'DELETE') return sendJson(res, 200, { ok: true, data: repo.deleteRelationship(userId, integer(match[1], 'Связь')) });

  match = url.pathname.match(/^\/api\/persons\/(\d+)\/events$/);
  if (match && method === 'POST') return sendJson(res, 201, { ok: true, data: repo.createEvent(userId, integer(match[1], 'Персона'), validateEvent(await readJson(req))) });
  match = url.pathname.match(/^\/api\/events\/(\d+)$/);
  if (match && method === 'PATCH') return sendJson(res, 200, { ok: true, data: repo.updateEvent(userId, integer(match[1], 'Событие'), validateEvent(await readJson(req), { partial: true })) });
  if (match && method === 'DELETE') return sendJson(res, 200, { ok: true, data: repo.deleteEvent(userId, integer(match[1], 'Событие')) });

  match = url.pathname.match(/^\/api\/persons\/(\d+)\/media$/);
  if (match && method === 'POST') {
    const meta = validateMediaMeta({
      filename: decodeURIComponent(String(req.headers['x-file-name'] || '')),
      mimeType: req.headers['content-type'] || '',
      caption: decodeURIComponent(String(req.headers['x-media-caption'] || ''))
    });
    const buffer = await readBuffer(req, MAX_MEDIA_SIZE);
    const media = repo.createMedia(userId, integer(match[1], 'Персона'), prepareMedia(buffer, meta));
    return sendJson(res, 201, { ok: true, data: media });
  }
  match = url.pathname.match(/^\/api\/media\/(\d+)$/);
  if (match && method === 'GET') {
    const media = repo.getMedia(userId, integer(match[1], 'Медиафайл'));
    const body = restoreMedia(media);
    let start = 0;
    let end = body.length - 1;
    let status = 200;
    if (req.headers.range) {
      const match = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range);
      if (!match || (!match[1] && !match[2])) throw new AppError(416, 'INVALID_RANGE', 'Некорректный диапазон файла');
      if (!match[1]) start = Math.max(0, body.length - Number(match[2]));
      else {
        start = Number(match[1]);
        if (match[2]) end = Math.min(end, Number(match[2]));
      }
      if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start > end || start >= body.length) {
        res.writeHead(416, { ...securityHeaders, 'content-range': 'bytes */' + body.length, 'cache-control':'no-store' });
        return res.end();
      }
      status = 206;
    }
    const headers = {
      ...securityHeaders,
      'content-security-policy': "sandbox; default-src 'none'; style-src 'unsafe-inline'",
      'content-type':media.mime_type,
      'content-length':end - start + 1,
      'cache-control':'no-store',
      'accept-ranges':'bytes',
      'content-disposition':`inline; filename*=UTF-8''${encodeURIComponent(media.filename)}`
    };
    if (status === 206) headers['content-range'] = `bytes ${start}-${end}/${body.length}`;
    res.writeHead(status, headers);
    return res.end(body.subarray(start, end + 1));
  }
  if (match && method === 'DELETE') return sendJson(res, 200, { ok: true, data: repo.deleteMedia(userId, integer(match[1], 'Медиафайл')) });

  throw new AppError(404, 'NOT_FOUND', 'API-метод не найден');
}

function serveStatic(res, url, publicDir) {
  const requested = url.pathname === '/' ? '/index.html' : url.pathname;
  const relative = normalize(decodeURIComponent(requested)).replace(/^([/\\])+/, '');
  let filename = resolve(publicDir, relative);
  if (!filename.startsWith(resolve(publicDir) + sep)) throw notFound('Файл');
  if (!existsSync(filename) || statSync(filename).isDirectory()) {
    if (extname(filename)) throw notFound('Файл');
    filename = join(publicDir, 'index.html');
  }
  const stat = statSync(filename);
  res.writeHead(200, { ...securityHeaders, 'content-type': types[extname(filename).toLowerCase()] || 'application/octet-stream', 'content-length': stat.size, 'cache-control': 'no-store' });
  createReadStream(filename).pipe(res);
}

export function createHandler({ repo, publicDir, sessionCache = new SessionCache() }) {
  const attempts = new Map();
  return async function handler(req, res) {
    try {
      const url = new URL(req.url || '/', 'http://localhost');
      if (!['GET', 'HEAD'].includes(req.method) && req.headers.origin) {
        const origin = new URL(req.headers.origin);
        if (origin.host !== req.headers.host) throw new AppError(403, 'ORIGIN_FORBIDDEN', 'Запрос с другого сайта запрещён');
      }
      if (req.method === 'POST' && ['/api/auth/signin','/api/auth/signup'].includes(url.pathname)) {
        const now = Date.now();
        for (const [key, item] of attempts) if (item.until < now) attempts.delete(key);
        const key = req.socket.remoteAddress || 'local';
        const item = attempts.get(key) || { count:0, until:now + 15 * 60_000 };
        item.count++;
        attempts.set(key, item);
        if (item.count > 25) throw new AppError(429, 'RATE_LIMITED', 'Слишком много попыток входа. Повторите через 15 минут');
      }
      if (url.pathname.startsWith('/api/')) await api(req, res, url, repo, sessionCache);
      else if ((req.method === 'GET' || req.method === 'HEAD')
        && /^\/(tree\/?|print\/?|person\/\d+\/?)$/.test(url.pathname)
        && !getRequestSession(req, repo, sessionCache, { required: false })) {
        res.writeHead(302, { ...securityHeaders, location: '/signup?from=archive', 'cache-control': 'no-store' });
        res.end();
      } else serveStatic(res, url, publicDir);
    } catch (error) {
      const known = error instanceof AppError;
      if (!known) console.error(error);
      if (!res.headersSent) sendJson(res, known ? error.status : 500, { ok: false, error: { code: known ? error.code : 'INTERNAL', message: known ? error.message : 'Внутренняя ошибка сервера', details: known ? error.details : {} } });
      else res.end();
    }
  };
}
