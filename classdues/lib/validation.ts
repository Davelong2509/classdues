import {z} from 'zod';
import {expenseCategories,incomeCategories} from './categories';

const text = z.string().trim().min(1).max(160);
const note = z.string().trim().max(1500);
const id = z.uuid();
const key = {id};
const session = {session:id};
const date = z.iso.date();
const amount = z.string().trim().regex(/^\d{1,8}(\.\d{1,2})?$/, 'Enter an amount in naira with up to two decimal places.')
  .transform(value => {
    const [naira, fractional=''] = value.split('.');
    return Number(naira)*100 + Number(fractional.padEnd(2,'0'));
  }).refine(value=>value>0,'Enter a positive amount.');
const optional = (value:unknown) => value === '' ? undefined : value;
const financial = {...key,...session,amount,date,reference:text,name:text,detail:note,fund:text,
  receipt:z.preprocess(optional,z.string().max(140).optional())};

export const schemas = {
  session: z.object({...key,name:text,starts:date,ends:date,amount}),
  rate: z.object({...key,amount}),
  student: z.object({...key,...session,name:text,matric:text,phone:z.string().trim().max(32),
    email:z.union([z.email().max(254),z.literal('')]),active:z.boolean()}),
  reset: z.object(key),
  campaign: z.object({...key,...session,name:text,detail:note,amount,expected:z.preprocess(optional,amount.optional()),starts:date,ends:date}),
  campaignStatus: z.object({...key,status:z.enum(['Active','Completed','Cancelled'])}),
  payment: z.object({...key,student:id,campaign:z.preprocess(optional,id.optional()),month:z.preprocess(optional,date.optional()),
    amount,date,reference:text,verified:z.boolean(),fund:text}),
  verify: z.object(key),
  voidPending: z.object({...key,detail:text}),
  income: z.object({...financial,category:z.enum(incomeCategories)}),
  expense: z.object({...financial,category:z.enum(expenseCategories),payee:text,method:text,detail:note.min(1)}),
  reverse: z.object({...key,transaction:id,detail:note.min(1)}),
  settings: z.object({...key,name:text,institution:z.string().trim().max(160),contact:z.string().trim().max(160),
    logo:z.union([z.literal(''),z.url({protocol:/^https$/}).max(250)]),partial:z.boolean(),fundTracking:z.boolean()}),
};
export type Operation = keyof typeof schemas;
export const lookupSchema = z.object({identifier:z.string().trim().toUpperCase().min(1).max(160),
  code:z.string().trim().toUpperCase().regex(/^[A-F0-9]{24}$/,'Enter the 24-character access code.')});
export const loginSchema = z.object({email:z.email().max(254),password:z.string().min(1).max(1024)});
