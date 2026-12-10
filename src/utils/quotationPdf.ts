import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import { CONTACT_INFO } from '../data/homestayData';
import { formatRM } from './sheetParser';

export interface QuotationLineItem {
  id: string;
  butiran: string;
  kuantiti: number;
  unit: string;
  hargaSeunit: number;
}

export interface QuotationData {
  noSebutHarga: string;
  tarikhIso: string; // YYYY-MM-DD
  sahHinggaIso: string; // YYYY-MM-DD
  namaPelanggan: string;
  noKadPengenalan?: string;
  noTelefonPelanggan?: string;
  alamatRasmi?: string;
  emailPelanggan?: string;
  tarikhMasukIso?: string;
  tarikhKeluarIso?: string;
  items: QuotationLineItem[];
  diskaun: number;
  catatanTerma?: string;
  signatureDataUrl?: string | null;
}

export const QUOTATION_HEADER_IMAGE_PATH =
  '/assets/aistudio/watermarked_img_5407120053225047025_292e1213.webp';
export const QUOTATION_SIGNATORY_NAME = 'Hj. Ahmad Shahir bin Hj. Muhammad Hasan';
export const QUOTATION_SIGNATORY_ROLE = 'Pengurus Ss Homestay';

export const DEFAULT_QUOTATION_TERMS = [
  '1. Sebut harga ini sah untuk tempoh 14 hari dari tarikh dikeluarkan.',
  '2. Deposit pengesahan diperlukan bagi mengunci tarikh tempahan.',
  '3. Waktu Daftar Masuk (Check-in): 3:00 Petang | Daftar Keluar (Check-out): 12:00 Tengah hari.',
  '4. Sebarang pertanyaan atau pengesahan tempahan sila hubungi 016-986 7367.',
].join('\n');

export function formatIsoToDmy(iso: string): string {
  const trimmed = iso.trim();
  if (!trimmed) return '-';
  const parts = trimmed.split('-');
  if (parts.length !== 3) return trimmed;
  return `${parts[2]}/${parts[1]}/${parts[0]}`;
}

export function calculateQuotationNights(masukIso?: string, keluarIso?: string): number {
  if (!masukIso || !keluarIso) return 0;
  const [y1, m1, d1] = masukIso.split('-').map(Number);
  const [y2, m2, d2] = keluarIso.split('-').map(Number);
  if (!y1 || !y2) return 0;
  const diffMs = new Date(y2, m2 - 1, d2).getTime() - new Date(y1, m1 - 1, d1).getTime();
  return Math.max(0, Math.round(diffMs / (1000 * 60 * 60 * 24)));
}

interface LoadedImageInfo {
  dataUrl: string;
  width: number;
  height: number;
}

function loadHeaderBannerAsDataUrl(src: string): Promise<LoadedImageInfo | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      try {
        const srcW = img.naturalWidth || img.width;
        const srcH = img.naturalHeight || img.height;
        const maxCanvasW = 2200;
        const scale = srcW > maxCanvasW ? maxCanvasW / srcW : 1;
        const w = Math.max(1, Math.round(srcW * scale));
        const h = Math.max(1, Math.round(srcH * scale));
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(null);
          return;
        }
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, w, h);
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = 'high';
        ctx.drawImage(img, 0, 0, w, h);
        resolve({
          dataUrl: canvas.toDataURL('image/jpeg', 0.94),
          width: w,
          height: h,
        });
      } catch {
        resolve(null);
      }
    };
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

function slugifyFilename(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 36);
}

export function buildQuotationFilename(noSebutHarga: string, namaPelanggan: string): string {
  const refSlug = slugifyFilename(noSebutHarga) || 'sebut-harga';
  const nameSlug = slugifyFilename(namaPelanggan) || 'pelanggan';
  return `sebut-harga-${refSlug}-${nameSlug}.pdf`;
}

