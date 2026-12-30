// One-time: create a "backfill" Payment for every member that has no payment record yet,
// using their current amountPaid and dated at their startDate (the best record we have of
// past payments; earlier renewals were overwritten and cannot be recovered).
//
//   node scripts/revenue/backfill-payments.js            # do it
//   node scripts/revenue/backfill-payments.js --dry-run  # only report
//
// Safe to re-run: members that already have any payment are skipped.
const { MongoClient } = require('mongodb');

(async () => {
  const dry = process.argv.includes('--dry-run');
  const c = await MongoClient.connect(process.env.MONGODB_URI, { serverMonitoringMode: 'poll', socketTimeoutMS: 120000 });
  const db = c.db();
  const members = await db.collection('members')
    .find({}, { projection: { name: 1, amountPaid: 1, startDate: 1, createdAt: 1, membershipType: 1 } }).toArray();
  const have = new Set((await db.collection('payments').distinct('member')).map(String));
  const now = new Date();
  const docs = members
    .filter((m) => !have.has(String(m._id)) && typeof m.amountPaid === 'number' && m.amountPaid > 0)
    .map((m) => ({
      member: m._id,
      memberName: m.name || 'Unknown',
      amount: m.amountPaid,
      type: 'backfill',
      paidAt: m.startDate || m.createdAt || now,
      membershipType: m.membershipType,
      createdAt: now,
      updatedAt: now,
    }));
  const total = docs.reduce((a, d) => a + d.amount, 0);
  console.log(`members: ${members.length}, already have payments: ${have.size}, to backfill: ${docs.length} (₹${total})`);
  if (!dry && docs.length) {
    const r = await db.collection('payments').insertMany(docs);
    console.log(`inserted ${r.insertedCount} backfill payments`);
  }
  await c.close();
})().catch((e) => { console.error('ERR', e.message); process.exit(1); });
