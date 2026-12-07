const Purchase = require('../models/Purchase');
const Sale = require('../models/Sale');
const Lot = require('../models/Lot');
const { entryNet } = require('../utils/lotMath');
const { normalizeMaterial } = require('../utils/materials');
const toCSV = (headers, rows) => {
  const headerLine = headers.join(',');
  const rowLines = rows.map(row => headers.map(h => {
    const val = row[h] !== undefined ? row[h] : '';
    return typeof val === 'string' && val.includes(',') ? `"${val}"` : val;
  }).join(','));
  return [headerLine, ...rowLines].join('\n');
};

exports.exportPurchases = async (req, res) => {
  const { financialYear, startDate, endDate } = req.query;
  const query = { createdBy: req.user._id };
  if (financialYear) query.financialYear = financialYear;
  if (startDate || endDate) {
    query.billDate = {};
    if (startDate) query.billDate.$gte = new Date(startDate);
    if (endDate) query.billDate.$lte = new Date(endDate);
  }
  const purchases = await Purchase.find(query).populate('party', 'name mobile gstNumber').sort({ billDate: -1 });

  const rows = purchases.map(p => ({
    'Bill Number': p.billNumber,
    'Party Name': p.party?.name || '',
    'Party Mobile': p.party?.mobile || '',
    'GST Number': p.party?.gstNumber || '',
    'Material Type': p.materialType,
    'Weight': p.weight,
    'Weight Unit': p.weightUnit,
    'Rate Per Kg': p.ratePerKg,
    'Total Amount': p.totalAmount,
    'Paid Amount': p.paidAmount,
    'Pending Amount': p.pendingAmount,
    'Status': p.isOverdue ? 'Overdue' : p.paymentStatus,
    'Bill Date': new Date(p.billDate).toLocaleDateString('en-IN'),
    'Due Date': p.dueDate ? new Date(p.dueDate).toLocaleDateString('en-IN') : '',
    'Financial Year': p.financialYear,
    'Notes': p.notes,
  }));

  const headers = Object.keys(rows[0] || {});
  const csv = toCSV(headers, rows);

  res.setHeader('Content-Type', 'text/csv');
  res.setHeader('Content-Disposition', `attachment; filename=purchases-${financialYear || 'all'}.csv`);
  res.send(csv);
};

exports.exportSales = async (req, res) => {
  const { financialYear, startDate, endDate } = req.query;
  const query = { createdBy: req.user._id };
  if (financialYear) query.financialYear = financialYear;
  if (startDate || endDate) {
    query.billDate = {};
    if (startDate) query.billDate.$gte = new Date(startDate);
    if (endDate) query.billDate.$lte = new Date(endDate);
  }
  const sales = await Sale.find(query).populate('party', 'name mobile gstNumber').sort({ billDate: -1 });

  const rows = sales.map(s => ({
    'Bill Number': s.billNumber,
    'Party Name': s.party?.name || '',
    'Party Mobile': s.party?.mobile || '',
    'GST Number': s.party?.gstNumber || '',
    'Material Type': s.materialType,
    'Weight': s.weight,
    'Weight Unit': s.weightUnit,
    'Rate Per Kg': s.ratePerKg,
    'Total Amount': s.totalAmount,
    'Paid Amount': s.paidAmount,
    'Pending Amount': s.pendingAmount,
    'Status': s.isOverdue ? 'Overdue' : s.paymentStatus,
    'Bill Date': new Date(s.billDate).toLocaleDateString('en-IN'),
    'Due Date': s.dueDate ? new Date(s.dueDate).toLocaleDateString('en-IN') : '',
    'Financial Year': s.financialYear,
    'Notes': s.notes,
  }));

  const headers = Object.keys(rows[0] || {});
  const csv = toCSV(headers, rows);

  res.setHeader('Content-Type', 'text/csv');
  res.setHeader('Content-Disposition', `attachment; filename=sales-${financialYear || 'all'}.csv`);
  res.send(csv);
};

// ───────── Party-wise trade report ─────────
const num = v => parseFloat(v) || 0;
const r2 = v => Math.round((v + Number.EPSILON) * 100) / 100;

// Indian FY quarters: Q1 Apr-Jun, Q2 Jul-Sep, Q3 Oct-Dec, Q4 Jan-Mar (next calendar year)
const quarterRange = (financialYear, quarter) => {
  const y = parseInt(String(financialYear).slice(0, 4), 10); // "2025-2026" -> 2025
  if (!y) return null;
  const q = {
    Q1: [new Date(y, 3, 1), new Date(y, 5, 30, 23, 59, 59, 999)],
    Q2: [new Date(y, 6, 1), new Date(y, 8, 30, 23, 59, 59, 999)],
    Q3: [new Date(y, 9, 1), new Date(y, 11, 31, 23, 59, 59, 999)],
    Q4: [new Date(y + 1, 0, 1), new Date(y + 1, 2, 31, 23, 59, 59, 999)],
  }[quarter];
  return q ? { from: q[0], to: q[1] } : null;
};

