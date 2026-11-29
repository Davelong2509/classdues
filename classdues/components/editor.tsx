'use client';

import { useState, type ReactNode } from 'react';
import { useRouter } from 'next/navigation';
import { useForm } from 'react-hook-form';
import { mutate } from '@/app/actions';
import { schemas, type Operation } from '@/lib/validation';
import { Button } from './ui/button';
import { Input } from './ui/input';

export type Field = {name:string; label:string; type?:string; options?:[string,string][]; optional?:boolean};
type Values = Record<string,string|boolean>;
export function Editor({title,operation,fields,defaults={},children,confirm=false,initiallyOpen=false}:{
  title:string; operation:Operation; fields:Field[]; defaults?:Values; children?:ReactNode; confirm?:boolean; initiallyOpen?:boolean;
}) {
  const router = useRouter();
  const [key,setKey] = useState('');
  const [isOpen,setIsOpen] = useState(initiallyOpen);
  const [copied,setCopied] = useState(false);
  const [copyError,setCopyError] = useState('');
  const [refreshAfterClose,setRefreshAfterClose] = useState(false);
  const [feedback,setFeedback] = useState<{error?:string;code?:string;ok?:boolean}>({});
  const {register,handleSubmit,reset,formState} = useForm<Values>({defaultValues:defaults});
  return <details className="rounded-lg border border-slate-200 bg-white p-3" open={isOpen} onToggle={event=>{
    const nextOpen = event.currentTarget.open;
    setIsOpen(nextOpen);
    if (!nextOpen && refreshAfterClose) {
      setRefreshAfterClose(false);
      router.refresh();
    }
  }}>
    <summary className="font-semibold" onClick={event=>{if (feedback.code) event.preventDefault();}}>{title}</summary>
    <form className="mt-3 grid gap-3" onSubmit={event=>{
      const element = event.currentTarget;
      const form = new FormData();
      const attachment = element.querySelector<HTMLInputElement>('input[type="file"]');
      const file = attachment?.files?.[0];
      if (file) form.set('attachment',file);
      void handleSubmit(async input=>{
        if (confirm && !window.confirm(`Confirm ${title.toLowerCase()}?`)) return;
        const id = defaults.id || key || crypto.randomUUID();
        setKey(String(id));
        const values:Values = {...defaults,...input,id:String(id)};
        for (const field of fields) {
          if (field.type==='month' && values[field.name]) values[field.name] = `${values[field.name]}-01`;
        }
        const parsed = schemas[operation].safeParse(values);
        if (!parsed.success) {
          setFeedback({error:parsed.error.issues.map(issue=>`${fields.find(field=>field.name===issue.path[0])?.label || String(issue.path[0])} — ${issue.message}`).join(' ')});
          return;
        }
        try {
          const result = await mutate(operation,values,form.has('attachment')?form:undefined);
          setFeedback(result);
          if (result.ok) {
            setKey('');
            if (!defaults.id) reset();
            if (attachment) attachment.value = '';
            if (result.code) {
              // Keep the disclosure open so the one-time code can be copied.
              setIsOpen(true);
              setCopied(false);
              setCopyError('');
              setRefreshAfterClose(operation !== 'reset');
            } else {
              router.refresh();
            }
          }
        } catch { setFeedback({error:'The request could not be completed. Check the connection and retry.'}); }
      })(event);
    }}>
      {!feedback.code && <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {fields.map(field=><label key={field.name} className={field.type==='checkbox'?'flex items-center gap-2 self-end py-2':''}>
          {field.type==='checkbox' ? <><input type="checkbox" {...register(field.name)}/>{field.label}</> : <>{field.label}
            {field.options ? <select className="field" required={!field.optional} {...register(field.name)}>
              <option value="">{field.optional?'None':'Select…'}</option>
              {field.options.map(([value,label])=><option key={value} value={value}>{label}</option>)}
            </select> : field.type==='textarea' ? <textarea className="field" rows={2} required={!field.optional} {...register(field.name)}/> :
            field.type==='file' ? <Input type="file" name="attachment" accept="application/pdf,image/jpeg,image/png"/> :
            <Input type={field.type || 'text'} required={!field.optional} {...register(field.name)}/>}</>}
        </label>)}
      </div>}
      {!feedback.code && children}
      {feedback.error && <p role="alert" className="text-sm text-red-800">{feedback.error}</p>}
      {feedback.ok && feedback.code && <div className="grid gap-2 rounded-lg border border-green-200 bg-green-50 p-3" role="status" aria-live="polite">
        <p className="text-sm font-medium text-green-900">Access code generated. Copy it now and share it privately with the student. This code will not be shown again.</p>
        <code className="block select-all rounded bg-white p-3 text-base font-bold tracking-wider text-slate-900">{feedback.code}</code>
        {copyError && <p className="text-sm text-red-800">{copyError} You can select the code above and copy it manually.</p>}
        <div className="flex flex-wrap gap-2">
          <Button type="button" onClick={async()=>{
            setCopyError('');
            try { await navigator.clipboard.writeText(feedback.code!); setCopied(true); }
            catch { setCopyError('Automatic copying was blocked.'); }
          }}>{copied?'Copied':'Copy access code'}</Button>
          <Button type="button" variant="outline" onClick={()=>{
            setFeedback({});
            setCopied(false);
            setCopyError('');
            setIsOpen(false);
            if (refreshAfterClose) { setRefreshAfterClose(false); router.refresh(); }
          }}>Done</Button>
        </div>
      </div>}
      {feedback.ok && !feedback.code && <p role="status" className="text-sm font-medium text-green-800">Saved successfully.</p>}
      {!feedback.code && <Button className="justify-self-start" variant={confirm?'destructive':'default'} disabled={formState.isSubmitting}>
        {formState.isSubmitting?'Saving…':title}
      </Button>}
    </form>
  </details>;
}
