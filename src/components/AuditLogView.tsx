import React, { useMemo, useState } from 'react';
import { Search, ShieldAlert, CheckCircle2, Info, AlertTriangle } from 'lucide-react';
import { useFest } from '../context/FestContext';
import { AuditEventType } from '../types/fest';
import { formatBdtDateTime } from '../utils/bdtTime';

export const AuditLogView: React.FC = () => {
  const { auditLogs } = useFest();
  const [query, setQuery] = useState('');
  const [eventFilter, setEventFilter] = useState<'ALL' | AuditEventType>('ALL');

  const filteredLogs = useMemo(() => {
    const q = query.trim().toLowerCase();
    return auditLogs.filter((log) => {
      if (eventFilter !== 'ALL' && log.eventType !== eventFilter) return false;
      if (!q) return true;
      return (
        log.actorName.toLowerCase().includes(q) ||
        log.details.toLowerCase().includes(q) ||
        (log.tokenNumber && log.tokenNumber.toLowerCase().includes(q)) ||
        (log.counterName && log.counterName.toLowerCase().includes(q)) ||
        log.ipAddress.toLowerCase().includes(q)
      );
    });
  }, [auditLogs, query, eventFilter]);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-slate-900 tracking-tight">
          Forensic Audit &amp; Security Log
        </h1>
        <p className="text-sm text-slate-600 mt-0.5">
          Immutable log of logins, logouts, QR scans, blocked duplicate attempts, counters,
          operators, and IP addresses.
        </p>
      </div>

      <div className="bg-white border border-slate-200 rounded-lg p-4 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="relative flex-1 max-w-xl">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            aria-label="Search audit logs"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search by Operator, Token, Counter, Details, or IP Address..."
            className="w-full pl-9 pr-3 py-2 bg-slate-50 border border-slate-300 rounded-md text-sm"
          />
        </div>

        <select
          aria-label="Filter by audit event type"
          value={eventFilter}
          onChange={(e) => setEventFilter(e.target.value as 'ALL' | AuditEventType)}
          className="px-3 py-2 bg-white border border-slate-300 rounded-md text-xs font-medium text-slate-800"
        >
          <option value="ALL">All Event Types</option>
          <option value="DUPLICATE_ATTEMPT">Duplicate Attempts</option>
          <option value="QR_SCAN_SUCCESS">QR Scan Success</option>
          <option value="JUDGE_AUTO_VERIFY">Judge Auto-Verify</option>
          <option value="GUEST_AUTO_VERIFY">Guest Auto-Verify</option>
          <option value="INVALID_QR">Invalid QR</option>
          <option value="BULK_IMPORT">Bulk Import</option>
          <option value="BULK_ROLLBACK">Bulk Rollback</option>
          <option value="LOGIN">Logins</option>
          <option value="LOGOUT">Logouts</option>
        </select>
      </div>

      <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-sm">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-xs font-medium text-slate-600">
                <th className="py-3 px-4">Timestamp (BDT)</th>
                <th className="py-3 px-4">Event</th>
                <th className="py-3 px-4">Operator &amp; Role</th>
                <th className="py-3 px-4">Counter / Token</th>
                <th className="py-3 px-4">IP Address</th>
                <th className="py-3 px-4">Details</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {filteredLogs.map((log) => (
                <tr
                  key={log.id}
                  className={log.severity === 'CRITICAL' ? 'bg-red-50/40' : 'hover:bg-slate-50/70'}
                >
                  <td className="py-3 px-4 font-mono text-xs text-slate-600 whitespace-nowrap tabular-nums">
                    {formatBdtDateTime(log.createdAt, { includeSeconds: true })}
                  </td>
                  <td className="py-3 px-4 whitespace-nowrap">
                    <span
                      className={`inline-flex items-center gap-1.5 text-xs font-semibold ${
                        log.severity === 'CRITICAL'
                          ? 'text-red-700'
                          : log.severity === 'SUCCESS'
                          ? 'text-emerald-700'
                          : log.severity === 'WARNING'
                          ? 'text-amber-700'
                          : 'text-slate-700'
                      }`}
                    >
                      {log.severity === 'CRITICAL' ? (
                        <ShieldAlert className="w-3.5 h-3.5" />
                      ) : log.severity === 'SUCCESS' ? (
                        <CheckCircle2 className="w-3.5 h-3.5" />
                      ) : log.severity === 'WARNING' ? (
                        <AlertTriangle className="w-3.5 h-3.5" />
                      ) : (
                        <Info className="w-3.5 h-3.5" />
                      )}
                      {log.eventType}
                    </span>
                  </td>
                  <td className="py-3 px-4 text-xs">
                    <p className="font-medium text-slate-900">{log.actorName}</p>
                    <p className="text-slate-500">{log.actorRole}</p>
                  </td>
                  <td className="py-3 px-4 text-xs font-mono text-slate-700">
                    <p>{log.counterName || 'System'}</p>
                    {log.tokenNumber && <p className="text-slate-500">{log.tokenNumber}</p>}
                  </td>
                  <td className="py-3 px-4 font-mono text-xs text-slate-600 whitespace-nowrap">
                    {log.ipAddress}
                  </td>
                  <td className="py-3 px-4 text-xs text-slate-700 max-w-md">{log.details}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
