export type UnitReadinessIssue = "inactive" | "archived" | "out" | "type";

export function unitReadinessIssues(unit: { isActive: boolean; deletedAt: string | null; isOutOfService: boolean; unitType: { isActive: boolean; deletedAt: string | null } }): UnitReadinessIssue[] {
  const issues: UnitReadinessIssue[] = [];
  if (!unit.isActive) issues.push("inactive");
  if (unit.deletedAt) issues.push("archived");
  if (unit.isOutOfService) issues.push("out");
  if (!unit.unitType.isActive || unit.unitType.deletedAt) issues.push("type");
  return issues;
}
