'use client';

import { useMemo,useState, type ReactNode } from 'react';
import { useRouter } from 'next/navigation';
import { Banknote, CalendarDays, ClipboardList, FileBarChart2, LayoutDashboard, LogOut, Settings2, Users, Wallet } from 'lucide-react';
import { mutate, signOut } from '@/app/actions';
import { ACCESS_CODE_SESSION_KEY, type GeneratedAccessCode, type GeneratedAccessCodePayload } from '@/lib/access-code';
import { dueBalance, expenseCategories, incomeCategories, money, monthName, monthStatus, sum, type Entry, type Snapshot, type Student } from '@/lib/model';
import { Brand } from './brand';
import { Chart } from './charts';
import { DataTable } from './data-table';
import { Editor, type Field } from './editor';
import { ExportButtons, workbookRows, type ReportRow } from './reports';
import { Button } from './ui/button';
import { Input } from './ui/input';

const tabs = [['Overview',LayoutDashboard],['Students',Users],['Monthly dues',CalendarDays],['Contributions',ClipboardList],['Ledger',Wallet],['Reports',FileBarChart2],['Settings',Settings2]] as const;
type Tab = (typeof tabs)[number][0];
type Option = [string,string];
const options = (items:readonly string[]):Option[] => items.map(item=>[item,item]);
const field = (name:string,label:string,type?:string,optional=false):Field => ({name,label,type,optional});
const select = (name:string,label:string,choices:Option[],optional=false):Field => ({name,label,options:choices,optional});
const amount = field('amount','Amount (₦)');
const detail = field('detail','Notes','textarea',true);
const date = field('date','Transaction date','date');
const reference = field('reference','Transaction reference');
const fund = field('fund','Fund');
const sessionFields = [field('name','Session name'),field('starts','Start date','date'),field('ends','End date','date'),field('amount','Monthly dues rate (₦)')];
const studentFields = [field('name','Full name'),field('matric','Matriculation number'),field('email','Email','email',true),field('phone','Phone','tel',true)];
const pill = (value:string) => <span className="pill" data-status={value}>{value}</span>;

