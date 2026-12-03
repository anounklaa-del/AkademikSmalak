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
import { fetchProtectedFileData } from './api.ts';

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

export interface EmbeddedImageData {
  dataUrl: string;
  bytes: Uint8Array;
  type: 'jpg' | 'png';
  width: number;
  height: number;
  caption?: string;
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
  rowImages?: Array<EmbeddedImageData | null>;
  imageColIndex?: number;
}

function base64ToUint8Array(base64: string): Uint8Array {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

async function normalizeImageForExport(
  dataBase64: string,
  mimeType: string,
  caption?: string
): Promise<EmbeddedImageData | null> {
  if (!dataBase64) return null;
  const srcUrl = `data:${mimeType || 'image/jpeg'};base64,${dataBase64}`;
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Gagal memuat gambar'));
      el.src = srcUrl;
    });

    const natW = img.naturalWidth || 480;
    const natH = img.naturalHeight || 300;
    const targetW = 480;
    const targetH = 300; // Landscape 16:10 frame matching report table cells
    const scale = Math.max(targetW / natW, targetH / natH);
    const drawW = natW * scale;
    const drawH = natH * scale;
    const offsetX = (targetW - drawW) / 2;
    const offsetY = (targetH - drawH) / 2;

    const canvas = document.createElement('canvas');
    canvas.width = targetW;
    canvas.height = targetH;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, targetW, targetH);
    ctx.drawImage(img, offsetX, offsetY, drawW, drawH);

    const jpegDataUrl = canvas.toDataURL('image/jpeg', 0.85);
    const jpegBase64 = jpegDataUrl.split(',')[1] || '';
    if (!jpegBase64) return null;

    return {
      dataUrl: jpegDataUrl,
      bytes: base64ToUint8Array(jpegBase64),
      type: 'jpg',
      width: targetW,
      height: targetH,
      caption,
    };
  } catch {
    return null;
  }
}

