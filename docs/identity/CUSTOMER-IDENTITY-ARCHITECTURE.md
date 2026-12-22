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

## Account phone verification continuation

The organization profile displays the signed-in customer's verified phone status from `CustomerPhoneIdentity`. It does not treat the phone entered at registration as verified. The status endpoint requires a domain-bound customer session and returns only a masked number.

The existing USSD enrollment parser accepts a dial path, mobile and session ID, but does not carry a purpose-bound account challenge. The platform-owner USSD payment routing contract is separate. Before enabling verification, obtain the provider's actual authenticated callback and correlation contract, including how a challenge initiated in a signed-in browser can be linked to a completed USSD session. Implement one-time, expiring account-bound consumption and unique phone ownership in a transaction. Preserve password access and reject conflicting identities. Do not use a raw mobile number or an unverified callback as proof. No provider activation or production configuration change is included.

`ussd-account-binding.server.ts` stages the internal account-bound challenge and transactional consumption using the existing access-link store. It requires a server-side provider proof verifier. No verifier, public route or UI activation is installed. The existing `/api/integrations/inoti/ussd/{publicIntegrationId}` GET serves the order/payment menu and records ingress; its URL alone does not authenticate the supplied mobile. Preserve that route's existing behavior until the provider's authenticated challenge correlation is established. The staged unit tests use a synthetic verifier and do not establish live provider support.
