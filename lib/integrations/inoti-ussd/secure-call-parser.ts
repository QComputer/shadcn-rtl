export type SecureUssdCall =
  | { kind: "binding"; code: string }
  | { kind: "bindingMenu" }
  | { kind: "menu" }
  | { kind: "prompt"; command: "1" | "4" }
  | { kind: "lookup"; command: "1" | "4"; trackingCode: string }
  | { kind: "invalid" };

const numericSegment = /^[0-9]{1,16}$/;
const bindingCode = /^[0-9]{15}$/;
const trackingLookup = /^([14])\*([0-9]{1,64})$/;

/**
 * Parse a provider USSD call against the configured order prefix and binding prefix.
 * The platform format is `*<shortCode>*<integrationCodeName>*<command>*<token>#`
 * (for example `*6655*87788778*1*123456#`), so the order prefix may contain
 * star-separated segments. A binding call is `<bindingPath>*<15-digit code>#`.
 */
export function parseSecureUssdCall(call: string, orderPath: string, bindingPath: string | null): SecureUssdCall {
  if (bindingPath) {
    if (call === bindingPath) return { kind: "bindingMenu" };
    if (call.startsWith(`${bindingPath}*`)) {
      const code = call.slice(bindingPath.length + 1);
      return bindingCode.test(code) ? { kind: "binding", code } : { kind: "invalid" };
    }
  }
  if (!orderPath) return { kind: "invalid" };
  if (call === orderPath) return { kind: "menu" };
  const prefix = `${orderPath}*`;
  if (!call.startsWith(prefix)) return { kind: "invalid" };
  const remainder = call.slice(prefix.length);
  if (remainder === "1") return { kind: "prompt", command: "1" };
  if (remainder === "4") return { kind: "prompt", command: "4" };
  const match = trackingLookup.exec(remainder);
  if (!match) return { kind: "invalid" };
  const command = match[1];
  if (command !== "1" && command !== "4") return { kind: "invalid" };
  return { kind: "lookup", command, trackingCode: match[2] };
}

export function orderPathIsConfigurable(value: string) {
  return /^[0-9]{3,16}(?:\*[0-9]{1,16}){0,4}$/.test(value);
}

export function bindingBranchAfter(orderPath: string, bindingPath: string | null): string | null {
  if (!bindingPath) return null;
  const prefix = `${orderPath}*`;
  if (!bindingPath.startsWith(prefix)) return null;
  const branch = bindingPath.slice(prefix.length);
  return numericSegment.test(branch) ? branch : null;
}
