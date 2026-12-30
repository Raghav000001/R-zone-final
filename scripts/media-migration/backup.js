// Resumable full backup of members + trainers (Extended JSON lines), paging by _id with reconnects.
const { MongoClient } = require('mongodb');
const { EJSON } = require('bson');
const fs = require('fs'); const path = require('path');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const opts = { socketTimeoutMS: 120000, serverSelectionTimeoutMS: 60000, serverMonitoringMode: 'poll', heartbeatFrequencyMS: 30000 };

async function backupCollection(name, out) {
  const file = path.join(out, `${name}.jsonl`);
  const ids = new Set(); let lastId = null;
  if (fs.existsSync(file)) for (const line of fs.readFileSync(file, 'utf8').split('\n')) {
    if (!line.trim()) continue; const d = EJSON.parse(line); ids.add(String(d._id)); if (!lastId || String(d._id) > String(lastId)) lastId = d._id;
  }
  let total = null;
  for (let attempt = 1; attempt <= 30; attempt++) {
    let c;
    try {
      c = await MongoClient.connect(process.env.MONGODB_URI, opts);
      const col = c.db().collection(name);
      if (total === null) total = await col.countDocuments();
      for (;;) {
        const q = lastId ? { _id: { $gt: lastId } } : {};
        const batch = await col.find(q).sort({ _id: 1 }).limit(10).toArray();
        if (!batch.length) break;
        fs.appendFileSync(file, batch.map((d) => EJSON.stringify(d, { relaxed: false })).join('\n') + '\n');
        batch.forEach((d) => ids.add(String(d._id))); lastId = batch[batch.length - 1]._id;
        process.stderr.write(`\r${name}: ${ids.size}/${total}`);
      }
      await c.close();
      console.error(`\n${name}: done, ${ids.size}/${total} docs`);
      if (ids.size !== total) throw new Error(`count mismatch ${ids.size} != ${total}`);
      return;
    } catch (e) {
      console.error(`\n${name}: attempt ${attempt} failed (${e.message}), resuming...`);
      try { await c?.close(true); } catch {}
      await sleep(5000);
    }
  }
  throw new Error(`${name}: gave up`);
}

(async () => {
  const out = process.argv[2]; fs.mkdirSync(out, { recursive: true });
  for (const n of ['trainers', 'members']) await backupCollection(n, out);
  console.log('BACKUP OK');
})().catch((e) => { console.error('ERR', e.message); process.exit(1); });
