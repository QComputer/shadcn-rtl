"use client";

import { useCallback, useEffect, useState } from "react";
import { appFetch } from "@/lib/app-base-path";
import { snappPayCredentialEnvironments, snappPayCredentialKeys } from "@/lib/integrations/snappay-credential-keys";

type Locale = "fa" | "en";
type Integration = { id: string; provider: string; type: string; displayName: string | null; status: string };
type Credential = { credentialKey: string; value: string; keyVersion: number; updatedAt: string };

const copy = {
  fa: { title: "اعتبارنامه‌های اتصال", intro: "رمزهای اتصال فقط رمزگذاری‌شده ذخیره می‌شوند. مقدار ثبت‌شده دوباره نمایش داده نمی‌شود.", integration: "اتصال", empty: "اتصال ثبت‌شده‌ای وجود ندارد. ابتدا اتصال را ایجاد کنید.", key: "نام فیلد", value: "مقدار محرمانه", save: "ذخیره و چرخش مقدار", saving: "در حال ذخیره…", rotate: "چرخش کلید رمزگذاری", remove: "حذف", configured: "تنظیم شده", emptyCreds: "هنوز اعتبارنامه‌ای برای این اتصال ذخیره نشده است.", error: "عملیات انجام نشد. تنظیمات رمزگذاری یا دسترسی را بررسی کنید.", saved: "مقدار رمزگذاری‌شده ذخیره شد.", deleted: "اعتبارنامه حذف شد.", rotated: "کلید اعتبارنامه‌ها چرخانده شد.", keyHint: "برای نمونه: merchantToken یا apiKey" },
  en: { title: "Integration credentials", intro: "Secrets are stored encrypted. Saved values are never displayed again.", integration: "Integration", empty: "No integrations are configured. Create an integration first.", key: "Credential name", value: "Secret value", save: "Save or rotate value", saving: "Saving…", rotate: "Rotate encryption key", remove: "Delete", configured: "Configured", emptyCreds: "No credentials are stored for this integration yet.", error: "The operation failed. Check access and vault encryption configuration.", saved: "Encrypted credential saved.", deleted: "Credential deleted.", rotated: "Credentials re-encrypted with the active key.", keyHint: "For example: merchantToken or apiKey" },
} as const;

