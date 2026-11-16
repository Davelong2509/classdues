'use client';

import { Bar,BarChart,CartesianGrid,Legend,ResponsiveContainer,Tooltip,XAxis,YAxis } from 'recharts';
import { money } from '@/lib/model';

export function Chart({title,rows,columns}:{title:string;rows:Record<string,string|number>[];columns:[string,string][]}) {
  return <section className="panel"><h2 className="mb-4">{title}</h2>
    {rows.length ? <div className="h-64 min-w-0" aria-label={title}>
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={rows}><CartesianGrid strokeDasharray="3 3" vertical={false}/><XAxis dataKey="name" tick={{fontSize:11}}/>
          <YAxis tick={{fontSize:11}} tickFormatter={value=>`₦${Number(value)/100}`}/>
          <Tooltip formatter={value=>money(Number(value))}/><Legend/>
          {columns.map(([key,color])=><Bar key={key} dataKey={key} fill={color} radius={[4,4,0,0]}/>)}
        </BarChart>
      </ResponsiveContainer>
    </div> : <p className="muted">No records for this session.</p>}
  </section>;
}
