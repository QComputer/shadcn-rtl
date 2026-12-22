# Customer identity and organization profiles

## Existing contracts

- `User` is the platform account. `CustomerPhoneIdentity` binds a verified, unique phone to a user. The user ID is the stable identity.
- `CustomerPhoneSession` is organization-bound and revocable. Authentication does not grant staff permissions or club membership.
- `CustomerIdentity` is an organization-scoped CRM record. `CustomerClubMembership` and marketing consent remain separate.
- Orders and bookings retain their organization and owner scopes. The profile uses existing owner-authorized APIs.
- Guest sessions identify browser-held records. Eligible records can be claimed individually with consent and verification through the existing claim flow.

## Cross-domain sign-in

The existing SSO flow is opt-in via `CUSTOMER_SSO_ENABLED` and a configured secret. It uses verified organization domains, a short-lived single-use ticket and a browser verifier. The profile exposes the existing flow when the target context reports availability. The source must have a valid customer session. The target receives its own organization-bound session.

A browser guest cannot be identified across independent domains by phone or cookie alone. After sign-in, claim only eligible records using the existing ownership checks. Joining a club and marketing consent remain separate choices.

## Release boundaries

No database migration or production activation is included. Verify provider configuration, domain ownership and source/target browser acceptance before enabling SSO in production. Existing privileged-account exclusions and organization restrictions remain enforced.

## Public registration

Public username/password registration creates a CUSTOMER account only. The public organization registration endpoint returns 410 and the old page redirects to customer registration. Organization provisioning and role changes remain authorized administrative operations. The SMS registration option is shown as unavailable. Phone verification and USSD authentication require a separate verified binding flow; neither is activated by password registration.
