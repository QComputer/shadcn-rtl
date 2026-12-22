import test from "node:test";
import assert from "node:assert/strict";
import { standaloneBindingMenu } from "../../lib/integrations/inoti-ussd/binding-menu";

test("USSD account binding works without an order integration and stays gated", () => {
  assert.equal(standaloneBindingMenu("87788778", "87788778*3", true), "3-تأیید شماره از حساب کاربری");
  assert.equal(standaloneBindingMenu("87788778*3", "87788778*3", true), "کد نمایش داده شده در حساب کاربری را وارد کنید");
  assert.equal(standaloneBindingMenu("87788778", "87788778*3", false), null);
  assert.equal(standaloneBindingMenu("87788778*4", "87788778*3", true), null);
  assert.equal(standaloneBindingMenu("87788778", "87788778*3*2", true), null);
});
