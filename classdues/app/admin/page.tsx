import { administrator,adminConfigured,getSnapshot } from '@/lib/convex';
import { Admin } from '@/components/admin';
import { Login } from '@/components/login';
import type { Snapshot } from '@/lib/model';

export const dynamic = 'force-dynamic';
export default async function AdminPage({searchParams}:{searchParams:Promise<{tab?:string}>}) {
  if (!adminConfigured()) return <Login ready={false}/>;
  const admin = await administrator();
  if (!admin) return <Login ready/>;
  const data = await getSnapshot().catch(()=>null);
  if (!data) return <main className="mx-auto max-w-3xl p-8"><h1>Dashboard unavailable</h1><p className="mt-3">The database could not return the class records. Check the migration and connection.</p></main>;
  const params = await searchParams;
  const initialTab = params.tab === 'Students' ? 'Students' : undefined;
  return <Admin data={data as Snapshot} email={admin.user.email || ''} initialTab={initialTab}/>;
}
