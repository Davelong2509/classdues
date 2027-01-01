import { v, ConvexError } from "convex/values";
import { mutation, query, type MutationCtx } from "./server";
import { guard, monthStart, nextMonth, publicDashboard, settings, snapshot, statement, studentMonths, today } from "./domain";
import { schemas } from "../lib/validation";

const args={secret:v.string()};
function fail(message:string):never {throw new ConvexError(message);}
function requireRow<T>(row:T|null):T {if(!row)fail("The selected record is unavailable.");return row;}
const duplicate=()=>fail("That record or transaction reference already exists.");
const stamp=()=>new Date().toISOString();
async function audit(ctx:MutationCtx,actor:string,operation:string,id:string,reason?:string) {
  const prior=await ctx.db.query("audit_log").withIndex("by_legacy_id").order("desc").first();
  await ctx.db.insert("audit_log",{id:(prior?.id??0)+1,actor,action:operation,detail:{id,reason:reason??null},created_at:stamp()});
}
async function append(ctx:MutationCtx, row:{id:string;session_id:string;payment_id?:string;reverses?:string;amount:number;category:string;title:string;detail?:string;fund:string;payee?:string;method?:string;reference?:string;receipt?:string;occurred:string;actor:string}) {
  if(await ctx.db.query("ledger").withIndex("by_legacy_id",q=>q.eq("id",row.id)).unique())duplicate();
  const prior=await ctx.db.query("ledger").withIndex("by_sequence").order("desc").first();
  const {payment_id=null,reverses=null,detail=null,payee=null,method=null,reference=null,receipt=null,...rest}=row;
  await ctx.db.insert("ledger",{...rest,payment_id,reverses,detail,payee,method,reference,receipt,sequence:(prior?.sequence??0)+1,recorded_at:stamp()});
}
const getSession=(ctx:MutationCtx,id:string)=>ctx.db.query("sessions").withIndex("by_legacy_id",q=>q.eq("id",id)).unique();
const getStudent=(ctx:MutationCtx,id:string)=>ctx.db.query("students").withIndex("by_legacy_id",q=>q.eq("id",id)).unique();
const getCampaign=(ctx:MutationCtx,id:string)=>ctx.db.query("campaigns").withIndex("by_legacy_id",q=>q.eq("id",id)).unique();
const getPayment=(ctx:MutationCtx,id:string)=>ctx.db.query("payments").withIndex("by_legacy_id",q=>q.eq("id",id)).unique();
const getEntry=(ctx:MutationCtx,id:string)=>ctx.db.query("ledger").withIndex("by_legacy_id",q=>q.eq("id",id)).unique();

