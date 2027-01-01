import { defineSchema, defineTable } from "convex/server";
import { v } from "convex/values";

const str = v.string(), num = v.number(), nullable = v.union(str, v.null());
export default defineSchema({
  settings: defineTable({class_name:str,institution:str,contact:str,logo:str,partial:v.boolean(),fund_tracking:v.boolean()}),
  sessions: defineTable({id:str,name:str,starts:str,ends:str,rate:num}).index("by_legacy_id",["id"]).index("by_name",["name"]),
  dues_rates: defineTable({session_id:str,effective:str,rate:num}).index("by_session",["session_id","effective"]),
  students: defineTable({id:str,session_id:str,name:str,matric:str,reference:str,email:nullable,phone:nullable,active:v.boolean(),code_hash:str,created_at:str})
    .index("by_legacy_id",["id"]).index("by_reference",["reference"]).index("by_matric",["matric"]).index("by_session_matric",["session_id","matric"]),
  assessments: defineTable({student_id:str,month:str,expected:num}).index("by_student",["student_id","month"]),
  campaigns: defineTable({id:str,session_id:str,title:str,description:str,target:num,expected:v.union(num,v.null()),starts:str,deadline:str,status:v.union(v.literal("Active"),v.literal("Completed"),v.literal("Cancelled"))}).index("by_legacy_id",["id"]),
  payments: defineTable({id:str,student_id:str,campaign_id:nullable,amount:num,reference:str,paid_on:str,fund:str,status:v.union(v.literal("pending"),v.literal("verified"),v.literal("void")),created_by:str,created_at:str})
    .index("by_legacy_id",["id"]).index("by_reference",["reference"]).index("by_student",["student_id"]),
  allocations: defineTable({payment_id:str,student_id:str,month:str,amount:num}).index("by_student",["student_id","month"]).index("by_payment",["payment_id","month"]),
  ledger: defineTable({sequence:num,id:str,session_id:str,payment_id:nullable,reverses:nullable,amount:num,category:str,title:str,detail:nullable,fund:str,payee:nullable,method:nullable,reference:nullable,receipt:nullable,occurred:str,actor:str,recorded_at:str})
    .index("by_legacy_id",["id"]).index("by_sequence",["sequence"]).index("by_session",["session_id"]).index("by_reverses",["reverses"]).index("by_reference",["reference"]).index("by_receipt",["receipt"]),
  audit_log: defineTable({id:num,actor:str,action:str,detail:v.object({id:str,reason:v.optional(v.union(str,v.null()))}),created_at:str}).index("by_legacy_id",["id"]),
  lookup_limits: defineTable({bucket:str,attempts:num,until_at:num}).index("by_bucket",["bucket"]).index("by_expiry",["until_at"]),
});
