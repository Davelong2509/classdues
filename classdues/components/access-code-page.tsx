'use client';

import { useEffect,useState } from 'react';
import { ArrowLeft,CheckCircle2,ClipboardCopy,LockKeyhole,ShieldCheck } from 'lucide-react';
import { ACCESS_CODE_SESSION_KEY, type GeneratedAccessCode, type GeneratedAccessCodePayload } from '@/lib/access-code';
import { Button } from './ui/button';
import { Brand } from './brand';

function isGeneratedAccessCode(value:unknown): value is GeneratedAccessCode {
  if (!value || typeof value!=='object') return false;
  const item = value as Partial<GeneratedAccessCode>;
  return typeof item.code==='string' && /^[A-F0-9]{24}$/i.test(item.code) &&
    typeof item.studentName==='string' && typeof item.matric==='string' && typeof item.action==='string';
}

function readPayload(raw:string):GeneratedAccessCodePayload|null {
  try {
    const value:unknown = JSON.parse(raw);
    // Accept the original single-record format as well as the current multi-record format.
    if (isGeneratedAccessCode(value)) return {codes:[value]};
    if (Array.isArray(value)) {
      const codes = value.filter(isGeneratedAccessCode);
      return codes.length ? {codes} : null;
    }
    if (value && typeof value==='object' && 'codes' in value && Array.isArray((value as {codes:unknown}).codes)) {
      const candidate = value as {codes:unknown[];summary?:{imported?:number;failed?:number}};
      const codes = candidate.codes.filter(isGeneratedAccessCode);
      if (!codes.length) return null;
      const summary = candidate.summary && typeof candidate.summary==='object' ? {
        imported:Number(candidate.summary.imported || codes.length),
        failed:Number(candidate.summary.failed || 0),
      } : undefined;
      return {codes,summary};
    }
  } catch {
    return null;
  }
  return null;
}

