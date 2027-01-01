import { queryGeneric, mutationGeneric, type QueryBuilder, type MutationBuilder, type GenericQueryCtx, type GenericMutationCtx, type DataModelFromSchemaDefinition } from "convex/server";
import type schema from "./schema";
export type DataModel = DataModelFromSchemaDefinition<typeof schema>;
export type QueryCtx = GenericQueryCtx<DataModel>;
export type MutationCtx = GenericMutationCtx<DataModel>;
export const query = queryGeneric as QueryBuilder<DataModel, "public">;
export const mutation = mutationGeneric as MutationBuilder<DataModel, "public">;
