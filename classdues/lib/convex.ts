import 'server-only';
import { ConvexHttpClient } from 'convex/browser';
import { makeFunctionReference } from 'convex/server';
import { cookies, headers } from 'next/headers';
import { createHmac, timingSafeEqual } from 'node:crypto';
import { compare } from 'bcryptjs';
import type { Snapshot, PublicDashboardSnapshot, Settings, Statement } from './model';

type Secret={secret:string};
const refQ=<A extends Record<string,any>,R>(name:string)=>makeFunctionReference<'query',A,R>('ledger:'+name);
const refM=<A extends Record<string,any>,R>(name:string)=>makeFunctionReference<'mutation',A,R>('ledger:'+name);
const api={
  dashboard:refQ<Record<string,never>,PublicDashboardSnapshot>('dashboard'),
  brand:refQ<Record<string,never>,Pick<Settings,'class_name'|'institution'|'contact'|'logo'>>('brand'),
  snapshot:refQ<Secret,Snapshot>('privateSnapshot'),
  write:refM<Secret&{actor:string;operation:string;input:any;newCodeHash?:string;newReference?:string;receipt?:string},{issuedCode?:boolean}>('write'),
  loginLimit:refM<Secret&{originKey:string;emailKey:string},boolean>('loginLimit'),
  candidates:refM<Secret&{identifier:string;referenceKey:string;originKey:string},{limited:boolean;candidates:{id:string;hash:string}[]}>('lookupCandidates'),
  statement:refQ<Secret&{id:string;codeHash:string},Statement|null>('privateStatement'),
  uploadUrl:refM<Secret,string>('uploadUrl'),
  receiptUrl:refQ<Secret&{path:string},string|null>('receiptUrl'),
  discardReceipt:refM<Secret&{path:string},null>('discardReceipt'),
};
function client(){return new ConvexHttpClient(process.env.NEXT_PUBLIC_CONVEX_URL!);}
const secret=()=>({secret:process.env.CLASSDUES_SERVICE_SECRET!});
const cookieName='classdues_admin';
const dummyHash='$2a$10$abcdefghijklmnopqrstuuY9HyeZNR7P2p7Z6FrgL3xj0Lhz5WDya';
export function configured(){return Boolean(process.env.NEXT_PUBLIC_CONVEX_URL&&(process.env.CLASSDUES_SERVICE_SECRET?.length??0)>=32);}
function credentials():Record<string,string>{
  try {const values=JSON.parse(Buffer.from(process.env.CLASSDUES_ADMINS_B64??'e30','base64url').toString('utf8')) as Record<string,unknown>;
    return Object.fromEntries(Object.entries(values).filter(([,v])=>typeof v==='string'&&/^\$2[aby]\$\d{2}\$[./A-Za-z0-9]{53}$/.test(v)).map(([k,v])=>[k.trim().toLowerCase(),v as string]));
  }catch{return {};}
}
export function adminConfigured(){return configured()&&Boolean(process.env.CLASSDUES_SESSION_SECRET&&process.env.CLASSDUES_SESSION_SECRET.length>=32&&(process.env.LOOKUP_RATE_LIMIT_SECRET?.length??0)>=32&&Object.keys(credentials()).length);}
function keyed(value:string,key=process.env.LOOKUP_RATE_LIMIT_SECRET!){return createHmac('sha256',key).update(value).digest('hex');}
function signature(body:string,hash:string){return keyed(body+':'+hash,process.env.CLASSDUES_SESSION_SECRET!);}
function equal(a:string,b:string){const aa=Buffer.from(a),bb=Buffer.from(b);return aa.length===bb.length&&timingSafeEqual(aa,bb);}
async function originKey(){
  const h=await headers();
  // Only trust platform-set forwarding headers when hosted on Vercel; other hosts share a conservative limiter.
  const ip=process.env.VERCEL?(h.get('x-vercel-forwarded-for')??h.get('x-forwarded-for')??'unknown').split(',')[0].trim():'local';
  return keyed(ip);
}
export async function administrator(){
  if(!adminConfigured())return null;
  const token=(await cookies()).get(cookieName)?.value;
  if(!token)return null;
  try {
    const [body,sig,extra]=token.split('.');if(!body||!sig||extra)return null;
    const {email,expires}=JSON.parse(Buffer.from(body,'base64url').toString());
    if(typeof email!=='string'||typeof expires!=='number'||expires<=Date.now())return null;
    const hash=Object.hasOwn(credentials(),email)?credentials()[email]:undefined;
    if(!hash||!equal(sig,signature(body,hash)))return null;
    return {user:{id:email,email}};
  }catch{return null;}
}
export async function signInAdmin(email:string,password:string){
  if(!adminConfigured())return false;
  email=email.trim().toLowerCase();
  if(!await client().mutation(api.loginLimit,{...secret(),originKey:await originKey(),emailKey:keyed(email)}))return false;
  if(Buffer.byteLength(password)>72)return false;
  const map=credentials(),hash=Object.hasOwn(map,email)?map[email]:undefined;
  if(!await compare(password,hash??dummyHash)||!hash)return false;
  const expires=Date.now()+8*3600000,body=Buffer.from(JSON.stringify({email,expires})).toString('base64url');
  (await cookies()).set(cookieName,body+'.'+signature(body,hash),{httpOnly:true,secure:process.env.NODE_ENV==='production',sameSite:'lax',path:'/',expires:new Date(expires)});
  return true;
}
export async function signOutAdmin(){(await cookies()).delete(cookieName);}
export const getDashboard=()=>client().query(api.dashboard,{});
export const getBrand=()=>client().query(api.brand,{});
export const getSnapshot=()=>client().query(api.snapshot,secret());
export function writeRecord(actor:string,operation:string,input:unknown,extras:{newCodeHash?:string;newReference?:string;receipt?:string}){
  return client().mutation(api.write,{...secret(),actor,operation,input:input as any,...extras});
}
export async function uploadReceipt(file:File){
  const url=await client().mutation(api.uploadUrl,secret());
  const response=await fetch(url,{method:'POST',headers:{'Content-Type':file.type},body:file});
  if(!response.ok)throw new Error('Receipt upload failed.');
  const result=await response.json() as {storageId:string};return result.storageId;
}
export async function discardReceipt(path:string){await client().mutation(api.discardReceipt,{...secret(),path});}
export async function downloadReceipt(path:string){
  const url=await client().query(api.receiptUrl,{...secret(),path});
  if(!url)return null;
  const result=await fetch(url,{cache:'no-store'});return result.ok?result:null;
}
export async function lookup(identifier:string,code:string,origin:string){
  if(!configured()||!process.env.LOOKUP_RATE_LIMIT_SECRET)throw new Error('Lookup unavailable.');
  const data=await client().mutation(api.candidates,{...secret(),identifier,referenceKey:keyed(identifier),originKey:keyed(origin)});
  if(data.limited)return {limited:true} as const;
  if(!data.candidates.length)await compare(code,dummyHash);
  for(const candidate of data.candidates)if(await compare(code,candidate.hash))return client().query(api.statement,{...secret(),id:candidate.id,codeHash:candidate.hash});
  return null;
}
