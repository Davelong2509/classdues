import { readFile,writeFile } from 'node:fs/promises';
import { ConvexHttpClient } from 'convex/browser';
import { makeFunctionReference } from 'convex/server';
import { zipSync,strToU8 } from 'fflate';

const [source,destination]=process.argv.slice(2);
if(!source||!destination||!destination.endsWith('.zip'))throw new Error('Usage: node --env-file=.env.local scripts/prepare-import.mjs private-backup.json private-import.zip');
const data=JSON.parse(await readFile(source,'utf8'));
const tables=['settings','sessions','dues_rates','students','assessments','campaigns','payments','allocations','ledger','audit_log'];
for(const table of tables){
  if(!Array.isArray(data[table]))throw new Error('Missing export table: '+table);
  for(const row of data[table])for(const value of Object.values(row)){
    if(typeof value==='number'&&!Number.isSafeInteger(value))throw new Error('Non-safe integer found in '+table);
  }
}
if(data.settings.length!==1)throw new Error('Expected exactly one settings row.');
const ids=table=>new Set(data[table].map(row=>row.id));
const sessions=ids('sessions'),students=ids('students'),payments=ids('payments'),campaigns=ids('campaigns'),ledger=ids('ledger');
const ensure=(condition,message)=>{if(!condition)throw new Error(message);};
for(const table of ['sessions','students','payments','campaigns','ledger','audit_log'])ensure(ids(table).size===data[table].length,'Duplicate IDs: '+table);
for(const row of data.students)ensure(sessions.has(row.session_id)&&/^\$2[aby]\$\d{2}\$[./A-Za-z0-9]{53}$/.test(row.code_hash),'Invalid student session or access-code hash.');
for(const row of data.dues_rates)ensure(sessions.has(row.session_id),'Invalid dues rate session.');
for(const row of data.assessments)ensure(students.has(row.student_id),'Invalid assessment student.');
for(const row of data.campaigns)ensure(sessions.has(row.session_id),'Invalid campaign session.');
for(const row of data.payments)ensure(students.has(row.student_id)&&(!row.campaign_id||campaigns.has(row.campaign_id)),'Invalid payment relation.');
for(const row of data.allocations)ensure(students.has(row.student_id)&&payments.has(row.payment_id),'Invalid allocation relation.');
for(const row of data.ledger)ensure(sessions.has(row.session_id)&&(!row.payment_id||payments.has(row.payment_id))&&(!row.reverses||ledger.has(row.reverses)),'Invalid ledger relation.');
const adminRows=data.administrators??[];
const adminMap=Object.fromEntries(adminRows.filter(row=>row.email&&/^\$2[aby]\$\d{2}\$[./A-Za-z0-9]{53}$/.test(row.hash??'')).map(row=>[row.email.toLowerCase(),row.hash]));
const receiptMap=new Map();
const receipts=data.ledger.filter(row=>row.receipt);
if(receipts.length){
  const origin=process.env.SUPABASE_EXPORT_URL,sourceKey=process.env.SUPABASE_EXPORT_SERVICE_KEY;
  const convexUrl=process.env.NEXT_PUBLIC_CONVEX_URL,secret=process.env.CLASSDUES_SERVICE_SECRET;
  if(!origin||!sourceKey||!convexUrl||!secret)throw new Error('Receipts require the source Supabase URL/service key and destination Convex URL/service secret.');
  const db=new ConvexHttpClient(convexUrl),upload=makeFunctionReference('ledger:uploadUrl');
  for(const row of receipts){
    if(receiptMap.has(row.receipt)){row.receipt=receiptMap.get(row.receipt);continue;}
    const sourcePath=row.receipt;
    const url=new URL('/storage/v1/object/authenticated/classdues-receipts/'+sourcePath.split('/').map(encodeURIComponent).join('/'),origin);
    const response=await fetch(url,{headers:{Authorization:'Bearer '+sourceKey,apikey:sourceKey}});
    if(!response.ok)throw new Error('Could not download an existing receipt; no data import archive was written.');
    const blob=await response.blob(),type=blob.type.split(';')[0];
    ensure(blob.size<=3145728&&['application/pdf','image/png','image/jpeg'].includes(type),'Receipt exceeds limits or has unexpected file type.');
    const uploadUrl=await db.mutation(upload,{secret});
    const result=await fetch(uploadUrl,{method:'POST',headers:{'Content-Type':type},body:blob});
    if(!result.ok)throw new Error('Could not upload an existing receipt; no data import archive was written.');
    const {storageId}=await result.json();ensure(typeof storageId==='string','Invalid upload response.');
    receiptMap.set(sourcePath,storageId);row.receipt=storageId;
  }
}
const files=Object.fromEntries(tables.map(table=>[table+'/documents.jsonl',strToU8(data[table].map(row=>JSON.stringify(row)).join('\n')+(data[table].length?'\n':''))]));
await writeFile(destination,zipSync(files),{mode:0o600,flag:'wx'});
if(Object.keys(adminMap).length)await writeFile(destination+'.admins.env','CLASSDUES_ADMINS_B64='+Buffer.from(JSON.stringify(adminMap)).toString('base64url')+'\n',{mode:0o600,flag:'wx'});
console.log(JSON.stringify({tables:Object.fromEntries(tables.map(table=>[table,data[table].length])),receipts:receiptMap.size,ledgerNetKobo:data.ledger.reduce((a,row)=>a+row.amount,0),adminHashes:Object.keys(adminMap).length,adminsNeedingReset:adminRows.length-Object.keys(adminMap).length},null,2));
console.log('Import archive prepared. Verify the destination is empty and use convex import without --append or --replace.');