// GET /api/reports/party-trades?party=ID&type=purchase|sale
//     &financialYear=2025-2026 [&quarter=Q1..Q4]  OR  &startDate=YYYY-MM-DD&endDate=YYYY-MM-DD
// Response: bills[] — one entry per invoice, each with its material lines[]
exports.getPartyTrades = async (req, res) => {
  const { party, type = 'purchase', financialYear, quarter, startDate, endDate } = req.query;
  const includePaymentStatus = req.query.includePaymentStatus === 'true';   // ← add this line
  if (!party) return res.status(400).json({ success: false, message: 'Party is required.' });

  const Model = type === 'sale' ? Sale : Purchase;
  const query = { createdBy: req.user._id, party };

  if (startDate || endDate) {
    // custom range wins over FY / quarter
    query.billDate = {};
    if (startDate) query.billDate.$gte = new Date(startDate);
    if (endDate) { const e = new Date(endDate); e.setHours(23, 59, 59, 999); query.billDate.$lte = e; }
  } else if (financialYear) {
    query.financialYear = financialYear;
    if (quarter) {
      const range = quarterRange(financialYear, quarter);
      if (!range) return res.status(400).json({ success: false, message: 'Invalid quarter / financial year.' });
      query.billDate = { $gte: range.from, $lte: range.to };
    }
  }

  const docs = await Model.find(query)
    .populate('party', 'name mobile gstNumber')
    .sort({ billDate: 1, createdAt: 1 });

  const bills = docs.map(b => {
    const taxable = num(b.taxableAmount);
    const gst = num(b.totalGstAmount);
    const total = num(b.totalAmount);
    // multi-material bills use lineItems; older/simple bills use the bill's own fields
    const source = Array.isArray(b.lineItems) && b.lineItems.length ? b.lineItems : [b];
    const lines = source.map(it => {
      const weight = num(it.weight);
      const rate = num(it.ratePerKg);
      return {
        material: normalizeMaterial(it.materialType || b.materialType || ''),
        weight,
        unit: it.weightUnit || b.weightUnit || 'kg',
        rate,
        amount: r2(num(it.taxableAmount) || weight * rate),
      };
    });
    const bill = {
      id: b._id,
      billDate: b.billDate,
      billNumber: b.billNumber,
      lines,
      amount: r2(lines.reduce((s, l) => s + l.amount, 0)),
      gst,
      other: r2(total - taxable - gst),   // TCS / other charges / round-off
      total,
    };

    if (includePaymentStatus) {
      const paid = r2(num(b.paidAmount));
      bill.paidAmount = paid;
      bill.pendingAmount = r2(Math.max(total - paid, 0));
      bill.paymentStatus = b.isOverdue ? 'Overdue' : b.paymentStatus; // Paid | Partial | Pending | Overdue
      bill.isPaid = paid >= total;
      bill.dueDate = b.dueDate || null;
    }
    return bill;
  });

  const sum = k => r2(bills.reduce((s, b) => s + b[k], 0));
  const weightByUnit = {};
  bills.forEach(b => b.lines.forEach(l => { weightByUnit[l.unit] = r2((weightByUnit[l.unit] || 0) + l.weight); }));

  const summary = { amount: sum('amount'), gst: sum('gst'), other: sum('other'), total: sum('total'), weightByUnit };
  if (includePaymentStatus) {
    summary.paid = sum('paidAmount');
    summary.pending = sum('pendingAmount');
    summary.paidBills = bills.filter(b => b.isPaid).length;
    summary.unpaidBills = bills.filter(b => !b.isPaid).length;
  }

    res.json({
    success: true,
    type,
    party: docs[0]?.party || null,
    count: bills.length,
    bills,
    summary,
  });
};


