import React, { useMemo, useState } from 'react';
import * as XLSX from 'xlsx';
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  History,
  RotateCcw,
  Upload,
} from 'lucide-react';
import { useFest } from '../context/FestContext';
import { BulkImportBatch, FoodToken } from '../types/fest';
import {
  BulkRowPreview,
  BulkUploadCategory,
  parseAndValidateBulkRows,
  trimAndValidateBulkSheetMatrix,
} from '../utils/foodEngine';
import { formatBdtDateTime } from '../utils/bdtTime';

const BULK_CATEGORIES: BulkUploadCategory[] = [
  'Participants',
  'Judges',
  'VIP Guests',
  'Special Guests',
  'Chief Guests',
  'Volunteers',
  'Staff',
  'Cleaners',
];

const TEMPLATE_CSV = `Token Number,Registration ID,Full Name,Category,SubCategory,Institution,Phone,Status
,ICPC-27-901,Nafis Rahman,Participants,Contestant,BUET,01711220901,Pending
,JDG-27-902,Dr. Shafiqul Islam,Judges,Programming Jury,DU CSE,01711220902,Pending
,GST-27-903,Ambassador Rafiqul Alam,VIP Guests,VIP Guest,Ministry of ICT,01711220903,Pending
,GST-27-904,Engr. Farhana Yasmin,Special Guests,Special Guest,Bangladesh Computer Council,01711220904,Pending
,VOL-27-905,Mehedi Hasan,Volunteers,Floor Volunteer,BAUST CSE,01711220905,Pending
,STF-27-906,Abdul Karim,Staff,Catering Crew,BAUST Mess,01711220906,Pending
,CLN-27-907,Sajib Mia,Cleaners,Sanitation Crew,BAUST Facility,01711220907,Pending`;

const SAMPLE_WITH_DUPLICATE_CSV = `${TEMPLATE_CSV}
,HACK-27-014,Tariqul Islam Rafi (Dup Test),Participants,Contestant,RUET,01911223344,Pending`;

