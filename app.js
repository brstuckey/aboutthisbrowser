/* About This Browser — exhaustive observer.
   Gathers everything the browser exposes (client-side) and merges it with the
   server-side view fetched from /api/info. No external dependencies. */
"use strict";

/* ------------------------------- state ------------------------------- */

const DATA = {
  server: null,
  server_error: null,
  browser: {},
  hints: {},
  hints_high_entropy: null,
  hints_error: null,
  hardware: {},
  os: {},
  display: {},
  media_queries: {},
  locale: {},
  network: {},
  webrtc: null,
  storage: {},
  storage_estimate: null,
  permissions: {},
  device_apis: {},
  webgl: null,
  canvas: null,
  audio: null,
  page: {},
};

// Per-window UI state, preserved across re-renders (the async collectors
// rebuild the page several times while data arrives). Every window starts
// expanded; "closed" windows are hidden but restorable from the taskbar.
const winState = new Map(); // id -> { open, hidden, maximized }

const SECTION_ICONS = {
  summary: "\u{1F4CB}", server: "\u{1F5A7}", browser: "\u{1F310}",
  hints: "\u{1F9E9}", hardware: "\u{1F529}", os: "\u{1F4BB}",
  display: "\u{1F5B5}", media: "\u{1F4FA}", locale: "\u{1F30D}",
  network: "\u{1F4E1}", webrtc: "\u{1F4DE}", storage: "\u{1F4BE}",
  permissions: "\u{1F511}", device: "\u{1F4F1}", webgl: "\u{1F3AE}",
  canvas: "\u{1F3A8}", audio: "\u{1F50A}", page: "\u{1F4C4}",
  raw: "\u{1F4DC}",
};

/* ------------------------------ helpers ------------------------------ */

function msg(e) {
  return e && e.message ? e.message : String(e);
}

function safe(fn) {
  try {
    const v = fn();
    return v === undefined ? "undefined" : v;
  } catch (e) {
    return "\u26A0 " + msg(e);
  }
}

function has(obj, prop) {
  try {
    return obj ? prop in obj : false;
  } catch (e) {
    return false;
  }
}

function humanize(k) {
  return k.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
}

function objRows(obj) {
  return Object.entries(obj || {}).map(([k, v]) => [humanize(k), v]);
}

/* ------------------------------ parsing ------------------------------ */

