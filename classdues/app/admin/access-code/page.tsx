import { redirect } from 'next/navigation';
import { administrator,configured } from '@/lib/supabase';
import { AccessCodePage } from '@/components/access-code-page';

export const dynamic = 'force-dynamic';

export default async function AdminAccessCodePage() {
  if (!configured()) redirect('/admin');
  const admin = await administrator();
  if (!admin) redirect('/admin');
  return <AccessCodePage/>;
}
