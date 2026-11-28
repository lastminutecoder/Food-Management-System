import React, { useMemo, useState } from 'react';
import { Plus, QrCode, Search, Download, Ban, CheckCircle2, Clock, Pencil } from 'lucide-react';
import { useFest } from '../context/FestContext';
import { FoodToken, ROLE_PERMISSIONS, TokenCategory, TokenStatus } from '../types/fest';
import { allocateUniqueTokenStrings, filterTokensByQuery } from '../utils/foodEngine';
import { formatBdtDateTime, formatBdtTime } from '../utils/bdtTime';
import { TokenBadgeModal } from './TokenBadgeModal';

interface TokenDirectoryViewProps {
  category: 'Participant' | 'Staff' | 'Cleaner';
}

export const TokenDirectoryView: React.FC<TokenDirectoryViewProps> = ({ category }) => {
  const {
    currentUser,
    tokens,
    counters,
    settings,
    addToken,
    updateTokenDetails,
    updateTokenStatus,
  } = useFest();

  const [query, setQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'ALL' | TokenStatus>('ALL');
  const [showAddModal, setShowAddModal] = useState(false);
  const [selectedBadgeToken, setSelectedBadgeToken] = useState<FoodToken | null>(null);
  const [editingToken, setEditingToken] = useState<FoodToken | null>(null);

  const [formName, setFormName] = useState('');
  const [formRegId, setFormRegId] = useState('');
  const [formInst, setFormInst] = useState('BAUST');
  const [formSub, setFormSub] = useState(
    category === 'Participant'
      ? 'ICPC Programming Contest'
      : category === 'Staff'
      ? 'Mess & Logistics'
      : 'Zone A Sanitation'
  );
  const [formPhone, setFormPhone] = useState('');
  const [formDesignation, setFormDesignation] = useState('');
  const [formCounterId, setFormCounterId] = useState('');
  const [formEntryCategory, setFormEntryCategory] = useState<
    'Participant' | 'Judge' | 'VIP Guest' | 'Chief Guest' | 'Special Guest'
  >('Participant');
  const [addError, setAddError] = useState('');
  const [isAdding, setIsAdding] = useState(false);

  const [editName, setEditName] = useState('');
  const [editDesignation, setEditDesignation] = useState('');
  const [editInst, setEditInst] = useState('');
  const [editSub, setEditSub] = useState('');
  const [editPhone, setEditPhone] = useState('');
  const [editCounterId, setEditCounterId] = useState('');
  const [editResponsibility, setEditResponsibility] = useState('');
  const [editStatus, setEditStatus] = useState<TokenStatus>('Pending');
  const [editSaving, setEditSaving] = useState(false);
  const [editError, setEditError] = useState('');

  const categoryTokens = useMemo(
    () => tokens.filter((t) => t.category === category),
    [tokens, category]
  );

  const filteredTokens = useMemo(() => {
    const byQuery = filterTokensByQuery(categoryTokens, query);
    if (statusFilter === 'ALL') return byQuery;
    return byQuery.filter((t) => t.status === statusFilter);
  }, [categoryTokens, query, statusFilter]);

  if (!currentUser) return null;
  const perms = ROLE_PERMISSIONS[currentUser.role];
  const canEditSubCategory =
    currentUser.role === 'Super Admin' || currentUser.role === 'Admin';

  const servedCount = categoryTokens.filter((t) => t.status === 'Collected').length;
  const pendingCount = categoryTokens.filter((t) => t.status === 'Pending').length;
  const independentQuota =
    category === 'Staff'
      ? settings.staffAllocationQuota
      : category === 'Cleaner'
      ? settings.cleanerAllocationQuota
      : categoryTokens.length;

  const openEditModal = (t: FoodToken) => {
    setEditingToken(t);
    setEditName(t.fullName);
    setEditDesignation(t.designation || '');
    setEditInst(t.institution || 'BAUST');
    setEditSub(t.subCategory || '');
    setEditPhone(t.phone || '');
    setEditCounterId(t.assignedCounterId || '');
    setEditResponsibility(t.responsibility || '');
    setEditStatus(t.status);
    setEditError('');
  };

  const handleRegisterSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isAdding) return;
    if (!formName.trim() || !formRegId.trim()) {
      setAddError('Full Name and Registration ID are required.');
      return;
    }
    setIsAdding(true);
    setAddError('');
    try {
      const targetCategory: TokenCategory =
        category !== 'Participant'
          ? category
          : formEntryCategory === 'Participant'
          ? 'Participant'
          : formEntryCategory === 'Judge'
          ? 'Judge'
          : 'Guest';
      const targetSubCategory =
        category !== 'Participant'
          ? formSub.trim()
          : formEntryCategory === 'Participant'
          ? formSub.trim()
          : formEntryCategory === 'Judge'
          ? formSub.trim() && formSub.trim() !== 'ICPC Programming Contest'
            ? formSub.trim()
            : 'VIP Judge'
          : formEntryCategory;

      const { tokenNumber, qrCode } = allocateUniqueTokenStrings(targetCategory, tokens);
      const res = await addToken({
        tokenNumber,
        ...(qrCode ? { qrCode } : {}),
        registrationId: formRegId.trim(),
        fullName: formName.trim(),
        category: targetCategory,
        subCategory: targetSubCategory,
        institution: formInst.trim(),
        phone: formPhone.trim(),
        designation: formDesignation.trim(),
        ...(targetCategory !== 'Judge' && targetCategory !== 'Guest' && formCounterId
          ? { assignedCounterId: formCounterId }
          : {}),
      });
      if (!res.ok) {
        setAddError(res.error || 'Duplicate or invalid token record.');
        return;
      }
      setFormName('');
      setFormRegId('');
      setFormPhone('');
      setFormDesignation('');
      setFormCounterId('');
      setFormEntryCategory('Participant');
      setShowAddModal(false);
    } finally {
      setIsAdding(false);
    }
  };

  const handleEditSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingToken) return;
    if (!editName.trim()) {
      setEditError('Full Name is required.');
      return;
    }

    setEditSaving(true);
    setEditError('');
    try {
      const patch: Partial<FoodToken> = {
        fullName: editName.trim(),
        designation: editDesignation.trim(),
        institution: editInst.trim(),
        phone: editPhone.trim(),
        assignedCounterId: editCounterId,
        responsibility: editResponsibility.trim(),
      };
      if (canEditSubCategory) {
        patch.subCategory = editSub.trim();
      }
      if (
        editingToken.status !== 'Collected' &&
        perms.canCancelTokens &&
        editStatus !== 'Collected' &&
        editStatus !== editingToken.status
      ) {
        patch.status = editStatus;
      }
      await updateTokenDetails(editingToken.id, patch);
      setEditingToken(null);
    } catch (err) {
      setEditError(err instanceof Error ? err.message : 'Unable to update record.');
    } finally {
      setEditSaving(false);
    }
  };

  const handleExportCategoryCsv = () => {
    const headers = [
      'Token Number',
      'QR Code',
      'Registration ID',
      'Full Name',
      'Category',
      'SubCategory',
      'Institution',
      'Phone',
      'Status',
      'Collected At',
      'Counter',
    ];
    const rows = categoryTokens.map((t) => [
      t.tokenNumber,
      t.qrCode,
      t.registrationId,
      `"${t.fullName.replace(/"/g, '""')}"`,
      t.category,
      `"${(t.subCategory || '').replace(/"/g, '""')}"`,
      `"${(t.institution || '').replace(/"/g, '""')}"`,
      t.phone || '',
      t.status,
      t.collectedAt ? formatBdtDateTime(t.collectedAt, { includeSeconds: true }) : '',
      `"${(t.collectedCounterName || '').replace(/"/g, '""')}"`,
    ]);
    const csv = [headers.join(','), ...rows.map((r) => r.join(','))].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `baust_fest_2027_${category.toLowerCase()}_report.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 tracking-tight">
            {category === 'Participant'
              ? 'Participant Food Token Directory'
              : `${category} Wing · Independent Food Allocation`}
          </h1>
          <p className="text-sm text-slate-600 mt-0.5">
            {category === 'Participant'
              ? 'Manage festival participants, issue unique single-use QR badges, and search across 6 fields.'
              : `Dedicated ${category.toLowerCase()} meal allocation, independent food counters, and separate reporting.`}
          </p>
        </div>

        <div className="flex items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={handleExportCategoryCsv}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 border border-slate-300 bg-white text-slate-700 text-xs font-medium rounded-md hover:bg-slate-50 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            Export {category} CSV
          </button>

          {perms.canManagePeople && (
            <button
              type="button"
              onClick={() => {
                setAddError('');
                setShowAddModal(true);
              }}
              className="inline-flex items-center gap-1.5 px-4 py-2 bg-emerald-700 text-white text-xs font-medium rounded-md hover:bg-emerald-800 cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              Register {category}
            </button>
          )}
        </div>
      </div>

      {/* Independent Summary Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white border border-slate-200 rounded-lg p-4">
          <p className="text-xs font-medium text-slate-500">
            {category === 'Participant' ? 'Registered Participants' : `${category} Meal Quota`}
          </p>
          <p className="font-mono text-2xl font-semibold text-slate-900 mt-1 tabular-nums">
            {independentQuota}
          </p>
        </div>
        <div className="bg-white border border-slate-200 rounded-lg p-4">
          <p className="text-xs font-medium text-slate-500">Enrolled Roster</p>
          <p className="font-mono text-2xl font-semibold text-[#0A192F] mt-1 tabular-nums">
            {categoryTokens.length}
          </p>
        </div>
        <div className="bg-white border border-slate-200 rounded-lg p-4">
          <p className="text-xs font-medium text-slate-500">Meals Collected</p>
          <p className="font-mono text-2xl font-semibold text-emerald-700 mt-1 tabular-nums">
            {servedCount}
          </p>
        </div>
        <div className="bg-white border border-slate-200 rounded-lg p-4">
          <p className="text-xs font-medium text-slate-500">Pending / Remaining</p>
          <p className="font-mono text-2xl font-semibold text-amber-700 mt-1 tabular-nums">
            {category === 'Participant'
              ? pendingCount
              : Math.max(independentQuota - servedCount, 0)}
          </p>
        </div>
      </div>

      {/* Search & Status Filters */}
      <div className="bg-white border border-slate-200 rounded-lg p-4 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="relative flex-1 max-w-xl">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            aria-label={`Search ${category} directory`}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search by Name, Token Number, Phone, Institution, QR Code, or Reg ID..."
            className="w-full pl-9 pr-3 py-2 bg-slate-50 border border-slate-300 rounded-md text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-700"
          />
        </div>

        <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-md self-start">
          {(['ALL', 'Pending', 'Collected', 'Cancelled'] as const).map((st) => (
            <button
              key={st}
              type="button"
              onClick={() => setStatusFilter(st)}
              className={`px-3 py-1.5 text-xs font-medium rounded transition-colors cursor-pointer ${
                statusFilter === st
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {st === 'ALL' ? 'All' : st}
            </button>
          ))}
        </div>
      </div>

      {/* Data Table */}
      <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-sm">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-xs font-medium text-slate-600">
                <th className="py-3 px-4">Token / Reg ID</th>
                <th className="py-3 px-4">Full Name</th>
                <th className="py-3 px-4">
                  {category === 'Participant' ? 'Institution & Segment' : 'Unit / Zone'}
                </th>
                <th className="py-3 px-4">Phone</th>
                <th className="py-3 px-4">Status</th>
                <th className="py-3 px-4">Collection Info</th>
                <th className="py-3 px-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {filteredTokens.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-10 text-center text-sm text-slate-500">
                    No {category.toLowerCase()} records match your filter.
                  </td>
                </tr>
              ) : (
                filteredTokens.map((t) => {
                  const assignedCounter = counters.find((c) => c.id === t.assignedCounterId);
                  return (
                    <tr key={t.id} className="hover:bg-slate-50/70">
                      <td className="py-3 px-4 whitespace-nowrap">
                        <p className="font-mono text-xs font-semibold text-slate-900">
                          {t.tokenNumber}
                        </p>
                        <p className="font-mono text-xs text-slate-500">{t.registrationId}</p>
                      </td>
                      <td className="py-3 px-4">
                        <p className="font-medium text-slate-900">{t.fullName}</p>
                        {t.designation && (
                          <p className="text-xs text-slate-500">{t.designation}</p>
                        )}
                      </td>
                      <td className="py-3 px-4 text-xs text-slate-700">
                        <span>{t.institution || 'BAUST'}</span>
                        {t.subCategory && (
                          <span className="text-slate-500"> · {t.subCategory}</span>
                        )}
                        {assignedCounter && (
                          <p className="font-mono text-[11px] text-slate-500 mt-0.5">
                            {assignedCounter.code} · {assignedCounter.name}
                          </p>
                        )}
                      </td>
                      <td className="py-3 px-4 font-mono text-xs text-slate-700 whitespace-nowrap">
                        {t.phone || '—'}
                      </td>
                      <td className="py-3 px-4 whitespace-nowrap">
                        <span
                          className={`inline-flex items-center gap-1.5 text-xs font-semibold ${
                            t.status === 'Collected'
                              ? 'text-emerald-700'
                              : t.status === 'Pending'
                              ? 'text-amber-700'
                              : 'text-red-700'
                          }`}
                        >
                          {t.status === 'Collected' ? (
                            <CheckCircle2 className="w-3.5 h-3.5" />
                          ) : t.status === 'Pending' ? (
                            <Clock className="w-3.5 h-3.5" />
                          ) : (
                            <Ban className="w-3.5 h-3.5" />
                          )}
                          {t.status}
                        </span>
                      </td>
                      <td className="py-3 px-4 text-xs text-slate-600">
                        {t.status === 'Collected' ? (
                          <div>
                            <p className="font-medium text-slate-800">
                              {t.collectedCounterName || 'Counter'}
                            </p>
                            <p className="font-mono text-slate-500">
                              {t.collectedAt
                                ? formatBdtTime(t.collectedAt, { includeSeconds: false })
                                : ''}
                            </p>
                          </div>
                        ) : (
                          'Not collected'
                        )}
                      </td>
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => setSelectedBadgeToken(t)}
                            aria-label={`View QR pass for ${t.fullName}`}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 border border-slate-300 bg-white text-slate-700 text-xs font-medium rounded hover:bg-slate-50 cursor-pointer"
                          >
                            <QrCode className="w-3.5 h-3.5" />
                            QR Pass
                          </button>
                          {perms.canManagePeople && (
                            <button
                              type="button"
                              onClick={() => openEditModal(t)}
                              aria-label={`Edit ${t.fullName}`}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 border border-slate-300 bg-white text-slate-700 text-xs font-medium rounded hover:bg-slate-50 cursor-pointer"
                            >
                              <Pencil className="w-3.5 h-3.5" />
                              Edit
                            </button>
                          )}
                          {perms.canCancelTokens && t.status === 'Pending' && (
                            <button
                              type="button"
                              onClick={() => void updateTokenStatus(t.id, 'Cancelled')}
                              aria-label={`Cancel token for ${t.fullName}`}
                              className="px-2.5 py-1.5 border border-red-200 bg-red-50 text-red-700 text-xs font-medium rounded hover:bg-red-100 cursor-pointer"
                            >
                              Cancel
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Register New Modal */}
      {showAddModal && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={`Register New ${category}`}
          className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-4"
        >
          <div className="bg-white border border-slate-200 rounded-lg max-w-md w-full p-6">
            <h2 className="text-lg font-bold text-slate-900 mb-4">
              Register New {category}
            </h2>
            {addError && (
              <div
                role="alert"
                className="mb-3.5 p-2.5 bg-red-50 border border-red-200 rounded text-xs text-red-800"
              >
                {addError}
              </div>
            )}
            <form onSubmit={(e) => void handleRegisterSubmit(e)} className="space-y-3.5">
              {category === 'Participant' && (
                <div>
                  <label
                    htmlFor="reg-entry-category"
                    className="block text-xs font-medium text-slate-700 mb-1"
                  >
                    Entry Category *
                  </label>
                  <select
                    id="reg-entry-category"
                    value={formEntryCategory}
                    onChange={(e) =>
                      setFormEntryCategory(
                        e.target.value as
                          | 'Participant'
                          | 'Judge'
                          | 'VIP Guest'
                          | 'Chief Guest'
                          | 'Special Guest'
                      )
                    }
                    className="w-full px-3 py-2 border border-slate-300 rounded-md text-sm bg-white"
                  >
                    <option value="Participant">Participant (QR Token)</option>
                    <option value="Judge">Judge (Any Counter Auto-Approved)</option>
                    <option value="VIP Guest">VIP Guest (Any Counter Auto-Approved)</option>
                    <option value="Chief Guest">Chief Guest (Any Counter Auto-Approved)</option>
                    <option value="Special Guest">Special Guest (Any Counter Auto-Approved)</option>
                  </select>
                  {formEntryCategory !== 'Participant' && (
                    <p className="mt-1 text-[11px] text-emerald-800 bg-emerald-50 border border-emerald-200 rounded px-2 py-1">
                      {formEntryCategory} entries do not require a QR code and are auto-approved at
                      any active serving counter.
                    </p>
                  )}
                </div>
              )}
              <div>
                <label htmlFor="reg-fullname" className="block text-xs font-medium text-slate-700 mb-1">
                  Full Name *
                </label>
                <input
                  id="reg-fullname"
                  type="text"
                  required
                  value={formName}
                  onChange={(e) => setFormName(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-300 rounded-md text-sm"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label htmlFor="reg-id" className="block text-xs font-medium text-slate-700 mb-1">
                    Registration ID *
                  </label>
                  <input
                    id="reg-id"
                    type="text"
                    required
                    value={formRegId}
                    onChange={(e) => setFormRegId(e.target.value)}
                    placeholder={category === 'Staff' ? 'e.g. STF-27-105' : 'e.g. ICPC-27-109'}
                    className="w-full px-3 py-2 border border-slate-300 rounded-md text-sm font-mono"
                  />
                </div>
                <div>
                  <label htmlFor="reg-phone" className="block text-xs font-medium text-slate-700 mb-1">
                    Phone Number
                  </label>
                  <input
                    id="reg-phone"
                    type="text"
                    value={formPhone}
                    onChange={(e) => setFormPhone(e.target.value)}
                    placeholder="017XXXXXXXX"
                    className="w-full px-3 py-2 border border-slate-300 rounded-md text-sm font-mono"
                  />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label htmlFor="reg-designation" className="block text-xs font-medium text-slate-700 mb-1">
                    Designation / Role Title
                  </label>
                  <input
                    id="reg-designation"
                    type="text"
                    value={formDesignation}
                    onChange={(e) => setFormDesignation(e.target.value)}
                    placeholder={category === 'Staff' ? 'e.g. Catering Coordinator' : 'e.g. Team Lead'}
                    className="w-full px-3 py-2 border border-slate-300 rounded-md text-sm"
                  />
                </div>
                <div>
                  <label htmlFor="reg-counter" className="block text-xs font-medium text-slate-700 mb-1">
                    Assigned Counter
                  </label>
                  {category === 'Participant' && formEntryCategory !== 'Participant' ? (
                    <div className="w-full px-3 py-2 border border-emerald-200 bg-emerald-50 text-emerald-800 rounded-md text-xs font-medium">
                      Any Counter (Auto-Approved)
                    </div>
                  ) : (
                    <select
                      id="reg-counter"
                      value={formCounterId}
                      onChange={(e) => setFormCounterId(e.target.value)}
                      className="w-full px-3 py-2 border border-slate-300 rounded-md text-sm bg-white"
                    >
                      <option value="">Unassigned</option>
                      {counters.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.code} · {c.name}
                        </option>
                      ))}
                    </select>
                  )}
                </div>
              </div>
              <div>
                <label htmlFor="reg-inst" className="block text-xs font-medium text-slate-700 mb-1">
                  Institution / Wing
                </label>
                <input
                  id="reg-inst"
                  type="text"
                  value={formInst}
                  onChange={(e) => setFormInst(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-300 rounded-md text-sm"
                />
              </div>
              <div>
                <label htmlFor="reg-sub" className="block text-xs font-medium text-slate-700 mb-1">
                  {category === 'Participant' ? 'Contest Segment' : 'Assigned Wing / Zone'}
                </label>
                <input
                  id="reg-sub"
                  type="text"
                  value={formSub}
                  onChange={(e) => setFormSub(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-300 rounded-md text-sm"
                />
              </div>
              <div className="flex justify-end gap-2 pt-3">
                <button
                  type="button"
                  disabled={isAdding}
                  onClick={() => {
                    setAddError('');
                    setShowAddModal(false);
                  }}
                  className="px-4 py-2 border border-slate-300 text-slate-700 text-xs font-medium rounded-md hover:bg-slate-50 disabled:opacity-50 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isAdding}
                  className="px-4 py-2 bg-emerald-700 text-white text-xs font-medium rounded-md hover:bg-emerald-800 disabled:opacity-60 cursor-pointer"
                >
                  {isAdding ? 'Saving...' : 'Generate Token & Save'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Edit Existing Record Modal */}
      {editingToken && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={`Edit ${category} Record`}
          className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-4"
        >
          <div className="bg-white border border-slate-200 rounded-lg max-w-md w-full p-6">
            <div className="flex items-start justify-between gap-2 mb-4">
              <div>
                <h2 className="text-lg font-bold text-slate-900">
                  Update {category} Details
                </h2>
                <p className="text-xs font-mono text-slate-500 mt-0.5">
                  {editingToken.tokenNumber} · {editingToken.registrationId}
                </p>
              </div>
              <span className="text-xs font-semibold text-slate-600">
                {editingToken.status}
              </span>
            </div>

            {editError && (
              <div className="mb-3 p-2.5 bg-red-50 border border-red-200 rounded text-xs text-red-700">
                {editError}
              </div>
            )}

            <form onSubmit={(e) => void handleEditSubmit(e)} className="space-y-3">
              <div>
                <label htmlFor="edit-fullname" className="block text-xs font-medium text-slate-700 mb-1">
                  Full Name *
                </label>
                <input
                  id="edit-fullname"
                  type="text"
                  required
                  value={editName}
                  onChange={(e) => setEditName(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-300 rounded-md text-sm"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label htmlFor="edit-designation" className="block text-xs font-medium text-slate-700 mb-1">
                    Designation / Role Title
                  </label>
                  <input
                    id="edit-designation"
                    type="text"
                    value={editDesignation}
                    onChange={(e) => setEditDesignation(e.target.value)}
                    placeholder="e.g. Dining Supervisor"
                    className="w-full px-3 py-2 border border-slate-300 rounded-md text-sm"
                  />
                </div>
                <div>
                  <label htmlFor="edit-phone" className="block text-xs font-medium text-slate-700 mb-1">
                    Phone Number
                  </label>
                  <input
                    id="edit-phone"
                    type="text"
                    value={editPhone}
                    onChange={(e) => setEditPhone(e.target.value)}
                    className="w-full px-3 py-2 border border-slate-300 rounded-md text-sm font-mono"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label htmlFor="edit-inst" className="block text-xs font-medium text-slate-700 mb-1">
                    Institution / Wing
                  </label>
                  <input
                    id="edit-inst"
                    type="text"
                    value={editInst}
                    onChange={(e) => setEditInst(e.target.value)}
                    className="w-full px-3 py-2 border border-slate-300 rounded-md text-sm"
                  />
                </div>
                <div>
                  <label htmlFor="edit-counter" className="block text-xs font-medium text-slate-700 mb-1">
                    Assigned Counter
                  </label>
                  <select
                    id="edit-counter"
                    value={editCounterId}
                    onChange={(e) => setEditCounterId(e.target.value)}
                    className="w-full px-3 py-2 border border-slate-300 rounded-md text-sm bg-white"
                  >
                    <option value="">Unassigned</option>
                    {counters.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.code} · {c.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label htmlFor="edit-sub" className="block text-xs font-medium text-slate-700 mb-1">
                  {category === 'Participant' ? 'Contest Segment' : 'Assigned Wing / Zone'}
                </label>
                <input
                  id="edit-sub"
                  type="text"
                  disabled={!canEditSubCategory}
                  value={editSub}
                  onChange={(e) => setEditSub(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-300 rounded-md text-sm disabled:bg-slate-100 disabled:text-slate-500"
                />
                {!canEditSubCategory && (
                  <p className="text-[11px] text-slate-500 mt-0.5">
                    Segment / wing classification is locked to Admin &amp; Super Admin roles.
                  </p>
                )}
              </div>

              <div>
                <label htmlFor="edit-resp" className="block text-xs font-medium text-slate-700 mb-1">
                  Duty / Operational Notes
                </label>
                <input
                  id="edit-resp"
                  type="text"
                  value={editResponsibility}
                  onChange={(e) => setEditResponsibility(e.target.value)}
                  placeholder="Optional duty assignment or notes"
                  className="w-full px-3 py-2 border border-slate-300 rounded-md text-sm"
                />
              </div>

              {perms.canCancelTokens && editingToken.status !== 'Collected' && (
                <div>
                  <label htmlFor="edit-status" className="block text-xs font-medium text-slate-700 mb-1">
                    Token Status
                  </label>
                  <select
                    id="edit-status"
                    value={editStatus}
                    onChange={(e) => setEditStatus(e.target.value as TokenStatus)}
                    className="w-full px-3 py-2 border border-slate-300 rounded-md text-sm bg-white"
                  >
                    <option value="Pending">Pending</option>
                    <option value="Cancelled">Cancelled</option>
                  </select>
                </div>
              )}

              <div className="flex justify-end gap-2 pt-3">
                <button
                  type="button"
                  onClick={() => setEditingToken(null)}
                  className="px-4 py-2 border border-slate-300 text-slate-700 text-xs font-medium rounded-md hover:bg-slate-50 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={editSaving}
                  className="px-4 py-2 bg-[#0A192F] text-white text-xs font-medium rounded-md hover:bg-slate-800 disabled:opacity-60 cursor-pointer"
                >
                  {editSaving ? 'Updating...' : 'Update Record'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      <TokenBadgeModal
        token={selectedBadgeToken}
        onClose={() => setSelectedBadgeToken(null)}
      />
    </div>
  );
};

