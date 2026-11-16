import { administrator, configured } from '@/lib/supabase';

export async function GET(request:Request) {
  const headers = {'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'};
  const admin = configured() ? await administrator() : null;
  if (!admin) return new Response('Administrator access required.',{status:403,headers});
  const path = new URL(request.url).searchParams.get('path');
  if (!path || !/^[\da-f-]{36}\/[\da-f-]{36}$/i.test(path)) return new Response('Receipt unavailable.',{status:404,headers});
  const {data,error} = await admin.db.storage.from('classdues-receipts').download(path);
  if (error || !data) return new Response('Receipt unavailable.',{status:404,headers});
  const ext = {'application/pdf':'pdf','image/png':'png','image/jpeg':'jpg'}[data.type] ?? 'bin';
  return new Response(data,{headers:{...headers,'Content-Type':'application/octet-stream','Content-Disposition':`attachment; filename="receipt.${ext}"`}});
}
