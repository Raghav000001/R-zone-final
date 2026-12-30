// Read-only: measure base64 photos server-side without downloading them
const { MongoClient } = require('mongodb');
(async () => {
  const c = await MongoClient.connect(process.env.MONGODB_URI, { socketTimeoutMS: 600000 });
  const db = c.db();
  const names = (await db.listCollections().toArray()).map((x) => x.name);
  console.log('collections:', names.join(', '));
  for (const name of names) {
    const col = db.collection(name);
    const sample = await col.find({}, { projection: { _id: 1 } }).limit(1).toArray();
    if (!sample.length) continue;
    // find string fields starting with data: at top level
    const r = await col.aggregate([
      { $project: { kv: { $objectToArray: '$$ROOT' } } }, { $unwind: '$kv' },
      { $match: { 'kv.v': { $type: 'string', $regex: /^data:/ } } },
      { $group: { _id: '$kv.k', n: { $sum: 1 }, bytes: { $sum: { $strLenBytes: '$kv.v' } } } },
    ], { allowDiskUse: true, maxTimeMS: 300000 }).toArray();
    const stats = await db.command({ collStats: name }).catch(() => ({}));
    console.log(`${name}: ${await col.estimatedDocumentCount()} docs, ${((stats.size||0)/1e6).toFixed(1)} MB`, r.map((x) => `${x._id}: ${x.n} base64 (${(x.bytes/1e6).toFixed(1)} MB)`).join('; '));
  }
  await c.close();
})().catch((e) => { console.error('ERR', e.message); process.exit(1); });
