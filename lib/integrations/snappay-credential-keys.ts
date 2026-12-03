export const snappPayCredentialEnvironments = ["stage", "production"] as const;
export const snappPayCredentialFields = ["client-id", "client-secret", "username", "password"] as const;

export const snappPayCredentialKeys = Object.fromEntries(
  snappPayCredentialEnvironments.map(environment => [
    environment, snappPayCredentialFields.map(field => "snapppay." + environment + "." + field),
  ]),
) as Record<(typeof snappPayCredentialEnvironments)[number], string[]>;
