'use server';

import { revalidatePath } from 'next/cache';
import { randomBytes } from 'node:crypto';
import { hash } from 'bcryptjs';
import { ConvexError } from 'convex/values';
import { administrator, adminConfigured, configured, signInAdmin, signOutAdmin, writeRecord, uploadReceipt, discardReceipt } from '@/lib/convex';
import { loginSchema, schemas, type Operation } from '@/lib/validation';

type Result = {error?:string; code?:string; ok?:boolean};

export async function signIn(input:unknown): Promise<Result> {
  if (!adminConfigured()) return {error:'Connect the application to Convex and configure an administrator to sign in.'};
  const parsed = loginSchema.safeParse(input);
  if (!parsed.success) return {error:'Enter a valid email and password.'};
  try {
    if (!await signInAdmin(parsed.data.email,parsed.data.password)) return {error:'Administrator sign-in failed.'};
  } catch {return {error:'Administrator sign-in is temporarily unavailable.'};}
  revalidatePath('/admin');
  return {ok:true};
}
export async function signOut() {
  await signOutAdmin();
  revalidatePath('/admin');
}
export async function mutate(operation:Operation,input:unknown,form?:FormData): Promise<Result> {
  if (!configured()) return {error:'Database connection is unavailable.'};
  const admin = await administrator();
  if (!admin) return {error:'Administrator access required.'};
  if (!Object.hasOwn(schemas,operation)) return {error:'Invalid operation.'};
  const parsed = schemas[operation].safeParse(input);
  if (!parsed.success) return {error:parsed.error.issues.map(issue=>issue.message).join(' ')};
  const attachment = form?.get('attachment');
  let receipt:string|undefined,code:string|undefined,newCodeHash:string|undefined,newReference:string|undefined;
  if (attachment instanceof File && attachment.size) {
    if (operation !== 'expense' || attachment.size > 3145728 ||
      !['application/pdf','image/jpeg','image/png'].includes(attachment.type)) {
      return {error:'Choose a PDF, JPG or PNG up to 3 MB.'};
    }
    try {receipt=await uploadReceipt(attachment);} catch {return {error:'Receipt upload failed.'};}
  }
  try {
    if(operation==='student'||operation==='reset'){
      code=randomBytes(12).toString('hex').toUpperCase();
      newCodeHash=await hash(code,10);
      newReference='CD-'+randomBytes(8).toString('hex').toUpperCase();
    }
    const result=await writeRecord(admin.user.id,operation,input,{...(receipt?{receipt}:{}),...(newCodeHash?{newCodeHash}:{}),...(newReference?{newReference}:{})});
    if(receipt)await discardReceipt(receipt).catch(()=>{});
    if(!result.issuedCode)code=undefined;
    // A one-time code remains visible until the administrator copies it.
    if (!code) revalidatePath('/admin');
    revalidatePath('/');
    return {ok:true,code};
  } catch(error) {
    // Cleanup checks whether the receipt is linked, protecting ambiguous retry outcomes.
    if(receipt)await discardReceipt(receipt).catch(()=>{});
    if(error instanceof ConvexError&&typeof error.data==='string')return {error:error.data};
    return {error:'The record could not be saved. Check your entries and try again.'};
  }
}
