// Injected only by scripts/dev-server.js — never present in the committed
// HTML or on the live site. Adds a floating Edit toggle; while on, text
// elements become editable in place and save straight back to the real
// source file on blur.
(function () {
  "use strict";

  // The raw HTML source encodes a handful of characters as named entities.
  // textContent gives us the decoded form, so re-encode the same characters
  // before matching/saving against the file, or every edit near one of these
  // would fail to find a match.
  function encodeKnownEntities(str) {
    return str
      .replace(/&/g, "&amp;")
      .replace(/·/g, "&middot;")
      .replace(/•/g, "&bull;")
      .replace(/→/g, "&rarr;");
  }

  var btn = document.createElement("button");
  btn.textContent = "✎ Edit Mode";
  btn.setAttribute("type", "button");
  btn.style.cssText =
    "position:fixed;bottom:24px;left:50%;transform:translateX(-50%);z-index:2147483647;" +
    "background:#FF3B2F;color:#fff;border:2px solid #fff;padding:14px 28px;" +
    "font:700 15px/1 -apple-system,sans-serif;border-radius:999px;cursor:pointer;" +
    "box-shadow:0 4px 20px rgba(0,0,0,.55);letter-spacing:.02em;";

  var toast = document.createElement("div");
  toast.style.cssText =
    "position:fixed;bottom:84px;left:50%;transform:translateX(-50%);z-index:2147483647;max-width:320px;" +
    "color:#fff;padding:10px 14px;font:500 13px/1.4 -apple-system,sans-serif;" +
    "border-radius:6px;display:none;box-shadow:0 2px 10px rgba(0,0,0,.45);";

  function ready() {
    document.body.appendChild(btn);
    document.body.appendChild(toast);
  }
  if (document.body) ready();
  else document.addEventListener("DOMContentLoaded", ready);

  function showToast(msg, isError) {
    toast.textContent = msg;
    toast.style.background = isError ? "#b91c1c" : "#15803d";
    toast.style.display = "block";
    clearTimeout(showToast._t);
    showToast._t = setTimeout(function () {
      toast.style.display = "none";
    }, 3500);
  }

  var active = false;
  var EDITABLE_SELECTOR = "h1,h2,h3,h4,p,span,a,button,li,label,div";
  var originalTexts = new WeakMap();
  var styleEl = null;

  function isLeafTextElement(el) {
    if (el.closest("#dev-edit-ignore, script, style")) return false;
    if (el === btn || el === toast || btn.contains(el) || toast.contains(el)) return false;
    if (!el.textContent || !el.textContent.trim()) return false;
    // Only elements whose direct children are plain text (no nested tags),
    // so we edit one meaningful chunk of copy at a time, not whole sections.
    for (var i = 0; i < el.children.length; i++) {
      if (el.children[i].tagName !== "BR") return false;
    }
    return true;
  }

  function enableEditing() {
    var all = document.querySelectorAll(EDITABLE_SELECTOR);
    all.forEach(function (el) {
      if (!isLeafTextElement(el)) return;
      el.setAttribute("contenteditable", "true");
      el.setAttribute("spellcheck", "false");
      el.classList.add("__dev-editable");
    });
    styleEl = document.createElement("style");
    styleEl.textContent =
      ".__dev-editable:hover{outline:2px dashed #FF3B2F;outline-offset:2px;cursor:text;}" +
      ".__dev-editable:focus{outline:2px solid #FF3B2F;background:rgba(255,59,47,.08);}";
    document.head.appendChild(styleEl);
  }

  function disableEditing() {
    document.querySelectorAll(".__dev-editable").forEach(function (el) {
      el.removeAttribute("contenteditable");
      el.removeAttribute("spellcheck");
      el.classList.remove("__dev-editable");
    });
    if (styleEl) { styleEl.remove(); styleEl = null; }
  }

  document.addEventListener("focusin", function (e) {
    if (e.target.classList && e.target.classList.contains("__dev-editable")) {
      originalTexts.set(e.target, e.target.textContent);
    }
  });

  document.addEventListener(
    "focusout",
    function (e) {
      var el = e.target;
      if (!el.classList || !el.classList.contains("__dev-editable")) return;
      var oldPlain = originalTexts.get(el);
      var newPlain = el.textContent;
      if (oldPlain === undefined || oldPlain === newPlain) return;

      var oldText = encodeKnownEntities(oldPlain);
      var newText = encodeKnownEntities(newPlain);

      fetch("/__save-edit", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ file: location.pathname, oldText: oldText, newText: newText }),
      })
        .then(function (r) {
          return r.json().then(function (data) { return { status: r.status, data: data }; });
        })
        .then(function (result) {
          if (result.status === 200) {
            showToast("Saved");
            originalTexts.set(el, newPlain);
          } else {
            showToast(result.data.error || "Could not save that change.", true);
            el.textContent = oldPlain;
          }
        })
        .catch(function () {
          showToast("Could not reach the dev server to save.", true);
          el.textContent = oldPlain;
        });
    },
    true
  );

  btn.addEventListener("click", function () {
    active = !active;
    btn.style.background = active ? "#15803d" : "#FF3B2F";
    btn.textContent = active ? "✓ Editing — click to stop" : "✎ Edit Mode";
    if (active) enableEditing();
    else disableEditing();
  });
})();
