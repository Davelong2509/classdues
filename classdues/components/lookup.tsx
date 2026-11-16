'use client';

import { useState } from 'react';
import { ArrowRight, CreditCard, FileCheck2, Printer, ShieldCheck } from 'lucide-react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { lookupSchema } from '@/lib/validation';
import { dueBalance,money,monthName,monthStatus,sum,type Statement } from '@/lib/model';

export function Lookup({contact}:{contact?:string}) {
  const [statement,setStatement] = useState<Statement>();
  const [error,setError] = useState('');
  const {register,handleSubmit,reset,formState} = useForm<{identifier:string; code:string}>({resolver:zodResolver(lookupSchema)});
  const submit = handleSubmit(async input => {
    setError('');
    setStatement(undefined);
    try {
      const response = await fetch('/api/lookup',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(input),cache:'no-store'});
      const result = await response.json();
      if (!response.ok) { setError(result.error); return; }
      setStatement(result.statement);
      reset();
    } catch { setError('Payment lookup is temporarily unavailable.'); }
  });

  if (statement) {
    const outstanding = sum(statement.months.filter(month=>month.month.slice(0,7)<=statement.today.slice(0,7)),dueBalance);
    const dues = statement.history.filter(item=>!item.campaign);
    const contributions = statement.history.filter(item=>item.campaign);
    return <main className="mx-auto grid max-w-6xl gap-5 px-5 py-10">
      <section className="panel">
        <div className="flex flex-wrap justify-between gap-4">
          <div><p className="mb-2 text-sm font-semibold text-blue-800">Payment statement · {statement.session}</p>
          <h1>{statement.name}</h1><p className="muted mt-2">{statement.matric} · {statement.reference}</p></div>
          <div className="flex flex-wrap items-start gap-2" data-no-print>
            <Button variant="outline" onClick={()=>setStatement(undefined)}>New lookup</Button>
            <Button onClick={()=>window.print()}><Printer size={17}/> Print statement</Button>
          </div>
        </div>
        <dl className="mt-7 grid gap-3 sm:grid-cols-4">
          {[['Monthly dues rate',money(statement.rate)],['Verified dues paid',money(sum(dues,item=>item.amount))],
            ['Dues outstanding',money(outstanding)],['Current status',outstanding?'Outstanding dues':'Fully up to date']].map(([label,value])=>
            <div key={label} className="rounded-xl bg-slate-100 p-4"><dt className="muted text-sm">{label}</dt><dd className="mt-1 text-lg font-bold">{value}</dd></div>)}
        </dl>
      </section>
      <section className="panel"><h2 className="mb-3">Monthly dues</h2>
        <div className="overflow-auto"><table><thead><tr>{['Month','Expected','Verified','Status','Payment references'].map(label=><th key={label}>{label}</th>)}</tr></thead>
          <tbody>{statement.months.map(month=><tr key={month.month}>
            <td>{monthName(month.month)}</td><td>{money(month.expected)}</td><td>{money(month.paid)}</td>
            <td>{monthStatus(month,statement.today)}</td>
            <td>{dues.filter(item=>item.months.includes(month.month)).map(item=>`${item.reference} (${item.date})`).join(', ') || '—'}</td>
          </tr>)}</tbody></table></div></section>
      <section className="panel"><h2 className="mb-3">Special contributions</h2><History items={contributions} contribution/></section>
      <section className="panel"><h2 className="mb-3">Dues payment history</h2><History items={dues}/></section>
    </main>;
  }

  return <main className="mx-auto grid max-w-6xl items-center gap-10 px-5 py-14 md:grid-cols-[1fr_440px] md:py-24">
    <section className="max-w-lg">
      <span className="inline-flex rounded-xl bg-blue-100 p-3 text-blue-800"><CreditCard size={25}/></span>
      <h1 className="my-5">Check your class payments</h1>
      <p className="muted max-w-md text-lg leading-relaxed">See the months you’ve covered, your outstanding dues and your special contributions.</p>
      <ul className="mt-8 space-y-4 text-sm font-medium">
        <li className="flex items-center gap-3"><ShieldCheck className="text-blue-700" size={20}/> A personal access code protects your records</li>
        <li className="flex items-center gap-3"><FileCheck2 className="text-blue-700" size={20}/> Print a statement of verified payments</li>
      </ul>
    </section>
    <section className="panel">
      <h2>Student payment lookup</h2>
      <p className="muted mb-5 mt-2 text-sm">Enter the details provided by your class executive.</p>
      <form className="grid gap-4" onSubmit={submit}>
        <label>Matriculation number or student reference<Input {...register('identifier')} autoComplete="off" required maxLength={160}/></label>
        <label>Personal access code<Input {...register('code')} type="password" autoComplete="off" required maxLength={24}/></label>
        {formState.errors.code?.message && <p role="alert" className="text-sm text-red-800">{formState.errors.code.message}</p>}
        {error && <p role="alert" className="text-sm text-red-800">{error}</p>}
        <Button disabled={formState.isSubmitting}>{formState.isSubmitting?'Checking…':'View my payments'}<ArrowRight size={17}/></Button>
      </form>
      <p className="muted mt-5 border-t border-slate-200 pt-4 text-sm">{contact ? `Need an access code? Contact ${contact}.` : 'Need an access code? Contact your class executive.'}</p>
    </section>
  </main>;
}
function History({items,contribution=false}:{items:Statement['history'];contribution?:boolean}) {
  if (!items.length) return <p className="muted">No verified payments to display.</p>;
  return <div className="overflow-auto"><table><thead><tr><th>Date</th><th>Reference</th>{contribution && <th>Campaign</th>}<th>Amount</th></tr></thead>
    <tbody>{items.map(item=><tr key={item.reference}><td>{item.date}</td><td>{item.reference}</td>{contribution && <td>{item.campaign}</td>}<td>{money(item.amount)}</td></tr>)}</tbody></table></div>;
}
