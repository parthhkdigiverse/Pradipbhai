import { useState, useMemo } from 'react';
import { X, Download, FileCheck, Calendar, IndianRupee, RotateCcw, Loader2 } from 'lucide-react';
import { downloadHtmlAsPdf } from '../utils/printHtml';

export type CertificatePeriodPreset =
  | 'last_1'
  | 'last_3'
  | 'last_6'
  | 'last_12'
  | 'current_fy'
  | 'since_joined'
  | 'custom';

interface SalaryCertificateModalProps {
  staffMember: any;
  staffList: any[];
  calculateStaffMonth: (emp: any, monthKey: string) => {
    basic: number;
    deductions: number;
    netPay: number;
    status: string;
  };
  onClose: () => void;
}

const MONTH_NAMES = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];

const NUMBER_WORDS_SMALL: Record<number, string> = {
  1: 'one', 2: 'two', 3: 'three', 4: 'four', 5: 'five', 6: 'six',
  7: 'seven', 8: 'eight', 9: 'nine', 10: 'ten', 11: 'eleven', 12: 'twelve',
};

function todayISO(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function shiftMonth(ym: string, delta: number): string {
  if (!/^\d{4}-\d{2}$/.test(ym)) return ym;
  const [y, m] = ym.split('-').map(Number);
  const total = y * 12 + (m - 1) + delta;
  const ny = Math.floor(total / 12);
  const nm = ((total % 12) + 12) % 12 + 1;
  return `${ny}-${String(nm).padStart(2, '0')}`;
}

function enumerateMonths(fromYm: string, toYm: string): string[] {
  if (!/^\d{4}-\d{2}$/.test(fromYm) || !/^\d{4}-\d{2}$/.test(toYm) || fromYm > toYm) return [];
  const res: string[] = [];
  let cur = fromYm;
  while (cur <= toYm && res.length < 120) {
    res.push(cur);
    cur = shiftMonth(cur, 1);
  }
  return res;
}

function formatMonthYear(ym: string): string {
  if (!/^\d{4}-\d{2}$/.test(ym)) return ym;
  const [y, m] = ym.split('-').map(Number);
  return `${MONTH_NAMES[m - 1] || ''} ${y}`;
}

function formatCertificateDate(iso: string): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) return iso;
  const [y, m, d] = iso.split('-').map(Number);
  return `${d} ${MONTH_NAMES[m - 1] || ''} ${y}`;
}