export function IntegrationCredentialsClient({ locale, organizationId }: { locale: Locale; organizationId: string }) {
  const t = copy[locale];
  const [integrations, setIntegrations] = useState<Integration[]>([]);
  const [integrationId, setIntegrationId] = useState("");
  const [credentials, setCredentials] = useState<Credential[]>([]);
  const [key, setKey] = useState("");
  const [value, setValue] = useState("");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");

  const loadIntegrations = useCallback(async () => {
    try {
      const response = await appFetch(`/api/organizations/${encodeURIComponent(organizationId)}/integrations`, { cache: "no-store" });
      const data = await response.json();
      if (!response.ok) throw new Error("integrations");
      const rows = Array.isArray(data.integrations) ? data.integrations as Integration[] : [];
      setIntegrations(rows);
      setIntegrationId((current) => current || rows[0]?.id || "");
    } catch { setError(t.error); }
  }, [organizationId, t.error]);

  const loadCredentials = useCallback(async () => {
    if (!integrationId) { setCredentials([]); return; }
    try {
      const response = await appFetch(`/api/organizations/${encodeURIComponent(organizationId)}/integrations/${encodeURIComponent(integrationId)}/credentials`, { cache: "no-store" });
      const data = await response.json();
      if (!response.ok) throw new Error("credentials");
      setCredentials(Array.isArray(data.credentials) ? data.credentials as Credential[] : []);
    } catch { setError(t.error); }
  }, [integrationId, organizationId, t.error]);

  useEffect(() => { void Promise.resolve().then(loadIntegrations); }, [loadIntegrations]);
  useEffect(() => { void Promise.resolve().then(loadCredentials); }, [loadCredentials]);

  async function save(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault(); setBusy(true); setError(""); setNotice("");
    try {
      const response = await appFetch(`/api/organizations/${encodeURIComponent(organizationId)}/integrations/${encodeURIComponent(integrationId)}/credentials`, { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ key, value }) });
      if (!response.ok) throw new Error("save");
      setKey(""); setValue(""); setNotice(t.saved); await loadCredentials();
    } catch { setError(t.error); } finally { setBusy(false); }
  }

  async function remove(credentialKey: string) {
    setBusy(true); setError(""); setNotice("");
    try {
      const response = await appFetch(`/api/organizations/${encodeURIComponent(organizationId)}/integrations/${encodeURIComponent(integrationId)}/credentials?key=${encodeURIComponent(credentialKey)}`, { method: "DELETE" });
      if (!response.ok) throw new Error("delete");
      setNotice(t.deleted); await loadCredentials();
    } catch { setError(t.error); } finally { setBusy(false); }
  }

  async function rotate() {
    setBusy(true); setError(""); setNotice("");
    try {
      const response = await appFetch(`/api/organizations/${encodeURIComponent(organizationId)}/integrations/${encodeURIComponent(integrationId)}/credentials/rotate`, { method: "POST" });
      const data = await response.json();
      if (!response.ok) throw new Error("rotate");
      setCredentials(Array.isArray(data.credentials) ? data.credentials as Credential[] : []); setNotice(t.rotated);
    } catch { setError(t.error); } finally { setBusy(false); }
  }

  const snappPay = integrations.find(item => item.id === integrationId)?.provider === "SNAPPPAY";
  const inputClass = "w-full rounded-lg border bg-background px-3 py-2 text-sm";
  return <main className="space-y-6 p-4 lg:p-6" dir={locale === "fa" ? "rtl" : "ltr"} lang={locale}>
    <header><h1 className="text-2xl font-bold">{t.title}</h1><p className="mt-1 text-sm text-muted-foreground">{t.intro}</p></header>
    {error && <p role="alert" className="rounded-lg border border-destructive/40 p-3 text-sm text-destructive">{error}</p>}{notice && <p role="status" className="rounded-lg border border-emerald-500/40 p-3 text-sm">{notice}</p>}
    {integrations.length === 0 ? <p className="rounded-xl border p-5 text-sm">{t.empty}</p> : <section className="max-w-3xl space-y-5 rounded-xl border bg-card p-4">
      <label className="grid gap-1.5 text-sm">{t.integration}<select className={inputClass} value={integrationId} disabled={busy} onChange={(event) => {
        setIntegrationId(event.target.value); setCredentials([]); setKey(""); setValue(""); setError(""); setNotice("");
      }}>
        {integrations.map((item) => <option key={item.id} value={item.id}>{item.displayName || item.provider} · {item.type} · {item.status}</option>)}
      </select></label>
      <form onSubmit={save} className="grid gap-3 sm:grid-cols-2">
        {snappPay ? <label className="grid gap-1.5 text-sm">{t.key}
          <select required className={inputClass} value={key} onChange={event => {
            setKey(event.target.value);
            setValue("");
          }}>
            <option value="">{locale === "fa" ? "محیط و فیلد را انتخاب کنید" : "Choose environment and field"}</option>
            {snappPayCredentialEnvironments.map(environment => <optgroup key={environment} label={environment === "stage"
              ? (locale === "fa" ? "آزمایشی" : "Stage")
              : (locale === "fa" ? "عملیاتی" : "Production")}>
              {snappPayCredentialKeys[environment].map(credentialKey => <option key={credentialKey} value={credentialKey} dir="ltr">
                {credentialKey.split(".").at(-1)}
              </option>)}
            </optgroup>)}
          </select>
        </label> : <label className="grid gap-1.5 text-sm">{t.key}<input required minLength={1} maxLength={80} pattern="[A-Za-z][A-Za-z0-9_.:-]*" className={inputClass} autoComplete="off" value={key} onChange={(event) => setKey(event.target.value)} placeholder={t.keyHint} /></label>}
        <label className="grid gap-1.5 text-sm">{t.value}<input required maxLength={16384} className={inputClass} type="password" autoComplete="new-password" value={value} onChange={(event) => setValue(event.target.value)} /></label>
        <button disabled={busy || !integrationId} className="rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground disabled:opacity-50 sm:col-span-2">{busy ? t.saving : t.save}</button>
      </form>
      <div className="space-y-2 border-t pt-4">
        {credentials.length === 0 ? <p className="text-sm text-muted-foreground">{t.emptyCreds}</p> : credentials.map((credential) => <div key={credential.credentialKey} className="flex flex-wrap items-center justify-between gap-3 rounded-lg border p-3 text-sm">
          <div><strong>{credential.credentialKey}</strong><span className="ms-3 font-mono text-muted-foreground" dir="ltr">{credential.value}</span><p className="mt-1 text-xs text-muted-foreground">{t.configured} · v{credential.keyVersion} · {new Date(credential.updatedAt).toLocaleString(locale)}</p></div>
          <button type="button" disabled={busy} onClick={() => void remove(credential.credentialKey)} className="rounded-md border px-3 py-1.5 text-xs disabled:opacity-50">{t.remove}</button>
        </div>)}
      </div>
      <button type="button" disabled={busy || credentials.length === 0} onClick={() => void rotate()} className="rounded-lg border px-4 py-2 text-sm disabled:opacity-50">{t.rotate}</button>
    </section>}
  </main>;
}
