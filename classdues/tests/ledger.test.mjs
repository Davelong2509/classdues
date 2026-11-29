import { readFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { PGlite } from '@electric-sql/pglite';
import { pgcrypto } from '@electric-sql/pglite/contrib/pgcrypto';

test('ClassDues migration and financial workflow',async t=>{
  const db = await PGlite.create({extensions:{pgcrypto}});
  t.after(()=>db.close());
  const admin = randomUUID();
  const nonAdmin = randomUUID();
  await db.exec(`
    create role anon; create role authenticated; create role service_role;
    create schema auth; create table auth.users(id uuid primary key);
    create function auth.uid() returns uuid language sql stable as
      $$ select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
    grant usage on schema auth to anon,authenticated;
    create schema storage;
    create table storage.buckets(id text primary key,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);
    create table storage.objects(bucket_id text,name text);
    alter table storage.objects enable row level security;
    create function storage.foldername(name text) returns text[] language sql as $$ select string_to_array(name,'/') $$;
    insert into auth.users values('${admin}'),('${nonAdmin}');
  `);
  await db.exec(await readFile(new URL('../supabase/migrations/202611160001_classdues.sql',import.meta.url),'utf8'));
  await db.exec(await readFile(new URL('../supabase/migrations/202611290001_public_dashboard.sql',import.meta.url),'utf8'));
  await db.query('insert into public.administrators values ($1)',[admin]);
  async function role(name,user='') {
    await db.exec('reset role');
    await db.query("select set_config('request.jwt.claim.sub',$1,false)",[user]);
    await db.exec(`set role ${name}`);
  }
  const write = async (operation,data) => (await db.query('select public.classdues_write($1,$2) as result',[operation,data])).rows[0].result;
  const snapshot = async () => (await db.query('select public.classdues_snapshot() as result')).rows[0].result;
  const lookup = async (reference,code,client=randomUUID()) => (await db.query('select public.classdues_lookup($1,$2,$3) as result',[reference,code,client])).rows[0].result;
  const publicDashboard = async () => (await db.query('select public.classdues_public_dashboard() as result')).rows[0].result;
  const sid = randomUUID();
  const secondSession = randomUUID();
  const first = randomUUID();
  const second = randomUUID();
  const date = '2025-03-01';
  const general = {session:sid,date,fund:'General'};
  const payment = (addition={})=>({id:randomUUID(),student:first,amount:50000,date,reference:randomUUID(),verified:true,fund:'General',...addition});
  const expense = (addition={})=>({id:randomUUID(),...general,reference:randomUUID(),name:'Printing',amount:1000000,
    category:'Printing and stationery',detail:'Class handouts',payee:'Print shop',method:'Transfer',...addition});

  await t.test('administrator authorization and RLS',async ()=>{
    await role('anon');
    await assert.rejects(snapshot,/permission denied/);
    await assert.rejects(lookup('TEST','A'.repeat(24)),/permission denied/);
    await role('authenticated',nonAdmin);
    await assert.rejects(snapshot,/Administrator access required/);
    await assert.rejects(write('session',{id:sid}),/Administrator access required/);
    await role('authenticated',admin);
    await assert.rejects(db.query('select code_hash from public.students'),/permission denied/);
    await assert.rejects(db.query('delete from public.ledger'),/permission denied/);
  });

  let firstCode, secondCode, laterCode;
  await t.test('register 100 students with isolated reference and code',async ()=>{
    await write('session',{id:sid,name:'2025 session',starts:'2025-01-01',ends:'2025-12-31',amount:50000});
    for (let index=0;index<100;index++) {
      const id = index===0 ? first : index===1 ? second : randomUUID();
      const {code} = await write('student',{id,session:sid,name:`Student ${index+1}`,matric:`CLASS/${index+1}`,active:true,email:'',phone:''});
      if (index===0) firstCode=code;
      if (index===1) secondCode=code;
    }
    const data = await snapshot();
    assert.equal(data.students.length,100);
    assert.equal(new Set(data.students.map(student=>student.reference)).size,100);
    assert.ok(data.students.every(student=>!('code_hash' in student)));
    assert.match(firstCode,/^[A-F0-9]{24}$/);
  });

  await t.test('one month, six months, duplicate references and rollback',async ()=>{
    const single = payment();
    await write('payment',single);
    await write('payment',single);
    const advance = payment({student:second,amount:300000});
    await write('payment',advance);
    await assert.rejects(write('payment',payment({reference:single.reference})),/duplicate key/);
    await assert.rejects(write('payment',payment({amount:52500})),/Partial payments/);
    await assert.rejects(write('payment',payment({amount:1000000})),/exceeds available dues/);
    const data = await snapshot();
    assert.equal(data.allocations.filter(item=>item.payment_id===single.id).length,1);
    assert.equal(data.allocations.filter(item=>item.payment_id===advance.id).length,6);
    assert.equal(data.ledger.reduce((total,item)=>total+item.amount,0),350000);
    assert.equal(data.payments.length,2);
  });

  await t.test('pending contributions become income exactly once and retain their fund',async ()=>{
    const campaign = randomUUID();
    await write('campaign',{id:campaign,session:sid,name:'Class dinner',detail:'',amount:2000000,expected:500000,starts:'2025-01-01',ends:'2025-12-31'});
    const pending = payment({campaign,amount:500000,verified:false,fund:'Dinner'});
    await write('payment',pending);
    await write('payment',payment({campaign,student:second,amount:500000}));
    assert.equal((await snapshot()).ledger.filter(item=>item.category==='Special contributions').length,1);
    await write('verify',{id:pending.id});
    await write('verify',{id:pending.id});
    const rows = (await snapshot()).ledger.filter(item=>item.category==='Special contributions');
    assert.equal(rows.reduce((total,item)=>total+item.amount,0),1000000);
    assert.equal(rows.find(row=>row.id===pending.id).fund,'Dinner');
  });

  await t.test('expenditure, insufficient funds, correction and reconciled running balance',async ()=>{
    const outgoing = expense();
    await write('expense',outgoing);
    assert.equal((await snapshot()).ledger[0].running,350000);
    await assert.rejects(write('expense',expense({amount:350001})),/Insufficient available balance/);
    await write('reverse',{id:randomUUID(),transaction:outgoing.id,detail:'Reimbursed'});
    const data = await snapshot();
    assert.equal(data.ledger[0].running,1350000);
    assert.equal(data.ledger[0].running,data.ledger.reduce((total,item)=>total+item.amount,0));
    assert.ok(data.ledger.some(item=>item.id===outgoing.id));
    assert.ok(data.audit.some(row=>row.action==='reverse' && row.detail.reason==='Reimbursed'));
    await assert.rejects(write('reverse',{id:randomUUID(),transaction:outgoing.id,detail:'Duplicate'}),/duplicate key/);
  });

  await t.test('new session retains history and new rates preserve earlier allocations',async ()=>{
    await write('session',{id:secondSession,name:'Current session',starts:'2026-01-01',ends:'2029-12-31',amount:50000});
    const newcomer = randomUUID();
    laterCode = (await write('student',{id:newcomer,session:secondSession,name:'Returning student',matric:'CLASS/1',active:true,email:'',phone:''})).code;
    const future = '2029-01-01';
    await write('payment',payment({student:newcomer,month:future}));
    await write('rate',{id:secondSession,amount:75000});
    const data = await snapshot();
    assert.equal(data.sessions.length,2);
    assert.equal(data.months.find(item=>item.student_id===newcomer&&item.month===future).expected,50000);
    assert.equal(data.months.find(item=>item.student_id===newcomer&&item.month==='2029-02-01').expected,75000);
    assert.equal(data.months.find(item=>item.student_id===first&&item.month==='2025-01-01').paid,50000);
  });

  await t.test('public dashboard shows the active class roster without exposing private student details',async ()=>{
    await role('anon');
    const data = await publicDashboard();
    assert.equal(data.session.name,'Current session');
    assert.equal(data.session.months_total,48);
    assert.equal(data.summary.total_students,1);
    assert.equal(data.summary.total_paid_amount,50000);
    assert.equal(data.students.length,1);
    assert.equal(data.students[0].name,'Returning student');
    assert.equal(data.students[0].months_completed,1);
    assert.equal(data.students[0].months_total,48);
    assert.equal(data.students[0].status,'Partially paid');
    assert.ok(data.students[0].remaining_amount>0);
    assert.ok(data.students[0].progress>0 && data.students[0].progress<100);
    assert.equal('matric' in data.students[0],false);
    assert.equal('email' in data.students[0],false);
    assert.equal('phone' in data.students[0],false);
    assert.equal('code_hash' in data.students[0],false);
    await assert.rejects(db.query('select name from public.students'),/permission denied/);
  });

  await t.test('student lookup isolates records, supports historical matric and rate limits misses',async ()=>{
    const data = await snapshot();
    const reference = data.students.find(item=>item.id===first).reference;
    await role('service_role');
    const record = await lookup(reference,firstCode);
    assert.equal(record.name,'Student 1');
    assert.equal(record.history.length,2);
    assert.ok(record.history.every(item=>!('student_id' in item)));
    assert.equal(await lookup(reference,secondCode),null);
    assert.equal((await lookup('CLASS/1',firstCode)).name,'Student 1');
    assert.equal((await lookup('CLASS/1',laterCode)).name,'Returning student');
    for (let attempt=0;attempt<8;attempt++) assert.equal(await lookup('MISSING','A'.repeat(24)),null);
    assert.equal((await lookup('MISSING','A'.repeat(24))).limited,true);
  });
});
