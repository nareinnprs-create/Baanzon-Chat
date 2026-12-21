// Injected by Tauri as an initialization script before page scripts run (main frame only).
// Tauri already wraps this file in an IIFE; the inner guard keeps the bridge idempotent.
(function () {
  if (window.BaanzonDesktop) {
    return;
  }

  function invoke(command, args) {
    var internals = window.__TAURI_INTERNALS__;
    if (!internals || typeof internals.invoke !== "function") {
      return Promise.reject(new Error("Baanzon desktop bridge is unavailable"));
    }
    return internals.invoke(command, args || {});
  }

  var bridge = {
    isDesktop: true,
    notify: function (title, body) {
      return invoke("notify", {
        title: title == null ? "" : String(title),
        body: body == null ? "" : String(body),
      });
    },
    openFileDialog: function (options) {
      return invoke("open_file_dialog", {
        multiple: !!(options && options.multiple),
      });
    },
    checkForUpdates: function () {
      return invoke("check_for_updates");
    },
  };

  Object.defineProperty(window, "BaanzonDesktop", {
    value: Object.freeze(bridge),
    writable: false,
    configurable: false,
    enumerable: true,
  });
})();
