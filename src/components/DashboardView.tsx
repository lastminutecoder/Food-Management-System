import React from 'react';
import { QrCode, ShieldAlert, CheckCircle2, Clock, Utensils } from 'lucide-react';
import { useFest } from '../context/FestContext';
import { TokenCategory } from '../types/fest';
import { canAccessPage } from '../utils/foodEngine';
import { formatBdtTime } from '../utils/bdtTime';

const CATEGORY_ORDER: TokenCategory[] = [
  'Participant',
  'Judge',
  'Guest',
  'Volunteer',
  'Staff',
  'Cleaner',
];

export const DashboardView: React.FC = () => {
  const { currentUser, stats, counters, collections, auditLogs, setActivePage } = useFest();

  if (!currentUser) return null;

  const maxHourly = Math.max(...stats.hourlyTrend.map((h) => h.count), 1);
  const maxCounterServed = Math.max(...counters.map((c) => c.servedCount), 1);

  const recentIncidents = auditLogs
    .filter((l) => l.eventType === 'DUPLICATE_ATTEMPT' || l.eventType === 'QR_SCAN_SUCCESS' || l.eventType === 'JUDGE_AUTO_VERIFY' || l.eventType === 'GUEST_AUTO_VERIFY')
    .slice(0, 6);

  return (
    <div className="space-y-6">
      {/* Header Row */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 tracking-tight">
            Live Food Operations Overview
          </h1>
          <p className="text-sm text-slate-600 mt-0.5">
            Real-time token utilization, counter throughput, and duplicate prevention telemetry.
          </p>
        </div>

        {canAccessPage(currentUser.role, 'scanner') && (
          <button
            type="button"
            onClick={() => setActivePage('scanner')}
            className="inline-flex items-center gap-2 px-4 py-2.5 bg-emerald-700 text-white text-sm font-medium rounded-md hover:bg-emerald-800 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <QrCode className="w-4 h-4" />
            Launch QR Scanner
          </button>
        )}
      </div>

      {/* Primary KPI Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
        <div className="bg-white border border-slate-200 rounded-lg p-4">
          <div className="flex items-center justify-between text-slate-500 text-xs font-medium">
            <span>Total Registered</span>
            <Utensils className="w-4 h-4 text-slate-400" />
          </div>
          <p
            data-testid="kpi-registered"
            className="font-mono text-2xl font-semibold text-slate-900 mt-2 tabular-nums"
          >
            {stats.totalRegistered}
          </p>
          <p className="text-xs text-slate-500 mt-1">Issued meal tokens</p>
        </div>

        <div className="bg-white border border-slate-200 rounded-lg p-4">
          <div className="flex items-center justify-between text-slate-500 text-xs font-medium">
            <span>Total Served</span>
            <CheckCircle2 className="w-4 h-4 text-emerald-700" />
          </div>
          <p
            data-testid="kpi-served"
            className="font-mono text-2xl font-semibold text-emerald-700 mt-2 tabular-nums"
          >
            {stats.totalServed}
          </p>
          <p className="text-xs text-slate-500 mt-1">
            {stats.totalRegistered > 0
              ? `${Math.round((stats.totalServed / stats.totalRegistered) * 100)}% completion`
              : '0% completion'}
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-lg p-4">
          <div className="flex items-center justify-between text-slate-500 text-xs font-medium">
            <span>Pending Tokens</span>
            <Clock className="w-4 h-4 text-amber-600" />
          </div>
          <p
            data-testid="kpi-pending"
            className="font-mono text-2xl font-semibold text-amber-700 mt-2 tabular-nums"
          >
            {stats.totalPending}
          </p>
          <p className="text-xs text-slate-500 mt-1">Awaiting distribution</p>
        </div>

        <div className="bg-white border border-slate-200 rounded-lg p-4">
          <div className="flex items-center justify-between text-slate-500 text-xs font-medium">
            <span>Remaining Counter Stock</span>
            <Utensils className="w-4 h-4 text-slate-400" />
          </div>
          <p
            data-testid="kpi-remaining"
            className="font-mono text-2xl font-semibold text-[#0A192F] mt-2 tabular-nums"
          >
            {stats.remainingMeals}
          </p>
          <p className="text-xs text-slate-500 mt-1">Across {counters.length} counters</p>
        </div>

        <div className="bg-white border border-slate-200 rounded-lg p-4">
          <div className="flex items-center justify-between text-slate-500 text-xs font-medium">
            <span>Duplicate Attempts</span>
            <ShieldAlert className="w-4 h-4 text-red-600" />
          </div>
          <p
            data-testid="kpi-duplicates"
            className="font-mono text-2xl font-semibold text-red-700 mt-2 tabular-nums"
          >
            {stats.duplicateAttempts}
          </p>
          <p className="text-xs text-slate-500 mt-1">Blocked replay scans</p>
        </div>
      </div>

      {/* Category Served Breakdown */}
      <div className="bg-white border border-slate-200 rounded-lg p-5">
        <div className="flex items-center justify-between mb-4">
          <h2 className="text-base font-semibold text-slate-900">
            Category-Wise Food Distribution
          </h2>
          <span className="text-xs text-slate-500 font-mono">
            {collections.length} verified transactions
          </span>
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-4">
          {CATEGORY_ORDER.map((cat) => {
            const c = stats.categoryStats[cat];
            const pct = c.registered > 0 ? Math.round((c.served / c.registered) * 100) : 0;
            return (
              <div key={cat} className="p-3 bg-slate-50/80 rounded-md">
                <p className="text-xs font-medium text-slate-600">{cat} Served</p>
                <p className="font-mono text-xl font-semibold text-slate-900 mt-1 tabular-nums">
                  {c.served}{' '}
                  <span className="text-xs font-normal text-slate-500">/ {c.registered}</span>
                </p>
                <div className="w-full h-1.5 bg-slate-200 rounded-sm mt-2 overflow-hidden">
                  <div
                    className="h-full bg-emerald-700 transition-all"
                    style={{ width: `${pct}%` }}
                  />
                </div>
                <p className="text-xs text-slate-500 mt-1.5 font-mono tabular-nums">
                  {c.pending} pending · {pct}%
                </p>
              </div>
            );
          })}
        </div>
      </div>

      {/* Real-Time Charts Row */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Counter-Wise Served Chart */}
        <div className="bg-white border border-slate-200 rounded-lg p-5">
          <h2 className="text-base font-semibold text-slate-900 mb-1">
            Counter-Wise Served &amp; Remaining
          </h2>
          <p className="text-xs text-slate-500 mb-4">
            Live meal throughput and blocked duplicate count per serving wing
          </p>
          <div className="space-y-3.5">
            {counters.map((counter) => {
              const widthPct = Math.round((counter.servedCount / maxCounterServed) * 100);
              const remaining = Math.max(counter.allocatedMeals - counter.servedCount, 0);
              return (
                <div key={counter.id}>
                  <div className="flex items-center justify-between text-xs mb-1">
                    <span className="font-medium text-slate-800 truncate pr-2">
                      {counter.code} · {counter.name}
                    </span>
                    <span className="font-mono text-slate-600 tabular-nums shrink-0">
                      {counter.servedCount} served · {remaining} left ·{' '}
                      <span className="text-red-700">{counter.duplicateAttempts} dup</span>
                    </span>
                  </div>
                  <div className="w-full h-2.5 bg-slate-100 border border-slate-200 rounded-sm overflow-hidden">
                    <div
                      className="h-full bg-[#0A192F] transition-all"
                      style={{ width: `${Math.max(widthPct, 4)}%` }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* Hourly Verification Velocity Chart */}
        <div className="bg-white border border-slate-200 rounded-lg p-5 flex flex-col justify-between">
          <div>
            <h2 className="text-base font-semibold text-slate-900 mb-1">
              Hourly Distribution Velocity (BDT)
            </h2>
            <p className="text-xs text-slate-500 mb-4">
              Verified meals served across festival hours (Asia/Dhaka · UTC+6)
            </p>
          </div>
          <div className="h-48 flex items-end gap-3 pt-4 border-b border-slate-200">
            {stats.hourlyTrend.map((slot) => {
              const heightPct = Math.round((slot.count / maxHourly) * 100);
              return (
                <div key={slot.hour} className="flex-1 flex flex-col items-center justify-end h-full">
                  <span className="text-xs font-mono text-slate-700 tabular-nums mb-1">
                    {slot.count}
                  </span>
                  <div className="w-full max-w-[36px] flex items-end h-32">
                    <div
                      className="w-full bg-emerald-700 rounded-t-sm transition-all"
                      style={{ height: `${Math.max(heightPct, slot.count > 0 ? 12 : 3)}%` }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
          <div className="flex items-center justify-between gap-3 pt-2">
            {stats.hourlyTrend.map((slot) => (
              <span
                key={slot.hour}
                className="flex-1 text-center text-xs font-mono text-slate-500 tabular-nums"
              >
                {slot.hour}
              </span>
            ))}
          </div>
        </div>
      </div>

      {/* Live Counter & Security Activity Table */}
      <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
          <h2 className="text-base font-semibold text-slate-900">
            Recent Verification &amp; Duplicate Attempt Feed
          </h2>
          {canAccessPage(currentUser.role, 'audit-log') && (
            <button
              type="button"
              onClick={() => setActivePage('audit-log')}
              className="text-xs font-medium text-emerald-700 hover:text-emerald-800 cursor-pointer"
            >
              View Full Audit Log
            </button>
          )}
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-sm">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-xs font-medium text-slate-600">
                <th className="py-2.5 px-4">Time</th>
                <th className="py-2.5 px-4">Event</th>
                <th className="py-2.5 px-4">Recipient / Token</th>
                <th className="py-2.5 px-4">Counter</th>
                <th className="py-2.5 px-4">Operator</th>
                <th className="py-2.5 px-4">Details</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {recentIncidents.map((log) => {
                const isDup = log.eventType === 'DUPLICATE_ATTEMPT';
                return (
                  <tr key={log.id} className="hover:bg-slate-50/70">
                    <td className="py-2.5 px-4 font-mono text-xs text-slate-600 whitespace-nowrap tabular-nums">
                      {formatBdtTime(log.createdAt, { includeSeconds: true })}
                    </td>
                    <td className="py-2.5 px-4 whitespace-nowrap">
                      <span
                        className={`text-xs font-semibold ${
                          isDup ? 'text-red-700' : 'text-emerald-700'
                        }`}
                      >
                        {isDup ? 'Duplicate Blocked' : 'Verified Served'}
                      </span>
                    </td>
                    <td className="py-2.5 px-4 text-xs text-slate-900 font-medium whitespace-nowrap">
                      {log.targetName || '—'}{' '}
                      {log.tokenNumber && (
                        <span className="font-mono text-slate-500">· {log.tokenNumber}</span>
                      )}
                    </td>
                    <td className="py-2.5 px-4 text-xs text-slate-700 whitespace-nowrap">
                      {log.counterName || '—'}
                    </td>
                    <td className="py-2.5 px-4 text-xs text-slate-700 whitespace-nowrap">
                      {log.actorName}
                    </td>
                    <td className="py-2.5 px-4 text-xs text-slate-600 max-w-md truncate">
                      {log.details}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
