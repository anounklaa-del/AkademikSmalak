import fs from 'node:fs';
import path from 'node:path';

export interface CsvStudentRecord {
  no: string;
  noPeserta: string;
  nisn: string;
  name: string;
  className: string;
  jurusan: string;
  gradeLevel: 'X' | 'XI' | 'XII';
  gender: 'L' | 'P';
  ruang: string;
  meja: string;
  status: string;
}

function splitCsvLine(line: string): string[] {
  const cols: string[] = [];
  let cur = '';
  let inQ = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQ && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else {
        inQ = !inQ;
      }
    } else if (ch === ',' && !inQ) {
      cols.push(cur.trim());
      cur = '';
    } else {
      cur += ch;
    }
  }
  cols.push(cur.trim());
  return cols;
}

export function deriveGradeLevel(className: string): 'X' | 'XI' | 'XII' {
  const upper = className.trim().toUpperCase();
  if (upper.startsWith('XII')) return 'XII';
  if (upper.startsWith('XI')) return 'XI';
  return 'X';
}

export function parseStudentCsvText(rawText: string): CsvStudentRecord[] {
  const lines = rawText
    .replace(/^\uFEFF/, '')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  if (lines.length < 2) return [];

  const headerCols = splitCsvLine(lines[0]).map((h) => h.toLowerCase());
  const hasExamHeader = headerCols.some((h) => h.includes('nisn') || h.includes('nama peserta'));
  if (!hasExamHeader) return [];

  const records: CsvStudentRecord[] = [];
  for (let i = 1; i < lines.length; i++) {
    let line = lines[i];
    // Handle outer-wrapped CSV rows like: "1,""001"",""0094530001"",..."
    if (line.startsWith('"') && line.endsWith('"') && line.includes('""')) {
      line = line.slice(1, -1).replace(/""/g, '"');
    }
    const cols = splitCsvLine(line);
    if (cols.length < 7) continue;

    const no = cols[0] || '';
    const noPeserta = cols[1] || '';
    const nisn = (cols[2] || noPeserta || no).trim();
    const name = (cols[3] || '').trim();
    const className = (cols[4] || '').trim();
    const jurusan = (cols[5] || '').trim();
    const genderRaw = (cols[6] || 'L').trim().toUpperCase();
    const gender: 'L' | 'P' = genderRaw.startsWith('P') ? 'P' : 'L';
    const ruang = (cols[7] || '').trim();
    const meja = (cols[8] || '').trim();
    const status = (cols[10] || 'Aktif').trim();

    if (!nisn || !name || !className) continue;

    records.push({
      no,
      noPeserta,
      nisn,
      name,
      className,
      jurusan,
      gradeLevel: deriveGradeLevel(className),
      gender,
      ruang,
      meja,
      status,
    });
  }

  return records;
}

export function loadBundledStudentRecords(): CsvStudentRecord[] {
  const csvPath = path.resolve(
    process.cwd(),
    'public/assets/aistudio/Data_Peserta_Ujian_SMAN1ALALAK_622Siswa_85e50a32.csv'
  );
  if (!fs.existsSync(csvPath)) {
    throw new Error(`Berkas CSV siswa tidak ditemukan di ${csvPath}`);
  }
  const raw = fs.readFileSync(csvPath, 'utf8');
  return parseStudentCsvText(raw);
}
