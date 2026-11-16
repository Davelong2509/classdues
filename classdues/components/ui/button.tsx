import type { ComponentProps } from 'react';
import { cva, type VariantProps } from 'class-variance-authority';
import { cn } from '@/lib/utils';

const buttonVariants = cva('inline-flex items-center justify-center gap-2 rounded-md px-4 py-2.5 text-sm font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 disabled:opacity-50 disabled:pointer-events-none', {
  variants: { variant: {
    default: 'bg-blue-700 text-white hover:bg-blue-800',
    outline: 'border border-slate-300 bg-white text-slate-800 hover:bg-slate-100',
    destructive: 'bg-red-700 text-white hover:bg-red-800',
  } },
  defaultVariants: { variant: 'default' },
});

export function Button({className, variant, ...props}: ComponentProps<'button'> & VariantProps<typeof buttonVariants>) {
  return <button className={cn(buttonVariants({ variant }), className)} {...props} />;
}
