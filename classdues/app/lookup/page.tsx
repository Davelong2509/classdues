import { Lookup } from '@/components/lookup';
import { PublicHeader } from '@/components/brand';
import { configured, getBrand } from '@/lib/convex';

export const dynamic = 'force-dynamic';

export default async function LookupPage() {
  const brand = configured() ? await getBrand().catch(()=>null) : null;
  return <>
    <PublicHeader name={brand?.class_name} institution={brand?.institution} logo={brand?.logo}/>
    <Lookup contact={brand?.contact}/>
  </>;
}
