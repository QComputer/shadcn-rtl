import { requireAuthSession } from "@/lib/api-guards";
import { prisma } from "@/lib/db";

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
      // Enable only after a purpose-bound USSD account-binding contract is implemented.
      verificationAvailable: false,
    }, { headers });
  } catch {
    return Response.json({ error: "Unauthorized" }, { status: 401, headers });
  }
}
