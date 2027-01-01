'use client';

import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { signIn } from '@/app/actions';
import { loginSchema } from '@/lib/validation';
import { PublicHeader } from './brand';
import { Button } from './ui/button';
import { Input } from './ui/input';

export function Login({ready}:{ready:boolean}) {
  const [error,setError] = useState('');
  const {register,handleSubmit,formState} = useForm<{email:string;password:string}>({resolver:zodResolver(loginSchema)});
  return <><PublicHeader/><main className="mx-auto max-w-md px-5 py-18"><section className="panel">
    <h1 className="mb-3 text-3xl">Administrator sign-in</h1>
    {!ready && <p className="mb-4 rounded-lg bg-amber-100 p-3 text-sm text-amber-950">Connect this deployment to Convex and configure an administrator to enable administrator sign-in.</p>}
    <form className="grid gap-4" onSubmit={handleSubmit(async input=>{
      setError('');
      const result = await signIn(input);
      if (result.error) setError(result.error);
      else window.location.assign('/admin');
    })}>
      <label>Email address<Input {...register('email')} type="email" autoComplete="username" required/></label>
      <label>Password<Input {...register('password')} type="password" autoComplete="current-password" required/></label>
      {(error || formState.errors.email?.message) && <p role="alert" className="text-sm text-red-800">{error || formState.errors.email?.message}</p>}
      <Button disabled={!ready || formState.isSubmitting}>{formState.isSubmitting?'Signing in…':'Sign in'}</Button>
    </form>
  </section></main></>;
}
