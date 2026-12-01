#!/usr/bin/env node
/**
 * Seed the preview database from the live one, on the pod.
 *
 * A preview slot inherits the active slot's `.env`, so without this it would
 * write to production collections - real conversations, real lucky-draw state.
 * Copies every collection server-side with `$out` (no document round-trip
 * through this process) and recreates the indexes, then exits non-zero if any
 * collection failed so the deploy aborts instead of serving a half-seeded DB.
 *
 * usage: NODE_PATH=<active slot>/node_modules node pod-seed-preview-db.js <srcDb> <dstDb>
 */
'use strict';

const MONGO_URI = process.env.PREVIEW_MONGO_URI || 'mongodb://127.0.0.1:27017';

async function main() {
  const [, , srcDb, dstDb] = process.argv;
  if (!srcDb || !dstDb) {
    console.error('[seed] usage: pod-seed-preview-db.js <srcDb> <dstDb>');
    process.exit(2);
  }
  if (srcDb === dstDb) {
    console.error('[seed] refusing to seed a database onto itself');
    process.exit(2);
  }

  const { MongoClient } = require('mongodb');
  const client = new MongoClient(MONGO_URI, { serverSelectionTimeoutMS: 10000 });
  await client.connect();

  const src = client.db(srcDb);
  const dst = client.db(dstDb);
  const collections = await src.listCollections({}, { nameOnly: false }).toArray();

  const failures = [];
  let copied = 0;

  for (const info of collections) {
    const name = info.name;
    if (info.type !== 'collection' || name.startsWith('system.')) {
      continue;
    }
    try {
      await dst
        .collection(name)
        .drop()
        .catch(() => {});
      await src
        .collection(name)
        .aggregate([{ $out: { db: dstDb, coll: name } }])
        .toArray();

      const indexes = await src
        .collection(name)
        .indexes()
        .catch(() => []);
      for (const index of indexes) {
        if (index.name === '_id_') {
          continue;
        }
        const { key, name: indexName, v: _v, ns: _ns, ...options } = index;
        await dst.collection(name).createIndex(key, { ...options, name: indexName });
      }
      copied++;
      console.log(`[seed] ${name}`);
    } catch (error) {
      failures.push(`${name}: ${error.message}`);
      console.error(`[seed] FAILED ${name}: ${error.message}`);
    }
  }

  const counts = await dst.listCollections({}, { nameOnly: true }).toArray();
  console.log(`[seed] ${srcDb} -> ${dstDb}: ${copied} collections, ${counts.length} present`);
  await client.close();

  if (failures.length > 0) {
    console.error(`[seed] ${failures.length} collection(s) failed`);
    process.exit(1);
  }
}

main().catch((error) => {
  console.error(`[seed] fatal: ${error.message}`);
  process.exit(1);
});
