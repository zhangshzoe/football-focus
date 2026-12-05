"use client";

import {createElement as h} from "react";

export function focusPurchaseField(doc, id) {
  const target = doc.getElementById(id);
  if (!target) return false;
  for (let ancestor = target.parentElement; ancestor; ancestor = ancestor.parentElement) {
    if (ancestor.tagName === "DETAILS") ancestor.open = true;
  }
  // Status text, legends and field groups can be destinations as well as inputs.
  if (target.tabIndex < 0 && !target.hasAttribute("tabindex")) target.tabIndex = -1;
  target.focus({preventScroll: true});
  target.scrollIntoView?.({block: "center", inline: "nearest"});
  return true;
}

/** @param {{issues: Array<{label: string, target: string}>}} props */
export default function PurchaseSaveIssues({issues}) {
  if (!issues.length) return null;
  return h("section", {className: "purchase-save-issues", "aria-label": "保存前待处理事项"},
    h("strong", {"aria-live": "polite", "aria-atomic": true}, `暂不能保存，还有 ${issues.length} 项待处理`),
    h("ul", null, issues.map(({label, target}) =>
      h("li", {key: target+"|"+label},
        h("a", {href: "#"+encodeURIComponent(target), onClick(event) {
          if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
          if (focusPurchaseField(event.currentTarget.ownerDocument, target)) event.preventDefault();
        }}, label))
    )));
}