export const dashboard=query({args:{},handler:publicDashboard});
export const brand=query({args:{},handler:async ctx=>{const {class_name,institution,contact,logo}=await settings(ctx);return {class_name,institution,contact,logo};}});
export const privateSnapshot=query({args,handler:async(ctx,{secret})=>{guard(secret);return snapshot(ctx);}});
export const write=mutation({
  args:{...args,actor:v.string(),operation:v.string(),input:v.any(),newCodeHash:v.optional(v.string()),newReference:v.optional(v.string()),receipt:v.optional(v.string())},
  handler:async(ctx,{secret,actor,operation,input,newCodeHash,newReference,receipt}):Promise<{issuedCode?:boolean}>=>{
    guard(secret);
    const cfg=await settings(ctx), current=today();
    let auditId:string, reason:string|undefined, issuedCode=false;
    const validHash=()=>{if(!newCodeHash||!/^\$2[aby]\$\d{2}\$[./A-Za-z0-9]{53}$/.test(newCodeHash))fail("Access code generation failed.");return newCodeHash;};
    switch(operation) {
      case "session":{
        const p=schemas.session.parse(input);auditId=p.id;
        const max=new Date(p.starts);max.setUTCFullYear(max.getUTCFullYear()+5);
        if(p.ends<p.starts||p.ends>max.toISOString().slice(0,10))fail("Enter valid session dates (up to five years).");
        if(await getSession(ctx,p.id)||await ctx.db.query("sessions").withIndex("by_name",q=>q.eq("name",p.name)).unique())duplicate();
        await ctx.db.insert("sessions",{id:p.id,name:p.name,starts:p.starts,ends:p.ends,rate:p.amount});
        await ctx.db.insert("dues_rates",{session_id:p.id,effective:monthStart(p.starts),rate:p.amount});break;
      }
      case "rate":{
        const p=schemas.rate.parse(input);auditId=p.id;
        const session=requireRow(await getSession(ctx,p.id));
        const effective=[monthStart(session.starts),nextMonth(current)].sort().at(-1)!;
        if(effective>session.ends)fail("This session has no future months.");
        const rate=await ctx.db.query("dues_rates").withIndex("by_session",q=>q.eq("session_id",p.id).eq("effective",effective)).unique();
        if(rate)await ctx.db.patch(rate._id,{rate:p.amount});else await ctx.db.insert("dues_rates",{session_id:p.id,effective,rate:p.amount});
        await ctx.db.patch(session._id,{rate:p.amount});break;
      }
      case "settings":{
        const p=schemas.settings.parse(input);auditId=p.id;
        const row={class_name:p.name,institution:p.institution,contact:p.contact,logo:p.logo,partial:p.partial,fund_tracking:p.fundTracking};
        const old=await ctx.db.query("settings").unique();if(old)await ctx.db.patch(old._id,row);else await ctx.db.insert("settings",row);break;
      }
      case "student":{
        const p=schemas.student.parse(input);auditId=p.id;
        requireRow(await getSession(ctx,p.session));
        const student=await getStudent(ctx,p.id), matric=p.matric.toUpperCase();
        if(student&&student.session_id!==p.session)fail("Use a new registration for a new session.");
        const existing=await ctx.db.query("students").withIndex("by_session_matric",q=>q.eq("session_id",p.session).eq("matric",matric)).unique();
        if(existing&&existing.id!==p.id)duplicate();
        const fields={name:p.name,matric,email:p.email||null,phone:p.phone||null,active:p.active};
        if(student)await ctx.db.patch(student._id,fields);
        else {
          if(!newReference||!/^CD-[A-F0-9]{16}$/.test(newReference))fail("Reference generation failed.");
          if(await ctx.db.query("students").withIndex("by_reference",q=>q.eq("reference",newReference)).unique())duplicate();
          await ctx.db.insert("students",{id:p.id,session_id:p.session,reference:newReference,code_hash:validHash(),created_at:stamp(),...fields});
          issuedCode=true;
        }break;
      }
      case "reset":{
        const p=schemas.reset.parse(input);auditId=p.id;const student=requireRow(await getStudent(ctx,p.id));
        await ctx.db.patch(student._id,{code_hash:validHash()});issuedCode=true;break;
      }
      case "campaign":{
        const p=schemas.campaign.parse(input);auditId=p.id;requireRow(await getSession(ctx,p.session));
        if(p.ends<p.starts)fail("Campaign deadline must not precede its start.");
        if(await getCampaign(ctx,p.id))duplicate();
        await ctx.db.insert("campaigns",{id:p.id,session_id:p.session,title:p.name,description:p.detail,target:p.amount,expected:p.expected??null,starts:p.starts,deadline:p.ends,status:"Active"});break;
      }
      case "campaignStatus":{
        const p=schemas.campaignStatus.parse(input);auditId=p.id;const campaign=requireRow(await getCampaign(ctx,p.id));
        await ctx.db.patch(campaign._id,{status:p.status});break;
      }
      case "payment":{
        const p=schemas.payment.parse(input);auditId=p.id;
        if(await getPayment(ctx,p.id))return {};
        const student=requireRow(await getStudent(ctx,p.student));if(!student.active)fail("Student is inactive.");
        const campaign=p.campaign?requireRow(await getCampaign(ctx,p.campaign)):null;
        if(campaign&&(campaign.session_id!==student.session_id||campaign.status!=="Active"||p.date<campaign.starts||p.date>campaign.deadline))fail("Payment date must be within an active campaign in the student's session.");
        if(p.date>current)fail("Enter a valid payment date and reference.");
        const reference=p.reference.toUpperCase();
        if(await ctx.db.query("payments").withIndex("by_reference",q=>q.eq("reference",reference)).unique())duplicate();
        await ctx.db.insert("payments",{id:p.id,student_id:student.id,campaign_id:campaign?.id??null,amount:p.amount,reference,paid_on:p.date,status:p.verified?"verified":"pending",created_by:actor,created_at:stamp(),fund:p.fund});
        if(!campaign){
          let remaining=p.amount;
          const months=(await studentMonths(ctx,student)).filter(m=>m.paid+m.pending<m.expected);
          if(p.month&&!months.some(m=>m.month===p.month))fail("Selected month is unavailable.");
          for(const m of months){
            if(!remaining)break;if(p.month&&m.month<p.month)continue;
            const available=m.expected-m.paid-m.pending, part=Math.min(remaining,available);
            if(!cfg.partial&&part<available)fail("Partial payments are disabled.");
            const assessment=await ctx.db.query("assessments").withIndex("by_student",q=>q.eq("student_id",student.id).eq("month",m.month)).unique();
            if(!assessment)await ctx.db.insert("assessments",{student_id:student.id,month:m.month,expected:m.expected});
            await ctx.db.insert("allocations",{payment_id:p.id,student_id:student.id,month:m.month,amount:part});remaining-=part;
          }
          if(remaining)fail("Amount exceeds available dues in this session.");
        }
        if(p.verified)await append(ctx,{id:p.id,session_id:student.session_id,payment_id:p.id,amount:p.amount,category:campaign?"Special contributions":"Monthly dues",title:(campaign?.title??"Monthly dues")+" · "+student.name,fund:p.fund,occurred:p.date,actor});
        break;
      }
      case "verify":case "voidPending":{
        const p=operation==="verify"?schemas.verify.parse(input):schemas.voidPending.parse(input);auditId=p.id;
        const payment=requireRow(await getPayment(ctx,p.id));const verify=operation==="verify";
        if((verify&&payment.status==="verified")||(!verify&&payment.status==="void"))return {};
        if(payment.status!=="pending")fail("This payment is no longer pending.");
        await ctx.db.patch(payment._id,{status:verify?"verified":"void"});
        if(verify){
          const student=requireRow(await getStudent(ctx,payment.student_id)), campaign=payment.campaign_id?requireRow(await getCampaign(ctx,payment.campaign_id)):null;
          await append(ctx,{id:p.id,session_id:student.session_id,payment_id:p.id,amount:payment.amount,category:campaign?"Special contributions":"Monthly dues",title:(campaign?.title??"Monthly dues")+" · "+student.name,fund:payment.fund,occurred:payment.paid_on,actor});
        }else reason=schemas.voidPending.parse(input).detail;
        break;
      }
      case "income":case "expense":case "reverse":{
        let row:Parameters<typeof append>[1];
        let original:Awaited<ReturnType<typeof getEntry>>=null;
        if(operation==="reverse"){
          const p=schemas.reverse.parse(input);auditId=p.id;reason=p.detail;
          if(await getEntry(ctx,p.id))return {};
          original=requireRow(await getEntry(ctx,p.transaction));
          if(original.reverses||await ctx.db.query("ledger").withIndex("by_reverses",q=>q.eq("reverses",p.transaction)).unique())fail("That transaction has already been reversed or is a reversal.");
          row={id:p.id,session_id:original.session_id,reverses:original.id,amount:-original.amount,category:original.category,title:"Reversal · "+original.title,detail:p.detail,fund:original.fund,occurred:current,actor};
        }else{
          const p=operation==="expense"?schemas.expense.parse(input):schemas.income.parse(input);auditId=p.id;reason=p.detail;
          if(await getEntry(ctx,p.id))return {};
          requireRow(await getSession(ctx,p.session));
          if(p.date>current)fail("Enter a valid transaction date.");
          const reference=p.reference.toUpperCase();
          if((await ctx.db.query("ledger").withIndex("by_reference",q=>q.eq("reference",reference)).collect()).some(l=>!l.reverses&&!l.payment_id))duplicate();
          if(receipt){
            if(operation!=="expense")fail("Only expenses accept receipts.");
            const id=ctx.db.system.normalizeId("_storage",receipt);
            const metadata=id?await ctx.db.system.get(id):null;
            if(!metadata||metadata.size>3145728||(metadata.contentType&&!["application/pdf","image/png","image/jpeg"].includes(metadata.contentType)))fail("Receipt unavailable.");
            if(await ctx.db.query("ledger").withIndex("by_receipt",q=>q.eq("receipt",receipt)).first())fail("Receipt already in use.");
          }
          const expense=operation==="expense"?schemas.expense.parse(input):null;
          row={id:p.id,session_id:p.session,amount:expense?-p.amount:p.amount,category:p.category,title:p.name,detail:p.detail,fund:p.fund,reference,occurred:p.date,actor,
            payee:expense?.payee,method:expense?.method,receipt};
        }
        if(row.amount<0){
          const entries=await ctx.db.query("ledger").withIndex("by_session",q=>q.eq("session_id",row.session_id)).collect();
          const balance=entries.reduce((a,l)=>a+l.amount,0);
          if(balance+row.amount<0)fail("Insufficient available balance.");
          if(cfg.fund_tracking&&entries.filter(l=>l.fund===row.fund).reduce((a,l)=>a+l.amount,0)+row.amount<0)fail("Insufficient balance in the selected fund.");
        }
        await append(ctx,row);
        if(original?.payment_id){const payment=requireRow(await getPayment(ctx,original.payment_id));await ctx.db.patch(payment._id,{status:"void"});}
        break;
      }
      default:fail("Invalid operation.");
    }
    await audit(ctx,actor,operation,auditId,reason);
    return {issuedCode};
  }
});
async function allow(ctx:MutationCtx,bucket:string,max:number){
  const now=Date.now();
  const expired=await ctx.db.query("lookup_limits").withIndex("by_expiry",q=>q.lt("until_at",now-86400000)).take(25);
  for(const item of expired)await ctx.db.delete(item._id);
  const old=await ctx.db.query("lookup_limits").withIndex("by_bucket",q=>q.eq("bucket",bucket)).unique();
  const attempts=old&&old.until_at>now?Math.min(old.attempts+1,max+1):1,until_at=old&&old.until_at>now?old.until_at:now+900000;
  if(old)await ctx.db.patch(old._id,{attempts,until_at});else await ctx.db.insert("lookup_limits",{bucket,attempts,until_at});
  return attempts<=max;
}
export const lookupCandidates=mutation({args:{...args,identifier:v.string(),referenceKey:v.string(),originKey:v.string()},handler:async(ctx,{secret,identifier,referenceKey,originKey})=>{
  guard(secret);
  if(!await allow(ctx,"lookup:client:"+originKey,25)||!await allow(ctx,"lookup:reference:"+referenceKey,8))return {limited:true,candidates:[]};
  const reference=await ctx.db.query("students").withIndex("by_reference",q=>q.eq("reference",identifier)).unique();
  const matric=await ctx.db.query("students").withIndex("by_matric",q=>q.eq("matric",identifier)).collect();
  const records=[...(reference?[reference]:[]),...matric.filter(s=>s.id!==reference?.id).sort((a,b)=>b.created_at.localeCompare(a.created_at))];
  return {limited:false,candidates:records.map(s=>({id:s.id,hash:s.code_hash}))};
}});
export const loginLimit=mutation({args:{...args,originKey:v.string(),emailKey:v.string()},handler:async(ctx,{secret,originKey,emailKey})=>{
  guard(secret);return await allow(ctx,"login:client:"+originKey,25)&&await allow(ctx,"login:email:"+emailKey,8);
}});
export const privateStatement=query({args:{...args,id:v.string(),codeHash:v.string()},handler:async(ctx,{secret,id,codeHash})=>{guard(secret);return statement(ctx,id,codeHash);}});
export const uploadUrl=mutation({args,handler:async(ctx,{secret})=>{guard(secret);return ctx.storage.generateUploadUrl();}});
export const receiptUrl=query({args:{...args,path:v.string()},handler:async(ctx,{secret,path})=>{
  guard(secret);
  if(!await ctx.db.query("ledger").withIndex("by_receipt",q=>q.eq("receipt",path)).first())return null;
  const id=ctx.db.system.normalizeId("_storage",path);return id?ctx.storage.getUrl(id):null;
}});
export const discardReceipt=mutation({args:{...args,path:v.string()},handler:async(ctx,{secret,path})=>{
  guard(secret);if(await ctx.db.query("ledger").withIndex("by_receipt",q=>q.eq("receipt",path)).first())return;
  const id=ctx.db.system.normalizeId("_storage",path);if(id)await ctx.storage.delete(id);
}});
