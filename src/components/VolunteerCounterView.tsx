import React, { useMemo, useState } from 'react';
import { Plus, Store, UserCheck, CheckCircle2, Clock, Pencil, Trash2, AlertCircle } from 'lucide-react';
import { useFest } from '../context/FestContext';
import { Counter, FoodToken, ROLE_PERMISSIONS } from '../types/fest';
import {
  allocateUniqueRegistrationId,
  allocateUniqueTokenStrings,
  findDuplicateCounterConflict,
} from '../utils/foodEngine';

interface VolunteerCounterViewProps {
  mode: 'Volunteer' | 'Counter';
}

export const VolunteerCounterView: React.FC<VolunteerCounterViewProps> = ({ mode }) => {
  const {
    currentUser,
    tokens,
    counters,
    activeCounterId,
    setActiveCounterId,
    addToken,
    updateTokenDetails,
    addCounter,
    updateCounter,
    deleteCounter,
  } = useFest();

  const [showAddVolunteer, setShowAddVolunteer] = useState(false);
  const [volName, setVolName] = useState('');
  const [volSub, setVolSub] = useState('Volunteer');
  const [volCounterId, setVolCounterId] = useState(counters[0]?.id || 'cnt-main-a');
  const [volResp, setVolResp] = useState('Queue Control & Token Assistance');
  const [volPhone, setVolPhone] = useState('');
  const [addVolError, setAddVolError] = useState<string | null>(null);
  const [addingVol, setAddingVol] = useState(false);

  const [editingVolunteer, setEditingVolunteer] = useState<FoodToken | null>(null);
  const [editVolName, setEditVolName] = useState('');
  const [editVolSub, setEditVolSub] = useState('Volunteer');
  const [editVolCounterId, setEditVolCounterId] = useState('');
  const [editVolResp, setEditVolResp] = useState('');
  const [editVolPhone, setEditVolPhone] = useState('');
  const [editVolSaving, setEditVolSaving] = useState(false);

  const [showAddCounter, setShowAddCounter] = useState(false);
  const [ctrName, setCtrName] = useState('');
  const [ctrCode, setCtrCode] = useState('');
  const [ctrLoc, setCtrLoc] = useState('');
  const [ctrOp, setCtrOp] = useState('');
  const [ctrMeals, setCtrMeals] = useState('300');
  const [addingCounter, setAddingCounter] = useState(false);
  const [addCtrError, setAddCtrError] = useState<string | null>(null);

  const [editingCounter, setEditingCounter] = useState<Counter | null>(null);
  const [editCtrName, setEditCtrName] = useState('');
  const [editCtrLoc, setEditCtrLoc] = useState('');
  const [editCtrOp, setEditCtrOp] = useState('');
  const [editCtrMeals, setEditCtrMeals] = useState('300');
  const [editCtrStatus, setEditCtrStatus] = useState<'Active' | 'Paused' | 'Closed'>('Closed');
  const [editCtrSaving, setEditCtrSaving] = useState(false);
  const [editCtrError, setEditCtrError] = useState<string | null>(null);
  const [counterActionError, setCounterActionError] = useState<string | null>(null);

  const [deletingCounterTarget, setDeletingCounterTarget] = useState<Counter | null>(null);
  const [deletingCounter, setDeletingCounter] = useState(false);
  const [deleteCtrError, setDeleteCtrError] = useState<string | null>(null);

  const volunteerTokens = useMemo(
    () => tokens.filter((t) => t.category === 'Volunteer'),
    [tokens]
  );

  if (!currentUser) return null;
  const perms = ROLE_PERMISSIONS[currentUser.role];
  const isSuperAdmin = currentUser.role === 'Super Admin';
  const canEditSubCategory =
    currentUser.role === 'Super Admin' || currentUser.role === 'Admin';

  const openEditCounterModal = (c: Counter) => {
    setEditingCounter(c);
    setEditCtrName(c.name);
    setEditCtrLoc(c.location);
    setEditCtrOp(c.operatorName || '');
    setEditCtrMeals(String(c.allocatedMeals));
    setEditCtrStatus(c.status);
    setEditCtrError(null);
  };

  const openEditVolunteerModal = (v: FoodToken) => {
    setEditingVolunteer(v);
    setEditVolName(v.fullName);
    setEditVolSub(v.subCategory || 'Volunteer');
    setEditVolCounterId(v.assignedCounterId || '');
    setEditVolResp(v.responsibility || '');
    setEditVolPhone(v.phone || '');
  };

  const handleAddVolunteer = async (e: React.FormEvent) => {
    e.preventDefault();
    if (addingVol) return;
    if (!volName.trim()) {
      setAddVolError('Full Name is required.');
      return;
    }
    setAddingVol(true);
    setAddVolError(null);
    try {
      const { tokenNumber, qrCode } = allocateUniqueTokenStrings('Volunteer', tokens);
      const registrationId = allocateUniqueRegistrationId('VOL', tokens);
      const res = await addToken({
        tokenNumber,
        qrCode,
        registrationId,
        fullName: volName.trim(),
        category: 'Volunteer',
        subCategory: volSub,
        assignedCounterId: volCounterId,
        responsibility: volResp.trim(),
        phone: volPhone.trim(),
        institution: 'BAUST CSE',
      });
      if (!res.ok) {
        setAddVolError(res.error || 'Duplicate or invalid personnel record.');
        return;
      }
      setVolName('');
      setVolPhone('');
      setShowAddVolunteer(false);
    } finally {
      setAddingVol(false);
    }
  };

  const handleEditVolunteer = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingVolunteer || !editVolName.trim()) return;
    setEditVolSaving(true);
    try {
      const patch: Partial<FoodToken> = {
        fullName: editVolName.trim(),
        assignedCounterId: editVolCounterId,
        responsibility: editVolResp.trim(),
        phone: editVolPhone.trim(),
      };
      if (canEditSubCategory) {
        patch.subCategory = editVolSub;
      }
      await updateTokenDetails(editingVolunteer.id, patch);
      setEditingVolunteer(null);
    } finally {
      setEditVolSaving(false);
    }
  };

  const handleAddCounter = async (e: React.FormEvent) => {
    e.preventDefault();
    if (addingCounter) return;
    const cleanName = ctrName.trim();
    const cleanCode = ctrCode.trim();
    const cleanOperator = ctrOp.trim();
    if (!cleanName || !cleanCode) {
      setAddCtrError('Counter ID and Counter Name are required.');
      return;
    }
    const conflict = findDuplicateCounterConflict(counters, {
      code: cleanCode,
      name: cleanName,
      operatorName: cleanOperator,
    });
    if (conflict) {
      setAddCtrError(conflict.error);
      return;
    }

    setAddingCounter(true);
    setAddCtrError(null);
    try {
      const res = await addCounter({
        name: cleanName,
        code: cleanCode,
        location: ctrLoc.trim() || 'BAUST Campus',
        operatorName: cleanOperator || 'Unassigned',
        allocatedMeals: Math.max(Number(ctrMeals) || 0, 0),
      });
      if (!res.ok) {
        setAddCtrError(res.error || 'Counter ID already exists');
        return;
      }
      setCtrName('');
      setCtrCode('');
      setCtrLoc('');
      setCtrOp('');
      setCtrMeals('300');
      setShowAddCounter(false);
    } catch (err) {
      setAddCtrError(err instanceof Error ? err.message : 'Failed to create counter.');
    } finally {
      setAddingCounter(false);
    }
  };

  const handleConfirmDeleteCounter = async () => {
    if (!deletingCounterTarget || deletingCounter) return;
    setDeletingCounter(true);
    setDeleteCtrError(null);
    try {
      const res = await deleteCounter(deletingCounterTarget.id);
      if (!res.ok) {
        setDeleteCtrError(res.error || 'Unable to remove counter.');
        return;
      }
      setDeletingCounterTarget(null);
    } catch (err) {
      setDeleteCtrError(err instanceof Error ? err.message : 'Unable to remove counter.');
    } finally {
      setDeletingCounter(false);
    }
  };

  const handleEditCounter = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingCounter || !editCtrName.trim() || editCtrSaving) return;
    const cleanName = editCtrName.trim();
    const cleanOperator = editCtrOp.trim();
    const conflict = findDuplicateCounterConflict(
      counters,
      { name: cleanName, operatorName: cleanOperator },
      editingCounter.id
    );
    if (conflict) {
      setEditCtrError(conflict.error);
      return;
    }
    setEditCtrSaving(true);
    setEditCtrError(null);
    try {
      const res = await updateCounter(editingCounter.id, {
        name: cleanName,
        location: editCtrLoc.trim() || 'BAUST Campus',
        operatorName: cleanOperator || 'Unassigned',
        allocatedMeals: Math.max(Number(editCtrMeals) || 0, 0),
        status: editCtrStatus,
      });
      if (!res.ok) {
        setEditCtrError(res.error || 'Could not update counter.');
        return;
      }
      setEditingCounter(null);
    } finally {
      setEditCtrSaving(false);
    }
  };

  if (mode === 'Counter') {
    return (
      <div className="space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
          <div>
            <h1 className="text-2xl font-bold text-slate-900 tracking-tight">
              Multi-Counter Live Operations
            </h1>
            <p className="text-sm text-slate-600 mt-0.5">
              Monitor counter allocations, operators, today&apos;s served, remaining food, and
              blocked duplicate attempts.
            </p>
          </div>
          {perms.canManagePeople && (
            <button
              type="button"
              onClick={() => {
                setAddCtrError(null);
                setShowAddCounter(true);
              }}
              className="inline-flex items-center gap-1.5 px-4 py-2 bg-emerald-700 text-white text-xs font-medium rounded-md hover:bg-emerald-800 cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              Add Serving Counter
            </button>
          )}
        </div>

        {counterActionError && (
          <div
            role="alert"
            className="p-3 bg-red-50 border border-red-200 rounded-md text-xs text-red-800 flex items-center justify-between gap-2"
          >
            <span>{counterActionError}</span>
            <button
              type="button"
              onClick={() => setCounterActionError(null)}
              className="font-medium text-red-900 underline cursor-pointer"
            >
              Dismiss
            </button>
          </div>
        )}

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
          {counters.map((c) => {
            const remaining = Math.max(c.allocatedMeals - c.servedCount, 0);
            const pct =
              c.allocatedMeals > 0 ? Math.round((c.servedCount / c.allocatedMeals) * 100) : 0;
            const isSelected = c.id === activeCounterId;
            return (
              <div
                key={c.id}
                className={`bg-white border rounded-lg p-5 flex flex-col justify-between ${
                  isSelected ? 'border-emerald-600 ring-1 ring-emerald-600/20' : 'border-slate-200'
                }`}
              >
                <div>
                  <div className="flex items-start justify-between gap-2 mb-3">
                    <div>
                      <p className="text-xs font-mono text-slate-500">{c.code}</p>
                      <h2 className="text-base font-bold text-slate-900">{c.name}</h2>
                      <p className="text-xs text-slate-500 mt-0.5">{c.location}</p>
                    </div>
                    <span
                      className={`text-xs font-semibold ${
                        c.status === 'Active'
                          ? 'text-emerald-700'
                          : c.status === 'Paused'
                          ? 'text-amber-700'
                          : 'text-red-700'
                      }`}
                    >
                      {c.status === 'Paused' && remaining === 0
                        ? 'Paused (0 Stock)'
                        : c.status}
                    </span>
                  </div>

                  <p className="text-xs text-slate-600 mb-4">
                    Operator: <strong className="text-slate-900">{c.operatorName || 'Unassigned'}</strong>
                  </p>

                  <div className="grid grid-cols-3 gap-2 mb-4">
                    <div className="p-2.5 bg-slate-50 rounded">
                      <p className="text-xs text-slate-500">Served</p>
                      <p className="font-mono text-lg font-semibold text-emerald-700 tabular-nums">
                        {c.servedCount}
                      </p>
                    </div>
                    <div className="p-2.5 bg-slate-50 rounded">
                      <p className="text-xs text-slate-500">Remaining</p>
                      <p className="font-mono text-lg font-semibold text-[#0A192F] tabular-nums">
                        {remaining}
                      </p>
                    </div>
                    <div className="p-2.5 bg-slate-50 rounded">
                      <p className="text-xs text-slate-500">Duplicates</p>
                      <p className="font-mono text-lg font-semibold text-red-700 tabular-nums">
                        {c.duplicateAttempts}
                      </p>
                    </div>
                  </div>

                  <div className="mb-4">
                    <div className="flex justify-between text-xs text-slate-500 font-mono mb-1">
                      <span>Utilization</span>
                      <span>
                        {c.servedCount}/{c.allocatedMeals} ({pct}%)
                      </span>
                    </div>
                    <div className="w-full h-1.5 bg-slate-200 rounded-sm overflow-hidden">
                      <div className="h-full bg-[#0A192F]" style={{ width: `${pct}%` }} />
                    </div>
                  </div>
                </div>

                <div className="pt-3 border-t border-slate-200 flex items-center justify-between gap-2 flex-wrap">
                  <button
                    type="button"
                    onClick={() => setActiveCounterId(c.id)}
                    className={`px-3 py-1.5 text-xs font-medium rounded-md cursor-pointer ${
                      isSelected
                        ? 'bg-[#0A192F] text-white'
                        : 'border border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    {isSelected ? 'Selected Station' : 'Select Station'}
                  </button>

                  {(perms.canManagePeople || isSuperAdmin) && (
                    <div className="flex items-center gap-1.5 flex-wrap justify-end">
                      {perms.canManagePeople && c.status !== 'Active' && (
                        <button
                          type="button"
                          onClick={async () => {
                            setCounterActionError(null);
                            const res = await updateCounter(c.id, { status: 'Active' });
                            if (!res.ok) {
                              setCounterActionError(
                                res.error || 'Could not activate counter.'
                              );
                            } else {
                              setActiveCounterId(c.id);
                            }
                          }}
                          aria-label={`Start ${c.name} (${c.code})`}
                          className="inline-flex items-center gap-1 px-2.5 py-1 bg-emerald-700 text-white text-xs font-medium rounded hover:bg-emerald-800 cursor-pointer"
                        >
                          Start Counter
                        </button>
                      )}
                      {perms.canManagePeople && (
                        <>
                          <button
                            type="button"
                            onClick={() => openEditCounterModal(c)}
                            aria-label={`Edit ${c.name}`}
                            className="inline-flex items-center gap-1 px-2.5 py-1 border border-slate-300 bg-white text-slate-700 text-xs font-medium rounded hover:bg-slate-50 cursor-pointer"
                          >
                            <Pencil className="w-3 h-3" />
                            Edit
                          </button>
                          <select
                            aria-label={`Status for ${c.name}`}
                            value={c.status}
                            onChange={async (e) => {
                              setCounterActionError(null);
                              const nextStatus = e.target.value as 'Active' | 'Paused' | 'Closed';
                              const res = await updateCounter(c.id, {
                                status: nextStatus,
                              });
                              if (!res.ok) {
                                setCounterActionError(
                                  res.error || 'Could not update counter status.'
                                );
                              } else if (nextStatus === 'Active') {
                                setActiveCounterId(c.id);
                              }
                            }}
                            className="px-2 py-1 border border-slate-300 rounded text-xs text-slate-700"
                          >
                            <option value="Active">Active</option>
                            <option value="Paused">Paused</option>
                            <option value="Closed">Closed</option>
                          </select>
                        </>
                      )}
                      {isSuperAdmin && (
                        <button
                          type="button"
                          onClick={() => {
                            setDeleteCtrError(null);
                            setDeletingCounterTarget(c);
                          }}
                          aria-label={`Delete ${c.name} (${c.code})`}
                          className="inline-flex items-center gap-1 px-2.5 py-1 border border-red-200 bg-red-50 text-red-700 text-xs font-medium rounded hover:bg-red-100 cursor-pointer"
                        >
                          <Trash2 className="w-3 h-3" />
                          Delete
                        </button>
                      )}
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>

        {showAddCounter && (
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Add Serving Counter"
            className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-4"
          >
            <div className="bg-white border border-slate-200 rounded-lg max-w-md w-full p-6">
              <h2 className="text-lg font-bold text-slate-900 mb-4 flex items-center gap-2">
                <Store className="w-5 h-5 text-emerald-700" />
                Provision New Counter
              </h2>
              {addCtrError && (
                <div
                  role="alert"
                  className="mb-3.5 p-3 bg-red-50 border border-red-200 rounded-md text-xs text-red-800 flex items-center gap-2"
                >
                  <AlertCircle className="w-4 h-4 text-red-600 shrink-0" />
                  <span>{addCtrError}</span>
                </div>
              )}
              <form onSubmit={(e) => void handleAddCounter(e)} className="space-y-3.5">
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label htmlFor="ctr-code" className="block text-xs font-medium text-slate-700 mb-1">
                      Counter ID / Code *
                    </label>
                    <input
                      id="ctr-code"
                      type="text"
                      required
                      placeholder="CTR-06"
                      value={ctrCode}
                      onChange={(e) => {
                        setCtrCode(e.target.value);
                        if (addCtrError) setAddCtrError(null);
                      }}
                      className="w-full px-3 py-2 border border-slate-300 rounded-md text-sm font-mono"
                    />
                  </div>
                  <div>
                    <label htmlFor="ctr-meals" className="block text-xs font-medium text-slate-700 mb-1">
                      Meal Allocation *
                    </label>
                    <input
                      id="ctr-meals"
                      type="number"
                      min={1}
                      required
                      value={ctrMeals}
                      onChange={(e) => setCtrMeals(e.target.value)}
                      className="w-full px-3 py-2 border border-slate-300 rounded-md text-sm font-mono"
                    />
                  </div>
                </div>
                <div>
                  <label htmlFor="ctr-name" className="block text-xs font-medium text-slate-700 mb-1">
                    Counter Name *
                  </label>
                  <input
                    id="ctr-name"
                    type="text"
                    required
                    value={ctrName}
                    onChange={(e) => {
                      setCtrName(e.target.value);
                      if (addCtrError) setAddCtrError(null);
                    }}
                    className="w-full px-3 py-2 border border-slate-300 rounded-md text-sm"
                  />
                </div>
                <p className="text-[11px] text-slate-500 bg-slate-50 border border-slate-200 rounded px-2.5 py-1.5">
                  Default status: <strong className="text-slate-800">Closed</strong>. Click{' '}
                  <strong className="text-slate-800">Start Counter</strong> when serving begins to switch it to Active.
                </p>
                <div>
                  <label htmlFor="ctr-loc" className="block text-xs font-medium text-slate-700 mb-1">
                    Campus Location
                  </label>
                  <input
                    id="ctr-loc"
                    type="text"
                    value={ctrLoc}
                    onChange={(e) => setCtrLoc(e.target.value)}
                    className="w-full px-3 py-2 border border-slate-300 rounded-md text-sm"
                  />
                </div>
                <div>
                  <label htmlFor="ctr-op" className="block text-xs font-medium text-slate-700 mb-1">
                    Lead Operator Name
                  </label>
                  <input
                    id="ctr-op"
                    type="text"
                    value={ctrOp}
                    onChange={(e) => {
                      setCtrOp(e.target.value);
                      if (addCtrError) setAddCtrError(null);
                    }}
                    className="w-full px-3 py-2 border border-slate-300 rounded-md text-sm"
                  />
                </div>
                <div className="flex justify-end gap-2 pt-3">
                  <button
                    type="button"
                    disabled={addingCounter}
                    onClick={() => {
                      setAddCtrError(null);
                      setShowAddCounter(false);
                    }}
                    className="px-4 py-2 border border-slate-300 text-slate-700 text-xs font-medium rounded-md disabled:opacity-50 cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={addingCounter}
                    className="px-4 py-2 bg-emerald-700 text-white text-xs font-medium rounded-md hover:bg-emerald-800 disabled:opacity-60 cursor-pointer"
                  >
                    {addingCounter ? 'Creating...' : 'Create Counter'}
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}

        {editingCounter && (
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Edit Serving Counter"
            className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-4"
          >
            <div className="bg-white border border-slate-200 rounded-lg max-w-md w-full p-6">
              <div className="flex items-start justify-between gap-2 mb-4">
                <div>
                  <h2 className="text-lg font-bold text-slate-900 flex items-center gap-2">
                    <Store className="w-5 h-5 text-emerald-700" />
                    Update Serving Counter
                  </h2>
                  <p className="text-xs font-mono text-slate-500 mt-0.5">
                    {editingCounter.code}
                  </p>
                </div>
              </div>
              {editCtrError && (
                <div
                  role="alert"
                  className="mb-3.5 p-3 bg-red-50 border border-red-200 rounded-md text-xs text-red-800 flex items-center gap-2"
                >
                  <AlertCircle className="w-4 h-4 text-red-600 shrink-0" />
                  <span>{editCtrError}</span>
                </div>
              )}
              <form onSubmit={(e) => void handleEditCounter(e)} className="space-y-3.5">
                <div>
                  <label htmlFor="edit-ctr-name" className="block text-xs font-medium text-slate-700 mb-1">
                    Counter Name *
                  </label>
                  <input
                    id="edit-ctr-name"
                    type="text"
                    required
                    value={editCtrName}
                    onChange={(e) => {
                      setEditCtrName(e.target.value);
                      if (editCtrError) setEditCtrError(null);
                    }}
                    className="w-full px-3 py-2 border border-slate-300 rounded-md text-sm"
                  />
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label htmlFor="edit-ctr-meals" className="block text-xs font-medium text-slate-700 mb-1">
                      Meal Allocation *
                    </label>
                    <input
                      id="edit-ctr-meals"
                      type="number"
                      min={0}
                      required
                      value={editCtrMeals}
                      onChange={(e) => setEditCtrMeals(e.target.value)}
                      className="w-full px-3 py-2 border border-slate-300 rounded-md text-sm font-mono"
                    />
                  </div>
                  <div>
                    <label htmlFor="edit-ctr-status" className="block text-xs font-medium text-slate-700 mb-1">
                      Status
                    </label>
                    <select
                      id="edit-ctr-status"
                      value={editCtrStatus}
                      onChange={(e) =>
                        setEditCtrStatus(e.target.value as 'Active' | 'Paused' | 'Closed')
                      }
                      className="w-full px-3 py-2 border border-slate-300 rounded-md text-sm bg-white"
                    >
                      <option value="Active">Active</option>
                      <option value="Paused">Paused</option>
                      <option value="Closed">Closed</option>
                    </select>
                  </div>
                </div>
                <div>
                  <label htmlFor="edit-ctr-loc" className="block text-xs font-medium text-slate-700 mb-1">
                    Campus Location
                  </label>
                  <input
                    id="edit-ctr-loc"
                    type="text"
                    value={editCtrLoc}
                    onChange={(e) => setEditCtrLoc(e.target.value)}
                    className="w-full px-3 py-2 border border-slate-300 rounded-md text-sm"
                  />
                </div>
                <div>
                  <label htmlFor="edit-ctr-op" className="block text-xs font-medium text-slate-700 mb-1">
                    Lead Operator Name
                  </label>
                  <input
                    id="edit-ctr-op"
                    type="text"
                    value={editCtrOp}
                    onChange={(e) => {
                      setEditCtrOp(e.target.value);
                      if (editCtrError) setEditCtrError(null);
                    }}
                    className="w-full px-3 py-2 border border-slate-300 rounded-md text-sm"
                  />
                </div>
                <div className="flex justify-end gap-2 pt-3">
                  <button
                    type="button"
                    onClick={() => setEditingCounter(null)}
                    className="px-4 py-2 border border-slate-300 text-slate-700 text-xs font-medium rounded-md cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={editCtrSaving}
                    className="px-4 py-2 bg-[#0A192F] text-white text-xs font-medium rounded-md disabled:opacity-60 cursor-pointer"
                  >
                    {editCtrSaving ? 'Updating...' : 'Update Counter'}
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}

        {deletingCounterTarget && isSuperAdmin && (
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Confirm Delete Counter"
            className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-4"
          >
            <div className="bg-white border border-slate-200 rounded-lg max-w-md w-full p-6 space-y-4">
              <div className="flex items-start gap-3">
                <div className="w-10 h-10 rounded-full bg-red-50 border border-red-200 flex items-center justify-center shrink-0">
                  <Trash2 className="w-5 h-5 text-red-700" />
                </div>
                <div>
                  <h2 className="text-base font-bold text-slate-900">Delete Serving Counter?</h2>
                  <p className="text-xs text-slate-600 mt-1 leading-relaxed">
                    Are you sure you want to permanently remove{' '}
                    <strong className="font-mono text-slate-900">
                      {deletingCounterTarget.code}
                    </strong>{' '}
                    ({deletingCounterTarget.name})?
                    {deletingCounterTarget.servedCount > 0
                      ? ` This counter currently shows ${deletingCounterTarget.servedCount} served meals.`
                      : ' This action cannot be undone.'}
                  </p>
                </div>
              </div>

              {deleteCtrError && (
                <div
                  role="alert"
                  className="p-3 bg-red-50 border border-red-200 rounded-md text-xs text-red-800"
                >
                  {deleteCtrError}
                </div>
              )}

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  disabled={deletingCounter}
                  onClick={() => setDeletingCounterTarget(null)}
                  className="px-4 py-2 border border-slate-300 text-slate-700 text-xs font-medium rounded-md disabled:opacity-50 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={deletingCounter}
                  onClick={() => void handleConfirmDeleteCounter()}
                  className="px-4 py-2 bg-red-700 text-white text-xs font-medium rounded-md hover:bg-red-800 disabled:opacity-60 cursor-pointer"
                >
                  {deletingCounter ? 'Deleting...' : 'Delete Counter'}
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    );
  }

  // Volunteer, Worker, Organizer & Committee Management
  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 tracking-tight">
            Volunteers, Organizers &amp; Committee
          </h1>
          <p className="text-sm text-slate-600 mt-0.5">
            Assign serving counters, operational responsibilities, and track meal status.
          </p>
        </div>

        {perms.canManagePeople && (
          <button
            type="button"
            onClick={() => {
              setAddVolError(null);
              setShowAddVolunteer(true);
            }}
            className="inline-flex items-center gap-1.5 px-4 py-2 bg-emerald-700 text-white text-xs font-medium rounded-md hover:bg-emerald-800 cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            Add Personnel
          </button>
        )}
      </div>

      <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-sm">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-xs font-medium text-slate-600">
                <th className="py-3 px-4">Personnel</th>
                <th className="py-3 px-4">Wing / Role</th>
                <th className="py-3 px-4">Assigned Counter</th>
                <th className="py-3 px-4">Responsibility</th>
                <th className="py-3 px-4">Meal Status</th>
                {perms.canManagePeople && <th className="py-3 px-4 text-right">Actions</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {volunteerTokens.map((v) => (
                <tr key={v.id} className="hover:bg-slate-50/70">
                  <td className="py-3 px-4">
                    <p className="font-semibold text-slate-900">{v.fullName}</p>
                    <p className="text-xs font-mono text-slate-500">
                      {v.tokenNumber} · {v.phone || 'No phone'}
                    </p>
                  </td>
                  <td className="py-3 px-4 text-xs text-slate-700 font-medium">
                    {v.subCategory || 'Volunteer'}
                  </td>
                  <td className="py-3 px-4">
                    {perms.canManagePeople ? (
                      <select
                        aria-label={`Assign counter for ${v.fullName}`}
                        value={v.assignedCounterId || ''}
                        onChange={(e) =>
                          void updateTokenDetails(v.id, { assignedCounterId: e.target.value })
                        }
                        className="px-2 py-1 border border-slate-300 rounded text-xs text-slate-800 bg-white"
                      >
                        <option value="">Unassigned</option>
                        {counters.map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.code} · {c.name}
                          </option>
                        ))}
                      </select>
                    ) : (
                      <span className="text-xs text-slate-700">
                        {counters.find((c) => c.id === v.assignedCounterId)?.name || 'Unassigned'}
                      </span>
                    )}
                  </td>
                  <td className="py-3 px-4 text-xs text-slate-600">
                    {v.responsibility || 'General Fest Support'}
                  </td>
                  <td className="py-3 px-4 whitespace-nowrap">
                    {v.status === 'Collected' ? (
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
                  {perms.canManagePeople && (
                    <td className="py-3 px-4 text-right whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => openEditVolunteerModal(v)}
                        aria-label={`Edit ${v.fullName}`}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 border border-slate-300 bg-white text-slate-700 text-xs font-medium rounded hover:bg-slate-50 cursor-pointer"
                      >
                        <Pencil className="w-3.5 h-3.5" />
                        Edit
                      </button>
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {showAddVolunteer && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Add Volunteer or Committee Member"
          className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-4"
        >
          <div className="bg-white border border-slate-200 rounded-lg max-w-md w-full p-6">
            <h2 className="text-lg font-bold text-slate-900 mb-4 flex items-center gap-2">
              <UserCheck className="w-5 h-5 text-emerald-700" />
              Assign Volunteer / Committee
            </h2>
            {addVolError && (
              <div
                role="alert"
                className="mb-3.5 p-2.5 bg-red-50 border border-red-200 rounded text-xs text-red-800"
              >
                {addVolError}
              </div>
            )}
            <form onSubmit={(e) => void handleAddVolunteer(e)} className="space-y-3.5">
              <div>
                <label htmlFor="vol-name" className="block text-xs font-medium text-slate-700 mb-1">
                  Full Name *
                </label>
                <input
                  id="vol-name"
                  type="text"
                  required
                  value={volName}
                  onChange={(e) => setVolName(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-300 rounded-md text-sm"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label htmlFor="vol-role" className="block text-xs font-medium text-slate-700 mb-1">
                    Classification
                  </label>
                  <select
                    id="vol-role"
                    value={volSub}
                    onChange={(e) => setVolSub(e.target.value)}
                    className="w-full px-3 py-2 border border-slate-300 rounded-md text-sm"
                  >
                    <option value="Volunteer">Volunteer</option>
                    <option value="Worker">Worker</option>
                    <option value="Organizer">Organizer</option>
                    <option value="Committee">Committee Member</option>
                  </select>
                </div>
                <div>
                  <label htmlFor="vol-ctr" className="block text-xs font-medium text-slate-700 mb-1">
                    Counter
                  </label>
                  <select
                    id="vol-ctr"
                    value={volCounterId}
                    onChange={(e) => setVolCounterId(e.target.value)}
                    className="w-full px-3 py-2 border border-slate-300 rounded-md text-sm"
                  >
                    {counters.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.code}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
              <div>
                <label htmlFor="vol-resp" className="block text-xs font-medium text-slate-700 mb-1">
                  Assigned Responsibility
                </label>
                <input
                  id="vol-resp"
                  type="text"
                  value={volResp}
                  onChange={(e) => setVolResp(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-300 rounded-md text-sm"
                />
              </div>
              <div>
                <label htmlFor="vol-phone" className="block text-xs font-medium text-slate-700 mb-1">
                  Phone
                </label>
                <input
                  id="vol-phone"
                  type="text"
                  value={volPhone}
                  onChange={(e) => setVolPhone(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-300 rounded-md text-sm font-mono"
                />
              </div>
              <div className="flex justify-end gap-2 pt-3">
                <button
                  type="button"
                  disabled={addingVol}
                  onClick={() => {
                    setAddVolError(null);
                    setShowAddVolunteer(false);
                  }}
                  className="px-4 py-2 border border-slate-300 text-slate-700 text-xs font-medium rounded-md disabled:opacity-50 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={addingVol}
                  className="px-4 py-2 bg-emerald-700 text-white text-xs font-medium rounded-md disabled:opacity-60 cursor-pointer"
                >
                  {addingVol ? 'Saving...' : 'Save Assignment'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {editingVolunteer && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Edit Personnel Record"
          className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-4"
        >
          <div className="bg-white border border-slate-200 rounded-lg max-w-md w-full p-6">
            <div className="mb-4">
              <h2 className="text-lg font-bold text-slate-900 flex items-center gap-2">
                <UserCheck className="w-5 h-5 text-emerald-700" />
                Update Personnel Record
              </h2>
              <p className="text-xs font-mono text-slate-500 mt-0.5">
                {editingVolunteer.tokenNumber} · {editingVolunteer.registrationId}
              </p>
            </div>
            <form onSubmit={(e) => void handleEditVolunteer(e)} className="space-y-3.5">
              <div>
                <label htmlFor="edit-vol-name" className="block text-xs font-medium text-slate-700 mb-1">
                  Full Name *
                </label>
                <input
                  id="edit-vol-name"
                  type="text"
                  required
                  value={editVolName}
                  onChange={(e) => setEditVolName(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-300 rounded-md text-sm"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label htmlFor="edit-vol-role" className="block text-xs font-medium text-slate-700 mb-1">
                    Classification
                  </label>
                  <select
                    id="edit-vol-role"
                    disabled={!canEditSubCategory}
                    value={editVolSub}
                    onChange={(e) => setEditVolSub(e.target.value)}
                    className="w-full px-3 py-2 border border-slate-300 rounded-md text-sm bg-white disabled:bg-slate-100 disabled:text-slate-500"
                  >
                    <option value="Volunteer">Volunteer</option>
                    <option value="Worker">Worker</option>
                    <option value="Organizer">Organizer</option>
                    <option value="Committee">Committee Member</option>
                  </select>
                </div>
                <div>
                  <label htmlFor="edit-vol-ctr" className="block text-xs font-medium text-slate-700 mb-1">
                    Counter
                  </label>
                  <select
                    id="edit-vol-ctr"
                    value={editVolCounterId}
                    onChange={(e) => setEditVolCounterId(e.target.value)}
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
                <label htmlFor="edit-vol-resp" className="block text-xs font-medium text-slate-700 mb-1">
                  Assigned Responsibility
                </label>
                <input
                  id="edit-vol-resp"
                  type="text"
                  value={editVolResp}
                  onChange={(e) => setEditVolResp(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-300 rounded-md text-sm"
                />
              </div>
              <div>
                <label htmlFor="edit-vol-phone" className="block text-xs font-medium text-slate-700 mb-1">
                  Phone
                </label>
                <input
                  id="edit-vol-phone"
                  type="text"
                  value={editVolPhone}
                  onChange={(e) => setEditVolPhone(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-300 rounded-md text-sm font-mono"
                />
              </div>
              <div className="flex justify-end gap-2 pt-3">
                <button
                  type="button"
                  onClick={() => setEditingVolunteer(null)}
                  className="px-4 py-2 border border-slate-300 text-slate-700 text-xs font-medium rounded-md cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={editVolSaving}
                  className="px-4 py-2 bg-[#0A192F] text-white text-xs font-medium rounded-md disabled:opacity-60 cursor-pointer"
                >
                  {editVolSaving ? 'Updating...' : 'Update Personnel'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};

