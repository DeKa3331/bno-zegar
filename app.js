// Shared by the start page and every clock: offline support and the "install" button.
(() => {
  const base = new URL(".", document.currentScript?.src ?? location.href);

  if ("serviceWorker" in navigator) {
    addEventListener("load", () => {
      navigator.serviceWorker.register(new URL("sw.js", base), { scope: base.pathname }).then(
        (reg) => {
          const ready = () => document.documentElement.setAttribute("data-offline-ready", "");
          if (reg.active) ready();
          navigator.serviceWorker.ready.then(ready);
        },
        () => {},
      );
    });
  }

  // Android / desktop Chrome & Edge: offer our own install button
  let deferred = null;
  addEventListener("beforeinstallprompt", (e) => {
    e.preventDefault();
    deferred = e;
    document.querySelectorAll("[data-install]").forEach((b) => (b.hidden = false));
  });
  addEventListener("appinstalled", () => {
    document.querySelectorAll("[data-install]").forEach((b) => (b.hidden = true));
  });
  document.addEventListener("click", async (e) => {
    const btn = e.target.closest?.("[data-install]");
    if (!btn || !deferred) return;
    deferred.prompt();
    await deferred.userChoice;
    deferred = null;
    btn.hidden = true;
  });

  // already installed → mark it, so the page can hide install hints
  if (matchMedia("(display-mode: standalone), (display-mode: fullscreen)").matches || navigator.standalone)
    document.documentElement.setAttribute("data-installed", "");
})();

// when a new version of the app takes over, reload once so the page shows it right away
if ("serviceWorker" in navigator && navigator.serviceWorker.controller) {
  let reloaded = false;
  navigator.serviceWorker.addEventListener("controllerchange", () => {
    if (reloaded) return;
    reloaded = true;
    location.reload();
  });
}
