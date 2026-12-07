// Excel / PDF builders for the lot-wise report. Both return a Blob.
export const dmy = d => (d ? new Date(d).toLocaleDateString('en-GB') : '');
export const inr = n => Number(n || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
export const kg = n => Number(n || 0).toLocaleString('en-IN', { maximumFractionDigits: 2 });
const totalsOf = lots => {
  const s = k => Math.round(lots.reduce((a, l) => a + (l[k] || 0), 0) * 100) / 100;
  return { purchaseWeight: s('purchaseWeight'), purchaseAmount: s('purchaseAmount'), saleWeight: s('saleWeight'), saleAmount: s('saleAmount'), profit: s('profit'), netProfit: s('netProfit'), tcsPaid: s('tcsPaid'), unsoldWeight: s('unsoldWeight') };
};
export { totalsOf };
const join = a => (a && a.length ? a.join(', ') : '—');

// shared text blocks (one cell each)
export const dateText = l => dmy(l.firstDate || l.firstTrade) + (l.lastDate && dmy(l.lastDate) !== dmy(l.firstDate || l.firstTrade) ? `\nto ${dmy(l.lastDate)}` : '');
export const weightText = l => `Bought ${kg(l.purchaseWeight)} kg\nSold ${kg(l.saleWeight)} kg\nUnsold ${kg(l.unsoldWeight)} kg\n${l.status}`;
const totalWeightText = t => `Bought ${kg(t.purchaseWeight)} kg\nSold ${kg(t.saleWeight)} kg\nUnsold ${kg(t.unsoldWeight)} kg`;
// one row per material of a bill
export const linesOf = r => (r.lines && r.lines.length ? r.lines : [{ material: r.material, weight: r.weight, rate: r.rate, amount: r.amount, net: r.net, tcs: r.tcs }]);

// ───────────── Excel ─────────────
export async function buildLotExcel({ lots, meta }) {
  const ExcelJS = (await import('exceljs')).default;
  const wb = new ExcelJS.Workbook();
  const thin = { style: 'thin', color: { argb: 'FFD1D5DB' } };
  const border = { top: thin, left: thin, bottom: thin, right: thin };
  const fill = argb => ({ type: 'pattern', pattern: 'solid', fgColor: { argb } });
  const dark = fill('FF1F2937'), grey = fill('FFE5E7EB'), zebra = fill('FFF3F4F6');
  const PL = '#,##0.00;[Red]-#,##0.00';

  // Sheet 1: one row per lot
  const ws = wb.addWorksheet('Lot Summary', { views: [{ state: 'frozen', ySplit: 4 }] });
  ws.addRow(['Lot-wise Trade Report']).font = { bold: true, size: 14 };
  ws.addRow([`Period: ${meta.period}   |   Amounts include GST   |   Margin incl. GST = Sale − Purchase   |   Net Profit = Sale − Purchase before GST   |   TCS paid is on purchases`]);
  ws.addRow([]);
  const head = ws.addRow(['Lot', 'Date', 'Material', 'Supplier(s)', 'Customer(s)', 'Weight & Status', 'Purchase Amount (incl. GST)', 'Sale Amount (incl. GST)', 'TCS Paid', 'Margin incl. GST', 'Net Profit (excl. GST)']);
  head.font = { bold: true, color: { argb: 'FFFFFFFF' } };
  head.eachCell(c => { c.fill = dark; c.border = border; c.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true }; });
  const first = head.number + 1;
  lots.forEach((l, i) => {
    const r = ws.addRow([l.name, dateText(l), l.material, join(l.suppliers), join(l.customers), weightText(l), l.purchaseAmount, l.saleAmount, l.tcsPaid || 0, null, l.netProfit]);
    r.getCell(10).value = { formula: `H${r.number}-G${r.number}`, result: l.profit };
    r.eachCell({ includeEmpty: true }, c => { c.border = border; c.alignment = { vertical: 'top', wrapText: true }; if (i % 2 === 1) c.fill = zebra; });
    r.height = 62;
  });
  const last = ws.rowCount, t = totalsOf(lots);
  const tr = ws.addRow(['TOTAL', '', '', '', `${lots.length} lots`, totalWeightText(t),
    { formula: `SUM(G${first}:G${last})`, result: t.purchaseAmount }, { formula: `SUM(H${first}:H${last})`, result: t.saleAmount },
    { formula: `SUM(I${first}:I${last})`, result: t.tcsPaid }, { formula: `SUM(J${first}:J${last})`, result: t.profit }, { formula: `SUM(K${first}:K${last})`, result: t.netProfit }]);
  tr.font = { bold: true };
  tr.eachCell({ includeEmpty: true }, c => { c.fill = grey; c.border = border; c.alignment = { vertical: 'top', wrapText: true }; });
  tr.height = 50;
  [7, 8, 9].forEach(c => { ws.getColumn(c).numFmt = '#,##0.00'; });
  ws.getColumn(10).numFmt = PL; ws.getColumn(11).numFmt = PL;
  [14, 13, 16, 26, 26, 18, 19, 19, 13, 17, 19].forEach((w, i) => { ws.getColumn(i + 1).width = w; });
  ws.pageSetup = { orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0 };

  // Sheet 2: every bill under its lot, one row per material
  const wd = wb.addWorksheet('Lot Details', { views: [{ state: 'frozen', ySplit: 3 }] });
  wd.addRow(['Lot-wise Trade Details']).font = { bold: true, size: 14 };
  wd.addRow([`Period: ${meta.period}   |   a bill with several materials has one row per material`]);
  const h2 = wd.addRow(['Type', 'Date', 'Bill No', 'Party', 'Material', 'Weight (kg)', 'Rate / kg (before GST)', 'Amount (incl. GST)', 'Amount (excl. GST)', 'TCS Paid']);
  h2.font = { bold: true, color: { argb: 'FFFFFFFF' } };
  h2.eachCell(c => { c.fill = dark; c.border = border; c.alignment = { horizontal: 'center', wrapText: true }; });
  lots.forEach(l => {
    wd.addRow([]);
    const lh = wd.addRow([`${l.name}  —  ${l.status}   |   Bought ${kg(l.purchaseWeight)} kg   Sold ${kg(l.saleWeight)} kg   Unsold ${kg(l.unsoldWeight)} kg   |   Margin incl. GST ${inr(l.profit)}   Net Profit ${inr(l.netProfit)}   TCS paid ${inr(l.tcsPaid)}`]);
    wd.mergeCells(`A${lh.number}:J${lh.number}`);
    lh.font = { bold: true }; lh.getCell(1).fill = grey;
    const block = (rows, type, total, totalWt, totalNet, totalTcs) => {
      rows.forEach((r, bi) => {
        linesOf(r).forEach((ln, li) => {
          const row = wd.addRow([li ? '' : type, li ? '' : new Date(r.billDate), li ? '' : r.billNumber, li ? '' : r.party, ln.material, ln.weight, ln.rate, ln.amount, ln.net, ln.tcs || 0]);
          row.eachCell({ includeEmpty: true }, c => { c.border = border; if (bi % 2 === 1) c.fill = zebra; });
        });
      });
      if (rows.length) {
        const s = wd.addRow([`${type} total`, '', '', '', '', totalWt, '', total, totalNet, totalTcs]);
        s.font = { bold: true };
        s.eachCell({ includeEmpty: true }, c => { c.border = border; c.fill = grey; });
      }
    };
    block(l.purchases, 'Purchase', l.purchaseAmount, l.purchaseWeight, l.purchaseNet, l.tcsPaid || 0);
    block(l.sales, 'Sale', l.saleAmount, l.saleWeight, l.saleNet, 0);
  });
  wd.getColumn(2).numFmt = 'dd/mm/yyyy';
  [6, 7, 8, 9, 10].forEach(c => { wd.getColumn(c).numFmt = '#,##0.00'; });
  [16, 12, 14, 28, 24, 14, 15, 18, 18, 12].forEach((w, i) => { wd.getColumn(i + 1).width = w; });
  wd.pageSetup = { orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0 };

  const buf = await wb.xlsx.writeBuffer();
  return new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
}

