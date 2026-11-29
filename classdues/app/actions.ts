'use server';

import { revalidatePath } from 'next/cache';
import { randomUUID } from 'node:crypto';
import { administrator, configured, serverClient } from '@/lib/supabase';
import { loginSchema, schemas, type Operation } from '@/lib/validation';

type Result = {error?:string; code?:string; ok?:boolean};

export async function signIn(input:unknown): Promise<Result> {
  if (!configured()) return {error:'Connect the application to Supabase to sign in.'};
  const parsed = loginSchema.safeParse(input);
  if (!parsed.success) return {error:'Enter a valid email and password.'};
  const db = await serverClient();
  const {error} = await db.auth.signInWithPassword(parsed.data);
  if (error || !await administrator()) {
    await db.auth.signOut();
    return {error:'Administrator sign-in failed.'};
  }
  revalidatePath('/admin');
  return {ok:true};
}
export async function signOut() {
  if (configured()) await (await serverClient()).auth.signOut();
  revalidatePath('/admin');
}
export async function mutate(operation:Operation,input:unknown,form?:FormData): Promise<Result> {
  if (!configured()) return {error:'Database connection is unavailable.'};
  const admin = await administrator();
  if (!admin) return {error:'Administrator access required.'};
  if (!Object.hasOwn(schemas,operation)) return {error:'Invalid operation.'};
  const parsed = schemas[operation].safeParse(input);
  if (!parsed.success) return {error:parsed.error.issues.map(issue=>issue.message).join(' ')};
  const payload:Record<string,unknown> = {...parsed.data};
  delete payload.receipt;
  const attachment = form?.get('attachment');
  if (attachment instanceof File && attachment.size) {
    if (operation !== 'expense' || attachment.size > 3145728 ||
      !['application/pdf','image/jpeg','image/png'].includes(attachment.type)) {
      return {error:'Choose a PDF, JPG or PNG up to 3 MB.'};
    }
    const path = `${admin.user.id}/${randomUUID()}`;
    const {error} = await admin.db.storage.from('classdues-receipts').upload(path,attachment,{contentType:attachment.type});
    if (error) return {error:'Receipt upload failed.'};
    payload.receipt = path;
  }
  const {data,error} = await admin.db.rpc('classdues_write',{operation,payload});
  if (error) {
    if (error.code==='23505') return {error:'That record or transaction reference already exists.'};
    if (error.code==='P0001') return {error:error.message};
    return {error:'The record could not be saved. Check your entries and try again.'};
  }
  // A one-time access code must remain visible until the administrator copies it.
  // Revalidating /admin here would refresh the student table and can collapse the
  // expanded student profile before the code is copied. The Editor refreshes the
  // page after the administrator clicks Done when a new student was registered.
  const code = typeof data?.code === 'string' ? data.code : undefined;
  if (!code) revalidatePath('/admin');
  if (operation==='settings') revalidatePath('/');
  return {ok:true,code};
}
