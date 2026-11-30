import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createDatabase, createRepository } from '../src/database.js';

test('пользователь, персона и медиа сохраняются при повторном открытии базы', () => {
  const dir = mkdtempSync(join(tmpdir(), 'family-tree-test-'));
  const path = join(dir, 'test.db');
  let db;
  try {
    db = createDatabase(path, { seed:false });
    const repo = createRepository(db);
    const user = repo.registerUser({ email:'persist@example.test', display_name:'Тест', password_hash:'hash', password_salt:'salt' });
    const person = repo.createPerson(user.id, { first_name:'Анна' });
    repo.createMedia(user.id, person.id, { filename:'test.txt', mime_type:'text/plain', caption:'Тест', original_size:4, stored_size:4, compression:'none', data:Buffer.from('test') });
    db.close();
    db = createDatabase(path, { seed:false });
    const restored = createRepository(db);
    assert.equal(restored.findUserByEmail('persist@example.test').id, user.id);
    assert.equal(restored.getPerson(user.id, person.id).media.length, 1);
    assert.equal(restored.getTreeGraph(user.id).persons.length, 1);
  } finally {
    db?.close();
    rmSync(dir, { recursive:true, force:true });
  }
});
