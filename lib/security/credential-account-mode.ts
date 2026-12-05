/** Require active team membership before issuing a team session. */
export function credentialAccountMode(role: string, isTeamMember: boolean, hasActiveTeamMembership: boolean): "deny" | "team" | "customer" | "other" {
  if (role === "SUPER_ADMIN") return "other";
  if (isTeamMember) return hasActiveTeamMembership ? "team" : "deny";
  return role === "CUSTOMER" ? "customer" : "other";
}
