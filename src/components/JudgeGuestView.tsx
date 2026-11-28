import React, { useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  Plus,
  Search,
  ShieldCheck,
  Clock,
  UserCheck,
  X,
  Building2,
  Briefcase,
  Users,
} from 'lucide-react';
import { useFest } from '../context/FestContext';
import { FoodToken, ROLE_PERMISSIONS } from '../types/fest';
import {
  allocateUniqueRegistrationId,
  allocateUniqueTokenStrings,
  filterTokensByQuery,
} from '../utils/foodEngine';
import { formatBdtTime } from '../utils/bdtTime';

interface JudgeGuestViewProps {
  mode: 'Judge' | 'Guest';
}

const JUDGE_CATEGORIES = [
  'Judge',
  'VIP Judge',
  'Chief Judge',
  'Programming Jury',
  'Hackathon Panel',
  'AI & Robotics Jury',
  'Cyber CTF Panel',
] as const;

const GUEST_CATEGORIES = ['VIP Guest', 'Chief Guest', 'Special Guest'] as const;

export const JudgeGuestView: React.FC<JudgeGuestViewProps> = ({ mode }) => {
  const {
    currentUser,
    tokens,
    guestQuotas,
    activeCounterId,
    counters,
    verifyAndCollect,
    addToken,
    updateGuestQuota,
  } = useFest();

  const [searchQuery, setSearchQuery] = useState('');
  const [tierFilter, setTierFilter] = useState<string>('ALL');
  const [showAddModal, setShowAddModal] = useState(false);
  const [selectedPersonId, setSelectedPersonId] = useState<string | null>(null);
  const [isConfirming, setIsConfirming] = useState(false);

  const [fullName, setFullName] = useState('');
  const [designation, setDesignation] = useState('');
  const [institution, setInstitution] = useState('');
  const [subCategory, setSubCategory] = useState<string>(
    mode === 'Judge' ? 'Judge' : 'VIP Guest'
  );
  const [expectedAttendance, setExpectedAttendance] = useState('1');
  const [phone, setPhone] = useState('');
  const [approveOnEntry, setApproveOnEntry] = useState(false);
  const [entryCounterId, setEntryCounterId] = useState('');
  const [verifyCounterId, setVerifyCounterId] = useState('');
  const [addError, setAddError] = useState('');
  const [isAdding, setIsAdding] = useState(false);

  const defaultReadyCounterId = useMemo(() => {
    const selected = counters.find((c) => c.id === activeCounterId);
    if (selected && selected.allocatedMeals - selected.servedCount > 0) {
      return selected.id;
    }
    const withStock = counters.find((c) => c.allocatedMeals - c.servedCount > 0);
    return withStock?.id || counters[0]?.id || '';
  }, [counters, activeCounterId]);

  useEffect(() => {
    setSearchQuery('');
    setTierFilter('ALL');
    setSelectedPersonId(null);
    setShowAddModal(false);
    setAddError('');
    setSubCategory(mode === 'Judge' ? 'Judge' : 'VIP Guest');
    setApproveOnEntry(false);
  }, [mode]);

  useEffect(() => {
    setEntryCounterId((prev) =>
      counters.some((c) => c.id === prev) ? prev : defaultReadyCounterId
    );
    setVerifyCounterId((prev) =>
      counters.some((c) => c.id === prev) ? prev : defaultReadyCounterId
    );
  }, [counters, defaultReadyCounterId]);

  const listTokens = useMemo(() => {
    const byCat = tokens.filter((t) => t.category === mode);
    const bySearch = filterTokensByQuery(byCat, searchQuery);
    if (tierFilter !== 'ALL') {
      return bySearch.filter(
        (t) => (t.subCategory || t.category).toLowerCase() === tierFilter.toLowerCase()
      );
    }
    return bySearch;
  }, [tokens, mode, searchQuery, tierFilter]);

  const selectedPerson: FoodToken | null = useMemo(
    () => (selectedPersonId ? tokens.find((t) => t.id === selectedPersonId) || null : null),
    [selectedPersonId, tokens]
  );

  if (!currentUser) return null;
  const perms = ROLE_PERMISSIONS[currentUser.role];
  const verifyCounter =
    counters.find((c) => c.id === (verifyCounterId || defaultReadyCounterId)) || counters[0];
  const verifyRemaining = verifyCounter
    ? Math.max(verifyCounter.allocatedMeals - verifyCounter.servedCount, 0)
    : 0;
  // Judges & VIP/Guests auto-approve at any counter regardless of Active/Closed/Paused state as long as meal stock > 0
  const isVerifyCounterOutOfStock = !verifyCounter || verifyRemaining <= 0;

  const entryCounter =
    counters.find((c) => c.id === (entryCounterId || defaultReadyCounterId)) || counters[0];
  const entryCounterRemaining = entryCounter
    ? Math.max(entryCounter.allocatedMeals - entryCounter.servedCount, 0)
    : 0;

  const handleConfirmAndServe = async (tokenId: string, targetCounterId?: string) => {
    const finalCounterId = targetCounterId || verifyCounter?.id || defaultReadyCounterId;
    const chosenCounter = counters.find((c) => c.id === finalCounterId);
    const chosenRemaining = chosenCounter
      ? Math.max(chosenCounter.allocatedMeals - chosenCounter.servedCount, 0)
      : 0;
    if (isConfirming || !chosenCounter || chosenRemaining <= 0) return;
    setIsConfirming(true);
    try {
      await verifyAndCollect({
        codeOrTokenId: tokenId,
        byTokenId: true,
        mode: 'NAME_AUTO_VERIFY',
        counterId: chosenCounter.id,
      });
    } finally {
      setIsConfirming(false);
    }
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isAdding) return;
    if (!fullName.trim()) {
      setAddError('Full Name is required.');
      return;
    }
    if (approveOnEntry && (!entryCounter || entryCounterRemaining <= 0)) {
      setAddError('Selected counter has 0 remaining meals. Choose a counter with available stock.');
      return;
    }
    setIsAdding(true);
    setAddError('');
    try {
      // Judges, VIP Guests, and Special Guests NEVER receive a QR code
      const { tokenNumber } = allocateUniqueTokenStrings(mode, tokens);
      const registrationId = allocateUniqueRegistrationId(
        mode === 'Judge' ? 'JDG' : 'GST',
        tokens
      );
      const parsedExpected = Math.max(Math.floor(Number(expectedAttendance) || 1), 1);
      const res = await addToken({
        tokenNumber,
        registrationId,
        fullName: fullName.trim(),
        category: mode,
        subCategory,
        designation: designation.trim() || subCategory || mode,
        institution: institution.trim() || 'BAUST Guest Wing',
        expectedAttendance: parsedExpected,
        phone: phone.trim(),
      });
      if (!res.ok) {
        setAddError(res.error || 'Duplicate or invalid entry.');
        return;
      }
      if (approveOnEntry && res.token && perms.canAutoVerifyJudgeGuest && entryCounter) {
        await verifyAndCollect({
          codeOrTokenId: res.token.id,
          byTokenId: true,
          mode: 'NAME_AUTO_VERIFY',
          counterId: entryCounter.id,
          overrideToken: res.token,
        });
      }
      setFullName('');
      setDesignation('');
      setInstitution('');
      setExpectedAttendance('1');
      setPhone('');
      setApproveOnEntry(false);
      setShowAddModal(false);
    } finally {
      setIsAdding(false);
    }
  };

  const formatTime = (iso?: string) =>
    iso ? formatBdtTime(iso, { includeSeconds: true }) : '—';

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 tracking-tight">
            {mode === 'Judge'
              ? 'Judge Hospitality & Name Verification'
              : 'VIP, Special & Chief Guest Management'}
          </h1>
          <p className="text-sm text-slate-600 mt-0.5">
            No QR code is issued or scanned for {mode === 'Judge' ? 'Judges' : 'VIP & Special Guests'}.
            Search by name, review profile information, and approve identity to verify eligibility.
          </p>
        </div>

        {perms.canAddJudgeGuest && (
          <button
            type="button"
            onClick={() => {
              setAddError('');
              setShowAddModal(true);
            }}
            className="inline-flex items-center gap-1.5 px-4 py-2 bg-emerald-700 text-white text-xs font-medium rounded-md hover:bg-emerald-800 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            Add {mode}
          </button>
        )}
      </div>

      {/* Special Guest Capacity Planning Grid (Chief / VIP / Special Guests) */}
      {mode === 'Guest' && (
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {guestQuotas.map((gq) => {
            const remaining = Math.max(gq.maxExpected - gq.foodServed, 0);
            return (
              <div key={gq.id} className="bg-white border border-slate-200 rounded-lg p-4">
                <div className="flex items-center justify-between mb-3">
                  <h2 className="text-sm font-bold text-slate-900">{gq.guestTier}</h2>
                  <span className="text-xs font-mono text-slate-500">
                    Expected: {gq.minExpected}–{gq.maxExpected}
                  </span>
                </div>
                <div className="grid grid-cols-3 gap-2 text-center">
                  <div className="p-2 bg-slate-50 rounded">
                    <p className="text-xs text-slate-500">Attendance</p>
                    <p className="font-mono text-lg font-semibold text-slate-900 tabular-nums">
                      {gq.actualAttendance}
                    </p>
                  </div>
                  <div className="p-2 bg-slate-50 rounded">
                    <p className="text-xs text-slate-500">Served</p>
                    <p className="font-mono text-lg font-semibold text-emerald-700 tabular-nums">
                      {gq.foodServed}
                    </p>
                  </div>
                  <div className="p-2 bg-slate-50 rounded">
                    <p className="text-xs text-slate-500">Remaining</p>
                    <p className="font-mono text-lg font-semibold text-[#0A192F] tabular-nums">
                      {remaining}
                    </p>
                  </div>
                </div>
                {perms.canManagePeople && (
                  <div className="mt-3 pt-3 border-t border-slate-200 flex items-center justify-between text-xs">
                    <span className="text-slate-500">Adjust actual attendance:</span>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() =>
                          void updateGuestQuota(gq.id, {
                            actualAttendance: Math.max(gq.actualAttendance - 1, 0),
                          })
                        }
                        aria-label={`Decrease ${gq.guestTier} attendance`}
                        className="px-2 py-0.5 border border-slate-300 rounded hover:bg-slate-100 cursor-pointer"
                      >
                        -
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          void updateGuestQuota(gq.id, {
                            actualAttendance: gq.actualAttendance + 1,
                          })
                        }
                        aria-label={`Increase ${gq.guestTier} attendance`}
                        className="px-2 py-0.5 border border-slate-300 rounded hover:bg-slate-100 cursor-pointer"
                      >
                        +
                      </button>
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* Search Bar & Active Counter Note */}
      <div className="bg-white border border-slate-200 rounded-lg p-4 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="relative flex-1 max-w-xl">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            aria-label={`Search ${mode} by name`}
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder={`Search ${mode} by Name, Designation, or Organization...`}
            className="w-full pl-9 pr-3 py-2 bg-slate-50 border border-slate-300 rounded-md text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-700"
          />
        </div>

        <div className="flex items-center gap-3 flex-wrap">
          <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-md flex-wrap">
            {(mode === 'Guest'
              ? (['ALL', ...GUEST_CATEGORIES] as const)
              : (['ALL', 'Judge', 'VIP Judge', 'Chief Judge', 'Programming Jury', 'Hackathon Panel'] as const)
            ).map((tier) => (
              <button
                key={tier}
                type="button"
                onClick={() => setTierFilter(tier)}
                className={`px-2.5 py-1 text-xs font-medium rounded cursor-pointer whitespace-nowrap ${
                  tierFilter === tier
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {tier === 'ALL' ? 'All Categories' : tier}
              </button>
            ))}
          </div>
          <span className="text-xs text-emerald-700 font-medium">
            Any-Counter Auto-Verify Enabled
          </span>
        </div>
      </div>

      {/* Judge / Guest Profile Directory (No QR Required) */}
      <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-sm">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-xs font-medium text-slate-600">
                <th className="py-3 px-4">Name</th>
                <th className="py-3 px-4">Category</th>
                <th className="py-3 px-4">Organization</th>
                <th className="py-3 px-4">Designation</th>
                <th className="py-3 px-4 text-center">Expected Attendance</th>
                <th className="py-3 px-4">Food Collection Status</th>
                <th className="py-3 px-4">Collection Time</th>
                <th className="py-3 px-4 text-right">Identity Verification</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {listTokens.length === 0 ? (
                <tr>
                  <td colSpan={8} className="py-10 text-center text-sm text-slate-500">
                    No {mode.toLowerCase()} profile matches your search.
                  </td>
                </tr>
              ) : (
                listTokens.map((t) => (
                  <tr key={t.id} className="hover:bg-slate-50/70">
                    <td className="py-3 px-4">
                      <p className="font-semibold text-slate-900">{t.fullName}</p>
                      <p className="text-xs font-mono text-slate-500">{t.registrationId}</p>
                    </td>
                    <td className="py-3 px-4 text-xs font-medium text-slate-700 whitespace-nowrap">
                      {t.subCategory || t.category}
                    </td>
                    <td className="py-3 px-4 text-xs text-slate-700">{t.institution || '—'}</td>
                    <td className="py-3 px-4 text-xs text-slate-700">{t.designation || mode}</td>
                    <td className="py-3 px-4 text-center font-mono text-xs font-semibold text-slate-900 tabular-nums">
                      {t.expectedAttendance ?? 1}
                    </td>
                    <td className="py-3 px-4 whitespace-nowrap">
                      {t.status === 'Collected' ? (
                        <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-700">
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          Collected
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-amber-700">
                          <Clock className="w-3.5 h-3.5" />
                          Pending
                        </span>
                      )}
                    </td>
                    <td className="py-3 px-4 text-xs font-mono text-slate-600 whitespace-nowrap">
                      {t.status === 'Collected' ? formatTime(t.collectedAt) : '—'}
                    </td>
                    <td className="py-3 px-4 text-right whitespace-nowrap">
                      {t.status === 'Pending' ? (
                        <button
                          type="button"
                          disabled={!perms.canAutoVerifyJudgeGuest}
                          onClick={() => setSelectedPersonId(t.id)}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-[#0A192F] text-white text-xs font-medium rounded-md hover:bg-slate-800 disabled:opacity-40 cursor-pointer"
                        >
                          <UserCheck className="w-3.5 h-3.5 text-emerald-400" />
                          Review &amp; Approve
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setSelectedPersonId(t.id)}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 border border-slate-300 bg-white text-slate-700 text-xs font-medium rounded-md hover:bg-slate-50 cursor-pointer"
                        >
                          View Profile
                        </button>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Identity Confirmation & Eligibility Verification Modal */}
      {selectedPerson && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={`Confirm Identity for ${selectedPerson.fullName}`}
          className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-4"
        >
          <div className="bg-white border border-slate-200 rounded-lg max-w-lg w-full overflow-hidden">
            <div className="bg-[#0A192F] text-white px-5 py-4 flex items-center justify-between">
              <div>
                <p className="text-xs font-mono text-emerald-400">
                  NAME-BASED HOSPITALITY VERIFICATION · NO QR REQUIRED
                </p>
                <h2 className="text-base font-bold mt-0.5">{selectedPerson.fullName}</h2>
              </div>
              <button
                type="button"
                onClick={() => setSelectedPersonId(null)}
                aria-label="Close profile dialog"
                className="p-1 text-slate-300 hover:text-white rounded cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-6 space-y-4">
              <div className="grid grid-cols-2 gap-3 text-xs">
                <div className="p-3 bg-slate-50 rounded-md">
                  <p className="text-slate-500">Category</p>
                  <p className="font-semibold text-slate-900 mt-0.5">
                    {selectedPerson.category} · {selectedPerson.subCategory || 'Standard'}
                  </p>
                </div>
                <div className="p-3 bg-slate-50 rounded-md">
                  <p className="text-slate-500 flex items-center gap-1">
                    <Users className="w-3.5 h-3.5" /> Expected Attendance
                  </p>
                  <p className="font-mono font-semibold text-slate-900 mt-0.5 tabular-nums">
                    {selectedPerson.expectedAttendance ?? 1}
                  </p>
                </div>
                <div className="p-3 bg-slate-50 rounded-md">
                  <p className="text-slate-500 flex items-center gap-1">
                    <Building2 className="w-3.5 h-3.5" /> Organization
                  </p>
                  <p className="font-semibold text-slate-900 mt-0.5">
                    {selectedPerson.institution || '—'}
                  </p>
                </div>
                <div className="p-3 bg-slate-50 rounded-md">
                  <p className="text-slate-500 flex items-center gap-1">
                    <Briefcase className="w-3.5 h-3.5" /> Designation
                  </p>
                  <p className="font-semibold text-slate-900 mt-0.5">
                    {selectedPerson.designation || mode}
                  </p>
                </div>
              </div>

              <div
                className={`p-4 rounded-md border text-xs ${
                  selectedPerson.status === 'Collected'
                    ? 'bg-emerald-50 border-emerald-200 text-emerald-950'
                    : 'bg-amber-50 border-amber-200 text-amber-950'
                }`}
              >
                <div className="flex items-center justify-between font-semibold">
                  <span>Food Collection Status: {selectedPerson.status}</span>
                  <span className="font-mono">{selectedPerson.registrationId}</span>
                </div>
                {selectedPerson.status === 'Collected' ? (
                  <p className="mt-1.5 text-emerald-900">
                    Collected at <strong className="font-mono">{formatTime(selectedPerson.collectedAt)}</strong> on{' '}
                    <strong>{selectedPerson.collectedCounterName || 'Counter'}</strong> by{' '}
                    <strong>{selectedPerson.collectedByName || 'Operator'}</strong>. Duplicate collection locked.
                  </p>
                ) : (
                  <p className="mt-1.5 text-amber-900">
                    {selectedPerson.subCategory || selectedPerson.category} entries auto-approve on{' '}
                    <strong>any counter</strong> without a QR scan.
                  </p>
                )}
              </div>

              {selectedPerson.status === 'Pending' && (
                <div>
                  <label
                    htmlFor="jg-verify-counter"
                    className="block text-xs font-medium text-slate-700 mb-1"
                  >
                    Serving Counter (Any Counter Auto-Approve)
                  </label>
                  <select
                    id="jg-verify-counter"
                    value={verifyCounter?.id || ''}
                    onChange={(e) => setVerifyCounterId(e.target.value)}
                    className="w-full px-3 py-2 border border-slate-300 rounded-md text-xs bg-white text-slate-900"
                  >
                    {counters.map((c) => {
                      const rem = Math.max(c.allocatedMeals - c.servedCount, 0);
                      return (
                        <option key={c.id} value={c.id}>
                          {c.code} · {c.name} ({rem} left · {c.status})
                        </option>
                      );
                    })}
                  </select>
                </div>
              )}

              {selectedPerson.status === 'Pending' && isVerifyCounterOutOfStock && verifyCounter && (
                <div
                  role="alert"
                  className="p-3 bg-red-50 border border-red-200 rounded-md text-xs text-red-800"
                >
                  {verifyCounter.name} has 0 remaining meals. Choose another counter or increase its
                  allocation.
                </div>
              )}

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setSelectedPersonId(null)}
                  className="px-4 py-2 border border-slate-300 text-slate-700 text-xs font-medium rounded-md hover:bg-slate-50 cursor-pointer"
                >
                  Close
                </button>
                {selectedPerson.status === 'Pending' && (
                  <button
                    type="button"
                    disabled={
                      !perms.canAutoVerifyJudgeGuest || isConfirming || isVerifyCounterOutOfStock
                    }
                    onClick={() => void handleConfirmAndServe(selectedPerson.id, verifyCounter?.id)}
                    className="inline-flex items-center gap-1.5 px-4 py-2 bg-emerald-700 text-white text-xs font-medium rounded-md hover:bg-emerald-800 disabled:opacity-40 cursor-pointer"
                  >
                    <ShieldCheck className="w-4 h-4" />
                    Approve Identity &amp; Deliver Food
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Add Judge / Guest Modal (No QR Generation) */}
      {showAddModal && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={`Register ${mode}`}
          className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-4"
        >
          <div className="bg-white border border-slate-200 rounded-lg max-w-md w-full p-6">
            <h2 className="text-lg font-bold text-slate-900 mb-1">Add {mode}</h2>
            <p className="text-xs text-slate-500 mb-4">
              Registered for name-search eligibility verification. No QR code is generated.
            </p>
            {addError && (
              <div
                role="alert"
                className="mb-3.5 p-2.5 bg-red-50 border border-red-200 rounded text-xs text-red-800"
              >
                {addError}
              </div>
            )}
            <form onSubmit={(e) => void handleCreate(e)} className="space-y-3.5">
              <div>
                <label htmlFor="jg-name" className="block text-xs font-medium text-slate-700 mb-1">
                  Full Name *
                </label>
                <input
                  id="jg-name"
                  type="text"
                  required
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-300 rounded-md text-sm"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label htmlFor="jg-tier" className="block text-xs font-medium text-slate-700 mb-1">
                    {mode === 'Judge' ? 'Judge / VIP Category *' : 'VIP / Guest Category *'}
                  </label>
                  <select
                    id="jg-tier"
                    value={subCategory}
                    onChange={(e) => setSubCategory(e.target.value)}
                    className="w-full px-3 py-2 border border-slate-300 rounded-md text-sm bg-white"
                  >
                    {(mode === 'Guest' ? GUEST_CATEGORIES : JUDGE_CATEGORIES).map((cat) => (
                      <option key={cat} value={cat}>
                        {cat}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label htmlFor="jg-expected" className="block text-xs font-medium text-slate-700 mb-1">
                    Expected Attendance
                  </label>
                  <input
                    id="jg-expected"
                    type="number"
                    min={1}
                    max={50}
                    value={expectedAttendance}
                    onChange={(e) => setExpectedAttendance(e.target.value)}
                    className="w-full px-3 py-2 border border-slate-300 rounded-md text-sm font-mono"
                  />
                </div>
              </div>
              <div>
                <label htmlFor="jg-desig" className="block text-xs font-medium text-slate-700 mb-1">
                  Designation
                </label>
                <input
                  id="jg-desig"
                  type="text"
                  value={designation}
                  onChange={(e) => setDesignation(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-300 rounded-md text-sm"
                />
              </div>
              <div>
                <label htmlFor="jg-org" className="block text-xs font-medium text-slate-700 mb-1">
                  Institution / Organization
                </label>
                <input
                  id="jg-org"
                  type="text"
                  value={institution}
                  onChange={(e) => setInstitution(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-300 rounded-md text-sm"
                />
              </div>

              {perms.canAutoVerifyJudgeGuest && (
                <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-md space-y-2">
                  <label className="flex items-center gap-2 text-xs font-medium text-emerald-950 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={approveOnEntry}
                      onChange={(e) => setApproveOnEntry(e.target.checked)}
                      className="rounded border-emerald-400 text-emerald-700"
                    />
                    Auto-approve &amp; deliver meal immediately on entry (Any Counter)
                  </label>
                  {approveOnEntry && (
                    <div>
                      <label
                        htmlFor="jg-entry-counter"
                        className="block text-[11px] font-medium text-emerald-900 mb-1"
                      >
                        Select Counter to Dispatch Meal
                      </label>
                      <select
                        id="jg-entry-counter"
                        value={entryCounter?.id || ''}
                        onChange={(e) => setEntryCounterId(e.target.value)}
                        className="w-full px-2.5 py-1.5 border border-emerald-300 rounded bg-white text-xs text-slate-900"
                      >
                        {counters.map((c) => {
                          const rem = Math.max(c.allocatedMeals - c.servedCount, 0);
                          return (
                            <option key={c.id} value={c.id}>
                              {c.code} · {c.name} ({rem} left · {c.status})
                            </option>
                          );
                        })}
                      </select>
                    </div>
                  )}
                </div>
              )}

              <div className="flex justify-end gap-2 pt-3">
                <button
                  type="button"
                  disabled={isAdding}
                  onClick={() => {
                    setAddError('');
                    setShowAddModal(false);
                  }}
                  className="px-4 py-2 border border-slate-300 text-slate-700 text-xs font-medium rounded-md disabled:opacity-50 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isAdding}
                  className="px-4 py-2 bg-emerald-700 text-white text-xs font-medium rounded-md disabled:opacity-60 cursor-pointer"
                >
                  {isAdding
                    ? 'Saving...'
                    : approveOnEntry
                    ? `Register & Auto-Approve ${mode}`
                    : `Register ${mode}`}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