function parseBrowser(ua) {
  const uad = navigator.userAgentData;
  if (uad && uad.brands && uad.brands.length) {
    const cands = uad.brands.filter((b) => b && !/^not/i.test(b.brand || ""));
    if (cands.length) {
      const named = cands.find((b) => !/^chromium$/i.test(b.brand || ""));
      const pick = named || cands[cands.length - 1];
      return { name: pick.brand, version: pick.version };
    }
  }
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

function parseEngine(ua) {
  if (/Gecko\/[\d.]+/.test(ua) && !/like Gecko/i.test(ua)) return "Gecko";
  if (/AppleWebKit\/[\d.]+/i.test(ua)) {
    return /(Chrome|Chromium|Edg|OPR)/i.test(ua) ? "Blink" : "WebKit";
  }
  if (/Trident\/|MSIE/.test(ua)) return "Trident";
  return "Unknown";
}

function parseOS(ua) {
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

/* ------------------------- sync collection ------------------------- */

function collectBrowser() {
  const n = navigator;
  DATA.browser = {
    user_agent: n.userAgent,
    app_code_name: n.appCodeName,
    app_name: n.appName,
    app_version: n.appVersion,
    product: n.product,
    product_sub: n.productSub,
    vendor: n.vendor,
    vendor_sub: n.vendorSub,
    do_not_track: n.doNotTrack,
    webdriver: n.webdriver,
    pdf_viewer_enabled: n.pdfViewerEnabled,
    plugins: n.plugins ? Array.from(n.plugins).map((p) => p.name) : [],
    mime_types_count: n.mimeTypes ? n.mimeTypes.length : 0,
  };
}

function collectHints() {
  const uad = navigator.userAgentData;
  if (!uad) {
    DATA.hints = { supported: false };
    return;
  }
  DATA.hints = {
    supported: true,
    brands: uad.brands,
    mobile: uad.mobile,
    platform: uad.platform,
    platform_version: uad.platformVersion,
    full_version_list: uad.fullVersionList,
  };
}

function collectHardwareOS() {
  const ua = navigator.userAgent;
  DATA.hardware = {
    hardware_concurrency: navigator.hardwareConcurrency,
    device_memory_gb: navigator.deviceMemory,
    max_touch_points: navigator.maxTouchPoints,
  };
  DATA.os = {
    parsed_os: parseOS(ua),
    parsed_browser: parseBrowser(ua),
    engine: parseEngine(ua),
    platform: navigator.platform,
    oscpu: navigator.oscpu,
  };
}

function collectDisplay() {
  const s = screen;
  const o = s.orientation;
  DATA.display = {
    screen_width: s.width,
    screen_height: s.height,
    avail_width: s.availWidth,
    avail_height: s.availHeight,
    color_depth: s.colorDepth,
    pixel_depth: s.pixelDepth,
    orientation_type: o ? o.type : undefined,
    orientation_angle: o ? o.angle : undefined,
    device_pixel_ratio: window.devicePixelRatio,
    inner_width: window.innerWidth,
    inner_height: window.innerHeight,
    outer_width: window.outerWidth,
    outer_height: window.outerHeight,
    screen_x: window.screenX,
    screen_y: window.screenY,
    document_client_width: document.documentElement.clientWidth,
    document_client_height: document.documentElement.clientHeight,
    visual_viewport: window.visualViewport
      ? {
          width: window.visualViewport.width,
          height: window.visualViewport.height,
          scale: window.visualViewport.scale,
          offset_left: window.visualViewport.offsetLeft,
          offset_top: window.visualViewport.offsetTop,
        }
      : undefined,
  };
}

function collectMediaQueries() {
  const queries = {
    "prefers-color-scheme: dark": "(prefers-color-scheme: dark)",
    "prefers-color-scheme: light": "(prefers-color-scheme: light)",
    "prefers-reduced-motion: reduce": "(prefers-reduced-motion: reduce)",
    "prefers-reduced-transparency: reduce": "(prefers-reduced-transparency: reduce)",
    "prefers-contrast: more": "(prefers-contrast: more)",
    "color-gamut: srgb": "(color-gamut: srgb)",
    "color-gamut: p3": "(color-gamut: p3)",
    "color-gamut: rec2020": "(color-gamut: rec2020)",
    "dynamic-range: high": "(dynamic-range: high)",
    "pointer: fine": "(pointer: fine)",
    "pointer: coarse": "(pointer: coarse)",
    "pointer: none": "(pointer: none)",
    "hover: hover": "(hover: hover)",
    "hover: none": "(hover: none)",
    "any-pointer: fine": "(any-pointer: fine)",
    "any-pointer: coarse": "(any-pointer: coarse)",
    monochrome: "(monochrome)",
    grid: "(grid)",
    "update: fast": "(update: fast)",
    "forced-colors: active": "(forced-colors: active)",
    "inverted-colors: inverted": "(inverted-colors: inverted)",
  };
  const out = {};
  for (const [label, q] of Object.entries(queries)) {
    out[label] = safe(() => window.matchMedia(q).matches);
  }
  DATA.media_queries = out;
}

function collectLocale() {
  const dt = Intl.DateTimeFormat().resolvedOptions();
  let coll = {};
  try {
    coll = Intl.Collation().resolvedOptions();
  } catch (e) {}
  const off = -new Date().getTimezoneOffset();
  const sign = off >= 0 ? "+" : "-";
  const absMin = Math.abs(off);
  DATA.locale = {
    language: navigator.language,
    languages: navigator.languages,
    resolved_locale: dt.locale,
    time_zone: dt.timeZone,
    calendar: dt.calendar,
    numbering_system: dt.numberingSystem,
    hour_cycle: dt.hourCycle,
    collation: coll,
    timezone_offset_minutes: new Date().getTimezoneOffset(),
    utc_offset:
      "UTC" +
      sign +
      String(Math.floor(absMin / 60)).padStart(2, "0") +
      ":" +
      String(absMin % 60).padStart(2, "0"),
    local_time: new Date().toString(),
  };
}

function collectNetwork() {
  const c = navigator.connection;
  DATA.network = {
    on_line: navigator.onLine,
    connection: c
      ? {
          effective_type: c.effectiveType,
          downlink_mbps: c.downlink,
          downlink_max_mbps: c.downlinkMax,
          rtt_ms: c.rtt,
          save_data: c.saveData,
          type: c.type,
        }
      : undefined,
    location: {
      href: location.href,
      origin: location.origin,
      protocol: location.protocol,
      host: location.host,
      hostname: location.hostname,
      port: location.port,
      pathname: location.pathname,
      search: location.search,
      hash: location.hash,
    },
    referrer: document.referrer || "(empty)",
  };
}

function collectStorage() {
  let ls = { available: false },
    ss = { available: false };
  try {
    localStorage.setItem("__ab", "1");
    const keys = Object.keys(localStorage);
    localStorage.removeItem("__ab");
    ls = { available: true, length: localStorage.length, keys: keys };
  } catch (e) {
    ls = { available: false, error: msg(e) };
  }
  try {
    sessionStorage.setItem("__ab", "1");
    const keys = Object.keys(sessionStorage);
    sessionStorage.removeItem("__ab");
    ss = { available: true, length: sessionStorage.length, keys: keys };
  } catch (e) {
    ss = { available: false, error: msg(e) };
  }
  let idb = false;
  try {
    idb = typeof indexedDB !== "undefined";
  } catch (e) {}
  DATA.storage = {
    cookie_enabled: navigator.cookieEnabled,
    cookie: document.cookie || "(empty)",
    local_storage: ls,
    session_storage: ss,
    indexed_db: idb,
    open_database: typeof window.openDatabase !== "undefined",
  };
}

const PERMISSION_NAMES = [
  "geolocation", "notifications", "persistent-storage", "push",
  "clipboard-read", "clipboard-write", "camera", "microphone",
  "background-sync", "background-fetch", "accelerometer", "gyroscope",
  "magnetometer", "ambient-light-sensor", "bluetooth", "usb", "serial",
  "hid", "idle-detector", "screen-wake-lock", "storage-access",
  "screen-display", "window-management", "local-fonts", "identity-credential",
  "publickey-credentials-get", "publickey-credentials-create",
  "speaker-selection", "capture", "midi", "web-share",
];

async function collectPermissions() {
  const out = {};
  if (navigator.permissions && navigator.permissions.query) {
    await Promise.all(
      PERMISSION_NAMES.map(async (name) => {
        out[name] = await navigator.permissions
          .query({ name })
          .then((s) => s.state)
          .catch(() => "unsupported");
      })
    );
  } else {
    out._note = "Permissions API not available";
  }
  DATA.permissions = out;
  render();
}

function collectDeviceApis() {
  const n = navigator;
  DATA.device_apis = {
    bluetooth: has(n, "bluetooth"),
    usb: has(n, "usb"),
    serial: has(n, "serial"),
    hid: has(n, "hid"),
    xr: has(n, "xr"),
    geolocation: has(n, "geolocation"),
    media_devices: has(n, "mediaDevices"),
    share: has(n, "share"),
    credentials: has(n, "credentials"),
    wake_lock: has(n, "wakeLock"),
    media_session: has(n, "mediaSession"),
    scheduling: has(n, "scheduling"),
    contact_picker: has(n, "contactPicker") || has(n, "contacts"),
    file_system: has(n, "fileSystem"),
    virtual_keyboard: has(n, "virtualKeyboard"),
    ink: has(n, "ink"),
    gpu: has(n, "gpu"),
    lock_manager: has(n, "lockManager"),
    clipboard: has(n, "clipboard"),
    service_worker: has(n, "serviceWorker"),
    picture_in_picture: document.pictureInPictureEnabled,
    get_gamepads: safe(() => navigator.getGamepads().length),
    is_secure_context: window.isSecureContext,
    crypto: has(window, "crypto"),
    crypto_subtle: window.crypto ? has(window.crypto, "subtle") : false,
  };
}

function collectWebGL() {
  try {
    const canvas = document.createElement("canvas");
    const gl = canvas.getContext("webgl") || canvas.getContext("experimental-webgl");
    if (!gl) {
      DATA.webgl = { supported: false };
      return;
    }
    const dbg = gl.getExtension("WEBGL_debug_renderer_info");
    DATA.webgl = {
      supported: true,
      vendor: gl.getParameter(gl.VENDOR),
      renderer: gl.getParameter(gl.RENDERER),
      version: gl.getParameter(gl.VERSION),
      shading_language_version: gl.getParameter(gl.SHADING_LANGUAGE_VERSION),
      unmasked_vendor: dbg ? gl.getParameter(dbg.UNMASKED_VENDOR_WEBGL) : undefined,
      unmasked_renderer: dbg ? gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) : undefined,
      max_texture_size: gl.getParameter(gl.MAX_TEXTURE_SIZE),
      max_renderbuffer_size: gl.getParameter(gl.MAX_RENDERBUFFER_SIZE),
      max_viewport_dims: Array.from(gl.getParameter(gl.MAX_VIEWPORT_DIMS) || []),
      max_combined_texture_image_units: gl.getParameter(gl.MAX_COMBINED_TEXTURE_IMAGE_UNITS),
      max_vertex_texture_image_units: gl.getParameter(gl.MAX_VERTEX_TEXTURE_IMAGE_UNITS),
      max_fragment_uniform_vectors: gl.getParameter(gl.MAX_FRAGMENT_UNIFORM_VECTORS),
      max_vertex_uniform_vectors: gl.getParameter(gl.MAX_VERTEX_UNIFORM_VECTORS),
      max_vertex_attribs: gl.getParameter(gl.MAX_VERTEX_ATTRIBS),
      max_anisotropy: dbg ? gl.getParameter(dbg.MAX_TEXTURE_MAX_ANISOTROPY_EXT) : undefined,
      extensions: gl.getSupportedExtensions(),
    };
  } catch (e) {
    DATA.webgl = { supported: false, error: msg(e) };
  }
}

function collectPage() {
  DATA.page = {
    history_length: history.length,
    character_set: document.characterSet,
    input_encoding: document.inputEncoding,
    compat_mode: document.compatMode,
    ready_state: document.readyState,
    is_secure_context: window.isSecureContext,
    origin: location.origin,
    title: document.title,
  };
}

/* ------------------------- async collection ------------------------- */

async function collectServerInfo() {
  try {
    const res = await fetch("/api/info", { cache: "no-store" });
    if (!res.ok) throw new Error("HTTP " + res.status);
    DATA.server = await res.json();
    render();
  } catch (e) {
    DATA.server_error = msg(e);
    render();
  }
}

async function collectHighEntropy() {
  try {
    const uad = navigator.userAgentData;
    if (!uad || typeof uad.getHighEntropyValues !== "function") {
      DATA.hints_error = "userAgentData.getHighEntropyValues not available";
      render();
      return;
    }
    DATA.hints_high_entropy = await uad.getHighEntropyValues([
      "architecture", "model", "platformVersion", "fullVersionList",
      "bitness", "wow64", "formFactor", "uaFullVersion",
    ]);
    render();
  } catch (e) {
    DATA.hints_error = msg(e) + " (high-entropy hints require a secure context)";
    render();
  }
}

async function collectStorageEstimate() {
  try {
    if (navigator.storage && navigator.storage.estimate) {
      const est = await navigator.storage.estimate();
      DATA.storage_estimate = {
        usage_bytes: est.usage,
        quota_bytes: est.quota,
        usage_mb: est.usage ? (est.usage / 1048576).toFixed(2) : 0,
        quota_mb: est.quota ? (est.quota / 1048576).toFixed(2) : 0,
        usage_pct: est.quota ? ((est.usage / est.quota) * 100).toFixed(4) : null,
      };
      render();
    }
  } catch (e) {}
}

async function sha256(str) {
  if (window.crypto && crypto.subtle) {
    const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(str));
    return Array.from(new Uint8Array(buf))
      .map((b) => b.toString(16).padStart(2, "0"))
      .join("");
  }
  let h = 0xcbf29ce484222325n;
  const prime = 0x100000001b3n;
  for (let i = 0; i < str.length; i++) {
    h ^= BigInt(str.charCodeAt(i));
    h = (h * prime) & 0xffffffffffffffffn;
  }
  return "fnv1a:" + h.toString(16);
}

