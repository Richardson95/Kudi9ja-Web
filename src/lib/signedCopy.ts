import { sectionsOf } from '../components/legal/LegalRenderer';
import type { LegalDocument, LegalKind, SignatureRecord } from '../types/api';
import { publicApi } from './api/endpoints';
import { asDay, asDayTime } from './format';

const KINDS: LegalKind[] = ['terms', 'privacy', 'lending'];

/** "lending 1.0, privacy 1.0, terms 1.0" → the documents and versions that were signed. */
export function signedVersions(documents: string): { kind: LegalKind; version: string }[] {
  return documents
    .split(',')
    .map((part) => part.trim().split(/\s+/))
    .filter(([kind, version]) => KINDS.includes(kind as LegalKind) && !!version)
    .map(([kind, version]) => ({ kind: kind as LegalKind, version: version! }));
}

function pdfText(s: string): string {
  return s
    .replace(/\*\*/g, '')
    .replace(/₦/g, 'NGN ')
    .replace(/ \u2014 /g, ', ')
    .replace(/[\u2014\u2013]/g, '-')
    .replace(/•/g, '*')
    .replace(/[‘’]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/…/g, '...')
    .replace(/[^\x00-\xFF]/g, '?');
}

type JsPdf = import('jspdf').jsPDF;
type Company = { legalName: string; rcNumber: string };

/** A small writer over jsPDF: wrapped text that runs onto new pages. */
function writer(pdf: JsPdf) {
  const margin = 50;
  const width = pdf.internal.pageSize.getWidth() - margin * 2;
  const bottom = pdf.internal.pageSize.getHeight() - 50;
  const w = {
    margin,
    y: margin,
    ensure(h: number) {
      if (w.y + h > bottom) {
        pdf.addPage();
        w.y = margin;
      }
    },
    newPage() {
      pdf.addPage();
      w.y = margin;
    },
    write(text: string, size = 10, style: 'normal' | 'bold' = 'normal', indent = 0, gap = 4) {
      pdf.setFont('helvetica', style);
      pdf.setFontSize(size);
      const lines = pdf.splitTextToSize(pdfText(text), width - indent) as string[];
      const lh = size * 1.4;
      for (const line of lines) {
        w.ensure(lh);
        pdf.text(line, margin + indent, w.y + size);
        w.y += lh;
      }
      w.y += gap;
    },
  };
  return w;
}

/** One document's full text, from its title down. */
function writeDocument(w: ReturnType<typeof writer>, doc: LegalDocument) {
  w.write(doc.title, 16, 'bold', 0, 2);
  w.write(`Version ${doc.version}${doc.effectiveFrom ? ` · in force from ${asDay(doc.effectiveFrom)}` : ''}`, 9, 'normal', 0, 10);
  for (const section of sectionsOf(doc)) {
    w.y += 4;
    w.write(section.title, 12, 'bold', 0, 4);
    for (const block of section.blocks) {
      switch (block.type) {
        case 'text':
          w.write(block.text);
          break;
        case 'note':
          if (block.title) w.write(block.title, 10, 'bold', 12, 0);
          w.write(block.text, 10, 'normal', 12);
          break;
        case 'list':
          block.items.forEach((item, i) => w.write(`${block.ordered ? `${i + 1}.` : '*'} ${item}`, 10, 'normal', 12, 2));
          w.y += 2;
          break;
        case 'definitions':
          block.entries.forEach((e) => w.write(`${e.term}: ${e.meaning}`, 10, 'normal', 12, 2));
          w.y += 2;
          break;
        case 'example':
          if (block.title) w.write(block.title, 10, 'bold', 12, 0);
          block.rows.forEach((r) => w.write(`${r.label}: ${r.value}`, 10, 'normal', 12, 0));
          w.y += 4;
          break;
      }
    }
  }
}

