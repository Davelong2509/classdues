import { redirect } from 'next/navigation';
import { administrator,adminConfigured } from '@/lib/convex';
import { AccessCodePage } from '@/components/access-code-page';

export const dynamic = 'force-dynamic';

export default async function AdminAccessCodePage() {
  if (!adminConfigured()) redirect('/admin');
  const admin = await administrator();
  if (!admin) redirect('/admin');
  return <AccessCodePage/>;
}
