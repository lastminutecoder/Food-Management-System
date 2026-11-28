import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import * as XLSX from 'xlsx';
import {
  AlertTriangle,
  Archive,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Database,
  Download,
  FileDown,
  FileSpreadsheet,
  Printer,
  QrCode,
  RefreshCw,
  Search,
  Upload,
  XCircle,
} from 'lucide-react';
import { useFest } from '../context/FestContext';
import {
  buildPrintableQrPdfBlob,
  buildQrManifestCsv,
  buildQrZipBlob,
  BulkQrRow,
  generateBulkQrImages,
  getPrintSheetGridSpec,
  parseBulkQrRows,
  PrintLayoutPerPage,
  tokensToBulkQrRows,
  trimAndValidateBulkQrMatrix,
} from '../utils/bulkQrEngine';
import { sanitizeEventSlug } from '../utils/eventBranding';

const SAMPLE_BULK_QR_CSV = `Token Number,Registration ID,Full Name,Category,SubCategory,Institution,Phone
BAUST-27-1001,ICPC-27-001,Mahmudul Hasan Shawon,Participants,ICPC Programming Contest,BUET,01712345601
BAUST-27-1002,ICPC-27-002,Nafisa Tabassum,Participants,Hackathon Finalist,BAUST,01819452210
BAUST-27-1003,VOL-27-003,Farhan Sadik,Volunteers,Counter Lead,BAUST CSE,01730000001
BAUST-27-1004,STF-27-004,Md. Shafiqul Alam,Staff,Mess Supervisor,BAUST Central Mess,01740000001
BAUST-27-1005,JDG-27-005,Dr. Ashikur Rahman,Judges,Hackathon Panel,BUET,01711110002
BAUST-27-1006,GST-27-006,Prof. Dr. Lafifa Jamal,VIPs,VIP Guest,Dhaka University,01720000003
BAUST-27-1007,GST-27-007,Tamim Shahriar Subeen,Guests,Special Guest,Dimik Computing,01720000005`;

const LAYOUT_OPTIONS: PrintLayoutPerPage[] = [1, 2, 4, 6, 9, 12];
const PAGE_SIZE = 50;