async function collectCanvas() {
  try {
    const canvas = document.createElement("canvas");
    canvas.width = 2400;
    canvas.height = 240;
    const ctx = canvas.getContext("2d");
    ctx.textBaseline = "top";
    ctx.font = "14px 'Arial'";
    ctx.fillStyle = "#f6f6f6";
    ctx.fillRect(0, 0, 240, 60);
    ctx.fillStyle = "#069";
    ctx.textBaseline = "alphabetic";
    ctx.fillText("Cwm fjordbank gödel \u{1F431}", 2, 15);
    ctx.fillStyle = "rgba(102, 204, 0, 0.2)";
    ctx.font = "18pt 'Arial'";
    ctx.fillText("Aa Bb 0123", 2, 45);
    ctx.fillStyle = "#f6f6f6";
    ctx.fillRect(0, 0, 240, 60);
    ctx.fillStyle = "#024";
    ctx.font = "16px 'PingFang SC'";
    ctx.fillText("\u7532fcfSeD29", 2, 60);
    ctx.fillStyle = "#069";
    ctx.font = "14px 'Hiragino Sans'";
    ctx.fillText("\u30C6\u30B9\u30C8", 2, 80);
    const grd = ctx.createLinearGradient(0, 0, 240, 20);
    grd.addColorStop(0, "red");
    grd.addColorStop(1, "blue");
    ctx.fillStyle = grd;
    ctx.fillRect(0, 100, 240, 20);
    const dataUrl = canvas.toDataURL();
    const hash = await sha256(dataUrl);
    DATA.canvas = {
      hash: hash,
      data_url_length: dataUrl.length,
      data_url_prefix: dataUrl.slice(0, 64) + "\u2026",
    };
    render();
  } catch (e) {
    DATA.canvas = { error: msg(e) };
    render();
  }
}

