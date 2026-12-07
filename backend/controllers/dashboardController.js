const Purchase = require('../models/Purchase');
const Sale = require('../models/Sale');
const Lot = require('../models/Lot');
const { normalizeMaterialField } = require('../utils/materials');
const { entryNet } = require('../utils/lotMath');

const num = v => parseFloat(v) || 0;
const r2 = v => Math.round((v + Number.EPSILON) * 100) / 100;

exports.getDashboard = async (req, res) => {
  const { financialYear } = req.query;
  const userId = req.user._id;

  const pQuery = { createdBy: userId, ...(financialYear && { financialYear }) };
  const sQuery = { createdBy: userId, ...(financialYear && { financialYear }) };
  const lQuery = { createdBy: userId, ...(financialYear && { financialYear }) };

  const [purchases, sales, lots] = await Promise.all([
    Purchase.find(pQuery).populate('party', 'name'),
    Sale.find(sQuery).populate('party', 'name'),
    Lot.find(lQuery)
      .populate('purchases.purchase', 'taxableAmount otherCharges totalAmount')
      .populate('sales.sale', 'taxableAmount totalAmount'),
  ]);

  const sum = (rows, k) => rows.reduce((s, r) => s + num(r[k]), 0);

  // ── Totals including GST (what you pay / receive) ──
  const totalPurchases = sum(purchases, 'totalAmount');
  const totalSales = sum(sales, 'totalAmount');
  const totalPurchasePaid = sum(purchases, 'paidAmount');
  const totalSalePaid = sum(sales, 'paidAmount');
  const totalPayables = totalPurchases - totalPurchasePaid;
  const totalReceivables = totalSales - totalSalePaid;

  // ── Profit, GST and TCS ──
  //   Net profit  = sales without GST − purchases without GST − freight / other purchase charges
  //   GST payable = GST collected on sales − GST paid on purchases (negative = credit)
  //   TCS paid    = tax collected at source on purchases (not an expense, adjusted against income tax)
  const salesTaxable = sum(sales, 'taxableAmount');
  const purchaseTaxable = sum(purchases, 'taxableAmount');
  const outputGst = sum(sales, 'totalGstAmount');
  const inputGst = sum(purchases, 'totalGstAmount');
  const tcsPaid = sum(purchases, 'tcsAmount');
  const otherCharges = sum(purchases, 'otherCharges');

  const netProfit = r2(salesTaxable - purchaseTaxable - otherCharges);
  const gstPayable = r2(outputGst - inputGst);
  const marginInclTaxes = r2(totalSales - totalPurchases);
  // Identity:  margin incl. taxes = net profit + GST payable − TCS paid + round-off
  // Round-off (and any tiny stored-value differences) is whatever is left, so the lines always add up.
  const roundOffNet = r2(marginInclTaxes - netProfit - gstPayable + tcsPaid);

  // ── Realized profit from lots (only what is mapped to lots) ──
  const lotNetProfit = r2(lots.reduce((s, l) =>
    s + l.sales.reduce((a, e) => a + entryNet(e, 'sale'), 0) - l.purchases.reduce((a, e) => a + entryNet(e, 'purchase'), 0), 0));

  // Monthly data
  const months = ['Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec', 'Jan', 'Feb', 'Mar'];
  const monthlyData = months.map((month, i) => {
    const monthIndex = (i + 3) % 12;
    const pTotal = purchases.filter(p => new Date(p.billDate).getMonth() === monthIndex).reduce((s, p) => s + p.totalAmount, 0);
    const sTotal = sales.filter(s => new Date(s.billDate).getMonth() === monthIndex).reduce((sum, s) => sum + s.totalAmount, 0);
    return { month, purchases: pTotal, sales: sTotal };
  });

  // ── Material-wise (before GST), by line item with cleaned-up names, so "MS Scrap" and "M. S. Scrap" are one bar ──
  const materialMap = {};
  const addLines = (bill, key) => {
    const lines = Array.isArray(bill.lineItems) && bill.lineItems.length ? bill.lineItems : [bill];
    lines.forEach(l => {
      const name = normalizeMaterialField(l.materialType || bill.materialType) || 'Unspecified';
      const value = num(l.taxableAmount) || (l === bill ? 0 : num(l.weight) * num(l.ratePerKg));
      if (!materialMap[name]) materialMap[name] = { sales: 0, purchases: 0 };
      materialMap[name][key] += value;
    });
  };
  sales.forEach(s => addLines(s, 'sales'));
  purchases.forEach(p => addLines(p, 'purchases'));
  const materialWise = Object.entries(materialMap)
    .map(([material, d]) => ({ material, sales: r2(d.sales), purchases: r2(d.purchases), profit: r2(d.sales - d.purchases) }))
    .sort((a, b) => Math.abs(b.profit) - Math.abs(a.profit));
  // freight / other purchase charges are a cost too — show them so the bars add up to the Net Profit box
  if (otherCharges > 0) materialWise.push({ material: 'Freight / other charges', sales: 0, purchases: r2(otherCharges), profit: -r2(otherCharges) });

  // Top 5 parties by transaction
  const partyMap = {};
  [...purchases, ...sales].forEach(t => {
    const pid = t.party?._id?.toString();
    const pname = t.party?.name;
    if (!pid) return;
    if (!partyMap[pid]) partyMap[pid] = { name: pname, total: 0 };
    partyMap[pid].total += t.totalAmount;
  });
  const top5Parties = Object.values(partyMap).sort((a, b) => b.total - a.total).slice(0, 5);

  // Status counts
  const purchaseStatus = { Paid: 0, Partial: 0, Pending: 0, Overdue: 0 };
  purchases.forEach(p => { const s = p.isOverdue ? 'Overdue' : p.paymentStatus; purchaseStatus[s] = (purchaseStatus[s] || 0) + 1; });
  const saleStatus = { Paid: 0, Partial: 0, Pending: 0, Overdue: 0 };
  sales.forEach(s => { const st = s.isOverdue ? 'Overdue' : s.paymentStatus; saleStatus[st] = (saleStatus[st] || 0) + 1; });

  res.json({
    success: true,
    data: {
      totalPurchases, totalSales, totalPayables, totalReceivables,
      purchaseCount: purchases.length, saleCount: sales.length,

      salesTaxable: r2(salesTaxable), purchaseTaxable: r2(purchaseTaxable), otherCharges: r2(otherCharges),
      outputGst: r2(outputGst), inputGst: r2(inputGst), gstPayable,
      tcsPaid: r2(tcsPaid), netProfit, marginInclTaxes, roundOffNet,
      profit: netProfit,                                   // kept so older code reading `profit` still works
      lotNetProfit, lotCount: lots.length,

      monthlyData, materialWise, top5Parties, purchaseStatus, saleStatus,
    },
  });
};
