import { sectionsOf } from '../components/legal/LegalRenderer';
import type { LegalDocument, LegalKind, SignatureRecord } from '../types/api';
import { publicApi } from './api/endpoints';
import { asDayTime } from './format';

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
    .replace(/[—–]/g, '-')
    .replace(/•/g, '*')
    .replace(/[‘’]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/…/g, '...')
    .replace(/[^\x00-\xFF]/g, '?');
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
  company: { legalName: string; rcNumber: string };
}): Promise<void> {
  const { sig, signatureImage, customerName, customerRef, company } = opts;
  const signed = signedVersions(sig.documents);
  const docs: LegalDocument[] = await Promise.all(signed.map((d) => publicApi.legal(d.kind, d.version)));
  const { jsPDF } = await import('jspdf');

  const pdf = new jsPDF({ unit: 'pt', format: 'a4' });
  const margin = 50;
  const width = pdf.internal.pageSize.getWidth() - margin * 2;
  const bottom = pdf.internal.pageSize.getHeight() - 50;
  let y = margin;

  const ensure = (h: number) => {
    if (y + h > bottom) {
      pdf.addPage();
      y = margin;
    }
  };
  const write = (text: string, size = 10, style: 'normal' | 'bold' = 'normal', indent = 0, gap = 4) => {
    pdf.setFont('helvetica', style);
    pdf.setFontSize(size);
    const lines = pdf.splitTextToSize(pdfText(text), width - indent) as string[];
    const lh = size * 1.4;
    for (const line of lines) {
      ensure(lh);
      pdf.text(line, margin + indent, y + size);
      y += lh;
    }
    y += gap;
  };

  // Cover
  write(`${company.legalName} (${company.rcNumber})`, 9, 'normal', 0, 2);
  write('Signed agreements', 18, 'bold', 0, 8);
  write(`Customer: ${customerName}${customerRef ? ` (${customerRef})` : ''}`, 10, 'normal', 0, 2);
  write(`Signed: ${asDayTime(sig.signedAt)}`, 10, 'normal', 0, 2);
  write(`Documents: ${docs.map((d) => `${d.title}, version ${d.version}`).join('; ')}`, 10, 'normal', 0, 14);

  for (const doc of docs) {
    pdf.addPage();
    y = margin;
    write(doc.title, 16, 'bold', 0, 2);
    write(`Version ${doc.version}${doc.effectiveFrom ? ` · in force from ${asDayTime(doc.effectiveFrom)}` : ''}`, 9, 'normal', 0, 10);
    for (const section of sectionsOf(doc)) {
      y += 4;
      write(section.title, 12, 'bold', 0, 4);
      for (const block of section.blocks) {
        switch (block.type) {
          case 'text':
            write(block.text);
            break;
          case 'note':
            if (block.title) write(block.title, 10, 'bold', 12, 0);
            write(block.text, 10, 'normal', 12);
            break;
          case 'list':
            block.items.forEach((item, i) => write(`${block.ordered ? `${i + 1}.` : '*'} ${item}`, 10, 'normal', 12, 2));
            y += 2;
            break;
          case 'definitions':
            block.entries.forEach((e) => write(`${e.term}: ${e.meaning}`, 10, 'normal', 12, 2));
            y += 2;
            break;
          case 'example':
            if (block.title) write(block.title, 10, 'bold', 12, 0);
            block.rows.forEach((r) => write(`${r.label}: ${r.value}`, 10, 'normal', 12, 0));
            y += 4;
            break;
        }
      }
    }
  }

  // Signature page
  pdf.addPage();
  y = margin;
  write('Signature', 16, 'bold', 0, 8);
  write(`I, ${sig.typedName}, have read and accept the documents above.`, 11, 'normal', 0, 10);
  if (signatureImage) {
    try {
      const props = pdf.getImageProperties(signatureImage);
      const w = Math.min(260, props.width);
      const h = (props.height / props.width) * w;
      ensure(h + 10);
      pdf.setDrawColor(200);
      pdf.rect(margin - 4, y - 4, w + 8, h + 8);
      pdf.addImage(signatureImage, 'PNG', margin, y, w, h);
      y += h + 16;
    } catch {
      write('(The signature image could not be added.)', 9);
    }
  }
  write(`Typed name: ${sig.typedName}`, 10, 'normal', 0, 2);
  write(`Signed: ${asDayTime(sig.signedAt)}`, 10, 'normal', 0, 2);
  if (sig.device) write(`Device: ${sig.device}`, 10, 'normal', 0, 2);
  y += 10;
  write('An electronic signature under section 93 of the Evidence Act 2011.', 8);

  const pages = pdf.getNumberOfPages();
  for (let i = 1; i <= pages; i++) {
    pdf.setPage(i);
    pdf.setFont('helvetica', 'normal');
    pdf.setFontSize(8);
    pdf.setTextColor(120);
    pdf.text(pdfText(`${company.legalName} · ${customerName}`), margin, pdf.internal.pageSize.getHeight() - 24);
    pdf.text(`Page ${i} of ${pages}`, pdf.internal.pageSize.getWidth() - margin, pdf.internal.pageSize.getHeight() - 24, { align: 'right' });
    pdf.setTextColor(0);
  }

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
