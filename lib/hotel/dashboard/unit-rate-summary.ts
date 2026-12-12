export type UnitRatePlan = { id: string; roomTypeId: string; name: string; baseNightlyRate: string; currency: string; cancellationPolicyId: string | null };
export type UnitRateSummary = { plans: UnitRatePlan[]; policies: Array<{ id: string; isActive: boolean }>; inventory: Array<{ roomTypeId: string; available: number | null }> };
export type UnitRateIssue = "inactive" | "noRate" | "noPolicy" | "missingInventory" | "noCapacity";
export function summarizeUnitRateSetup(item: { id: string; isActive: boolean; deletedAt: string | null }, summary: UnitRateSummary) {
  const plans = summary.plans.filter((plan) => plan.roomTypeId === item.id);
  const nights = summary.inventory.filter((night) => night.roomTypeId === item.id);
  const reasons: UnitRateIssue[] = [];
  if (!item.isActive || item.deletedAt) reasons.push("inactive");
  if (!plans.length) reasons.push("noRate");
  if (plans.length && !plans.some((plan) => plan.cancellationPolicyId && summary.policies.some((policy) => policy.id === plan.cancellationPolicyId && policy.isActive))) reasons.push("noPolicy");
  if (nights.length < 7) reasons.push("missingInventory");
  if (nights.some((night) => typeof night.available !== "number" || night.available <= 0)) reasons.push("noCapacity");
  return { plans, reasons };
}
