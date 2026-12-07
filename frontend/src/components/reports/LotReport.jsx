import React, { useState, useMemo } from 'react';
import { useApp } from '../../context/AppContext';
import { reportAPI } from '../../services/api';
import { Card, Button, Input, Select, Spinner } from '../../components/ui';
import { getFinancialYearsList } from '../../utils/financialYear';
import { dmy, inr, kg, totalsOf, linesOf, buildLotExcel, buildLotPdf } from '../../utils/lotReportExport';
import toast from 'react-hot-toast';

const QUARTERS = [
  { value: 'Q1', label: 'Q1 (Apr – Jun)' }, { value: 'Q2', label: 'Q2 (Jul – Sep)' },
  { value: 'Q3', label: 'Q3 (Oct – Dec)' }, { value: 'Q4', label: 'Q4 (Jan – Mar)' },
];

const pad = n => String(n).padStart(2, '0');
const ymd = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
// offset 0 = current month, -1 = previous month
const monthRange = offset => {
  const n = new Date();
  const s = new Date(n.getFullYear(), n.getMonth() + offset, 1);
  const e = new Date(n.getFullYear(), n.getMonth() + offset + 1, 0);
  return { startDate: ymd(s), endDate: ymd(e), name: s.toLocaleDateString('en-GB', { month: 'long', year: 'numeric' }) };
};

const download = (blob, filename) => {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = filename; a.click();
  URL.revokeObjectURL(url);
};

const STATUS_CLS = {
  'Fully Sold': 'bg-green-100 text-green-700 dark:bg-green-500/10 dark:text-green-400',
  Partial: 'bg-yellow-100 text-yellow-700 dark:bg-yellow-500/10 dark:text-yellow-400',
  Unsold: 'bg-gray-100 text-gray-600 dark:bg-gray-700/50 dark:text-gray-400',
};
const plCls = v => (v < 0 ? 'text-red-600 dark:text-red-400' : 'text-green-600 dark:text-green-400');