function footers(pdf: JsPdf, left: string) {
  const pages = pdf.getNumberOfPages();
  const h = pdf.internal.pageSize.getHeight();
  const wd = pdf.internal.pageSize.getWidth();
  for (let i = 1; i <= pages; i++) {
    pdf.setPage(i);
    pdf.setFont('helvetica', 'normal');
    pdf.setFontSize(8);
    pdf.setTextColor(120);
    pdf.text(pdfText(left), 50, h - 24);
    pdf.text(`Page ${i} of ${pages}`, wd - 50, h - 24, { align: 'right' });
    pdf.setTextColor(0);
  }
}

/** One legal document (Terms, Privacy Policy or Lending Agreement) as a PDF. */
export async function downloadLegalPdf(doc: LegalDocument, company: Company): Promise<void> {
  const { jsPDF } = await import('jspdf');
  const pdf = new jsPDF({ unit: 'pt', format: 'a4' });
  const w = writer(pdf);
  w.write(`${company.legalName} (${company.rcNumber})`, 9, 'normal', 0, 8);
  writeDocument(w, doc);
  footers(pdf, `${company.legalName} · ${doc.title} · version ${doc.version}`);
  pdf.save(`kudi9ja-${doc.kind}-v${doc.version}.pdf`);
}

/**
 * The signed copy as a PDF: the full text of every document at the version
 * the customer signed, then the signature page (typed name, drawn signature,
 * when and from what device). The same file for the customer and the team.
 *
 * `signatureImage` is a data URL of the drawn signature.
 */
export async function downloadSignedCopy(opts: {
  sig: SignatureRecord;
  signatureImage?: string;
  customerName: string;
  customerRef?: string;
  email?: string;
  company: Company;
}): Promise<void> {
  const { sig, signatureImage, customerName, customerRef, email, company } = opts;
  const signed = signedVersions(sig.documents);
  const docs: LegalDocument[] = await Promise.all(signed.map((d) => publicApi.legal(d.kind, d.version)));
  const { jsPDF } = await import('jspdf');
  const pdf = new jsPDF({ unit: 'pt', format: 'a4' });
  const w = writer(pdf);

  // Cover
  w.write(`${company.legalName} (${company.rcNumber})`, 9, 'normal', 0, 2);
  w.write('Signed agreements', 18, 'bold', 0, 8);
  w.write(`Customer: ${customerName}${customerRef ? ` (${customerRef})` : ''}`, 10, 'normal', 0, 2);
  if (email) w.write(`Email: ${email}`, 10, 'normal', 0, 2);
  w.write(`Signed: ${asDayTime(sig.signedAt)}`, 10, 'normal', 0, 2);
  w.write(`Documents: ${docs.map((d) => `${d.title}, version ${d.version}`).join('; ')}`, 10, 'normal', 0, 14);

  for (const doc of docs) {
    w.newPage();
    writeDocument(w, doc);
  }

  // Signature page
  w.newPage();
  w.write('Signature', 16, 'bold', 0, 8);
  w.write(`I, ${sig.typedName}, have read and accept the documents above.`, 11, 'normal', 0, 10);
  if (signatureImage) {
    try {
      const props = pdf.getImageProperties(signatureImage);
      const iw = Math.min(260, props.width);
      const ih = (props.height / props.width) * iw;
      w.ensure(ih + 10);
      pdf.setDrawColor(200);
      pdf.rect(w.margin - 4, w.y - 4, iw + 8, ih + 8);
      pdf.addImage(signatureImage, w.margin, w.y, iw, ih);
      w.y += ih + 16;
    } catch {
      w.write('(The signature image could not be added.)', 9);
    }
  }
  w.write(`Typed name: ${sig.typedName}`, 10, 'normal', 0, 2);
  w.write(`Signed: ${asDayTime(sig.signedAt)}`, 10, 'normal', 0, 2);
  if (sig.device) w.write(`Device: ${sig.device}`, 10, 'normal', 0, 2);
  w.y += 10;
  w.write('An electronic signature under section 93 of the Evidence Act 2011.', 8);

  footers(pdf, `${company.legalName} · ${customerName}`);
  pdf.save(`kudi9ja-signed-agreements-${(customerRef ?? 'copy').replace(/[^\w-]+/g, '')}-${sig.signedAt.slice(0, 10)}.pdf`);
}

/** A protected image (the panel's signature link) as a data URL, for putting in the PDF. */
export async function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}
