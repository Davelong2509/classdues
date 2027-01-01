import { administrator, downloadReceipt } from '@/lib/convex';

export async function GET(request:Request) {
  const headers = {'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'};
  if (!await administrator()) return new Response('Administrator access required.',{status:403,headers});
  const path = new URL(request.url).searchParams.get('path');
  if (!path || !/^[a-zA-Z0-9_-]{1,128}$/.test(path)) return new Response('Receipt unavailable.',{status:404,headers});
  const data=await downloadReceipt(path).catch(()=>null);
  if (!data || !data.body) return new Response('Receipt unavailable.',{status:404,headers});
  const type=data.headers.get('content-type')?.split(';')[0]??'';
  const ext = ({'application/pdf':'pdf','image/png':'png','image/jpeg':'jpg'} as Record<string,string>)[type] ?? 'bin';
  return new Response(data.body,{headers:{...headers,'Content-Type':'application/octet-stream','Content-Disposition':`attachment; filename="receipt.${ext}"`}});
}