// GET /api/reports/lots
//   ?financialYear=2025-2026                 → lots whose financial year matches (same as the Lots page)
//   ?financialYear=2025-2026&quarter=Q1      → only bills dated inside that quarter
//   ?startDate=YYYY-MM-DD&endDate=YYYY-MM-DD → only bills dated inside that range (also used for current / previous month)
// Weights, rates and amounts are the values mapped in each lot, so totals match the Lots page.
exports.getLotReport = async (req, res) => {
  const { financialYear, quarter, startDate, endDate } = req.query;

  const query = { createdBy: req.user._id };
  let from = null, to = null;
  if (startDate || endDate) {
    if (startDate) from = new Date(startDate);
    if (endDate) { to = new Date(endDate); to.setHours(23, 59, 59, 999); }
  } else if (financialYear) {
    if (quarter) {
      const r = quarterRange(financialYear, quarter);
      if (!r) return res.status(400).json({ success: false, message: 'Invalid quarter / financial year.' });
      from = r.from; to = r.to;
    } else {
      query.financialYear = financialYear;
    }
  }
  const inRange = d => (!from || d >= from) && (!to || d <= to);

  const docs = await Lot.find(query)
    .populate({ path: 'purchases.purchase', populate: { path: 'party', select: 'name' } })
    .populate({ path: 'sales.sale', populate: { path: 'party', select: 'name' } })
    .sort({ createdAt: 1 });

  const row = (e, bill, kind) => {
    const src = Array.isArray(bill.lineItems) && bill.lineItems.length ? bill.lineItems : [bill];
    const net = r2(entryNet(e, kind));                       // mapped amount without GST (see utils/lotMath.js)
    const amount = num(e.amount);                            // as mapped in the lot (includes GST)
    // TCS paid on this purchase, in proportion to the part of the bill mapped to the lot
    const tcs = kind === 'purchase' && num(bill.totalAmount) ? r2((num(bill.tcsAmount) * amount) / num(bill.totalAmount)) : 0;

    // one line per material, with its own weight and rate; amounts are split by each material's share of the bill
    const frac = src.length > 1 && num(bill.weight) ? num(e.weight) / num(bill.weight) : 1;
    const base = src.reduce((t, l) => t + (num(l.taxableAmount) || num(l.weight) * num(l.ratePerKg)), 0);
    const lines = src.map(l => {
      const share = src.length === 1 ? 1 : base ? (num(l.taxableAmount) || num(l.weight) * num(l.ratePerKg)) / base : 1 / src.length;
      return {
        material: normalizeMaterial(l.materialType || bill.materialType),
        weight: src.length === 1 ? num(e.weight) : r2(num(l.weight) * frac),
        rate: src.length === 1 ? num(e.rate) : num(l.ratePerKg),
        amount: r2(amount * share), net: r2(net * share), tcs: r2(tcs * share),
      };
    });
    return {
      id: e._id, billDate: bill.billDate, billNumber: bill.billNumber,
      party: bill.party?.name || '',
      material: [...new Set(lines.map(l => l.material).filter(Boolean))].join(', '),
      weight: num(e.weight),
      rate: src.length > 1 && num(bill.weight) ? r2(num(bill.taxableAmount) / num(bill.weight)) : num(e.rate),   // average before-GST rate for multi-material bills
      amount, net, tcs, lines,
    };
  };
  const byDate = (a, b) => new Date(a.billDate) - new Date(b.billDate);
  const sum = (rows, k) => r2(rows.reduce((s, r) => s + r[k], 0));
  const names = rows => [...new Set(rows.map(r => r.party).filter(Boolean))];

  const lots = [];
  for (const l of docs) {
    // entries whose bill was deleted populate as null — skip them
    const purchases = l.purchases.filter(e => e.purchase && inRange(e.purchase.billDate)).map(e => row(e, e.purchase, 'purchase')).sort(byDate);
    const sales = l.sales.filter(e => e.sale && inRange(e.sale.billDate)).map(e => row(e, e.sale, 'sale')).sort(byDate);
    if (!purchases.length && !sales.length) continue;

    const purchaseWeight = sum(purchases, 'weight'), saleWeight = sum(sales, 'weight');
    const purchaseAmount = sum(purchases, 'amount'), saleAmount = sum(sales, 'amount');
    const purchaseNet = sum(purchases, 'net'), saleNet = sum(sales, 'net');
    // same status rule as the Lots page
    const status = saleWeight === 0 ? 'Unsold' : saleWeight < purchaseWeight ? 'Partial' : 'Fully Sold';

    lots.push({
      id: l._id, name: l.lotNumber, material: normalizeMaterial(l.materialType), financialYear: l.financialYear,
      suppliers: names(purchases), customers: names(sales),
      purchases, sales,
      purchaseWeight, purchaseAmount, saleWeight, saleAmount,
      purchaseNet, saleNet, tcsPaid: sum(purchases, 'tcs'),
      profit: r2(saleAmount - purchaseAmount),   // margin including GST
      netProfit: r2(saleNet - purchaseNet),      // revenue without GST − buying price without GST
      unsoldWeight: r2(purchaseWeight - saleWeight),
      status,
      firstTrade: [...purchases, ...sales].reduce((m, r) => (!m || new Date(r.billDate) < new Date(m) ? r.billDate : m), null),
      firstDate: [...purchases, ...sales].reduce((m, r) => (!m || new Date(r.billDate) < new Date(m) ? r.billDate : m), null),   // first bill of the lot
      lastDate: [...purchases, ...sales].reduce((m, r) => (!m || new Date(r.billDate) > new Date(m) ? r.billDate : m), null),    // last bill of the lot
    });
  }
  lots.sort((a, b) => new Date(a.firstTrade) - new Date(b.firstTrade));

  const tot = k => r2(lots.reduce((s, l) => s + l[k], 0));
  res.json({
    success: true, count: lots.length, lots,
    summary: { purchaseWeight: tot('purchaseWeight'), purchaseAmount: tot('purchaseAmount'), saleWeight: tot('saleWeight'), saleAmount: tot('saleAmount'), profit: tot('profit'), netProfit: tot('netProfit'), tcsPaid: tot('tcsPaid'), unsoldWeight: tot('unsoldWeight') },
  });
};
