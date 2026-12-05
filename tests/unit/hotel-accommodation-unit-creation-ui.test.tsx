import assert from "node:assert/strict";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { test } from "node:test";
import { HotelAccommodationUnits } from "../../components/hotel-operations/hotel-accommodation-units";

test("creation forms choose a type without requesting a draft category or physical area", () => {
  const html = renderToStaticMarkup(createElement(HotelAccommodationUnits, { organizationId: "org", propertyId: "property", locale: "fa", canManage: true }));
  assert.match(html, /new-draft-type/);
  assert.match(html, /new-unit-type/);
  assert.doesNotMatch(html, /new-draft-category/);
  assert.doesNotMatch(html, /new-unit-area/);
});
