"use client";

import { useEffect, useMemo, useState } from "react";

export type HotelOfflinePolicy = "DISABLED" | "CASH_ON_ARRIVAL" | "MINIMUM_VERIFIED_DEPOSIT";
// Guest-selectable reservation methods. POS is a restricted reception ledger action.
export type HotelOfflinePaymentMethod = "CASH" | "BANK_TRANSFER";

export type HotelOfflinePolicySettingsValue = {
  mode: "RESERVATION";
  manualConfirmationPolicy: HotelOfflinePolicy;
  allowedOfflinePaymentMethods: HotelOfflinePaymentMethod[];
  minimumVerifiedDepositAmount: string | null;
  pendingPaymentMinutes: number;
};

type Locale = "fa" | "en" | "ar";

const copy = {
  fa: {
    title: "سیاست تأیید و پرداخت رزرو", policy: "سیاست تأیید دستی", disabled: "غیرفعال", cashArrival: "پرداخت نقدی هنگام ورود", deposit: "حداقل پیش‌پرداختِ تأییدشده", methods: "روش‌های پرداخت خارج از درگاه", cash: "نقدی", transfer: "واریز بانکی", transferInstructions: "راهنمای واریز بانکی", transferInstructionsHelp: "این متن برای راهنمایی مهمان نمایش داده می‌شود و پرداخت را تأیید نمی‌کند (حداکثر ۱۵۰۰ نویسه).", saveInstructions: "ذخیره راهنمای واریز", instructionsSaved: "راهنمای واریز ذخیره شد.", instructionsError: "راهنمای واریز بارگیری یا ذخیره نشد.", depositAmount: "حداقل مبلغ پیش‌پرداختِ تأییدشده (ریال)", pendingDeadline: "مهلت پرداخت رزرو در انتظار (دقیقه، ۵ تا ۱۰۰۸۰)", invalidDeadline: "مهلت پرداخت باید عدد صحیحی بین ۵ تا ۱۰۰۸۰ دقیقه باشد.", save: "ذخیره سیاست", saving: "در حال ذخیره…", saved: "سیاست ذخیره شد.", provisional: "سیاست رزرو هنوز پیکربندی نشده است؛ شرایط نمایش‌داده‌شده موقت‌اند و رزرو را تأیید نمی‌کنند.", configured: "این سیاست فقط شرایط پیشنهادی را مشخص می‌کند و به‌تنهایی رزرو را تأیید نمی‌کند.", role: "تغییر این تنظیمات به دسترسی مدیریتی مجاز برای همین هتل نیاز دارد.", requiredMethod: "برای فعال‌کردن سیاست، دست‌کم یک روش پرداخت خارج از درگاه انتخاب کنید.", invalidDeposit: "مبلغ پیش‌پرداخت باید یک عدد صحیح مثبت به ریال باشد.", loadError: "مقادیر سیاست معتبر نیستند.", saveError: "ذخیره سیاست انجام نشد. دوباره تلاش کنید.", access: "دسترسی برای تغییر سیاست مجاز نیست.", disabledMethods: "روش‌های خارج از درگاه هنگام غیرفعال بودن سیاست پاک می‌شوند.",
  },
  en: {
    title: "Reservation confirmation and payment policy", policy: "Manual confirmation policy", disabled: "Disabled", cashArrival: "Cash on arrival", deposit: "Minimum verified deposit", methods: "Offline payment methods", cash: "Cash", transfer: "Bank transfer", transferInstructions: "Bank transfer instructions", transferInstructionsHelp: "Shown to guests as guidance; this text does not verify payment (up to 1,500 characters).", saveInstructions: "Save transfer instructions", instructionsSaved: "Transfer instructions saved.", instructionsError: "Transfer instructions could not be loaded or saved.", depositAmount: "Minimum verified deposit (Rial)", pendingDeadline: "Pending payment deadline (5–10,080 minutes)", invalidDeadline: "Enter a whole number from 5 to 10,080 minutes.", save: "Save policy", saving: "Saving…", saved: "Policy saved.", provisional: "The reservation policy is not configured yet. Displayed terms are provisional and do not confirm a reservation.", configured: "This policy describes proposed terms only; it does not confirm a reservation.", role: "Changing these settings requires authorized management access for this hotel.", requiredMethod: "Select at least one offline payment method to enable a policy.", invalidDeposit: "The deposit must be a positive whole Rial amount.", loadError: "The policy values are invalid.", saveError: "The policy could not be saved. Try again.", access: "You are not authorized to change this policy.", disabledMethods: "Offline methods are cleared while the policy is disabled.",
  },
  ar: {
    title: "سياسة تأكيد الحجز والدفع", policy: "سياسة التأكيد اليدوي", disabled: "معطلة", cashArrival: "الدفع نقداً عند الوصول", deposit: "حد أدنى لعربون مؤكد", methods: "طرق الدفع غير الإلكترونية", cash: "نقداً", transfer: "تحويل مصرفي", transferInstructions: "تعليمات التحويل المصرفي", transferInstructionsHelp: "تُعرض للضيف للإرشاد ولا تؤكد الدفع (بحد أقصى ١٥٠٠ حرف).", saveInstructions: "حفظ تعليمات التحويل", instructionsSaved: "تم حفظ تعليمات التحويل.", instructionsError: "تعذر تحميل تعليمات التحويل أو حفظها.", depositAmount: "الحد الأدنى للعربون المؤكد (ريال إيراني)", pendingDeadline: "مهلة دفع الحجز المعلّق (من ٥ إلى ١٠٠٨٠ دقيقة)", invalidDeadline: "أدخل عدداً صحيحاً من ٥ إلى ١٠٠٨٠ دقيقة.", save: "حفظ السياسة", saving: "جارٍ الحفظ…", saved: "تم حفظ السياسة.", provisional: "لم تُضبط سياسة الحجز بعد. الشروط المعروضة مؤقتة ولا تؤكد الحجز.", configured: "تحدد هذه السياسة الشروط المقترحة فقط؛ ولا تؤكد الحجز.", role: "يتطلب تغيير هذه الإعدادات صلاحية إدارية مخولة لهذا الفندق.", requiredMethod: "اختر طريقة دفع غير إلكترونية واحدة على الأقل لتفعيل السياسة.", invalidDeposit: "يجب أن يكون مبلغ العربون عدداً صحيحاً موجباً بالريال الإيراني.", loadError: "قيم السياسة غير صالحة.", saveError: "تعذر حفظ السياسة. حاول مرة أخرى.", access: "غير مصرح لك بتغيير هذه السياسة.", disabledMethods: "تُمسح طرق الدفع غير الإلكترونية عند تعطيل السياسة.",
  },
} as const;

