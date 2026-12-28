// Light or dark. Runs before the page is drawn, so a dark page never flashes light first.
// The site follows the device's own setting until someone uses the switch in the menu; after
// that, their choice is kept in this browser.
(() => {
  const KEY = "pericopal-theme", root = document.documentElement;
  const device = matchMedia("(prefers-color-scheme: dark)");
  let choice = null;
  const read = () => {
    try { choice = localStorage.getItem(KEY); } catch (e) {}
  };
  const isDark = () => choice === "dark" || (choice !== "light" && device.matches);
  function show() {
    const dark = isDark();
    root.dataset.theme = dark ? "dark" : "light";
    // The color of the phone browser's own bars. Empty leaves them as they are.
    document.querySelector('meta[name="theme-color"]')?.setAttribute("content", dark ? "#131a2c" : "");
    document.getElementById("darkSwitch")?.setAttribute("aria-checked", String(dark));
  }
  read();
  show();
  device.addEventListener("change", show);
  addEventListener("storage", e => { if (e.key === KEY || e.key === null) { read(); show(); } });
  addEventListener("pageshow", e => { if (e.persisted) { read(); show(); } });
  document.addEventListener("DOMContentLoaded", () => {
    show();
    document.getElementById("darkSwitch")?.addEventListener("click", () => {
      choice = isDark() ? "light" : "dark";
      try { localStorage.setItem(KEY, choice); } catch (e) {} // still works until the page is closed
      show();
    });
  });
})();
