import type { Settings, Month, PublicDashboardSnapshot, Statement } from "../lib/model";
import type { QueryCtx } from "./server";
export const defaultSettings: Settings = {class_name:"ClassDues",institution:"",contact:"",logo:"",partial:false,fund_tracking:false};
export function today() { return new Date(Date.now()+3600000).toISOString().slice(0,10); }
export const monthStart = (d:string) => d.slice(0,7)+"-01";
export function nextMonth(d:string) { const date = new Date(monthStart(d)); date.setUTCMonth(date.getUTCMonth()+1); return date.toISOString().slice(0,10); }
export function monthsBetween(starts:string,ends:string) {
  const result:string[]=[]; for (let d=monthStart(starts);d<=monthStart(ends);d=nextMonth(d)) result.push(d); return result;
}
export function clean<T extends {_id:unknown;_creationTime:number}>(doc:T) { const {_id,_creationTime,...row}=doc; return row; }
export function guard(secret:string) {
  const expected=process.env.CLASSDUES_SERVICE_SECRET;
  if (!expected || expected.length<32 || expected.length!==secret.length) throw new Error("Access denied.");
  let diff=0; for(let i=0;i<expected.length;i++) diff|=expected.charCodeAt(i)^secret.charCodeAt(i);
  if(diff) throw new Error("Access denied.");
}
export async function settings(ctx:QueryCtx) { const cfg=await ctx.db.query("settings").unique(); return cfg?clean(cfg):defaultSettings; }
export async function studentMonths(ctx:QueryCtx, student:{id:string;session_id:string}):Promise<Month[]> {
  const session=await ctx.db.query("sessions").withIndex("by_legacy_id",q=>q.eq("id",student.session_id)).unique();
  if(!session) throw new Error("Session unavailable.");
  const [rates,assessments,allocations,payments]=await Promise.all([
    ctx.db.query("dues_rates").withIndex("by_session",q=>q.eq("session_id",session.id)).collect(),
    ctx.db.query("assessments").withIndex("by_student",q=>q.eq("student_id",student.id)).collect(),
    ctx.db.query("allocations").withIndex("by_student",q=>q.eq("student_id",student.id)).collect(),
    ctx.db.query("payments").withIndex("by_student",q=>q.eq("student_id",student.id)).collect(),
  ]);
  const status=new Map(payments.map(p=>[p.id,p.status]));
  const expected=new Map(assessments.map(a=>[a.month,a.expected]));
  const totals=new Map<string,{paid:number;pending:number}>();
  for(const a of allocations) {
    const total=totals.get(a.month)??{paid:0,pending:0};
    if(status.get(a.payment_id)==="verified") total.paid+=a.amount;
    if(status.get(a.payment_id)==="pending") total.pending+=a.amount;
    totals.set(a.month,total);
  }
  return monthsBetween(session.starts,session.ends).map(month=>{
    const rate=rates.filter(r=>r.effective<=month).at(-1)?.rate;
    if(rate===undefined) throw new Error("Missing session dues rate.");
    return {student_id:student.id,month,expected:expected.get(month)??rate,...(totals.get(month)??{paid:0,pending:0})};
  });
}
export async function snapshot(ctx:QueryCtx) {
  const [cfg,sessions,students,campaigns,payments,allocations,ledger,audit]=await Promise.all([
    settings(ctx),ctx.db.query("sessions").collect(),ctx.db.query("students").collect(),ctx.db.query("campaigns").collect(),
    ctx.db.query("payments").collect(),ctx.db.query("allocations").collect(),ctx.db.query("ledger").withIndex("by_sequence").collect(),ctx.db.query("audit_log").withIndex("by_legacy_id").order("desc").collect(),
  ]);
  const running=new Map<string,number>();
  const entries=ledger.map(l=>{const balance=(running.get(l.session_id)??0)+l.amount;running.set(l.session_id,balance);return {...clean(l),running:balance};}).reverse();
  return {today:today(),settings:cfg,sessions:sessions.map(clean).sort((a,b)=>b.starts.localeCompare(a.starts)),
    students:students.map(s=>{const {code_hash,...row}=clean(s);return row;}).sort((a,b)=>a.name.localeCompare(b.name)),
    campaigns:campaigns.map(clean).sort((a,b)=>b.starts.localeCompare(a.starts)),payments:payments.map(clean).sort((a,b)=>b.created_at.localeCompare(a.created_at)),
    allocations:allocations.map(clean).sort((a,b)=>a.month.localeCompare(b.month)),months:(await Promise.all(students.map(s=>studentMonths(ctx,s)))).flat().sort((a,b)=>a.month.localeCompare(b.month)),ledger:entries,audit:audit.map(clean)};
}
export async function publicDashboard(ctx:QueryCtx):Promise<PublicDashboardSnapshot> {
  const {class_name,institution,contact,logo}=await settings(ctx);
  const current=today();
  const sessions=(await ctx.db.query("sessions").collect()).sort((a,b)=>b.starts.localeCompare(a.starts));
  const selected=sessions.find(s=>s.starts<=current&&s.ends>=current)??sessions[0];
  const roster=selected?(await ctx.db.query("students").withIndex("by_session_matric",q=>q.eq("session_id",selected.id)).collect()).filter(s=>s.active):[];
  const round=(paid:number,expected:number)=>expected?Math.round(Math.min(100,paid*100/expected)*10)/10:0;
  const students:PublicDashboardSnapshot["students"]=await Promise.all(roster.map(async s=>{
    const months=await studentMonths(ctx,s);const total=(key:"expected"|"paid"|"pending")=>months.reduce((a,m)=>a+m[key],0);
    const expected=total("expected"),paid=total("paid"),pending=total("pending");
    return {id:s.id,name:s.name,expected_amount:expected,paid_amount:paid,pending_amount:pending,remaining_amount:Math.max(0,expected-paid),months_total:months.length,
      months_completed:months.filter(m=>m.paid>=m.expected).length,progress:round(paid,expected),
      status:expected>0&&paid>=expected?"Completed":paid>0?"Partially paid":pending>0?"Pending verification":"Unpaid"};
  }));
  students.sort((a,b)=>a.name.localeCompare(b.name));
  const sum=(key:"expected_amount"|"paid_amount"|"pending_amount"|"remaining_amount")=>students.reduce((a,s)=>a+s[key],0);
  return {today:current,settings:{class_name,institution,contact,logo},session:selected?{id:selected.id,name:selected.name,starts:selected.starts,ends:selected.ends,monthly_rate:selected.rate,months_total:monthsBetween(selected.starts,selected.ends).length}:null,
    summary:{total_students:students.length,completed_students:students.filter(s=>s.status==="Completed").length,total_expected_amount:sum("expected_amount"),total_paid_amount:sum("paid_amount"),total_pending_amount:sum("pending_amount"),total_outstanding_amount:sum("remaining_amount"),overall_progress:round(sum("paid_amount"),sum("expected_amount"))},students};
}
export async function statement(ctx:QueryCtx, id:string, codeHash:string):Promise<Statement|null> {
  const student=await ctx.db.query("students").withIndex("by_legacy_id",q=>q.eq("id",id)).unique();
  if(!student||student.code_hash!==codeHash) return null;
  const session=await ctx.db.query("sessions").withIndex("by_legacy_id",q=>q.eq("id",student.session_id)).unique();
  if(!session)return null;
  const payments=(await ctx.db.query("payments").withIndex("by_student",q=>q.eq("student_id",id)).collect()).filter(p=>p.status==="verified").sort((a,b)=>b.paid_on.localeCompare(a.paid_on));
  const history=await Promise.all(payments.map(async p=>({date:p.paid_on,reference:p.reference,amount:p.amount,
    campaign:p.campaign_id?(await ctx.db.query("campaigns").withIndex("by_legacy_id",q=>q.eq("id",p.campaign_id!)).unique())?.title??null:null,
    months:(await ctx.db.query("allocations").withIndex("by_payment",q=>q.eq("payment_id",p.id)).collect()).map(a=>a.month)})));
  return {name:student.name,matric:student.matric,reference:student.reference,session:session.name,today:today(),rate:session.rate,months:(await studentMonths(ctx,student)).map(({student_id,...m})=>m),history};
}