export function hotelReservationPolicyEndpoint(organizationId: string, propertyId: string) {
  return `/api/organizations/${encodeURIComponent(organizationId)}/hotels/${encodeURIComponent(propertyId)}/reservations`;
}

export function hotelOfflineTransferInstructionsEndpoint(organizationId: string, propertyId: string) {
  return `/api/organizations/${encodeURIComponent(organizationId)}/hotels/${encodeURIComponent(propertyId)}/offline-transfer-instructions`;
}

export function parseHotelOfflineTransferInstructions(value: unknown): string | null | undefined {
  if (!value || typeof value !== "object") return undefined;
  const instructions = (value as Record<string, unknown>).transferInstructions;
  if (instructions === null) return null;
  return typeof instructions === "string" && instructions.length <= 1500 ? instructions : undefined;
}

export function normalizeHotelOfflineTransferInstructions(value: string): string | null {
  return value.trim() || null;
}

export function buildHotelOfflinePolicySettings(value: Omit<HotelOfflinePolicySettingsValue, "mode" | "pendingPaymentMinutes"> & { pendingPaymentMinutes?: number }): HotelOfflinePolicySettingsValue | null {
  const pendingPaymentMinutes = value.pendingPaymentMinutes ?? 15;
  if (!Number.isInteger(pendingPaymentMinutes) || pendingPaymentMinutes < 5 || pendingPaymentMinutes > 10080) return null;
  if (!["DISABLED", "CASH_ON_ARRIVAL", "MINIMUM_VERIFIED_DEPOSIT"].includes(value.manualConfirmationPolicy)) return null;
  if (!Array.isArray(value.allowedOfflinePaymentMethods) || value.allowedOfflinePaymentMethods.some((method) => method !== "CASH" && method !== "BANK_TRANSFER")) return null;
  if (value.manualConfirmationPolicy === "DISABLED") {
    return { mode: "RESERVATION", manualConfirmationPolicy: "DISABLED", allowedOfflinePaymentMethods: [], minimumVerifiedDepositAmount: null, pendingPaymentMinutes };
  }
  if (!value.allowedOfflinePaymentMethods.length) return null;
  if (value.manualConfirmationPolicy === "CASH_ON_ARRIVAL" && !value.allowedOfflinePaymentMethods.includes("CASH")) return null;
  if (value.manualConfirmationPolicy === "MINIMUM_VERIFIED_DEPOSIT") {
    if (typeof value.minimumVerifiedDepositAmount !== "string" || !/^[1-9]\d{0,14}$/.test(value.minimumVerifiedDepositAmount)) return null;
    return { mode: "RESERVATION", manualConfirmationPolicy: value.manualConfirmationPolicy, allowedOfflinePaymentMethods: [...new Set(value.allowedOfflinePaymentMethods)], minimumVerifiedDepositAmount: value.minimumVerifiedDepositAmount, pendingPaymentMinutes };
  }
  return { mode: "RESERVATION", manualConfirmationPolicy: value.manualConfirmationPolicy, allowedOfflinePaymentMethods: [...new Set(value.allowedOfflinePaymentMethods)], minimumVerifiedDepositAmount: null, pendingPaymentMinutes };
}