async function collectAudio() {
  try {
    const Ctor = window.OfflineAudioContext || window.webkitOfflineAudioContext;
    if (!Ctor) {
      DATA.audio = { supported: false };
      return;
    }
    const ctx = new Ctor(1, 5000, 44100);
    const osc = ctx.createOscillator();
    osc.type = "triangle";
    osc.frequency.value = 10000;
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -50;
    comp.knee.value = 40;
    comp.ratio.value = 12;
    comp.attack.value = 0;
    comp.release.value = 0.25;
    osc.connect(comp);
    comp.connect(ctx.destination);
    osc.start(0);
    const buffer = await ctx.startRendering();
    const data = buffer.getChannelData(0);
    let sum = 0;
    for (let i = 0; i < data.length; i++) sum += Math.abs(data[i]);
    DATA.audio = {
      supported: true,
      sample_rate: buffer.sampleRate,
      length: buffer.length,
      channel_data_sum: sum,
    };
    render();
  } catch (e) {
    DATA.audio = { supported: false, error: msg(e) };
    render();
  }
}

async function collectWebRTC() {
  try {
    if (typeof RTCPeerConnection === "undefined") {
      DATA.webrtc = { supported: false };
      return;
    }
    const pc = new RTCPeerConnection({ iceServers: [] });
    const ips = new Set();
    pc.onicecandidate = (e) => {
      if (e.candidate) {
        const m = e.candidate.match(/(\d{1,3}\.){3}\d{1,3}/);
        if (m) ips.add(m[0]);
      }
    };
    pc.createDataChannel("x");
    await pc.setLocalDescription(await pc.createOffer());
    await new Promise((resolve) => {
      if (pc.iceGatheringState === "complete") return resolve();
      const t = setTimeout(resolve, 2000);
      pc.addEventListener("icegatheringstatechange", () => {
        if (pc.iceGatheringState === "complete") {
          clearTimeout(t);
          resolve();
        }
      });
    });
    DATA.webrtc = {
      supported: true,
      local_ips: Array.from(ips),
      note: ips.size ? "" : "IPs may be hidden (mDNS privacy)",
    };
    render();
  } catch (e) {
    DATA.webrtc = { supported: false, error: msg(e) };
    render();
  }
}

