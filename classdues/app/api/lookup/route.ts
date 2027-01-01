import { ipAddress } from '@vercel/functions';
import { lookup } from '@/lib/convex';
import { lookupSchema } from '@/lib/validation';

const headers = {'Cache-Control':'private, no-store'};
export async function POST(request:Request) {
  const parsed = lookupSchema.safeParse(await request.json().catch(()=>null));
  const generic = 'We couldn’t verify those details. Check your reference and access code.';
  if (!parsed.success) return Response.json({error:generic},{status:400,headers});
  try {
    const origin = process.env.VERCEL ? ipAddress(request) ?? 'unknown' : 'local';
    const data = await lookup(parsed.data.identifier,parsed.data.code,origin);
    if (data && 'limited' in data) return Response.json({error:'Too many attempts. Try again in 15 minutes.'},{status:429,headers:{...headers,'Retry-After':'900'}});
    if (!data) return Response.json({error:generic},{status:404,headers});
    return Response.json({statement:data},{headers});
  } catch {
    return Response.json({error:'Payment lookup is temporarily unavailable.'},{status:503,headers});
  }
}
