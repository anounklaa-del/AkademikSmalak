import * as XLSX from 'xlsx';
import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import {
  AlignmentType,
  BorderStyle,
  Document,
  HeadingLevel,
  ImageRun,
  Packer,
  Paragraph,
  ShadingType,
  Table,
  TableCell,
  TableRow,
  TextRun,
  WidthType,
} from 'docx';

const SCHOOL_LOGO_URL = '/assets/aistudio/image_7e5a6aab.png';
let cachedLogoBytes: Uint8Array | null | undefined;
let cachedLogoDataUrl: string | null | undefined;

async function getSchoolLogoBytes(): Promise<Uint8Array | null> {
  if (cachedLogoBytes !== undefined) return cachedLogoBytes;
  try {
    const res = await fetch(SCHOOL_LOGO_URL);
    if (!res.ok) {
      cachedLogoBytes = null;
      return null;
    }
    cachedLogoBytes = new Uint8Array(await res.arrayBuffer());
    return cachedLogoBytes;
  } catch {
    cachedLogoBytes = null;
    return null;
  }
}

async function getSchoolLogoDataUrl(): Promise<string | null> {
  if (cachedLogoDataUrl !== undefined) return cachedLogoDataUrl;
  const bytes = await getSchoolLogoBytes();
  if (!bytes) {
    cachedLogoDataUrl = null;
    return null;
  }
  try {
    let binary = '';
    for (let i = 0; i < bytes.length; i++) {
      binary += String.fromCharCode(bytes[i]);
    }
    cachedLogoDataUrl = `data:image/png;base64,${btoa(binary)}`;
    return cachedLogoDataUrl;
  } catch {
    cachedLogoDataUrl = null;
    return null;
  }
}

export interface ExportSigner {
  role?: string;
  name?: string;
  nip?: string;
}

export interface ExportOptions {
  title?: string;
  subtitle?: string;
  notes?: string[];
  orientation?: 'portrait' | 'landscape';
  signer?: ExportSigner;
}

function triggerDownload(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

function formatPrintDate(): string {
  return new Date().toLocaleDateString('id-ID', {
    day: '2-digit',
    month: 'long',
    year: 'numeric',
  });
}

export function exportToExcel(
  filename: string,
  sheetName: string,
  headers: string[],
  rows: Array<Array<string | number>>,
  options?: { title?: string; subtitle?: string }
): void {
  const aoa: Array<Array<string | number>> = [];
  if (options?.title) {
    aoa.push(['SMA NEGERI 1 ALALAK — Sistem Administrasi Guru']);
    aoa.push([options.title]);
    if (options.subtitle) {
      aoa.push([`${options.subtitle} · Dicetak: ${formatPrintDate()}`]);
    }
    aoa.push([]);
  }
  aoa.push(headers);
  for (const row of rows) {
    aoa.push(row.map((cell) => (cell === null || cell === undefined ? '' : cell)));
  }

  const worksheet = XLSX.utils.aoa_to_sheet(aoa);

  // Auto-fit column widths neatly based on table content
  const headerStartIdx = options?.title ? (options.subtitle ? 4 : 3) : 0;
  worksheet['!cols'] = headers.map((h, colIdx) => {
    let maxLen = String(h).length;
    for (let r = headerStartIdx + 1; r < aoa.length; r++) {
      const val = aoa[r]?.[colIdx];
      const len = String(val ?? '').length;
      if (len > maxLen) maxLen = len;
    }
    return { wch: Math.min(48, Math.max(11, maxLen + 3)) };
  });

  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, worksheet, sheetName.slice(0, 31));
  const wbOut = XLSX.write(workbook, { bookType: 'xlsx', type: 'array' });
  triggerDownload(
    new Blob([wbOut], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }),
    filename.endsWith('.xlsx') ? filename : `${filename}.xlsx`
  );
}