// ───────────── PDF ─────────────
export async function buildLotPdf({ lots, meta }) {
  const { jsPDF } = await import('jspdf');
  const autoTable = (await import('jspdf-autotable')).default;
  const doc = new jsPDF({ orientation: 'landscape', unit: 'pt', format: 'a4' });
  const W = doc.internal.pageSize.getWidth(), H = doc.internal.pageSize.getHeight(), M = 36;
  const t = totalsOf(lots);
  const R = { halign: 'right' };
  const plColor = v => (v < 0 ? [185, 28, 28] : [21, 128, 61]);
  const ZEBRA = [243, 244, 246];

  doc.setFont('helvetica', 'bold'); doc.setFontSize(15);
  doc.text('Lot-wise Trade Report', M, 40);
  doc.setFont('helvetica', 'normal'); doc.setFontSize(9.5); doc.setTextColor(90);
  doc.text(`Period: ${meta.period}     Lots: ${lots.length}`, M, 57);
  doc.text('Amounts include GST.  Margin incl. GST = Sale - Purchase.  Net Profit = Sale - Purchase, both before GST.  TCS paid is on purchases.', M, 70);
  doc.setTextColor(0);

  // 1) summary: one row per lot
  doc.setFont('helvetica', 'bold'); doc.setFontSize(11); doc.text('Summary', M, 92);
  autoTable(doc, {
    startY: 98, margin: { left: M, right: M, top: 40, bottom: 36 },
    head: [['Lot', 'Date', 'Material', 'Supplier(s)', 'Customer(s)', 'Weight & Status', 'Purchase incl. GST (Rs.)', 'Sale incl. GST (Rs.)', 'TCS Paid (Rs.)', 'Margin incl. GST (Rs.)', 'Net Profit (Rs.)']
      .map((h, i) => ({ content: h, styles: { halign: i >= 6 ? 'right' : 'left' } }))],
    body: lots.map(l => [
      { content: l.name, styles: { fontStyle: 'bold' } }, dateText(l), l.material, join(l.suppliers), join(l.customers),
      weightText(l),
      { content: inr(l.purchaseAmount), styles: R }, { content: inr(l.saleAmount), styles: R }, { content: inr(l.tcsPaid), styles: R },
      { content: inr(l.profit), styles: { ...R, textColor: plColor(l.profit) } },
      { content: inr(l.netProfit), styles: { ...R, fontStyle: 'bold', textColor: plColor(l.netProfit) } },
    ]),
    foot: [[{ content: `TOTAL (${lots.length} lots)`, colSpan: 5 }, totalWeightText(t),
      { content: inr(t.purchaseAmount), styles: R }, { content: inr(t.saleAmount), styles: R }, { content: inr(t.tcsPaid), styles: R },
      { content: inr(t.profit), styles: R }, { content: inr(t.netProfit), styles: R }]],
    showFoot: 'lastPage', rowPageBreak: 'avoid', theme: 'grid',
    styles: { fontSize: 8, cellPadding: { top: 4, bottom: 4, left: 4, right: 4 }, lineColor: [209, 213, 219], lineWidth: 0.4, overflow: 'linebreak', valign: 'top' },
    alternateRowStyles: { fillColor: ZEBRA },
    headStyles: { fillColor: [31, 41, 55], textColor: 255, valign: 'middle' },
    footStyles: { fillColor: [229, 231, 235], textColor: 20, fontStyle: 'bold' },
    columnStyles: { 0: { cellWidth: 46 }, 1: { cellWidth: 52 }, 2: { cellWidth: 52 }, 3: { cellWidth: 'auto' }, 4: { cellWidth: 'auto' }, 5: { cellWidth: 78 }, 6: { cellWidth: 62 }, 7: { cellWidth: 62 }, 8: { cellWidth: 48 }, 9: { cellWidth: 62 }, 10: { cellWidth: 62 } },
  });

  // 2) details: every bill under its lot, one row per material (alternate bills shaded)
  doc.addPage();
  let y = 44;
  doc.setFont('helvetica', 'bold'); doc.setFontSize(11); doc.text('Lot details', M, y); y += 12;
  lots.forEach(l => {
    if (y > H - 140) { doc.addPage(); y = 44; }
    doc.setFillColor(229, 231, 235); doc.rect(M, y, W - M * 2, 22, 'F');
    doc.setFont('helvetica', 'bold'); doc.setFontSize(10); doc.setTextColor(0);
    doc.text(`${l.name}  (${l.status})`, M + 6, y + 14.5);
    doc.setFont('helvetica', 'normal'); doc.setFontSize(8.5);
    doc.text(`Bought ${kg(l.purchaseWeight)} kg  |  Sold ${kg(l.saleWeight)} kg  |  Unsold ${kg(l.unsoldWeight)} kg  |  Margin Rs. ${inr(l.profit)}  |  Net Profit Rs. ${inr(l.netProfit)}  |  TCS Rs. ${inr(l.tcsPaid)}`, W - M - 6, y + 14.5, { align: 'right' });

    const body = [];
    const add = (rows, type, tint, total, wt, net, tcs) => {
      rows.forEach((r, bi) => {
        const lines = linesOf(r);
        const bg = bi % 2 === 1 ? ZEBRA : [255, 255, 255];
        lines.forEach((ln, li) => {
          const cells = [];
          if (li === 0) {
            cells.push({ content: type, rowSpan: lines.length, styles: { fillColor: tint, fontStyle: 'bold', valign: 'top' } });
            cells.push({ content: dmy(r.billDate), rowSpan: lines.length, styles: { fillColor: bg, valign: 'top' } });
            cells.push({ content: r.billNumber, rowSpan: lines.length, styles: { fillColor: bg, valign: 'top' } });
            cells.push({ content: r.party, rowSpan: lines.length, styles: { fillColor: bg, valign: 'top' } });
          }
          cells.push({ content: ln.material, styles: { fillColor: bg } });
          cells.push({ content: kg(ln.weight), styles: { ...R, fillColor: bg } });
          cells.push({ content: inr(ln.rate), styles: { ...R, fillColor: bg } });
          cells.push({ content: inr(ln.amount), styles: { ...R, fillColor: bg } });
          cells.push({ content: inr(ln.net), styles: { ...R, fillColor: bg } });
          cells.push({ content: inr(ln.tcs), styles: { ...R, fillColor: bg } });
          body.push(cells);
        });
      });
      if (rows.length) body.push([{ content: `${type} total`, colSpan: 5, styles: { fontStyle: 'bold', fillColor: tint } },
        { content: kg(wt), styles: { ...R, fontStyle: 'bold', fillColor: tint } }, { content: '', styles: { fillColor: tint } },
        { content: inr(total), styles: { ...R, fontStyle: 'bold', fillColor: tint } }, { content: inr(net), styles: { ...R, fontStyle: 'bold', fillColor: tint } },
        { content: inr(tcs), styles: { ...R, fontStyle: 'bold', fillColor: tint } }]);
    };
    add(l.purchases, 'Purchase', [254, 243, 226], l.purchaseAmount, l.purchaseWeight, l.purchaseNet, l.tcsPaid);
    add(l.sales, 'Sale', [226, 238, 254], l.saleAmount, l.saleWeight, l.saleNet, 0);

    autoTable(doc, {
      startY: y + 22, margin: { left: M, right: M, top: 40, bottom: 36 },
      head: [['Type', 'Date', 'Bill No', 'Party (Supplier / Customer)', 'Material', 'Weight (kg)', 'Rate / kg before GST (Rs.)', 'Amount incl. GST (Rs.)', 'Amount excl. GST (Rs.)', 'TCS Paid (Rs.)']
        .map((h, i) => ({ content: h, styles: { halign: i >= 5 ? 'right' : 'left' } }))],
      body, rowPageBreak: 'avoid', theme: 'grid',
      styles: { fontSize: 8.5, cellPadding: { top: 3.5, bottom: 3.5, left: 5, right: 5 }, lineColor: [209, 213, 219], lineWidth: 0.4 },
      headStyles: { fillColor: [55, 65, 81], textColor: 255 },
      columnStyles: { 0: { cellWidth: 52 }, 1: { cellWidth: 54 }, 2: { cellWidth: 56 }, 3: { cellWidth: 'auto' }, 4: { cellWidth: 82 }, 5: { cellWidth: 54 }, 6: { cellWidth: 64 }, 7: { cellWidth: 70 }, 8: { cellWidth: 70 }, 9: { cellWidth: 52 } },
    });
    y = doc.lastAutoTable.finalY + 18;
  });

  const pages = doc.getNumberOfPages();
  for (let i = 1; i <= pages; i++) {
    doc.setPage(i); doc.setFont('helvetica', 'normal'); doc.setFontSize(8); doc.setTextColor(120);
    doc.text(`Generated on ${dmy(new Date())}`, M, H - 18);
    doc.text(`Page ${i} of ${pages}`, W - M, H - 18, { align: 'right' });
  }
  return doc.output('blob');
}