export function AccessCodePage() {
  const [payload,setPayload] = useState<GeneratedAccessCodePayload|null>(null);
  const [ready,setReady] = useState(false);
  const [copied,setCopied] = useState<string|null>(null);
  const [copyError,setCopyError] = useState('');

  useEffect(()=>{
    try {
      const raw = window.sessionStorage.getItem(ACCESS_CODE_SESSION_KEY);
      if (raw) setPayload(readPayload(raw));
    } catch {
      setPayload(null);
    } finally {
      setReady(true);
    }
  },[]);

  async function copyText(text:string,key:string) {
    setCopyError('');
    try {
      await navigator.clipboard.writeText(text);
      setCopied(key);
    } catch {
      setCopyError('Automatic copying was blocked. Select the visible code and copy it manually.');
    }
  }

  function returnToStudents() {
    try { window.sessionStorage.removeItem(ACCESS_CODE_SESSION_KEY); } catch { /* Continue to the admin dashboard. */ }
    window.location.assign('/admin?tab=Students');
  }

  const records = payload?.codes || [];
  const bulkText = records.map(item=>`${item.studentName}\t${item.matric}\t${item.code}`).join('\n');

  return <main className="min-h-screen px-4 py-8 sm:px-6 sm:py-12">
    <div className="mx-auto max-w-3xl">
      <header className="mb-8 flex items-center justify-between gap-4 rounded-2xl border border-slate-200 bg-white px-5 py-4 shadow-sm">
        <Brand/>
        <span className="flex items-center gap-2 text-xs font-semibold text-slate-500"><LockKeyhole size={15}/> Administrator area</span>
      </header>

      {!ready ? <section className="panel text-center"><p className="muted">Loading generated access code…</p></section> : records.length ?
        <section className="panel grid gap-6">
          <div className="flex items-start gap-3">
            <span className="rounded-full bg-green-100 p-3 text-green-800"><CheckCircle2 size={26}/></span>
            <div className="grid gap-1">
              <p className="text-sm font-bold uppercase tracking-wide text-green-800">{records.length===1 ? records[0].action : 'Student access codes generated'}</p>
              <h1 className="text-2xl">{records.length===1 ? 'Student access code' : `${records.length} student access codes`}</h1>
              <p className="muted">This is a separate, administrator-only page. It will stay open until you choose to return to the student directory.</p>
              {payload?.summary && <p className="text-sm font-medium text-slate-700">{payload.summary.imported} students registered successfully · {payload.summary.failed} rows not registered</p>}
            </div>
          </div>

          {records.length===1 ? <>
            <div className="grid gap-3 rounded-xl border border-slate-200 bg-slate-50 p-4 sm:grid-cols-2">
              <div><p className="text-xs font-semibold uppercase tracking-wide text-slate-500">Student name</p><p className="mt-1 font-semibold">{records[0].studentName || 'Not provided'}</p></div>
              <div><p className="text-xs font-semibold uppercase tracking-wide text-slate-500">Matriculation number</p><p className="mt-1 font-semibold">{records[0].matric || 'Not provided'}</p></div>
            </div>
            <div className="grid gap-3">
              <div className="flex items-center justify-between gap-3">
                <h2 className="text-lg">Personal access code</h2>
                <span className="flex items-center gap-1 text-xs font-medium text-slate-500"><ShieldCheck size={14}/> One-time display</span>
              </div>
              <code className="block select-all break-all rounded-xl border border-blue-200 bg-blue-50 px-4 py-5 text-center text-xl font-bold tracking-[0.12em] text-slate-900 sm:text-2xl">{records[0].code}</code>
              <p className="muted text-sm">Copy this code and share it privately with the student. The student will use it with their student reference to access their individual statement.</p>
              <Button type="button" className="w-full sm:w-auto" onClick={()=>void copyText(records[0].code,'single')}><ClipboardCopy size={16}/>{copied==='single'?'Copied successfully':'Copy access code'}</Button>
            </div>
          </> : <>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div><h2 className="text-lg font-semibold">Generated codes</h2><p className="muted text-sm">Keep these codes private and distribute them individually.</p></div>
              <Button type="button" onClick={()=>void copyText(bulkText,'all')}><ClipboardCopy size={16}/>{copied==='all'?'All codes copied':'Copy all codes'}</Button>
            </div>
            <div className="overflow-x-auto rounded-xl border border-slate-200">
              <table className="w-full min-w-[650px] text-left text-sm">
                <thead className="bg-slate-50 text-xs uppercase tracking-wide text-slate-500"><tr><th className="px-3 py-3">Student</th><th className="px-3 py-3">Matriculation</th><th className="px-3 py-3">Access code</th><th className="px-3 py-3">Copy</th></tr></thead>
                <tbody>{records.map((record,index)=><tr key={`${record.matric}-${index}`} className="border-t border-slate-100">
                  <td className="px-3 py-3 font-medium">{record.studentName}</td>
                  <td className="px-3 py-3">{record.matric}</td>
                  <td className="px-3 py-3"><code className="select-all font-semibold tracking-wide">{record.code}</code></td>
                  <td className="px-3 py-3"><Button type="button" variant="outline" onClick={()=>void copyText(record.code,`row-${index}`)}>{copied===`row-${index}`?'Copied':'Copy'}</Button></td>
                </tr>)}</tbody>
              </table>
            </div>
          </>}

          {copyError && <p role="alert" className="rounded-lg bg-amber-50 p-3 text-sm text-amber-900">{copyError}</p>}
          <p className="rounded-lg bg-amber-50 p-3 text-sm text-amber-900">For security, codes are kept only in this browser tab and are not placed in the page URL. Clicking Done clears the displayed codes.</p>
          <Button type="button" variant="outline" className="justify-self-start" onClick={returnToStudents}><ArrowLeft size={16}/> Done — return to Students</Button>
        </section> :
        <section className="panel grid gap-4 text-center">
          <div className="mx-auto rounded-full bg-amber-100 p-3 text-amber-800"><LockKeyhole size={25}/></div>
          <h1 className="text-2xl">No access code to display</h1>
          <p className="muted">There is no newly generated code stored in this browser tab. Return to the student directory and generate or reset the code again.</p>
          <Button type="button" className="justify-self-center" onClick={returnToStudents}>Return to Students</Button>
        </section>}
    </div>
  </main>;
}