export async function exportToPDF(
  filename: string,
  title: string,
  subtitle: string,
  headers: string[],
  rows: Array<Array<string | number>>,
  options?: ExportOptions
): Promise<void> {
  const orientation = options?.orientation || (headers.length > 6 ? 'landscape' : 'portrait');
  const doc = new jsPDF({ orientation, unit: 'mm', format: 'a4' });
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const printDate = formatPrintDate();
  const logoDataUrl = await getSchoolLogoDataUrl();

  // Formal School Header (Kop)
  let kopTextX = 14;
  if (logoDataUrl) {
    try {
      doc.addImage(logoDataUrl, 'PNG', 14, 7.5, 11, 11);
      kopTextX = 28;
    } catch {
      kopTextX = 14;
    }
  }

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  doc.setTextColor(11, 78, 166);
  doc.text('SMA NEGERI 1 ALALAK', kopTextX, 13);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.setTextColor(100, 116, 139);
  doc.text('Sistem Administrasi Guru Terpadu', kopTextX, 17.5);
  doc.text(`Dicetak: ${printDate}`, pageWidth - 14, 17.5, { align: 'right' });

  doc.setDrawColor(11, 78, 166);
  doc.setLineWidth(0.6);
  doc.line(14, 20.5, pageWidth - 14, 20.5);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(13.5);
  doc.setTextColor(15, 23, 42);
  doc.text(title, 14, 27);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.5);
  doc.setTextColor(71, 85, 105);
  doc.text(subtitle, 14, 32.5);

  let cursorY = 37;
  if (options?.notes && options.notes.length > 0) {
    doc.setFontSize(8.5);
    doc.setTextColor(51, 65, 85);
    for (const note of options.notes) {
      doc.text(`• ${note}`, 14, cursorY);
      cursorY += 4.5;
    }
    cursorY += 1.5;
  }

  autoTable(doc, {
    startY: cursorY,
    head: [headers],
    body: rows.map((r) => r.map((c) => String(c ?? ''))),
    theme: 'grid',
    styles: {
      fontSize: 8.5,
      cellPadding: 2.8,
      textColor: [15, 23, 42],
      lineColor: [203, 213, 225],
      lineWidth: 0.2,
      overflow: 'linebreak',
      valign: 'middle',
    },
    headStyles: {
      fillColor: [11, 78, 166],
      textColor: [255, 255, 255],
      fontStyle: 'bold',
    },
    alternateRowStyles: {
      fillColor: [248, 250, 252],
    },
    margin: { left: 14, right: 14, bottom: 18 },
  });

  if (options?.signer?.name) {
    const finalY = (doc as unknown as { lastAutoTable?: { finalY?: number } }).lastAutoTable?.finalY ?? cursorY + 20;
    let sigY = finalY + 10;
    if (sigY + 28 > pageHeight - 16) {
      doc.addPage();
      sigY = 24;
    }
    const sigX = pageWidth - 68;
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9);
    doc.setTextColor(51, 65, 85);
    doc.text(`Alalak, ${printDate}`, sigX, sigY);
    doc.text(options.signer.role || 'Guru Mata Pelajaran', sigX, sigY + 4.5);
    doc.setFont('helvetica', 'bold');
    doc.setTextColor(15, 23, 42);
    doc.text(options.signer.name, sigX, sigY + 20);
    if (options.signer.nip) {
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(8.5);
      doc.text(`NIP. ${options.signer.nip}`, sigX, sigY + 24.5);
    }
  }

  const totalPages = doc.getNumberOfPages();
  for (let i = 1; i <= totalPages; i++) {
    doc.setPage(i);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(148, 163, 184);
    doc.text('SMA Negeri 1 Alalak · Administrasi Guru', 14, pageHeight - 8);
    doc.text(`Halaman ${i} dari ${totalPages}`, pageWidth - 14, pageHeight - 8, { align: 'right' });
  }

  doc.save(filename.endsWith('.pdf') ? filename : `${filename}.pdf`);
}

