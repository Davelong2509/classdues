import { PublicDashboard } from '@/components/public-dashboard';
import { PublicHeader } from '@/components/brand';
import { configured, serverClient } from '@/lib/supabase';
import type { PublicDashboardSnapshot } from '@/lib/model';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

export default async function Home() {
  let data:PublicDashboardSnapshot|null = null;
  let unavailable = !configured();
  if (!unavailable) {
    const {data:result,error} = await (await serverClient()).rpc('classdues_public_dashboard');
    if (error || !result) unavailable = true;
    else data = result as PublicDashboardSnapshot;
  }
  return <>
    <PublicHeader name={data?.settings.class_name} institution={data?.settings.institution} logo={data?.settings.logo} showLookup/>
    <PublicDashboard data={data} unavailable={unavailable}/>
  </>;
}
