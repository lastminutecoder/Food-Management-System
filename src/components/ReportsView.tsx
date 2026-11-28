import React, { useMemo, useState } from 'react';
import * as XLSX from 'xlsx';
import { jsPDF } from 'jspdf';
import { Download, FileSpreadsheet, FileText } from 'lucide-react';
import { useFest } from '../context/FestContext';
import { TokenCategory } from '../types/fest';
import { formatBdtDateTime, formatBdtTime } from '../utils/bdtTime';
import {
  getEffectiveEventName,
  getEffectiveEventSubtitle,
  sanitizeEventSlug,
} from '../utils/eventBranding';

type ReportKind = 'counter' | 'category' | 'time' | 'daily' | 'final';

export const ReportsView: React.FC = () => {
  const { counters, stats, collections, tokens, guestQuotas, settings } = useFest();
  const [reportType, setReportType] = useState<ReportKind>('counter');

  const reportData = useMemo(() => {
    if (reportType === 'counter') {
      return {
        title: 'Counter-Wise Distribution Report',
        headers: ['Code', 'Counter Name', 'Operator', 'Allocated', 'Served', 'Remaining', 'Duplicates'],
        rows: counters.map((c) => [
          c.code,
          c.name,
          c.operatorName || 'Unassigned',
          String(c.allocatedMeals),
          String(c.servedCount),
          String(Math.max(c.allocatedMeals - c.servedCount, 0)),
          String(c.duplicateAttempts),
        ]),
      };
    }

    if (reportType === 'category') {
      const cats: TokenCategory[] = [
        'Participant',
        'Judge',
        'Guest',
        'Volunteer',
        'Staff',
        'Cleaner',
      ];
      return {
        title: 'Category-Wise Allocation & Consumption Report',
        headers: ['Category', 'Registered', 'Served', 'Pending', 'Cancelled', 'Completion %'],
        rows: cats.map((cat) => {
          const s = stats.categoryStats[cat];
          const pct = s.registered > 0 ? Math.round((s.served / s.registered) * 100) : 0;
          return [
            cat,
            String(s.registered),
            String(s.served),
            String(s.pending),
            String(s.cancelled),
            `${pct}%`,
          ];
        }),
      };
    }

    if (reportType === 'time') {
      return {
        title: 'Hourly Time-Slot Distribution Report',
        headers: ['Time Window', 'Meals Served', 'Share of Total'],
        rows: stats.hourlyTrend.map((h) => [
          h.hour,
          String(h.count),
          stats.totalServed > 0 ? `${Math.round((h.count / stats.totalServed) * 100)}%` : '0%',
        ]),
      };
    }

    if (reportType === 'daily') {
      return {
        title: `Daily Meal Ledger (${settings.eventDate})`,
        headers: ['Time (BDT)', 'Token', 'Person Name', 'Category', 'Counter', 'Mode', 'Operator'],
        rows: collections.map((col) => [
          formatBdtTime(col.collectedAt, { includeSeconds: false }),
          col.tokenNumber,
          col.personName,
          col.category,
          col.counterName,
          col.verificationMode === 'NAME_AUTO_VERIFY' ? 'Name Auto-Verify' : 'QR Scan',
          col.operatorName,
        ]),
      };
    }

    // Final Event Report
    return {
      title: 'Final Event Executive Summary Report',
      headers: ['Metric', 'Value', 'Notes'],
      rows: [
        ['Event Name', settings.eventName, `Date: ${settings.eventDate}`],
        ['Total Registered Tokens', String(tokens.length), 'Across all 6 personnel categories'],
        ['Total Meals Served', String(stats.totalServed), 'Single-use verified'],
        ['Remaining Counter Stock', String(stats.remainingMeals), `${counters.length} active counters`],
        ['Blocked Duplicate Attempts', String(stats.duplicateAttempts), 'Zero double-collection enforced'],
        ...guestQuotas.map((g) => [
          `${g.guestTier} Attendance`,
          `${g.actualAttendance} (Served: ${g.foodServed})`,
          `Expected ${g.minExpected}-${g.maxExpected}`,
        ]),
      ],
    };
  }, [reportType, counters, stats, collections, tokens.length, guestQuotas, settings]);

  const eventName = getEffectiveEventName(settings);
  const eventSubtitle = getEffectiveEventSubtitle(settings);
  const eventSlug = sanitizeEventSlug(eventName);

  const exportCsv = () => {
    const lines = [
      reportData.headers.join(','),
      ...reportData.rows.map((r) => r.map((cell) => `"${cell.replace(/"/g, '""')}"`).join(',')),
    ];
    const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${eventSlug}_${reportType}_report.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const exportExcel = () => {
    const aoa = [reportData.headers, ...reportData.rows];
    const ws = XLSX.utils.aoa_to_sheet(aoa);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Event Report');
    XLSX.writeFile(wb, `${eventSlug}_${reportType}_report.xlsx`);
  };

  const exportPdf = () => {
    const doc = new jsPDF({ orientation: 'landscape' });
    doc.setFontSize(14);
    doc.text(`${eventName} - ${eventSubtitle}`, 14, 16);
    doc.setFontSize(11);
    doc.text(reportData.title, 14, 24);
    doc.setFontSize(9);
    doc.text(`Generated: ${formatBdtDateTime(new Date(), { includeSeconds: true })}`, 14, 30);

    let y = 40;
    doc.setFont('helvetica', 'bold');
    doc.text(reportData.headers.join('  |  '), 14, y);
    y += 7;
    doc.setFont('helvetica', 'normal');
    for (const row of reportData.rows) {
      if (y > 190) {
        doc.addPage();
        y = 20;
      }
      doc.text(row.join('  |  ').slice(0, 140), 14, y);
      y += 6;
    }
    doc.save(`${eventSlug}_${reportType}_report.pdf`);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 tracking-tight">
            Reports &amp; Multi-Format Exports
          </h1>
          <p className="text-sm text-slate-600 mt-0.5">
            Generate Counter, Category, Time, Daily, and Final Event reports in PDF, Excel, or CSV.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={exportPdf}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-[#0A192F] text-white text-xs font-medium rounded-md hover:bg-slate-800 cursor-pointer"
          >
            <FileText className="w-3.5 h-3.5" />
            Export PDF
          </button>
          <button
            type="button"
            onClick={exportExcel}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-emerald-700 text-white text-xs font-medium rounded-md hover:bg-emerald-800 cursor-pointer"
          >
            <FileSpreadsheet className="w-3.5 h-3.5" />
            Export Excel (.xlsx)
          </button>
          <button
            type="button"
            onClick={exportCsv}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 border border-slate-300 bg-white text-slate-700 text-xs font-medium rounded-md hover:bg-slate-50 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            Export CSV
          </button>
        </div>
      </div>

      {/* Report Selector Tabs */}
      <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-200/70 rounded-md w-fit">
        {(
          [
            { id: 'counter', label: 'Counter Report' },
            { id: 'category', label: 'Category Report' },
            { id: 'time', label: 'Time Report' },
            { id: 'daily', label: 'Daily Report' },
            { id: 'final', label: 'Final Event Report' },
          ] as const
        ).map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setReportType(tab.id)}
            className={`px-3 py-1.5 text-xs font-medium rounded transition-colors cursor-pointer ${
              reportType === tab.id
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* Report Table Preview */}
      <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
          <h2 className="text-base font-semibold text-slate-900">{reportData.title}</h2>
          <span className="text-xs font-mono text-slate-500">
            {reportData.rows.length} rows
          </span>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-sm">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-xs font-medium text-slate-600">
                {reportData.headers.map((h) => (
                  <th key={h} className="py-3 px-4">
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {reportData.rows.map((row, idx) => (
                <tr key={idx} className="hover:bg-slate-50/70">
                  {row.map((cell, cIdx) => (
                    <td
                      key={cIdx}
                      className={`py-2.5 px-4 text-xs ${
                        cIdx === 0 ? 'font-medium text-slate-900' : 'text-slate-700 font-mono'
                      }`}
                    >
                      {cell}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
