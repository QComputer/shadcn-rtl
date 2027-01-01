import { readBoundedJson } from "@/lib/security/bounded-json";
import { secureUssdConfig, verifySecureUssdEnvelope, claimSecureUssdReplay } from "@/lib/integrations/inoti-ussd/secure-webhook.server";
import { customerUssdBindDialPath, recordVerifiedUssdBinding } from "@/lib/customer-auth/ussd-account-binding.server";
import { prisma } from "@/lib/db";
import { prismaUssdIntegrationRepository } from "@/lib/integrations/inoti-ussd/repository";
import { allowUssdTrackingLookup, hotelRequestStatusLabel, statusLabel } from "@/lib/integrations/inoti-ussd/workflow";
import { isValidInotiUssdPublicIntegrationId } from "@/lib/integrations/inoti-ussd/callback-url";
import { standaloneBindingMenu } from "@/lib/integrations/inoti-ussd/binding-menu";
import { bindingBranchAfter, orderPathIsConfigurable, parseSecureUssdCall } from "@/lib/integrations/inoti-ussd/secure-call-parser";
import { normalizeTrackingDisplayCode } from "@/lib/hotel/tracking-display-code";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const reply = (body: string, status: number) => new Response(body, { status, headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" } });

export async function POST(request: Request) {
  const config = secureUssdConfig();
  const secret = process.env.NEXTAUTH_SECRET ?? "";
  if (!config) return reply("UNAVAILABLE", 503);
  if (!request.headers.get("content-type")?.toLowerCase().startsWith("application/json")) return reply("INVALID_REQUEST", 415);
  try {
    const body = await readBoundedJson(request, { maxBytes: 64 * 1024 });
    const claims = await verifySecureUssdEnvelope(body, config);
    const call = claims.data.call.replace(/^\*/, "").replace(/#$/, "");
    if (!await claimSecureUssdReplay(claims, config.audience)) return reply("INVALID_REQUEST", 401);
    const orderPath = process.env.INOTI_USSD_ORDER_DIAL_PATH ?? "";
    const integrationId = process.env.INOTI_USSD_ORDER_INTEGRATION_PUBLIC_ID ?? "";
    const orderPathValid = orderPathIsConfigurable(orderPath) && isValidInotiUssdPublicIntegrationId(integrationId);
    const configuredBindingPath = customerUssdBindDialPath();
    // Branch 4 is reserved for hotel request tracking. Ignore a conflicting
    // binding dial path instead of letting it intercept hotel lookups.
    const path = orderPathValid && configuredBindingPath &&
      (configuredBindingPath === `${orderPath}*4` || configuredBindingPath.startsWith(`${orderPath}*4*`))
      ? null : configuredBindingPath;
    if (path && call.startsWith(`${path}*`)) {
      if (process.env.INOTI_USSD_ACCOUNT_BINDING_ENABLED !== "1" || secret.length < 32) return reply("UNAVAILABLE", 503);
      const code = call.slice(path.length + 1);
      if (!/^\d{15}$/.test(code)) return reply("INVALID_REQUEST", 400);
      const recorded = await recordVerifiedUssdBinding(prisma, secret, code, claims.data.mobile);
      return reply(recorded ? "شماره تأیید شد. به صفحه حساب برگردید." : "درخواست معتبر نیست یا منقضی شده است.", 200);
    }
    const bindingEnabled = process.env.INOTI_USSD_ACCOUNT_BINDING_ENABLED === "1" && secret.length >= 32;
    const bindingMenu = standaloneBindingMenu(call, path, bindingEnabled);
    if (!orderPathValid) {
      return bindingMenu ? reply(bindingMenu, 200) : reply("INVALID_REQUEST", 400);
    }
    const integration = await prismaUssdIntegrationRepository.resolveIntegration(integrationId);
    if (!integration || integration.status !== "ACTIVE") {
      return reply(bindingMenu ?? "سرویس در دسترس نیست", 200);
    }
    if (call === orderPath) {
      const branches: string[] = [];
      if (integration.config.orderStatusEnabled) branches.push("1-وضعیت سفارش");
      const bindingBranch = bindingBranchAfter(orderPath, path);
      if (bindingEnabled && bindingBranch && bindingBranch !== "1" && bindingBranch !== "4") {
        branches.push(`${bindingBranch}-تأیید شماره از حساب کاربری`);
      }
      branches.push("4-وضعیت درخواست هتل");
      return reply(branches.join("\n"), 200);
    }
    if (path && call === path) return reply(bindingMenu ?? "کد نمایش داده شده در حساب کاربری را وارد کنید", 200);
    const parsed = parseSecureUssdCall(call, orderPath, path);
    if (parsed.kind === "bindingMenu") return reply(bindingMenu ?? "کد نمایش داده شده در حساب کاربری را وارد کنید", 200);
    if (parsed.kind === "prompt") {
      if (parsed.command === "1" && !integration.config.orderStatusEnabled) return reply("INVALID_REQUEST", 400);
      return reply(parsed.command === "1" ? "کد پیگیری سفارش را وارد کنید" : "کد پیگیری درخواست هتل را وارد کنید", 200);
    }
    if (parsed.kind === "lookup") {
      if (parsed.command === "1" && !integration.config.orderStatusEnabled) return reply("INVALID_REQUEST", 400);
      const trackingCode = normalizeTrackingDisplayCode(parsed.trackingCode);
      if (!trackingCode) return reply("INVALID_REQUEST", 400);
      if (!allowUssdTrackingLookup(integration.id, claims.data.mobile)) return reply("سرویس در دسترس نیست", 200);
      if (parsed.command === "1") {
        const order = await prismaUssdIntegrationRepository.findOrderByTrackingCode(integration, trackingCode, claims.data.mobile);
        return reply(order ? `وضعیت سفارش: ${statusLabel(order.status)}` : "سفارش یافت نشد", 200);
      }
      const status = await prismaUssdIntegrationRepository.findHotelRequestTrackingStatus(integration, trackingCode, claims.data.mobile);
      return reply(status ? `وضعیت درخواست هتل: ${hotelRequestStatusLabel(status)}` : "درخواست یافت نشد", 200);
    }
    if (parsed.kind === "invalid" && bindingMenu) return reply(bindingMenu, 200);
    return reply("INVALID_REQUEST", 400);
  } catch { return reply("INVALID_REQUEST", 401); }
}
