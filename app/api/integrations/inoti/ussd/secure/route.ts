import { readBoundedJson } from "@/lib/security/bounded-json";
import { secureUssdConfig, verifySecureUssdEnvelope, claimSecureUssdReplay } from "@/lib/integrations/inoti-ussd/secure-webhook.server";
import { customerUssdBindDialPath, recordVerifiedUssdBinding } from "@/lib/customer-auth/ussd-account-binding.server";
import { prisma } from "@/lib/db";
import { prismaUssdIntegrationRepository } from "@/lib/integrations/inoti-ussd/repository";
import { statusLabel } from "@/lib/integrations/inoti-ussd/workflow";
import { isValidInotiUssdPublicIntegrationId } from "@/lib/integrations/inoti-ussd/callback-url";
import { standaloneBindingMenu } from "@/lib/integrations/inoti-ussd/binding-menu";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const reply = (body: string, status: number) => new Response(body, { status, headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" } });

export async function POST(request: Request) {
  const config = secureUssdConfig();
  const path = customerUssdBindDialPath();
  const secret = process.env.NEXTAUTH_SECRET ?? "";
  if (!config) return reply("UNAVAILABLE", 503);
  if (!request.headers.get("content-type")?.toLowerCase().startsWith("application/json")) return reply("INVALID_REQUEST", 415);
  try {
    const body = await readBoundedJson(request, { maxBytes: 64 * 1024 });
    const claims = await verifySecureUssdEnvelope(body, config);
    const call = claims.data.call.replace(/^\*/, "").replace(/#$/, "");
    if (!await claimSecureUssdReplay(claims, config.audience)) return reply("INVALID_REQUEST", 401);
    if (path && call.startsWith(`${path}*`)) {
      if (process.env.INOTI_USSD_ACCOUNT_BINDING_ENABLED !== "1" || secret.length < 32) return reply("UNAVAILABLE", 503);
      const code = call.slice(path.length + 1);
      if (!/^\d{15}$/.test(code)) return reply("INVALID_REQUEST", 400);
      const recorded = await recordVerifiedUssdBinding(prisma, secret, code, claims.data.mobile);
      return reply(recorded ? "شماره تأیید شد. به صفحه حساب برگردید." : "درخواست معتبر نیست یا منقضی شده است.", 200);
    }
    const orderPath = process.env.INOTI_USSD_ORDER_DIAL_PATH ?? "";
    const integrationId = process.env.INOTI_USSD_ORDER_INTEGRATION_PUBLIC_ID ?? "";
    const bindingEnabled = process.env.INOTI_USSD_ACCOUNT_BINDING_ENABLED === "1" && secret.length >= 32;
    const bindingMenu = standaloneBindingMenu(call, path, bindingEnabled);
    if (!/^\d{3,16}$/.test(orderPath) || !isValidInotiUssdPublicIntegrationId(integrationId)) {
      return bindingMenu ? reply(bindingMenu, 200) : reply("INVALID_REQUEST", 400);
    }
    const integration = await prismaUssdIntegrationRepository.resolveIntegration(integrationId);
    if (!integration || integration.status !== "ACTIVE" || !integration.config.orderStatusEnabled) {
      return reply(bindingMenu ?? "سرویس در دسترس نیست", 200);
    }
    if (call === orderPath) {
      const branch = path?.match(new RegExp(`^${orderPath}\\*(\\d+)$`))?.[1];
      return reply(branch && branch !== "1" && bindingEnabled
        ? `1-وضعیت سفارش\n${branch}-تأیید شماره از حساب کاربری` : "1-وضعیت سفارش", 200);
    }
    if (bindingMenu) return reply(bindingMenu, 200);
    if (call === `${orderPath}*1`) return reply("کد پیگیری سفارش را وارد کنید", 200);
    const segments = call.split("*");
    if (segments.length === 3 && segments[0] === orderPath && segments[1] === "1" && /^[A-Za-z0-9_-]{1,64}$/.test(segments[2])) {
      const order = await prismaUssdIntegrationRepository.findOrderByTrackingToken(integration, segments[2]);
      return reply(order ? `وضعیت سفارش: ${statusLabel(order.status)}` : "سفارش یافت نشد", 200);
    }
    return reply("INVALID_REQUEST", 400);
  } catch { return reply("INVALID_REQUEST", 401); }
}