export const BulkUploadView: React.FC = () => {
  const { tokens, importBatches, bulkImportTokens, rollbackImportBatch } = useFest();

  const [defaultCategory, setDefaultCategory] = useState<BulkUploadCategory>('Participants');
  const [csvText, setCsvText] = useState('');
  const [sourceFileName, setSourceFileName] = useState<string>('manual_csv_entry.csv');
  const [sourceType, setSourceType] = useState<'CSV' | 'XLSX' | 'PASTE'>('PASTE');
  const [previews, setPreviews] = useState<BulkRowPreview[]>([]);
  const [lastUploadResult, setLastUploadResult] = useState<{
    batch: BulkImportBatch;
    totalRecords: number;
    imported: number;
    failed: number;
    duplicate: number;
  } | null>(null);
  const [rollbackNotice, setRollbackNotice] = useState<string | null>(null);
  const [importError, setImportError] = useState<string | null>(null);
  const [isProcessing, setIsProcessing] = useState(false);

  const latestActiveBatch = useMemo(
    () => importBatches.find((b) => b.status === 'Active') || null,
    [importBatches]
  );

  const applySheetMatrix = (
    matrix: unknown[][],
    cat: BulkUploadCategory,
    fileLabel: string,
    src: 'CSV' | 'XLSX' | 'PASTE'
  ) => {
    const check = trimAndValidateBulkSheetMatrix(matrix);
    setSourceFileName(fileLabel);
    setSourceType(src);
    setLastUploadResult(null);
    setRollbackNotice(null);
    if (!check.ok) {
      setImportError(check.error || 'Invalid CSV or Excel format.');
      setPreviews([]);
      return;
    }
    setImportError(null);
    setPreviews(parseAndValidateBulkRows(check.rows, tokens, cat));
  };

  const parseCsvText = (
    raw: string,
    cat: BulkUploadCategory,
    fileLabel = 'pasted_roster.csv',
    src: 'CSV' | 'XLSX' | 'PASTE' = 'PASTE'
  ) => {
    try {
      const workbook = XLSX.read(raw, { type: 'string', raw: true });
      const firstSheet = workbook.Sheets[workbook.SheetNames[0]];
      if (!firstSheet) {
        setImportError('No worksheet data found in the pasted CSV.');
        setPreviews([]);
        return;
      }
      const matrix = XLSX.utils.sheet_to_json<unknown[]>(firstSheet, {
        header: 1,
        defval: '',
        blankrows: false,
      });
      applySheetMatrix(matrix, cat, fileLabel, src);
    } catch (err) {
      setImportError(err instanceof Error ? err.message : 'Unable to parse CSV input.');
      setPreviews([]);
    }
  };

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const isExcel = /\.(xlsx|xls)$/i.test(file.name);
    try {
      const buffer = await file.arrayBuffer();
      const workbook = XLSX.read(buffer, { type: 'array' });
      const firstSheet = workbook.Sheets[workbook.SheetNames[0]];
      if (!firstSheet) {
        setImportError(`"${file.name}" does not contain a readable worksheet.`);
        setPreviews([]);
        return;
      }
      const matrix = XLSX.utils.sheet_to_json<unknown[]>(firstSheet, {
        header: 1,
        defval: '',
        blankrows: false,
        raw: false,
      });
      applySheetMatrix(matrix, defaultCategory, file.name, isExcel ? 'XLSX' : 'CSV');
    } catch (err) {
      setImportError(err instanceof Error ? err.message : `Unable to read "${file.name}".`);
      setPreviews([]);
    }
  };

  const handleDownloadSampleCsv = () => {
    const blob = new Blob([TEMPLATE_CSV], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'baust_cse_fest_2027_bulk_template.csv';
    link.click();
    URL.revokeObjectURL(url);
  };

  const handleLoadSample = () => {
    setCsvText(SAMPLE_WITH_DUPLICATE_CSV);
    parseCsvText(
      SAMPLE_WITH_DUPLICATE_CSV,
      defaultCategory,
      'sample_roster_preview.csv',
      'PASTE'
    );
  };

  const handleImportValid = async () => {
    if (previews.length === 0 || isProcessing) return;
    setIsProcessing(true);
    try {
      const result = await bulkImportTokens(previews, {
        fileName: sourceFileName,
        sourceType,
      });
      setLastUploadResult(result);
      setPreviews([]);
      setCsvText('');
      setRollbackNotice(null);
    } finally {
      setIsProcessing(false);
    }
  };

  const handleRollbackBatch = async (batch: BulkImportBatch) => {
    if (isProcessing || batch.status === 'Rolled Back') return;
    setIsProcessing(true);
    try {
      const res = await rollbackImportBatch(batch.id);
      setRollbackNotice(
        `Rolled back "${batch.fileName}": removed ${res.removedCount} tokens${
          res.preservedCollectedCount > 0
            ? ` (${res.preservedCollectedCount} already-collected tokens preserved)`
            : ''
        }.`
      );
      if (lastUploadResult?.batch.id === batch.id) {
        setLastUploadResult((prev) =>
          prev
            ? {
                ...prev,
                batch: { ...prev.batch, status: 'Rolled Back' },
              }
            : null
        );
      }
    } finally {
      setIsProcessing(false);
    }
  };

  const buildExportRows = (batchTokens: FoodToken[]) =>
    batchTokens.map((t) => ({
      'Token Number': t.tokenNumber,
      'QR Code': t.qrCode || 'N/A (Name Verify Only)',
      'Registration ID': t.registrationId,
      'Full Name': t.fullName,
      Category: t.category,
      SubCategory: t.subCategory || '',
      Institution: t.institution || '',
      Phone: t.phone || '',
      Status: t.status,
      'Import Batch ID': t.importBatchId || '',
    }));

  const handleExportBatch = (batchId: string, format: 'csv' | 'xlsx') => {
    const batchTokens = tokens.filter((t) => t.importBatchId === batchId);
    const rows = buildExportRows(batchTokens);
    const ws = XLSX.utils.json_to_sheet(
      rows.length > 0
        ? rows
        : [
            {
              'Token Number': '',
              'QR Code': '',
              'Registration ID': '',
              'Full Name': 'No active tokens remaining in this batch',
              Category: '',
              SubCategory: '',
              Institution: '',
              Phone: '',
              Status: '',
              'Import Batch ID': batchId,
            },
          ]
    );
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Uploaded_Data');
    if (format === 'csv') {
      const csvOut = XLSX.utils.sheet_to_csv(ws);
      const blob = new Blob([csvOut], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `bulk_uploaded_${batchId}.csv`;
      link.click();
      URL.revokeObjectURL(url);
    } else {
      XLSX.writeFile(wb, `bulk_uploaded_${batchId}.xlsx`);
    }
  };

  const validCount = previews.filter((p) => p.isValid && !p.isDuplicate).length;
  const dupCount = previews.filter((p) => p.isDuplicate).length;
  const failedCount = previews.filter((p) => !p.isValid && !p.isDuplicate).length;

  return (
    <div className="space-y-6">
      <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 tracking-tight">
            Bulk Entry &amp; Roster Import System
          </h1>
          <p className="text-sm text-slate-600 mt-0.5">
            Upload CSV or Excel (.xlsx) files for Participants, Judges, VIP Guests, Special Guests,
            Volunteers, Staff, and Cleaners.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={handleDownloadSampleCsv}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-white border border-slate-300 text-slate-800 text-xs font-medium rounded-md hover:bg-slate-50 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5 text-emerald-700" />
            Download Sample CSV Template
          </button>

          <button
            type="button"
            disabled={!latestActiveBatch || isProcessing}
            onClick={() => latestActiveBatch && void handleRollbackBatch(latestActiveBatch)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-white border border-red-300 text-red-700 text-xs font-medium rounded-md hover:bg-red-50 disabled:opacity-40 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            Rollback Last Upload
          </button>
        </div>
      </div>

      {/* Upload Result Summary */}
      {lastUploadResult && (
        <div
          role="status"
          className="bg-white border border-emerald-300 rounded-lg p-5 space-y-4"
        >
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
            <div className="flex items-center gap-2.5 text-emerald-900">
              <CheckCircle2 className="w-5 h-5 text-emerald-700 shrink-0" />
              <div>
                <h2 className="text-sm font-bold">Upload Summary · {lastUploadResult.batch.fileName}</h2>
                <p className="text-xs text-slate-600">
                  Duplicate and invalid rows were blocked prior to database insertion.
                </p>
              </div>
            </div>

            {lastUploadResult.imported > 0 && lastUploadResult.batch.status === 'Active' && (
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => handleExportBatch(lastUploadResult.batch.id, 'csv')}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-[#0A192F] text-white text-xs font-medium rounded-md hover:bg-slate-800 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" />
                  Export Uploaded Data (CSV)
                </button>
                <button
                  type="button"
                  onClick={() => handleExportBatch(lastUploadResult.batch.id, 'xlsx')}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 border border-slate-300 bg-white text-slate-800 text-xs font-medium rounded-md hover:bg-slate-50 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-700" />
                  Export Excel (.xlsx)
                </button>
              </div>
            )}
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-2 border-t border-slate-200">
            <div className="p-3 bg-slate-50 rounded-md">
              <p className="text-xs text-slate-500">Total Records</p>
              <p className="font-mono text-xl font-bold text-slate-900 tabular-nums mt-0.5">
                {lastUploadResult.totalRecords}
              </p>
            </div>
            <div className="p-3 bg-emerald-50 rounded-md">
              <p className="text-xs text-emerald-800">Successful Import</p>
              <p className="font-mono text-xl font-bold text-emerald-700 tabular-nums mt-0.5">
                {lastUploadResult.imported}
              </p>
            </div>
            <div className="p-3 bg-amber-50 rounded-md">
              <p className="text-xs text-amber-800">Failed Records</p>
              <p className="font-mono text-xl font-bold text-amber-700 tabular-nums mt-0.5">
                {lastUploadResult.failed}
              </p>
            </div>
            <div className="p-3 bg-red-50 rounded-md">
              <p className="text-xs text-red-800">Duplicate Records</p>
              <p className="font-mono text-xl font-bold text-red-700 tabular-nums mt-0.5">
                {lastUploadResult.duplicate}
              </p>
            </div>
          </div>
        </div>
      )}

      {rollbackNotice && (
        <div
          role="status"
          className="bg-amber-50 border border-amber-300 rounded-lg p-4 flex items-center gap-3 text-amber-950"
        >
          <RotateCcw className="w-4 h-4 text-amber-700 shrink-0" />
          <p className="text-sm font-medium">{rollbackNotice}</p>
        </div>
      )}

      {/* Upload Controls & Format Guide */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <div className="lg:col-span-5 bg-white border border-slate-200 rounded-lg p-5 space-y-4">
          <div>
            <label
              htmlFor="bulk-category"
              className="block text-xs font-medium text-slate-700 mb-1.5"
            >
              Default Upload Category (used if Category column is empty)
            </label>
            <select
              id="bulk-category"
              value={defaultCategory}
              onChange={(e) => setDefaultCategory(e.target.value as BulkUploadCategory)}
              className="w-full px-3 py-2 border border-slate-300 rounded-md text-sm text-slate-900"
            >
              {BULK_CATEGORIES.map((cat) => (
                <option key={cat} value={cat}>
                  {cat}
                </option>
              ))}
            </select>
          </div>

          <div className="pt-3 border-t border-slate-200 text-xs text-slate-600 space-y-1.5">
            <p className="font-semibold text-slate-800">Supported CSV / Excel Columns &amp; QR Rules</p>
            <p className="font-mono text-[11px] text-slate-700 leading-relaxed">
              Token Number · Registration ID · Full Name · Category · SubCategory · Institution ·
              Phone · Status
            </p>
            <p className="text-[11px] text-slate-600">
              QR codes are generated for Participants, Volunteers, Staff, and Cleaners. No QR codes
              are generated for Judges, VIP Guests, or Special Guests (verified via Name Search).
            </p>
          </div>

          <div className="pt-3 border-t border-slate-200">
            <label
              htmlFor="bulk-file-input"
              className="block text-xs font-medium text-slate-700 mb-1.5"
            >
              Upload Excel (.xlsx, .xls) or CSV File
            </label>
            <input
              id="bulk-file-input"
              type="file"
              accept=".csv,.xlsx,.xls"
              onChange={(e) => void handleFileUpload(e)}
              className="w-full text-xs text-slate-600 file:mr-3 file:py-2 file:px-3 file:rounded-md file:border file:border-slate-300 file:text-xs file:font-medium file:bg-slate-50 file:text-slate-700 hover:file:bg-slate-100"
            />
          </div>
        </div>

        <div className="lg:col-span-7 bg-white border border-slate-200 rounded-lg p-5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <label htmlFor="bulk-csv-textarea" className="text-xs font-medium text-slate-700">
              Or Paste CSV Data Directly
            </label>
            <button
              type="button"
              onClick={handleLoadSample}
              className="text-xs font-medium text-emerald-700 hover:text-emerald-800 whitespace-nowrap cursor-pointer"
            >
              Load Sample Data (with Duplicate Test)
            </button>
          </div>
          <textarea
            id="bulk-csv-textarea"
            rows={7}
            wrap="off"
            value={csvText}
            onChange={(e) => setCsvText(e.target.value)}
            placeholder="Token Number,Registration ID,Full Name,Category,SubCategory,Institution,Phone,Status"
            className="w-full px-3 py-2 border border-slate-300 rounded-md font-mono text-xs text-slate-800 overflow-x-auto"
          />
          <div className="flex justify-end">
            <button
              type="button"
              disabled={!csvText.trim()}
              onClick={() =>
                parseCsvText(csvText, defaultCategory, 'pasted_csv_import.csv', 'PASTE')
              }
              className="inline-flex items-center justify-center gap-2 px-5 py-2 bg-[#0A192F] text-white text-xs font-medium rounded-md hover:bg-slate-800 disabled:opacity-40 whitespace-nowrap cursor-pointer"
            >
              <FileSpreadsheet className="w-4 h-4" />
              Validate &amp; Preview Records
            </button>
          </div>
        </div>
      </div>

      {/* Full-Width Pre-Insert Duplicate & Schema Validation Table */}
      <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              Pre-Insert Duplicate &amp; Schema Validation
            </h2>
            <p className="text-xs text-slate-500 mt-0.5 tabular-nums">
              {previews.length === 0
                ? 'Upload a CSV/Excel file or load the sample data above to validate Registration ID & Phone duplicates.'
                : `Total: ${previews.length} · Valid: ${validCount} · Duplicate: ${dupCount} · Failed: ${failedCount}`}
            </p>
          </div>
          {validCount > 0 && (
            <button
              type="button"
              disabled={isProcessing}
              onClick={() => void handleImportValid()}
              className="inline-flex items-center gap-1.5 px-4 py-2 bg-emerald-700 text-white text-xs font-medium rounded-md hover:bg-emerald-800 disabled:opacity-40 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Upload className="w-3.5 h-3.5" />
              Import {validCount} Valid Records
            </button>
          )}
        </div>

        {importError && (
          <div
            role="alert"
            data-testid="bulk-import-error"
            className="mx-5 mt-4 p-3.5 bg-red-50 border border-red-300 rounded-md flex items-start gap-2.5 text-xs text-red-900"
          >
            <AlertTriangle className="w-4 h-4 text-red-700 shrink-0 mt-0.5" />
            <span>
              <strong>CSV/Excel Validation Error:</strong> {importError}
            </span>
          </div>
        )}

        {dupCount > 0 && (
          <div
            role="alert"
            className="mx-5 mt-4 p-3 bg-red-50 border border-red-200 rounded-md flex items-center gap-2 text-xs text-red-900"
          >
            <AlertTriangle className="w-4 h-4 text-red-700 shrink-0" />
            <span>
              <strong>Duplicate Record Found:</strong> {dupCount} duplicate row
              {dupCount > 1 ? 's' : ''} detected (Registration ID, Phone Number, or Token) and
              blocked from insertion.
            </span>
          </div>
        )}

        {previews.length > 0 ? (
          <div className="overflow-x-auto mt-3">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-slate-50 border-y border-slate-200 text-slate-600">
                  <th className="py-2.5 px-4">#</th>
                  <th className="py-2.5 px-4">Token Number</th>
                  <th className="py-2.5 px-4">Registration ID</th>
                  <th className="py-2.5 px-4">Full Name</th>
                  <th className="py-2.5 px-4">Category</th>
                  <th className="py-2.5 px-4">Phone</th>
                  <th className="py-2.5 px-4">Status</th>
                  <th className="py-2.5 px-4">QR &amp; Validation</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {previews.map((row) => (
                  <tr
                    key={row.rowIndex}
                    className={
                      row.isDuplicate
                        ? 'bg-red-50/70'
                        : !row.isValid
                        ? 'bg-amber-50/70'
                        : 'hover:bg-slate-50/70'
                    }
                  >
                    <td className="py-2.5 px-4 font-mono tabular-nums">{row.rowIndex}</td>
                    <td className="py-2.5 px-4 font-mono whitespace-nowrap">{row.tokenNumber}</td>
                    <td className="py-2.5 px-4 font-mono whitespace-nowrap">
                      {row.registrationId}
                    </td>
                    <td className="py-2.5 px-4 font-medium text-slate-900">{row.fullName}</td>
                    <td className="py-2.5 px-4 whitespace-nowrap">
                      {row.category}
                      {row.subCategory ? ` · ${row.subCategory}` : ''}
                    </td>
                    <td className="py-2.5 px-4 font-mono whitespace-nowrap">
                      {row.phone || '—'}
                    </td>
                    <td className="py-2.5 px-4 whitespace-nowrap">{row.status}</td>
                    <td className="py-2.5 px-4">
                      {row.isValid && !row.isDuplicate ? (
                        <span className="inline-flex items-center gap-1.5 text-emerald-700 font-semibold whitespace-nowrap">
                          <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                          {row.qrCode ? `QR: ${row.qrCode}` : 'No QR · Name Verify'}
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1.5 text-red-700 font-semibold">
                          <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                          {row.reason}
                        </span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="px-5 py-8 text-center text-xs text-slate-500">
            No file staged for import. Download the CSV template or upload an `.xlsx` / `.csv` sheet
            above to inspect row-level validation.
          </div>
        )}
      </div>

      {/* Import History & Rollback Ledger */}
      <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <History className="w-4 h-4 text-slate-700" />
            <div>
              <h2 className="text-base font-semibold text-slate-900">Import History</h2>
              <p className="text-xs text-slate-500">
                Audit trail of bulk uploads with one-click export and rollback of the last upload.
              </p>
            </div>
          </div>
          <span className="text-xs font-mono text-slate-500 tabular-nums">
            {importBatches.length} batch{importBatches.length === 1 ? '' : 'es'}
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-slate-600">
                <th className="py-3 px-4">Timestamp</th>
                <th className="py-3 px-4">File / Source</th>
                <th className="py-3 px-4">Uploaded By</th>
                <th className="py-3 px-4 text-right">Total</th>
                <th className="py-3 px-4 text-right">Imported</th>
                <th className="py-3 px-4 text-right">Failed</th>
                <th className="py-3 px-4 text-right">Duplicate</th>
                <th className="py-3 px-4">Status</th>
                <th className="py-3 px-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {importBatches.length === 0 ? (
                <tr>
                  <td colSpan={9} className="py-8 text-center text-slate-500">
                    No bulk imports recorded yet. Completed uploads appear here for export and
                    rollback.
                  </td>
                </tr>
              ) : (
                importBatches.map((batch) => (
                  <tr key={batch.id} className="hover:bg-slate-50/70">
                    <td className="py-3 px-4 font-mono text-slate-600 whitespace-nowrap tabular-nums">
                      {formatBdtDateTime(batch.createdAt, { includeSeconds: false })}
                    </td>
                    <td className="py-3 px-4">
                      <p className="font-medium text-slate-900">{batch.fileName}</p>
                      <p className="text-[11px] font-mono text-slate-500">
                        {batch.sourceType} · {batch.id}
                      </p>
                    </td>
                    <td className="py-3 px-4 text-slate-700">{batch.uploadedByName}</td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums">
                      {batch.totalRecords}
                    </td>
                    <td className="py-3 px-4 text-right font-mono font-semibold text-emerald-700 tabular-nums">
                      {batch.successfulCount}
                    </td>
                    <td className="py-3 px-4 text-right font-mono text-amber-700 tabular-nums">
                      {batch.failedCount}
                    </td>
                    <td className="py-3 px-4 text-right font-mono text-red-700 tabular-nums">
                      {batch.duplicateCount}
                    </td>
                    <td className="py-3 px-4 whitespace-nowrap">
                      {batch.status === 'Active' ? (
                        <span className="inline-flex items-center gap-1 font-semibold text-emerald-700">
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          Active
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 font-semibold text-slate-500">
                          <RotateCcw className="w-3.5 h-3.5" />
                          Rolled Back
                        </span>
                      )}
                    </td>
                    <td className="py-3 px-4 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-2">
                        {batch.status === 'Active' && batch.successfulCount > 0 && (
                          <>
                            <button
                              type="button"
                              onClick={() => handleExportBatch(batch.id, 'csv')}
                              className="px-2.5 py-1 border border-slate-300 bg-white text-slate-700 font-medium rounded hover:bg-slate-50 cursor-pointer"
                            >
                              Export CSV
                            </button>
                            <button
                              type="button"
                              onClick={() => handleExportBatch(batch.id, 'xlsx')}
                              className="px-2.5 py-1 border border-slate-300 bg-white text-slate-700 font-medium rounded hover:bg-slate-50 cursor-pointer"
                            >
                              Export Excel
                            </button>
                            <button
                              type="button"
                              disabled={isProcessing}
                              onClick={() => void handleRollbackBatch(batch)}
                              className="px-2.5 py-1 border border-red-300 bg-white text-red-700 font-medium rounded hover:bg-red-50 disabled:opacity-40 cursor-pointer"
                            >
                              Rollback
                            </button>
                          </>
                        )}
                        {batch.status === 'Rolled Back' && batch.rolledBackByName && (
                          <span className="text-[11px] text-slate-500">
                            By {batch.rolledBackByName}
                          </span>
                        )}
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
