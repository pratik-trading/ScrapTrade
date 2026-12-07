// Finds lot entries whose mapped amount does not look like "bill total (incl. GST) × mapped weight / bill weight".
// Typical cause: the amount was auto-recalculated as weight × rate (before GST) when weight/rate was edited.
//   node scripts/auditLotAmounts.js            -> DRY RUN: lists suspicious entries only
//   node scripts/auditLotAmounts.js --apply    -> sets each listed entry's amount to the expected GST-inclusive value
require('dotenv').config();
const mongoose = require('mongoose');
const Lot = require('../models/Lot');
require('../models/Purchase'); require('../models/Sale');

const APPLY = process.argv.includes('--apply');
const num = v => parseFloat(v) || 0;
const r2 = v => Math.round((v + Number.EPSILON) * 100) / 100;

(async () => {
  await mongoose.connect(process.env.MONGO_URI || process.env.MONGODB_URI);
  const lots = await Lot.find({})
    .populate('purchases.purchase', 'billNumber weight totalAmount')
    .populate('sales.sale', 'billNumber weight totalAmount');
  let flagged = 0, fixed = 0;
  for (const lot of lots) {
    let dirty = false;
    for (const [kind, list] of [['purchase', lot.purchases], ['sale', lot.sales]]) {
      for (const e of list) {
        const bill = e[kind];
        if (!bill || !num(bill.weight) || !num(bill.totalAmount)) continue;
        const expected = r2((num(bill.totalAmount) * num(e.weight)) / num(bill.weight));
        const diff = r2(num(e.amount) - expected);
        if (Math.abs(diff) > Math.max(1, expected * 0.005)) {
          flagged++;
          const hint = Math.abs(num(e.amount) - num(e.weight) * num(e.rate)) < 1 ? 'looks like weight × rate (before GST)' : 'differs from bill share';
          console.log(`${lot.lotNumber}  ${kind} ${bill.billNumber}  weight ${e.weight}  mapped ${e.amount}  expected ${expected}  diff ${diff}  (${hint})`);
          if (APPLY) { e.amount = expected; dirty = true; fixed++; }
        }
      }
    }
    if (APPLY && dirty) {
      await Lot.updateOne({ _id: lot._id }, { $set: {
        purchases: lot.purchases.map(p => ({ _id: p._id, purchase: p.purchase._id || p.purchase, weight: p.weight, rate: p.rate, amount: p.amount })),
        sales: lot.sales.map(s => ({ _id: s._id, sale: s.sale._id || s.sale, weight: s.weight, rate: s.rate, amount: s.amount })),
      } }, { timestamps: false });
    }
  }
  console.log(`\n${flagged} suspicious entries${APPLY ? `, ${fixed} corrected` : ' (dry run — nothing changed). Run with --apply to correct them.'}`);
  await mongoose.disconnect();
})().catch(e => { console.error(e); process.exit(1); });
