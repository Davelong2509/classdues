'use client';

import { useState } from 'react';
import { Button } from './ui/button';

export type ReportRow = Record<string,string|number>;

export async function workbookRows(file:File):Promise<string[][]> {
  const { Workbook } = await import('exceljs');
  const workbook = new Workbook();
  if (file.name.toLowerCase().endsWith('.csv')) {
    const csv = await file.text();
    const rows:string[][] = [];
    let cells:string[] = [];
    let value = '';
    let quoted = false;
    for (let index=0;index<csv.length;index++) {
      const char = csv[index];
      if (char==='"' && quoted && csv[index+1]==='"') { value += '"'; index++; }
      else if (char==='"') quoted = !quoted;
      else if (!quoted && char===',') { cells.push(value); value=''; }
      else if (!quoted && char==='\n') { rows.push([...cells,value.replace(/\r$/,'')]); cells=[]; value=''; }
      else value += char;
    }
    if (quoted) throw new Error('CSV contains an unclosed quote.');
    if (cells.length || value) rows.push([...cells,value.replace(/\r$/,'')]);
    return rows;
  }
  await workbook.xlsx.load(await file.arrayBuffer());
  const rows:string[][] = [];
  workbook.worksheets[0]?.eachRow(row=>rows.push(Array.from({length:Math.min(32,row.cellCount)},(_,index)=>row.getCell(index+1).text)));
  return rows;
}

export function ExportButtons({title,rows,summary=[]}:{title:string;rows:ReportRow[];summary?:ReportRow[]}) {
  const [error,setError] = useState('');
  const [busy,setBusy] = useState(false);
  async function download(kind:'xlsx'|'pdf') {
    setBusy(true);
    setError('');
    const filename = title.toLowerCase().replace(/[^a-z0-9]+/g,'-');
    try {
      if (kind==='xlsx') {
        const { Workbook } = await import('exceljs');
        const workbook = new Workbook();
        const sheet = workbook.addWorksheet('Records');
        const headers = Object.keys(rows[0] || {});
        sheet.columns = headers.map(header=>({header,key:header,width:24}));
        sheet.getRow(1).font = {bold:true};
        sheet.addRows(rows);
        if (summary.length) {
          const totals = workbook.addWorksheet('Summary');
          totals.columns = Object.keys(summary[0]).map(header=>({header,key:header,width:30}));
          totals.addRows(summary);
        }
        const buffer = await workbook.xlsx.writeBuffer();
        const url = URL.createObjectURL(new Blob([new Uint8Array(buffer)],{type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'}));
        const link = document.createElement('a');
        link.href=url;
        link.download=`${filename}.xlsx`;
        link.click();
        setTimeout(()=>URL.revokeObjectURL(url),1000);
      } else {
        const { jsPDF } = await import('jspdf');
        const pdf = new jsPDF({format:'a4'});
        pdf.setFontSize(19);
        pdf.text(title,15,19);
        pdf.setFontSize(10);
        let y = 32;
        for (const row of [...summary,...rows]) {
          const line = Object.entries(row).map(([label,value])=>`${label}: ${value}`).join('   |   ').replaceAll('₦','NGN ');
          const lines:string[] = pdf.splitTextToSize(line,180);
          for (const part of lines) {
            if (y>278) { pdf.addPage(); y=18; }
            pdf.text(part,15,y);
            y+=5;
          }
          y+=3;
        }
        pdf.save(`${filename}.pdf`);
      }
    } catch { setError('The export could not be generated.'); }
    finally {setBusy(false);}
  }
  return <div className="flex flex-wrap items-center gap-2">
    <Button variant="outline" disabled={busy || (!rows.length&&!summary.length)} onClick={()=>void download('xlsx')}>Excel</Button>
    <Button variant="outline" disabled={busy || (!rows.length&&!summary.length)} onClick={()=>void download('pdf')}>PDF</Button>
    {error && <p role="alert" className="text-sm text-red-800">{error}</p>}
  </div>;
}
