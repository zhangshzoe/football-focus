import test from "node:test";
import assert from "node:assert/strict";
import {JSDOM} from "jsdom";
import {focusPurchaseField} from "../app/components/PurchaseSaveIssues.js";

test("a save hint opens every enclosing disclosure and focuses the exact field without changing its value", () => {
  const dom = new JSDOM('<form><input id="first"><details><summary>票面</summary><details><summary>第 2 场</summary><input id="sp" value="3.22"></details></details></form>');
  const doc = dom.window.document;
  try {
    assert.equal(focusPurchaseField(doc,"sp"),true);
    assert.ok([...doc.querySelectorAll("details")].every(detail=>detail.open));
    assert.equal(doc.activeElement.id,"sp");
    assert.equal(doc.activeElement.value,"3.22");
    assert.equal(focusPurchaseField(doc,"absent"),false);
  } finally { dom.window.close(); }
});
