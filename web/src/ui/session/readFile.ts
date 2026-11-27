// Turns a dropped or chosen file into text, in the browser, with no AI (docs/SPEC.md step 1).

/** The file was not a .txt or text-based .pdf, or held no text; the message is for the person. */
export class FileReadError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'FileReadError';
  }
}

const isPdf = (f: File) => f.type === 'application/pdf' || /\.pdf$/i.test(f.name);
const isTxt = (f: File) => f.type === 'text/plain' || /\.txt$/i.test(f.name);

/** Reads a .txt file, or extracts the text layer of a .pdf with pdf.js. Scanned PDFs are refused. */
export async function readContractFile(file: File): Promise<string> {
  if (isTxt(file)) return file.text();
  if (!isPdf(file))
    throw new FileReadError(
      'Airlock reads .txt and .pdf files. Try one of those, or paste the text.',
    );
  const pdfjs = await import('pdfjs-dist');
  const worker = await import('pdfjs-dist/build/pdf.worker.min.mjs?url');
  pdfjs.GlobalWorkerOptions.workerSrc = worker.default;
  const task = pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()) });
  const doc = await task.promise;
  const pages: string[] = [];
  for (let n = 1; n <= doc.numPages; n++) {
    const content = await (await doc.getPage(n)).getTextContent();
    let line = '';
    const lines: string[] = [];
    for (const item of content.items) {
      if (!('str' in item)) continue;
      line += item.str;
      if (item.hasEOL) {
        lines.push(line);
        line = '';
      }
    }
    if (line) lines.push(line);
    pages.push(lines.join('\n'));
  }
  await task.destroy();
  const text = pages.join('\n\n').trim();
  if (text === '')
    throw new FileReadError(
      'This PDF has no text layer; it may be a scan. Airlock reads text-based PDFs only. Try pasting the text.',
    );
  return text;
}
