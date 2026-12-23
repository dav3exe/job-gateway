import { describe, expect, it } from 'vitest';
import { safeDocumentName, sniffDocument } from '../../src/lib/document-type.js';

const PDF = Buffer.from('%PDF-1.7 made up');
const DOCX = Buffer.concat([Buffer.from([0x50, 0x4b, 0x03, 0x04]), Buffer.from('....word/document.xml....')]);

describe('sniffDocument', () => {
  it('knows a PDF and a Word file by their bytes', () => {
    expect(sniffDocument(PDF)?.ext).toBe('pdf');
    expect(sniffDocument(DOCX)?.ext).toBe('docx');
  });

  it('refuses anything else, whatever it is called', () => {
    for (const bytes of [Buffer.from('hello'), Buffer.alloc(0), Buffer.from([0x50, 0x4b, 0x03, 0x04, 1, 2]), Buffer.from('MZ program'), Buffer.from('<html>%PDF-</html>')]) {
      expect(sniffDocument(bytes)).toBeNull();
    }
  });
});

describe('safeDocumentName', () => {
  const pdf = { ext: 'pdf', mime: 'application/pdf' } as const;

  it('keeps an ordinary name, with the ending of what the file is', () => {
    expect(safeDocumentName('Sam Rivera CV 2026.pdf', pdf)).toBe('Sam Rivera CV 2026.pdf');
    expect(safeDocumentName('Résumé, long.docx', pdf)).toBe('Résumé, long.pdf');
    expect(safeDocumentName('cv.PDF', pdf)).toBe('cv.pdf');
  });

  it('never keeps a folder, a name Windows refuses, or nothing at all', () => {
    expect(safeDocumentName('../../etc/passwd', pdf)).toBe('passwd.pdf');
    expect(safeDocumentName('..\\..\\Sam: "Rivera"?.pdf', pdf)).toBe('Sam Rivera.pdf');
    for (const name of ['..', '.pdf', '   ', 'CON', 'nul.pdf', '\u202e']) expect(safeDocumentName(name, pdf), name).toBe('Document.pdf');
    expect(safeDocumentName('x'.repeat(400), pdf).length).toBeLessThan(130);
  });
});
