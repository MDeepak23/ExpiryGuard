import { resolve, dirname } from 'node:path';
import { existsSync, readFileSync, writeFileSync, renameSync, mkdirSync } from 'node:fs';
import { apply, check, Problem } from './rules.js';

export async function storage({ uri, file, initial, dbName = 'expiryguard', storeId = 'store' }) {
  let client,
    collection,
    sessions,
    copy = initial;
  if (uri) {
    const { default: mongoose } = await import('mongoose');
    client = mongoose.createConnection(uri, { dbName, serverSelectionTimeoutMS: 5000 });
    try {
      await client.asPromise();
      const schema = new mongoose.Schema(
        { _id: String, rev: Number },
        { collection: 'stores', strict: false, versionKey: false, autoIndex: false }
      );
      collection = client.model('Store', schema);
      if (storeId === 'store') {
        sessions = client.db.collection('expiryguard_sessions');
        await sessions.createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 });
      }
      await collection.updateOne({ _id: storeId }, { $setOnInsert: initial }, { upsert: true });
    } catch (error) {
      await client.close();
      throw error;
    }
  } else if (file) {
    file = resolve(file);
    mkdirSync(dirname(file), { recursive: true });
    if (existsSync(file)) copy = JSON.parse(readFileSync(file, 'utf8'));
    else writeFileSync(file, JSON.stringify(copy), { flag: 'wx', mode: 0o600 });
  }
  const read = async () =>
    collection ? collection.findOne({ _id: storeId }, { _id: 0 }).lean() : structuredClone(copy);
  async function commit(rev, s) {
    const json = JSON.stringify(s);
    check(
      Buffer.byteLength(json) < 12 * 1024 * 1024,
      'Prototype capacity reached. Archive data before continuing.',
      507
    );
    if (collection) return (await collection.replaceOne({ _id: storeId, rev }, s)).matchedCount === 1;
    if (copy.rev !== rev) return false;
    if (file) {
      writeFileSync(file + '.tmp', json, { mode: 0o600 });
      renameSync(file + '.tmp', file);
    }
    copy = s;
    return true;
  }
  async function act(kind, payload, user, today) {
    for (let i = 0; i < 12; i++) {
      const s = await read(),
        rev = s.rev;
      const result = apply(s, kind, payload, user, today());
      if (result.replayed || (await commit(rev, s))) return result;
    }
    throw new Problem('Stock changed repeatedly. Reload and try again.', 409);
  }
  return {
    read,
    act,
    sessions,
    mode: collection ? 'MongoDB' : file ? 'File' : 'Memory',
    close: async () => client?.close(),
  };
}
