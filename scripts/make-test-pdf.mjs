                                                                         
                                                                              
                                                                                     
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

function buildPdf() {
  const objects = [];
                                                            
  objects[1] = '<< /Type /Catalog /Pages 2 0 R >>';
  objects[2] = '<< /Type /Pages /Kids [3 0 R 5 0 R] /Count 2 >>';
  objects[3] = '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 300] /Contents 4 0 R /Resources << /Font << /F1 7 0 R >> >> >>';
  const c1 = 'BT /F1 36 Tf 60 150 Td (PAGE ONE) Tj ET';
  objects[4] = `<< /Length ${c1.length} >>\nstream\n${c1}\nendstream`;
  objects[5] = '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 300] /Contents 6 0 R /Resources << /Font << /F1 7 0 R >> >> >>';
  const c2 = 'BT /F1 36 Tf 60 150 Td (PAGE TWO) Tj ET';
  objects[6] = `<< /Length ${c2.length} >>\nstream\n${c2}\nendstream`;
  objects[7] = '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>';

  let body = '%PDF-1.4\n';
  const offsets = [];
  for (let i = 1; i <= 7; i++) {
    offsets[i] = body.length;
    body += `${i} 0 obj\n${objects[i]}\nendobj\n`;
  }
  const xrefStart = body.length;
  let xref = 'xref\n0 8\n0000000000 65535 f \n';
  for (let i = 1; i <= 7; i++) {
    xref += String(offsets[i]).padStart(10, '0') + ' 00000 n \n';
  }
  const trailer = `trailer\n<< /Size 8 /Root 1 0 R >>\nstartxref\n${xrefStart}\n%%EOF\n`;
  return body + xref + trailer;
}

const out = path.join(os.tmpdir(), 'apex-pdftest.pdf');
fs.writeFileSync(out, buildPdf(), 'latin1');
console.log(out);
