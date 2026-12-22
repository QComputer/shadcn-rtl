/** Resolve the account-binding menu without requiring an order integration. */
export function standaloneBindingMenu(call: string, path: string | null, enabled: boolean) {
  if (!enabled || !path) return null;
  if (call === path) return "کد نمایش داده شده در حساب کاربری را وارد کنید";
  const segments = path.split("*");
  if (segments.length === 2 && call === segments[0]) return `${segments[1]}-تأیید شماره از حساب کاربری`;
  return null;
}
