import { z } from "zod";
import { createPhysicalRoomSchema, updateRoomTypeSchema } from "@/lib/hotel/validation/management-contracts";

export const accommodationUnitListQuerySchema = z.object({
  kind: z.enum(["ALL", "DRAFT", "UNIT"]).default("ALL"),
  includeArchived: z.enum(["true", "false"]).default("false").transform((value) => value === "true"),
  active: z.enum(["ALL", "ACTIVE", "INACTIVE"]).default("ALL"),
  operationalStatus: z.enum(["ALL", "IN_SERVICE", "OUT_OF_SERVICE"]).default("ALL"),
  review: z.enum(["ALL", "REQUIRED", "NOT_REQUIRED"]).default("ALL"),
  unitTypeId: z.string().trim().min(1).max(128).optional(),
  floor: z.string().trim().min(1).max(80).optional(),
  search: z.string().trim().min(1).max(100).optional(),
  cursor: z.string().min(1).max(512).optional(),
  limit: z.coerce.number().int().min(1).max(50).default(25),
}).strict();

export const createAccommodationDraftSchema = z.object({
  kind: z.literal("DRAFT"),
  draft: z.unknown(),
}).strict();

export const createAccommodationUnitSchema = z.object({
  kind: z.literal("UNIT"),
  unit: createPhysicalRoomSchema.omit({ isOutOfService: true }),
}).strict();

export const createAccommodationSchema = z.discriminatedUnion("kind", [createAccommodationDraftSchema, createAccommodationUnitSchema]);

export const setAccommodationOperationalStatusSchema = z.object({
  expectedVersion: z.number().int().safe().min(1),
  status: z.enum(["IN_SERVICE", "OUT_OF_SERVICE"]),
  confirmedOperationalReview: z.literal(true),
}).strict();

export const updateAccommodationUnitTypeSchema = updateRoomTypeSchema.extend({
  expectedVersion: z.number().int().safe().min(1),
}).strict();

export const archiveAccommodationVersionSchema = z.object({ expectedVersion: z.number().int().safe().min(1) }).strict();
export const archiveAccommodationDraftSchema = z.object({ version: z.number().int().safe().min(1) }).strict();

export const updateAccommodationUnitSchema = z.object({
  expectedVersion: z.number().int().safe().min(1),
  code: z.string().trim().min(1).max(64).optional(),
  floor: z.string().max(80).nullable().optional(),
  description: z.string().max(4000).nullable().optional(),
  roomTypeId: z.string().trim().min(1).max(128).optional(),
  sizeSqmOverride: z.number().int().safe().min(1).max(100000).nullable().optional(),
}).strict().refine((value) => Object.keys(value).some((key) => key !== "expectedVersion"));

export const finalizeAccommodationDraftSchema = z.object({
  expectedVersion: z.number().int().safe().min(1),
  roomTypeId: z.string().trim().min(1).max(128),
  physicalRoomCode: z.string().trim().min(1).max(64),
  confirmPhysicalRoomCode: z.literal(true),
  confirmFields: z.array(z.enum(["floor", "description", "maxAdults", "maxChildren", "maxOccupancy", "beds"]))
    .max(6).default([]).refine((fields) => new Set(fields).size === fields.length),
}).strict();

export const reviewAccommodationDraftSchema = z.object({
  expectedVersion: z.number().int().safe().min(1),
  roomTypeId: z.string().trim().min(1).max(128),
  confirmedFields: z.array(z.enum(["category", "floor", "description", "maxAdults", "maxChildren", "maxOccupancy", "beds"]))
    .max(7).refine((fields) => new Set(fields).size === fields.length),
}).strict();

export type AccommodationUnitListQuery = z.infer<typeof accommodationUnitListQuerySchema>;
