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

`ussd-account-binding.server.ts` implements the expiring account-bound challenge using the existing access-link store. The secure iNoti POST endpoint validates the encrypted, signed envelope, claims its replay identifiers in PostgreSQL and records proof for the matching phone and one-time code. The signed-in browser then completes the account binding. The feature defaults off. The legacy GET endpoint remains available for its existing integration.

## iNoti secure USSD rollout

The provider's [Secure Webhook manual](https://login.inoti.com/FTP/PDF/iNotiUSSDWebHookV1UserManual.pdf) specifies RSA-OAEP-256/A256GCM encryption, PS256 signatures, issuer `webhook-gateway`, configured audience and replay protection for `jti` and `nonce`. Use a separate production RSA key pair and keep the private key in the server secret store. The provider also requires its official egress IP allowlist at the trusted network ingress.

Deploy the additive `20261222170000_inoti_ussd_webhook_replay` migration before enabling the endpoint. Configure `INOTI_USSD_CUSTOMER_PRIVATE_KEY_PEM`, `INOTI_USSD_SIGNING_PUBLIC_KEY_PEM`, `INOTI_USSD_EXPECTED_AUDIENCE`, `INOTI_USSD_ORDER_DIAL_PATH`, `INOTI_USSD_ORDER_INTEGRATION_PUBLIC_ID` and `INOTI_USSD_BIND_DIAL_PATH` in the server environment. PEM values may use escaped newlines. The order integration ID should be the single active platform-owner integration shared across tenants; its branch `1` retail and branch `4` hotel lookups require the 6-digit tracking code plus caller-phone ownership and fail closed on ambiguous matches. `INOTI_USSD_HOTEL_PROPERTY_SLUG` optionally limits hotel tracking to one property. Reserve an unused numeric menu branch for binding; branch `4` is reserved for hotel tracking. Set `INOTI_USSD_SECURE_ENABLED=1` and `INOTI_USSD_ACCOUNT_BINDING_ENABLED=1` only after migration, network allowlisting and provider configuration are verified.

The secure callback is `/api/integrations/inoti/ussd/secure`. Account binding can run independently of order-status configuration. Payment initiation and settlement are not migrated to this endpoint. Check whether the provider code currently serves payments before changing its callback. The legacy GET route is retained in the application, but changing the provider's configured URL can redirect its traffic away from that route. Register only the customer public key in iNoti, copy the displayed audience and iNoti signing public key into server configuration, and verify an actual handset flow before declaring production acceptance.
