'use client';

import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { useRouter } from 'next/navigation';
import { Activity, CheckCircle2, Clock3, Search, Users, Wallet } from 'lucide-react';
import { money, type PublicDashboardSnapshot, type PublicStudentProgress } from '@/lib/model';
import { Input } from './ui/input';

const statusStyles:Record<PublicStudentProgress['status'],string> = {
  Completed:'bg-emerald-50 text-emerald-800 ring-emerald-200',
  'Partially paid':'bg-amber-50 text-amber-800 ring-amber-200',
  'Pending verification':'bg-sky-50 text-sky-800 ring-sky-200',
  Unpaid:'bg-rose-50 text-rose-800 ring-rose-200',
};

export function PublicDashboard({data,unavailable}:{data:PublicDashboardSnapshot|null;unavailable:boolean}) {
  const router = useRouter();
  const [query,setQuery] = useState('');
  const [status,setStatus] = useState('All');

  useEffect(()=>{
    const refresh = window.setInterval(()=>router.refresh(),15000);
    return ()=>window.clearInterval(refresh);
  },[router]);

  const students = useMemo(()=>{
    const needle = query.trim().toLowerCase();
    return (data?.students || []).filter(student=>
      (!needle || student.name.toLowerCase().includes(needle)) &&
      (status==='All' || student.status===status)
    );
  },[data?.students,query,status]);

  if (unavailable || !data) return <main className="mx-auto max-w-6xl px-5 py-12">
    <section className="panel mx-auto max-w-2xl text-center">
      <span className="mx-auto mb-4 inline-flex rounded-2xl bg-amber-50 p-3 text-amber-800"><Activity size={25}/></span>
      <h1 className="text-2xl">Dashboard temporarily unavailable</h1>
      <p className="muted mt-3">ClassDues needs a working database connection and the latest database migration before the shared class dashboard can display payment records.</p>
      <p className="muted mt-4 text-sm">Administrators can sign in from the Admin login link above.</p>
    </section>
  </main>;

  const summary = data.summary;
  const session = data.session;
  const period = session ? `${formatMonth(session.starts)} – ${formatMonth(session.ends)}` : '';

  return <main className="mx-auto max-w-6xl px-5 py-8 sm:py-12">
    <section className="mb-8 flex flex-wrap items-end justify-between gap-4">
      <div className="max-w-2xl">
        <p className="mb-2 text-sm font-bold uppercase tracking-[.12em] text-blue-800">Shared class dashboard</p>
        <h1 className="text-3xl sm:text-4xl">Class payment progress</h1>
        <p className="muted mt-3 max-w-xl leading-relaxed">A transparent view of how everyone is progressing with class dues. Check verified payments, completed months and each student's outstanding balance.</p>
      </div>
      <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-900">
        <div className="flex items-center gap-2 font-semibold"><span className="size-2 rounded-full bg-emerald-500"/> Live dashboard</div>
        <p className="mt-1 text-xs text-emerald-800">Automatically refreshes every 15 seconds</p>
      </div>
    </section>

    {!session ? <section className="panel text-center">
      <h2>No academic session available</h2>
      <p className="muted mt-2">The class dashboard will appear here after an administrator creates an academic session and registers students.</p>
    </section> : <>
      <section className="mb-5 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white px-4 py-3">
        <div><p className="text-xs font-semibold uppercase tracking-wide text-slate-500">Current academic session</p><p className="mt-1 font-bold">{session.name}</p></div>
        <div className="text-sm text-slate-600">{period} <span className="mx-1 text-slate-300">·</span> {session.months_total} months</div>
      </section>

      <section className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Metric icon={<Users size={19}/>} label="Students on the dashboard" value={summary.total_students.toLocaleString('en-NG')} />
        <Metric icon={<CheckCircle2 size={19}/>} label="Completed all dues" value={`${summary.completed_students.toLocaleString('en-NG')} / ${summary.total_students.toLocaleString('en-NG')}`} />
        <Metric icon={<Wallet size={19}/>} label="Verified dues collected" value={money(summary.total_paid_amount)} />
        <Metric icon={<Clock3 size={19}/>} label="Total amount outstanding" value={money(summary.total_outstanding_amount)} />
      </section>

      <section className="panel mt-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div><h2>Overall class progress</h2><p className="muted mt-1 text-sm">Verified dues collected against the full amount expected from the class.</p></div>
          <strong className="text-2xl text-blue-800">{formatPercent(summary.overall_progress)}%</strong>
        </div>
        <div className="mt-5 h-3 overflow-hidden rounded-full bg-slate-100" role="progressbar" aria-label="Overall class dues progress" aria-valuemin={0} aria-valuemax={100} aria-valuenow={summary.overall_progress}>
          <div className="h-full rounded-full bg-blue-700 transition-[width] duration-500" style={{width:`${clamp(summary.overall_progress)}%`}}/>
        </div>
        <div className="mt-3 flex flex-wrap justify-between gap-2 text-sm">
          <span className="font-semibold">{money(summary.total_paid_amount)} collected</span>
          <span className="muted">of {money(summary.total_expected_amount)} expected</span>
        </div>
        {summary.total_pending_amount>0 && <p className="mt-4 rounded-lg bg-sky-50 px-3 py-2 text-sm text-sky-900">{money(summary.total_pending_amount)} is awaiting administrator verification and is not yet included in collected dues.</p>}
      </section>

      <section className="mt-8">
        <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
          <div><h2 className="text-2xl">Student payment records</h2><p className="muted mt-1 text-sm">Each progress bar tracks verified dues towards the full session amount.</p></div>
          <p className="muted text-sm">Showing {students.length} of {summary.total_students} students</p>
        </div>
        <div className="mb-4 grid gap-3 sm:grid-cols-[minmax(220px,1fr)_220px]">
          <label className="relative block"><span className="sr-only">Search students by name</span><Search size={17} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400"/><Input value={query} onChange={event=>setQuery(event.target.value)} placeholder="Search student name…" className="pl-10"/></label>
          <label className="text-sm font-semibold">Payment status<select className="field mt-[5px]" value={status} onChange={event=>setStatus(event.target.value)}>
            {['All','Completed','Partially paid','Pending verification','Unpaid'].map(value=><option key={value}>{value}</option>)}
          </select></label>
        </div>

        {summary.total_students===0 ? <div className="panel text-center"><h3>No students registered yet</h3><p className="muted mt-2 text-sm">The student list will appear when an administrator registers the class.</p></div> : students.length===0 ?
          <div className="panel text-center"><p className="font-semibold">No matching students</p><p className="muted mt-1 text-sm">Try another name or payment status.</p></div> :
          <div className="grid gap-3">
            {students.map(student=><StudentCard key={student.id} student={student}/>)}
          </div>}
      </section>
      <p className="muted mt-8 text-center text-xs">Only verified monthly dues count towards completion. Payments awaiting verification are shown separately.</p>
    </>}
  </main>;
}