export function HotelOfflinePolicySettings({ organizationId, propertyId, locale, initialValues, apiWired = false, onSaved }: {
  organizationId: string;
  propertyId: string;
  locale: string;
  initialValues: Omit<HotelOfflinePolicySettingsValue, "mode" | "pendingPaymentMinutes"> & { pendingPaymentMinutes?: number };
  apiWired?: boolean;
  onSaved?: () => void;
}) {
  const language: Locale = locale === "en" || locale === "ar" ? locale : "fa";
  const t = copy[language];
  const endpoint = useMemo(() => hotelReservationPolicyEndpoint(organizationId, propertyId), [organizationId, propertyId]);
  const [policy, setPolicy] = useState<HotelOfflinePolicy>(initialValues.manualConfirmationPolicy || "DISABLED");
  const [methods, setMethods] = useState<HotelOfflinePaymentMethod[]>(initialValues.allowedOfflinePaymentMethods || []);
  const [deposit, setDeposit] = useState(initialValues.minimumVerifiedDepositAmount || "");
  const [pendingPaymentMinutes, setPendingPaymentMinutes] = useState(String(initialValues.pendingPaymentMinutes ?? 15));
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const activeMethods = policy === "DISABLED" ? [] : methods;
  const provisional = policy === "DISABLED";

  function toggleMethod(method: HotelOfflinePaymentMethod, checked: boolean) {
    setMethods((current) => checked ? [...new Set([...current, method])] : current.filter((item) => item !== method));
  }

  async function save() {
    const pendingMinutes = /^\d{1,5}$/.test(pendingPaymentMinutes) ? Number(pendingPaymentMinutes) : NaN;
    const payload = buildHotelOfflinePolicySettings({ manualConfirmationPolicy: policy, allowedOfflinePaymentMethods: activeMethods, minimumVerifiedDepositAmount: policy === "MINIMUM_VERIFIED_DEPOSIT" ? deposit : null, pendingPaymentMinutes: pendingMinutes });
    if (!payload) { setMessage(!Number.isInteger(pendingMinutes) || pendingMinutes < 5 || pendingMinutes > 10080 ? t.invalidDeadline : policy === "MINIMUM_VERIFIED_DEPOSIT" && !/^[1-9]\d{0,14}$/.test(deposit) ? t.invalidDeposit : t.requiredMethod); return; }
    if (!apiWired) { setMessage(t.saveError); return; }
    setBusy(true); setMessage("");
    try {
      const response = await fetch(endpoint, { method: "PATCH", credentials: "same-origin", headers: { "content-type": "application/json" }, body: JSON.stringify(payload) });
      const data = await response.json().catch(() => null);
      if (response.status === 401 || response.status === 403) throw new Error(t.access);
      if (!response.ok || !data || data.manualConfirmationPolicy !== payload.manualConfirmationPolicy || data.pendingPaymentMinutes !== payload.pendingPaymentMinutes) throw new Error(t.saveError);
      setMessage(t.saved);
      onSaved?.();
    } catch (error) { setMessage(error instanceof Error ? error.message : t.saveError); }
    finally { setBusy(false); }
  }

  return <section className="space-y-4 rounded-xl border bg-card p-4 sm:p-6" dir={language === "en" ? "ltr" : "rtl"} aria-labelledby="hotel-offline-policy-title">
    <header><h2 id="hotel-offline-policy-title" className="text-xl font-semibold">{t.title}</h2><p className="mt-1 text-sm text-muted-foreground">{t.role}</p></header>
    {provisional ? <p className="rounded-md border border-amber-500/40 bg-amber-500/5 p-3 text-sm" role="note">{t.provisional}</p> : <p className="rounded-md border p-3 text-sm" role="note">{t.configured}</p>}
    <label className="grid gap-1 text-sm"><span className="font-medium">{t.policy}</span><select className="min-h-10 rounded-md border bg-background px-3" value={policy} disabled={busy} onChange={(event) => { const next = event.target.value as HotelOfflinePolicy; setPolicy(next); if (next === "DISABLED") setMethods([]); }}>{[["DISABLED", t.disabled], ["CASH_ON_ARRIVAL", t.cashArrival], ["MINIMUM_VERIFIED_DEPOSIT", t.deposit]].map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>
    <fieldset disabled={policy === "DISABLED" || busy} className="space-y-2 rounded-lg border p-3"><legend className="px-1 text-sm font-medium">{t.methods}</legend>
      <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={methods.includes("CASH")} onChange={(event) => toggleMethod("CASH", event.target.checked)} />{t.cash}</label>
      <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={methods.includes("BANK_TRANSFER")} onChange={(event) => toggleMethod("BANK_TRANSFER", event.target.checked)} />{t.transfer}</label>
      {policy === "DISABLED" && <p className="text-xs text-muted-foreground">{t.disabledMethods}</p>}
    </fieldset>
    <p className="text-sm text-muted-foreground">{language === "en" ? "Guests can select cash or bank transfer. Authorized managers record POS payments in the reservation ledger." : language === "ar" ? "يمكن للضيف اختيار النقد أو التحويل المصرفي. يسجل المدير المخوّل دفعات نقطة البيع في سجل الحجز." : "مهمان می‌تواند پرداخت نقدی یا واریز بانکی را انتخاب کند. مدیر مجاز دریافت کارت‌خوان را در دفتر پرداخت رزرو ثبت می‌کند."}</p>
    {policy === "MINIMUM_VERIFIED_DEPOSIT" && <label className="grid gap-1 text-sm"><span className="font-medium">{t.depositAmount}</span><input className="min-h-10 rounded-md border bg-background px-3" inputMode="numeric" pattern="[0-9]*" value={deposit} disabled={busy} onChange={(event) => setDeposit(event.target.value)} /></label>}
    <HotelTransferInstructionsEditor key={JSON.stringify([organizationId, propertyId])} organizationId={organizationId} propertyId={propertyId} locale={locale} apiWired={apiWired} />
    <label className="grid gap-1 text-sm"><span className="font-medium">{t.pendingDeadline}</span><input className="min-h-10 rounded-md border bg-background px-3" type="number" inputMode="numeric" min={5} max={10080} step={1} value={pendingPaymentMinutes} disabled={busy} onChange={(event) => setPendingPaymentMinutes(event.target.value)} /></label>
    {message && <p role="alert" className="rounded-md border border-destructive/40 p-3 text-sm">{message}</p>}
    <button type="button" className="min-h-10 rounded-md bg-primary px-4 text-primary-foreground disabled:opacity-50" disabled={!apiWired || busy} onClick={() => void save()}>{busy ? t.saving : t.save}</button>
  </section>;
}

export function HotelTransferInstructionsEditor({ organizationId, propertyId, locale, apiWired = false }: {
  organizationId: string;
  propertyId: string;
  locale: string;
  apiWired?: boolean;
}) {
  const language: Locale = locale === "en" || locale === "ar" ? locale : "fa";
  const t = copy[language];
  const instructionsEndpoint = useMemo(() => hotelOfflineTransferInstructionsEndpoint(organizationId, propertyId), [organizationId, propertyId]);
  const [transferInstructions, setTransferInstructions] = useState("");
  const [loadedInstructionsEndpoint, setLoadedInstructionsEndpoint] = useState<string | null>(null);
  const [instructionsStatusEndpoint, setInstructionsStatusEndpoint] = useState<string | null>(null);
  const [instructionsBusy, setInstructionsBusy] = useState(false);
  const [instructionsMessage, setInstructionsMessage] = useState("");

  useEffect(() => {
    if (!apiWired) return;
    let active = true;
    void fetch(instructionsEndpoint, { credentials: "same-origin", cache: "no-store" }).then(async (response) => {
      const value = response.ok ? parseHotelOfflineTransferInstructions(await response.json().catch(() => null)) : undefined;
      if (!active) return;
      setInstructionsStatusEndpoint(instructionsEndpoint);
      if (value === undefined) setInstructionsMessage(t.instructionsError);
      else {
        setTransferInstructions(value ?? "");
        setLoadedInstructionsEndpoint(instructionsEndpoint);
        setInstructionsMessage("");
      }
    }).catch(() => { if (active) { setInstructionsStatusEndpoint(instructionsEndpoint); setInstructionsMessage(t.instructionsError); } });
    return () => { active = false; };
  }, [apiWired, instructionsEndpoint, t.instructionsError]);

  async function saveInstructions() {
    if (!apiWired || loadedInstructionsEndpoint !== instructionsEndpoint || transferInstructions.length > 1500) return;
    const normalizedInstructions = normalizeHotelOfflineTransferInstructions(transferInstructions);
    setInstructionsBusy(true); setInstructionsMessage("");
    try {
      const response = await fetch(instructionsEndpoint, { method: "PATCH", credentials: "same-origin", headers: { "content-type": "application/json" }, body: JSON.stringify({ transferInstructions: normalizedInstructions }) });
      const value = response.ok ? parseHotelOfflineTransferInstructions(await response.json().catch(() => null)) : undefined;
      if (value === undefined || value !== normalizedInstructions) throw new Error(t.instructionsError);
      setTransferInstructions(normalizedInstructions ?? "");
      setInstructionsMessage(t.instructionsSaved);
      setInstructionsStatusEndpoint(instructionsEndpoint);
    } catch { setInstructionsMessage(t.instructionsError); }
    finally { setInstructionsBusy(false); }
  }

  return <section className="space-y-3 rounded-lg border p-4" dir={language === "en" ? "ltr" : "rtl"} aria-label={t.transferInstructions}>
    <label className="grid gap-1 text-sm"><span className="font-medium">{t.transferInstructions}</span><span className="text-muted-foreground">{t.transferInstructionsHelp}</span><textarea className="min-h-24 rounded-md border bg-background p-3" maxLength={1500} value={loadedInstructionsEndpoint === instructionsEndpoint ? transferInstructions : ""} disabled={!apiWired || loadedInstructionsEndpoint !== instructionsEndpoint || instructionsBusy} onChange={(event) => setTransferInstructions(event.target.value)} /></label>
    {instructionsStatusEndpoint === instructionsEndpoint && instructionsMessage && <p role="status" className="rounded-md border p-3 text-sm">{instructionsMessage}</p>}
    <button type="button" className="min-h-10 rounded-md border px-4 disabled:opacity-50" disabled={!apiWired || loadedInstructionsEndpoint !== instructionsEndpoint || instructionsBusy || transferInstructions.length > 1500} onClick={() => void saveInstructions()}>{instructionsBusy ? t.saving : t.saveInstructions}</button>
  </section>;
}
