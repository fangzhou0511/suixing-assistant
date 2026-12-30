// Self-contained two-page test document. Every byte and offset is produced locally.
export function fixturePDF(){
  const content=page=>{
    const data='BT /F1 24 Tf 24 258 Td (Mobile preview '+page+' / 2) Tj ET\n';
    return `<< /Length ${data.length} >>\nstream\n${data}endstream`;
  };
  const leaf=n=>`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 320 480] /Resources << /Font << /F1 3 0 R >> >> /Contents ${n} 0 R >>`;
  const objects=['<< /Type /Catalog /Pages 2 0 R >>','<< /Type /Pages /Kids [4 0 R 5 0 R] /Count 2 >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',leaf(6),leaf(7),content(1),content(2)];
  let pdf='%PDF-1.4\n',xref='xref\n0 8\n0000000000 65535 f \n';
  for(let i=0;i<objects.length;i++){
    xref+=String(pdf.length).padStart(10,'0')+' 00000 n \n';
    pdf+=`${i+1} 0 obj\n${objects[i]}\nendobj\n`;
  }
  return Buffer.from(pdf+xref+'trailer\n<< /Size 8 /Root 1 0 R >>\nstartxref\n'+pdf.length+'\n%%EOF\n','ascii');
}
