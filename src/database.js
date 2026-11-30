import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { conflictError, notFound } from './errors.js';

const personColumns = [
  'first_name', 'last_name', 'middle_name', 'gender', 'life_status', 'birth_date',
  'birth_date_text', 'birth_place', 'death_date', 'death_date_text', 'death_place',
  'occupation', 'biography', 'accent_color'
];
const fullNameSql = "trim(first_name || ' ' || middle_name || ' ' || last_name)";

function hasColumn(db, table, column) {
  return db.prepare(`PRAGMA table_info(${table})`).all().some((item) => item.name === column);
}

export function createDatabase(filename, { seed = true } = {}) {
  if (filename !== ':memory:') mkdirSync(dirname(filename), { recursive: true });
  const db = new DatabaseSync(filename);
  db.exec('PRAGMA foreign_keys = ON; PRAGMA journal_mode = WAL; PRAGMA busy_timeout = 5000;');
  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      email TEXT NOT NULL UNIQUE COLLATE NOCASE,
      display_name TEXT NOT NULL,
      password_hash TEXT NOT NULL,
      password_salt TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
    CREATE TABLE IF NOT EXISTS sessions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      token_hash TEXT NOT NULL UNIQUE,
      expires_at TEXT NOT NULL,
      last_seen_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
    CREATE TABLE IF NOT EXISTS trees (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      owner_id INTEGER REFERENCES users(id) ON DELETE CASCADE,
      title TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
  `);
  if (!hasColumn(db, 'trees', 'owner_id')) db.exec('ALTER TABLE trees ADD COLUMN owner_id INTEGER REFERENCES users(id) ON DELETE CASCADE');
  db.exec(`
    CREATE TABLE IF NOT EXISTS persons (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      tree_id INTEGER NOT NULL REFERENCES trees(id) ON DELETE CASCADE,
      first_name TEXT NOT NULL,
      last_name TEXT NOT NULL DEFAULT '',
      middle_name TEXT NOT NULL DEFAULT '',
      gender TEXT NOT NULL DEFAULT 'unknown' CHECK (gender IN ('female','male','other','unknown')),
      life_status TEXT NOT NULL DEFAULT 'unknown' CHECK (life_status IN ('alive','deceased','unknown')),
      birth_date TEXT NOT NULL DEFAULT '', birth_date_text TEXT NOT NULL DEFAULT '', birth_place TEXT NOT NULL DEFAULT '',
      death_date TEXT NOT NULL DEFAULT '', death_date_text TEXT NOT NULL DEFAULT '', death_place TEXT NOT NULL DEFAULT '',
      occupation TEXT NOT NULL DEFAULT '', biography TEXT NOT NULL DEFAULT '', accent_color TEXT NOT NULL DEFAULT '#0f5a47',
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
    CREATE TABLE IF NOT EXISTS relationships (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      tree_id INTEGER NOT NULL REFERENCES trees(id) ON DELETE CASCADE,
      person_from_id INTEGER NOT NULL REFERENCES persons(id) ON DELETE CASCADE,
      person_to_id INTEGER NOT NULL REFERENCES persons(id) ON DELETE CASCADE,
      type TEXT NOT NULL CHECK (type IN ('parent','spouse','sibling')),
      note TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      CHECK (person_from_id <> person_to_id),
      UNIQUE (tree_id, person_from_id, person_to_id, type)
    );
    CREATE TABLE IF NOT EXISTS life_events (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      person_id INTEGER NOT NULL REFERENCES persons(id) ON DELETE CASCADE,
      title TEXT NOT NULL,
      event_date TEXT NOT NULL DEFAULT '', event_date_text TEXT NOT NULL DEFAULT '',
      place TEXT NOT NULL DEFAULT '', description TEXT NOT NULL DEFAULT '',
      sort_order INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
    CREATE TABLE IF NOT EXISTS media_files (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      person_id INTEGER NOT NULL REFERENCES persons(id) ON DELETE CASCADE,
      uploaded_by INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      filename TEXT NOT NULL,
      mime_type TEXT NOT NULL,
      caption TEXT NOT NULL DEFAULT '',
      original_size INTEGER NOT NULL,
      stored_size INTEGER NOT NULL,
      compression TEXT NOT NULL DEFAULT 'none' CHECK (compression IN ('none','brotli')),
      data BLOB NOT NULL,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
    CREATE INDEX IF NOT EXISTS idx_sessions_token ON sessions(token_hash);
    CREATE INDEX IF NOT EXISTS idx_trees_owner ON trees(owner_id);
    CREATE INDEX IF NOT EXISTS idx_persons_tree ON persons(tree_id);
    CREATE INDEX IF NOT EXISTS idx_relationships_tree ON relationships(tree_id);
    CREATE INDEX IF NOT EXISTS idx_events_person ON life_events(person_id);
    CREATE INDEX IF NOT EXISTS idx_media_person ON media_files(person_id);
    CREATE TABLE IF NOT EXISTS import_receipts (
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      request_id TEXT NOT NULL,
      result TEXT NOT NULL,
      PRIMARY KEY (user_id, request_id)
    );
  `);
  db.prepare('DELETE FROM sessions WHERE expires_at <= ?').run(new Date().toISOString());
  if (seed) seedDatabase(db);
  return db;
}

function seedDatabase(db) {
  if (db.prepare('SELECT COUNT(*) AS count FROM trees').get().count > 0) return;
  db.exec('BEGIN');
  try {
    const treeId = Number(db.prepare('INSERT INTO trees (title, description) VALUES (?, ?)').run(
      'Семья Воронцовых', 'История нескольких поколений, собранная из семейных рассказов и домашних архивов.'
    ).lastInsertRowid);
    const add = db.prepare(`INSERT INTO persons
      (tree_id, first_name, last_name, middle_name, gender, life_status, birth_date, death_date, birth_place, occupation, biography, accent_color)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`);
    const ids = {};
    const people = [
      ['alexey','Алексей','Воронцов','Петрович','male','deceased','1938-04-12','2016-09-03','Новосибирская область','Инженер','Любил мастерить, собирал семейные фотографии и каждый август устраивал большой семейный обед.','#8a6a35'],
      ['nina','Нина','Воронцова','Ильинична','female','alive','1941-11-27','','Томск','Учитель литературы','Хранительница семейных историй. В ее тетрадях сохранились письма, рецепты и воспоминания о переездах семьи.','#9c5c63'],
      ['sergey','Сергей','Воронцов','Алексеевич','male','alive','1964-06-18','','Новосибирск','Архитектор','Старший сын Алексея и Нины. Увлекается краеведением и восстанавливает подписи на старых фотографиях.','#346b5d'],
      ['elena','Елена','Соколова','Алексеевна','female','alive','1968-02-09','','Новосибирск','Врач','Собрала домашний архив писем и записала первые интервью со старшими родственниками.','#92704f'],
      ['maria','Мария','Воронцова','Сергеевна','female','alive','1992-08-21','','Новосибирск','Дизайнер','Продолжает семейный архив и переводит истории старших родственников в цифровой формат.','#3e7765'],
      ['pavel','Павел','Воронцов','Сергеевич','male','alive','1996-12-02','','Новосибирск','Программист','Помогает систематизировать семейные документы и строить цифровое древо.','#496781']
    ];
    for (const [key, ...values] of people) ids[key] = Number(add.run(treeId, ...values).lastInsertRowid);
    const rel = db.prepare('INSERT INTO relationships (tree_id, person_from_id, person_to_id, type) VALUES (?, ?, ?, ?)');
    rel.run(treeId, ids.alexey, ids.nina, 'spouse');
    rel.run(treeId, ids.alexey, ids.sergey, 'parent'); rel.run(treeId, ids.nina, ids.sergey, 'parent');
    rel.run(treeId, ids.alexey, ids.elena, 'parent'); rel.run(treeId, ids.nina, ids.elena, 'parent');
    rel.run(treeId, ids.sergey, ids.maria, 'parent'); rel.run(treeId, ids.sergey, ids.pavel, 'parent');
    rel.run(treeId, ids.maria, ids.pavel, 'sibling');
    const event = db.prepare('INSERT INTO life_events (person_id, title, event_date, event_date_text, place, description, sort_order) VALUES (?, ?, ?, ?, ?, ?, ?)');
    event.run(ids.nina, 'Начало работы в школе', '1963', '', 'Новосибирск', 'Преподавала литературу и вела школьный театральный кружок.', 1);
    event.run(ids.nina, 'Семейный переезд', '1972', 'лето 1972 года', 'Академгородок', 'Семья переехала в новую квартиру рядом с лесом.', 2);
    event.run(ids.maria, 'Начало цифрового архива', '2024', '', 'Новосибирск', 'Мария начала собирать фотографии и устные истории в единую систему.', 1);
    db.exec('COMMIT');
  } catch (error) { db.exec('ROLLBACK'); throw error; }
}

function publicUser(user) {
  return user && { id: user.id, email: user.email, display_name: user.display_name, created_at: user.created_at };
}

export function createRepository(db) {
  const getTree = (userId) => {
    const tree = db.prepare('SELECT * FROM trees WHERE owner_id = ? ORDER BY id LIMIT 1').get(userId);
    if (!tree) throw notFound('Древо');
    return tree;
  };
  const getPerson = (userId, id) => {
    const person = db.prepare(`SELECT p.*, ${fullNameSql} AS full_name FROM persons p JOIN trees t ON t.id=p.tree_id WHERE p.id=? AND t.owner_id=?`).get(id, userId);
    if (!person) throw notFound('Персона');
    return person;
  };
  const getEvent = (userId, id) => {
    const event = db.prepare('SELECT e.* FROM life_events e JOIN persons p ON p.id=e.person_id JOIN trees t ON t.id=p.tree_id WHERE e.id=? AND t.owner_id=?').get(id, userId);
    if (!event) throw notFound('Событие');
    return event;
  };
  const touchTree = (treeId) => db.prepare('UPDATE trees SET updated_at=CURRENT_TIMESTAMP WHERE id=?').run(treeId);

  return {
    updateTree(userId, data) {
      const tree = getTree(userId);
      db.prepare('UPDATE trees SET title=?, description=?, updated_at=CURRENT_TIMESTAMP WHERE id=?').run(data.title, data.description, tree.id);
      return getTree(userId);
    },
    summary(userId) {
      const tree = getTree(userId);
      const count = (sql) => db.prepare(sql).get(tree.id).n;
      return {
        tree,
        persons: count('SELECT count(*) AS n FROM persons WHERE tree_id=?'),
        relationships: count('SELECT count(*) AS n FROM relationships WHERE tree_id=?'),
        events: count('SELECT count(*) AS n FROM life_events e JOIN persons p ON p.id=e.person_id WHERE p.tree_id=?'),
        media: count('SELECT count(*) AS n FROM media_files m JOIN persons p ON p.id=m.person_id WHERE p.tree_id=?'),
        recent: db.prepare('SELECT id, first_name, last_name, middle_name, birth_date, occupation FROM persons WHERE tree_id=? ORDER BY updated_at DESC, id DESC LIMIT 5').all(tree.id)
      };
    },
    importDraft(userId, draft, requestId) {
      const previous = db.prepare('SELECT result FROM import_receipts WHERE user_id=? AND request_id=?').get(userId, requestId);
      if (previous) return JSON.parse(previous.result);
      db.exec('BEGIN');
      try {
        const existing = this.getTreeGraph(userId).persons;
        const name = (p) => [p.first_name, p.middle_name, p.last_name].filter(Boolean).join(' ').toLowerCase();
        if (draft.persons.some((p) => existing.some((e) => name(e) === name(p)))) throw conflictError('Персона с таким именем уже есть. Уточните черновик, чтобы избежать дубликатов');
        const persons = draft.persons.map((p) => this.createPerson(userId, p));
        const relationships = draft.relationships.map((r) => this.createRelationship(userId, { person_from_id: persons[r.from].id, person_to_id: persons[r.to].id, type: r.type }));
        const result = { persons: persons.length, relationships: relationships.length };
        db.prepare('INSERT INTO import_receipts (user_id,request_id,result) VALUES (?,?,?)').run(userId, requestId, JSON.stringify(result));
        db.exec('COMMIT');
        return result;
      } catch (error) {
        db.exec('ROLLBACK');
        throw error;
      }
    },
    registerUser(data) {
      db.exec('BEGIN');
      try {
        const info = db.prepare('INSERT INTO users (email, display_name, password_hash, password_salt) VALUES (?, ?, ?, ?)')
          .run(data.email, data.display_name, data.password_hash, data.password_salt);
        const userId = Number(info.lastInsertRowid);
        const unowned = db.prepare('SELECT id FROM trees WHERE owner_id IS NULL ORDER BY id LIMIT 1').get();
        if (unowned) db.prepare('UPDATE trees SET owner_id=? WHERE id=?').run(userId, unowned.id);
        else db.prepare('INSERT INTO trees (owner_id, title, description) VALUES (?, ?, ?)').run(userId, `Семья ${data.display_name}`, 'Личный семейный архив.');
        db.exec('COMMIT');
        return publicUser(db.prepare('SELECT * FROM users WHERE id=?').get(userId));
      } catch (error) {
        db.exec('ROLLBACK');
        if (String(error.message).includes('UNIQUE')) throw conflictError('Аккаунт с таким email уже существует', { field: 'email' });
        throw error;
      }
    },
    findUserByEmail(email) { return db.prepare('SELECT * FROM users WHERE email=? COLLATE NOCASE').get(email); },
    createSession(userId, tokenHash, expiresAt) {
      db.prepare('INSERT INTO sessions (user_id, token_hash, expires_at) VALUES (?, ?, ?)').run(userId, tokenHash, expiresAt);
      return this.getSession(tokenHash);
    },
    getSession(tokenHash) {
      const row = db.prepare(`SELECT s.id AS session_id, s.user_id, s.expires_at, u.email, u.display_name, u.created_at
        FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.token_hash=?`).get(tokenHash);
      if (!row || row.expires_at <= new Date().toISOString()) return null;
      db.prepare('UPDATE sessions SET last_seen_at=CURRENT_TIMESTAMP WHERE id=?').run(row.session_id);
      return { session_id: row.session_id, user: publicUser({ id: row.user_id, email: row.email, display_name: row.display_name, created_at: row.created_at }), expires_at: row.expires_at };
    },
    deleteSession(tokenHash) { db.prepare('DELETE FROM sessions WHERE token_hash=?').run(tokenHash); },
    getTreeGraph(userId) {
      const tree = getTree(userId);
      return { ...tree,
        persons: db.prepare(`SELECT *, ${fullNameSql} AS full_name FROM persons WHERE tree_id=? ORDER BY birth_date, last_name, first_name`).all(tree.id),
        relationships: db.prepare('SELECT * FROM relationships WHERE tree_id=? ORDER BY id').all(tree.id) };
    },
    getPerson(userId, id) {
      const person = getPerson(userId, id);
      const name = fullNameSql.replaceAll('first_name','p.first_name').replaceAll('middle_name','p.middle_name').replaceAll('last_name','p.last_name');
      const relationships = db.prepare(`SELECT r.*, p.id AS relative_id, ${name} AS relative_name,
        p.birth_date AS relative_birth_date, p.death_date AS relative_death_date, p.gender AS relative_gender
        FROM relationships r JOIN persons p ON p.id=CASE WHEN r.person_from_id=? THEN r.person_to_id ELSE r.person_from_id END
        WHERE (r.person_from_id=? OR r.person_to_id=?) AND r.tree_id=? ORDER BY p.birth_date`).all(id, id, id, person.tree_id);
      const events = db.prepare("SELECT * FROM life_events WHERE person_id=? ORDER BY COALESCE(NULLIF(event_date, ''), '9999'), sort_order, id").all(id);
      const media = db.prepare('SELECT id, person_id, filename, mime_type, caption, original_size, stored_size, compression, created_at FROM media_files WHERE person_id=? ORDER BY created_at DESC, id DESC').all(id);
      return { ...person, relationships, events, media };
    },
    createPerson(userId, data) {
      const tree = getTree(userId); const payload = { gender: 'unknown', life_status: 'unknown', accent_color: '#0f5a47', ...data };
      const columns = personColumns.filter((key) => payload[key] !== undefined);
      const info = db.prepare(`INSERT INTO persons (tree_id, ${columns.join(', ')}) VALUES (?, ${columns.map(() => '?').join(', ')})`).run(tree.id, ...columns.map((key) => payload[key]));
      touchTree(tree.id); return getPerson(userId, Number(info.lastInsertRowid));
    },
    updatePerson(userId, id, data) {
      const person = getPerson(userId, id); const columns = personColumns.filter((key) => data[key] !== undefined);
      if (columns.length) db.prepare(`UPDATE persons SET ${columns.map((key) => `${key}=?`).join(', ')}, updated_at=CURRENT_TIMESTAMP WHERE id=?`).run(...columns.map((key) => data[key]), id);
      touchTree(person.tree_id); return getPerson(userId, id);
    },
    deletePerson(userId, id) { const person = getPerson(userId, id); db.prepare('DELETE FROM persons WHERE id=?').run(id); touchTree(person.tree_id); return { id }; },
    createRelationship(userId, data) {
      const a = getPerson(userId, data.person_from_id); const b = getPerson(userId, data.person_to_id);
      if (a.tree_id !== b.tree_id) throw conflictError('Персоны должны находиться в одном древе');
      let from = data.person_from_id; let to = data.person_to_id;
      if (data.type === 'parent') {
        const cycle = db.prepare(`WITH RECURSIVE descendants(id) AS (
          SELECT person_to_id FROM relationships WHERE person_from_id=? AND type='parent'
          UNION
          SELECT r.person_to_id FROM relationships r JOIN descendants d ON r.person_from_id=d.id WHERE r.type='parent'
        ) SELECT id FROM descendants WHERE id=? LIMIT 1`).get(to, from);
        if (cycle) throw conflictError('Связь образует цикл поколений');
        const count = db.prepare("SELECT count(*) AS n FROM relationships WHERE person_to_id=? AND type='parent'").get(to).n;
        if (count >= 2) throw conflictError('В текущей модели у человека может быть не более двух родителей');
      }
      if ((data.type === 'spouse' || data.type === 'sibling') && from > to) [from, to] = [to, from];
      try {
        const info = db.prepare('INSERT INTO relationships (tree_id, person_from_id, person_to_id, type, note) VALUES (?, ?, ?, ?, ?)').run(a.tree_id, from, to, data.type, data.note || '');
        touchTree(a.tree_id); return db.prepare('SELECT * FROM relationships WHERE id=?').get(Number(info.lastInsertRowid));
      } catch (error) {
        if (String(error.message).includes('UNIQUE')) throw conflictError('Такая родственная связь уже существует');
        throw error;
      }
    },
    deleteRelationship(userId, id) {
      const rel = db.prepare('SELECT r.* FROM relationships r JOIN trees t ON t.id=r.tree_id WHERE r.id=? AND t.owner_id=?').get(id, userId);
      if (!rel) throw notFound('Связь');
      db.prepare('DELETE FROM relationships WHERE id=?').run(id); touchTree(rel.tree_id); return { id };
    },
    createEvent(userId, personId, data) {
      const person = getPerson(userId, personId); const fields = ['title','event_date','event_date_text','place','description'];
      const info = db.prepare(`INSERT INTO life_events (person_id, ${fields.join(',')}) VALUES (?, ${fields.map(() => '?').join(',')})`).run(personId, ...fields.map((key) => data[key] || ''));
      touchTree(person.tree_id); return db.prepare('SELECT * FROM life_events WHERE id=?').get(Number(info.lastInsertRowid));
    },
    updateEvent(userId, id, data) {
      const event = getEvent(userId, id); const fields = ['title','event_date','event_date_text','place','description'].filter((key) => data[key] !== undefined);
      if (fields.length) db.prepare(`UPDATE life_events SET ${fields.map((key) => `${key}=?`).join(', ')}, updated_at=CURRENT_TIMESTAMP WHERE id=?`).run(...fields.map((key) => data[key]), id);
      touchTree(getPerson(userId, event.person_id).tree_id);
      return db.prepare('SELECT * FROM life_events WHERE id=?').get(event.id);
    },
    deleteEvent(userId, id) { const event = getEvent(userId, id); const person = getPerson(userId, event.person_id); db.prepare('DELETE FROM life_events WHERE id=?').run(event.id); touchTree(person.tree_id); return { id }; },
    createMedia(userId, personId, media) {
      getPerson(userId, personId);
      const info = db.prepare(`INSERT INTO media_files (person_id, uploaded_by, filename, mime_type, caption, original_size, stored_size, compression, data)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(personId, userId, media.filename, media.mime_type, media.caption, media.original_size, media.stored_size, media.compression, media.data);
      return db.prepare('SELECT id, person_id, filename, mime_type, caption, original_size, stored_size, compression, created_at FROM media_files WHERE id=?').get(Number(info.lastInsertRowid));
    },
    getMedia(userId, id) {
      const media = db.prepare(`SELECT m.* FROM media_files m JOIN persons p ON p.id=m.person_id JOIN trees t ON t.id=p.tree_id WHERE m.id=? AND t.owner_id=?`).get(id, userId);
      if (!media) throw notFound('Медиафайл'); return media;
    },
    deleteMedia(userId, id) { const media = this.getMedia(userId, id); db.prepare('DELETE FROM media_files WHERE id=?').run(id); return { id: media.id }; }
  };
}
