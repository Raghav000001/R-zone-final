// Convert base64 photos stored in MongoDB into Cloudinary images and save the URLs instead.
//
//   node migrate-photos.js --limit 3     # test on 3 records per collection
//   node migrate-photos.js               # everything
//
// Safe to re-run: only fields that still start with "data:" are touched, each update is
// conditional on the field still being base64, and Cloudinary public_ids are deterministic
// (<collection>/<docId>_<field>) so a re-run overwrites instead of duplicating.
const { MongoClient } = require('mongodb');
const cloudinary = require('cloudinary').v2;

cloudinary.config({
  cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
  api_key: process.env.CLOUDINARY_API_KEY,
  api_secret: process.env.CLOUDINARY_API_SECRET,
});

const JOBS = [
  { collection: 'trainers', fields: ['photo'], folder: 'rzone/trainers' },
  { collection: 'members', fields: ['photo', 'photoFront', 'photoBack'], folder: 'rzone/members' },
];
const limitArg = process.argv.indexOf('--limit');
const LIMIT = limitArg > 0 ? Number(process.argv[limitArg + 1]) : Infinity;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const mongoOpts = { socketTimeoutMS: 120000, serverSelectionTimeoutMS: 60000, serverMonitoringMode: 'poll', heartbeatFrequencyMS: 30000 };

async function retry(fn, label, tries = 6) {
  for (let i = 1; ; i++) {
    try { return await fn(); } catch (e) {
      const msg = (e && (e.message || (e.error && e.error.message))) || JSON.stringify(e);
      if (i >= tries) throw new Error(`${label}: ${msg}`);
      console.error(`  retry ${i}/${tries - 1} ${label}: ${msg}`);
      await sleep(3000 * i);
    }
  }
}

async function connect() {
  return retry(() => MongoClient.connect(process.env.MONGODB_URI, mongoOpts), 'mongo connect');
}

(async () => {
  let client = await connect();
  const summary = {};
  for (const job of JOBS) {
    let done = 0, failed = 0, lastId = null;
    const anyBase64 = { $or: job.fields.map((f) => ({ [f]: { $regex: '^data:' } })) };
    for (;;) {
      if (done >= LIMIT) break;
      let batch;
      try {
        const q = lastId ? { $and: [anyBase64, { _id: { $gt: lastId } }] } : anyBase64;
        batch = await client.db().collection(job.collection)
          .find(q, { projection: Object.fromEntries(job.fields.map((f) => [f, 1])) })
          .sort({ _id: 1 }).limit(5).toArray();
      } catch (e) {
        console.error(`  mongo read failed (${e.message}), reconnecting`);
        try { await client.close(true); } catch {}
        await sleep(5000); client = await connect(); continue;
      }
      if (!batch.length) break;
      for (const doc of batch) {
        if (done >= LIMIT) break;
        lastId = doc._id;
        for (const field of job.fields) {
          const value = doc[field];
          if (typeof value !== 'string' || !value.startsWith('data:')) continue;
          try {
            const up = await retry(() => cloudinary.uploader.upload(value, {
              public_id: `${job.folder}/${doc._id}_${field}`, overwrite: true, resource_type: 'image', timeout: 120000,
            }), `${job.collection} ${doc._id} ${field}`);
            const res = await retry(async () => {
              try {
                return await client.db().collection(job.collection).updateOne(
                  { _id: doc._id, [field]: value }, { $set: { [field]: up.secure_url } });
              } catch (e) {
                try { await client.close(true); } catch {}
                client = await connect(); throw e;
              }
            }, `update ${doc._id} ${field}`);
            console.log(`${job.collection} ${doc._id} ${field}: ${(value.length / 1024).toFixed(0)} KB -> ${up.secure_url}${res.modifiedCount ? '' : ' (record changed meanwhile, not updated)'}`);
          } catch (e) {
            failed++; console.error(`FAILED ${job.collection} ${doc._id} ${field}: ${e.message}`);
          }
        }
        done++;
      }
    }
    summary[job.collection] = { recordsProcessed: done, failedFields: failed };
  }
  const remaining = {};
  for (const job of JOBS) {
    remaining[job.collection] = await retry(() => client.db().collection(job.collection)
      .countDocuments({ $or: job.fields.map((f) => ({ [f]: { $regex: '^data:' } })) }), 'count');
  }
  console.log('SUMMARY', JSON.stringify(summary), 'records still containing base64:', JSON.stringify(remaining));
  await client.close();
})().catch((e) => { console.error('ERR', e.message); process.exit(1); });
