import { createHmac } from 'node:crypto';
import { ipAddress } from '@vercel/functions';
import { lookupClient } from '@/lib/supabase';
import { lookupSchema } from '@/lib/validation';

const headers = {'Cache-Control':'private, no-store'};
export async function POST(request:Request) {
  const parsed = lookupSchema.safeParse(await request.json().catch(()=>null));
  const generic = 'We couldn’t verify those details. Check your reference and access code.';
  if (!parsed.success) return Response.json({error:generic},{status:400,headers});
  try {
    const salt = process.env.LOOKUP_RATE_LIMIT_SECRET;
    if (!salt) throw new Error('Missing rate limiter secret');
    const origin = process.env.VERCEL ? ipAddress(request) ?? 'unknown' : 'local';
    const origin_key = createHmac('sha256',salt).update(origin).digest('hex');
    const {data,error} = await lookupClient().rpc('classdues_lookup',{
      identifier:parsed.data.identifier,access_code:parsed.data.code,origin_key,
    });
    if (error) throw error;
    if (data?.limited) return Response.json({error:'Too many attempts. Try again in 15 minutes.'},{status:429,headers:{...headers,'Retry-After':'900'}});
    if (!data) return Response.json({error:generic},{status:404,headers});
    return Response.json({statement:data},{headers});
  } catch {
    return Response.json({error:'Payment lookup is temporarily unavailable.'},{status:503,headers});
  }
}