export function Admin({data,email,initialTab}:{data:Snapshot;email:string;initialTab?:Tab}) {
  const [tab,setTab] = useState<Tab>(data.sessions.length?(initialTab || 'Overview'):'Settings');
  const [sessionId,setSession] = useState('');
  const active = data.sessions.find(session=>session.starts<=data.today&&session.ends>=data.today) ?? data.sessions[0];
  const session = data.sessions.find(item=>item.id===sessionId) ?? active;
  const sid = session?.id || '';
  const students = useMemo(()=>data.students.filter(student=>student.session_id===sid),[data.students,sid]);
  const members = useMemo(()=>new Map(students.map(student=>[student.id,student])),[students]);
  const ledger = useMemo(()=>data.ledger.filter(entry=>entry.session_id===sid),[data.ledger,sid]);
  const campaigns = data.campaigns.filter(campaign=>campaign.session_id===sid);
  const months = data.months.filter(month=>members.has(month.student_id));
  const payments = data.payments.filter(payment=>members.has(payment.student_id));
  const paymentsById = new Map(payments.map(payment=>[payment.id,payment]));
  const allocationsByPayment = new Map<string,typeof data.allocations>();
  const activityByMonth = new Map<string,typeof payments>();
  for (const allocation of data.allocations) {
    const payment = paymentsById.get(allocation.payment_id);
    if (!payment) continue;
    const allocations = allocationsByPayment.get(payment.id) || [];
    allocations.push(allocation);
    allocationsByPayment.set(payment.id,allocations);
    if (payment.status==='void') continue;
    const key = `${allocation.student_id}/${allocation.month}`;
    const activity = activityByMonth.get(key) || [];
    activity.push(payment);
    activityByMonth.set(key,activity);
  }
  const monthly = months.map(month=>{
    const student = members.get(month.student_id)!;
    const activity = activityByMonth.get(`${student.id}/${month.month}`) || [];
    return {student:student.name,matric:student.matric,month:month.month,expected:month.expected,paid:month.paid,
      status:monthStatus(month,data.today),date:activity.map(payment=>payment.paid_on).join(', '),
      reference:activity.map(payment=>payment.reference).join(', ')};
  });
  const campaignReport = campaigns.map(item=>{
    const paid = payments.filter(payment=>payment.campaign_id===item.id&&payment.status==='verified');
    const totals = new Map<string,number>();
    for (const payment of paid) totals.set(payment.student_id,(totals.get(payment.student_id) || 0)+payment.amount);
    const eligible = students.filter(student=>student.active || totals.has(student.id));
    const reached = eligible.filter(student=>(totals.get(student.id) || 0)>=(item.expected || 1)).length;
    const collected = sum(paid,payment=>payment.amount);
    return {...item,collected,reached,unpaid:eligible.length-reached,outstanding:Math.max(0,item.target-collected),expectedTotal:item.expected ? item.expected*eligible.length : item.target};
  });
  const totalByCategory = (category:string) => sum(ledger.filter(entry=>entry.category===category),entry=>entry.amount);
  const expense = (entry:Entry) => entry.payment_id===null && (expenseCategories as readonly string[]).includes(entry.category);
  const entryType = (entry:Entry) => expense(entry)?'Expenditure':'Income';
  const totals = {income:sum(ledger.filter(entry=>!expense(entry)),entry=>entry.amount),
    spent:-sum(ledger.filter(expense),entry=>entry.amount),balance:sum(ledger,entry=>entry.amount)};
  const dueNow = months.filter(month=>month.month.slice(0,7)<=data.today.slice(0,7));
  const behind = new Set(dueNow.filter(month=>dueBalance(month)&&members.get(month.student_id)?.active).map(month=>month.student_id));
  const studentOptions:Option[] = students.filter(student=>student.active).map(student=>[student.id,`${student.name} · ${student.matric}`]);
  const campaignOptions:Option[] = campaigns.filter(campaign=>campaign.status==='Active').map(campaign=>[campaign.id,campaign.title]);
  const financialDefaults = {session:sid,date:data.today,fund:'General',detail:''};
  const reversed = new Set(ledger.map(entry=>entry.reverses));
  const [from,setFrom] = useState('');
  const [to,setTo] = useState('');
  const [category,setCategory] = useState('');
  const [direction,setDirection] = useState('');
  const [state,setState] = useState('');
  const [monthFilter,setMonthFilter] = useState('');
  const [studentFilter,setStudentFilter] = useState('');
  const [report,setReport] = useState('Financial ledger');
  const filteredLedger = ledger.filter(entry=>(!from || entry.occurred>=from)&&(!to || entry.occurred<=to)&&
    (!category || entry.category===category)&&(!direction || entryType(entry)===direction)&&(!monthFilter || entry.occurred.startsWith(monthFilter)));
  const filteredMonthly = monthly.filter(row=>(!monthFilter || row.month.startsWith(monthFilter))&&(!state||row.status===state)&&
    (!studentFilter||row.matric===studentFilter)&&(!from||row.month>=from.slice(0,7)+'-01')&&(!to||row.month<=to));
  const recentColumns = [
    {accessorKey:'occurred',header:'Date'},{accessorKey:'title',header:'Transaction'},{accessorKey:'category',header:'Category'},
    {accessorKey:'amount',header:'Amount',cell:({row}:{row:{original:Entry}})=><span className={row.original.amount<0?'text-red-800':'text-green-800'}>{money(row.original.amount)}</span>},
  ];
  const ledgerColumns = [...recentColumns,{accessorKey:'fund',header:'Fund'},
    {accessorKey:'running',header:'Running balance',cell:({row}:{row:{original:Entry}})=>money(row.original.running)},
    {accessorKey:'actor',header:'Recorded by'},
    {id:'details',header:'Details',cell:({row}:{row:{original:Entry}})=>{
      const item = row.original;
      return <details><summary>View</summary><p>{item.id}</p><p>{item.payee} {item.method}</p><p>{item.reference}</p><p>{item.detail}</p>
        {item.receipt&&<a className="font-semibold text-blue-800 underline" href={`/api/receipt?path=${encodeURIComponent(item.receipt)}`}>Download receipt</a>}
        {!item.reverses && !reversed.has(item.id) && <Editor title="Reverse transaction" operation="reverse" defaults={{transaction:item.id}}
          fields={[field('detail','Reversal reason','textarea')]} confirm/>}
      </details>;
    }},
  ];
  const monthColumns = [{accessorKey:'student',header:'Student'},{accessorKey:'matric',header:'Matric no.'},
    {accessorKey:'month',header:'Month',cell:({row}:{row:{original:(typeof monthly)[number]}})=>monthName(row.original.month)},
    {accessorKey:'expected',header:'Expected',cell:({row}:{row:{original:(typeof monthly)[number]}})=>money(row.original.expected)},
    {accessorKey:'paid',header:'Paid',cell:({row}:{row:{original:(typeof monthly)[number]}})=>money(row.original.paid)},
    {accessorKey:'status',header:'Status',cell:({row}:{row:{original:(typeof monthly)[number]}})=>pill(row.original.status)},
    {accessorKey:'date',header:'Payment date'},{accessorKey:'reference',header:'Reference'}];
  const monthlyTrend = [...new Set(ledger.map(entry=>entry.occurred.slice(0,7)))].sort().map(key=>{
    const entries = ledger.filter(entry=>entry.occurred.startsWith(key));
    return {name:monthName(`${key}-01`),Income:sum(entries.filter(entry=>!expense(entry)),entry=>entry.amount),
      Expenditure:-sum(entries.filter(expense),entry=>entry.amount)};
  });
  const duesTrend = [...new Set(dueNow.map(item=>item.month))].map(key=>{
    const rows = dueNow.filter(item=>item.month===key);
    return {name:monthName(key),Expected:sum(rows,item=>item.expected),Collected:sum(rows,item=>item.paid)};
  });
  const postPayment = (contribution=false) => <Editor title={contribution?'Record contribution':'Record dues payment'} operation="payment"
    defaults={{date:data.today,fund:'General',verified:true,campaign:'',month:''}}
    fields={[select('student','Student',studentOptions),...(contribution?[select('campaign','Campaign',campaignOptions)]:[field('month','Start month (earliest unpaid by default)','month',true)]),
      amount,date,reference,fund,field('verified','Mark verified','checkbox')]}/>;
  const paymentHistory = (contribution=false) => <DataTable label="payments" rows={payments.filter(payment=>Boolean(payment.campaign_id)===contribution).map(payment=>({
    ...payment,name:members.get(payment.student_id)?.name,campaign:campaigns.find(item=>item.id===payment.campaign_id)?.title,
    months:(allocationsByPayment.get(payment.id)||[]).map(item=>monthName(item.month)).join(', '),
  }))} columns={[
    {accessorKey:'name',header:'Student'},{accessorKey:contribution?'campaign':'months',header:contribution?'Campaign':'Allocated months'},
    {accessorKey:'paid_on',header:'Date'},{accessorKey:'reference',header:'Reference'},
    {accessorKey:'amount',header:'Amount',cell:({getValue})=>money(Number(getValue()))},
    {accessorKey:'status',header:'Status',cell:({getValue})=>pill(String(getValue()))},
    {id:'actions',header:'Actions',cell:({row})=>row.original.status==='pending'&&<div className="grid gap-2">
      <Editor operation="verify" title="Verify payment" defaults={{id:row.original.id}} fields={[]} confirm/>
      <Editor operation="voidPending" title="Void pending payment" defaults={{id:row.original.id}} fields={[field('detail','Reason')]} confirm/>
    </div>},
  ]}/>;
  const financialFilters = <div className="grid gap-3 sm:grid-cols-3 lg:grid-cols-5">
    <label>From<Input type="date" value={from} onChange={event=>setFrom(event.target.value)}/></label>
    <label>To<Input type="date" value={to} onChange={event=>setTo(event.target.value)}/></label>
    <label>Month<Input type="month" value={monthFilter} onChange={event=>setMonthFilter(event.target.value)}/></label>
    <Filter label="Category" value={category} change={setCategory} items={options([...new Set(ledger.map(entry=>entry.category))])}/>
    <Filter label="Type" value={direction} change={setDirection} items={options(['Income','Expenditure'])}/>
  </div>;
  const monthlyFilters = <div className="grid gap-3 sm:grid-cols-3">
    <label>Month<Input type="month" value={monthFilter} onChange={event=>setMonthFilter(event.target.value)}/></label>
    <Filter label="Status" value={state} change={setState} items={options(['Paid','Partially paid','Pending verification','Unpaid','Overdue'])}/>
    <Filter label="Student" value={studentFilter} change={setStudentFilter} items={students.map(item=>[item.matric,`${item.name} · ${item.matric}`])}/>
  </div>;

  let body:ReactNode;
  switch (tab) {
    case 'Overview':
      body = <>
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
          <Metric name="Available balance" value={money(totals.balance)} primary/>
          <Metric name="Monthly dues collected" value={money(totalByCategory('Monthly dues'))}/>
          <Metric name="Contributions collected" value={money(totalByCategory('Special contributions'))}/>
          <Metric name="Other income" value={money(totalByCategory('Other income'))}/>
          <Metric name="Withdrawals and spending" value={money(totals.spent)}/>
        </div>
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
          <Metric name="Registered students" value={students.length}/><Metric name="Active students" value={students.filter(item=>item.active).length}/>
          <Metric name="Inactive students" value={students.filter(item=>!item.active).length}/>
          <Metric name="Fully up to date" value={students.filter(item=>item.active&&!behind.has(item.id)).length}/>
          <Metric name="With outstanding dues" value={behind.size}/>
        </div>
        <div className="grid gap-4 xl:grid-cols-2">
          <Chart title="Monthly income and expenditure" rows={monthlyTrend} columns={[[ 'Income','#158257'],['Expenditure','#b9324a']]}/>
          <Chart title="Monthly dues collection" rows={duesTrend} columns={[[ 'Expected','#94a3b8'],['Collected','#2463cc']]}/>
          <Chart title="Contribution performance" rows={campaignReport.map(item=>({name:item.title,Target:item.target,Collected:item.collected}))}
            columns={[[ 'Target','#94a3b8'],['Collected','#158257']]}/>
        </div>
        <Panel title="Recent transactions"><DataTable columns={recentColumns} rows={ledger.slice(0,8)} label="transactions"/></Panel>
      </>;
      break;
    case 'Students':
      body = <>
        <Panel title="Manage students"><Editor operation="student" title="Register student" defaults={{session:sid,email:'',phone:'',active:true}} fields={studentFields}/>
          <ImportStudents session={sid}/>
        </Panel>
        <Panel title="Student directory">
          <ExportButtons title="Student directory" rows={students.map(item=>({Name:item.name,Matriculation:item.matric,Reference:item.reference,Email:item.email || '',Phone:item.phone || '',Status:item.active?'Active':'Inactive'}))}/>
          <DataTable label="students" rows={students} columns={[
            {accessorKey:'name',header:'Name'},{accessorKey:'matric',header:'Matric no.'},{accessorKey:'reference',header:'Student reference'},
            {accessorKey:'active',header:'Status',cell:({getValue})=>pill(getValue()?'Active':'Inactive')},
            {id:'profile',header:'Profile',cell:({row})=>{
              const item = row.original;
              const history = payments.filter(payment=>payment.student_id===item.id&&payment.status==='verified');
              return <details><summary>View profile</summary>
                <p className="my-2">Registered {item.created_at.slice(0,10)} · Verified payments {money(sum(history,payment=>payment.amount))}</p>
                <ExportButtons title={`Payment statement - ${item.name}`} rows={history.map(payment=>({Date:payment.paid_on,Reference:payment.reference,Amount_NGN:payment.amount/100,Type:payment.campaign_id?'Contribution':'Dues'}))}/>
                <Editor title="Update student" operation="student" fields={[...studentFields,field('active','Active student','checkbox')]}
                  defaults={{id:item.id,session:item.session_id,name:item.name,matric:item.matric,email:item.email||'',phone:item.phone||'',active:item.active}}/>
                <Editor title="Reset access code" operation="reset" defaults={{id:item.id}} codeStudent={{name:item.name,matric:item.matric}} fields={[]} confirm/>
              </details>;
            }},
          ]}/>
        </Panel></>;
      break;
    case 'Monthly dues':
      body = <><Panel title="Record monthly dues">{postPayment()}</Panel>
        <Panel title="Monthly assessments">{monthlyFilters}<DataTable label="assessments" columns={monthColumns} rows={filteredMonthly}/></Panel>
        <Panel title="Dues payment history">{paymentHistory()}</Panel></>;
      break;
    case 'Contributions':
      body = <><Panel title="Manage contributions">
        <Editor title="Create campaign" operation="campaign" defaults={{session:sid,detail:'',expected:''}}
          fields={[field('name','Campaign title'),detail,field('amount','Target (₦)'),field('expected','Expected per student (₦)',undefined,true),
            field('starts','Start date','date'),field('ends','Deadline','date')]}/>
        {postPayment(true)}
      </Panel>
      <Panel title="Campaign performance"><DataTable label="campaigns" rows={campaignReport} columns={[
        {accessorKey:'title',header:'Campaign',cell:({row})=><><strong>{row.original.title}</strong><div className="muted">{row.original.description}</div></>},
        {accessorKey:'target',header:'Target',cell:({getValue})=>money(Number(getValue()))},
        {accessorKey:'expectedTotal',header:'Expected',cell:({getValue})=>money(Number(getValue()))},
        {accessorKey:'collected',header:'Collected',cell:({getValue})=>money(Number(getValue()))},
        {accessorKey:'outstanding',header:'Outstanding',cell:({getValue})=>money(Number(getValue()))},
        {accessorKey:'reached',header:'Students paid'},{accessorKey:'unpaid',header:'Still due'},
        {accessorKey:'deadline',header:'Deadline'},{accessorKey:'status',header:'Status',cell:({getValue})=>pill(String(getValue()))},
        {id:'manage',header:'Manage',cell:({row})=><Editor title="Change status" operation="campaignStatus" defaults={{id:row.original.id,status:row.original.status}}
          fields={[select('status','Status',options(['Active','Completed','Cancelled']))]}/>},
      ]}/></Panel>
      <Panel title="Contribution payment history">{paymentHistory(true)}</Panel></>;
      break;
    case 'Ledger':
      body = <><Panel title="Record a transaction">
        <Editor title="Record other income or opening balance" operation="income" defaults={financialDefaults}
          fields={[field('name','Title'),amount,select('category','Category',options(incomeCategories)),date,reference,fund,detail]}/>
        <Editor title="Record expenditure" operation="expense" defaults={financialDefaults}
          fields={[field('name','Expense title'),amount,select('category','Category',options(expenseCategories)),date,reference,fund,
            field('payee','Payee'),field('method','Payment method'),field('detail','Reason','textarea'),field('attachment','Supporting receipt (optional)','file',true)]}/>
      </Panel>
      <Panel title="Financial transactions">{financialFilters}<DataTable label="transactions" rows={filteredLedger} columns={ledgerColumns}/></Panel></>;
      break;
    case 'Reports': {
      let rows:ReportRow[];
      let summary:ReportRow[] = [];
      if (['Monthly dues','Outstanding dues','Paid dues'].includes(report)) {
        rows = filteredMonthly.filter(item=>report==='Monthly dues'||(report==='Paid dues'?item.paid>=item.expected:(item.paid<item.expected&&item.month.slice(0,7)<=data.today.slice(0,7))))
          .map(item=>({Student:item.student,Matriculation:item.matric,Month:item.month,Expected_NGN:item.expected/100,Paid_NGN:item.paid/100,Status:item.status,Reference:item.reference}));
      } else if (report==='Contribution campaigns') {
        rows = campaignReport.filter(item=>(!from||item.deadline>=from)&&(!to||item.starts<=to))
          .map(item=>({Campaign:item.title,Target_NGN:item.target/100,Expected_NGN:item.expectedTotal/100,Collected_NGN:item.collected/100,Outstanding_NGN:item.outstanding/100,Students_paid:item.reached,Students_due:item.unpaid}));
      } else if (report==='Advance payments' || report==='Individual payment history') {
        rows = payments.filter(item=>item.status==='verified'&&(!from||item.paid_on>=from)&&(!to||item.paid_on<=to)&&
          (!monthFilter||item.paid_on.startsWith(monthFilter))&&(!studentFilter||members.get(item.student_id)?.matric===studentFilter))
          .flatMap(item=>{
            const allocated = allocationsByPayment.get(item.id) || [];
            if (report==='Advance payments' && allocated.length<2) return [];
            return [{Student:members.get(item.student_id)?.name||'',Date:item.paid_on,Reference:item.reference,Amount_NGN:item.amount/100,
              Type:item.campaign_id ? campaigns.find(campaign=>campaign.id===item.campaign_id)?.title || 'Contribution' : 'Monthly dues',
              Months:allocated.map(allocation=>monthName(allocation.month)).join(', ')}];
          });
      } else {
        const items = report==='Expense breakdown' ? filteredLedger.filter(expense):filteredLedger;
        rows = report==='Expense breakdown' ? [...new Set(items.map(item=>item.category))].map(key=>({
          Category:key,Expenditure_NGN:-sum(items.filter(item=>item.category===key),item=>item.amount)/100,
        })) : report==='Monthly financial summary' ? [...new Set(items.map(item=>item.occurred.slice(0,7)))].sort().map(key=>{
          const group = items.filter(item=>item.occurred.startsWith(key));
          return {Month:key,Income_NGN:sum(group.filter(item=>!expense(item)),item=>item.amount)/100,
            Expenditure_NGN:-sum(group.filter(expense),item=>item.amount)/100,Net_NGN:sum(group,item=>item.amount)/100};
        }) : items.map(item=>({Date:item.occurred,Transaction:item.title,Category:item.category,Fund:item.fund,Amount_NGN:item.amount/100,
          Running_balance_NGN:item.running/100,Recorded_by:item.actor,Transaction_ID:item.id}));
        summary = [{Income_NGN:sum(items.filter(item=>!expense(item)),item=>item.amount)/100,
          Expenditure_NGN:-sum(items.filter(expense),item=>item.amount)/100,Net_NGN:sum(items,item=>item.amount)/100,Session_balance_NGN:totals.balance/100}];
      }
      body = <Panel title="Generate a report">
        <Filter label="Report" value={report} change={setReport} items={options(['Financial ledger','Monthly financial summary','Expense breakdown','Monthly dues','Outstanding dues','Paid dues','Advance payments','Contribution campaigns','Individual payment history'])} optional={false}/>
        {financialFilters}
        {['Monthly dues','Outstanding dues','Paid dues','Advance payments','Individual payment history'].includes(report)&&
          <Filter label="Student" value={studentFilter} change={setStudentFilter} items={students.map(item=>[item.matric,item.name])}/>}
        <ExportButtons key={report} title={`${report} - ${session?.name || 'ClassDues'}`} rows={rows} summary={summary}/>
        {summary.length>0 && <div className="flex flex-wrap gap-4">{Object.entries(summary[0]).map(([label,value])=><span key={label}><strong>{label.replace('_NGN','').replaceAll('_',' ')} </strong>{money(Number(value)*100)}</span>)}</div>}
        <DataTable label="report rows" rows={rows} columns={Object.keys(rows[0] || {Result:''}).map(key=>({accessorKey:key,header:key.replaceAll('_',' ')}))}/>
      </Panel>;
      break;
    }
    case 'Settings':
      body = <><Panel title="Academic sessions">
        <Editor title="Create academic session" operation="session" fields={sessionFields} defaults={{amount:'500'}} initiallyOpen={!session}/>
        {session&&<Editor title="Change future monthly dues rate" operation="rate" defaults={{id:session.id,amount:String(session.rate/100)}} fields={[amount]}>
          <p className="muted text-sm">Changes take effect for future months. Existing allocations keep their assessed rate.</p>
        </Editor>}
        <DataTable rows={data.sessions} label="sessions" columns={[{accessorKey:'name',header:'Session'},{accessorKey:'starts',header:'Start'},
          {accessorKey:'ends',header:'End'},{accessorKey:'rate',header:'Rate',cell:({getValue})=>money(Number(getValue()))}]}/>
      </Panel>
      <Panel title="Class settings">
        <Editor title="Save class settings" operation="settings" fields={[field('name','Class name'),field('institution','Institution',undefined,true),
          field('contact','Student support contact',undefined,true),field('logo','Logo URL (HTTPS)','url',true),
          field('partial','Enable partial dues payments','checkbox'),field('fundTracking','Enforce fund-level balances','checkbox')]}
          defaults={{name:data.settings.class_name,institution:data.settings.institution,contact:data.settings.contact,
            logo:data.settings.logo,partial:data.settings.partial,fundTracking:data.settings.fund_tracking}}/>
        <p className="muted text-sm">Currency · Nigerian Naira (NGN)</p>
      </Panel>
      <Panel title="Audit history"><DataTable rows={data.audit} label="audit records" columns={[
        {accessorKey:'created_at',header:'Date'},{accessorKey:'actor',header:'Administrator'},{accessorKey:'action',header:'Action'},
        {accessorFn:item=>item.detail.id,header:'Record ID'},{accessorFn:item=>item.detail.reason,header:'Reason'},
      ]}/></Panel></>;
      break;
  }
  return <div className="min-h-screen lg:grid lg:grid-cols-[235px_minmax(0,1fr)]">
    <aside className="bg-[#102039] px-4 py-5 text-white lg:sticky lg:top-0 lg:flex lg:h-screen lg:flex-col">
      <Brand name={data.settings.class_name} institution={data.settings.institution} logo={data.settings.logo}/>
      <nav aria-label="Administrator navigation" className="mt-6 flex gap-1 overflow-x-auto lg:grid">
        {tabs.map(([name,Icon])=><button key={name} type="button" aria-current={tab===name?'page':undefined}
          onClick={()=>{setTab(name);setFrom('');setTo('');setCategory('');setDirection('');setMonthFilter('');setStudentFilter('');setState('');}}
          className={`flex items-center gap-2 whitespace-nowrap rounded-lg px-3 py-2.5 text-left text-sm font-medium ${tab===name?'bg-[#244867] text-white':'text-slate-200 hover:bg-slate-700'}`}><Icon size={17}/>{name}</button>)}
      </nav>
      <form action={signOut} className="mt-4 border-t border-slate-600 pt-3 lg:mt-auto">
        <p className="truncate text-xs text-slate-300">{email}</p>
        <button className="mt-2 flex items-center gap-2 text-sm font-semibold"><LogOut size={16}/> Sign out</button>
      </form>
    </aside>
    <main className="min-w-0 px-4 py-6 sm:px-7">
      <header className="mb-6 flex flex-wrap items-end justify-between gap-4">
        <div><p className="mb-1 flex items-center gap-1 text-sm font-semibold text-blue-800"><Banknote size={16}/> Class finance</p><h1>{tab}</h1></div>
        {session&&<Filter label="Academic session" value={sid} change={value=>{setSession(value);setStudentFilter('');setCategory('');}}
          items={data.sessions.map(item=>[item.id,item.id===active?.id?`${item.name} (current)`:item.name])} optional={false}/>}
      </header>
      <div className="grid gap-4" key={`${tab}-${sid}`}>
        {!session && tab!=='Settings' ? <Panel title="Create an academic session to get started"><Button onClick={()=>setTab('Settings')}>Open settings</Button></Panel> : body}
      </div>
    </main>
  </div>;
}

