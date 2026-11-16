import type { Metadata } from 'next';
import './globals.css';

export const metadata:Metadata = {title:'ClassDues',description:'Class dues, contributions and financial records.'};

export default function Layout({children}:{children:React.ReactNode}) {
  return <html lang="en"><body>{children}</body></html>;
}