function triggerBlobDownload(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

interface QrImageCellProps {
  rowKey: string;
  imageStore: Map<string, Uint8Array>;
  revision: number;
  alt: string;
  className?: string;
}

const QrBlobImg: React.FC<QrImageCellProps> = ({
  rowKey,
  imageStore,
  revision,
  alt,
  className = 'w-11 h-11 object-contain border border-slate-200 rounded bg-white',
}) => {
  const [src, setSrc] = useState<string>('');

  useEffect(() => {
    const bytes = imageStore.get(rowKey);
    if (!bytes) {
      setSrc('');
      return;
    }
    const copy = new Uint8Array(bytes.byteLength);
    copy.set(bytes);
    const blob = new Blob([copy.buffer], { type: 'image/png' });
    const objUrl = URL.createObjectURL(blob);
    setSrc(objUrl);
    return () => {
      URL.revokeObjectURL(objUrl);
    };
  }, [rowKey, imageStore, revision]);

  if (!src) {
    return (
      <div
        className={`${className} flex items-center justify-center bg-slate-50 text-[10px] font-mono text-slate-400`}
      >
        —
      </div>
    );
  }

  return <img src={src} alt={alt} className={className} />;
};

export const BulkQrGeneratorView: React.FC = () => {
  const { tokens, settings } = useFest();
  const eventSlug = sanitizeEventSlug(settings.eventName);

  // Raw 512x512 300-DPI PNG byte buffers held outside React state so 10,000 rows never lag
  const imageStoreRef = useRef<Map<string, Uint8Array>>(new Map());
  const abortRef = useRef<AbortController | null>(null);

  const [rows, setRows] = useState<BulkQrRow[]>([]);
  const [sourceLabel, setSourceLabel] = useState<string>('No file loaded');
  const [storeRevision, setStoreRevision] = useState(0);
  const [selectedKeys, setSelectedKeys] = useState<Set<string>>(new Set());

  const [activeTab, setActiveTab] = useState<'preview' | 'print'>('preview');
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<
    'all' | 'valid' | 'missing' | 'duplicate' | 'generated' | 'pending'
  >('all');
  const [tablePage, setTablePage] = useState(1);

  const [printPerPage, setPrintPerPage] = useState<PrintLayoutPerPage>(6);
  const [printSheetPage, setPrintSheetPage] = useState(1);

  const [taskProgress, setTaskProgress] = useState<{
    active: boolean;
    label: string;
    completed: number;
    total: number;
  }>({ active: false, label: '', completed: 0, total: 0 });

  const [notice, setNotice] = useState<string | null>(null);
  const [uploadError, setUploadError] = useState<string | null>(null);

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
      imageStoreRef.current.clear();
    };
  }, []);

  const summary = useMemo(() => {
    let validCount = 0;
    let missingCount = 0;
    let duplicateCount = 0;
    let generatedCount = 0;
    let pendingValidCount = 0;

    for (const r of rows) {
      if (r.isMissingToken) missingCount += 1;
      else if (r.isDuplicateToken) duplicateCount += 1;
      if (r.isValid) {
        validCount += 1;
        if (r.qrStatus === 'Generated') generatedCount += 1;
        else pendingValidCount += 1;
      }
    }

    return {
      totalRecords: rows.length,
      validCount,
      missingCount,
      duplicateCount,
      generatedCount,
      pendingValidCount,
    };
  }, [rows]);

  const filteredRows = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return rows.filter((r) => {
      if (statusFilter === 'valid' && !r.isValid) return false;
      if (statusFilter === 'missing' && !r.isMissingToken) return false;
      if (statusFilter === 'duplicate' && !r.isDuplicateToken) return false;
      if (statusFilter === 'generated' && r.qrStatus !== 'Generated') return false;
      if (statusFilter === 'pending' && !(r.isValid && r.qrStatus !== 'Generated')) return false;

      if (!q) return true;
      return (
        r.tokenNumber.toLowerCase().includes(q) ||
        r.fullName.toLowerCase().includes(q) ||
        r.registrationId.toLowerCase().includes(q) ||
        r.category.toLowerCase().includes(q) ||
        r.institution.toLowerCase().includes(q) ||
        r.phone.toLowerCase().includes(q)
      );
    });
  }, [rows, searchQuery, statusFilter]);

  const totalTablePages = Math.max(1, Math.ceil(filteredRows.length / PAGE_SIZE));
  const safeTablePage = Math.min(tablePage, totalTablePages);
  const pagedRows = useMemo(() => {
    const start = (safeTablePage - 1) * PAGE_SIZE;
    return filteredRows.slice(start, start + PAGE_SIZE);
  }, [filteredRows, safeTablePage]);

  const generatedRows = useMemo(
    () => rows.filter((r) => r.isValid && r.qrStatus === 'Generated'),
    [rows]
  );

  const totalPrintPages = Math.max(1, Math.ceil(generatedRows.length / printPerPage));
  const safePrintPage = Math.min(printSheetPage, totalPrintPages);

  const currentPrintSlice = useMemo(() => {
    const start = (safePrintPage - 1) * printPerPage;
    return generatedRows.slice(start, start + printPerPage);
  }, [generatedRows, safePrintPage, printPerPage]);

  const allPrintPages = useMemo(() => {
    const pages: BulkQrRow[][] = [];
    for (let i = 0; i < generatedRows.length; i += printPerPage) {
      pages.push(generatedRows.slice(i, i + printPerPage));
    }
    return pages;
  }, [generatedRows, printPerPage]);

  const runQrGenerationBatch = useCallback(
    async (targetRows: BulkQrRow[], baseRows: BulkQrRow[], label = 'Generating QR Codes...') => {
      const validTargets = targetRows.filter((r) => r.isValid && r.tokenNumber);
      if (validTargets.length === 0) {
        setNotice('No valid Token Numbers found to generate QR codes.');
        return;
      }

      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;

      setNotice(null);
      setTaskProgress({
        active: true,
        label,
        completed: 0,
        total: validTargets.length,
      });

      const result = await generateBulkQrImages({
        rows: validTargets,
        imageStore: imageStoreRef.current,
        signal: controller.signal,
        onProgress: (completed, total) => {
          setTaskProgress({
            active: true,
            label,
            completed,
            total,
          });
        },
      });

      const generatedKeySet = new Set(result.completedKeys);
      const nowIso = new Date().toISOString();

      setRows(
        baseRows.map((r) =>
          generatedKeySet.has(r.rowKey)
            ? { ...r, qrStatus: 'Generated', generatedAt: nowIso }
            : r
        )
      );
      setStoreRevision((v) => v + 1);
      setTaskProgress((prev) => ({ ...prev, active: false }));

      if (result.aborted) {
        setNotice(
          `Generation paused after ${result.completedKeys.length} QR codes. Click "Regenerate Missing QR Codes" to finish remaining items.`
        );
      } else {
        setNotice(
          `Generated ${result.completedKeys.length} print-ready QR PNGs (512×512 · 300 DPI · Error Correction H · Token Number only).`
        );
      }
    },
    []
  );

  const loadParsedDataset = useCallback(
    async (parsed: BulkQrRow[], label: string) => {
      abortRef.current?.abort();
      imageStoreRef.current.clear();
      setRows(parsed);
      setSourceLabel(label);
      setSelectedKeys(new Set());
      setTablePage(1);
      setPrintSheetPage(1);
      setStoreRevision((v) => v + 1);

      const validCount = parsed.filter((r) => r.isValid).length;
      if (validCount > 0) {
        await runQrGenerationBatch(parsed, parsed, 'Generating QR Codes...');
      } else {
        setNotice('Loaded file, but no valid unique Token Numbers were found.');
      }
    },
    [runQrGenerationBatch]
  );

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const buffer = await file.arrayBuffer();
      const workbook = XLSX.read(buffer, { type: 'array' });
      const firstSheet = workbook.Sheets[workbook.SheetNames[0]];
      if (!firstSheet) {
        setUploadError(`"${file.name}" has no readable worksheet.`);
        setRows([]);
        return;
      }
      const matrix = XLSX.utils.sheet_to_json<unknown[]>(firstSheet, {
        header: 1,
        defval: '',
        blankrows: false,
        raw: false,
      });
      const check = trimAndValidateBulkQrMatrix(matrix);
      if (!check.ok) {
        setUploadError(check.error || 'Invalid CSV or Excel format.');
        setRows([]);
        return;
      }
      setUploadError(null);
      const parsed = parseBulkQrRows(check.rows);
      await loadParsedDataset(parsed, file.name);
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : `Unable to read "${file.name}".`);
      setRows([]);
    }
  };

  const handleLoadFestRegistry = async () => {
    setUploadError(null);
    const parsed = tokensToBulkQrRows(tokens);
    await loadParsedDataset(parsed, 'Current Fest Registry (All Categories)');
  };

  const handleDownloadSampleCsv = () => {
    triggerBlobDownload(
      new Blob([SAMPLE_BULK_QR_CSV], { type: 'text/csv;charset=utf-8;' }),
      `${eventSlug}_Bulk_QR_Template.csv`
    );
  };

  const handleRegenerateSelected = async () => {
    const targets = rows.filter((r) => selectedKeys.has(r.rowKey) && r.isValid);
    if (targets.length === 0) return;
    await runQrGenerationBatch(targets, rows, 'Regenerating Selected QR Codes...');
  };

  const handleRegenerateMissing = async () => {
    const missingTargets = rows.filter(
      (r) => r.isValid && (r.qrStatus !== 'Generated' || !imageStoreRef.current.has(r.rowKey))
    );
    if (missingTargets.length === 0) {
      setNotice('All valid records already have generated QR images.');
      return;
    }
    await runQrGenerationBatch(missingTargets, rows, 'Generating Missing QR Codes...');
  };

  const handleDownloadSinglePng = (row: BulkQrRow) => {
    const bytes = imageStoreRef.current.get(row.rowKey);
    if (!bytes) return;
    const copy = new Uint8Array(bytes.byteLength);
    copy.set(bytes);
    triggerBlobDownload(new Blob([copy.buffer], { type: 'image/png' }), row.qrFilename);
  };

  const handleDownloadZip = async () => {
    if (generatedRows.length === 0) return;
    setTaskProgress({
      active: true,
      label: 'Compressing Participant_QR_Codes.zip...',
      completed: 0,
      total: generatedRows.length,
    });

    try {
      const zipBlob = await buildQrZipBlob({
        rows,
        imageStore: imageStoreRef.current,
        folderName: 'Participant_QR_Codes',
        onProgress: (completed, total) => {
          setTaskProgress({
            active: true,
            label: 'Compressing Participant_QR_Codes.zip...',
            completed,
            total,
          });
        },
      });
      triggerBlobDownload(zipBlob, 'Participant_QR_Codes.zip');
      setNotice(`Downloaded Participant_QR_Codes.zip (${generatedRows.length} QR PNGs).`);
    } finally {
      setTaskProgress((prev) => ({ ...prev, active: false }));
    }
  };

  const handleDownloadPdf = async () => {
    if (generatedRows.length === 0) return;
    setTaskProgress({
      active: true,
      label: `Building Printable A4 PDF (${printPerPage} QR / page)...`,
      completed: 0,
      total: generatedRows.length,
    });

    try {
      const pdfBlob = await buildPrintableQrPdfBlob({
        rows,
        imageStore: imageStoreRef.current,
        perPage: printPerPage,
        onProgress: (completed, total) => {
          setTaskProgress({
            active: true,
            label: `Building Printable A4 PDF (${printPerPage} QR / page)...`,
            completed,
            total,
          });
        },
      });
      triggerBlobDownload(pdfBlob, `${eventSlug}_QR_PrintSheet_${printPerPage}_per_page.pdf`);
      setNotice(
        `Downloaded Printable A4 PDF (${totalPrintPages} page${totalPrintPages === 1 ? '' : 's'}).`
      );
    } finally {
      setTaskProgress((prev) => ({ ...prev, active: false }));
    }
  };

  const handleDownloadCsv = () => {
    if (rows.length === 0) return;
    const csv = buildQrManifestCsv(rows);
    triggerBlobDownload(
      new Blob([csv], { type: 'text/csv;charset=utf-8;' }),
      `${eventSlug}_QR_Filenames.csv`
    );
  };

  const handlePrintAll = () => {
    if (generatedRows.length === 0) return;
    window.print();
  };

  const toggleSelectRow = (rowKey: string) => {
    setSelectedKeys((prev) => {
      const next = new Set(prev);
      if (next.has(rowKey)) next.delete(rowKey);
      else next.add(rowKey);
      return next;
    });
  };

  const toggleSelectAllValidOnPage = () => {
    const validPageKeys = pagedRows.filter((r) => r.isValid).map((r) => r.rowKey);
    const allSelected =
      validPageKeys.length > 0 && validPageKeys.every((k) => selectedKeys.has(k));
    setSelectedKeys((prev) => {
      const next = new Set(prev);
      if (allSelected) {
        for (const k of validPageKeys) next.delete(k);
      } else {
        for (const k of validPageKeys) next.add(k);
      }
      return next;
    });
  };

  const selectAllValidRows = () => {
    setSelectedKeys(new Set(rows.filter((r) => r.isValid).map((r) => r.rowKey)));
  };

  const clearSelection = () => setSelectedKeys(new Set());

  const { cols: gridCols } = getPrintSheetGridSpec(printPerPage);
  const gridColsClass =
    gridCols === 1 ? 'grid-cols-1' : gridCols === 2 ? 'grid-cols-2' : 'grid-cols-3';

  return (
    <>
      <div className="space-y-6 no-print">
        {/* Page Header */}
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
          <div>
            <h1 className="text-2xl font-bold text-slate-900 tracking-tight">
              Bulk QR Generator
            </h1>
            <p className="text-sm text-slate-600 mt-0.5">
              Generate 512×512 PNG QR codes (300 DPI · Level H · Token Number only) for
              Participants, Volunteers, Staff, Judges, Guests &amp; VIPs.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <label className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-[#0A192F] text-white text-xs font-medium rounded-md hover:bg-slate-800 cursor-pointer whitespace-nowrap">
              <Upload className="w-3.5 h-3.5 text-emerald-400" />
              Upload CSV / Excel
              <input
                type="file"
                accept=".csv,.xlsx,.xls"
                onChange={(e) => void handleFileUpload(e)}
                className="sr-only"
              />
            </label>

            <button
              type="button"
              onClick={() => void handleLoadFestRegistry()}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-emerald-700 text-white text-xs font-medium rounded-md hover:bg-emerald-800 cursor-pointer whitespace-nowrap"
            >
              <Database className="w-3.5 h-3.5" />
              Load Fest Registry
            </button>

            <button
              type="button"
              onClick={handleDownloadSampleCsv}
              className="inline-flex items-center gap-1.5 px-3 py-2 border border-slate-300 bg-white text-slate-700 text-xs font-medium rounded-md hover:bg-slate-50 cursor-pointer whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5" />
              Sample CSV
            </button>
          </div>
        </div>

        {/* Source & Specification Summary Strip */}
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
          <div className="bg-white border border-slate-200 rounded-lg p-4">
            <p className="text-xs text-slate-500">Total Records</p>
            <p className="text-2xl font-bold font-mono tabular-nums text-slate-900 mt-1">
              {summary.totalRecords.toLocaleString()}
            </p>
            <p className="text-xs text-slate-500 mt-0.5 truncate">{sourceLabel}</p>
          </div>

          <div className="bg-white border border-slate-200 rounded-lg p-4">
            <p className="text-xs text-slate-500">Valid Unique Tokens</p>
            <p className="text-2xl font-bold font-mono tabular-nums text-emerald-700 mt-1">
              {summary.validCount.toLocaleString()}
            </p>
            <p className="text-xs text-slate-500 mt-0.5">Token-only QR payload</p>
          </div>

          <div className="bg-white border border-slate-200 rounded-lg p-4">
            <p className="text-xs text-slate-500">Missing Token Numbers</p>
            <p
              className={`text-2xl font-bold font-mono tabular-nums mt-1 ${
                summary.missingCount > 0 ? 'text-amber-700' : 'text-slate-900'
              }`}
            >
              {summary.missingCount.toLocaleString()}
            </p>
            <p className="text-xs text-slate-500 mt-0.5">Blocked from export</p>
          </div>

          <div className="bg-white border border-slate-200 rounded-lg p-4">
            <p className="text-xs text-slate-500">Duplicate Token Numbers</p>
            <p
              className={`text-2xl font-bold font-mono tabular-nums mt-1 ${
                summary.duplicateCount > 0 ? 'text-red-700' : 'text-slate-900'
              }`}
            >
              {summary.duplicateCount.toLocaleString()}
            </p>
            <p className="text-xs text-slate-500 mt-0.5">Rejected duplicates</p>
          </div>

          <div className="bg-white border border-slate-200 rounded-lg p-4 col-span-2 sm:col-span-1">
            <p className="text-xs text-slate-500">QR Images Ready</p>
            <p className="text-2xl font-bold font-mono tabular-nums text-[#0A192F] mt-1">
              {summary.generatedCount.toLocaleString()} / {summary.validCount.toLocaleString()}
            </p>
            <p className="text-xs text-slate-500 mt-0.5">512×512 PNG · 300 DPI · EC-H</p>
          </div>
        </div>

        {/* Live Background Processing Progress Bar */}
        {taskProgress.active && (
          <div className="bg-white border border-emerald-200 rounded-lg p-5 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <p className="text-sm font-semibold text-slate-900">{taskProgress.label}</p>
                <p className="text-xs font-mono tabular-nums text-emerald-700 mt-0.5">
                  {taskProgress.completed.toLocaleString()} / {taskProgress.total.toLocaleString()}{' '}
                  Completed
                </p>
              </div>
              <div className="flex items-center gap-3">
                <span className="text-sm font-mono font-bold tabular-nums text-slate-900">
                  {taskProgress.total > 0
                    ? `${Math.round((taskProgress.completed / taskProgress.total) * 100)}%`
                    : '0%'}
                </span>
                <button
                  type="button"
                  onClick={() => abortRef.current?.abort()}
                  className="px-3 py-1.5 border border-slate-300 text-xs font-medium text-slate-700 rounded hover:bg-slate-50 cursor-pointer"
                >
                  Cancel
                </button>
              </div>
            </div>
            <div className="w-full h-2.5 bg-slate-100 rounded-full overflow-hidden">
              <div
                className="h-full bg-emerald-700 transition-transform duration-150"
                style={{
                  width: `${
                    taskProgress.total > 0
                      ? Math.min(100, (taskProgress.completed / taskProgress.total) * 100)
                      : 0
                  }%`,
                }}
              />
            </div>
          </div>
        )}

        {uploadError && (
          <div
            role="alert"
            className="bg-red-50 border border-red-300 rounded-lg px-4 py-3 flex items-center justify-between gap-3 text-xs text-red-900"
          >
            <div className="flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 text-red-700 shrink-0" />
              <span>
                <strong>CSV/Excel Validation Error:</strong> {uploadError}
              </span>
            </div>
            <button
              type="button"
              onClick={() => setUploadError(null)}
              className="text-red-800 hover:text-red-950 font-medium cursor-pointer"
            >
              Dismiss
            </button>
          </div>
        )}

        {notice && !taskProgress.active && (
          <div className="bg-emerald-50 border border-emerald-200 rounded-lg px-4 py-3 flex items-center justify-between gap-3 text-xs text-emerald-900">
            <div className="flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" />
              <span>{notice}</span>
            </div>
            <button
              type="button"
              onClick={() => setNotice(null)}
              className="text-emerald-800 hover:text-emerald-950 font-medium cursor-pointer"
            >
              Dismiss
            </button>
          </div>
        )}

        {/* Action & Export Toolbar */}
        {rows.length > 0 && (
          <div className="bg-white border border-slate-200 rounded-lg p-4 flex flex-wrap items-center justify-between gap-3">
            {/* Workspace View Tabs */}
            <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-md">
              <button
                type="button"
                onClick={() => setActiveTab('preview')}
                className={`px-3 py-1.5 text-xs font-medium rounded cursor-pointer whitespace-nowrap ${
                  activeTab === 'preview'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Preview &amp; Validation ({rows.length.toLocaleString()})
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('print')}
                className={`px-3 py-1.5 text-xs font-medium rounded cursor-pointer whitespace-nowrap ${
                  activeTab === 'print'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Print Sheet (A4)
              </button>
            </div>

            {/* Regeneration & Export Buttons */}
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={taskProgress.active || selectedKeys.size === 0}
                onClick={() => void handleRegenerateSelected()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 border border-slate-300 bg-white text-slate-800 text-xs font-medium rounded-md hover:bg-slate-50 disabled:opacity-45 cursor-pointer whitespace-nowrap"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                Regenerate Selected ({selectedKeys.size})
              </button>

              <button
                type="button"
                disabled={taskProgress.active || summary.validCount === 0}
                onClick={() => void handleRegenerateMissing()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 border border-slate-300 bg-white text-slate-800 text-xs font-medium rounded-md hover:bg-slate-50 disabled:opacity-45 cursor-pointer whitespace-nowrap"
              >
                <QrCode className="w-3.5 h-3.5" />
                Regenerate Missing QR Codes
              </button>

              <button
                type="button"
                disabled={taskProgress.active || summary.generatedCount === 0}
                onClick={() => void handleDownloadZip()}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 bg-[#0A192F] text-white text-xs font-medium rounded-md hover:bg-slate-800 disabled:opacity-45 cursor-pointer whitespace-nowrap"
              >
                <Archive className="w-3.5 h-3.5 text-emerald-400" />
                Download ZIP
              </button>

              <button
                type="button"
                disabled={taskProgress.active || summary.generatedCount === 0}
                onClick={() => void handleDownloadPdf()}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 bg-emerald-700 text-white text-xs font-medium rounded-md hover:bg-emerald-800 disabled:opacity-45 cursor-pointer whitespace-nowrap"
              >
                <FileDown className="w-3.5 h-3.5" />
                Download Printable PDF
              </button>

              <button
                type="button"
                disabled={rows.length === 0}
                onClick={handleDownloadCsv}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 border border-slate-300 bg-white text-slate-800 text-xs font-medium rounded-md hover:bg-slate-50 disabled:opacity-45 cursor-pointer whitespace-nowrap"
              >
                <FileSpreadsheet className="w-3.5 h-3.5" />
                Download CSV with QR filenames
              </button>
            </div>
          </div>
        )}

        {/* Empty State */}
        {rows.length === 0 && (
          <div className="bg-white border border-slate-200 rounded-lg p-10 text-center space-y-4">
            <div className="w-12 h-12 rounded-lg bg-slate-100 border border-slate-200 flex items-center justify-center mx-auto">
              <QrCode className="w-6 h-6 text-[#0A192F]" />
            </div>
            <div className="max-w-lg mx-auto space-y-1.5">
              <h2 className="text-base font-semibold text-slate-900">
                Upload CSV / Excel or Load Active Fest Registry
              </h2>
              <p className="text-xs text-slate-600 leading-relaxed">
                Supports <span className="font-mono text-slate-800">Token Number</span>,{' '}
                <span className="font-mono text-slate-800">Registration ID</span>,{' '}
                <span className="font-mono text-slate-800">Full Name</span>,{' '}
                <span className="font-mono text-slate-800">Category</span>,{' '}
                <span className="font-mono text-slate-800">SubCategory</span>,{' '}
                <span className="font-mono text-slate-800">Institution</span>, and{' '}
                <span className="font-mono text-slate-800">Phone</span>. Every QR image strictly
                encodes only the Token Number at 512×512 px, 300 DPI, Error Correction H.
              </p>
            </div>
            <div className="flex flex-wrap items-center justify-center gap-2.5 pt-2">
              <label className="inline-flex items-center gap-1.5 px-4 py-2 bg-[#0A192F] text-white text-xs font-medium rounded-md hover:bg-slate-800 cursor-pointer">
                <Upload className="w-3.5 h-3.5 text-emerald-400" />
                Upload CSV / Excel
                <input
                  type="file"
                  accept=".csv,.xlsx,.xls"
                  onChange={(e) => void handleFileUpload(e)}
                  className="sr-only"
                />
              </label>
              <button
                type="button"
                onClick={() => void handleLoadFestRegistry()}
                className="inline-flex items-center gap-1.5 px-4 py-2 bg-emerald-700 text-white text-xs font-medium rounded-md hover:bg-emerald-800 cursor-pointer"
              >
                <Database className="w-3.5 h-3.5" />
                Load Fest Registry ({tokens.length})
              </button>
            </div>
          </div>
        )}

        {/* TAB 1: Preview & Validation Table */}
        {rows.length > 0 && activeTab === 'preview' && (
          <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
            {/* Search & Filter Bar */}
            <div className="px-5 py-4 border-b border-slate-200 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
              <div className="relative flex-1 max-w-md">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => {
                    setSearchQuery(e.target.value);
                    setTablePage(1);
                  }}
                  placeholder="Search Token Number, Full Name, Reg ID, Category, Phone..."
                  className="w-full pl-9 pr-3 py-2 border border-slate-300 rounded-md text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-700"
                />
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-md">
                  {(
                    [
                      ['all', 'All'],
                      ['valid', 'Valid'],
                      ['missing', 'Missing Token'],
                      ['duplicate', 'Duplicate Token'],
                      ['generated', 'Generated'],
                      ['pending', 'Pending'],
                    ] as const
                  ).map(([val, label]) => (
                    <button
                      key={val}
                      type="button"
                      onClick={() => {
                        setStatusFilter(val);
                        setTablePage(1);
                      }}
                      className={`px-2.5 py-1 text-xs font-medium rounded cursor-pointer whitespace-nowrap ${
                        statusFilter === val
                          ? 'bg-white text-slate-900 shadow-xs'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>

                <button
                  type="button"
                  onClick={selectAllValidRows}
                  className="px-2.5 py-1.5 border border-slate-300 rounded text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer whitespace-nowrap"
                >
                  Select All Valid
                </button>
                {selectedKeys.size > 0 && (
                  <button
                    type="button"
                    onClick={clearSelection}
                    className="px-2.5 py-1.5 border border-slate-300 rounded text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer whitespace-nowrap"
                  >
                    Clear ({selectedKeys.size})
                  </button>
                )}
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-slate-600">
                    <th className="py-3 px-4 w-10">
                      <input
                        type="checkbox"
                        aria-label="Select all valid rows on page"
                        checked={
                          pagedRows.some((r) => r.isValid) &&
                          pagedRows.filter((r) => r.isValid).every((r) => selectedKeys.has(r.rowKey))
                        }
                        onChange={toggleSelectAllValidOnPage}
                        className="rounded border-slate-300 text-emerald-700"
                      />
                    </th>
                    <th className="py-3 px-4">QR Preview</th>
                    <th className="py-3 px-4">Token Number (QR Content)</th>
                    <th className="py-3 px-4">Attendee</th>
                    <th className="py-3 px-4">Category</th>
                    <th className="py-3 px-4">PNG Filename</th>
                    <th className="py-3 px-4">Status</th>
                    <th className="py-3 px-4 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {pagedRows.map((row) => (
                    <tr
                      key={row.rowKey}
                      className={
                        !row.isValid
                          ? row.isDuplicateToken
                            ? 'bg-red-50/40'
                            : 'bg-amber-50/40'
                          : 'hover:bg-slate-50/70'
                      }
                    >
                      <td className="py-2.5 px-4">
                        <input
                          type="checkbox"
                          disabled={!row.isValid}
                          checked={selectedKeys.has(row.rowKey)}
                          onChange={() => toggleSelectRow(row.rowKey)}
                          aria-label={`Select ${row.tokenNumber || row.fullName}`}
                          className="rounded border-slate-300 text-emerald-700 disabled:opacity-35"
                        />
                      </td>
                      <td className="py-2.5 px-4">
                        <QrBlobImg
                          rowKey={row.rowKey}
                          imageStore={imageStoreRef.current}
                          revision={storeRevision}
                          alt={`QR ${row.tokenNumber}`}
                        />
                      </td>
                      <td className="py-2.5 px-4">
                        {row.isMissingToken ? (
                          <span className="font-mono text-amber-800 font-semibold">
                            (Missing Token)
                          </span>
                        ) : (
                          <div>
                            <p className="font-mono font-semibold text-[#0A192F]">
                              {row.tokenNumber}
                            </p>
                            <p className="text-[11px] font-mono text-slate-500">
                              {row.registrationId}
                            </p>
                          </div>
                        )}
                      </td>
                      <td className="py-2.5 px-4">
                        <p className="font-semibold text-slate-900">{row.fullName}</p>
                        <p className="text-[11px] text-slate-500">
                          {row.institution}
                          {row.phone ? ` · ${row.phone}` : ''}
                        </p>
                      </td>
                      <td className="py-2.5 px-4">
                        <p className="font-medium text-slate-800">{row.category}</p>
                        <p className="text-[11px] text-slate-500">{row.subCategory}</p>
                      </td>
                      <td className="py-2.5 px-4 font-mono text-slate-700">
                        {row.qrFilename || '—'}
                      </td>
                      <td className="py-2.5 px-4">
                        {!row.isValid ? (
                          <span className="inline-flex items-center gap-1 font-medium text-red-700">
                            {row.isMissingToken ? (
                              <AlertTriangle className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                            ) : (
                              <XCircle className="w-3.5 h-3.5 text-red-600 shrink-0" />
                            )}
                            <span className={row.isMissingToken ? 'text-amber-800' : 'text-red-700'}>
                              {row.validationError}
                            </span>
                          </span>
                        ) : row.qrStatus === 'Generated' ? (
                          <span className="inline-flex items-center gap-1 font-medium text-emerald-700">
                            <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                            Generated (300 DPI)
                          </span>
                        ) : (
                          <span className="text-slate-600 font-medium">Pending Generation</span>
                        )}
                      </td>
                      <td className="py-2.5 px-4 text-right">
                        {row.isValid && (
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              disabled={taskProgress.active}
                              onClick={() =>
                                void runQrGenerationBatch(
                                  [row],
                                  rows,
                                  `Regenerating ${row.tokenNumber}...`
                                )
                              }
                              title="Regenerate QR PNG"
                              className="px-2 py-1 border border-slate-300 rounded text-[11px] font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
                            >
                              Regen
                            </button>
                            {row.qrStatus === 'Generated' && (
                              <button
                                type="button"
                                onClick={() => handleDownloadSinglePng(row)}
                                title={`Download ${row.qrFilename}`}
                                className="px-2 py-1 border border-slate-300 rounded text-[11px] font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
                              >
                                PNG
                              </button>
                            )}
                          </div>
                        )}
                      </td>
                    </tr>
                  ))}
                  {pagedRows.length === 0 && (
                    <tr>
                      <td colSpan={8} className="py-8 text-center text-slate-500">
                        No records match the current search or filter.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>

            {/* Pagination Footer */}
            <div className="px-5 py-3 border-t border-slate-200 flex flex-wrap items-center justify-between gap-3 text-xs text-slate-600">
              <span className="font-mono tabular-nums">
                Showing {filteredRows.length === 0 ? 0 : (safeTablePage - 1) * PAGE_SIZE + 1}–
                {Math.min(safeTablePage * PAGE_SIZE, filteredRows.length)} of{' '}
                {filteredRows.length.toLocaleString()} records
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={safeTablePage <= 1}
                  onClick={() => setTablePage((p) => Math.max(1, p - 1))}
                  className="inline-flex items-center gap-1 px-2.5 py-1 border border-slate-300 rounded disabled:opacity-40 hover:bg-slate-50 cursor-pointer"
                >
                  <ChevronLeft className="w-3.5 h-3.5" />
                  Prev
                </button>
                <span className="font-mono tabular-nums">
                  Page {safeTablePage} / {totalTablePages}
                </span>
                <button
                  type="button"
                  disabled={safeTablePage >= totalTablePages}
                  onClick={() => setTablePage((p) => Math.min(totalTablePages, p + 1))}
                  className="inline-flex items-center gap-1 px-2.5 py-1 border border-slate-300 rounded disabled:opacity-40 hover:bg-slate-50 cursor-pointer"
                >
                  Next
                  <ChevronRight className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          </div>
        )}

        {/* TAB 2: Printable A4 Sheet Preview */}
        {rows.length > 0 && activeTab === 'print' && (
          <div className="space-y-4">
            <div className="bg-white border border-slate-200 rounded-lg p-4 flex flex-wrap items-center justify-between gap-4">
              <div className="flex flex-wrap items-center gap-3">
                <span className="text-xs font-semibold text-slate-700">A4 Sheet Density:</span>
                <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-md">
                  {LAYOUT_OPTIONS.map((count) => (
                    <button
                      key={count}
                      type="button"
                      onClick={() => {
                        setPrintPerPage(count);
                        setPrintSheetPage(1);
                      }}
                      className={`px-3 py-1 text-xs font-medium rounded cursor-pointer whitespace-nowrap ${
                        printPerPage === count
                          ? 'bg-white text-slate-900 shadow-xs'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      {count} QR / page
                    </button>
                  ))}
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={generatedRows.length === 0}
                  onClick={handlePrintAll}
                  className="inline-flex items-center gap-1.5 px-4 py-2 bg-[#0A192F] text-white text-xs font-medium rounded-md hover:bg-slate-800 disabled:opacity-45 cursor-pointer whitespace-nowrap"
                >
                  <Printer className="w-3.5 h-3.5 text-emerald-400" />
                  Print All ({totalPrintPages} A4 {totalPrintPages === 1 ? 'Page' : 'Pages'})
                </button>
              </div>
            </div>

            {generatedRows.length === 0 ? (
              <div className="bg-white border border-slate-200 rounded-lg p-10 text-center text-xs text-slate-500">
                Generate QR codes first to preview and print A4 label sheets.
              </div>
            ) : (
              <div className="space-y-3">
                <div className="flex items-center justify-between text-xs text-slate-600">
                  <span>
                    A4 Sheet Preview · {generatedRows.length.toLocaleString()} labels ·{' '}
                    {printPerPage} per page
                  </span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={safePrintPage <= 1}
                      onClick={() => setPrintSheetPage((p) => Math.max(1, p - 1))}
                      className="inline-flex items-center gap-1 px-2.5 py-1 bg-white border border-slate-300 rounded disabled:opacity-40 cursor-pointer"
                    >
                      <ChevronLeft className="w-3.5 h-3.5" />
                      Prev Sheet
                    </button>
                    <span className="font-mono tabular-nums">
                      Sheet {safePrintPage} / {totalPrintPages}
                    </span>
                    <button
                      type="button"
                      disabled={safePrintPage >= totalPrintPages}
                      onClick={() => setPrintSheetPage((p) => Math.min(totalPrintPages, p + 1))}
                      className="inline-flex items-center gap-1 px-2.5 py-1 bg-white border border-slate-300 rounded disabled:opacity-40 cursor-pointer"
                    >
                      Next Sheet
                      <ChevronRight className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                {/* Simulated A4 Sheet Preview */}
                <div className="bg-white border border-slate-300 rounded-lg p-6 max-w-[820px] mx-auto shadow-xs">
                  <div className={`grid ${gridColsClass} gap-4`}>
                    {currentPrintSlice.map((item) => (
                      <div
                        key={item.rowKey}
                        className="border border-slate-200 rounded-md p-4 flex flex-col items-center justify-center text-center bg-white"
                      >
                        <QrBlobImg
                          rowKey={item.rowKey}
                          imageStore={imageStoreRef.current}
                          revision={storeRevision}
                          alt={`QR ${item.tokenNumber}`}
                          className={
                            printPerPage === 1
                              ? 'w-72 h-72 object-contain'
                              : printPerPage === 2
                              ? 'w-52 h-52 object-contain'
                              : printPerPage <= 6
                              ? 'w-36 h-36 object-contain'
                              : 'w-28 h-28 object-contain'
                          }
                        />
                        <p className="font-mono font-bold text-sm text-[#0A192F] mt-2">
                          {item.tokenNumber}
                        </p>
                        <p className="text-xs font-semibold text-slate-900 mt-0.5 line-clamp-1">
                          {item.fullName}
                        </p>
                        <p className="text-[11px] font-medium text-emerald-700 mt-0.5">
                          {item.category}
                        </p>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Dedicated A4 Print-Only Container used by "Print All" */}
      {generatedRows.length > 0 && (
        <div className="print-only">
          {allPrintPages.map((pageItems, pageIndex) => (
            <div key={`print-page-${pageIndex}`} className="a4-print-page">
              <div className={`grid ${gridColsClass} gap-3`}>
                {pageItems.map((item) => (
                  <div
                    key={`print-${item.rowKey}`}
                    className="border border-slate-300 rounded p-3 flex flex-col items-center justify-center text-center bg-white"
                  >
                    <QrBlobImg
                      rowKey={item.rowKey}
                      imageStore={imageStoreRef.current}
                      revision={storeRevision}
                      alt={`QR ${item.tokenNumber}`}
                      className={
                        printPerPage === 1
                          ? 'w-96 h-96 object-contain'
                          : printPerPage === 2
                          ? 'w-64 h-64 object-contain'
                          : printPerPage === 4
                          ? 'w-48 h-48 object-contain'
                          : printPerPage === 6
                          ? 'w-36 h-36 object-contain'
                          : 'w-28 h-28 object-contain'
                      }
                    />
                    <p className="font-mono font-bold text-sm text-black mt-2">
                      {item.tokenNumber}
                    </p>
                    <p className="text-xs font-semibold text-black mt-0.5">{item.fullName}</p>
                    <p className="text-[11px] text-slate-700 mt-0.5">{item.category}</p>
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
      )}
    </>
  );
};
