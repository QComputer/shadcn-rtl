export const HOTEL_BED_KINDS = ["single", "double", "queen", "king", "sofa", "bunk", "crib"] as const;

export type HotelBedKind = (typeof HOTEL_BED_KINDS)[number];

export type HotelBedTypeItem = {
  id: string;
  name: string;
  kind: HotelBedKind;
};

export type HotelBedDraft = {
  count: number;
  kind?: HotelBedKind;
  bedTypeId?: string;
  bedTypeName?: string;
  /** Legacy free-text value. Kept until a manager explicitly replaces it. */
  type?: string;
};

export type HotelBedPayload =
  | { type: string; count: number }
  | { kind: HotelBedKind; count: number; bedTypeId?: string; bedTypeName?: string };

export function makeHotelBedPayload(bed: HotelBedDraft, catalogReady: boolean): HotelBedPayload {
  if (bed.bedTypeId) {
    if (!catalogReady || !bed.kind || !bed.bedTypeName) {
      throw new Error("Custom bed type is unavailable");
    }
    return { kind: bed.kind, count: bed.count, bedTypeId: bed.bedTypeId, bedTypeName: bed.bedTypeName };
  }
  if (bed.kind) return { kind: bed.kind, count: bed.count };
  if (bed.type !== undefined) return { type: bed.type, count: bed.count };
  throw new Error("Bed type is required");
}

function normalizedBed(bed: HotelBedDraft) {
  return {
    type: bed.type ?? null,
    kind: bed.kind ?? null,
    bedTypeId: bed.bedTypeId ?? null,
    bedTypeName: bed.bedTypeName ?? null,
    count: bed.count,
  };
}

/** Includes custom identity and display name so changes mark the draft dirty. */
export function hotelBedsEqual(left: readonly HotelBedDraft[], right: readonly HotelBedDraft[]): boolean {
  return left.length === right.length && left.every((bed, index) => {
    const a = normalizedBed(bed);
    const b = normalizedBed(right[index]);
    return a.type === b.type && a.kind === b.kind && a.bedTypeId === b.bedTypeId
      && a.bedTypeName === b.bedTypeName && a.count === b.count;
  });
}
