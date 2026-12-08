// The printable report (A4, Courier-style text, automatic page breaks), written with pdfkit so ANY text prints correctly:
//   - names and notes in Hindi, Telugu or Tamil are drawn with embedded Noto fonts (pdfkit shapes the joined letters),
//   - the rupee sign, degrees, accents and other symbols come from Noto Sans,
//   - plain English / numbers keep the monospaced Courier look, so the report's columns still line up.
// A character none of those fonts has is drawn as a small box by the font itself (never silently turned into "?").
const PDFDocument = require('pdfkit');
const path = require('node:path');

const font = (pkg, file) => path.join(path.dirname(require.resolve(`${pkg}/package.json`)), 'files', file);
// Script ranges -> the font that has those letters. Checked in order; anything else outside plain ASCII falls to Noto Sans.
const FACES = {
  deva: font('@fontsource/noto-sans-devanagari', 'noto-sans-devanagari-devanagari-400-normal.woff'),
  telu: font('@fontsource/noto-sans-telugu', 'noto-sans-telugu-telugu-400-normal.woff'),
  taml: font('@fontsource/noto-sans-tamil', 'noto-sans-tamil-tamil-400-normal.woff'),
  latin: font('@fontsource/noto-sans', 'noto-sans-latin-400-normal.woff'),
  latinExt: font('@fontsource/noto-sans', 'noto-sans-latin-ext-400-normal.woff'),
};
let fk = null;
/** Does this font file have a glyph for the character? (asked of the font itself, so no range table can be wrong) */
const has = (key, c) => { try { fk ||= {}; fk[key] ||= require('fontkit').openSync(FACES[key]); return fk[key].hasGlyphForCodePoint(c); } catch { return false; } };
const scriptOf = (ch) => {
  const c = ch.codePointAt(0);
  if (c >= 0x20 && c <= 0x7e) return 'courier';                       // plain ASCII: the monospaced look
  if ((c >= 0x0900 && c <= 0x097f) || (c >= 0xa8e0 && c <= 0xa8ff)) return 'deva';
  if (c >= 0x0c00 && c <= 0x0c7f) return 'telu';
  if (c >= 0x0b80 && c <= 0x0bff) return 'taml';
  if (c === 0x200c || c === 0x200d) return 'same';                    // joiners belong to the letters around them
  if (has('latin', c)) return 'latin';                                // accents, quotes, dashes, degree
  if (has('latinExt', c)) return 'latinExt';                          // more accents, the rupee sign, other currency
  return 'latin';                                                     // no font has it: the font draws its "missing" box, never a silent "?"
};
/** Splits a line into runs that each use one face. */
function runsOf(text) {
  const runs = [];
  for (const ch of String(text).replace(/[\u0000-\u001f]/g, ' ')) {
    let s = scriptOf(ch);
    const last = runs[runs.length - 1];
    if (s === 'same') s = last ? last.face : 'courier';
    if (last && last.face === s) last.text += ch; else runs.push({ face: s, text: ch });
  }
  return runs;
}

/** lines: strings or { text, bold }. Returns a Promise of the PDF as a Buffer. */
function buildPdf(lines, { title = 'Report', fontSize = 9, margin = 40 } = {}) {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: 'A4', margins: { top: margin, bottom: margin, left: margin, right: margin }, bufferPages: true, info: { Title: title, Producer: 'FlexFit' } });
    const chunks = [];
    doc.on('data', (c) => chunks.push(c)); doc.on('end', () => resolve(Buffer.concat(chunks))); doc.on('error', reject);
    for (const [k, f] of Object.entries(FACES)) doc.registerFont(k, f);
    const lead = fontSize + 3.5;
    const bottom = doc.page.height - margin;
    const items = lines.length ? lines : [''];
    let y = margin;
    for (const line of items) {
      const bold = typeof line === 'object' && line.bold;
      const text = typeof line === 'object' ? line.text : line;
      if (y + lead > bottom) { doc.addPage(); y = margin; }
      const runs = runsOf(text);
      let x = margin;
      for (const r of runs) {
        doc.font(r.face === 'courier' ? (bold ? 'Courier-Bold' : 'Courier') : r.face).fontSize(fontSize);
        const w = doc.widthOfString(r.text, { lineBreak: false });
        doc.text(r.text, x, y + fontSize, { lineBreak: false, baseline: 'alphabetic' });   // one shared baseline, so runs in different fonts line up
        x += w;
      }
      y += lead;
    }
    const range = doc.bufferedPageRange();
    for (let i = 0; i < range.count; i += 1) {
      doc.switchToPage(range.start + i);
      doc.font('Courier').fontSize(7).text(`${title}  -  page ${i + 1} of ${range.count}`.replace(/[^\x20-\x7e]/g, ' '), margin, 22, { lineBreak: false });
    }
    doc.end();
  });
}

module.exports = { buildPdf, runsOf };
