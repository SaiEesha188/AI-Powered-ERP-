// PDF rendering for documents families keep: report cards and fee receipts. Built with pdfkit's
// standard fonts, so amounts print as "Rs" rather than the rupee sign.
import { StreamableFile } from '@nestjs/common';
import type { Response } from 'express';
import PDFDocument from 'pdfkit';

const NAVY = '#1e3a5f';
const TEAL = '#0f8b80';
const GREY = '#6b7280';
const LINE = '#e5e7eb';

export function sendPdf(res: Response, filename: string, buffer: Buffer, inline = true) {
  res.setHeader('content-type', 'application/pdf');
  res.setHeader('content-disposition', `${inline ? 'inline' : 'attachment'}; filename="${filename}"`);
  return new StreamableFile(buffer);
}

function render(build: (doc: PDFKit.PDFDocument) => void): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: 'A4', margin: 48, info: { Creator: 'School ERP' } });
    const chunks: Buffer[] = [];
    doc.on('data', (c: Buffer) => chunks.push(c));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
    build(doc);
    doc.end();
  });
}

const rupees = (n: number) => `Rs ${n.toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;
const longDate = (d: string) => new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${d}T00:00:00Z`));

function header(doc: PDFKit.PDFDocument, institute: string, title: string, subtitle: string) {
  doc.rect(0, 0, doc.page.width, 110).fill(NAVY);
  doc.fillColor('#ffffff').font('Helvetica-Bold').fontSize(20).text(institute, 48, 34);
  doc.font('Helvetica').fontSize(11).fillColor('#d6e2f0').text(title, 48, 62).text(subtitle, 48, 78);
  doc.fillColor('#111827');
  doc.y = 130;
}

export interface ReportCardPdfInput {
  instituteName: string;
  examName: string;
  startDate: string;
  endDate: string;
  studentName: string;
  admissionNo: string;
  data: {
    subjects: { subject: string; maxMarks: number; marks: number | null; absent: boolean; percent: number | null; grade: string | null; classAverage: number | null }[];
    totalMarks: number;
    totalMax: number;
    percent: number | null;
    grade: string | null;
    passed: boolean;
    rank: number | null;
    sectionSize: number;
    attendancePercent: number | null;
    sectionName: string;
    className: string;
    rollNo: number | null;
  };
  remarks: string | null;
  publishedAt: Date | string | null;
}

export function reportCardPdf(card: ReportCardPdfInput) {
  return render((doc) => {
    const d = card.data;
    header(doc, card.instituteName, 'Report card', `${card.examName} · ${longDate(card.startDate)} to ${longDate(card.endDate)}`);

    doc.font('Helvetica-Bold').fontSize(16).text(card.studentName);
    doc.font('Helvetica').fontSize(10).fillColor(GREY).text(`${d.className} · Section ${d.sectionName}${d.rollNo ? ` · Roll ${d.rollNo}` : ''} · Admission no. ${card.admissionNo}`);
    doc.moveDown(1);

    // Summary tiles
    const tiles = [
      ['Overall', d.percent === null ? '—' : `${d.percent}%`],
      ['Grade', d.grade ?? '—'],
      ['Rank', d.rank ? `${d.rank} of ${d.sectionSize}` : '—'],
      ['Attendance', d.attendancePercent === null ? '—' : `${d.attendancePercent}%`],
      ['Result', d.passed ? 'Passed' : 'Needs improvement'],
    ];
    const top = doc.y;
    const w = (doc.page.width - 96 - 8 * (tiles.length - 1)) / tiles.length;
    tiles.forEach(([label, value], i) => {
      const x = 48 + i * (w + 8);
      doc.roundedRect(x, top, w, 46, 6).fill('#f3f6fa');
      doc.fillColor(GREY).font('Helvetica').fontSize(8).text(label!.toUpperCase(), x + 8, top + 8, { width: w - 16 });
      doc.fillColor(i === 4 ? (d.passed ? TEAL : '#b45309') : NAVY).font('Helvetica-Bold').fontSize(13).text(value!, x + 8, top + 21, { width: w - 16 });
    });
    doc.fillColor('#111827');
    doc.y = top + 64;

    // Subject table
    const cols = [
      { label: 'Subject', width: 190, align: 'left' as const },
      { label: 'Marks', width: 90, align: 'right' as const },
      { label: '%', width: 60, align: 'right' as const },
      { label: 'Grade', width: 60, align: 'right' as const },
      { label: 'Class average', width: 99, align: 'right' as const },
    ];
    const rowAt = (y: number, cells: string[], bold = false, color = '#111827') => {
      let x = 48;
      doc.font(bold ? 'Helvetica-Bold' : 'Helvetica').fontSize(10).fillColor(color);
      cols.forEach((c, i) => {
        doc.text(cells[i] ?? '', x + 4, y, { width: c.width - 8, align: c.align });
        x += c.width;
      });
    };
    let y = doc.y;
    doc.rect(48, y - 4, doc.page.width - 96, 20).fill('#eef2f7');
    rowAt(y, cols.map((c) => c.label.toUpperCase()), true, GREY);
    y += 22;
    for (const s of d.subjects) {
      rowAt(y, [s.subject, s.absent ? 'Absent' : `${s.marks ?? '—'} / ${s.maxMarks}`, s.percent === null ? '—' : `${s.percent}%`, s.grade ?? '—', s.classAverage === null ? '—' : `${s.classAverage}%`]);
      y += 18;
      doc.moveTo(48, y - 3).lineTo(doc.page.width - 48, y - 3).strokeColor(LINE).lineWidth(0.5).stroke();
    }
    rowAt(y + 2, ['Total', `${d.totalMarks} / ${d.totalMax}`, d.percent === null ? '—' : `${d.percent}%`, d.grade ?? '—', ''], true);
    doc.y = y + 30;

    doc.moveDown(0.5);
    doc.font('Helvetica-Bold').fontSize(9).fillColor(GREY).text("CLASS TEACHER'S REMARKS", 48, doc.y, { width: doc.page.width - 96 });
    doc.font('Helvetica').fontSize(11).fillColor('#111827').text(card.remarks ?? '—', 48, doc.y + 2, { width: doc.page.width - 96 });

    doc.moveDown(3);
    const sigY = doc.y;
    ['Class teacher', 'Principal', 'Parent'].forEach((who, i) => {
      const x = 48 + i * 170;
      doc.moveTo(x, sigY).lineTo(x + 140, sigY).strokeColor('#9ca3af').lineWidth(0.5).stroke();
      doc.font('Helvetica').fontSize(9).fillColor(GREY).text(who, x, sigY + 4, { width: 140 });
    });

    doc.fontSize(8).fillColor(GREY).text(card.publishedAt ? `Published ${longDate(new Date(card.publishedAt).toISOString().slice(0, 10))}` : 'Draft', 48, doc.page.height - 60, { align: 'left' });
  });
}

