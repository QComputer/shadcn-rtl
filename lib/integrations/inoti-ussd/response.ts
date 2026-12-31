export const INOTI_USSD_SESSION_END = "[end]";
export const INOTI_USSD_LOGIN_GUIDANCE = "این کد را در فرم ورود سایت وارد کنید";

export function inotiUssdOtpLoginResponse(otp: string) {
  return `کد ورود شما: ${otp}\n${INOTI_USSD_LOGIN_GUIDANCE}${INOTI_USSD_SESSION_END}`;
}

export function inotiPlainTextResponse(body: string) {
  return new Response(body.replace(/^[\r\n]+|[\r\n]+$/g, ""), {
    status: 200,
    headers: {
      "content-type": "text/plain; charset=utf-8",
      "cache-control": "no-store, max-age=0",
      "x-content-type-options": "nosniff",
    },
  });
}