function Panel({title,children}:{title:string;children:ReactNode}) {
  return <section className="panel grid min-w-0 gap-4"><h2>{title}</h2>{children}</section>;
}
function Metric({name,value,primary=false}:{name:string;value:string|number;primary?:boolean}) {
  return <div className={`rounded-xl border p-4 ${primary?'border-blue-900 bg-[#102039] text-white':'border-slate-200 bg-white'}`}>
    <p className={`text-sm ${primary?'text-slate-200':'muted'}`}>{name}</p><p className="mt-2 break-words text-xl font-bold">{value}</p>
  </div>;
}
function Filter({label,value,change,items,optional=true}:{label:string;value:string;change:(value:string)=>void;items:Option[];optional?:boolean}) {
  return <label>{label}<select className="field" value={value} onChange={event=>change(event.target.value)}>
    {optional&&<option value="">All</option>}{items.map(([key,text])=><option key={key} value={key}>{text}</option>)}
  </select></label>;
}
function ImportStudents({session}:{session:string}) {
  const router = useRouter();
  const [file,setFile] = useState<File>();
  const [busy,setBusy] = useState(false);
  const [isOpen,setIsOpen] = useState(false);
  const [refreshPending,setRefreshPending] = useState(false);
  const [result,setResult] = useState<{name:string;matric:string;code:string;error:string}[]>([]);
  const [error,setError] = useState('');

  async function submit() {
    if (!file || !window.confirm('Import students into this academic session?')) return;
    setBusy(true);
    setError('');
    setResult([]);
    try {
      if (file.size>2_000_000) throw new Error('Choose a file under 2 MB.');
      const [headers,...rows] = await workbookRows(file);
      const keys = headers?.map(header=>header.replace(/^\uFEFF/,'').trim().toLowerCase()) || [];
      const index = (names:string[]) => keys.findIndex(key=>names.includes(key));
      const nameAt = index(['name','full name']);
      const matricAt = index(['matric','matriculation','matriculation number']);
      if (nameAt<0 || matricAt<0) throw new Error('Include Name and Matriculation columns.');
      const populated = rows.filter(row=>row.some(value=>value.trim()));
      if (populated.length>500) throw new Error('Import up to 500 students per file.');
      if (!populated.length) throw new Error('No student rows were found.');

      const outcomes:{name:string;matric:string;code:string;error:string}[] = [];
      for (const row of populated) {
        const name = row[nameAt] || '';
        const matric = row[matricAt] || '';
        const response = await mutate('student',{id:crypto.randomUUID(),session,name,matric,active:true,
          email:row[index(['email'])] || '',phone:row[index(['phone'])] || ''}).catch(()=>({error:'Connection failed.',code:undefined}));
        outcomes.push({name,matric,code:response.code || '',error:response.error || ''});
      }

      const generated:GeneratedAccessCode[] = outcomes.filter(item=>item.code).map(item=>({
        code:item.code,studentName:item.name,matric:item.matric,action:'Student registered',
      }));
      if (generated.length) {
        const payload:GeneratedAccessCodePayload = {
          codes:generated,
          summary:{imported:generated.length,failed:outcomes.length-generated.length},
        };
        try {
          window.sessionStorage.setItem(ACCESS_CODE_SESSION_KEY,JSON.stringify(payload));
          window.location.assign('/admin/access-code');
          return;
        } catch {
          setError('The secure access-code page could not be opened. Keep this section open and copy the generated codes from the results below.');
        }
      }
      setResult(outcomes);
      setIsOpen(true);
      setRefreshPending(true);
    } catch (failure) {
      setError(failure instanceof Error?failure.message:'Could not import this file.');
    } finally {
      setBusy(false);
    }
  }

  return <details className="rounded-lg border border-slate-200 p-3" open={isOpen} onToggle={event=>{
    const nextOpen = event.currentTarget.open;
    setIsOpen(nextOpen);
    if (!nextOpen && refreshPending) { setRefreshPending(false); router.refresh(); }
  }}><summary className="font-semibold" onClick={event=>{if (result.length && refreshPending) event.preventDefault();}}>Import students</summary>
    <p className="muted my-2 text-sm">Use a CSV or XLSX with Name and Matriculation columns. Email and Phone are optional.</p>
    <Input aria-label="Student import file" type="file" accept=".csv,.xlsx" disabled={busy} onChange={event=>setFile(event.target.files?.[0])}/>
    <Button type="button" className="my-2" disabled={!file||busy} onClick={()=>void submit()}>{busy?`Importing · ${result.length} processed`:'Import students'}</Button>
    {error&&<p role="alert" className="text-red-800">{error}</p>}
    {result.length>0&&<div className="grid gap-2"><p role="status">Keep new access codes private. {result.filter(item=>item.code).length} students registered. Copy the codes before closing this section.</p>
      <DataTable label="import results" rows={result} columns={[{accessorKey:'name',header:'Name'},{accessorKey:'matric',header:'Matriculation'},
        {accessorKey:'code',header:'Access code'},{accessorKey:'error',header:'Error'}]}/>
      <Button type="button" variant="outline" className="justify-self-start" onClick={()=>{
        setIsOpen(false);
        if (refreshPending) { setRefreshPending(false); router.refresh(); }
      }}>Done and refresh student list</Button>
    </div>}
  </details>;
}