export async function prepareEmbeddedImages(
  items: Array<{ fileId?: number | null; caption?: string }>
): Promise<Array<EmbeddedImageData | null>> {
  const cache = new Map<number, Promise<EmbeddedImageData | null>>();
  return Promise.all(
    items.map(async (item) => {
      if (!item.fileId) return null;
      let pending = cache.get(item.fileId);
      if (!pending) {
        pending = (async () => {
          try {
            const raw = await fetchProtectedFileData(item.fileId!);
            return await normalizeImageForExport(
              raw.dataBase64,
              raw.mimeType,
              item.caption || raw.originalName
            );
          } catch {
            return null;
          }
        })();
        cache.set(item.fileId, pending);
      }
      const resolved = await pending;
      if (!resolved) return null;
      return item.caption ? { ...resolved, caption: item.caption } : resolved;
    })
  );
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

  const rowImages = options?.rowImages;
  const imgColIndex = options?.imageColIndex ?? headers.length - 1;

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
    columnStyles: rowImages
      ? {
          [imgColIndex]: {
            cellWidth: 46,
            halign: 'center',
            valign: 'middle',
          },
        }
      : undefined,
    didParseCell: (data) => {
      if (!rowImages || data.section !== 'body' || data.column.index !== imgColIndex) return;
      const img = rowImages[data.row.index];
      if (img) {
        data.cell.text = [''];
        data.cell.styles.cellPadding = 1.5;
        data.cell.styles.minCellHeight = 30;
      }
    },
    didDrawCell: (data) => {
      if (!rowImages || data.section !== 'body' || data.column.index !== imgColIndex) return;
      const img = rowImages[data.row.index];
      if (!img) return;
      const pad = 1.5;
      const availW = Math.max(10, data.cell.width - pad * 2);
      const availH = Math.max(8, data.cell.height - pad * 2);
      const ratio = Math.min(availW / img.width, availH / img.height);
      const drawW = img.width * ratio;
      const drawH = img.height * ratio;
      const x = data.cell.x + (data.cell.width - drawW) / 2;
      const y = data.cell.y + (data.cell.height - drawH) / 2;
      try {
        doc.addImage(img.dataUrl, img.type === 'png' ? 'PNG' : 'JPEG', x, y, drawW, drawH);
      } catch {
        // ignore invalid image
      }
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
  signer?: ExportSigner,
  options?: { rowImages?: Array<EmbeddedImageData | null>; imageColIndex?: number }
): Promise<void> {
  const border = { style: BorderStyle.SINGLE, size: 1, color: 'CBD5E1' };
  const cellMargins = { top: 100, bottom: 100, left: 120, right: 120 };
  const printDate = formatPrintDate();
  const rowImages = options?.rowImages;
  const imgColIndex = options?.imageColIndex ?? headers.length - 1;

  const headerRow = new TableRow({
    tableHeader: true,
    children: headers.map(
      (h, cIdx) =>
        new TableCell({
          borders: { top: border, bottom: border, left: border, right: border },
          margins: cellMargins,
          width: rowImages && cIdx === imgColIndex ? { size: 2400, type: WidthType.DXA } : undefined,
          shading: { type: ShadingType.CLEAR, color: 'auto', fill: '0B4EA6' },
          children: [
            new Paragraph({
              alignment: rowImages && cIdx === imgColIndex ? AlignmentType.CENTER : AlignmentType.LEFT,
              children: [new TextRun({ text: h, bold: true, size: 20, color: 'FFFFFF' })],
            }),
          ],
        })
    ),
  });

  const bodyRows = rows.map(
    (r, rIdx) =>
      new TableRow({
        children: r.map((cell, cIdx) => {
          const embeddedImg = rowImages && cIdx === imgColIndex ? rowImages[rIdx] : null;
          if (embeddedImg) {
            const drawW = 144;
            const drawH = 90;
            return new TableCell({
              borders: { top: border, bottom: border, left: border, right: border },
              margins: { top: 60, bottom: 60, left: 60, right: 60 },
              width: { size: 2400, type: WidthType.DXA },
              shading:
                rIdx % 2 === 1
                  ? { type: ShadingType.CLEAR, color: 'auto', fill: 'F8FAFC' }
                  : undefined,
              children: [
                new Paragraph({
                  alignment: AlignmentType.CENTER,
                  children: [
                    new ImageRun({
                      type: embeddedImg.type,
                      data: embeddedImg.bytes,
                      transformation: { width: drawW, height: drawH },
                    }),
                  ],
                }),
              ],
            });
          }

          return new TableCell({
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
          });
        }),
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
  rowImages?: Array<EmbeddedImageData | null>;
  imageColIndex?: number;
}

export function printDocument(params: PrintDocumentParams): void {
  const { title, subtitle, headers, rows, notes, signer, rowImages } = params;
  const imgColIndex = params.imageColIndex ?? headers.length - 1;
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
    headers.forEach((h, cIdx) => {
      const th = document.createElement('th');
      th.textContent = h;
      th.style.cssText =
        rowImages && cIdx === imgColIndex
          ? 'background: #0B4EA6; color: #FFFFFF; font-weight: 600; text-align: center; padding: 7px 8px; border: 1px solid #0B4EA6; width: 158px;'
          : 'background: #0B4EA6; color: #FFFFFF; font-weight: 600; text-align: left; padding: 7px 8px; border: 1px solid #0B4EA6;';
      trHead.appendChild(th);
    });
    thead.appendChild(trHead);
    table.appendChild(thead);

    const tbody = document.createElement('tbody');
    rows.forEach((row, idx) => {
      const tr = document.createElement('tr');
      if (idx % 2 === 1) tr.style.backgroundColor = '#F8FAFC';
      row.forEach((cell, cIdx) => {
        const td = document.createElement('td');
        const embeddedImg = rowImages && cIdx === imgColIndex ? rowImages[idx] : null;
        if (embeddedImg) {
          td.style.cssText =
            'padding: 4px; border: 1px solid #CBD5E1; color: #0F172A; vertical-align: middle; width: 158px; text-align: center;';
          const thumb = document.createElement('img');
          thumb.src = embeddedImg.dataUrl;
          thumb.alt = embeddedImg.caption || 'Foto Dokumentasi';
          thumb.style.cssText =
            'width: 150px; height: 94px; object-fit: cover; border-radius: 3px; display: block; margin: 0 auto;';
          td.appendChild(thumb);
        } else {
          td.style.cssText =
            'padding: 6px 8px; border: 1px solid #CBD5E1; color: #0F172A; vertical-align: top; word-break: break-word;';
          td.textContent = String(cell ?? '');
        }
        tr.appendChild(td);
      });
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

  const imgs = Array.from(sheet.querySelectorAll('img'));
  const triggerPrint = () => {
    window.print();
    setTimeout(cleanup, 60000);
  };

  if (imgs.length > 0) {
    const waits = imgs.map((im) =>
      im.complete
        ? Promise.resolve()
        : new Promise<void>((res) => {
            im.onload = () => res();
            im.onerror = () => res();
          })
    );
    void Promise.race([
      Promise.all(waits),
      new Promise<void>((res) => setTimeout(res, 600)),
    ]).then(() => {
      requestAnimationFrame(triggerPrint);
    });
  } else {
    triggerPrint();
  }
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
