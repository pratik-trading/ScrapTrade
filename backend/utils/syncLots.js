// Keeps lot mappings in step with their bills.
// A lot entry stores its own weight / rate / amount. When a bill is edited and saved, every lot entry that
// points to it is updated:
//   • entry covered the WHOLE bill  → takes the bill's new weight, average rate and total (incl. GST)
//   • entry covered PART of the bill → keeps its weight; amount = new bill total × (entry weight / new bill weight)
const mongoose = require('mongoose');
const num = v => parseFloat(v) || 0;
const r2 = v => Math.round((v + Number.EPSILON) * 100) / 100;

function syncLotsPlugin(schema, { kind }) {           // kind: 'purchase' | 'sale'
  const list = kind === 'purchase' ? 'purchases' : 'sales';

  schema.pre('save', async function (next) {
    try {
      this.$locals.lotSyncOld = this.isNew ? null : await this.constructor.findById(this._id).select('weight').lean();
      next();
    } catch (e) { next(e); }
  });

  schema.post('save', async function (doc) {
    try {
      const old = doc.$locals && doc.$locals.lotSyncOld;
      if (!old) return;
      const lots = await mongoose.model('Lot').find({ [`${list}.${kind}`]: doc._id });
      for (const lot of lots) {
        let changed = false;
        lot[list].forEach(e => {
          if (String(e[kind]) !== String(doc._id)) return;
          const full = Math.abs(num(e.weight) - num(old.weight)) < 0.01;
          const w = full ? num(doc.weight) : num(e.weight);
          const amount = full ? num(doc.totalAmount) : (num(doc.weight) ? r2((num(doc.totalAmount) * w) / num(doc.weight)) : num(e.amount));
          const rate = full ? (num(doc.weight) ? r2(num(doc.taxableAmount) / num(doc.weight)) : num(e.rate)) : num(e.rate);
          if (e.weight !== w || e.amount !== amount || e.rate !== rate) { e.weight = w; e.amount = amount; e.rate = rate; changed = true; }
        });
        if (changed) await lot.save();
      }
    } catch (err) { console.error('Lot sync failed for', kind, doc._id, err.message); }   // never block saving the bill
  });
}
module.exports = { syncLotsPlugin };
