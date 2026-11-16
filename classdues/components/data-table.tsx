'use client';

import { useState } from 'react';
import { type ColumnDef, flexRender, getCoreRowModel, getFilteredRowModel, getPaginationRowModel, getSortedRowModel, useReactTable } from '@tanstack/react-table';
import { Button } from './ui/button';
import { Input } from './ui/input';

export function DataTable<T>({rows,columns,label}:{rows:T[];columns:ColumnDef<T>[];label:string}) {
  const [filter,setFilter] = useState('');
  const table = useReactTable({data:rows,columns,state:{globalFilter:filter},onGlobalFilterChange:setFilter,
    getCoreRowModel:getCoreRowModel(),getFilteredRowModel:getFilteredRowModel(),
    getSortedRowModel:getSortedRowModel(),getPaginationRowModel:getPaginationRowModel(),
    initialState:{pagination:{pageIndex:0,pageSize:15}}});
  return <div className="grid gap-3">
    {rows.length > 0 && <Input className="max-w-xs" aria-label={`Search ${label}`} placeholder={`Search ${label}`} value={filter} onChange={event=>setFilter(event.target.value)}/>}
    <div className="overflow-auto rounded-lg border border-slate-200"><table>
      <thead>{table.getHeaderGroups().map(group=><tr key={group.id}>{group.headers.map(header=><th key={header.id}>
        {header.column.getCanSort() ? <button type="button" onClick={header.column.getToggleSortingHandler()}>{flexRender(header.column.columnDef.header,header.getContext())} {header.column.getIsSorted()==='asc'?'↑':header.column.getIsSorted()==='desc'?'↓':''}</button> :
          flexRender(header.column.columnDef.header,header.getContext())}</th>)}</tr>)}</thead>
      <tbody>{table.getRowModel().rows.length ? table.getRowModel().rows.map(row=><tr key={row.id}>{row.getVisibleCells().map(cell=><td key={cell.id}>{flexRender(cell.column.columnDef.cell,cell.getContext())}</td>)}</tr>) :
        <tr><td colSpan={columns.length} className="muted">No {label} found.</td></tr>}</tbody>
    </table></div>
    {table.getPageCount()>1 && <div className="flex flex-wrap items-center justify-end gap-2">
      <span className="muted mr-2 text-sm">Page {table.getState().pagination.pageIndex+1} of {table.getPageCount()}</span>
      <Button variant="outline" disabled={!table.getCanPreviousPage()} onClick={()=>table.previousPage()}>Previous</Button>
      <Button variant="outline" disabled={!table.getCanNextPage()} onClick={()=>table.nextPage()}>Next</Button>
    </div>}
  </div>;
}
