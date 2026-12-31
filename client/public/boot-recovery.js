/* Runs before the app. If the app's own JS or CSS file is missing (old page after a new deploy), the code inside the
 * bundle can never run, so the recovery has to live here: drop saved copies, reload once, else show a message. */
(function () {
  var KEY = "ff_boot_reload_at";

  function showMessage() {
    var root = document.getElementById("root");
    if (root) root.textContent = "FlexFit couldn’t load. Please refresh the page in a minute.";
  }

  function recover(url) {
    try {
      var last = Number(sessionStorage.getItem(KEY) || 0);
      if (Date.now() - last < 60000) { showMessage(); return; } // already tried: do not loop
      sessionStorage.setItem(KEY, String(Date.now()));
    } catch (e) { showMessage(); return; }

    var jobs = [fetch(url, { cache: "reload" })]; // replaces a 404 the browser may have saved
    if ("serviceWorker" in navigator) {
      jobs.push(navigator.serviceWorker.getRegistrations().then(function (regs) {
        return Promise.all(regs.map(function (r) { return r.unregister(); }));
      }));
    }
    if (window.caches) {
      jobs.push(caches.keys().then(function (keys) {
        return Promise.all(keys.filter(function (k) { return k.indexOf("ff-shell") === 0; })
          .map(function (k) { return caches.delete(k); }));
      }));
    }
    function reload() { window.location.reload(); } // keeps the #google=… part, so sign-in can finish
    Promise.all(jobs).then(reload, reload);
  }

  // Load errors on <script>/<link> do not bubble, so listen in the capture phase.
  window.addEventListener("error", function (e) {
    var el = e.target;
    var url = el && (el.tagName === "SCRIPT" ? el.src : el.tagName === "LINK" && el.rel === "stylesheet" ? el.href : "");
    if (url && url.indexOf("/assets/") !== -1) recover(url);
  }, true);
})();
