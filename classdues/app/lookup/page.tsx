import { Lookup } from '@/components/lookup';
import { PublicHeader } from '@/components/brand';
import { configured, serverClient } from '@/lib/supabase';

export const dynamic = 'force-dynamic';

export default async function LookupPage() {
  const brand = configured() ? (await (await serverClient()).rpc('classdues_brand')).data : null;
  return <>
    <PublicHeader name={brand?.class_name} institution={brand?.institution} logo={brand?.logo}/>
    <Lookup contact={brand?.contact}/>
  </>;
}