/* ----------------------------- rendering ----------------------------- */

function formatValue(v) {
  if (v === undefined) return document.createTextNode("undefined");
  if (v === null) return document.createTextNode("null");
  if (typeof v === "boolean") return document.createTextNode(v ? "true" : "false");
  if (typeof v === "number") return document.createTextNode(String(v));
  if (typeof v === "string") return document.createTextNode(v === "" ? "(empty)" : v);
  if (v instanceof Node) return v;
  if (Array.isArray(v)) {
    if (v.length === 0) return document.createTextNode("[]");
    return document.createTextNode(JSON.stringify(v));
  }
  return document.createTextNode(JSON.stringify(v));
}

function buildRow(label, value) {
  const wrap = document.createElement("div");
  wrap.className = "row";
  const dt = document.createElement("dt");
  dt.textContent = label;
  const dd = document.createElement("dd");
  dd.append(formatValue(value));
  wrap.append(dt, dd);
  return wrap;
}

function buildHeading(text) {
  const div = document.createElement("div");
  div.className = "row-heading";
  div.textContent = text;
  return div;
}

function serverRows() {
  if (DATA.server === null) {
    return [["Status", DATA.server_error ? "error: " + DATA.server_error : "loading\u2026"]];
  }
  const s = DATA.server;
  const rows = [
    ["---", "Connection"],
    ["Real client IP", s.client.real_ip],
    ["Direct socket peer", s.client.direct_peer_ip + ":" + s.client.direct_peer_port],
    ["X-Forwarded-For", s.client.x_forwarded_for || "(not set)"],
    ["Scheme", s.request.scheme],
    ["---", "IP enrichment (whois)"],
    ["IP type", s.enrichment ? s.enrichment.ip_type : undefined],
    ["Organization / ISP", s.enrichment ? s.enrichment.organization : undefined],
    ["Network block", s.enrichment ? s.enrichment.network : undefined],
    ["ASN", s.enrichment ? s.enrichment.asn : undefined],
    ["Whois note", s.enrichment ? s.enrichment.note : undefined],
    ["---", "Request"],
    ["Method", s.request.method],
    ["Path", s.request.path],
    ["HTTP version", s.request.http_version],
    ["Generated at (UTC)", s.generated_at_utc],
    ["---", "Server"],
    ["Software", s.server.software],
    ["Python", s.server.python],
    ["Hostname", s.server.hostname],
    ["Server platform", s.server.platform],
    ["---", "Request headers (" + Object.keys(s.headers).length + ")"],
  ];
  for (const [k, v] of Object.entries(s.headers)) rows.push([k, v]);
  if (Object.keys(s.proxy_added_headers || {}).length) {
    rows.push(["---", "Proxy-added headers"]);
    for (const [k, v] of Object.entries(s.proxy_added_headers)) rows.push([k, v]);
  }
  return rows;
}

