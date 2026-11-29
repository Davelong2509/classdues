'use client';

import { useState, type ReactNode } from 'react';
import { useRouter } from 'next/navigation';
import { useForm } from 'react-hook-form';
import { mutate } from '@/app/actions';
import { ACCESS_CODE_SESSION_KEY, type GeneratedAccessCode, type GeneratedAccessCodePayload } from '@/lib/access-code';
import { schemas, type Operation } from '@/lib/validation';
import { Button } from './ui/button';
import { Input } from './ui/input';

export type Field = {name:string; label:string; type?:string; options?:[string,string][]; optional?:boolean};
type Values = Record<string,string|boolean>;

export function Editor({title,operation,fields,defaults={},children,confirm=false,initiallyOpen=false,codeStudent}:{
  title:string; operation:Operation; fields:Field[]; defaults?:Values; children?:ReactNode; confirm?:boolean; initiallyOpen?:boolean; codeStudent?:{name:string;matric:string};
}) {
  const router = useRouter();
  const [key,setKey] = useState('');
  const [isOpen,setIsOpen] = useState(initiallyOpen);
  const [feedback,setFeedback] = useState<{error?:string;ok?:boolean}>({});
  const {register,handleSubmit,reset,formState} = useForm<Values>({defaultValues:defaults});

  return <details className="rounded-lg border border-slate-200 bg-white p-3" open={isOpen} onToggle={event=>setIsOpen(event.currentTarget.open)}>
    <summary className="font-semibold">{title}</summary>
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

          if (result.ok && result.code) {
            const accessCode:GeneratedAccessCode = {
              code:result.code,
              studentName:codeStudent?.name || String(values.name || ''),
              matric:codeStudent?.matric || String(values.matric || ''),
              action:operation==='reset'?'Access code reset':'Student registered',
            };
            const payload:GeneratedAccessCodePayload = {codes:[accessCode]};

            try {
              // Store the one-time code only in this browser tab, then perform a
              // full document navigation so no nested student/profile state can
              // collapse or unmount the code display.
              window.sessionStorage.setItem(ACCESS_CODE_SESSION_KEY,JSON.stringify(payload));
              window.location.assign('/admin/access-code');
              return;
            } catch {
              // A rare storage-restricted browser still gets a direct copy prompt;
              // never fall back to rendering the code inside the collapsible profile.
              window.prompt('Your browser blocked the secure code page. Copy this new access code now:',result.code);
              setFeedback({error:'The secure access-code page could not be opened. If you did not copy the code from the prompt, generate a new code and try again.'});
              return;
            }
          }

          setFeedback(result);
          if (result.ok) {
            setKey('');
            if (!defaults.id) reset();
            if (attachment) attachment.value = '';
            router.refresh();
          }
        } catch {
          setFeedback({error:'The request could not be completed. Check the connection and retry.'});
        }
      })(event);
    }}>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {fields.map(field=><label key={field.name} className={field.type==='checkbox'?'flex items-center gap-2 self-end py-2':''}>
          {field.type==='checkbox' ? <><input type="checkbox" {...register(field.name)}/>{field.label}</> : <>{field.label}
            {field.options ? <select className="field" required={!field.optional} {...register(field.name)}>
              <option value="">{field.optional?'None':'Select…'}</option>
              {field.options.map(([value,label])=><option key={value} value={value}>{label}</option>)}
            </select> : field.type==='textarea' ? <textarea className="field" rows={2} required={!field.optional} {...register(field.name)}/> :
            field.type==='file' ? <Input type="file" name="attachment" accept="application/pdf,image/jpeg,image/png"/> :
            <Input type={field.type || 'text'} required={!field.optional} {...register(field.name)}/>}</>}
        </label>)}
      </div>
      {children}
      {feedback.error && <p role="alert" className="text-sm text-red-800">{feedback.error}</p>}
      {feedback.ok && <p role="status" className="text-sm font-medium text-green-800">Saved successfully.</p>}
      <Button className="justify-self-start" variant={confirm?'destructive':'default'} disabled={formState.isSubmitting}>
        {formState.isSubmitting?'Saving…':title}
      </Button>
    </form>
  </details>;
}
