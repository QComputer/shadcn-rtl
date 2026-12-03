export async function POST() {
  // The return URI is reserved. Processing requires the authenticated Self API contract.
  return Response.json(
    { code: "SNAPPPAY_PROVIDER_READINESS_REQUIRED" },
    { status: 503, headers: { "Cache-Control": "no-store" } },
  );
}