export default function LotReport() {
  const { financialYear } = useApp();
  const fyList = getFinancialYearsList(2020);

  const [mode, setMode] = useState('fy'); // fy | quarter | thisMonth | lastMonth | custom
  const [fy, setFy] = useState(financialYear);
  const [quarter, setQuarter] = useState('Q1');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [loading, setLoading] = useState(false);
  const [report, setReport] = useState(null);       // { data, period }
  const [lotFilter, setLotFilter] = useState('');   // lot id, '' = all
  const [statusFilter, setStatusFilter] = useState('');
  const [open, setOpen] = useState({});

  const generate = async () => {
    const params = {};
    let period = '';
    if (mode === 'fy') { params.financialYear = fy; period = `FY ${fy}`; }
    else if (mode === 'quarter') { params.financialYear = fy; params.quarter = quarter; period = `FY ${fy} · ${QUARTERS.find(q => q.value === quarter).label}`; }
    else if (mode === 'thisMonth' || mode === 'lastMonth') {
      const m = monthRange(mode === 'thisMonth' ? 0 : -1);
      params.startDate = m.startDate; params.endDate = m.endDate;
      period = `${mode === 'thisMonth' ? 'Current month' : 'Previous month'} (${m.name})`;
    } else {
      if (!startDate && !endDate) return toast.error('Pick a date range');
      if (startDate) params.startDate = startDate;
      if (endDate) params.endDate = endDate;
      period = `${startDate ? dmy(startDate) : 'Start'} to ${endDate ? dmy(endDate) : 'Today'}`;
    }
    setLoading(true);
    try {
      const res = await reportAPI.lots(params);
      setReport({ data: res.data, period });
      setLotFilter(''); setStatusFilter(''); setOpen({});
      if (!res.data.lots.length) toast('No lots with trades in this period');
    } catch {
      toast.error('Failed to generate report');
    } finally {
      setLoading(false);
    }
  };

  const shown = useMemo(() => {
    if (!report) return [];
    return report.data.lots.filter(l => (!lotFilter || l.id === lotFilter) && (!statusFilter || l.status === statusFilter));
  }, [report, lotFilter, statusFilter]);
  const totals = useMemo(() => totalsOf(shown), [shown]);

  const fileBase = () => `lot-report_${report.period}`.replace(/[^\w\-]+/g, '_');
  const payload = () => ({ lots: shown, meta: { period: report.period } });
  const safe = fn => async () => { try { await fn(); } catch (e) { console.error(e); toast.error('Export failed'); } };
  const exportExcel = safe(async () => download(await buildLotExcel(payload()), `${fileBase()}.xlsx`));
  const exportPdf = safe(async () => download(await buildLotPdf(payload()), `${fileBase()}.pdf`));

  const th = 'py-2 px-3 text-xs text-gray-500 dark:text-gray-400 font-medium';
  const names = a => (a.length ? a.join(', ') : '—');

  return (
    <Card className="p-6 space-y-5">
      <div>
        <h3 className="font-display font-semibold text-gray-900 dark:text-white">Lot Report</h3>
        <p className="text-xs text-gray-500 dark:text-gray-400">Every lot: bought from whom, sold to whom, weights, amounts (incl. GST), margin incl. GST and net profit (excl. GST)</p>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
        <Select label="Period" value={mode} onChange={e => setMode(e.target.value)}>
          <option value="fy">Financial Year</option>
          <option value="quarter">Quarter</option>
          <option value="thisMonth">Current Month ({monthRange(0).name})</option>
          <option value="lastMonth">Previous Month ({monthRange(-1).name})</option>
          <option value="custom">Custom Date Range</option>
        </Select>
        {(mode === 'fy' || mode === 'quarter') && (
          <Select label="Financial Year" value={fy} onChange={e => setFy(e.target.value)}>
            {fyList.map(y => <option key={y} value={y}>{y}</option>)}
          </Select>
        )}
        {mode === 'quarter' && (
          <Select label="Quarter" value={quarter} onChange={e => setQuarter(e.target.value)}>
            {QUARTERS.map(q => <option key={q.value} value={q.value}>{q.label}</option>)}
          </Select>
        )}
        {mode === 'custom' && (<>
          <Input label="From Date" type="date" value={startDate} onChange={e => setStartDate(e.target.value)} />
          <Input label="To Date" type="date" value={endDate} onChange={e => setEndDate(e.target.value)} />
        </>)}
      </div>
      <p className="text-xs text-gray-500 dark:text-gray-400">
        {mode === 'fy' ? 'Financial Year shows whole lots of that year (same as the Lots page). Quarter, month and custom ranges count only the bills dated inside the period.'
          : 'Only bills dated inside this period are counted; lots with no bill in the period are left out.'}
      </p>

      <Button onClick={generate} disabled={loading}>{loading ? 'Generating…' : 'Generate Report'}</Button>
      {loading && <Spinner />}

      {report && !loading && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div className="flex flex-wrap gap-3">
              <Select label="Lot" value={lotFilter} onChange={e => setLotFilter(e.target.value)}>
                <option value="">All lots ({report.data.lots.length})</option>
                {report.data.lots.map(l => <option key={l.id} value={l.id}>{l.name}</option>)}
              </Select>
              <Select label="Status" value={statusFilter} onChange={e => setStatusFilter(e.target.value)}>
                <option value="">All status</option>
                <option value="Unsold">Unsold</option><option value="Partial">Partial</option><option value="Fully Sold">Fully Sold</option>
              </Select>
            </div>
            {shown.length > 0 && (
              <div className="flex gap-2">
                <Button onClick={exportExcel}>📥 Excel</Button>
                <Button onClick={exportPdf}>📄 PDF</Button>
              </div>
            )}
          </div>

          <div className="text-sm text-gray-600 dark:text-gray-400">
            {report.period} · {shown.length} lots · Margin incl. GST{' '}
            <span className={`font-semibold ${plCls(totals.profit)}`}>₹{inr(totals.profit)}</span> · Net Profit{' '}
            <span className={`font-semibold ${plCls(totals.netProfit)}`}>₹{inr(totals.netProfit)}</span>
          </div>

          {shown.length > 0 && (
            <div className="overflow-auto max-h-[70vh] rounded-lg border border-gray-200 dark:border-gray-700">
              <table className="w-full text-sm border-separate border-spacing-0">
                <thead>
                  <tr className="text-left">
                    {[['Lot'], ['Date'], ['Material'], ['Supplier(s)'], ['Customer(s)'], ['Weight & Status'],
                      ['Purchase incl. GST', 1], ['Sale incl. GST', 1], ['TCS Paid', 1], ['Margin incl. GST', 1], ['Net Profit', 1]].map(([h, right]) => (
                      <th key={h} className={`${th} sticky top-0 z-10 bg-gray-100 dark:bg-gray-800 border-b border-gray-200 dark:border-gray-700 ${right ? 'text-right' : ''}`}>{h}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {shown.map((l, idx) => (
                    <React.Fragment key={l.id}>
                      <tr onClick={() => setOpen(o => ({ ...o, [l.id]: !o[l.id] }))}
                        className={`cursor-pointer hover:bg-orange-50/60 dark:hover:bg-orange-500/5 text-gray-700 dark:text-gray-300 align-top ${idx % 2 ? 'bg-gray-50 dark:bg-gray-800/30' : ''}`}>
                        <td className="py-2 px-3 font-mono font-medium text-gray-900 dark:text-white whitespace-nowrap">{open[l.id] ? '▾' : '▸'} {l.name}</td>
                        <td className="py-2 px-3 whitespace-nowrap">
                          <div>{dmy(l.firstDate || l.firstTrade)}</div>
                          {l.lastDate && dmy(l.lastDate) !== dmy(l.firstDate || l.firstTrade) && <div className="text-xs text-gray-500 dark:text-gray-400">to {dmy(l.lastDate)}</div>}
                        </td>
                        <td className="py-2 px-3">{l.material}</td>
                        <td className="py-2 px-3">{names(l.suppliers)}</td>
                        <td className="py-2 px-3">{names(l.customers)}</td>
                        <td className="py-2 px-3 whitespace-nowrap text-xs font-mono leading-5">
                          <div>Bought <span className="text-gray-900 dark:text-white">{kg(l.purchaseWeight)}</span> kg</div>
                          <div>Sold <span className="text-gray-900 dark:text-white">{kg(l.saleWeight)}</span> kg</div>
                          <div>Unsold <span className="text-gray-900 dark:text-white">{kg(l.unsoldWeight)}</span> kg</div>
                          <span className={`mt-1 inline-block px-2 py-0.5 rounded-md text-xs font-sans font-medium ${STATUS_CLS[l.status]}`}>{l.status}</span>
                        </td>
                        <td className="py-2 px-3 text-right font-mono">{inr(l.purchaseAmount)}</td>
                        <td className="py-2 px-3 text-right font-mono">{inr(l.saleAmount)}</td>
                        <td className="py-2 px-3 text-right font-mono">{inr(l.tcsPaid)}</td>
                        <td className={`py-2 px-3 text-right font-mono ${plCls(l.profit)}`}>{inr(l.profit)}</td>
                        <td className={`py-2 px-3 text-right font-mono font-semibold ${plCls(l.netProfit)}`}>{inr(l.netProfit)}</td>
                      </tr>
                      {open[l.id] && (
                        <tr className="bg-gray-100/70 dark:bg-gray-800/20"><td colSpan={11} className="p-3">
                          <table className="w-full text-xs">
                            <thead><tr className="text-left text-gray-500 dark:text-gray-400">
                              <th className="py-1 px-2">Type</th><th className="py-1 px-2">Date</th><th className="py-1 px-2">Bill No</th><th className="py-1 px-2">Party</th><th className="py-1 px-2">Material</th>
                              <th className="py-1 px-2 text-right">Weight kg</th><th className="py-1 px-2 text-right">Rate (before GST)</th><th className="py-1 px-2 text-right">Amount (incl. GST)</th><th className="py-1 px-2 text-right">Amount (excl. GST)</th><th className="py-1 px-2 text-right">TCS Paid</th>
                            </tr></thead>
                            <tbody className="text-gray-700 dark:text-gray-300">
                              {[...l.purchases.map(r => ({ ...r, type: 'Purchase' })), ...l.sales.map(r => ({ ...r, type: 'Sale' }))].map((r, bi) => {
                                const lines = linesOf(r);
                                return lines.map((ln, li) => (
                                  <tr key={r.type + r.id + li} className={`${li === 0 ? 'border-t border-gray-200 dark:border-gray-700' : ''} ${bi % 2 ? 'bg-white/60 dark:bg-gray-900/30' : ''}`}>
                                    <td className={`py-1 px-2 font-medium ${r.type === 'Purchase' ? 'text-orange-600 dark:text-orange-400' : 'text-blue-600 dark:text-blue-400'}`}>{li === 0 ? r.type : ''}</td>
                                    <td className="py-1 px-2">{li === 0 ? dmy(r.billDate) : ''}</td><td className="py-1 px-2 font-mono">{li === 0 ? r.billNumber : ''}</td>
                                    <td className="py-1 px-2">{li === 0 ? r.party : ''}</td><td className="py-1 px-2">{ln.material}</td>
                                    <td className="py-1 px-2 text-right font-mono">{kg(ln.weight)}</td><td className="py-1 px-2 text-right font-mono">{inr(ln.rate)}</td>
                                    <td className="py-1 px-2 text-right font-mono">{inr(ln.amount)}</td><td className="py-1 px-2 text-right font-mono">{inr(ln.net)}</td><td className="py-1 px-2 text-right font-mono">{r.type === 'Purchase' ? inr(ln.tcs) : '—'}</td>
                                  </tr>
                                ));
                              })}
                            </tbody>
                          </table>
                        </td></tr>
                      )}
                    </React.Fragment>
                  ))}
                </tbody>
                <tfoot>
                  <tr className="font-semibold text-gray-900 dark:text-white align-top">
                    <td className="py-2 px-3 bg-gray-100 dark:bg-gray-800" colSpan={5}>Total · {shown.length} lots</td>
                    <td className="py-2 px-3 bg-gray-100 dark:bg-gray-800 whitespace-nowrap text-xs font-mono leading-5">
                      <div>Bought {kg(totals.purchaseWeight)} kg</div><div>Sold {kg(totals.saleWeight)} kg</div><div>Unsold {kg(totals.unsoldWeight)} kg</div>
                    </td>
                    <td className="py-2 px-3 bg-gray-100 dark:bg-gray-800 text-right font-mono">{inr(totals.purchaseAmount)}</td>
                    <td className="py-2 px-3 bg-gray-100 dark:bg-gray-800 text-right font-mono">{inr(totals.saleAmount)}</td>
                    <td className="py-2 px-3 bg-gray-100 dark:bg-gray-800 text-right font-mono">{inr(totals.tcsPaid)}</td>
                    <td className={`py-2 px-3 bg-gray-100 dark:bg-gray-800 text-right font-mono ${plCls(totals.profit)}`}>{inr(totals.profit)}</td>
                    <td className={`py-2 px-3 bg-gray-100 dark:bg-gray-800 text-right font-mono ${plCls(totals.netProfit)}`}>{inr(totals.netProfit)}</td>
                  </tr>
                </tfoot>
              </table>
            </div>
          )}
        </div>
      )}
    </Card>
  );
}
