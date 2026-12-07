// One-time cleanup of material names in existing Purchases, Sales and Lots.
//   node scripts/normalizeMaterials.js            -> DRY RUN: only prints what would change
//   node scripts/normalizeMaterials.js --apply    -> writes the changes
// Needs MONGO_URI (or MONGODB_URI) in .env — use the same variable name your config/db.js uses.
require('dotenv').config();
const mongoose = require('mongoose');
const Purchase = require('../models/Purchase');
const Sale = require('../models/Sale');
const Lot = require('../models/Lot');
const { normalizeMaterial, normalizeMaterialField, unknownParts } = require('../utils/materials');

const APPLY = process.argv.includes('--apply');

(async () => {
  await mongoose.connect(process.env.MONGO_URI || process.env.MONGODB_URI);
  const changes = {};      // "old → new" : count
  const unknown = {};      // names that match no official material (left untouched)
  let docsToUpdate = 0;

  for (const [label, Model] of [['Purchase', Purchase], ['Sale', Sale], ['Lot', Lot]]) {
    const docs = await Model.find({});
    for (const d of docs) {
      const $set = {};
      const check = (path, value) => {
        if (!value) return;
        const next = path === 'materialType' ? normalizeMaterialField(value) : normalizeMaterial(value);
        unknownParts(value).forEach(u => { unknown[u] = (unknown[u] || 0) + 1; });
        if (next !== value) { $set[path] = next; const k = `${value}  →  ${next}`; changes[k] = (changes[k] || 0) + 1; }
      };
      check('materialType', d.materialType);
      (d.lineItems || []).forEach((li, i) => check(`lineItems.${i}.materialType`, li.materialType));
      if (Object.keys($set).length) {
        docsToUpdate++;
        if (APPLY) await Model.updateOne({ _id: d._id }, { $set }, { timestamps: false });
      }
    }
    console.log(`${label}: checked ${docs.length}`);
  }

  console.log('\nChanges' + (APPLY ? ' applied:' : ' that WOULD be made (dry run):'));
  Object.entries(changes).forEach(([k, n]) => console.log(`  ${k}   x${n}`));
  if (!Object.keys(changes).length) console.log('  none — all names already match');
  console.log(`\nDocuments ${APPLY ? 'updated' : 'to update'}: ${docsToUpdate}`);
  const unk = Object.entries(unknown);
  if (unk.length) { console.log('\nNames not in the official list (left as they are — check these):'); unk.forEach(([k, n]) => console.log(`  "${k}"   x${n}`)); }
  if (!APPLY) console.log('\nRun again with --apply to save these changes.');
  await mongoose.disconnect();
})().catch(e => { console.error(e); process.exit(1); });
