import { GraduationCap, LockKeyhole } from 'lucide-react';
import Link from 'next/link';

export function Brand({name='ClassDues',institution='',logo=''}:{name?:string;institution?:string;logo?:string}) {
  return <Link href="/" className="flex items-center gap-3">
    {logo ? <img src={logo} alt="" className="size-10 rounded-lg bg-white object-contain" referrerPolicy="no-referrer" /> :
      <span className="rounded-xl bg-blue-700 p-2.5 text-white"><GraduationCap size={22}/></span>}
    <span><strong className="block text-lg leading-tight">{name}</strong>{institution && <span className="text-xs opacity-80">{institution}</span>}</span>
  </Link>;
}
export function PublicHeader({name,institution,logo,showLookup=false}:{name?:string;institution?:string;logo?:string;showLookup?:boolean}) {
  return <header className="border-b border-slate-200 bg-white" data-no-print>
    <div className="mx-auto flex max-w-6xl items-center justify-between gap-3 px-5 py-4">
      <Brand name={name} institution={institution} logo={logo}/>
      <nav className="flex items-center gap-4">
        {showLookup && <Link href="/lookup" className="text-xs font-semibold text-slate-600 hover:text-blue-800 sm:text-sm">Student lookup</Link>}
        <Link href="/admin" className="flex items-center gap-2 text-sm font-semibold text-blue-800"><LockKeyhole size={15}/> Admin login</Link>
      </nav>
    </div>
  </header>;
}
