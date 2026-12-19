"use client";

import { useState } from "react";

type Line = { id: string; roomTypeId: string; guestNames: string[]; totalAmount: string; currency: string; candidates: { roomId: string; roomCode: string }[] };
type Request = { id: string; version: number; internalNote?: string | null };

export function MultiRoomRequestReview({ base, request, language, message, open, onVersion, onComplete }: {
  base: string; request: Request; language: "fa" | "en" | "ar"; message: string; open: boolean;
  onVersion: (version: number, note: string | null) => void; onComplete: () => void;
}) {
  const t = language === "fa" ? { title: "تخصیص همه اتاق‌ها", load: "مشاهده اتاق‌های مجاز", room: "انتخاب اتاق", confirm: "تأیید همه اتاق‌ها", note: "یادداشت خصوصی", save: "ذخیره یادداشت", error: "عملیات انجام نشد. فهرست را تازه کنید.", saved: "ذخیره شد" }
    : language === "ar" ? { title: "تخصيص جميع الغرف", load: "عرض الغرف المؤهلة", room: "اختر غرفة", confirm: "تأكيد جميع الغرف", note: "ملاحظة داخلية خاصة", save: "حفظ الملاحظة", error: "تعذر التنفيذ. حدّث القائمة.", saved: "تم الحفظ" }
    : { title: "Allocate all rooms", load: "View eligible rooms", room: "Select room", confirm: "Confirm all rooms", note: "Private internal note", save: "Save note", error: "Operation failed. Refresh the list.", saved: "Saved" };
  const [lines, setLines] = useState<Line[] | null>(null);
  const [selected, setSelected] = useState<Record<string, string>>({});
  const [note, setNote] = useState(request.internalNote || "");
  const [feedback, setFeedback] = useState("");
  const [busy, setBusy] = useState(false);
  const url = `${base}/${encodeURIComponent(request.id)}`;
  async function load() {
    setBusy(true); setFeedback("");
    try {
      const response = await fetch(url + "/allocation", { cache: "no-store" });
      const data = await response.json() as { lines?: Line[] };
      if (!response.ok || !Array.isArray(data.lines)) throw Error();
      setLines(data.lines); setSelected({});
    } catch { setFeedback(t.error); } finally { setBusy(false); }
  }
  async function saveNote() {
    setBusy(true); setFeedback("");
    try {
      const response = await fetch(url, { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ expectedVersion: request.version, internalNote: note }) });
      const data = await response.json() as { version: number };
      if (!response.ok) throw Error();
      onVersion(data.version, note || null); setFeedback(t.saved);
    } catch { setFeedback(t.error); } finally { setBusy(false); }
  }
  async function confirm() {
    if (!lines) return;
    setBusy(true); setFeedback("");
    try {
      const response = await fetch(url + "/allocation", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({
        expectedVersion: request.version, message, assignments: lines.map(line => ({ lineId: line.id, roomId: selected[line.id] })),
      }) });
      if (!response.ok) throw Error();
      onComplete();
    } catch { setFeedback(t.error); setLines(null); } finally { setBusy(false); }
  }
  const chosen = lines?.map(line => selected[line.id]) || [];
  return <section className="space-y-3 rounded-md border p-3">
    <h4 className="font-medium">{t.title}</h4>
    <label className="grid gap-1 text-sm">{t.note}<textarea className="rounded-md border bg-background p-2" maxLength={2000} value={note} onChange={event => setNote(event.target.value)} /></label>
    <button type="button" className="rounded-md border px-3 py-2 text-sm" disabled={busy || note === (request.internalNote || "")} onClick={() => void saveNote()}>{t.save}</button>
    {open && <button type="button" className="rounded-md border px-3 py-2 text-sm" disabled={busy} onClick={() => void load()}>{t.load}</button>}
    {open && lines && <div className="space-y-2">{lines.map((line, index) => <label key={line.id} className="grid gap-1 text-sm">
      <span>{index + 1} · {line.roomTypeId} · {line.guestNames.join(", ")} · {line.totalAmount} {line.currency}</span>
      <select className="rounded-md border bg-background p-2" value={selected[line.id] || ""} onChange={event => setSelected(current => ({ ...current, [line.id]: event.target.value }))}>
        <option value="">{t.room}</option>{line.candidates.map(room => <option key={room.roomId} value={room.roomId} disabled={chosen.includes(room.roomId) && selected[line.id] !== room.roomId}>{room.roomCode}</option>)}
      </select>
    </label>)}
    <button type="button" className="rounded-md border px-3 py-2 text-sm" disabled={busy || !chosen.length || chosen.some(room => !room) || new Set(chosen).size !== chosen.length} onClick={() => void confirm()}>{t.confirm}</button></div>}
    {feedback && <p role="status">{feedback}</p>}
  </section>;
}
