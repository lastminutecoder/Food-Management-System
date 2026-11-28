import QRCode from 'qrcode';
import JSZip from 'jszip';
import { jsPDF } from 'jspdf';
import { FoodToken } from '../types/fest';

export type PrintLayoutPerPage = 1 | 2 | 4 | 6 | 9 | 12;

export interface BulkQrRow {
  rowIndex: number;
  rowKey: string;
  tokenNumber: string;
  registrationId: string;
  fullName: string;
  category: string;
  subCategory: string;
  institution: string;
  phone: string;
  qrFilename: string;
  isMissingToken: boolean;
  isDuplicateToken: boolean;
  isValid: boolean;
  validationError?: string;
  qrStatus: 'Pending' | 'Generated' | 'Blocked';
  generatedAt?: string;
}

export const QR_IMAGE_SIZE = 512;
export const QR_PRINT_DPI = 300;
const PNG_PIXELS_PER_METER_300_DPI = Math.round(QR_PRINT_DPI / 0.0254); // 11811

export function sanitizeQrFilename(tokenNumber: string): string {
  return tokenNumber
    .trim()
    .replace(/[/\\:*?"<>|]/g, '-')
    .replace(/\s+/g, '_');
}

export function normalizeBulkQrCategory(
  rawCategory: string,
  rawSubCategory?: string
): { category: string; subCategory: string } {
  const cleanCat = rawCategory.trim();
  const cleanSub = (rawSubCategory || '').trim();
  const lower = cleanCat.toLowerCase();
  const subLower = cleanSub.toLowerCase();

  if (!lower) {
    return { category: 'Participant', subCategory: cleanSub || 'Contestant' };
  }

  if (lower.includes('vip')) {
    return { category: 'VIP Guest', subCategory: cleanSub || 'VIP Guest' };
  }
  if (lower.includes('chief')) {
    return { category: 'Chief Guest', subCategory: cleanSub || 'Chief Guest' };
  }
  if (lower.includes('special') && lower.includes('guest')) {
    return { category: 'Special Guest', subCategory: cleanSub || 'Special Guest' };
  }
  if (lower === 'guest' || lower === 'guests') {
    if (subLower.includes('vip')) {
      return { category: 'VIP Guest', subCategory: cleanSub || 'VIP Guest' };
    }
    if (subLower.includes('chief')) {
      return { category: 'Chief Guest', subCategory: cleanSub || 'Chief Guest' };
    }
    if (subLower.includes('special')) {
      return { category: 'Special Guest', subCategory: cleanSub || 'Special Guest' };
    }
    return { category: 'Guest', subCategory: cleanSub || 'Invited Guest' };
  }
  if (lower.startsWith('judge')) {
    return { category: 'Judge', subCategory: cleanSub || 'Jury Panel' };
  }
  if (lower.startsWith('vol')) {
    return { category: 'Volunteer', subCategory: cleanSub || 'Floor Volunteer' };
  }
  if (lower === 'staff') {
    return { category: 'Staff', subCategory: cleanSub || 'Support Staff' };
  }
  if (lower.startsWith('clean')) {
    return { category: 'Cleaner', subCategory: cleanSub || 'Sanitation Crew' };
  }
  if (lower.startsWith('part')) {
    return { category: 'Participant', subCategory: cleanSub || 'Contestant' };
  }
  return { category: cleanCat, subCategory: cleanSub || cleanCat };
}

function isBlankQrMatrixRow(row: unknown): boolean {
  if (!Array.isArray(row)) return true;
  return row.every((cell) => String(cell ?? '').trim() === '');
}

function isBlankQrRecordRow(row: Record<string, unknown>): boolean {
  return Object.values(row).every((val) => String(val ?? '').trim() === '');
}

const TOKEN_NUMBER_HEADER_ALIASES = new Set(['token number', 'tokennumber', 'token_number', 'token']);

export function trimAndValidateBulkQrMatrix(matrix: unknown[][]): {
  ok: boolean;
  error?: string;
  rows: Array<Record<string, unknown>>;
} {
  const nonBlankRows = matrix.filter((row) => !isBlankQrMatrixRow(row));
  if (nonBlankRows.length === 0) {
    return {
      ok: false,
      error: 'CSV/Excel sheet is empty. Include a "Token Number" header column and at least one row.',
      rows: [],
    };
  }

  const headers = nonBlankRows[0].map((cell) => String(cell ?? '').trim());
  const hasTokenHeader = headers.some((h) => TOKEN_NUMBER_HEADER_ALIASES.has(h.toLowerCase()));
  if (!hasTokenHeader) {
    return {
      ok: false,
      error: 'Missing required header column: "Token Number".',
      rows: [],
    };
  }

  const mapped: Array<Record<string, unknown>> = [];
  for (const row of nonBlankRows.slice(1)) {
    const obj: Record<string, unknown> = {};
    for (let i = 0; i < headers.length; i += 1) {
      const key = headers[i];
      if (!key) continue;
      obj[key] = i < row.length ? row[i] : '';
    }
    if (!isBlankQrRecordRow(obj)) {
      mapped.push(obj);
    }
  }

  if (mapped.length === 0) {
    return {
      ok: false,
      error: 'No data rows found below the header row.',
      rows: [],
    };
  }

  return { ok: true, rows: mapped };
}

export function parseBulkQrRows(rawRows: Array<Record<string, unknown>>): BulkQrRow[] {
  const nonEmptyRows = rawRows.filter((row) => !isBlankQrRecordRow(row));
  const str = (v: unknown): string => (v == null ? '' : String(v)).trim();
  const pick = (row: Record<string, unknown>, ...keys: string[]): string => {
    for (const k of keys) {
      const val = str(row[k]);
      if (val) return val;
    }
    const rowEntries = Object.entries(row);
    for (const k of keys) {
      const target = k.toLowerCase();
      const matched = rowEntries.find(([col]) => col.trim().toLowerCase() === target);
      if (matched) {
        const val = str(matched[1]);
        if (val) return val;
      }
    }
    return '';
  };

  const seenTokens = new Map<string, number>();

  return nonEmptyRows.map((row, idx) => {
    const rowNum = idx + 1;
    const tokenNumber = pick(row, 'Token Number', 'tokenNumber', 'token_number', 'Token');
    const registrationId = pick(
      row,
      'Registration ID',
      'registrationId',
      'registration_id',
      'Reg ID',
      'regId'
    );
    const fullName =
      pick(row, 'Full Name', 'fullName', 'full_name', 'Name', 'name') ||
      `Attendee #${rowNum}`;
    const rawCategory = pick(row, 'Category', 'category');
    const rawSubCategory = pick(
      row,
      'SubCategory',
      'subCategory',
      'Sub Category',
      'sub_category',
      'Guest Tier',
      'Tier'
    );
    const { category, subCategory } = normalizeBulkQrCategory(rawCategory, rawSubCategory);
    const institution =
      pick(row, 'Institution', 'institution', 'Organization', 'organization') || 'BAUST';
    const phone = pick(row, 'Phone', 'phone', 'Mobile', 'mobile');

    const isMissingToken = tokenNumber.length === 0;
    const normalizedToken = tokenNumber.toUpperCase();
    const firstSeenRow = normalizedToken ? seenTokens.get(normalizedToken) : undefined;
    const isDuplicateToken = Boolean(!isMissingToken && firstSeenRow !== undefined);

    if (!isMissingToken && firstSeenRow === undefined) {
      seenTokens.set(normalizedToken, rowNum);
    }

    let validationError: string | undefined;
    if (isMissingToken) {
      validationError = 'Missing Token Number';
    } else if (isDuplicateToken) {
      validationError = `Duplicate Token Number (matches row #${firstSeenRow})`;
    }

    const isValid = !isMissingToken && !isDuplicateToken;
    const qrFilename = isValid ? `${sanitizeQrFilename(tokenNumber)}.png` : '';

    return {
      rowIndex: rowNum,
      rowKey: `qr_row_${rowNum}_${normalizedToken || 'MISSING'}`,
      tokenNumber,
      registrationId: registrationId || (tokenNumber ? `REG-${rowNum}` : ''),
      fullName,
      category,
      subCategory,
      institution,
      phone,
      qrFilename,
      isMissingToken,
      isDuplicateToken,
      isValid,
      ...(validationError ? { validationError } : {}),
      qrStatus: isValid ? 'Pending' : 'Blocked',
    };
  });
}

export function tokensToBulkQrRows(tokens: FoodToken[]): BulkQrRow[] {
  const syntheticRows = tokens.map((t) => ({
    'Token Number': t.tokenNumber,
    'Registration ID': t.registrationId,
    'Full Name': t.fullName,
    Category:
      t.category === 'Guest' && t.subCategory ? t.subCategory : t.category,
    SubCategory: t.subCategory || t.category,
    Institution: t.institution || 'BAUST',
    Phone: t.phone || '',
  }));
  return parseBulkQrRows(syntheticRows);
}

// Precomputed CRC-32 table for PNG chunk checksums
const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (let i = 0; i < bytes.length; i += 1) {
    crc = CRC_TABLE[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

/**
 * Inserts a standard PNG pHYs chunk (300 DPI = 11,811 px/m) immediately after IHDR
 * so every exported 512x512 PNG carries explicit 300 DPI print metadata.
 */
export function injectPng300Dpi(pngBytes: Uint8Array): Uint8Array {
  // Verify PNG signature (8 bytes) + IHDR chunk (25 bytes -> ends at offset 33)
  if (
    pngBytes.length < 33 ||
    pngBytes[0] !== 0x89 ||
    pngBytes[1] !== 0x50 ||
    pngBytes[2] !== 0x4e ||
    pngBytes[3] !== 0x47 ||
    pngBytes[12] !== 0x49 ||
    pngBytes[13] !== 0x48 ||
    pngBytes[14] !== 0x44 ||
    pngBytes[15] !== 0x52
  ) {
    return pngBytes;
  }

  // Skip if pHYs is already present near header
  const headerSlice = pngBytes.subarray(33, Math.min(pngBytes.length, 128));
  for (let i = 4; i + 4 <= headerSlice.length; i += 1) {
    if (
      headerSlice[i] === 0x70 &&
      headerSlice[i + 1] === 0x48 &&
      headerSlice[i + 2] === 0x59 &&
      headerSlice[i + 3] === 0x73
    ) {
      return pngBytes;
    }
  }

  const physChunk = new Uint8Array(21);
  const view = new DataView(physChunk.buffer);
  // Length: 9 bytes
  view.setUint32(0, 9, false);
  // Type: 'pHYs'
  physChunk[4] = 0x70;
  physChunk[5] = 0x48;
  physChunk[6] = 0x59;
  physChunk[7] = 0x73;
  // Pixels per unit X, Y (11811 px/m = 300 DPI)
  view.setUint32(8, PNG_PIXELS_PER_METER_300_DPI, false);
  view.setUint32(12, PNG_PIXELS_PER_METER_300_DPI, false);
  // Unit specifier: 1 = meters
  physChunk[16] = 1;
  // CRC32 over Type + Data (bytes 4..16)
  const chunkCrc = crc32(physChunk.subarray(4, 17));
  view.setUint32(17, chunkCrc, false);

  const out = new Uint8Array(pngBytes.length + physChunk.length);
  out.set(pngBytes.subarray(0, 33), 0);
  out.set(physChunk, 33);
  out.set(pngBytes.subarray(33), 33 + physChunk.length);
  return out;
}

export function createTokenOnlyQrMatrix(tokenNumber: string): {
  size: number;
  data: Uint8Array;
} {
  // Strictly encode ONLY the Token Number with Error Correction Level H
  const qr = QRCode.create(tokenNumber.trim(), { errorCorrectionLevel: 'H' });
  return {
    size: qr.modules.size,
    data: qr.modules.data,
  };
}

interface ReusableCanvasContext {
  offscreen: OffscreenCanvas | null;
  domCanvas: HTMLCanvasElement | null;
}

export function createReusableQrCanvas(): ReusableCanvasContext {
  if (typeof OffscreenCanvas !== 'undefined') {
    return {
      offscreen: new OffscreenCanvas(QR_IMAGE_SIZE, QR_IMAGE_SIZE),
      domCanvas: null,
    };
  }
  const canvas = document.createElement('canvas');
  canvas.width = QR_IMAGE_SIZE;
  canvas.height = QR_IMAGE_SIZE;
  return {
    offscreen: null,
    domCanvas: canvas,
  };
}

export async function renderTokenQrPng512(
  tokenNumber: string,
  reusable?: ReusableCanvasContext
): Promise<Uint8Array> {
  const { size, data } = createTokenOnlyQrMatrix(tokenNumber);
  const ctxHolder = reusable || createReusableQrCanvas();
  const canvas = ctxHolder.offscreen || ctxHolder.domCanvas;
  if (!canvas) {
    throw new Error('Canvas 2D context unavailable for QR generation.');
  }

  const ctx = canvas.getContext('2d') as
    | CanvasRenderingContext2D
    | OffscreenCanvasRenderingContext2D
    | null;
  if (!ctx) {
    throw new Error('Failed to acquire 2D rendering context.');
  }

  // White background
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, QR_IMAGE_SIZE, QR_IMAGE_SIZE);

  // Quiet zone >= 4 modules around crisp integer module squares
  const quietModules = 4;
  const totalModules = size + quietModules * 2;
  const modulePx = Math.max(1, Math.floor(QR_IMAGE_SIZE / totalModules));
  const qrSpanPx = modulePx * size;
  const offset = Math.floor((QR_IMAGE_SIZE - qrSpanPx) / 2);

  // Black QR foreground
  ctx.fillStyle = '#000000';
  for (let row = 0; row < size; row += 1) {
    const y = offset + row * modulePx;
    const rowOffset = row * size;
    for (let col = 0; col < size; col += 1) {
      if (data[rowOffset + col]) {
        ctx.fillRect(offset + col * modulePx, y, modulePx, modulePx);
      }
    }
  }

  let blob: Blob;
  if (ctxHolder.offscreen) {
    blob = await ctxHolder.offscreen.convertToBlob({ type: 'image/png' });
  } else if (ctxHolder.domCanvas) {
    blob = await new Promise<Blob>((resolve, reject) => {
      ctxHolder.domCanvas!.toBlob((b) => {
        if (b) resolve(b);
        else reject(new Error('Canvas PNG export returned null blob.'));
      }, 'image/png');
    });
  } else {
    throw new Error('No canvas surface initialized.');
  }

  const rawBytes = new Uint8Array(await blob.arrayBuffer());
  return injectPng300Dpi(rawBytes);
}

export async function generateBulkQrImages(params: {
  rows: BulkQrRow[];
  imageStore: Map<string, Uint8Array>;
  onProgress: (completed: number, total: number) => void;
  signal?: AbortSignal;
}): Promise<{ completedKeys: string[]; aborted: boolean }> {
  const { rows, imageStore, onProgress, signal } = params;
  const total = rows.length;
  const completedKeys: string[] = [];
  if (total === 0) {
    onProgress(0, 0);
    return { completedKeys, aborted: false };
  }

  const reusable = createReusableQrCanvas();
  const CHUNK_SIZE = 25;

  for (let i = 0; i < total; i += 1) {
    if (signal?.aborted) {
      return { completedKeys, aborted: true };
    }
    const row = rows[i];
    if (row.isValid && row.tokenNumber) {
      const pngBytes = await renderTokenQrPng512(row.tokenNumber, reusable);
      imageStore.set(row.rowKey, pngBytes);
      completedKeys.push(row.rowKey);
    }

    if ((i + 1) % CHUNK_SIZE === 0 || i === total - 1) {
      onProgress(i + 1, total);
      // Yield back to browser event loop so progress bar renders smoothly even at 10,000 rows
      await new Promise<void>((resolve) => setTimeout(resolve, 0));
    }
  }

  return { completedKeys, aborted: false };
}

export async function buildQrZipBlob(params: {
  rows: BulkQrRow[];
  imageStore: Map<string, Uint8Array>;
  folderName?: string;
  onProgress?: (completed: number, total: number) => void;
}): Promise<Blob> {
  const {
    rows,
    imageStore,
    folderName = 'Participant_QR_Codes',
    onProgress,
  } = params;

  const zip = new JSZip();
  const folder = zip.folder(folderName) || zip;

  const readyRows = rows.filter((r) => r.isValid && imageStore.has(r.rowKey));
  for (let i = 0; i < readyRows.length; i += 1) {
    const row = readyRows[i];
    const pngBytes = imageStore.get(row.rowKey)!;
    // PNGs are already compressed; STORE compression packs 10,000 PNGs in <1s
    folder.file(row.qrFilename, pngBytes, { compression: 'STORE' });
    if (onProgress && ((i + 1) % 200 === 0 || i === readyRows.length - 1)) {
      onProgress(i + 1, readyRows.length);
    }
  }

  return zip.generateAsync({
    type: 'blob',
    compression: 'STORE',
  });
}

export function getPrintSheetGridSpec(perPage: PrintLayoutPerPage): {
  cols: number;
  rows: number;
} {
  switch (perPage) {
    case 1:
      return { cols: 1, rows: 1 };
    case 2:
      return { cols: 1, rows: 2 };
    case 4:
      return { cols: 2, rows: 2 };
    case 6:
      return { cols: 2, rows: 3 };
    case 9:
      return { cols: 3, rows: 3 };
    case 12:
      return { cols: 3, rows: 4 };
  }
}

export async function buildPrintableQrPdfBlob(params: {
  rows: BulkQrRow[];
  imageStore: Map<string, Uint8Array>;
  perPage: PrintLayoutPerPage;
  onProgress?: (completed: number, total: number) => void;
}): Promise<Blob> {
  const { rows, imageStore, perPage, onProgress } = params;
  const readyRows = rows.filter((r) => r.isValid && imageStore.has(r.rowKey));
  const { cols, rows: gridRows } = getPrintSheetGridSpec(perPage);

  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4',
    compress: true,
  });

  const pageWidth = 210;
  const pageHeight = 297;
  const marginX = 10;
  const marginY = 10;
  const gapX = cols > 1 ? 5 : 0;
  const gapY = gridRows > 1 ? 5 : 0;

  const usableW = pageWidth - marginX * 2 - gapX * (cols - 1);
  const usableH = pageHeight - marginY * 2 - gapY * (gridRows - 1);
  const cellW = usableW / cols;
  const cellH = usableH / gridRows;

  for (let i = 0; i < readyRows.length; i += 1) {
    const slotOnPage = i % perPage;
    if (i > 0 && slotOnPage === 0) {
      doc.addPage('a4', 'portrait');
    }

    const colIdx = slotOnPage % cols;
    const rowIdx = Math.floor(slotOnPage / cols);
    const x = marginX + colIdx * (cellW + gapX);
    const y = marginY + rowIdx * (cellH + gapY);

    const item = readyRows[i];
    const pngBytes = imageStore.get(item.rowKey)!;

    // Label border
    doc.setDrawColor(203, 213, 225);
    doc.setLineWidth(0.35);
    doc.roundedRect(x, y, cellW, cellH, 2, 2);

    // Header band inside label
    const footerReserve = perPage === 1 ? 42 : perPage <= 4 ? 26 : 19;
    const qrMaxSize = Math.min(cellW - 10, cellH - footerReserve - 6);
    const qrSize = Math.max(18, qrMaxSize);
    const qrX = x + (cellW - qrSize) / 2;
    const qrY = y + 4;

    doc.addImage(pngBytes, 'PNG', qrX, qrY, qrSize, qrSize);

    const textCenterX = x + cellW / 2;
    let textY = qrY + qrSize + (perPage === 1 ? 10 : 5);

    doc.setTextColor(10, 25, 47);
    doc.setFont('courier', 'bold');
    doc.setFontSize(perPage === 1 ? 18 : perPage <= 4 ? 12 : perPage <= 6 ? 10 : 9);
    doc.text(item.tokenNumber, textCenterX, textY, { align: 'center', maxWidth: cellW - 6 });

    textY += perPage === 1 ? 8 : perPage <= 4 ? 5.5 : 4.5;
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(perPage === 1 ? 14 : perPage <= 4 ? 10 : perPage <= 6 ? 8.5 : 7.5);
    doc.text(item.fullName, textCenterX, textY, { align: 'center', maxWidth: cellW - 6 });

    textY += perPage === 1 ? 7 : perPage <= 4 ? 4.5 : 3.8;
    doc.setTextColor(4, 120, 87);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(perPage === 1 ? 11 : perPage <= 4 ? 8.5 : 7);
    doc.text(item.category, textCenterX, textY, { align: 'center', maxWidth: cellW - 6 });

    if (onProgress && ((i + 1) % 25 === 0 || i === readyRows.length - 1)) {
      onProgress(i + 1, readyRows.length);
      await new Promise<void>((resolve) => setTimeout(resolve, 0));
    }
  }

  return doc.output('blob');
}

export function buildQrManifestCsv(rows: BulkQrRow[]): string {
  const headers = [
    'Token Number',
    'Registration ID',
    'Full Name',
    'Category',
    'SubCategory',
    'Institution',
    'Phone',
    'QR Content',
    'QR Filename',
    'QR Status',
  ];

  const escapeCsv = (val: string): string => `"${val.replace(/"/g, '""')}"`;

  const lines = rows.map((r) =>
    [
      r.tokenNumber,
      r.registrationId,
      r.fullName,
      r.category,
      r.subCategory,
      r.institution,
      r.phone,
      r.isValid ? r.tokenNumber : '',
      r.qrFilename,
      r.qrStatus,
    ]
      .map((cell) => escapeCsv(cell || ''))
      .join(',')
  );

  return [headers.join(','), ...lines].join('\n');
}