export async function exportToWord(
  filename: string,
  title: string,
  subtitle: string,
  headers: string[],
  rows: Array<Array<string | number>>,
  extraNotes?: string[],
  signer?: ExportSigner
): Promise<void> {
  const border = { style: BorderStyle.SINGLE, size: 1, color: 'CBD5E1' };
  const cellMargins = { top: 100, bottom: 100, left: 120, right: 120 };
  const printDate = formatPrintDate();

  const headerRow = new TableRow({
    tableHeader: true,
    children: headers.map(
      (h) =>
        new TableCell({
          borders: { top: border, bottom: border, left: border, right: border },
          margins: cellMargins,
          shading: { type: ShadingType.CLEAR, color: 'auto', fill: '0B4EA6' },
          children: [
            new Paragraph({
              children: [new TextRun({ text: h, bold: true, size: 20, color: 'FFFFFF' })],
            }),
          ],
        })
    ),
  });

  const bodyRows = rows.map(
    (r, rIdx) =>
      new TableRow({
        children: r.map(
          (cell) =>
            new TableCell({
              borders: { top: border, bottom: border, left: border, right: border },
              margins: cellMargins,
              shading:
                rIdx % 2 === 1
                  ? { type: ShadingType.CLEAR, color: 'auto', fill: 'F8FAFC' }
                  : undefined,
              children: [
                new Paragraph({
                  children: [new TextRun({ text: String(cell ?? ''), size: 19, color: '0F172A' })],
                }),
              ],
            })
        ),
      })
  );

  const logoBytes = await getSchoolLogoBytes();
  const kopRuns: Array<TextRun | ImageRun> = [];
  if (logoBytes) {
    kopRuns.push(
      new ImageRun({
        type: 'png',
        data: logoBytes,
        transformation: { width: 28, height: 28 },
      }),
      new TextRun({ text: '  ', size: 18 })
    );
  }
  kopRuns.push(
    new TextRun({ text: 'SMA NEGERI 1 ALALAK  |  ', bold: true, size: 18, color: '0B4EA6' }),
    new TextRun({ text: 'Sistem Administrasi Guru Terpadu', size: 18, color: '64748B' })
  );

  const children: Array<Paragraph | Table> = [
    new Paragraph({
      children: kopRuns,
    }),
    new Paragraph({
      spacing: { before: 120, after: 60 },
      heading: HeadingLevel.HEADING_1,
      children: [new TextRun({ text: title, bold: true, size: 28, color: '0F172A' })],
    }),
    new Paragraph({
      spacing: { after: 200 },
      children: [
        new TextRun({ text: `${subtitle}  ·  Dicetak: ${printDate}`, color: '475569', size: 20 }),
      ],
    }),
  ];

  if (extraNotes && extraNotes.length > 0) {
    for (const note of extraNotes) {
      children.push(
        new Paragraph({
          spacing: { after: 80 },
          children: [new TextRun({ text: `• ${note}`, size: 20, color: '334155' })],
        })
      );
    }
    children.push(new Paragraph({ spacing: { after: 120 }, children: [] }));
  }

  if (headers.length > 0 && rows.length > 0) {
    children.push(
      new Table({
        width: { size: 100, type: WidthType.PERCENTAGE },
        rows: [headerRow, ...bodyRows],
      })
    );
  } else {
    children.push(
      new Paragraph({
        spacing: { before: 120 },
        children: [new TextRun({ text: 'Tidak ada data untuk ditampilkan.', italics: true, size: 20, color: '64748B' })],
      })
    );
  }

  if (signer?.name) {
    children.push(
      new Paragraph({
        alignment: AlignmentType.RIGHT,
        spacing: { before: 360, after: 40 },
        children: [new TextRun({ text: `Alalak, ${printDate}`, size: 20, color: '334155' })],
      }),
      new Paragraph({
        alignment: AlignmentType.RIGHT,
        spacing: { after: 480 },
        children: [new TextRun({ text: signer.role || 'Guru Mata Pelajaran', size: 20, color: '334155' })],
      }),
      new Paragraph({
        alignment: AlignmentType.RIGHT,
        children: [new TextRun({ text: signer.name, bold: true, size: 20, color: '0F172A' })],
      })
    );
    if (signer.nip) {
      children.push(
        new Paragraph({
          alignment: AlignmentType.RIGHT,
          children: [new TextRun({ text: `NIP. ${signer.nip}`, size: 18, color: '475569' })],
        })
      );
    }
  }

  const doc = new Document({ sections: [{ children }] });
  const blob = await Packer.toBlob(doc);
  triggerDownload(blob, filename.endsWith('.docx') ? filename : `${filename}.docx`);
}