function formatMoneyINR(n: number): string {
  return Number(n || 0).toLocaleString('en-IN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

function extractJoinMonth(emp: any): string {
  const raw = String(emp?.joinDate || emp?.join_date || '').trim();
  if (/^\d{4}-\d{2}/.test(raw)) return raw.slice(0, 7);
  return shiftMonth(todayISO().slice(0, 7), -1);
}

export function SalaryCertificateModal({
  staffMember,
  staffList,
  calculateStaffMonth,
  onClose,
}: SalaryCertificateModalProps) {
  const [selectedStaffId, setSelectedStaffId] = useState<string>(String(staffMember?.id || ''));
  const activeEmp = useMemo(
    () => staffList.find((s) => String(s.id) === selectedStaffId) || staffMember,
    [staffList, selectedStaffId, staffMember]
  );

  const [certDate, setCertDate] = useState<string>(todayISO);
  const [salutation, setSalutation] = useState<'Mr.' | 'Ms.' | 'Mrs.' | ''>('Mr.');
  const [pronoun, setPronoun] = useState<'His' | 'Her' | 'Their'>('His');
  const [employeeName, setEmployeeName] = useState<string>(staffMember?.name || '');
  const [designation, setDesignation] = useState<string>(staffMember?.role || '');
  const [joinMonth, setJoinMonth] = useState<string>(() => extractJoinMonth(staffMember));

  const [periodPreset, setPeriodPreset] = useState<CertificatePeriodPreset>('last_3');
  const [includeCertMonth, setIncludeCertMonth] = useState<boolean>(false);
  const [respectJoinMonth, setRespectJoinMonth] = useState<boolean>(true);
  const [customFromMonth, setCustomFromMonth] = useState<string>(() =>
    shiftMonth(todayISO().slice(0, 7), -3)
  );
  const [customToMonth, setCustomToMonth] = useState<string>(() =>
    shiftMonth(todayISO().slice(0, 7), -1)
  );

  const [salaryBasis, setSalaryBasis] = useState<'netPay' | 'basic'>('netPay');
  const [includeTotalRow, setIncludeTotalRow] = useState<boolean>(false);
  const [purposeLine, setPurposeLine] = useState<string>(
    "This certificate is issued at the employee's request for official purposes."
  );
  const [signatoryName, setSignatoryName] = useState<string>('Pradip Radadiya');
  const [signatoryTitle, setSignatoryTitle] = useState<string>(
    'Managing Director / Authorized Signatory'
  );
  const [amountOverrides, setAmountOverrides] = useState<Record<string, number>>({});
  const [isDownloadingPdf, setIsDownloadingPdf] = useState(false);

  const handleStaffChange = (newId: string) => {
    setSelectedStaffId(newId);
    const nextEmp = staffList.find((s) => String(s.id) === newId);
    if (!nextEmp) return;
    setEmployeeName(nextEmp.name || '');
    setDesignation(nextEmp.role || '');
    setJoinMonth(extractJoinMonth(nextEmp));
    setAmountOverrides({});
  };

  const handleSalutationChange = (val: 'Mr.' | 'Ms.' | 'Mrs.' | '') => {
    setSalutation(val);
    if (val === 'Mr.') setPronoun('His');
    else if (val === 'Ms.' || val === 'Mrs.') setPronoun('Her');
    else setPronoun('Their');
  };

  const monthList = useMemo(() => {
    const certYm = /^\d{4}-\d{2}-\d{2}$/.test(certDate)
      ? certDate.slice(0, 7)
      : todayISO().slice(0, 7);
    const refEndYm = includeCertMonth ? certYm : shiftMonth(certYm, -1);

    let fromYm = refEndYm;
    let toYm = refEndYm;

    switch (periodPreset) {
      case 'last_1':
        fromYm = refEndYm;
        toYm = refEndYm;
        break;
      case 'last_3':
        fromYm = shiftMonth(refEndYm, -2);
        toYm = refEndYm;
        break;
      case 'last_6':
        fromYm = shiftMonth(refEndYm, -5);
        toYm = refEndYm;
        break;
      case 'last_12':
        fromYm = shiftMonth(refEndYm, -11);
        toYm = refEndYm;
        break;
      case 'current_fy': {
        const [ey, em] = refEndYm.split('-').map(Number);
        const fyStartYear = em >= 4 ? ey : ey - 1;
        fromYm = `${fyStartYear}-04`;
        toYm = refEndYm;
        break;
      }
      case 'since_joined':
        fromYm = /^\d{4}-\d{2}$/.test(joinMonth) ? joinMonth : refEndYm;
        toYm = refEndYm >= fromYm ? refEndYm : fromYm;
        break;
      case 'custom':
        fromYm = customFromMonth;
        toYm = customToMonth;
        break;
    }

    if (
      respectJoinMonth &&
      periodPreset !== 'custom' &&
      periodPreset !== 'since_joined' &&
      /^\d{4}-\d{2}$/.test(joinMonth) &&
      joinMonth > fromYm &&
      joinMonth <= toYm
    ) {
      fromYm = joinMonth;
    }

    return enumerateMonths(fromYm, toYm);
  }, [
    certDate,
    includeCertMonth,
    periodPreset,
    joinMonth,
    respectJoinMonth,
    customFromMonth,
    customToMonth,
  ]);

  const rows = useMemo(() => {
    return monthList.map((ym, idx) => {
      const calc = activeEmp ? calculateStaffMonth(activeEmp, ym) : { basic: 0, netPay: 0, deductions: 0, status: 'Pending' };
      const computedAmt = salaryBasis === 'basic' ? Number(calc.basic || 0) : Number(calc.netPay || 0);
      const hasOverride = Object.prototype.hasOwnProperty.call(amountOverrides, ym);
      const amount = hasOverride ? amountOverrides[ym] : computedAmt;
      return {
        srNo: String(idx + 1).padStart(2, '0'),
        monthKey: ym,
        label: formatMonthYear(ym),
        computedAmt,
        amount,
        hasOverride,
        status: calc.status,
      };
    });
  }, [monthList, activeEmp, calculateStaffMonth, salaryBasis, amountOverrides]);

  const totalAmount = useMemo(
    () => rows.reduce((sum, r) => sum + Number(r.amount || 0), 0),
    [rows]
  );

  const periodDescriptionPhrase = useMemo(() => {
    if (rows.length === 0) return 'for the selected period';
    const first = rows[0].label;
    const last = rows[rows.length - 1].label;

    if (periodPreset === 'since_joined') {
      return rows.length === 1
        ? `since joining (${first})`
        : `since joining (${first} to ${last})`;
    }
    if (periodPreset === 'current_fy') {
      return rows.length === 1 ? `for ${first}` : `from ${first} to ${last}`;
    }
    if (periodPreset === 'custom') {
      return rows.length === 1 ? `for ${first}` : `from ${first} to ${last}`;
    }
    if (rows.length === 1) {
      return periodPreset === 'last_1' ? 'for the last month' : `for ${first}`;
    }
    const word = NUMBER_WORDS_SMALL[rows.length] || String(rows.length);
    return `for the last ${word} months`;
  }, [rows, periodPreset]);

  const formattedDisplayName = `${salutation ? `${salutation} ` : ''}${employeeName.trim() || 'Employee'}`;
  const cleanDesignation = designation.trim() || 'Employee';
  const roleArticle = /^[aeiou]/i.test(cleanDesignation) ? 'an' : 'a';
  const joinLabel = /^\d{4}-\d{2}$/.test(joinMonth) ? formatMonthYear(joinMonth) : joinMonth || '—';

  const handleDownloadCertificate = async () => {
    if (rows.length === 0 || isDownloadingPdf) return;
    setIsDownloadingPdf(true);
    try {
    const esc = (v: any) =>
      String(v ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;');

    const tableRowsHtml = rows
      .map(
        (r) => `
          <tr>
            <td>${esc(r.srNo)}</td>
            <td>${esc(r.label)}</td>
            <td class="num">₹${esc(formatMoneyINR(r.amount))}</td>
          </tr>
        `
      )
      .join('');

    const totalRowHtml = includeTotalRow
      ? `
        <tr class="total-row">
          <td></td>
          <td>Total (${rows.length} ${rows.length === 1 ? 'Month' : 'Months'})</td>
          <td class="num">₹${esc(formatMoneyINR(totalAmount))}</td>
        </tr>
      `
      : '';

    const html = `<!doctype html><html><head><meta charset="utf-8" /><title>Salary Certificate - ${esc(
      employeeName
    )}</title>
      <style>
        @page { size: A4; margin: 18mm 18mm 16mm; }
        * { box-sizing: border-box; }
        html, body { height: 100%; margin: 0; padding: 0; }
        body {
          font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif;
          color: #1e293b;
          background: #ffffff;
          font-size: 13.5px;
          line-height: 1.6;
        }
        .sheet {
          max-width: 780px;
          margin: 0 auto;
          padding: 26px 32px 18px;
          min-height: 980px;
          display: flex;
          flex-direction: column;
        }
        .top-bar {
          display: flex;
          justify-content: space-between;
          align-items: flex-end;
          border-bottom: 2px solid #1e293b;
          padding-bottom: 10px;
        }
        .brand-main {
          font-size: 28px;
          font-weight: 900;
          letter-spacing: 0.5px;
          line-height: 1;
          color: #0f172a;
        }
        .brand-sub {
          font-size: 12px;
          font-weight: 800;
          letter-spacing: 0.8px;
          color: #0f172a;
          margin-top: 6px;
        }
        .doc-title {
          font-size: 17px;
          font-weight: 900;
          letter-spacing: 0.5px;
          text-align: right;
          color: #0f172a;
        }
        .doc-date {
          font-size: 12px;
          color: #475569;
          text-align: right;
          margin-top: 5px;
          font-weight: 500;
        }
        .heading {
          font-size: 14px;
          font-weight: 800;
          letter-spacing: 0.4px;
          color: #0f172a;
          margin: 30px 0 18px;
        }
        p.body-p {
          margin: 0 0 16px;
          color: #1e293b;
        }
        table {
          width: 100%;
          border-collapse: collapse;
          margin: 14px 0 22px;
          font-size: 13.5px;
        }
        thead { display: table-header-group; }
        tr { page-break-inside: avoid; }
        th {
          background: #f1f5f9;
          color: #0f172a;
          font-weight: 800;
          padding: 10px 12px;
          text-align: left;
          border-bottom: 1.5px solid #cbd5e1;
        }
        td {
          padding: 10px 12px;
          border-bottom: 1px solid #cbd5e1;
          color: #1e293b;
        }
        th.num, td.num {
          text-align: right;
          white-space: nowrap;
        }
        th.sr { width: 88px; }
        .total-row td {
          font-weight: 800;
          color: #0f172a;
          background: #f8fafc;
          border-top: 1.5px solid #94a3b8;
          border-bottom: 1.5px solid #94a3b8;
        }
        .sign-block {
          margin-top: 48px;
          text-align: right;
          page-break-inside: avoid;
        }
        .sign-for {
          font-size: 13.5px;
          font-weight: 800;
          color: #0f172a;
        }
        .sign-space {
          height: 54px;
        }
        .sign-name {
          font-size: 13.5px;
          font-weight: 800;
          color: #0f172a;
        }
        .sign-role {
          font-size: 11.5px;
          color: #475569;
          margin-top: 2px;
        }
        .page-footer {
          margin-top: auto;
          padding-top: 8px;
          border-top: 1px solid #cbd5e1;
          display: flex;
          justify-content: space-between;
          font-size: 11px;
          color: #64748b;
        }
        @media print {
          .sheet { padding: 0; }
        }
      </style></head><body>
      <div class="sheet">
        <div class="top-bar">
          <div>
            <div class="brand-main">ALPHA</div>
            <div class="brand-sub">CREATIVE HUB</div>
          </div>
          <div>
            <div class="doc-title">SALARY CERTIFICATE</div>
            <div class="doc-date">Date: ${esc(formatCertificateDate(certDate))}</div>
          </div>
        </div>

        <div class="heading">TO WHOM IT MAY CONCERN</div>

        <p class="body-p">
          This is to certify that ${esc(formattedDisplayName)} has been employed with Alpha Creative Hub as ${roleArticle} ${esc(
            cleanDesignation
          )} since ${esc(joinLabel)}.
        </p>

        <p class="body-p">
          ${esc(pronoun)} monthly salary details ${esc(periodDescriptionPhrase)} are as follows:
        </p>

        <table>
          <thead>
            <tr>
              <th class="sr">Sr. No.</th>
              <th>Salary Month</th>
              <th class="num">Amount (INR)</th>
            </tr>
          </thead>
          <tbody>
            ${tableRowsHtml}
            ${totalRowHtml}
          </tbody>
        </table>

        <p class="body-p">${esc(purposeLine.trim() || "This certificate is issued at the employee's request for official purposes.")}</p>

        <div class="sign-block">
          <div class="sign-for">For Alpha Creative Hub</div>
          <div class="sign-space"></div>
          <div class="sign-name">${esc(signatoryName.trim() || 'Pradip Radadiya')}</div>
          <div class="sign-role">${esc(signatoryTitle.trim() || 'Managing Director / Authorized Signatory')}</div>
        </div>

        <div class="page-footer">
          <span>Alpha Creative Hub | Surat, Gujarat</span>
          <span>www.alphacreativehub.com</span>
        </div>
      </div>
    </body></html>`;

      await downloadHtmlAsPdf(html, `Salary_Certificate_${employeeName || 'Employee'}.pdf`);
    } finally {
      setIsDownloadingPdf(false);
    }
  };

  const PERIOD_OPTIONS: { id: CertificatePeriodPreset; label: string }[] = [
    { id: 'last_1', label: 'Last Month' },
    { id: 'last_3', label: 'Last 3 Months' },
    { id: 'last_6', label: 'Last 6 Months' },
    { id: 'last_12', label: 'Last 12 Months' },
    { id: 'current_fy', label: 'Current FY' },
    { id: 'since_joined', label: 'Since Joined' },
    { id: 'custom', label: 'Custom Range' },
  ];

  const hasAnyOverride = Object.keys(amountOverrides).length > 0;

  return (
    <div className="fixed inset-0 z-[105] flex items-center justify-center p-4">
      <div className="absolute inset-0 bg-slate-900/50 backdrop-blur-sm" onClick={onClose} />
      <div className="relative bg-white/95 backdrop-blur-xl border border-white/60 rounded-3xl shadow-2xl w-full max-w-5xl max-h-[92dvh] flex flex-col overflow-hidden animate-in zoom-in-95 duration-200">
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-gray-200/60 bg-gradient-to-r from-indigo-50/70 to-white flex-shrink-0">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-2xl bg-indigo-600 text-white flex items-center justify-center shadow-md shadow-indigo-600/20">
              <FileCheck className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-lg font-extrabold text-gray-800">Salary Certificate Generator</h2>
              <p className="text-xs text-gray-500 font-medium">
                Customize period, employee details & print official Alpha Creative Hub Salary Certificate PDF
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 text-gray-500 hover:text-gray-800 hover:bg-gray-100 rounded-xl transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body: Left Controls + Right Live Certificate Preview */}
        <div className="flex-1 overflow-y-auto grid grid-cols-1 lg:grid-cols-12 divide-y lg:divide-y-0 lg:divide-x divide-gray-200/70">
          {/* Controls Column */}
          <div className="lg:col-span-5 p-5 space-y-4 bg-gray-50/40 overflow-y-auto">
            {/* Employee & Date */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-[11px] font-bold text-gray-600 uppercase tracking-wider mb-1">
                  Staff Member
                </label>
                <select
                  value={selectedStaffId}
                  onChange={(e) => handleStaffChange(e.target.value)}
                  className="w-full px-3 py-2 bg-white border border-gray-200 rounded-xl text-xs font-bold text-gray-800 focus:outline-none focus:ring-2 focus:ring-primary/30"
                >
                  {staffList.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name} ({s.role})
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-[11px] font-bold text-gray-600 uppercase tracking-wider mb-1">
                  Certificate Date
                </label>
                <input
                  type="date"
                  value={certDate}
                  onChange={(e) => setCertDate(e.target.value)}
                  className="w-full px-3 py-2 bg-white border border-gray-200 rounded-xl text-xs font-bold text-gray-800 focus:outline-none focus:ring-2 focus:ring-primary/30"
                />
              </div>
            </div>

            {/* Period Presets */}
            <div>
              <label className="block text-[11px] font-bold text-gray-600 uppercase tracking-wider mb-1.5 flex items-center gap-1.5">
                <Calendar className="w-3.5 h-3.5 text-indigo-600" /> Salary Period Range
              </label>
              <div className="flex flex-wrap gap-1.5">
                {PERIOD_OPTIONS.map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setPeriodPreset(opt.id)}
                    className={`px-2.5 py-1.5 rounded-xl text-[11px] font-bold border transition-all cursor-pointer ${
                      periodPreset === opt.id
                        ? 'bg-indigo-600 text-white border-indigo-600 shadow-sm'
                        : 'bg-white text-gray-700 border-gray-200 hover:bg-gray-100'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>

              {periodPreset === 'custom' ? (
                <div className="grid grid-cols-2 gap-2.5 mt-2.5 bg-white p-3 rounded-2xl border border-indigo-100">
                  <div>
                    <label className="block text-[10px] font-bold text-gray-500 uppercase mb-1">
                      From Month
                    </label>
                    <input
                      type="month"
                      value={customFromMonth}
                      onChange={(e) => setCustomFromMonth(e.target.value)}
                      className="w-full px-2.5 py-1.5 bg-gray-50 border border-gray-200 rounded-lg text-xs font-bold text-gray-800"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-bold text-gray-500 uppercase mb-1">
                      To Month
                    </label>
                    <input
                      type="month"
                      value={customToMonth}
                      onChange={(e) => setCustomToMonth(e.target.value)}
                      className="w-full px-2.5 py-1.5 bg-gray-50 border border-gray-200 rounded-lg text-xs font-bold text-gray-800"
                    />
                  </div>
                </div>
              ) : (
                <div className="flex flex-wrap gap-3 mt-2 text-[11px] text-gray-600 font-medium">
                  <label className="inline-flex items-center gap-1.5 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={includeCertMonth}
                      onChange={(e) => setIncludeCertMonth(e.target.checked)}
                      className="rounded border-gray-300 text-indigo-600 focus:ring-indigo-500"
                    />
                    Include certificate month
                  </label>
                  {periodPreset !== 'since_joined' && (
                    <label className="inline-flex items-center gap-1.5 cursor-pointer select-none">
                      <input
                        type="checkbox"
                        checked={respectJoinMonth}
                        onChange={(e) => setRespectJoinMonth(e.target.checked)}
                        className="rounded border-gray-300 text-indigo-600 focus:ring-indigo-500"
                      />
                      Start from joining month
                    </label>
                  )}
                </div>
              )}
            </div>

            {/* Salary Basis & Display Options */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-[11px] font-bold text-gray-600 uppercase tracking-wider mb-1">
                  Salary Amount Basis
                </label>
                <div className="grid grid-cols-2 bg-white p-1 rounded-xl border border-gray-200">
                  <button
                    type="button"
                    onClick={() => {
                      setSalaryBasis('netPay');
                      setAmountOverrides({});
                    }}
                    className={`py-1 rounded-lg text-[11px] font-bold transition-all cursor-pointer ${
                      salaryBasis === 'netPay' ? 'bg-indigo-600 text-white' : 'text-gray-600 hover:bg-gray-50'
                    }`}
                  >
                    Net Salary
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setSalaryBasis('basic');
                      setAmountOverrides({});
                    }}
                    className={`py-1 rounded-lg text-[11px] font-bold transition-all cursor-pointer ${
                      salaryBasis === 'basic' ? 'bg-indigo-600 text-white' : 'text-gray-600 hover:bg-gray-50'
                    }`}
                  >
                    Basic / Gross
                  </button>
                </div>
              </div>
              <div className="flex items-end pb-1">
                <label className="inline-flex items-center gap-2 text-xs font-bold text-gray-700 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={includeTotalRow}
                    onChange={(e) => setIncludeTotalRow(e.target.checked)}
                    className="rounded border-gray-300 text-indigo-600 focus:ring-indigo-500"
                  />
                  Show Total row in table
                </label>
              </div>
            </div>

            {/* Employee Certificate Details */}
            <div className="space-y-2.5 pt-2 border-t border-gray-200/70">
              <div className="grid grid-cols-12 gap-2">
                <div className="col-span-4">
                  <label className="block text-[10px] font-bold text-gray-500 uppercase mb-1">Title</label>
                  <select
                    value={salutation}
                    onChange={(e) => handleSalutationChange(e.target.value as any)}
                    className="w-full px-2.5 py-1.5 bg-white border border-gray-200 rounded-xl text-xs font-bold text-gray-800"
                  >
                    <option value="Mr.">Mr.</option>
                    <option value="Ms.">Ms.</option>
                    <option value="Mrs.">Mrs.</option>
                    <option value="">None</option>
                  </select>
                </div>
                <div className="col-span-8">
                  <label className="block text-[10px] font-bold text-gray-500 uppercase mb-1">
                    Full Name on Certificate
                  </label>
                  <input
                    type="text"
                    value={employeeName}
                    onChange={(e) => setEmployeeName(e.target.value)}
                    className="w-full px-3 py-1.5 bg-white border border-gray-200 rounded-xl text-xs font-bold text-gray-800"
                  />
                </div>
              </div>

              <div className="grid grid-cols-12 gap-2">
                <div className="col-span-6">
                  <label className="block text-[10px] font-bold text-gray-500 uppercase mb-1">
                    Designation
                  </label>
                  <input
                    type="text"
                    value={designation}
                    onChange={(e) => setDesignation(e.target.value)}
                    className="w-full px-3 py-1.5 bg-white border border-gray-200 rounded-xl text-xs font-bold text-gray-800"
                  />
                </div>
                <div className="col-span-4">
                  <label className="block text-[10px] font-bold text-gray-500 uppercase mb-1">
                    Joined Month
                  </label>
                  <input
                    type="month"
                    value={joinMonth}
                    onChange={(e) => setJoinMonth(e.target.value)}
                    className="w-full px-2 py-1.5 bg-white border border-gray-200 rounded-xl text-xs font-bold text-gray-800"
                  />
                </div>
                <div className="col-span-2">
                  <label className="block text-[10px] font-bold text-gray-500 uppercase mb-1">Pronoun</label>
                  <select
                    value={pronoun}
                    onChange={(e) => setPronoun(e.target.value as any)}
                    className="w-full px-1.5 py-1.5 bg-white border border-gray-200 rounded-xl text-xs font-bold text-gray-800"
                  >
                    <option value="His">His</option>
                    <option value="Her">Her</option>
                    <option value="Their">Their</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-[10px] font-bold text-gray-500 uppercase mb-1">
                  Closing / Purpose Line
                </label>
                <input
                  type="text"
                  value={purposeLine}
                  onChange={(e) => setPurposeLine(e.target.value)}
                  className="w-full px-3 py-1.5 bg-white border border-gray-200 rounded-xl text-xs font-medium text-gray-800"
                />
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-[10px] font-bold text-gray-500 uppercase mb-1">
                    Signatory Name
                  </label>
                  <input
                    type="text"
                    value={signatoryName}
                    onChange={(e) => setSignatoryName(e.target.value)}
                    className="w-full px-3 py-1.5 bg-white border border-gray-200 rounded-xl text-xs font-bold text-gray-800"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-bold text-gray-500 uppercase mb-1">
                    Signatory Title
                  </label>
                  <input
                    type="text"
                    value={signatoryTitle}
                    onChange={(e) => setSignatoryTitle(e.target.value)}
                    className="w-full px-3 py-1.5 bg-white border border-gray-200 rounded-xl text-xs font-medium text-gray-800"
                  />
                </div>
              </div>
            </div>
          </div>

          {/* Live Document Preview Column */}
          <div className="lg:col-span-7 p-5 sm:p-6 bg-slate-100/70 overflow-y-auto flex flex-col items-center">
            <div className="w-full flex items-center justify-between mb-2.5 text-[11px] text-gray-500 font-semibold">
              <span>Live Preview ({rows.length} {rows.length === 1 ? 'month' : 'months'}) — click any amount to adjust before printing</span>
              {hasAnyOverride && (
                <button
                  type="button"
                  onClick={() => setAmountOverrides({})}
                  className="inline-flex items-center gap-1 text-indigo-600 hover:text-indigo-800 font-bold cursor-pointer"
                >
                  <RotateCcw className="w-3 h-3" /> Reset Amounts
                </button>
              )}
            </div>

            <div className="w-full bg-white rounded-xl shadow-md border border-gray-200/80 p-6 sm:p-8 text-slate-800 text-xs leading-relaxed">
              {/* Top Header */}
              <div className="flex items-end justify-between border-b-2 border-slate-800 pb-2.5">
                <div>
                  <div className="text-2xl font-black tracking-wide leading-none text-slate-900">ALPHA</div>
                  <div className="text-[11px] font-extrabold tracking-wider text-slate-900 mt-1">
                    CREATIVE HUB
                  </div>
                </div>
                <div className="text-right">
                  <div className="text-sm font-black tracking-wide text-slate-900">SALARY CERTIFICATE</div>
                  <div className="text-[11px] text-slate-500 font-medium mt-0.5">
                    Date: {formatCertificateDate(certDate)}
                  </div>
                </div>
              </div>

              <div className="text-xs font-extrabold tracking-wide text-slate-900 mt-6 mb-3">
                TO WHOM IT MAY CONCERN
              </div>

              <p className="mb-3 text-slate-800">
                This is to certify that {formattedDisplayName} has been employed with Alpha Creative Hub as{' '}
                {roleArticle} {cleanDesignation} since {joinLabel}.
              </p>

              <p className="mb-3 text-slate-800">
                {pronoun} monthly salary details {periodDescriptionPhrase} are as follows:
              </p>

              {rows.length > 0 ? (
                <div className="overflow-hidden border-t border-slate-200 my-3">
                  <table className="w-full border-collapse text-xs">
                    <thead>
                      <tr className="bg-slate-100 text-slate-900 border-b border-slate-300">
                        <th className="py-2 px-2.5 text-left font-extrabold w-16">Sr. No.</th>
                        <th className="py-2 px-2.5 text-left font-extrabold">Salary Month</th>
                        <th className="py-2 px-2.5 text-right font-extrabold">Amount (INR)</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200">
                      {rows.map((r) => (
                        <tr key={r.monthKey} className="hover:bg-slate-50/80">
                          <td className="py-2 px-2.5 font-medium text-slate-700">{r.srNo}</td>
                          <td className="py-2 px-2.5 font-medium text-slate-800">{r.label}</td>
                          <td className="py-1.5 px-2.5 text-right">
                            <div className="inline-flex items-center justify-end gap-0.5">
                              <IndianRupee className="w-3 h-3 text-slate-500" />
                              <input
                                type="number"
                                min="0"
                                step="1"
                                value={r.amount}
                                onChange={(e) => {
                                  const val = Math.max(0, parseFloat(e.target.value) || 0);
                                  setAmountOverrides((prev) => ({ ...prev, [r.monthKey]: val }));
                                }}
                                className={`w-24 text-right font-semibold bg-transparent border-b border-transparent hover:border-slate-300 focus:border-indigo-500 focus:outline-none py-0.5 ${
                                  r.hasOverride ? 'text-indigo-700' : 'text-slate-800'
                                }`}
                              />
                            </div>
                          </td>
                        </tr>
                      ))}
                      {includeTotalRow && (
                        <tr className="bg-slate-50 font-extrabold text-slate-900 border-t border-slate-400">
                          <td className="py-2 px-2.5"></td>
                          <td className="py-2 px-2.5">
                            Total ({rows.length} {rows.length === 1 ? 'Month' : 'Months'})
                          </td>
                          <td className="py-2 px-2.5 text-right">₹{formatMoneyINR(totalAmount)}</td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
              ) : (
                <div className="my-4 p-4 rounded-xl bg-amber-50 border border-amber-200 text-amber-800 text-xs font-semibold text-center">
                  No months in the selected range. Ensure "From Month" is on or before "To Month".
                </div>
              )}

              <p className="mt-3 text-slate-800">{purposeLine}</p>

              <div className="mt-10 text-right">
                <div className="font-extrabold text-slate-900">For Alpha Creative Hub</div>
                <div className="h-10" />
                <div className="font-extrabold text-slate-900">{signatoryName}</div>
                <div className="text-[11px] text-slate-500">{signatoryTitle}</div>
              </div>

              <div className="mt-8 pt-2 border-t border-slate-300 flex justify-between text-[10px] text-slate-500">
                <span>Alpha Creative Hub | Surat, Gujarat</span>
                <span>www.alphacreativehub.com</span>
              </div>
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className="px-6 py-4 border-t border-gray-200/60 bg-gray-50/70 flex items-center justify-between gap-3 flex-shrink-0">
          <div className="text-xs text-gray-500 font-medium hidden sm:block">
            {rows.length > 0 && (
              <>
                Showing <span className="font-bold text-gray-700">{rows[0].label}</span>
                {rows.length > 1 && (
                  <>
                    {' '}to <span className="font-bold text-gray-700">{rows[rows.length - 1].label}</span>
                  </>
                )}{' '}
                • Total: <span className="font-bold text-emerald-700">₹{formatMoneyINR(totalAmount)}</span>
              </>
            )}
          </div>
          <div className="flex items-center gap-3 ml-auto">
            <button
              type="button"
              onClick={onClose}
              className="px-5 py-2.5 text-sm font-bold text-gray-600 hover:text-gray-800 hover:bg-gray-200 rounded-xl transition-all"
            >
              Close
            </button>
            <button
              type="button"
              disabled={rows.length === 0 || isDownloadingPdf}
              onClick={handleDownloadCertificate}
              className="px-5 py-2.5 bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 disabled:cursor-not-allowed text-white rounded-xl text-sm font-bold shadow-lg shadow-indigo-600/20 hover:shadow-xl hover:shadow-indigo-600/30 transition-all hover:-translate-y-0.5 flex items-center gap-2 cursor-pointer"
            >
              {isDownloadingPdf ? <Loader2 className="w-4 h-4 animate-spin" /> : <Download className="w-4 h-4" />}
              {isDownloadingPdf ? 'Generating PDF...' : 'Download PDF'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
