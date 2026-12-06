import assert from "node:assert/strict";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { test } from "node:test";
import { HotelAccommodationUnitBedTypeSelect, HotelAccommodationUnitTypes } from "../../components/hotel-operations/hotel-bed-type-manager";

const item = { id: "f9bf16b1-67ba-4f2b-af2a-0c1e49e1a31e", name: "تخت سفارشی", kind: "double" as const };
test("manager can define and choose custom types alongside standard beds", () => {
  const manager = renderToStaticMarkup(createElement(HotelAccommodationUnitTypes, { baseUrl: "/hotel", locale: "fa", items: [item], available: true, loading: false, refresh: () => undefined }));
  assert.match(manager, /مدیریت نوع تخت/);
  assert.match(manager, /تخت سفارشی/);
  const picker = renderToStaticMarkup(createElement(HotelAccommodationUnitBedTypeSelect, { locale: "en", items: [item], available: true, value: item.id, onChange: () => undefined }));
  assert.match(picker, /value="queen"/);
  assert.match(picker, new RegExp(item.id));
});
