"use client";

import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";

const translations = {
  en: { title: "Staff property access", grant: "Grant access", revoke: "Revoke access", loading: "Loading staff…", empty: "No eligible staff", error: "Could not update staff access. Refresh and retry." },
  fa: { title: "دسترسی کارکنان به هتل", grant: "اعطای دسترسی", revoke: "لغو دسترسی", loading: "در حال بارگیری کارکنان…", empty: "کارمند واجد شرایطی وجود ندارد", error: "به‌روزرسانی دسترسی انجام نشد. صفحه را تازه‌سازی و دوباره تلاش کنید." },
  ar: { title: "وصول الموظفين إلى الفندق", grant: "منح الوصول", revoke: "إلغاء الوصول", loading: "جارٍ تحميل الموظفين…", empty: "لا يوجد موظفون مؤهلون", error: "تعذّر تحديث وصول الموظفين. حدّث الصفحة وحاول مجددًا." },
};

type Member = { id: string; label: string; assigned: boolean };

export function HotelStaffPropertyAccess({ locale, organizationId, propertyId }: { locale: "en" | "fa" | "ar"; organizationId: string; propertyId: string }) {
  const copy = translations[locale];
  const endpoint = `/api/organizations/${encodeURIComponent(organizationId)}/hotels/${encodeURIComponent(propertyId)}/staff-assignments`;
  const [members, setMembers] = useState<Member[] | null>(null);
  const [pending, setPending] = useState(false);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const request = new AbortController();
    void fetch(endpoint, { signal: request.signal }).then(async (response) => {
      if (!response.ok) throw new Error();
      const data: { members: Member[] } = await response.json();
      if (!request.signal.aborted) setMembers(data.members);
    }).catch(() => {
      if (!request.signal.aborted) setFailed(true);
    });
    return () => request.abort();
  }, [endpoint]);

  async function changeAccess(member: Member) {
    setPending(true);
    setFailed(false);
    try {
      const assigned = !member.assigned;
      const response = await fetch(endpoint, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ memberId: member.id, assigned }),
      });
      if (!response.ok) throw new Error();
      setMembers((current) => current?.map((row) => row.id === member.id ? { ...row, assigned } : row) ?? null);
    } catch {
      setFailed(true);
    } finally {
      setPending(false);
    }
  }

  return <section className="space-y-3 rounded-lg border p-4" aria-labelledby="staff-property-access">
    <h2 id="staff-property-access" className="font-semibold">{copy.title}</h2>
    {failed && <p role="alert" className="text-sm text-destructive">{copy.error}</p>}
    {!members && !failed && <p role="status">{copy.loading}</p>}
    {members?.length === 0 && <p className="text-sm text-muted-foreground">{copy.empty}</p>}
    {members && members.length > 0 && <ul className="divide-y">
      {members.map((member) => <li key={member.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
        <span>{member.label}</span>
        <Button type="button" variant="outline" size="sm" disabled={pending} onClick={() => void changeAccess(member)}>
          {member.assigned ? copy.revoke : copy.grant}
        </Button>
      </li>)}
    </ul>}
  </section>;
}