function getSections() {
  return [
    {
      id: "summary",
      title: "Summary",
      note: "The highlights \u2014 everything else is below.",
      open: true,
      rows: () => {
        const b = DATA.os.parsed_browser || parseBrowser(navigator.userAgent);
        return [
          ["Browser", (b.name + " " + (b.version || "")).trim()],
          ["Engine", DATA.os.engine],
          ["Operating system", DATA.os.parsed_os],
          ["Platform", navigator.platform],
          ["Client IP (server view)", DATA.server ? DATA.server.client.real_ip : "loading\u2026"],
          ["Time zone", DATA.locale.time_zone],
          ["Language", navigator.language],
          ["Screen", screen.width + " \u00D7 " + screen.height + " @ " + window.devicePixelRatio + "x"],
          ["Viewport", window.innerWidth + " \u00D7 " + window.innerHeight],
          ["Secure context", window.isSecureContext ? "yes" : "no (HTTP)"],
        ];
      },
    },
    {
      id: "server",
      title: "Server-side view \u2014 what the server sees",
      note: "Captured by the backend from the actual HTTP request. The browser's own JavaScript cannot see these.",
      open: true,
      rows: serverRows,
    },
    { id: "browser", title: "Browser (navigator)", rows: () => objRows(DATA.browser) },
    {
      id: "hints",
      title: "Client Hints (User-Agent Client Hints)",
      note: "Chromium's modern replacement for User-Agent parsing.",
      rows: () => {
        const rows = objRows(DATA.hints);
        if (DATA.hints_high_entropy) {
          rows.push(["---", "High-entropy values"]);
          rows.push(...objRows(DATA.hints_high_entropy));
        }
        if (DATA.hints_error) rows.push(["High-entropy error", DATA.hints_error]);
        return rows;
      },
    },
    { id: "hardware", title: "Hardware", rows: () => objRows(DATA.hardware) },
    { id: "os", title: "Operating system", rows: () => objRows(DATA.os) },
    { id: "display", title: "Display", rows: () => objRows(DATA.display) },
    { id: "media", title: "Media queries", rows: () => objRows(DATA.media_queries) },
    { id: "locale", title: "Locale & time", rows: () => objRows(DATA.locale) },
    { id: "network", title: "Network & connection", rows: () => objRows(DATA.network) },
    { id: "webrtc", title: "WebRTC", rows: () => objRows(DATA.webrtc || { status: "loading\u2026" }) },
    {
      id: "storage",
      title: "Storage & cookies",
      rows: () => {
        const rows = objRows(DATA.storage);
        if (DATA.storage_estimate) {
          rows.push(["---", "Storage estimate"]);
          rows.push(...objRows(DATA.storage_estimate));
        }
        return rows;
      },
    },
    { id: "permissions", title: "Permissions", rows: () => objRows(DATA.permissions) },
    { id: "device", title: "Device APIs", rows: () => objRows(DATA.device_apis) },
    { id: "webgl", title: "WebGL", rows: () => objRows(DATA.webgl || { status: "loading\u2026" }) },
    { id: "canvas", title: "Canvas fingerprint", rows: () => objRows(DATA.canvas || { status: "loading\u2026" }) },
    { id: "audio", title: "Audio fingerprint", rows: () => objRows(DATA.audio || { status: "loading\u2026" }) },
    { id: "page", title: "Page & misc", rows: () => objRows(DATA.page) },
  ];
}

