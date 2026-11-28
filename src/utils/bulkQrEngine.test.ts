import test from 'node:test';
import assert from 'node:assert/strict';
import JSZip from 'jszip';
import {
  buildQrManifestCsv,
  buildQrZipBlob,
  createTokenOnlyQrMatrix,
  getPrintSheetGridSpec,
  injectPng300Dpi,
  parseBulkQrRows,
  tokensToBulkQrRows,
  trimAndValidateBulkQrMatrix,
} from './bulkQrEngine';
import { SEED_TOKENS } from '../data/seedData';

test('parseBulkQrRows validates duplicate and missing Token Numbers across all categories', () => {
  const rows = [
    {
      'Token Number': 'BAUST-27-1001',
      'Registration ID': 'REG-001',
      'Full Name': 'Mahmudul Hasan',
      Category: 'Participants',
      SubCategory: 'ICPC',
      Institution: 'BUET',
      Phone: '01711000001',
    },
    {
      'Token Number': 'BAUST-27-2001',
      'Registration ID': 'JDG-001',
      'Full Name': 'Dr. Ashikur Rahman',
      Category: 'Judges',
      SubCategory: 'Panel',
      Institution: 'BUET',
      Phone: '01711000002',
    },
    {
      'Token Number': 'BAUST-27-3001',
      'Registration ID': 'VIP-001',
      'Full Name': 'Prof. Dr. Lafifa Jamal',
      Category: 'VIPs',
      SubCategory: 'VIP Guest',
      Institution: 'DU',
      Phone: '01711000003',
    },
    {
      'Token Number': '',
      'Registration ID': 'VOL-001',
      'Full Name': 'Missing Token User',
      Category: 'Volunteers',
      SubCategory: 'Floor',
      Institution: 'BAUST',
      Phone: '01711000004',
    },
    {
      'Token Number': 'baust-27-1001',
      'Registration ID': 'STF-001',
      'Full Name': 'Duplicate Token User',
      Category: 'Staff',
      SubCategory: 'Catering',
      Institution: 'BAUST',
      Phone: '01711000005',
    },
  ];

  const parsed = parseBulkQrRows(rows);
  assert.equal(parsed.length, 5);

  assert.equal(parsed[0].isValid, true);
  assert.equal(parsed[0].qrFilename, 'BAUST-27-1001.png');
  assert.equal(parsed[0].category, 'Participant');

  assert.equal(parsed[1].isValid, true);
  assert.equal(parsed[1].category, 'Judge');

  assert.equal(parsed[2].isValid, true);
  assert.equal(parsed[2].category, 'VIP Guest');

  assert.equal(parsed[3].isValid, false);
  assert.equal(parsed[3].isMissingToken, true);
  assert.equal(parsed[3].qrStatus, 'Blocked');

  assert.equal(parsed[4].isValid, false);
  assert.equal(parsed[4].isDuplicateToken, true);
  assert.match(parsed[4].validationError || '', /Duplicate Token Number/);
});

test('injectPng300Dpi inserts valid pHYs chunk with 11811 px/m (300 DPI)', () => {
  // Minimal PNG signature + 25-byte IHDR chunk + IEND bytes
  const mockPng = new Uint8Array(45);
  mockPng.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], 0);
  mockPng.set([0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52], 8);
  mockPng.set([0x00, 0x00, 0x00, 0x00, 0x49, 0x45, 0x4e, 0x44], 33);

  const enhanced = injectPng300Dpi(mockPng);
  assert.equal(enhanced.length, mockPng.length + 21);

  // Verify 'pHYs' chunk starts at offset 33
  assert.equal(String.fromCharCode(...enhanced.subarray(37, 41)), 'pHYs');
  const view = new DataView(enhanced.buffer);
  assert.equal(view.getUint32(41, false), 11811);
  assert.equal(view.getUint32(45, false), 11811);
  assert.equal(enhanced[49], 1); // meters
});

test('buildQrZipBlob packages Participant_QR_Codes/<TokenNumber>.png and CSV manifest works', async () => {
  const rows = tokensToBulkQrRows(SEED_TOKENS.slice(0, 3));
  const store = new Map<string, Uint8Array>();
  for (const r of rows) {
    store.set(r.rowKey, new Uint8Array([0x89, 0x50, 0x4e, 0x47]));
    r.qrStatus = 'Generated';
  }

  const zipBlob = await buildQrZipBlob({ rows, imageStore: store });
  const loaded = await JSZip.loadAsync(await zipBlob.arrayBuffer());

  assert.ok(loaded.file('Participant_QR_Codes/BAUST-27-1001.png'));
  assert.ok(loaded.file('Participant_QR_Codes/BAUST-27-1002.png'));
  assert.ok(loaded.file('Participant_QR_Codes/BAUST-27-1003.png'));

  const csv = buildQrManifestCsv(rows);
  assert.match(csv, /BAUST-27-1001\.png/);
  assert.match(csv, /QR Content,QR Filename,QR Status/);
});

test('createTokenOnlyQrMatrix and 1000-row parse scale smoothly with all A4 print layouts', () => {
  const layouts = [1, 2, 4, 6, 9, 12] as const;
  for (const layout of layouts) {
    const spec = getPrintSheetGridSpec(layout);
    assert.equal(spec.cols * spec.rows, layout);
  }

  const largeRows = Array.from({ length: 1000 }, (_, i) => ({
    'Token Number': `BAUST-27-${String(i + 1).padStart(4, '0')}`,
    'Registration ID': `REG-${i + 1}`,
    'Full Name': `Participant ${i + 1}`,
    Category: 'Participants',
    SubCategory: 'Contestant',
    Institution: 'BAUST',
    Phone: `01711${String(i).padStart(6, '0')}`,
  }));

  const parsed = parseBulkQrRows(largeRows);
  assert.equal(parsed.length, 1000);
  assert.equal(parsed.every((r) => r.isValid), true);

  const matrix = createTokenOnlyQrMatrix('BAUST-27-1001');
  assert.ok(matrix.size >= 21);
});

test('trimAndValidateBulkQrMatrix ignores blank trailing rows and rejects missing Token Number header', () => {
  const valid = trimAndValidateBulkQrMatrix([
    ['Token Number', 'Full Name'],
    ['BAUST-27-9001', 'Test Attendee'],
    ['', ''],
    ['   ', null],
  ]);
  assert.equal(valid.ok, true);
  assert.equal(valid.rows.length, 1);

  const missingHeader = trimAndValidateBulkQrMatrix([
    ['Full Name', 'Phone'],
    ['Test Attendee', '01711111111'],
  ]);
  assert.equal(missingHeader.ok, false);
  assert.match(missingHeader.error || '', /Token Number/);
});
