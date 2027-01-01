import { PublicDashboard } from '@/components/public-dashboard';
import { PublicHeader } from '@/components/brand';
import { configured, getDashboard } from '@/lib/convex';
import type { PublicDashboardSnapshot } from '@/lib/model';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

export default async function Home() {
  let data:PublicDashboardSnapshot|null = null;
  let unavailable = !configured();
  if (!unavailable) {
    try { data = await getDashboard(); } catch { unavailable = true; }
  }
  return <>
    <PublicHeader name={data?.settings.class_name} institution={data?.settings.institution} logo={data?.settings.logo} showLookup/>
    <PublicDashboard data={data} unavailable={unavailable}/>
  </>;
}