async function buildQuotationPdfDocument(
  data: QuotationData
): Promise<{ doc: jsPDF; filename: string }> {
  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4',
  });

  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const marginX = 14;
  const contentWidth = pageWidth - marginX * 2;

  // --- 1. Official A4 Quotation Header Banner (Exact Aspect Ratio, Full A4 Content Width) ---
  const headerInfo = await loadHeaderBannerAsDataUrl(QUOTATION_HEADER_IMAGE_PATH);
  let cursorY = 8;

  if (headerInfo && headerInfo.width > 0 && headerInfo.height > 0) {
    const aspectRatio = headerInfo.width / headerInfo.height;
    const maxHeaderH = 95;
    let drawW = contentWidth;
    let drawH = drawW / aspectRatio;
    if (drawH > maxHeaderH) {
      drawH = maxHeaderH;
      drawW = drawH * aspectRatio;
    }
    const drawX = marginX + (contentWidth - drawW) / 2;

    doc.addImage(headerInfo.dataUrl, 'JPEG', drawX, cursorY, drawW, drawH);

    cursorY += drawH + 3.5;
  } else {
    // Fallback solid purple banner if image fails
    doc.setFillColor(107, 33, 168);
    doc.roundedRect(marginX, cursorY, contentWidth, 24, 2.5, 2.5, 'F');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(15);
    doc.setTextColor(255, 255, 255);
    doc.text('SS HOMESTAY & ROOMSTAY', pageWidth / 2, cursorY + 10, { align: 'center' });
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.5);
    doc.setTextColor(243, 232, 255);
    doc.text(`${CONTACT_INFO.address} · Tel: ${CONTACT_INFO.phoneDisplay}`, pageWidth / 2, cursorY + 17, {
      align: 'center',
    });
    cursorY += 28;
  }

  // --- 2. Document Title Strip ---
  doc.setFillColor(250, 245, 255); // purple-50
  doc.setDrawColor(216, 180, 254); // purple-300
  doc.setLineWidth(0.35);
  doc.roundedRect(marginX, cursorY, contentWidth, 9.5, 2, 2, 'FD');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11.5);
  doc.setTextColor(88, 28, 135); // purple-900
  doc.text('SEBUT HARGA RASMI (QUOTATION)', pageWidth / 2, cursorY + 6.3, { align: 'center' });
  cursorY += 13;

  // --- 3. Customer & Quotation Meta Box (2 Columns) ---
  const leftColW = contentWidth * 0.56;
  const rightColW = contentWidth - leftColW - 4;
  const rightColX = marginX + leftColW + 4;

  const nights = calculateQuotationNights(data.tarikhMasukIso, data.tarikhKeluarIso);
  const customerLines: string[] = [];
  if (data.noKadPengenalan?.trim()) {
    customerLines.push(`No. KP: ${data.noKadPengenalan.trim()}`);
  }
  if (data.noTelefonPelanggan?.trim()) {
    customerLines.push(`Tel: ${data.noTelefonPelanggan.trim()}`);
  }
  if (data.emailPelanggan?.trim()) {
    customerLines.push(`E-mel: ${data.emailPelanggan.trim()}`);
  }
  if (data.alamatRasmi?.trim()) {
    const wrappedAddr = doc.splitTextToSize(
      `Alamat Rasmi: ${data.alamatRasmi.trim()}`,
      leftColW - 8
    ) as string[];
    customerLines.push(...wrappedAddr);
  }
  if (data.tarikhMasukIso || data.tarikhKeluarIso) {
    const stayText = `Tarikh Menginap: ${formatIsoToDmy(data.tarikhMasukIso || '')}${
      data.tarikhKeluarIso ? ` - ${formatIsoToDmy(data.tarikhKeluarIso)}` : ''
    }${nights > 0 ? ` (${nights} Malam)` : ''}`;
    customerLines.push(stayText);
  }

  const wrappedName = doc.splitTextToSize(data.namaPelanggan.trim() || '-', leftColW - 8) as string[];
  const leftHeight = 10 + wrappedName.length * 4.2 + customerLines.length * 4.0 + 3.5;
  const rightHeight = 28;
  const metaBoxH = Math.max(leftHeight, rightHeight);

  // Left card: Kepada
  doc.setFillColor(248, 250, 252);
  doc.setDrawColor(203, 213, 225);
  doc.setLineWidth(0.28);
  doc.roundedRect(marginX, cursorY, leftColW, metaBoxH, 2, 2, 'FD');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.5);
  doc.setTextColor(107, 33, 168);
  doc.text('KEPADA:', marginX + 4, cursorY + 5);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.8);
  doc.setTextColor(15, 23, 42);
  doc.text(wrappedName, marginX + 4, cursorY + 10);

  let custY = cursorY + 10 + wrappedName.length * 4.2;
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.2);
  doc.setTextColor(71, 85, 105);
  customerLines.forEach((line) => {
    doc.text(line, marginX + 4, custY);
    custY += 4.0;
  });

  // Right card: Butiran Dokumen
  doc.setFillColor(255, 255, 255);
  doc.setDrawColor(203, 213, 225);
  doc.roundedRect(rightColX, cursorY, rightColW, metaBoxH, 2, 2, 'FD');

  const metaItems: [string, string][] = [
    ['No. Sebut Harga', data.noSebutHarga.trim() || '-'],
    ['Tarikh', formatIsoToDmy(data.tarikhIso)],
    ['Sah Sehingga', data.sahHinggaIso ? formatIsoToDmy(data.sahHinggaIso) : '-'],
    ['Hubungi', CONTACT_INFO.phoneDisplay],
  ];

  let metaY = cursorY + 6;
  metaItems.forEach(([label, val]) => {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.6);
    doc.setTextColor(100, 116, 139);
    doc.text(`${label}:`, rightColX + 4, metaY);

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.3);
    doc.setTextColor(15, 23, 42);
    doc.text(val, rightColX + rightColW - 4, metaY, { align: 'right' });
    metaY += 5.8;
  });

  cursorY += metaBoxH + 4.5;

  // --- 4. Line Items Table ---
  const validItems = data.items.filter((it) => it.butiran.trim().length > 0);
  const subtotal = validItems.reduce((sum, it) => sum + it.kuantiti * it.hargaSeunit, 0);
  const diskaun = Math.max(0, data.diskaun || 0);
  const grandTotal = Math.max(0, Math.round((subtotal - diskaun) * 100) / 100);

  const tableBody = validItems.map((it, idx) => {
    const lineTotal = it.kuantiti * it.hargaSeunit;
    return [
      String(idx + 1),
      it.butiran.trim(),
      `${it.kuantiti} ${it.unit.trim() || 'Unit'}`,
      formatRM(it.hargaSeunit),
      formatRM(lineTotal),
    ];
  });

  autoTable(doc, {
    startY: cursorY,
    margin: { left: marginX, right: marginX },
    head: [['Bil', 'Butiran / Perkhidmatan', 'Kuantiti', 'Harga Seunit', 'Jumlah (RM)']],
    body: tableBody,
    theme: 'grid',
    headStyles: {
      fillColor: [107, 33, 168], // purple-800
      textColor: [255, 255, 255],
      fontStyle: 'bold',
      fontSize: 8.4,
      halign: 'left',
      cellPadding: 2.6,
    },
    bodyStyles: {
      fontSize: 8.6,
      textColor: [15, 23, 42],
      cellPadding: 2.6,
    },
    alternateRowStyles: {
      fillColor: [248, 250, 252],
    },
    columnStyles: {
      0: { cellWidth: 11, halign: 'center' },
      1: { cellWidth: 'auto', halign: 'left' },
      2: { cellWidth: 26, halign: 'center' },
      3: { cellWidth: 32, halign: 'right' },
      4: { cellWidth: 34, halign: 'right', fontStyle: 'bold' },
    },
    styles: {
      lineColor: [203, 213, 225],
      lineWidth: 0.25,
    },
  });

  const lastAutoTable = (doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable;
  cursorY = (lastAutoTable?.finalY ?? cursorY + 28) + 4;

  // --- 5. Totals Block (Right Aligned) ---
  const summaryW = 82;
  const summaryX = pageWidth - marginX - summaryW;

  // Ensure space for totals block before footer
  if (cursorY > pageHeight - 46) {
    doc.addPage();
    cursorY = 18;
  }

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.6);
  doc.setTextColor(71, 85, 105);
  doc.text('Jumlah Kecil:', summaryX + 2, cursorY + 4);
  doc.setFont('helvetica', 'bold');
  doc.setTextColor(15, 23, 42);
  doc.text(formatRM(subtotal), pageWidth - marginX - 2, cursorY + 4, { align: 'right' });
  cursorY += 5.8;

  if (diskaun > 0) {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.6);
    doc.setTextColor(71, 85, 105);
    doc.text('Diskaun:', summaryX + 2, cursorY + 3.8);
    doc.setFont('helvetica', 'bold');
    doc.setTextColor(190, 18, 60); // rose-700
    doc.text(`-${formatRM(diskaun)}`, pageWidth - marginX - 2, cursorY + 3.8, { align: 'right' });
    cursorY += 5.8;
  }

  // Grand Total Highlight Box
  doc.setFillColor(236, 253, 245); // emerald-50
  doc.setDrawColor(5, 150, 105); // emerald-600
  doc.setLineWidth(0.45);
  doc.roundedRect(summaryX, cursorY + 1, summaryW, 12, 2, 2, 'FD');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.4);
  doc.setTextColor(6, 95, 70);
  doc.text('JUMLAH BESAR', summaryX + 4, cursorY + 8.2);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(12.5);
  doc.setTextColor(4, 120, 87);
  doc.text(formatRM(grandTotal), pageWidth - marginX - 4, cursorY + 8.6, { align: 'right' });

  cursorY += 16.5;

  // --- 6. Terms / Notes & Manager Signature Side-by-Side ---
  const termsText = data.catatanTerma?.trim() || '';
  const sigBlockW = 84;
  const sigX = pageWidth - marginX - sigBlockW;
  const termsMaxW = contentWidth - sigBlockW - 8;

  if (cursorY > pageHeight - 52) {
    doc.addPage();
    cursorY = 20;
  }

  const blockStartY = Math.max(cursorY + 1, pageHeight - 56);

  // Left: Catatan & Terma
  if (termsText) {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8);
    doc.setTextColor(107, 33, 168);
    doc.text('CATATAN & TERMA SEBUT HARGA:', marginX, blockStartY);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.5);
    doc.setTextColor(71, 85, 105);
    const wrappedTerms = doc.splitTextToSize(termsText, termsMaxW) as string[];
    doc.text(wrappedTerms, marginX, blockStartY + 4.5);
  }

  // Right: Ruangan Tandatangan Pengurus
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.4);
  doc.setTextColor(71, 85, 105);
  doc.text('Disediakan & Disahkan oleh,', sigX, blockStartY);

  const lineY = blockStartY + 19;

  if (data.signatureDataUrl) {
    try {
      doc.addImage(data.signatureDataUrl, 'PNG', sigX + 2, blockStartY + 2, 54, 15.5);
    } catch {
      // ignore invalid canvas data URL
    }
  }

  doc.setDrawColor(100, 116, 139);
  doc.setLineWidth(0.35);
  doc.line(sigX, lineY, sigX + sigBlockW, lineY);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.2);
  doc.setTextColor(15, 23, 42);
  doc.text(QUOTATION_SIGNATORY_NAME, sigX, lineY + 4.8);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.4);
  doc.setTextColor(71, 85, 105);
  doc.text(QUOTATION_SIGNATORY_ROLE, sigX, lineY + 9.2);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.6);
  doc.setTextColor(100, 116, 139);
  doc.text('SS Homestay & Roomstay, Kota Bharu', sigX, lineY + 13.4);

  // --- 7. Bottom Footer Strip ---
  const totalPages = doc.getNumberOfPages();
  for (let p = 1; p <= totalPages; p += 1) {
    doc.setPage(p);
    doc.setDrawColor(226, 232, 240);
    doc.setLineWidth(0.25);
    doc.line(marginX, pageHeight - 13, pageWidth - marginX, pageHeight - 13);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.5);
    doc.setTextColor(148, 163, 184);
    doc.text(`Ss Homestay & Roomstay · ${CONTACT_INFO.address}`, marginX, pageHeight - 8.5);
    doc.text(
      `No. Sebut Harga: ${data.noSebutHarga.trim() || '-'}`,
      pageWidth - marginX,
      pageHeight - 8.5,
      { align: 'right' }
    );
  }

  const filename = buildQuotationFilename(data.noSebutHarga, data.namaPelanggan);
  return { doc, filename };
}

export async function generateQuotationPdf(data: QuotationData): Promise<void> {
  const { doc, filename } = await buildQuotationPdfDocument(data);
  doc.save(filename);
}

export async function generateQuotationPdfBytes(
  data: QuotationData
): Promise<{ pdfBytes: Uint8Array; filename: string }> {
  const { doc, filename } = await buildQuotationPdfDocument(data);
  const arrayBuffer = doc.output('arraybuffer');
  return {
    pdfBytes: new Uint8Array(arrayBuffer),
    filename,
  };
}
