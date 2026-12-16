/* About This Browser — client-side detection only. No network calls, no dependencies. */
(function () {
  "use strict";

  const $ = (id) => document.getElementById(id);
  const setText = (id, value) => {
    const el = $(id);
    if (!el) return;
    const v = value === undefined || value === null || value === "" ? "—" : String(value);
    el.textContent = v;
  };

  const ua = navigator.userAgent || "";
  const uad = navigator.userAgentData || null; // Chromium Client Hints (optional)

  /* ---- Browser ---- */
  function browserFromHints(hints) {
    if (!hints || !Array.isArray(hints.brands) || hints.brands.length === 0) return null;
    const candidates = hints.brands.filter((b) => b && !/^not/i.test(b.brand || ""));
    if (candidates.length === 0) return null;
    const named = candidates.find((b) => !/^chromium$/i.test(b.brand || ""));
    const pick = named || candidates[candidates.length - 1];
    return { name: pick.brand, version: pick.version };
  }

  function browserFromUA(ua) {
    const patterns = [
      [/Edg(?:e|A|ER)?\/([\d.]+)/, "Microsoft Edge"],
      [/OPR\/([\d.]+)/, "Opera"],
      [/Firefox\/([\d.]+)/, "Firefox"],
      [/Chrome\/([\d.]+)/, "Chrome"],
      [/Safari\/([\d.]+)/, "Safari"],
    ];
    for (const [re, name] of patterns) {
      const m = ua.match(re);
      if (m) {
        let version = m[1];
        if (name === "Safari") {
          const v = ua.match(/Version\/([\d.]+)/);
          if (v) version = v[1];
        }
        return { name, version };
      }
    }
    return { name: "Unknown", version: "" };
  }

  /* ---- Engine ---- */
  function engineOf(ua) {
    if (/Gecko\/[\d.]+/.test(ua) && !/like Gecko/i.test(ua)) return "Gecko";
    if (/AppleWebKit\/[\d.]+/i.test(ua)) {
      return /(Chrome|Chromium|Edg|OPR)/i.test(ua) ? "Blink" : "WebKit";
    }
    if (/Trident\/|MSIE/.test(ua)) return "Trident";
    return "Unknown";
  }

  /* ---- OS ---- */
  function osOf(ua) {
    if (/Windows NT 10/.test(ua)) return "Windows 10/11";
    if (/Windows NT/.test(ua)) return "Windows";
    if (/Android/.test(ua)) {
      const m = ua.match(/Android\s([\d.]+)/);
      return m ? "Android " + m[1] : "Android";
    }
    if (/iPhone|iPad|iPod/.test(ua)) return "iOS";
    if (/CrOS/.test(ua)) return "ChromeOS";
    if (/Macintosh/.test(ua)) {
      const m = ua.match(/Mac OS X ([0-9_]+)/);
      return m ? "macOS " + m[1].replace(/_/g, ".") : "macOS";
    }
    if (/Linux/.test(ua)) return "Linux";
    return "Unknown";
  }

  /* ---- Populate ---- */
  const browser = browserFromHints(uad) || browserFromUA(ua);
  setText("browser-name", browser.name);
  setText("browser-version", browser.version);
  setText("engine", engineOf(ua));

  setText("os", osOf(ua));
  setText("platform", navigator.platform || "—");
  setText("mobile", uad && typeof uad.mobile === "boolean" ? (uad.mobile ? "Yes" : "No") : "Unknown");
  setText("cores", navigator.hardwareConcurrency || "—");
  setText("memory", navigator.deviceMemory ? "~" + navigator.deviceMemory + " GB" : "—");
  setText("touch", navigator.maxTouchPoints || 0);

  setText("screen", screen.width + " × " + screen.height);
  setText("viewport", window.innerWidth + " × " + window.innerHeight);
  setText("pixel-ratio", window.devicePixelRatio || 1);
  setText("color-depth", (screen.colorDepth || "?") + "-bit");
  setText("orientation", (screen.orientation && screen.orientation.type) || "—");

  setText("language", navigator.language || "—");
  setText("languages", (navigator.languages || []).join(", ") || "—");
  setText("timezone", Intl.DateTimeFormat().resolvedOptions().timeZone || "—");
  const off = -new Date().getTimezoneOffset();
  const sign = off >= 0 ? "+" : "-";
  const absMin = Math.abs(off);
  setText(
    "utc-offset",
    "UTC" + sign + String(Math.floor(absMin / 60)).padStart(2, "0") + ":" + String(absMin % 60).padStart(2, "0")
  );
  setText("online", navigator.onLine ? "Online" : "Offline");

  setText("cookies", navigator.cookieEnabled ? "Enabled" : "Disabled");
  let ls = "Unavailable",
    ss = "Unavailable";
  try {
    localStorage.setItem("__ab_test", "1");
    localStorage.removeItem("__ab_test");
    ls = "Available";
  } catch (e) {}
  try {
    sessionStorage.setItem("__ab_test", "1");
    sessionStorage.removeItem("__ab_test");
    ss = "Available";
  } catch (e) {}
  setText("local-storage", ls);
  setText("session-storage", ss);

  setText("user-agent", ua || "—");

  /* ---- Copy button ---- */
  const btn = $("copy-ua");
  if (btn) {
    btn.addEventListener("click", async () => {
      const original = btn.textContent;
      try {
        await navigator.clipboard.writeText(ua);
        btn.textContent = "Copied!";
      } catch (e) {
        btn.textContent = "Copy failed";
      }
      setTimeout(() => {
        btn.textContent = original;
      }, 1500);
    });
  }

  /* ---- Keep connection status fresh ---- */
  window.addEventListener("online", () => setText("online", "Online"));
  window.addEventListener("offline", () => setText("online", "Offline"));
})();