function StudentCard({student}:{student:PublicStudentProgress}) {
  const progress = clamp(student.progress);
  return <article className="rounded-xl border border-slate-200 bg-white p-4 shadow-[0_1px_2px_rgba(15,23,42,.03)] sm:p-5">
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div><h3 className="text-base font-bold">{student.name}</h3><p className="muted mt-1 text-xs">{student.months_completed} of {student.months_total} months fully covered</p></div>
      <span className={`rounded-full px-3 py-1 text-xs font-bold ring-1 ring-inset ${statusStyles[student.status]}`}>{student.status}</span>
    </div>
    <div className="mt-4">
      <div className="mb-2 flex items-center justify-between gap-3 text-xs"><span className="font-semibold text-slate-600">Payment progress</span><strong className="text-slate-800">{formatPercent(student.progress)}%</strong></div>
      <div className="h-2.5 overflow-hidden rounded-full bg-slate-100" role="progressbar" aria-label={`${student.name} payment progress`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={progress}>
        <div className={`h-full rounded-full transition-[width] duration-500 ${student.status==='Completed'?'bg-emerald-600':'bg-blue-700'}`} style={{width:`${progress}%`}}/>
      </div>
    </div>
    <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3">
      <Amount label="Amount paid" value={money(student.paid_amount)}/>
      <Amount label="Amount remaining" value={money(student.remaining_amount)}/>
      {student.pending_amount>0 && <Amount label="Awaiting verification" value={money(student.pending_amount)} pending/>}
    </div>
  </article>;
}

function Metric({icon,label,value}:{icon:ReactNode;label:string;value:string}) {
  return <div className="rounded-xl border border-slate-200 bg-white p-4">
    <span className="inline-flex rounded-lg bg-blue-50 p-2 text-blue-800">{icon}</span>
    <p className="muted mt-3 text-xs font-semibold">{label}</p>
    <p className="mt-1 break-words text-xl font-bold tracking-tight">{value}</p>
  </div>;
}
function Amount({label,value,pending=false}:{label:string;value:string;pending?:boolean}) {
  return <div className="rounded-lg bg-slate-50 px-3 py-2.5">
    <p className="muted text-[11px] font-semibold">{label}</p>
    <p className={`mt-1 text-sm font-bold ${pending?'text-sky-800':'text-slate-900'}`}>{value}</p>
  </div>;
}
function formatMonth(value:string) {
  return new Intl.DateTimeFormat('en-GB',{month:'short',year:'numeric',timeZone:'UTC'}).format(new Date(`${value}T00:00:00Z`));
}
function formatPercent(value:number) { return Number.isInteger(value)?String(value):value.toFixed(1); }
function clamp(value:number) { return Math.max(0,Math.min(100,Number.isFinite(value)?value:0)); }
