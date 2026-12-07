const mongoose = require('mongoose');
const { materialsPlugin } = require('../utils/materials');
const { entryNet } = require('../utils/lotMath');

const lotSchema = new mongoose.Schema({
  lotNumber: { type: String, required: true, trim: true },
  materialType: { type: String, required: true, trim: true },
  financialYear: { type: String, required: true },
  description: { type: String, default: '' },

  // Linked purchases (incoming bills)
  purchases: [
    {
      purchase: { type: mongoose.Schema.Types.ObjectId, ref: 'Purchase', required: true },
      weight: { type: Number, required: true }, // weight taken from this purchase for this lot
      rate: { type: Number, required: true },
      amount: { type: Number, required: true },
    }
  ],

  // Linked sales (outgoing bills)
  sales: [
    {
      sale: { type: mongoose.Schema.Types.ObjectId, ref: 'Sale', required: true },
      weight: { type: Number, required: true },
      rate: { type: Number, required: true },
      amount: { type: Number, required: true },
    }
  ],

  createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
}, { timestamps: true });

const r2 = v => Math.round((v + Number.EPSILON) * 100) / 100;

// ── Amounts as mapped (including GST) ──
lotSchema.virtual('totalPurchaseCost').get(function () {
  return this.purchases.reduce((s, p) => s + p.amount, 0);
});
lotSchema.virtual('totalPurchaseWeight').get(function () {
  return this.purchases.reduce((s, p) => s + p.weight, 0);
});
lotSchema.virtual('totalSaleRevenue').get(function () {
  return this.sales.reduce((s, s2) => s + s2.amount, 0);
});
lotSchema.virtual('totalSaleWeight').get(function () {
  return this.sales.reduce((s, s2) => s + s2.weight, 0);
});

// Margin including GST = sale amount − purchase amount (both including GST).
// Kept under the old name `profit` too, so existing code (dashboard etc.) keeps working.
lotSchema.virtual('marginInclGst').get(function () {
  return this.totalSaleRevenue - this.totalPurchaseCost;
});
lotSchema.virtual('profit').get(function () {
  return this.marginInclGst;
});

// ── Before-GST values (see utils/lotMath.js) ──
lotSchema.virtual('totalPurchaseNet').get(function () {
  return r2(this.purchases.reduce((s, p) => s + entryNet(p, 'purchase'), 0));
});
lotSchema.virtual('totalSaleNet').get(function () {
  return r2(this.sales.reduce((s, x) => s + entryNet(x, 'sale'), 0));
});
// Net profit = revenue without GST − buying price without GST (incl. freight)
lotSchema.virtual('netProfit').get(function () {
  return r2(this.totalSaleNet - this.totalPurchaseNet);
});
lotSchema.virtual('netProfitPercent').get(function () {
  if (!this.totalPurchaseNet) return 0;
  return ((this.netProfit / this.totalPurchaseNet) * 100).toFixed(2);
});

// (old, still available) margin % on the GST-inclusive figures
lotSchema.virtual('profitPercent').get(function () {
  if (!this.totalPurchaseCost) return 0;
  return ((this.profit / this.totalPurchaseCost) * 100).toFixed(2);
});

lotSchema.virtual('weightDifference').get(function () {
  return this.totalSaleWeight - this.totalPurchaseWeight;
});

lotSchema.virtual('status').get(function () {
  const pW = this.totalPurchaseWeight;
  const sW = this.totalSaleWeight;
  if (sW === 0) return 'Unsold';
  if (sW < pW) return 'Partial';
  return 'Fully Sold';
});

lotSchema.plugin(materialsPlugin);
lotSchema.set('toJSON', { virtuals: true });
lotSchema.set('toObject', { virtuals: true });

module.exports = mongoose.model('Lot', lotSchema);