/* ------------------------- window chrome ------------------------- */

function windowState(id) {
  let st = winState.get(id);
  if (!st) {
    st = { open: true, hidden: false, maximized: false };
    winState.set(id, st);
  }
  return st;
}

function tbButton(glyph, label, handler) {
  const b = document.createElement("button");
  b.type = "button";
  b.className = "tb-btn";
  b.textContent = glyph;
  b.title = label;
  b.setAttribute("aria-label", label);
  b.addEventListener("click", (e) => {
    e.preventDefault();
    e.stopPropagation();
    handler();
  });
  return b;
}

function buildTitlebar(id, title, actions) {
  const sum = document.createElement("summary");
  sum.className = "titlebar";
  const icon = document.createElement("span");
  icon.className = "title-icon";
  icon.textContent = SECTION_ICONS[id] || "\u{1F5B4}";
  icon.setAttribute("aria-hidden", "true");
  const text = document.createElement("span");
  text.className = "title-text";
  text.textContent = title;
  const btns = document.createElement("span");
  btns.className = "title-buttons";
  btns.append(
    tbButton("_", "Minimize", actions.min),
    tbButton("\u25A1", "Maximize", actions.max),
    tbButton("\u00D7", "Close", actions.close)
  );
  sum.append(icon, text, btns);
  return sum;
}

function windowActions(id, det) {
  const st = windowState(id);
  return {
    min: () => {
      det.open = false;
    },
    max: () => {
      st.maximized = !st.maximized;
      det.classList.toggle("maximized", st.maximized);
    },
    close: () => {
      st.hidden = true;
      det.classList.add("hidden");
      syncTaskbar();
    },
  };
}

function buildSection(sec) {
  const st = windowState(sec.id);
  const det = document.createElement("details");
  det.className = "win section";
  det.id = "sec-" + sec.id;
  det.open = st.open;
  if (st.hidden) det.classList.add("hidden");
  if (st.maximized) det.classList.add("maximized");
  det.addEventListener("toggle", () => {
    st.open = det.open;
    syncTaskbar();
  });
  det.append(buildTitlebar(sec.id, sec.title, windowActions(sec.id, det)));
  const body = document.createElement("div");
  body.className = "win-body";
  if (sec.note) {
    const p = document.createElement("p");
    p.className = "note";
    p.textContent = sec.note;
    body.append(p);
  }
  const dl = document.createElement("dl");
  for (const row of sec.rows()) {
    if (Array.isArray(row) && row.length === 2 && row[0] === "---") {
      dl.append(buildHeading(row[1]));
    } else {
      dl.append(buildRow(row[0], row[1]));
    }
  }
  body.append(dl);
  det.append(body);
  return det;
}

function buildRawSection() {
  const st = windowState("raw");
  const det = document.createElement("details");
  det.className = "win section raw";
  det.id = "sec-raw";
  det.open = st.open;
  if (st.hidden) det.classList.add("hidden");
  if (st.maximized) det.classList.add("maximized");
  det.addEventListener("toggle", () => {
    st.open = det.open;
    syncTaskbar();
  });
  det.append(
    buildTitlebar(
      "raw",
      "Raw JSON \u2014 everything, machine-readable",
      windowActions("raw", det)
    )
  );
  const body = document.createElement("div");
  body.className = "win-body";
  const btn = document.createElement("button");
  btn.type = "button";
  btn.className = "copy-btn";
  btn.textContent = "Copy JSON";
  btn.addEventListener("click", async () => {
    const original = btn.textContent;
    try {
      await navigator.clipboard.writeText(JSON.stringify(DATA, null, 2));
      btn.textContent = "Copied!";
    } catch (e) {
      btn.textContent = "Copy failed";
    }
    setTimeout(() => {
      btn.textContent = original;
    }, 1500);
  });
  const pre = document.createElement("pre");
  pre.textContent = JSON.stringify(DATA, null, 2);
  body.append(btn, pre);
  det.append(body);
  return det;
}

/* ------------------------------ taskbar ------------------------------ */

