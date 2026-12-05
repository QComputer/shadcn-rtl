export type CancellationTierDraft = { id: number; hours: string; percent: string };

export function parseCancellationTiers(rows: CancellationTierDraft[], freeCutoff: string) {
  if (!freeCutoff.trim()) return null;
  const cutoff = Number(freeCutoff);
  if (!Number.isSafeInteger(cutoff) || cutoff < 0) return null;
  const parsed = rows.map((row) => {
    const hours = Number(row.hours);
    const percent = Number(row.percent);
    if (!row.hours.trim() || !row.percent.trim() || !Number.isSafeInteger(hours) || hours <= 0 || hours > cutoff || !Number.isFinite(percent) || percent < 0 || percent > 100 || !Number.isSafeInteger(Math.round(percent * 100)) || Math.abs(percent * 100 - Math.round(percent * 100)) > 1e-8) return null;
    return { cutoffHours: hours, retentionBasisPoints: Math.round(percent * 100), penaltyBasis: "RESERVATION_TOTAL" as const };
  });
  if (parsed.some((tier) => !tier)) return null;
  const tiers = parsed.filter((tier): tier is NonNullable<typeof tier> => tier !== null).sort((a, b) => b.cutoffHours - a.cutoffHours);
  if (new Set(tiers.map((tier) => tier.cutoffHours)).size !== tiers.length) return null;
  return tiers;
}
