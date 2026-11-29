import type { Metadata } from 'next';
import './globals.css';

export const metadata:Metadata = {title:'ClassDues',description:'Shared class dues dashboard with live student payment progress and private administrator tools.'};

export default function Layout({children}:{children:React.ReactNode}) {
  return <html lang="en"><body>{children}</body></html>;
}