export interface ReceiptPdfInput {
  instituteName: string;
  receiptNo: string;
  amount: number;
  method: string;
  reference: string | null;
  paidOn: string;
  note: string | null;
  receivedBy: string | null;
  invoiceNumber: string;
  invoiceTitle: string;
  invoiceTotal: number;
  invoicePaid: number;
  balance: number;
  lines: { headName: string; label: string; amount: number; concession: number; net: number }[];
  studentName: string;
  admissionNo: string;
  className: string | null;
  sectionName: string | null;
  yearName: string;
}

const METHOD: Record<string, string> = { cash: 'Cash', upi: 'UPI', card: 'Card', cheque: 'Cheque', bank_transfer: 'Bank transfer', online: 'Online' };

export function receiptPdf(r: ReceiptPdfInput) {
  return render((doc) => {
    header(doc, r.instituteName, 'Fee receipt', `${r.receiptNo} · ${longDate(r.paidOn)}`);
    const rows: [string, string][] = [
      ['Received from', r.method === 'online' && r.receivedBy ? `${r.receivedBy} (parent)` : `Parent of ${r.studentName}`],
      ['Student', `${r.studentName} · Admission no. ${r.admissionNo}`],
      ['Class', r.className ? `${r.className} · ${r.sectionName}` : '—'],
      ['Academic year', r.yearName],
      ['Towards', `${r.invoiceTitle} (${r.invoiceNumber})`],
      ['Mode', `${METHOD[r.method] ?? r.method}${r.reference ? ` · ${r.reference}` : ''}`],
      ['Received by', r.method === 'online' ? 'Online payment gateway' : (r.receivedBy ?? '—')],
    ];
    for (const [label, value] of rows) {
      const y = doc.y;
      doc.font('Helvetica').fontSize(9).fillColor(GREY).text(label.toUpperCase(), 48, y, { width: 130 });
      doc.font('Helvetica').fontSize(11).fillColor('#111827').text(value, 180, y - 1, { width: doc.page.width - 228 });
      doc.y = y + 20;
    }
    doc.moveDown(0.5);
    const top = doc.y;
    doc.roundedRect(48, top, doc.page.width - 96, 64, 8).fill('#e8f3f1');
    doc.fillColor(TEAL).font('Helvetica').fontSize(8).text('AMOUNT RECEIVED', 64, top + 12);
    doc.font('Helvetica-Bold').fontSize(22).text(rupees(r.amount), 64, top + 26);
    doc.fillColor(GREY).font('Helvetica').fontSize(9).text(`Invoice total ${rupees(r.invoiceTotal)} · paid so far ${rupees(r.invoicePaid)} · balance ${rupees(r.balance)}`, 260, top + 36, { width: doc.page.width - 96 - 220, align: 'right' });
    doc.y = top + 84;
    if (r.lines.length) {
      doc.fillColor(GREY).font('Helvetica-Bold').fontSize(9).text('INVOICE LINES');
      for (const l of r.lines) {
        const y = doc.y + 4;
        doc.font('Helvetica').fontSize(10).fillColor('#111827').text(`${l.headName} · ${l.label}`, 48, y, { width: 300 });
        doc.text(l.concession ? `${rupees(l.amount)} − ${rupees(l.concession)} = ${rupees(l.net)}` : rupees(l.net), 348, y, { width: doc.page.width - 396, align: 'right' });
        doc.y = y + 16;
      }
    }
    if (r.note) {
      doc.moveDown(0.5);
      doc.fontSize(9).fillColor(GREY).text(r.note);
    }
    doc.fontSize(8).fillColor(GREY).text('Computer-generated receipt; no signature needed.', 48, doc.page.height - 60);
  });
}
