import { requireAuthSession } from "@/lib/api-guards";
import { prisma } from "@/lib/db";
import { secureUssdConfig } from "@/lib/integrations/inoti-ussd/secure-webhook.server";
import { customerUssdBindDialPath } from "@/lib/customer-auth/ussd-account-binding.server";

export const dynamic = "force-dynamic";
const headers = { "Cache-Control": "private, no-store", Vary: "Cookie, Host" };

export async function GET(request: Request) {
  try {
    const session = await requireAuthSession(request);
    if (session.user.role !== "CUSTOMER" || session.user.isTeamMember || !session.customerContext) {
      return Response.json({ error: "Unauthorized" }, { status: 403, headers });
    }
    const identity = await prisma.customerPhoneIdentity.findUnique({
      where: { userId: session.user.id },
      select: { phone: true, verifiedAt: true },
    });
    const verified = !!identity && identity.verifiedAt <= new Date();
    return Response.json({
      verified,
      maskedPhone: verified ? `••••${identity.phone.slice(-4)}` : null,
      verificationAvailable: Boolean(secureUssdConfig() && customerUssdBindDialPath() &&
        process.env.INOTI_USSD_ACCOUNT_BINDING_ENABLED === "1" && (process.env.NEXTAUTH_SECRET?.length ?? 0) >= 32),
    }, { headers });
  } catch {
    return Response.json({ error: "Unauthorized" }, { status: 401, headers });
  }
}
