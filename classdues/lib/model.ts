export type Settings = {class_name:string; institution:string; contact:string; logo:string; partial:boolean; fund_tracking:boolean};
export type Session = {id:string; name:string; starts:string; ends:string; rate:number};
export type Student = {id:string; session_id:string; name:string; matric:string; reference:string; email:string|null; phone:string|null; active:boolean; created_at:string};
export type Month = {student_id:string; month:string; expected:number; paid:number; pending:number};
export type Campaign = {id:string; session_id:string; title:string; description:string; target:number; expected:number|null; starts:string; deadline:string; status:string};
export type Payment = {id:string; student_id:string; campaign_id:string|null; reference:string; paid_on:string; amount:number; status:string};
export type Allocation = {payment_id:string; student_id:string; month:string; amount:number};
export type Entry = {id:string; session_id:string; payment_id:string|null; reverses:string|null; amount:number; category:string; title:string; detail:string|null; fund:string; payee:string|null; method:string|null; reference:string|null; receipt:string|null; occurred:string; running:number; actor:string};
export type Snapshot = {today:string; settings:Settings; sessions:Session[]; students:Student[]; months:Month[]; campaigns:Campaign[]; payments:Payment[]; allocations:Allocation[]; ledger:Entry[]; audit:{id:number; action:string; actor:string; created_at:string; detail:{id:string; reason?:string}}[]};
export type Statement = {name:string; matric:string; reference:string; session:string; today:string; rate:number; months:Month[]; history:{date:string; reference:string; amount:number; campaign:string|null; months:string[]}[]};

const currency = new Intl.NumberFormat('en-NG',{style:'currency',currency:'NGN'});
export const money = (kobo:number) => currency.format(kobo / 100);
export const sum = <T,>(items:T[], value:(item:T)=>number) => items.reduce((total,item)=>total+value(item),0);
export const dueBalance = (month:Month) => Math.max(0,month.expected-month.paid);
export const monthName = (day:string) => new Intl.DateTimeFormat('en-GB',{month:'short',year:'numeric',timeZone:'UTC'}).format(new Date(day));
export function monthStatus(month:Month,today:string) {
  if (!dueBalance(month)) return 'Paid';
  if (month.pending) return 'Pending verification';
  if (month.paid) return 'Partially paid';
  return month.month.slice(0,7)<today.slice(0,7) ? 'Overdue' : 'Unpaid';
}

export const expenseCategories = ['Class events','Academic activities','Welfare','Transportation','Printing and stationery','Emergency expenses','Administrative expenses','Other expenses'] as const;
export const incomeCategories = ['Other income','Opening balance'] as const;

export type PublicStudentProgress = {
  id:string;
  name:string;
  paid_amount:number;
  expected_amount:number;
  pending_amount:number;
  remaining_amount:number;
  months_completed:number;
  months_total:number;
  progress:number;
  status:'Completed'|'Partially paid'|'Pending verification'|'Unpaid';
};
export type PublicDashboardSnapshot = {
  today:string;
  settings:Pick<Settings,'class_name'|'institution'|'contact'|'logo'>;
  session:{id:string;name:string;starts:string;ends:string;monthly_rate:number;months_total:number}|null;
  summary:{total_students:number;completed_students:number;total_expected_amount:number;total_paid_amount:number;
    total_pending_amount:number;total_outstanding_amount:number;overall_progress:number};
  students:PublicStudentProgress[];
};