export interface PrintDocumentParams {
  title: string;
  subtitle: string;
  headers: string[];
  rows: Array<Array<string | number>>;
  notes?: string[];
  orientation?: 'portrait' | 'landscape';
  signer?: ExportSigner;
}

export function printDocument(params: PrintDocumentParams): void {
  const { title, subtitle, headers, rows, notes, signer } = params;
  const orientation = params.orientation || (headers.length > 6 ? 'landscape' : 'portrait');
  const printDate = formatPrintDate();

  const existing = document.getElementById('app-print-sheet');
  if (existing) existing.remove();
  const existingStyle = document.getElementById('app-print-orientation-style');
  if (existingStyle) existingStyle.remove();

  const styleEl = document.createElement('style');
  styleEl.id = 'app-print-orientation-style';
  styleEl.textContent = `@media print { @page { size: A4 ${orientation}; margin: 14mm; } }`;
  document.head.appendChild(styleEl);

  const sheet = document.createElement('div');
  sheet.id = 'app-print-sheet';

  // Kop Sekolah
  const header = document.createElement('div');
  header.style.cssText =
    'border-bottom: 2px solid #0B4EA6; padding-bottom: 10px; margin-bottom: 14px; display: flex; justify-content: space-between; align-items: flex-end; gap: 16px;';

  const leftHead = document.createElement('div');
  leftHead.style.cssText = 'display: flex; align-items: center; gap: 10px;';
  const logoImg = document.createElement('img');
  logoImg.src = SCHOOL_LOGO_URL;
  logoImg.alt = 'Logo SMA Negeri 1 Alalak';
  logoImg.style.cssText = 'width: 38px; height: 38px; object-fit: contain; flex-shrink: 0;';

  const titleGroup = document.createElement('div');
  const schoolTitle = document.createElement('div');
  schoolTitle.textContent = 'SMA NEGERI 1 ALALAK';
  schoolTitle.style.cssText = 'font-size: 12px; font-weight: 700; color: #0B4EA6; letter-spacing: 0.04em;';
  const appSub = document.createElement('div');
  appSub.textContent = 'Sistem Administrasi Guru Terpadu';
  appSub.style.cssText = 'font-size: 10px; color: #64748B; margin-top: 2px;';
  titleGroup.append(schoolTitle, appSub);
  leftHead.append(logoImg, titleGroup);

  const rightHead = document.createElement('div');
  rightHead.textContent = `Dicetak: ${printDate}`;
  rightHead.style.cssText = 'font-size: 10px; color: #64748B; white-space: nowrap;';

  header.append(leftHead, rightHead);
  sheet.appendChild(header);

  // Document Title & Subtitle
  const h1 = document.createElement('h1');
  h1.textContent = title;
  h1.style.cssText = 'font-size: 18px; font-weight: 700; margin: 0 0 4px 0; color: #0F172A;';
  const sub = document.createElement('p');
  sub.textContent = subtitle;
  sub.style.cssText = 'font-size: 12px; color: #475569; margin: 0 0 12px 0;';
  sheet.append(h1, sub);

  if (notes && notes.length > 0) {
    const notesBox = document.createElement('div');
    notesBox.style.cssText =
      'background: #F8FAFC; border: 1px solid #CBD5E1; border-radius: 6px; padding: 8px 12px; margin-bottom: 12px; font-size: 11px; color: #334155;';
    for (const n of notes) {
      const p = document.createElement('div');
      p.textContent = `• ${n}`;
      p.style.margin = '2px 0';
      notesBox.appendChild(p);
    }
    sheet.appendChild(notesBox);
  }

  // Table
  if (rows.length === 0) {
    const empty = document.createElement('p');
    empty.textContent = 'Belum ada data untuk dicetak.';
    empty.style.cssText = 'font-size: 12px; color: #64748B; font-style: italic; padding: 16px 0;';
    sheet.appendChild(empty);
  } else {
    const table = document.createElement('table');
    table.style.cssText = 'width: 100%; border-collapse: collapse; font-size: 11px;';

    const thead = document.createElement('thead');
    const trHead = document.createElement('tr');
    for (const h of headers) {
      const th = document.createElement('th');
      th.textContent = h;
      th.style.cssText =
        'background: #0B4EA6; color: #FFFFFF; font-weight: 600; text-align: left; padding: 7px 8px; border: 1px solid #0B4EA6;';
      trHead.appendChild(th);
    }
    thead.appendChild(trHead);
    table.appendChild(thead);

    const tbody = document.createElement('tbody');
    rows.forEach((row, idx) => {
      const tr = document.createElement('tr');
      if (idx % 2 === 1) tr.style.backgroundColor = '#F8FAFC';
      for (const cell of row) {
        const td = document.createElement('td');
        td.textContent = String(cell ?? '');
        td.style.cssText =
          'padding: 6px 8px; border: 1px solid #CBD5E1; color: #0F172A; vertical-align: top; word-break: break-word;';
        tr.appendChild(td);
      }
      tbody.appendChild(tr);
    });
    table.appendChild(tbody);
    sheet.appendChild(table);
  }

  // Optional Signature Block
  if (signer?.name) {
    const sigWrap = document.createElement('div');
    sigWrap.className = 'print-avoid-break';
    sigWrap.style.cssText = 'margin-top: 24px; display: flex; justify-content: flex-end;';

    const sigBox = document.createElement('div');
    sigBox.style.cssText = 'min-width: 210px; font-size: 11px; color: #334155;';

    const d = document.createElement('div');
    d.textContent = `Alalak, ${printDate}`;
    const r = document.createElement('div');
    r.textContent = signer.role || 'Guru Mata Pelajaran';
    r.style.marginBottom = '44px';

    const n = document.createElement('div');
    n.textContent = signer.name;
    n.style.cssText = 'font-weight: 700; color: #0F172A;';
    sigBox.append(d, r, n);

    if (signer.nip) {
      const nip = document.createElement('div');
      nip.textContent = `NIP. ${signer.nip}`;
      nip.style.fontSize = '10px';
      sigBox.appendChild(nip);
    }

    sigWrap.appendChild(sigBox);
    sheet.appendChild(sigWrap);
  }

  document.body.appendChild(sheet);

  const cleanup = () => {
    sheet.remove();
    styleEl.remove();
    window.removeEventListener('afterprint', cleanup);
  };
  window.addEventListener('afterprint', cleanup);
  window.print();
  // Fallback cleanup in case afterprint does not fire in some headless environments
  setTimeout(cleanup, 60000);
}

export function downloadStudentImportTemplate(classNames: string[]): void {
  const sampleClass = classNames[0] || 'X1';
  exportToExcel(
    'template_impor_siswa.xlsx',
    'Data Siswa',
    ['NIS', 'Nama', 'L/P', 'Kelas'],
    [
      ['269901', 'Contoh Siswa Pertama', 'L', sampleClass],
      ['269902', 'Contoh Siswi Kedua', 'P', sampleClass],
    ]
  );
}
