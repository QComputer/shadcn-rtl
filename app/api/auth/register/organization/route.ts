import { NextResponse } from "next/server";

// Public organization creation is disabled. Organization provisioning remains
// under the existing authorized administrative workflows.
export async function POST() {
  return NextResponse.json({ error: "Public organization registration is unavailable." }, { status: 410 });
}
