// Business value (before GST) of one lot entry.
// The entry's `amount` is the mapped part of the bill INCLUDING GST. Scale it back to the part that is real
// business value, using the bill's own ratios:
//   sale     → taxable / total
//   purchase → (taxable + freight/other charges) / total      (TCS and GST are not part of the cost)
// If the bill is not loaded (not populated), fall back to weight × rate.
const num = v => parseFloat(v) || 0;

function entryNet(entry, kind) {
  const bill = kind === 'purchase' ? entry.purchase : entry.sale;
  const total = num(bill && bill.totalAmount);
  if (bill && total > 0 && bill.taxableAmount != null) {
    const base = num(bill.taxableAmount) + (kind === 'purchase' ? num(bill.otherCharges) : 0);
    return (num(entry.amount) * base) / total;
  }
  return num(entry.weight) * num(entry.rate);
}

module.exports = { entryNet };