function allWindowIds() {
  return [...getSections().map((s) => s.id), "raw"];
}

function setAllWindows(props) {
  for (const id of allWindowIds()) {
    const st = windowState(id);
    Object.assign(st, props);
    const det = document.getElementById("sec-" + id);
    if (!det) continue;
    if (props.open !== undefined) det.open = props.open;
    if (props.hidden !== undefined) det.classList.toggle("hidden", props.hidden);
  }
  syncTaskbar();
}

function buildTaskbar() {
  const bar = document.getElementById("taskbar");
  if (!bar) return;
  bar.textContent = "";

  const titles = new Map(getSections().map((s) => [s.id, s.title]));
  titles.set("raw", "Raw JSON \u2014 everything, machine-readable");

  // Start button + menu
  const start = document.createElement("button");
  start.type = "button";
  start.className = "start-btn";
  const logo = document.createElement("span");
  logo.className = "start-logo";
  logo.setAttribute("aria-hidden", "true");
  for (const c of ["logo-red", "logo-green", "logo-blue", "logo-yellow"]) {
    const cell = document.createElement("span");
    cell.className = c;
    logo.append(cell);
  }
  const startText = document.createElement("span");
  startText.textContent = "Start";
  start.append(logo, startText);

  const menu = document.createElement("div");
  menu.className = "start-menu";
  menu.hidden = true;
  const menuItems = [
    ["Expand all windows", () => setAllWindows({ open: true })],
    ["Minimize all windows", () => setAllWindows({ open: false })],
    ["Restore all windows", () => setAllWindows({ hidden: false })],
  ];
  for (const [label, action] of menuItems) {
    const item = document.createElement("button");
    item.type = "button";
    item.textContent = label;
    item.addEventListener("click", () => {
      action();
      menu.hidden = true;
    });
    menu.append(item);
  }
  start.addEventListener("click", (e) => {
    e.stopPropagation();
    menu.hidden = !menu.hidden;
  });
  if (!buildTaskbar._docListener) {
    buildTaskbar._docListener = true;
    document.addEventListener("click", () => {
      const m = document.querySelector(".start-menu");
      if (m) m.hidden = true;
    });
  }

  const sep = document.createElement("span");
  sep.className = "taskbar-sep";
  sep.setAttribute("aria-hidden", "true");
  bar.append(start, menu, sep);

  // One taskbar button per window
  for (const id of allWindowIds()) {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "task-btn";
    b.dataset.win = id;
    const icon = document.createElement("span");
    icon.className = "task-icon";
    icon.textContent = SECTION_ICONS[id] || "\u{1F5B4}";
    icon.setAttribute("aria-hidden", "true");
    const label = document.createElement("span");
    label.className = "task-label";
    label.textContent = titles.get(id) || id;
    b.append(icon, label);
    b.addEventListener("click", () => {
      const st = windowState(id);
      const det = document.getElementById("sec-" + id);
      if (!det) return;
      if (st.hidden) {
        st.hidden = false;
        det.classList.remove("hidden");
      } else {
        det.open = !det.open; // fires the toggle listener -> syncTaskbar
      }
      syncTaskbar();
    });
    bar.append(b);
  }
  syncTaskbar();
}

function syncTaskbar() {
  const bar = document.getElementById("taskbar");
  if (!bar) return;
  for (const b of bar.querySelectorAll(".task-btn")) {
    const st = winState.get(b.dataset.win) || { open: true, hidden: false };
    b.classList.toggle("active", !st.hidden && st.open);
    b.classList.toggle("closed", st.hidden);
  }
}

function render() {
  const app = document.getElementById("app");
  if (!app) return;
  const scrollY = window.scrollY;
  app.textContent = "";
  for (const sec of getSections()) app.append(buildSection(sec));
  app.append(buildRawSection());
  app.setAttribute("aria-busy", "false");
  buildTaskbar();
  window.scrollTo(0, scrollY);
}

/* -------------------------------- boot -------------------------------- */

function boot() {
  collectBrowser();
  collectHints();
  collectHardwareOS();
  collectDisplay();
  collectMediaQueries();
  collectLocale();
  collectNetwork();
  collectStorage();
  collectDeviceApis();
  collectWebGL();
  collectPage();
  render();

  collectServerInfo();
  collectHighEntropy();
  collectStorageEstimate();
  collectCanvas();
  collectAudio();
  collectWebRTC();
  collectPermissions();
}

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", boot);
} else {
  boot();
}