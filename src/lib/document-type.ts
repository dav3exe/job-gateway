/** A document the profile keeps, told apart by its first bytes, never by its name or what was claimed. */
export interface DocumentType {
  ext: 'pdf' | 'docx';
  mime: string;
}

const PDF: DocumentType = { ext: 'pdf', mime: 'application/pdf' };
const DOCX: DocumentType = { ext: 'docx', mime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' };

/** PDF, or a Word file (a zip that holds word/document.xml, whose name is stored as plain text). Null for anything else. */
export function sniffDocument(data: Buffer): DocumentType | null {
  if (data.subarray(0, 5).toString('latin1') === '%PDF-') return PDF;
  if (data.subarray(0, 4).equals(Buffer.from([0x50, 0x4b, 0x03, 0x04])) && data.includes('word/document.xml')) return DOCX;
  return null;
}

/**
 * The owner's file name made safe to write on any computer and to show an employer: no folders, control characters or
 * characters Windows refuses, a sensible length, and the ending of what the file really is.
 */
export function safeDocumentName(name: string, { ext }: DocumentType): string {
  const last = name.split(/[\\/]/).pop() ?? '';
  const base = last
    .replace(/\.(?:pdf|docx?)$/i, '')
    .replace(/[\p{Cc}\p{Cf}<>:"|?*]/gu, '')
    .replace(/\s+/g, ' ')
    .replace(/^[. ]+|[. ]+$/g, '')
    .slice(0, 120)
    .trim();
  // Names Windows keeps for devices.
  const safe = !base || /^(?:con|prn|aux|nul|com\d|lpt\d)$/i.test(base) ? 'Document' : base;
  return `${safe}.${ext}`;
}
