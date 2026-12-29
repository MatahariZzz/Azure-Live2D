(() => {
  "use strict";

  const { I18N, TESTER_I18N, ANDROID_I18N } = window.AzureText; // web/i18n.js

  // ---------------------------------------------------------------------------
  // 2. Constants & State
  // ---------------------------------------------------------------------------
  const TRACK_BASE = 0;
  const TRACK_TALK_BODY = 20;
  const TRACK_TALK_MOUTH = 21;
  const TRACK_TOUCH_MOUTH = 22;
  const TRACK_TOUCH_BODY = 23;

  const LOOK_RESPONSIVENESS = 10;
  const LOOK_MAX_OFFSET = 0.05;
  const LOOK_SATURATION_DISTANCE = 0.35;
  const PAT_ZONE_CENTER = 1.7;
  const PAT_ZONE_RADIUS = 1.7;
  const CHEEK_ZONE_CENTER = -0.35;
  const CHEEK_ZONE_RADIUS = 0.85;
  const HAND_ZONE_RADIUS = 1.3;
  const HAND_MAX_OFFSET = 1.0;
  const FINGER_ZONE_RADIUS = 0.8;
  const CHEEK_MAX_STRETCH = 0.35;
  const CHEEK_SIDEWAYS_STRETCH = 0.5;
  const LAYER_Z = 100000;
  const CHEEK_BONE_RE = /cheek|chin.*root|root.*chin/i;

  const QUICK_IDS = [
    "nonomi", "noa", "hoshino", "hina", "mika", "shiroko", "aru", "aris",
    "asuna", "yuuka", "ako", "airi",
  ];

  const APP_ROLE = new URLSearchParams(window.location.search).get("role") === "wallpaper" ? "wallpaper" : "control";

  // Wallpaper windows on further monitors carry their number; the main one is 0.
  const SCREEN = APP_ROLE === "wallpaper" ? Number(new URLSearchParams(window.location.search).get("screen")) || 0 : 0;
  // While the control window is in the tray, its page keeps the settings and the schedule but no scene.
  let asleep = new URLSearchParams(window.location.search).get("asleep") === "1", resumeIdle = false;
  const NEUTRAL_CAMERA = { cameraZoom: 100, offsetX: 0, offsetY: 0, flipX: false };

  const DEFAULT_SETTINGS = {
    mode: "live2d", // "live2d" | "general" | "local_spine"
    studentId: "nonomi",
    generalMediaPath: "",
    generalMediaKind: "", // "video" | "image" | "slides"
    localSpineDir: "",
    cameraZoom: 100,
    offsetX: 0,
    offsetY: 0,
    flipX: false,
    skipIntro: false,
    interaction: "enabled", // "enabled" | "gaze_only" | "disabled"
    hoverGaze: true,
    desktopClickMode: "direct", // "direct" | "alt" | "off"
    voiceEnabled: true,
    volume: 80,
    showSubtitles: true,
    autoGreet: true,
    fpsLimit: 60,
    smartSleep: true,
    runOnStartup: false,
    lang: "id",
    uiTheme: "light",
    mediaFit: "cover",
    parallax: true,
    favorites: ["nonomi", "aru", "shiroko", "aris"],
    cameras: {}, // own camera per character; the fields above are the one in use
    cameraDefault: null, // for characters without their own
    particles: true,
    autoChange: "off", // "off" | "timer" | "daily"
    autoMinutes: 30,
    autoPool: "favorites", // "favorites" | "cached" | "all"
    autoSlots: [{ at: "05:00", id: "" }, { at: "10:00", id: "" }, { at: "16:00", id: "" }, { at: "19:00", id: "" }], // "" picks by mood
    moodTurns: {}, // per mood: who was shown last and who has not had a turn yet
    autoDone: "", // the part of the day already applied, so a later manual choice stays
    batteryMode: "fps", // "normal" | "fps" | "pause"
    pauseMaximized: false,
    hotkeys: true,
    monitors: "primary", // "primary" | "all"
    screenStudents: {},
    musicEnabled: false,
    musicVolume: 40,
    greetBack: true,
    birthdays: true,
    birthdayDone: "", // the day whose birthday student was already shown
    userBirthday: "", // "YYYY-MM-DD", or "MM-DD" from before v1.6.1; only the day counts
    subtitleLang: "auto", // "auto" | "id" | "en" | "ja"
    clock: "off", // "off" | "tl" | "tr" | "bl" | "br"
    graphics: "high", // "high" | "low"
    hotkeyMods: "ctrl+alt+shift", // "ctrl+alt+shift" | "ctrl+alt" | "win+alt"
    hotkeyKeys: {}, // letters that differ from HOTKEYS
    extraStudents: [], // released after this version of the app
    gallerySort: "name", // "name" | "newest" | "birthday"
    voiceLevels: {}, // volume per character in percent of the common one, where it is not 100
    alarmOn: false,
    alarmAt: "07:00",
    alarmDone: "", // the alarm that already rang
    timerEnd: 0, // when the running timer ends, in ms
    ring: {}, // the last alarm or timer, for the page that speaks
    desktopStudents: {}, // Windows virtual desktop -> character
    desktopMain: "", // shown on desktops without their own
    slideSeconds: 300,
    cacheLimitGB: 5, // 0 = no limit
    seenVersion: "",
  };
  const LOCALES = { id: "id-ID", en: "en-GB", ja: "ja-JP" };
  const HOTKEYS = { next: "N", previous: "B", pause: "P", mute: "M", gallery: "G", picture: "S" };

  let settings = loadLocalSettings();
  let nativeState = {
    isNative: Boolean(window.chrome && window.chrome.webview) || Boolean(window.AzureAndroid),
    platform: window.AzureAndroid ? "android" : "windows",
    wallpaperMode: false,
    cachedStudents: ["nonomi"],
    cacheBytes: 0,
    paused: false,
    wallPaused: false,
    onBattery: false,
    monitorCount: 1,
    hotkeysBusy: "",
    musicFiles: null,
    slideFiles: null,
    desktop: { index: 0, count: 1 },
    testerMode: false,
  };

  let students = [];
  let studentsById = new Map();
  let groupedStudents = [];

  // Pixi & Spine state
  let app = null;
  let sceneContainer = null;
  let activeSpines = [];
  let activeBaseTextures = [];
  let mainSpine = null;
  let sceneData = null;
  let sceneArtBounds = null;
  let bleedGuardTexture = null;
  let bleedGuardLastMs = -Infinity;
  let bleedGuardPending = null;
  let bleedGuardGeneration = 0;
  let bleedGuardMaxScale = Infinity;
  let bleedGuardAsyncFailed = false;
  let idleShotAt = 0; // second at which the intro cuts to the shot that the idle continues; 0 once it has
  let planIdleFrame = null;
  let cameraTransition = null;
  let lastFramingTarget = null;
  let timeline = null;
  let loadedSpines = [];
  let loadToken = 0;
  let currentStudentId = null;
  const LOBBY_CAMERA = { x: -1366, y: -1986, width: 2732, height: 2048 };
  let CAMERA = LOBBY_CAMERA;
  let reactionTracks = new Set([TRACK_TALK_BODY, TRACK_TALK_MOUTH, TRACK_TOUCH_MOUTH, TRACK_TOUCH_BODY]);

  let eyeBone = null;
  let headBone = null;
  let crownBone = null;
  let lookApplied = null;
  let lookTarget = null;
  let lookOffset = { x: 0, y: 0 };
  let lastLookUpdate = null;

  let cheekPrefix = null;
  let handBone = null;
  let handSpotSlots = [];
  let cheekDragBones = [];
  let touchMode = null;
  let currentTouchVariant = "";
  let dragBone = null;
  let dragRest = null;
  let dragLimit = 0;
  let dragOutward = null;
  let dragOffset = { x: 0, y: 0 };
  let dragApplied = null;

  let introFinished = false;
  let blockedUntil = 0;
  let randomIdleAt = new Map();
  let isPointerDown = false;
  let activeTouchArea = null;
  let activeAreaSince = 0;
  let activeAreaTriggered = false;
  let draggedBones = new Map();
  let hoverIdleTimer = null;

  // Audio & Real-time Lip-Sync state
  let currentAudio = null;
  let currentVoiceSource = null;
  let currentVoiceGain = null;
  let voiceAudioCtx = null;
  let voiceStartCtxTime = 0;
  let voiceOutLatency = 0;
  let voiceActiveFlag = false;
  let currentAudioUrl = "";
  let activeVoiceMeta = null;
  let voiceHideTimer = null;
  let voiceOutAnimTimer = null;
  let introSpeechState = null;
  let lastVoiceAt = 0;
  let voiceSeq = 0;

  let lipProfile = null;
  let lipActiveVariant = "01";
  let lipActiveStage = 0;
  let lipSmoothedLevel = 0;
  let lipLastMs = 0;
  let hadLipOverride = false;
  let lipAudioCtx = null;
  const voiceEnvelopeCache = new Map();
  const voiceInflightCache = new Map();
  let lipScratchCanvas = null;
  let lipScratchCtx = null;

  // Gallery filters
  let gallerySearch = "";
  let gallerySchool = "ALL";
  let filterFavOnly = false;
  let filterCachedOnly = false;

  // DOM helpers
  const $ = (id) => document.getElementById(id);
  const getDict = () => {
    let dict = { ...(I18N[settings.lang] || I18N.id) };
    if (nativeState.platform === "android") {
      dict = { ...dict, ...(ANDROID_I18N[settings.lang] || ANDROID_I18N.en) };
    }
    if (nativeState.testerMode) {
      dict = { ...dict, ...(TESTER_I18N[settings.lang] || TESTER_I18N.en) };
    }
    return dict;
  };
  const t = (key) => getDict()[key] || key;

  function loadLocalSettings() {
    try {
      const raw = localStorage.getItem("ba_live2d_settings_v1");
      if (raw) {
        const parsed = { ...DEFAULT_SETTINGS, ...JSON.parse(raw) };
        parsed.cameraZoom = clamp(Number(parsed.cameraZoom) || 100, 100, 200);
        return parsed;
      }
    } catch (_) {}
    return { ...DEFAULT_SETTINGS };
  }

  function saveSettings(pushToNative = true) {
    try {
      if (!SCREEN) localStorage.setItem("ba_live2d_settings_v1", JSON.stringify(settings));
    } catch (_) {}
    if (pushToNative && APP_ROLE === "control") {
      apiPost("/api/settings", settings).catch(() => {});
    }
  }

  let androidCbSeq = 0;
  const androidCallbacks = new Map();
  window.__azureAndroidResolve = (cbId, payloadJson, errMsg) => {
    const entry = androidCallbacks.get(cbId);
    if (!entry) return;
    androidCallbacks.delete(cbId);
    if (errMsg) {
      entry.reject(new Error(errMsg));
      return;
    }
    try {
      entry.resolve(JSON.parse(payloadJson));
    } catch (err) {
      entry.reject(err);
    }
  };

  function androidBridgeCall(url, bodyObj) {
    return new Promise((resolve, reject) => {
      const cbId = `az_${++androidCbSeq}`;
      androidCallbacks.set(cbId, { resolve, reject });
      window.AzureAndroid.callAsync(cbId, url, bodyObj === undefined ? "" : JSON.stringify(bodyObj));
    });
  }

  async function apiGet(url) {
    throw new Error("demo");
    if (window.AzureAndroid?.callAsync) {
      return androidBridgeCall(url);
    }
    const res = await fetch(url, { cache: "no-store" });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return res.json();
  }

  async function apiPost(url, body = {}) {
    throw new Error("demo");
    if (window.AzureAndroid?.callAsync) {
      return androidBridgeCall(url, body);
    }
    const res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return res.json();
  }

  // ---------------------------------------------------------------------------
  // 3. I18N & UI Synchronization
  // ---------------------------------------------------------------------------
  function updateWallpaperCtaUI() {
    if (APP_ROLE === "wallpaper") return;
    const active = Boolean(nativeState.wallpaperMode);
    const label = active ? t("btnStopWallpaper") : t("btnApplyWallpaper");
    const mainBtn = $("apply-wallpaper-btn");
    if (mainBtn) {
      mainBtn.classList.toggle("active-wallpaper", active);
      const span = mainBtn.querySelector("span");
      if (span) span.textContent = label;
    }
    const hubBtn = $("hub-apply-btn");
    if (hubBtn) {
      hubBtn.classList.toggle("active-wallpaper", active);
      hubBtn.textContent = label;
    }
    const welWallBtn = $("welcome-wall-btn");
    if (welWallBtn) {
      welWallBtn.classList.toggle("active-wallpaper", active);
      welWallBtn.textContent = label;
    }
  }

  function updateGeneralVideoAudio() {
    const vid = $("general-video");
    if (!vid) return;
    vid.volume = settings.voiceEnabled ? settings.volume / 100 : 0;
    const muteForControlEcho = (APP_ROLE === "control" && nativeState.wallpaperMode);
    vid.muted = !settings.voiceEnabled || settings.volume === 0 || muteForControlEcho;
  }

  const calm = window.matchMedia("(prefers-reduced-motion: reduce)"); // "Animation effects" is off in Windows
  const darkWindows = window.matchMedia("(prefers-color-scheme: dark)");
  darkWindows.addEventListener("change", () => applyTheme());
  function applyTheme() {
    const theme = settings.uiTheme === "auto" ? (darkWindows.matches ? "dark" : "light") : settings.uiTheme === "dark" ? "dark" : "light";
    document.documentElement.dataset.uiTheme = theme;
    for (const id of ["theme-toggle-btn", "hub-theme-toggle-btn"]) {
      const btn = $(id);
      if (!btn) continue;
      btn.querySelector(".theme-toggle-label").textContent = theme.toUpperCase();
      btn.querySelector(".theme-toggle-icon").textContent = theme === "light" ? "☼" : "◐";
      const hint = { id: "Ganti tema tampilan", ja: "テーマを切り替える" }[settings.lang] || "Switch color theme";
      btn.title = hint; btn.setAttribute("aria-label", hint);
    }
  }

  function applyI18n() {
    const dict = getDict();
    document.documentElement.lang = settings.lang;
    applyTheme();
    document.title = nativeState.testerMode ? "Azure Live2D Tester (5 Tema)" : "Azure Live2D";
    $("tester-top-badge")?.classList.toggle("hidden", !nativeState.testerMode);
    $("tester-hub-badge")?.classList.toggle("hidden", !nativeState.testerMode);
    const we = $("welcome-eyebrow");
    if (we) we.textContent = nativeState.testerMode ? "AZURE LIVE2D TESTER • 5 TEMA LIVE2D" : "AZURE LIVE2D • SIAP DIPAKAI";
    const hv = $("hub-ver-label");
    if (hv) {
      if (nativeState.testerMode) hv.textContent = "Tester Edition • 5 Tema Live2D Offline Ready";
      else if (nativeState.platform === "android") hv.textContent = "Android Live Wallpaper Engine";
      else hv.textContent = "Windows x64 Desktop Engine";
    }
    const ver = nativeState.version ? ` • ${nativeState.version}` : "";
    const ds = $("drawer-sub-label");
    if (ds) ds.textContent = nativeState.platform === "android" ? `Azure Live2D Android${ver}` : `Azure Live2D x64${ver}`;
    const isAndroid = nativeState.platform === "android";
    $("row-smart-sleep")?.classList.toggle("hidden", isAndroid);
    $("row-startup")?.classList.toggle("hidden", isAndroid);
    $("row-desk-click")?.classList.toggle("hidden", isAndroid);
    for (const id of ["open-cache-btn", "sec-auto", "sec-music", "row-battery", "row-maximized", "row-hotkeys", "sec-backup", "sec-alarm", "row-cache-limit", "sound-out-block", "pick-slides-btn", "picture-btn"]) $(id)?.classList.toggle("hidden", isAndroid);
    document.querySelectorAll("[data-i18n]").forEach((el) => {
      const k = el.getAttribute("data-i18n");
      if (dict[k]) el.textContent = dict[k];
    });
    document.querySelectorAll("[data-i18n-html]").forEach((el) => {
      const k = el.getAttribute("data-i18n-html");
      if (dict[k]) el.innerHTML = dict[k];
    });
    document.querySelectorAll("[data-i18n-title]").forEach((el) => {
      const k = el.getAttribute("data-i18n-title");
      if (dict[k]) { el.title = dict[k]; el.setAttribute("aria-label", dict[k]); }
    });
    document.querySelectorAll("[data-i18n-placeholder]").forEach((el) => {
      const k = el.getAttribute("data-i18n-placeholder");
      if (dict[k]) el.placeholder = dict[k];
    });
    labelControls();
    updateWallpaperCtaUI();
    updateStatusLabel();
    updateCacheLabel();
  }

  // Names for screen readers, taken from the text beside each control.
  function labelControls() {
    const name = (el, text) => { if (el && text) el.setAttribute("aria-label", text.trim()); };
    for (const row of document.querySelectorAll(".toggle-row")) name(row.querySelector("input"), row.querySelector("span")?.textContent);
    for (const row of document.querySelectorAll(".slider-row")) name(row.querySelector("input"), row.querySelector(".slider-label span")?.textContent);
    for (const group of document.querySelectorAll(".seg-group")) {
      group.setAttribute("role", "group");
      name(group, (group.closest(".field-block")?.querySelector("label") || group.closest(".setting-section")?.querySelector(".section-title"))?.textContent);
    }
    for (const close of document.querySelectorAll(".icon-close")) name(close, t("close"));
    name($("student-search"), t("searchPh"));
  }

  function updateStatusLabel() {
    const el = $("active-status-label");
    if (!el) return;
    let base = "";
    if (settings.mode === "general") {
      const file = settings.generalMediaPath ? settings.generalMediaPath.split(/[\\/]/).pop() : "Media";
      base = `${file} • General`;
    } else if (settings.mode === "local_spine") {
      const dir = settings.localSpineDir ? settings.localSpineDir.split(/[\\/]/).pop() : "Custom";
      base = `${dir} • Spine`;
    } else {
      const st = studentsById.get(settings.studentId);
      base = `${st ? st.name : settings.studentId} • Live2D`;
    }
    el.textContent = (APP_ROLE === "control" && nativeState.wallpaperMode)
      ? `${base} • ${t("statusWallActive")}`
      : base;
  }

  function updateCacheLabel() {
    const el = $("cache-stats-text");
    if (!el) return;
    const dict = getDict();
    const count = nativeState.cachedStudents ? nativeState.cachedStudents.length : 1;
    const mb = (nativeState.cacheBytes || 0) / (1024 * 1024);
    el.textContent = dict.cacheFmt(count, mb);
  }

  function setLoading(msg, retry = null) {
    const el = $("loading");
    const txt = $("loading-text");
    if (!el || !txt) return;
    $("loading-retry").classList.toggle("hidden", !retry);
    $("loading-retry").onclick = retry;
    el.classList.toggle("failed", Boolean(retry));
    if (msg) {
      txt.textContent = msg;
      el.classList.remove("hidden");
    } else {
      el.classList.add("hidden");
    }
  }

  function syncOverlayState() {
    const anyOpen =
      !$("hub-modal").classList.contains("hidden") ||
      !$("settings-drawer").classList.contains("hidden");
    document.body.classList.toggle("overlay-open", anyOpen);
  }

  function setWallpaperModeUI(isWallpaper) {
    queueMicrotask(updateMusic);
    nativeState.wallpaperMode = Boolean(isWallpaper);
    if (APP_ROLE === "wallpaper") {
      document.body.classList.add("wallpaper-mode");
      $("hub-modal").classList.add("hidden");
      $("settings-drawer").classList.add("hidden");
      $("variant-modal").classList.add("hidden");
      $("interaction-hint").classList.add("hidden");
      syncOverlayState();
    } else {
      document.body.classList.remove("wallpaper-mode");
      updateWallpaperCtaUI();
      updateStatusLabel();
      if (!nativeState.wallpaperMode && !window._hintShownOnce) {
        window._hintShownOnce = true;
        $("interaction-hint").classList.remove("hidden");
        setTimeout(() => {
          $("interaction-hint").classList.add("hidden");
        }, 6000);
      }
    }
    updateGeneralVideoAudio();
    if (app) {
      onResize();
      requestAnimationFrame(() => onResize());
      setTimeout(() => onResize(), 150);
    }
  }

  // ---------------------------------------------------------------------------
  // 4. PixiJS & Spine WebGL Core (Joe's Memorial Lobby Physics + Enhancements)
  // ---------------------------------------------------------------------------
  const SRGB_TO_LINEAR = new Uint8ClampedArray(256).map((_, i) => {
    const c = i / 255;
    const linear = c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
    return Math.round(linear * 255);
  });

  function linearizeAdditiveAttachments(skeletonData, images) {
    const linearPages = new Map();
    const linearPage = (page) => {
      const cached = linearPages.get(page);
      if (cached) return cached;
      const image = images.get(page);
      if (!image) return null;

      const canvas = document.createElement("canvas");
      canvas.width = image.naturalWidth || image.width;
      canvas.height = image.naturalHeight || image.height;
      const ctx = canvas.getContext("2d", { willReadFrequently: true });
      if (!ctx) return null;

      ctx.drawImage(image, 0, 0);
      const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height);
      const { data } = pixels;
      for (let i = 0; i < data.length; i += 4) {
        data[i] = SRGB_TO_LINEAR[data[i]];
        data[i + 1] = SRGB_TO_LINEAR[data[i + 1]];
        data[i + 2] = SRGB_TO_LINEAR[data[i + 2]];
      }
      ctx.putImageData(pixels, 0, 0);

      const baseTexture = PIXI.BaseTexture.from(canvas, {
        alphaMode: page.pma ? PIXI.ALPHA_MODES.PMA : PIXI.ALPHA_MODES.UNPACK,
      });
      activeBaseTextures.push(baseTexture);
      const tex = spine.SpineTexture.from(baseTexture);
      linearPages.set(page, tex);
      return tex;
    };

    for (const skin of skeletonData.skins) {
      for (const { slotIndex, attachment } of skin.getAttachments()) {
        if (skeletonData.slots[slotIndex].blendMode !== spine.BlendMode.Additive) continue;
        if (!(attachment instanceof spine.RegionAttachment) && !(attachment instanceof spine.MeshAttachment)) continue;
        const region = attachment.region;
        if (!(region instanceof spine.TextureAtlasRegion)) continue;
        const texture = linearPage(region.page);
        if (!texture) continue;
        const copy = Object.assign(Object.create(Object.getPrototypeOf(region)), region);
        copy.texture = texture;
        attachment.region = copy;
      }
    }
  }

  function drawInLayers(spineInstance, pageQueues, layers) {
    const sortedLayers = [...layers].sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
    const layerOf = new Map(sortedLayers.map((l, i) => [l.queue, i]));
    const internals = spineInstance;
    const renderMeshes = internals.renderMeshes.bind(spineInstance);

    internals.renderMeshes = () => {
      renderMeshes();
      for (const [slot, mesh] of internals.meshesCache) {
        if (mesh.zIndex < 0) continue;
        const attachment = slot.getAttachment();
        const region =
          attachment instanceof spine.RegionAttachment ||
          attachment instanceof spine.MeshAttachment
            ? attachment.region
            : null;
        const page = region instanceof spine.TextureAtlasRegion ? region.page.name : undefined;
        const queue = page === undefined ? undefined : pageQueues[page];
        mesh.zIndex += (queue === undefined ? 0 : (layerOf.get(queue) ?? 0)) * LAYER_Z;
      }
    };
  }

  function applyFpsLimit(fps) {
    const saver = nativeState.onBattery && settings.batteryMode === "fps" ? 30 : Infinity, limit = Math.min(Number(fps) || 60, saver, settings.graphics === "low" ? 30 : Infinity);
    if (app && app.ticker) app.ticker.maxFPS = limit;
    if (window.PIXI?.Ticker?.shared) PIXI.Ticker.shared.maxFPS = limit;
  }

  function applyGraphics() {
    const resolution = settings.graphics === "low" ? 0.66 : Math.min(window.devicePixelRatio || 1, 2);
    if (app && app.renderer.resolution !== resolution) {
      app.renderer.resolution = resolution;
      app.renderer.resize(app.screen.width, app.screen.height);
    }
    applyFpsLimit(settings.fpsLimit);
  }

  function stopActiveVoicePlayback() {
    voiceActiveFlag = false;
    if (currentVoiceSource) {
      try { currentVoiceSource.onended = null; currentVoiceSource.stop(); } catch (_) {}
      try { currentVoiceSource.disconnect(); } catch (_) {}
      currentVoiceSource = null;
    }
    if (currentVoiceGain) {
      try { currentVoiceGain.disconnect(); } catch (_) {}
      currentVoiceGain = null;
    }
    if (currentAudio) {
      try { currentAudio.pause(); } catch (_) {}
      currentAudio = null;
    }
  }

  function isVoiceCurrentlyPlaying() {
    if (voiceActiveFlag && currentVoiceSource && voiceAudioCtx && voiceAudioCtx.state === "running") {
      return true;
    }
    return Boolean(currentAudio && !currentAudio.paused && !currentAudio.ended);
  }

  const voiceVolume = () => clamp(settings.volume / 100, 0, 1) * clamp((settings.voiceLevels[settings.studentId] ?? 100) / 100, 0, 1.5);
  function setActiveVoiceVolume(vol) {
    const v = clamp(vol, 0, 1);
    if (currentVoiceGain && voiceAudioCtx) {
      try { currentVoiceGain.gain.setValueAtTime(v, voiceAudioCtx.currentTime); } catch (_) { currentVoiceGain.gain.value = v; }
    }
    if (currentAudio) {
      currentAudio.volume = v;
    }
  }

  function stopCurrentVoice() {
    voiceSeq++;
    stopActiveVoicePlayback();
    currentAudioUrl = "";
    activeVoiceMeta = null;
    lipActiveStage = 0;
    lipSmoothedLevel = 0;
    hideVoiceBubble(false);
  }

  function clearSpineScene() {
    stopLobbyFx();
    introSpeechState = null;
    stopCurrentVoice();
    hideVoiceBubble(true);
    lipProfile = null;
    lipActiveVariant = "01";
    lipActiveStage = 0;
    lipSmoothedLevel = 0;
    lipLastMs = 0;
    hadLipOverride = false;
    timeline = null;
    loadedSpines = [];
    activeSpines.forEach((s) => {
      sceneContainer.removeChild(s);
      s.destroy({ children: true });
    });
    activeSpines = [];
    activeBaseTextures.forEach((bt) => {
      try { bt.destroy(true); } catch (_) {}
    });
    activeBaseTextures = [];
    mainSpine = null;
    sceneData = null;
    sceneArtBounds = null;
    cancelBleedReadback();
    idleShotAt = 0;
    planIdleFrame = null;
    cameraTransition = null;
    lastFramingTarget = null;
    bleedGuardGeneration++;
    bleedGuardMaxScale = Infinity;
    bleedGuardLastMs = -Infinity;
    eyeBone = null;
    headBone = null;
    crownBone = null;
    lookApplied = null;
    lookTarget = null;
    lookOffset = { x: 0, y: 0 };
    lastLookUpdate = null;
    introFinished = false;
    blockedUntil = 0;
    randomIdleAt.clear();
    draggedBones.clear();
    activeTouchArea = null;
    activeAreaTriggered = false;
    touchMode = null;
    dragBone = null;
    dragRest = null;
    dragLimit = 0;
    dragOutward = null;
    dragOffset = { x: 0, y: 0 };
    dragApplied = null;
    cheekPrefix = null;
    handBone = null;
    handSpotSlots = [];
    cheekDragBones = [];
    currentTouchVariant = "";
  }

  function showStageMode(mode) {
    const canvas = $("canvas");
    const genStage = $("general-stage");
    const genVideo = $("general-video");
    const genImg = $("general-image");
    if (mode === "general") {
      canvas.classList.add("hidden");
      genStage.classList.remove("hidden");
      if (app) app.stop();
    } else {
      genStage.classList.add("hidden");
      genVideo.pause();
      genVideo.removeAttribute("src");
      genVideo.classList.add("hidden");
      genImg.classList.add("hidden");
      canvas.classList.remove("hidden");
      if (app && !nativeState.paused) app.start();
    }
  }

  function pointInTri(px, py, ax, ay, bx, by, cx, cy) {
    const v0x = cx - ax, v0y = cy - ay;
    const v1x = bx - ax, v1y = by - ay;
    const v2x = px - ax, v2y = py - ay;
    const dot00 = v0x * v0x + v0y * v0y;
    const dot01 = v0x * v1x + v0y * v1y;
    const dot02 = v0x * v2x + v0y * v2y;
    const dot11 = v1x * v1x + v1y * v1y;
    const dot12 = v1x * v2x + v1y * v2y;
    const denom = dot00 * dot11 - dot01 * dot01;
    if (Math.abs(denom) < 1e-9) return false;
    const inv = 1 / denom;
    const u = (dot11 * dot02 - dot01 * dot12) * inv;
    const v = (dot00 * dot12 - dot01 * dot02) * inv;
    return u >= -1e-4 && v >= -1e-4 && (u + v) <= 1.0002;
  }

  function measureFullBleedCanvasBounds(skeletonDataList, isMultiSkeleton) {
    try {
      const cam = {
        minX: CAMERA.x,
        maxX: CAMERA.x + CAMERA.width,
        minY: CAMERA.y,
        maxY: CAMERA.y + CAMERA.height,
        width: CAMERA.width,
        height: CAMERA.height,
      };
      const polys = [];
      for (const skeletonData of skeletonDataList) {
        const anims = skeletonData.animations.map((a) => a.name);
        const idleAnim = anims.find((n) => /^idle_0?1$/i.test(n) || /^idle$/i.test(n));
        if (isMultiSkeleton && !idleAnim && anims.some((n) => /^start_idle/i.test(n))) {
          continue;
        }
        const skel = new spine.Skeleton(skeletonData);
        const state = new spine.AnimationState(new spine.AnimationStateData(skeletonData));
        if (idleAnim) {
          state.setAnimation(0, idleAnim, true);
          state.update(0.05);
          state.apply(skel);
        } else {
          skel.setToSetupPose();
        }
        skel.updateWorldTransform(spine.Physics?.update ?? 2);

        for (const slot of skel.drawOrder) {
          if (slot.color.a <= 0.1) continue;
          const att = slot.getAttachment();
          if (!att) continue;
          const bm = slot.data?.blendMode;
          let verts = null, tris = null;
          if (att instanceof spine.RegionAttachment) {
            verts = new Float32Array(8);
            att.computeWorldVertices(slot, verts, 0, 2);
            tris = [0, 1, 2, 0, 2, 3];
          } else if (att instanceof spine.MeshAttachment) {
            verts = new Float32Array(att.worldVerticesLength);
            att.computeWorldVertices(slot, 0, att.worldVerticesLength, verts, 0, 2);
            tris = att.triangles;
          }
          if (!verts || !tris || tris.length < 3) continue;
          let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
          for (let i = 0; i < verts.length; i += 2) {
            const vx = verts[i], vy = verts[i + 1];
            if (!Number.isFinite(vx) || !Number.isFinite(vy)) continue;
            if (vx < x0) x0 = vx;
            if (vx > x1) x1 = vx;
            if (vy < y0) y0 = vy;
            if (vy > y1) y1 = vy;
          }
          if (!Number.isFinite(x0)) continue;
          const w = x1 - x0, h = y1 - y0;
          if (w < cam.width * 0.12 && h < cam.height * 0.12) continue;
          if (w > cam.width * 2.6 || h > cam.height * 2.6) continue;
          if (x1 < cam.minX - 800 || x0 > cam.maxX + 800 || y1 < cam.minY - 800 || y0 > cam.maxY + 800) continue;
          const isAdditive = (bm === spine.BlendMode?.Additive || bm === 1 || bm === spine.BlendMode?.Screen || bm === 3);
          if (isAdditive && (w < cam.width * 0.9 || h < cam.height * 0.9)) continue;
          polys.push({ x0, x1, y0, y1, verts, tris, area: w * h });
        }
      }
      if (polys.length === 0) return null;
      polys.sort((a, b) => b.area - a.area);

      const cx = (cam.minX + cam.maxX) / 2;
      const cy = (cam.minY + cam.maxY) / 2;
      const spanW = cam.width * 1.9;
      const spanH = cam.height * 1.9;
      const gx0 = cx - spanW / 2;
      const gy0 = cy - spanH / 2;
      const NX = 90, NY = 68;
      const dx = spanW / NX, dy = spanH / NY;
      const grid = new Uint8Array(NX * NY);

      for (let iy = 0; iy < NY; iy++) {
        const py = gy0 + (iy + 0.5) * dy;
        for (let ix = 0; ix < NX; ix++) {
          const px = gx0 + (ix + 0.5) * dx;
          let hit = false;
          for (let p = 0; p < polys.length && !hit; p++) {
            const poly = polys[p];
            if (px < poly.x0 || px > poly.x1 || py < poly.y0 || py > poly.y1) continue;
            const { verts, tris } = poly;
            for (let t = 0; t < tris.length; t += 3) {
              const i0 = tris[t] * 2, i1 = tris[t + 1] * 2, i2 = tris[t + 2] * 2;
              if (pointInTri(px, py, verts[i0], verts[i0 + 1], verts[i1], verts[i1 + 1], verts[i2], verts[i2 + 1])) {
                hit = true;
                break;
              }
            }
          }
          if (hit) grid[iy * NX + ix] = 1;
        }
      }

      let L = Math.max(0, Math.floor((cam.minX - gx0) / dx));
      let R = Math.min(NX - 1, Math.floor((cam.maxX - gx0) / dx));
      let T = Math.max(0, Math.floor((cam.minY - gy0) / dy));
      let B = Math.min(NY - 1, Math.floor((cam.maxY - gy0) / dy));

      const colOk = (ix, yA, yB) => {
        let miss = 0;
        for (let y = yA; y <= yB; y++) if (!grid[y * NX + ix]) miss++;
        return miss <= 1 && grid[yA * NX + ix] === 1 && grid[yB * NX + ix] === 1;
      };
      const rowOk = (iy, xA, xB) => {
        let miss = 0;
        for (let x = xA; x <= xB; x++) if (!grid[iy * NX + x]) miss++;
        return miss <= 1 && grid[iy * NX + xA] === 1 && grid[iy * NX + xB] === 1;
      };

      let changed = true;
      while (changed) {
        changed = false;
        if (L > 0 && colOk(L - 1, T, B)) { L--; changed = true; }
        if (R < NX - 1 && colOk(R + 1, T, B)) { R++; changed = true; }
        if (T > 0 && rowOk(T - 1, L, R)) { T--; changed = true; }
        if (B < NY - 1 && rowOk(B + 1, L, R)) { B++; changed = true; }
      }

      const minX = Math.min(cam.minX, gx0 + (L + 0.5) * dx);
      const maxX = Math.max(cam.maxX, gx0 + (R + 0.5) * dx);
      const minY = Math.min(cam.minY, gy0 + (T + 0.5) * dy);
      const maxY = Math.max(cam.maxY, gy0 + (B + 0.5) * dy);
      return { minX, maxX, minY, maxY, width: maxX - minX, height: maxY - minY };
    } catch (_) {}
    return null;
  }

  function findOpaqueCoverBounds(coverage, screenW, screenH, focus) {
    const { grid, nx, ny, gx0, gy0, dx, dy } = coverage;
    const sums = new Int32Array((nx + 1) * (ny + 1)), stride = nx + 1;
    for (let y = 0; y < ny; y++) for (let x = 0; x < nx; x++)
      sums[(y + 1) * stride + x + 1] = (grid[y * nx + x] ? 0 : 1) + sums[y * stride + x + 1] + sums[(y + 1) * stride + x] - sums[y * stride + x];
    const aspect = screenW / screenH;
    const camX = focus.x + focus.width / 2, camY = focus.y + focus.height / 2;
    let best = null;
    for (let h = ny; h >= 4; h--) {
      const w = Math.ceil(h * dy * aspect / dx);
      if (w < 4 || w > nx) continue;
      for (let y = 0; y + h <= ny; y++) for (let x = 0; x + w <= nx; x++) {
        const bad = sums[(y + h) * stride + x + w] - sums[y * stride + x + w] - sums[(y + h) * stride + x] + sums[y * stride + x];
        if (bad) continue;
        const cx = gx0 + (x + w / 2) * dx, cy = gy0 + (y + h / 2) * dy;
        const distance = ((cx - camX) / focus.width) ** 2 + ((cy - camY) / focus.height) ** 2;
        if (!best || distance < best.distance) best = { x, y, w, h, distance };
      }
      if (best) break;
    }
    if (!best) return null;
    // Recover safe pan room around the aspect-matched rectangle where the
    // opaque grid allows it; never extend through a transparent cell.
    let { x, y, w, h } = best;
    const isClear = (x0, y0, x1, y1) =>
      sums[y1 * stride + x1] - sums[y0 * stride + x1] - sums[y1 * stride + x0] + sums[y0 * stride + x0] === 0;
    let changed = true;
    while (changed) {
      changed = false;
      if (x > 0 && isClear(x - 1, y, x, y + h)) { x--; w++; changed = true; }
      if (x + w < nx && isClear(x + w, y, x + w + 1, y + h)) { w++; changed = true; }
      if (y > 0 && isClear(x, y - 1, x + w, y)) { y--; h++; changed = true; }
      if (y + h < ny && isClear(x, y + h, x + w, y + h + 1)) { h++; changed = true; }
    }
    // Inset a whole sample cell on every side, covering interpolation and
    // discretization error and keeping the detected edges off-screen.
    const minX = gx0 + (x + 1) * dx, maxX = gx0 + (x + w - 1) * dx;
    const minY = gy0 + (y + 1) * dy, maxY = gy0 + (y + h - 1) * dy;
    return { minX, maxX, minY, maxY, width: maxX - minX, height: maxY - minY };
  }

  let lobbyFx = null, fxSeq = 0, sceneClock = Infinity, flashShown = 0;
  function stopLobbyFx() {
    fxSeq++;
    lobbyFx?.destroy();
    lobbyFx = null;
  }
  // The scene never waits for its particles and stays complete without them (offline, or a damaged file).
  function startLobbyFx() {
    stopLobbyFx();
    const file = sceneData?.effects, seq = fxSeq;
    if (!settings.particles || settings.graphics === "low" || typeof file !== "string" || !loadedSpines.length || !window.LobbyFx) return;
    LobbyFx.load({ base: `cdn/lobby/${encodeURIComponent(currentStudentId)}`, file, rigs: loadedSpines, layerZ: LAYER_Z, isStale: () => seq !== fxSeq })
      .then((fx) => { if (fx) lobbyFx = fx; })
      .catch((err) => console.warn("Lobby effects:", err.message));
  }

  function setAsleep(next) {
    if (asleep === next) return;
    asleep = next;
    if (asleep) {
      clearTimeout(slideTimer);
      loadToken++;
      clearSpineScene();
      $("general-video").pause();
      setLoading(null);
      app?.stop();
      return;
    }
    app?.start();
    resumeIdle = true; // she was here all along: no second entrance
    if (settings.mode === "general") { if (settings.generalMediaPath) loadGeneralMedia(settings.generalMediaPath, settings.generalMediaKind || "image"); resumeIdle = false; }
    else (settings.mode === "local_spine" ? loadLocalSpine(settings.localSpineDir) : loadStudentLobby(settings.studentId, true)).finally(() => { resumeIdle = false; });
  }

  // Percent of a character's files that have arrived, counting the bytes of those still on their way.
  function watchDownload(id, total, done, show) {
    const timer = setInterval(async () => {
      try {
        const running = await apiGet("/api/download-progress");
        const parts = Object.entries(running).reduce((n, [key, [got, all]]) => n + (all && key.startsWith(`lobby/${id}/`) ? got / all : 0), 0);
        show(Math.min(99, Math.round((100 * (done() + parts)) / total)));
      } catch (_) {}
    }, 400);
    return () => clearInterval(timer);
  }

  const history = [];
  function showPreviousStudent() {
    const id = history.pop();
    if (!id) return;
    loadStudentLobby(id, true).finally(() => { if (history.at(-1) !== id) history.pop(); });
  }

  async function loadStudentLobby(studentId, skipGreet = false, forceIntro = false) {
    const token = ++loadToken;
    const isStale = () => token !== loadToken;
    const studentInfo = studentsById.get(studentId);
    studentId = studentInfo?.id || studentId;
    if (settings.studentId !== studentId && studentsById.has(settings.studentId)) history.push(settings.studentId);
    if (history.length > 30) history.shift();
    settings.mode = "live2d";
    settings.studentId = studentId;
    currentStudentId = studentId;
    useCameraOf(studentId);
    restartAutoTimer();
    saveSettings();
    syncSettingsInputs();
    updateMusic();
    updateStatusLabel();
    showStageMode("live2d");

    noteUse(studentId);
    clearSpineScene();
    $("previous-btn").disabled = !history.length;
    if (asleep) { setLoading(null); renderAutoRows(); return; }
    const loadingText = `${t("loadingModel")} ${studentInfo ? studentInfo.name : studentId}...`;
    let arrived = 0, stopWatching = () => {};
    setLoading(loadingText);

    reactionTracks = new Set([TRACK_TALK_BODY, TRACK_TALK_MOUTH, TRACK_TOUCH_MOUTH, TRACK_TOUCH_BODY]);

    try {
      const base = `cdn/lobby/${encodeURIComponent(studentId)}`;
      const res = await fetch(`${base}/manifest.json`);
      if (isStale()) return;
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const manifest = await res.json();
      if (isStale()) return;

      const lobby = manifest.lobbies && manifest.lobbies[0];
      if (!lobby || !lobby.skeletons || lobby.skeletons.length === 0) {
        throw new Error("Invalid lobby manifest");
      }

      sceneData = lobby.scene || null;
      if (sceneData?.camera) {
        CAMERA = {
          x: sceneData.camera.x,
          y: -(sceneData.camera.y + sceneData.camera.height),
          width: sceneData.camera.width,
          height: sceneData.camera.height,
        };
      } else {
        CAMERA = LOBBY_CAMERA;
      }

      collectReactionTracks();

      const sorted = [...lobby.skeletons].sort((a, b) => {
        const isBg = (s) => s.role === "scene" || s.role === "background" || /scene|bg/i.test(s.skel);
        return (a.order ?? (isBg(a) ? 0 : 1)) - (b.order ?? (isBg(b) ? 0 : 1));
      });

      const loaded = [];
      let mainImages = null;
      if (!nativeState.cachedStudents.includes(studentId)) {
        const files = sorted.reduce((n, s) => n + 2 + (s.textures?.length || 1), 1);
        arrived = 1;
        stopWatching = watchDownload(studentId, files, () => arrived, (p) => { if (!isStale()) setLoading(`${loadingText} ${p}%`); });
      }
      for (const skelConfig of sorted) {
        const atlasPath = `${base}/${skelConfig.atlas}`;
        const skelPath = `${base}/${skelConfig.skel}`;

        const [atlasText, skelBuffer] = await Promise.all([
          fetch(atlasPath).then((r) => { if (!r.ok) throw new Error(`Atlas HTTP ${r.status}`); arrived++; return r.text(); }),
          fetch(skelPath).then((r) => { if (!r.ok) throw new Error(`Skel HTTP ${r.status}`); arrived++; return r.arrayBuffer(); }),
        ]);
        if (isStale()) return;

        const atlas = new spine.TextureAtlas(atlasText);
        const images = new Map();

        await Promise.all(
          atlas.pages.map(async (page) => {
            const textureUrl = `${base}/${page.name}`;
            const img = new Image();
            img.crossOrigin = "anonymous";
            await new Promise((resolve, reject) => {
              img.onload = resolve;
              img.onerror = () => reject(new Error(`Texture failed: ${page.name}`));
              img.src = textureUrl;
            });
            arrived++;
            images.set(page, img);

            const baseTexture = PIXI.BaseTexture.from(img, {
              alphaMode: page.pma ? PIXI.ALPHA_MODES.PMA : PIXI.ALPHA_MODES.UNPACK,
            });
            activeBaseTextures.push(baseTexture);
            page.setTexture(spine.SpineTexture.from(baseTexture));
          })
        );
        if (isStale()) return;

        const attachmentLoader = new spine.AtlasAttachmentLoader(atlas);
        const binary = new spine.SkeletonBinary(attachmentLoader);
        const skeletonData = binary.readSkeletonData(new Uint8Array(skelBuffer));
        linearizeAdditiveAttachments(skeletonData, images);

        const spineInstance = new spine.Spine({ skeletonData, autoUpdate: true });
        spineInstance.state.data.defaultMix = 0.25;

        if (skelConfig.layers && skelConfig.pageQueues) {
          drawInLayers(spineInstance, skelConfig.pageQueues, skelConfig.layers);
        }

        const isMain =
          skelConfig.role === "character" ||
          skelConfig.role === "main" ||
          (!skelConfig.role && !/scene|bg|_00\.skel/i.test(skelConfig.skel));

        if (isMain || !mainSpine) {
          mainSpine = spineInstance;
          mainImages = images;
        }

        sceneContainer.addChild(spineInstance);
        activeSpines.push(spineInstance);
        loaded.push({
          skelConfig,
          skeletonData,
          images,
          spineInstance,
          isMain,
          key: skelConfig.skel.replace(/\.skel$/i, "").toLowerCase(),
        });
      }

      loadedSpines = loaded;
      sceneArtBounds = measureFullBleedCanvasBounds(
        loaded.map((item) => item.skeletonData),
        loaded.length > 1
      );

      if (mainSpine) setupBones(mainSpine, mainImages);

      const allowGreet = !skipGreet && settings.voiceEnabled && (settings.autoGreet || forceIntro);
      const willPlayIntro = (!settings.skipIntro || forceIntro) && !resumeIdle;
      let idleGreetFired = false;

      const onIdleStarted = () => {
        if (isStale()) return;
        startIdleShot();
        if (skipGreet) greetOnIdle();
        if (!allowGreet || idleGreetFired) return;
        if (introSpeechState && introSpeechState.triggered) return;
        idleGreetFired = true;
        const prePick = introSpeechState?.pick || null;
        const preData = introSpeechState?.readyData || null;
        if (introSpeechState) {
          introSpeechState.triggered = true;
          introSpeechState.dispatched = true;
        }
        playStudentVoice("enter", prePick ? { preloadedPick: prePick, preloadedData: preData } : {});
      };

      const tlClips = sceneData?.timeline?.clips;
      const playTimeline = loaded.length > 1 && Array.isArray(tlClips) && tlClips.length > 0 && willPlayIntro;

      if (playTimeline) {
        let idleFired = false;
        const clipsBySkel = new Map();
        for (const c of tlClips) {
          const k = (c.skeleton || "").toLowerCase();
          if (!clipsBySkel.has(k)) clipsBySkel.set(k, []);
          clipsBySkel.get(k).push(c);
        }
        clipsBySkel.forEach((clips) => clips.sort((a, b) => (a.start || 0) - (b.start || 0)));
        const events = [];

        for (const item of loaded) {
          const skelClips = clipsBySkel.get(item.key) || [];
          if (skelClips.length === 0) {
            playAnimations(item.spineInstance, item.isMain, () => {
              if (!idleFired) { idleFired = true; onIdleStarted(); }
            }, forceIntro);
            continue;
          }

          if (item.isMain) introFinished = false;
          const firstStart = skelClips[0].start || 0;
          if (firstStart > 0.05) item.spineInstance.visible = false;

          const anims = item.skeletonData.animations.map((a) => a.name);
          if (!sceneData?.controller) {
            anims.filter((n) => /_R(_?\d+)?$/i.test(n) && !n.includes("Idle")).forEach((anim, idx) => {
              item.spineInstance.state.setAnimation(idx + 1, anim, true);
            });
          }

          skelClips.forEach((clip, idx) => {
            const at = Math.max(0, clip.start || 0);
            events.push({ at, run: (delay) => {
              const animName = anims.find((n) => n.toLowerCase() === (clip.animation || "").toLowerCase()) || clip.animation;
              if (!animName || !anims.includes(animName)) return;
              item.spineInstance.visible = true;
              const entry = item.spineInstance.state.setAnimation(clip.track ?? TRACK_BASE, animName, Boolean(clip.loop));
              entry.delay = delay;
              if (clip.clipIn > 0) entry.trackTime = clip.clipIn;
              // After a gap the previous pose is long over: blending from it would slide the rig in.
              if (gapBefore(skelClips, idx)) entry.mixDuration = 0;
              else if (typeof clip.mixDuration === "number") entry.mixDuration = clip.mixDuration;
              // Recheck the new animated pose on the next ticker frame.
              bleedGuardLastMs = -Infinity;

              if (item.isMain && /^idle_0?1$/i.test(animName)) {
                introFinished = true;
                startRandomIdle();
                if (!idleFired) { idleFired = true; onIdleStarted(); }
              }
            } });
            const end = clipEnd(skelClips, idx);
            if (end < Infinity) events.push({ at: end, run: () => { item.spineInstance.visible = false; } });
          });
        }
        timeline = { time: 0, clips: clipsBySkel, events: events.sort((a, b) => a.at - b.at) };
        advanceTimeline(0);
      } else {
        for (const item of loaded) {
          playAnimations(item.spineInstance, item.isMain, onIdleStarted, forceIntro);
        }
      }

      if (allowGreet && willPlayIntro) {
        setupIntroSpeech(studentInfo, loaded, playTimeline, tlClips, token, isStale);
      }

      onResize();
      // Apply the first pose before revealing it.
      activeSpines.forEach((instance) => instance.update(0));
      prepareFraming(loaded);
      sceneClock = willPlayIntro ? 0 : Infinity;
      startLobbyFx();
      if (nativeState.paused) app.render();
      setLoading(null);

      if (!nativeState.cachedStudents.includes(studentId)) {
        nativeState.cachedStudents.push(studentId);
      }
      refreshCacheStats();
      renderQuickPicks();
      if (!$("view-gallery").classList.contains("hidden")) renderGallery();
    } catch (err) {
      if (isStale()) return;
      console.error("Load error:", err);
      const again = () => { if (!isStale()) loadStudentLobby(studentId, skipGreet, forceIntro); };
      setLoading(`${t("errLoad")} ${studentInfo?.name || studentId}. ${t("retrySoon")}`, again);
      setTimeout(again, 30000);
    } finally {
      stopWatching();
    }
  }

  async function loadLocalSpine(folderPath) {
    const token = ++loadToken;
    const isStale = () => token !== loadToken;
    settings.mode = "local_spine";
    settings.localSpineDir = folderPath;
    useCameraOf("local");
    saveSettings();
    syncSettingsInputs();
    updateMusic();
    updateStatusLabel();
    showStageMode("live2d");
    setLoading(`${t("loadingModel")} Spine...`);
    clearSpineScene();

    try {
      const info = await apiGet("/api/local-spine-info");
      if (isStale()) return;
      if (!info.atlas || (!info.skel && !info.json)) {
        throw new Error("Folder harus berisi .atlas dan .skel / .json");
      }

      const atlasText = await fetch(`/local/spine/${encodeURIComponent(info.atlas)}`).then((r) => r.text());
      if (isStale()) return;

      const atlas = new spine.TextureAtlas(atlasText);
      const images = new Map();
      await Promise.all(
        atlas.pages.map(async (page) => {
          const img = new Image();
          img.crossOrigin = "anonymous";
          await new Promise((res, rej) => {
            img.onload = res;
            img.onerror = () => rej(new Error(`Missing texture ${page.name}`));
            img.src = `/local/spine/${encodeURIComponent(page.name)}`;
          });
          images.set(page, img);
          const bt = PIXI.BaseTexture.from(img, {
            alphaMode: page.pma ? PIXI.ALPHA_MODES.PMA : PIXI.ALPHA_MODES.UNPACK,
          });
          activeBaseTextures.push(bt);
          page.setTexture(spine.SpineTexture.from(bt));
        })
      );
      if (isStale()) return;

      const loader = new spine.AtlasAttachmentLoader(atlas);
      let skeletonData;
      if (info.skel) {
        const buf = await fetch(`/local/spine/${encodeURIComponent(info.skel)}`).then((r) => r.arrayBuffer());
        skeletonData = new spine.SkeletonBinary(loader).readSkeletonData(new Uint8Array(buf));
      } else {
        const jsonTxt = await fetch(`/local/spine/${encodeURIComponent(info.json)}`).then((r) => r.text());
        skeletonData = new spine.SkeletonJson(loader).readSkeletonData(jsonTxt);
      }

      linearizeAdditiveAttachments(skeletonData, images);
      const inst = new spine.Spine({ skeletonData, autoUpdate: true });
      inst.state.data.defaultMix = 0.25;

      // A game lobby has the game's camera, any other model its own bounds.
      const bounds = inst.getBounds();
      CAMERA = skeletonData.animations.some((a) => isIntroName(a.name)) ? LOBBY_CAMERA : {
        x: bounds.x || -1000,
        y: bounds.y || -1500,
        width: Math.max(bounds.width || 2000, 400),
        height: Math.max(bounds.height || 1500, 400),
      };
      sceneArtBounds = measureFullBleedCanvasBounds([skeletonData], false);
      mainSpine = inst;
      sceneContainer.addChild(inst);
      activeSpines.push(inst);
      setupBones(inst, images);
      playAnimations(inst, true, startIdleShot);
      onResize();
      inst.update(0);
      prepareFraming([{ skeletonData }]);
      setLoading(null);
    } catch (err) {
      if (isStale()) return;
      setLoading(`${t("errLoad")}: ${err.message}`);
      setTimeout(() => setLoading(null), 4000);
    }
  }

  function loadGeneralMedia(filePath, kind) {
    queueMicrotask(updateMusic);
    loadToken++;
    clearSpineScene();
    settings.mode = "general";
    settings.generalMediaPath = filePath;
    settings.generalMediaKind = kind;
    saveSettings();
    updateStatusLabel();
    showStageMode("general");

    clearTimeout(slideTimer);
    if (kind === "slides") showSlide();
    else showMedia(`/local/media?t=${Date.now()}`, kind);
    setLoading(null);
  }

  let slideTimer = 0;
  function showSlide() {
    clearTimeout(slideTimer);
    const files = nativeState.slideFiles || [];
    if (settings.mode !== "general" || settings.generalMediaKind !== "slides" || !files.length) return;
    const { file, left } = AzureCompanion.slideAt(files, settings.slideSeconds, Date.now()), url = `/local/slides/${encodeURIComponent(file)}`;
    if (slideShown !== url) showMedia(url, /\.(mp4|webm|mov|m4v)$/i.test(file) ? "video" : "image");
    slideShown = url;
    slideTimer = setTimeout(showSlide, left + 30);
  }
  let slideShown = "";

  function showMedia(mediaUrl, kind) {
    slideShown = "";
    const vid = $("general-video");
    const img = $("general-image");
    vid.style.objectFit = settings.mediaFit;
    img.style.objectFit = settings.mediaFit;

    if (kind === "video") {
      img.classList.add("hidden");
      vid.classList.remove("hidden");
      vid.src = mediaUrl;
      updateGeneralVideoAudio();
      if (!nativeState.paused) vid.play().catch(() => {});
    } else {
      vid.pause();
      vid.removeAttribute("src"); // a stopped video would keep its buffers
      vid.classList.add("hidden");
      img.classList.remove("hidden");
      img.src = mediaUrl;
    }
  }

  function collectReactionTracks() {
    const controller = sceneData?.controller;
    if (!controller) return;
    const seen = new Set();
    const visit = (idx) => {
      if (idx === null || idx === undefined || seen.has(idx)) return;
      seen.add(idx);
      const clip = controller.clips[idx];
      if (!clip) return;
      reactionTracks.add(clip.track);
      visit(clip.next);
      if (Array.isArray(clip.sync)) clip.sync.forEach(visit);
    };
    (sceneData.touch || []).forEach((area) => {
      visit(area.clip);
      visit(area.endClip);
    });
    [...(controller.idle || []), ...(controller.randomIdle || [])].forEach((idx) => {
      const clip = controller.clips[idx];
      if (!clip) return;
      reactionTracks.delete(clip.track);
      if (Array.isArray(clip.sync)) {
        clip.sync.forEach((s) => {
          if (controller.clips[s]) reactionTracks.delete(controller.clips[s].track);
        });
      }
    });
  }

  function playAnimations(spineInstance, isMain, onIdleStart, forceIntro = false) {
    const anims = spineInstance.skeleton.data.animations.map((a) => a.name);
    const introAnim = (!settings.skipIntro || forceIntro) && !resumeIdle
      ? anims.find((n) => /^start_idle_0?1$/i.test(n))
      : null;
    const idleAnim = anims.find((n) => /^idle_0?1$/i.test(n) || /^idle$/i.test(n));

    if (introAnim && idleAnim) {
      const intro = spineInstance.state.setAnimation(TRACK_BASE, introAnim, false);
      const clip = idleClip(idleAnim);
      const idle = spineInstance.state.addAnimation(TRACK_BASE, idleAnim, true, clip?.start || intro.animationEnd);
      idle.mixDuration = clip?.mixDuration ?? 0.1;
      if (isMain) {
        introFinished = false;
        let fired = false;
        spineInstance.state.addListener({
          start: (entry) => {
            if (entry.trackIndex === TRACK_BASE && entry.animation.name === idleAnim) {
              introFinished = true;
              startRandomIdle();
              if (!fired) {
                fired = true;
                if (onIdleStart) onIdleStart();
              }
            }
          },
        });
      }
    } else if (idleAnim) {
      spineInstance.state.setAnimation(TRACK_BASE, idleAnim, true);
      if (isMain) {
        introFinished = true;
        startRandomIdle();
        if (onIdleStart) onIdleStart();
      } else startIdleLayers(spineInstance);
    } else if (introAnim && !isMain) {
      spineInstance.state.setAnimation(TRACK_BASE, introAnim, false);
      spineInstance.state.addListener({
        complete: (entry) => {
          if (entry.trackIndex === TRACK_BASE && entry.animation.name === introAnim) {
            spineInstance.visible = false;
          }
        },
      });
    } else if (!idleAnim && !isMain && anims.some((n) => /^start_idle/i.test(n))) {
      // Intro-only cutscene skeleton while skipIntro is enabled
      spineInstance.visible = false;
    } else if (anims.length > 0) {
      spineInstance.state.setAnimation(TRACK_BASE, anims[0], true);
      if (isMain) {
        introFinished = true;
        startRandomIdle();
        if (onIdleStart) onIdleStart();
      }
    }

    if (!sceneData?.controller && spineInstance.visible) {
      anims.filter((n) => /_R(_?\d+)?$/i.test(n) && !n.includes("Idle")).forEach((anim, idx) => {
        spineInstance.state.setAnimation(idx + 1, anim, true);
      });
    }
  }

  // Clips that loop over the idle: clouds, petals, snow, a whale.
  function idleLayers() {
    const { clips, idle = [] } = sceneData?.controller || {};
    return idle.flatMap((i) => (clips[i]?.track > 0 ? [clips[i]] : (clips[i]?.sync || []).map((s) => clips[s]).filter(Boolean)));
  }

  function startIdleLayers(sp) {
    for (const { track, animation, loop, next } of idleLayers()) {
      if (!sp.skeleton.data.findAnimation(animation)) continue;
      sp.state.setAnimation(track, animation, loop);
      const after = sceneData.controller.clips[next];
      if (after) sp.state.addAnimation(after.track, after.animation, after.loop, 0).mixDuration = 0;
    }
  }

  function startRandomIdle() {
    const controller = sceneData?.controller;
    startIdleLayers(mainSpine);
    if (!controller?.randomIdle) return;
    const now = performance.now() / 1000;
    for (const idx of controller.randomIdle) {
      const clip = controller.clips[idx];
      if (!clip) continue;
      const r = clip.random;
      const first =
        r && r.firstDelay > 0
          ? r.firstDelay
          : r
            ? r.minDelay + Math.random() * (r.maxDelay - r.minDelay)
            : 0;
      randomIdleAt.set(idx, now + first);
    }
  }

  function updateRandomIdle() {
    const controller = sceneData?.controller;
    if (!controller || !mainSpine) return;
    const now = performance.now() / 1000;
    for (const [idx, at] of randomIdleAt.entries()) {
      if (now < at) continue;
      const clip = controller.clips[idx];
      if (!clip) continue;
      if (clip.blocksTouch && isInteracting()) {
        randomIdleAt.set(idx, now + 1);
        continue;
      }
      const r = clip.random;
      const extra = r
        ? (r.minExtraLoops || 0) + Math.floor(Math.random() * ((r.maxExtraLoops || 0) - (r.minExtraLoops || 0) + 1))
        : 0;
      const dur = playClip(idx, extra, true);
      if (clip.blocksTouch) blockedUntil = Math.max(blockedUntil, now + dur);
      const delay = r ? (r.minDelay || 5) + Math.random() * ((r.maxDelay || 15) - (r.minDelay || 5)) : 10;
      randomIdleAt.set(idx, now + dur + delay);
    }
  }

  function playClip(idx, extraLoops = 0, once = false) {
    const controller = sceneData?.controller;
    const sp = mainSpine;
    const clip = controller?.clips[idx];
    const anim = clip && sp?.skeleton.data.findAnimation(clip.animation);
    if (!controller || !sp || !clip || !anim) return 0;

    const loop = clip.loop && !once;
    const state = sp.state;
    const playing = state.getCurrent(clip.track) !== null;
    if (!playing) state.setEmptyAnimation(clip.track, 0);

    let entry = playing
      ? state.setAnimation(clip.track, anim.name, loop)
      : state.addAnimation(clip.track, anim.name, loop, 0);
    entry.mixDuration = clip.introMix || 0.25;

    for (let i = 0; i < extraLoops; i++) {
      entry = state.addAnimation(clip.track, anim.name, false, 0);
    }

    const next = clip.next !== null && clip.next !== undefined ? controller.clips[clip.next] : null;
    const nextAnim = next && sp.skeleton.data.findAnimation(next.animation);
    if (next && nextAnim) {
      const nextEntry = state.addAnimation(next.track, nextAnim.name, next.loop, 0);
      nextEntry.mixDuration = next.introMix || 0;
      if (!next.loop && next.track !== 0) state.addEmptyAnimation(next.track, next.outroMix || 0.25, 0);
    } else if (!loop && clip.track !== 0) {
      state.addEmptyAnimation(clip.track, clip.outroMix || 0.25, 0);
    }

    if (Array.isArray(clip.sync)) clip.sync.forEach((s) => playClip(s));
    return anim.duration * (1 + extraLoops);
  }

  const MOUTH_NAME_RE = /(?:^|[^a-z])(mouths?|mouses?|mounth|mout|kuchi|kuti)(?:[^a-z]|$)|^mou(?:[_0-9]|$)/i;
  const MOUTH_NOISE_RE = /(?:shoe|lace|boot|ribbon|strap|necklace|clip|cheek|touch|pc|desk|leg|foot|arm|hand|skirt|hair|eye|brow|eyelid|sweat|background|cat|fish|rat|candy|ice|snack|popsicle|lollipop)/i;
  const NON_MOUTH_CHILD_RE = /^(?:head|face|torso|body|root|bg|back|eye|brow|eyelid|cheek|touch|candy|leg|arm|hand|foot|shoe|lace|ribbon|strap)/i;
  const CLOSED_ATT_RE = /(?:^|[^a-z])close[d]?(?:$|[^a-z])|(?:^|[^a-z])idle(?!_?(?:mou|lip))(?:$|[^a-z])/i;
  const BASE_ATT_RE = /(?:^|[^a-z])(base\d*)(?:$|[^a-z])/i;
  const SAD_ATT_RE = /(?:upset|sad|cry|depress|angry|pain|endure|sob|pero|tongue|gurimace)/i;
  const MOOD_TAG_RE = /(serious|shy|doya|surprise|shock|yawn|scream|smile|calm|normal|default|defualt|talk0?\d+)/i;
  const EYE_SLOT_RE = /(?:^|[^a-z])(eye(?:_[lr0-9]+)?|hitomi|eyeball|eye_base)(?:_[lr])?(?:$|[^a-z0-9])/i;
  const EYE_NOISE_RE = /(?:brow|lash|line|shadow|bg|cover|high|mask|tear|white|glint|shine|efx|fx)/i;
  const AUX_SLOT_RE = /(?:beard|^fx[_\/-]|_fx(?:$|[^a-z])|light|shadow|wrinkle|(?:^|_)dot(?:$|[^a-z])|steam|cover|saliva)/i;

  function isLipArticulationTimeline(tl, mouthSlotIdx, mouthBoneIdx) {
    if (tl.slotIndex !== undefined && mouthSlotIdx.has(tl.slotIndex)) {
      return (tl instanceof spine.AttachmentTimeline || tl instanceof spine.DeformTimeline);
    }
    if (tl.boneIndex !== undefined && mouthBoneIdx.has(tl.boneIndex)) {
      return (
        tl instanceof spine.ScaleTimeline ||
        tl instanceof spine.TranslateTimeline ||
        tl instanceof spine.RotateTimeline ||
        tl instanceof spine.ShearTimeline
      );
    }
    return false;
  }

  function isAnyMouthTimeline(tl, mouthSlotIdx, mouthBoneIdx) {
    if (tl.slotIndex !== undefined && mouthSlotIdx.has(tl.slotIndex)) return true;
    if (tl.boneIndex !== undefined && mouthBoneIdx.has(tl.boneIndex)) return true;
    return false;
  }

  function measureMouthAttachmentScores(skelData, mouthSlotIdx, images) {
    const scores = new Map();
    const fills = new Map();
    const stats = new Map();
    scores._fills = fills;
    scores._stats = stats;
    if (!images || images.size === 0) return scores;
    if (!lipScratchCanvas) {
      lipScratchCanvas = document.createElement("canvas");
      lipScratchCanvas.width = 160;
      lipScratchCanvas.height = 160;
      lipScratchCtx = lipScratchCanvas.getContext("2d", { willReadFrequently: true });
    }
    const ctx = lipScratchCtx;
    for (const skin of skelData.skins) {
      for (const si of mouthSlotIdx) {
        const attMap = skin.attachments[si];
        if (!attMap) continue;
        for (const [attName, att] of Object.entries(attMap)) {
          if (scores.has(attName)) continue;
          const reg = att?.region;
          const img = reg?.page ? images.get(reg.page) : null;
          if (!reg || !img || !ctx) {
            const area = (reg?.width || 10) * (reg?.height || 10);
            scores.set(attName, area);
            fills.set(attName, 0.3);
            stats.set(attName, { eff: area, fill: 0.3, cav: 0.5, dark: 0.05, teeth: 0.1, cavHRatio: 0.78 });
            continue;
          }
          const isMesh = typeof spine !== "undefined" && att instanceof spine.MeshAttachment && att.uvs && att.triangles && att.triangles.length >= 3;
          const iw = img.naturalWidth || reg.page.width || 1;
          const ih = img.naturalHeight || reg.page.height || 1;
          const rotated = reg.degrees === 90 || reg.degrees === 270;
          const rx = reg.page.width > 0 && iw > 0 ? iw / reg.page.width : 1;
          const ry = reg.page.height > 0 && ih > 0 ? ih / reg.page.height : 1;
          const bw = Math.max(1, Math.round((rotated ? reg.height : reg.width) * rx));
          const bh = Math.max(1, Math.round((rotated ? reg.width : reg.height) * ry));
          const sx = reg.x * rx;
          const sy = reg.y * ry;
          const scale = Math.min(1, 160 / Math.max(bw, bh));
          const dw = Math.max(1, Math.round(bw * scale));
          const dh = Math.max(1, Math.round(bh * scale));
          try {
            ctx.clearRect(0, 0, dw, dh);
            // Clip to the Spine MeshAttachment's UV triangles so packed neighboring atlas sprites
            // (hair, hands, outlines) never inflate a closed-mouth attachment's pixel area or fill.
            let meshAreaPx = dw * dh;
            if (isMesh) {
              ctx.save();
              ctx.beginPath();
              const uvs = att.uvs;
              const tris = att.triangles;
              meshAreaPx = 0;
              for (let t = 0; t < tris.length; t += 3) {
                const i0 = tris[t] * 2, i1 = tris[t + 1] * 2, i2 = tris[t + 2] * 2;
                const x0 = (uvs[i0] * iw - sx) * scale;
                const y0 = (uvs[i0 + 1] * ih - sy) * scale;
                const x1 = (uvs[i1] * iw - sx) * scale;
                const y1 = (uvs[i1 + 1] * ih - sy) * scale;
                const x2 = (uvs[i2] * iw - sx) * scale;
                const y2 = (uvs[i2 + 1] * ih - sy) * scale;
                ctx.moveTo(x0, y0);
                ctx.lineTo(x1, y1);
                ctx.lineTo(x2, y2);
                ctx.closePath();
                meshAreaPx += Math.abs((x1 - x0) * (y2 - y0) - (x2 - x0) * (y1 - y0)) * 0.5;
              }
              ctx.clip();
            }
            ctx.drawImage(img, sx, sy, bw, bh, 0, 0, dw, dh);
            if (isMesh) ctx.restore();
            const data = ctx.getImageData(0, 0, dw, dh).data;
            let opaque = 0;
            let cavity = 0;
            let dark = 0;
            let teeth = 0;
            let cavMinX = dw, cavMaxX = -1, cavMinY = dh, cavMaxY = -1;
            for (let py = 0; py < dh; py++) {
              const rowOff = py * dw * 4;
              for (let px = 0; px < dw; px++) {
                const p = rowOff + px * 4;
                const a = data[p + 3];
                if (a <= 50) continue;
                opaque++;
                const r = data[p], g = data[p + 1], b = data[p + 2];
                const rgbSum = r + g + b;
                if (rgbSum < 520 || (r - g > 20 && r - b > 20)) {
                  cavity++;
                  if (px < cavMinX) cavMinX = px;
                  if (px > cavMaxX) cavMaxX = px;
                  if (py < cavMinY) cavMinY = py;
                  if (py > cavMaxY) cavMaxY = py;
                }
                if (rgbSum < 260) dark++;
                if (rgbSum > 630) teeth++;
              }
            }
            const invArea = 1 / (scale * scale);
            const fillBox = opaque / Math.max(1, dw * dh);
            const denomMesh = isMesh && meshAreaPx > 1 ? Math.min(dw * dh, meshAreaPx) : (dw * dh);
            const fillMesh = Math.min(1, opaque / Math.max(1, denomMesh));
            const fill = isMesh ? clamp(0.82 * fillBox + 0.18 * fillMesh, 0, 1) : fillBox;
            // Thin closed mouth strokes have low solidity (fill < 0.22), whereas open mouths and teeth grins fill their bounding region (0.25..0.78)
            const teethCredit = fill >= 0.24 ? 0.55 : fill >= 0.16 ? 0.20 : 0.05;
            const solidityMul = fill >= 0.24 ? (0.85 + Math.min(fill, 0.75) * 0.65) : Math.max(0.18, fill * 2.8);
            const eff = (cavity + Math.max(0, opaque - cavity) * teethCredit) * invArea * solidityMul;
            const visDen = Math.max(1, opaque);
            const spanH = rotated
              ? (cavMaxX >= cavMinX ? (cavMaxX - cavMinX + 1) / dw : 0.78)
              : (cavMaxY >= cavMinY ? (cavMaxY - cavMinY + 1) / dh : 0.78);
            const trimRatio = reg.height > 0 && reg.originalHeight > 0 ? Math.min(1, reg.height / reg.originalHeight) : 1;
            const cavHRatio = clamp(spanH * trimRatio, 0.22, 1.0);
            scores.set(attName, eff);
            fills.set(attName, fill);
            stats.set(attName, {
              eff,
              fill,
              cav: cavity / visDen,
              dark: dark / visDen,
              teeth: teeth / visDen,
              cavHRatio,
            });
          } catch (_) {
            if (isMesh) try { ctx.restore(); } catch (__) {}
            const area = (reg.width || 10) * (reg.height || 10);
            scores.set(attName, area);
            fills.set(attName, 0.3);
            stats.set(attName, { eff: area, fill: 0.3, cav: 0.5, dark: 0.05, teeth: 0.1, cavHRatio: 0.78 });
          }
        }
      }
    }
    return scores;
  }

  function collectMouthIndices(skelData) {
    const mouthSlotIdx = new Set();
    const mouthBoneIdx = new Set();

    const genericBoneUse = new Map();
    for (let i = 0; i < skelData.slots.length; i++) {
      const bi = skelData.slots[i].boneData?.index;
      if (bi === undefined) continue;
      if (!genericBoneUse.has(bi)) genericBoneUse.set(bi, { mouth: 0, other: 0 });
      const isM = MOUTH_NAME_RE.test(skelData.slots[i].name) && !MOUTH_NOISE_RE.test(skelData.slots[i].name);
      genericBoneUse.get(bi)[isM ? "mouth" : "other"]++;
    }

    for (let i = 0; i < skelData.slots.length; i++) {
      const sl = skelData.slots[i];
      if (MOUTH_NAME_RE.test(sl.name) && !MOUTH_NOISE_RE.test(sl.name) && !/^intro/i.test(sl.name)) {
        const bd = sl.boneData;
        if (bd && MOUTH_NOISE_RE.test(bd.name)) continue;
        mouthSlotIdx.add(i);
        if (bd) {
          const isNamedMouth = MOUTH_NAME_RE.test(bd.name);
          const u = genericBoneUse.get(bd.index);
          const isExclusiveGeneric = /^bone_?\d+$/i.test(bd.name) && u && u.mouth > 0 && u.other === 0;
          if (isNamedMouth || isExclusiveGeneric) {
            mouthBoneIdx.add(bd.index);
          }
        }
      }
    }
    for (let i = 0; i < skelData.bones.length; i++) {
      const b = skelData.bones[i];
      if (MOUTH_NAME_RE.test(b.name) && !MOUTH_NOISE_RE.test(b.name) && !/^intro/i.test(b.name) && !MOUTH_NOISE_RE.test(b.parent?.name || "")) {
        mouthBoneIdx.add(i);
      }
    }
    let added = true;
    while (added) {
      added = false;
      for (let i = 0; i < skelData.bones.length; i++) {
        const b = skelData.bones[i];
        if (!mouthBoneIdx.has(i) && b.parent && mouthBoneIdx.has(b.parent.index) && !MOUTH_NOISE_RE.test(b.name) && !NON_MOUTH_CHILD_RE.test(b.name)) {
          mouthBoneIdx.add(i);
          added = true;
        }
      }
    }
    for (let i = 0; i < skelData.slots.length; i++) {
      const sl = skelData.slots[i];
      if (sl.boneData && mouthBoneIdx.has(sl.boneData.index) && !MOUTH_NOISE_RE.test(sl.name) && !NON_MOUTH_CHILD_RE.test(sl.name) && !/^intro/i.test(sl.name)) {
        mouthSlotIdx.add(i);
      }
    }
    return { mouthSlotIdx, mouthBoneIdx };
  }

  function detectIntroSpeechTime(skelData, startAnim, profile) {
    if (!skelData || !startAnim) return null;

    // 1. Explicit Spine vocal / Talk EventTimeline cues inside Start_Idle
    const talkEventTimes = [];
    for (const tl of startAnim.timelines) {
      if (!tl.events || !tl.frames) continue;
      for (let i = 0; i < tl.events.length; i++) {
        const ev = tl.events[i];
        const name = String(ev?.data?.name || ev?.name || "");
        const str = String(ev?.stringValue || "");
        const isVocalEvent =
          /^talk$/i.test(name) ||
          (/(?:memoriallobby|voice|vocal|talk)/i.test(`${name} ${str}`) && !/bgm|se_|sfx/i.test(name));
        if (isVocalEvent) {
          talkEventTimes.push(Math.max(0, Number(tl.frames[i]) || 0));
        }
      }
    }
    talkEventTimes.sort((a, b) => a - b);
    const eventSpeechT = talkEventTimes.length > 0 ? talkEventTimes[0] : null;
    const dur = Number(startAnim.duration) || 0;

    // 2. Detect mouth slot swaps, rapid jaw articulation, or mouth vertex deform in Start_Idle
    const { mouthSlotIdx, mouthBoneIdx } = profile
      ? { mouthSlotIdx: profile.mouthSlotIdx, mouthBoneIdx: profile.mouthBoneIdx }
      : collectMouthIndices(skelData);
    if (mouthSlotIdx.size === 0 && mouthBoneIdx.size === 0) {
      return eventSpeechT !== null
        ? { startTime: eventSpeechT, speechEndTime: Math.min(dur, (talkEventTimes[talkEventTimes.length - 1] || eventSpeechT) + 3.0), hasBakedFlaps: talkEventTimes.length > 1, source: "event" }
        : null;
    }

    let hasMouthTl = false;
    for (const tl of startAnim.timelines) {
      if (isLipArticulationTimeline(tl, mouthSlotIdx, mouthBoneIdx)) {
        hasMouthTl = true;
        break;
      }
    }
    if (!hasMouthTl || dur <= 0.1) {
      return eventSpeechT !== null
        ? { startTime: eventSpeechT, speechEndTime: Math.min(dur, (talkEventTimes[talkEventTimes.length - 1] || eventSpeechT) + 3.0), hasBakedFlaps: talkEventTimes.length > 1, source: "event" }
        : null;
    }

    const activeSlots = [...mouthSlotIdx].filter((si) => !AUX_SLOT_RE.test(skelData.slots[si]?.name || ""));
    const activeBones = [...mouthBoneIdx].filter((bi) => {
      const bn = skelData.bones[bi]?.name || "";
      return !NON_MOUTH_CHILD_RE.test(bn) && !MOUTH_NOISE_RE.test(bn);
    });

    const fps = 30;
    const nFrames = Math.ceil(dur * fps);
    const mixDirIn = spine.MixDirection?.mixIn ?? 0;
    const scratch = new spine.Skeleton(skelData);

    const sampleAt = (t) => {
      scratch.setToSetupPose();
      for (const si of activeSlots) {
        if (scratch.slots[si]?.deform) scratch.slots[si].deform.length = 0;
      }
      startAnim.apply(scratch, t, t, false, null, 1, spine.MixBlend.first, mixDirIn);
      scratch.updateWorldTransform(spine.Physics?.update ?? 2);
    };

    sampleAt(0);
    const initAtt = new Map();
    const prevSlotAtt = new Map();
    const initDeform = new Map();
    for (const si of activeSlots) {
      const sl = scratch.slots[si];
      const an = sl.getAttachment()?.name || null;
      initAtt.set(si, an);
      prevSlotAtt.set(si, an);
      initDeform.set(si, sl.deform ? Array.from(sl.deform) : []);
    }
    const initBone = new Map();
    const boneHist = new Map();
    for (const bi of activeBones) {
      const b = scratch.bones[bi];
      const st = { sx: b.scaleX, sy: b.scaleY, x: b.x, y: b.y, r: b.rotation };
      initBone.set(bi, st);
      boneHist.set(bi, [st]);
    }

    const attStats = profile?.attStats || null;
    const histWin = 10; // ~0.33s rolling window to distinguish articulation from slow idle breathing
    const switchEvents = [];
    const slotChangeTimes = [];
    const jawPulseTimes = [];
    let firstArticulationT = null;

    for (let f = 1; f <= nFrames; f++) {
      const t = Math.min(dur, f / fps);
      sampleAt(t);

      let hasVisibleMouth = false;
      for (const si of activeSlots) {
        const sl = scratch.slots[si];
        const curAtt = sl.getAttachment()?.name || null;
        if (curAtt) hasVisibleMouth = true;
        const baseAtt = initAtt.get(si);
        if (curAtt !== prevSlotAtt.get(si)) {
          if (eventSpeechT === null || t >= eventSpeechT - 0.1) slotChangeTimes.push(t);
          prevSlotAtt.set(si, curAtt);
        }
        if (curAtt !== baseAtt && curAtt !== null) {
          const isClosed = CLOSED_ATT_RE.test(curAtt);
          const stat = attStats?.get(curAtt);
          const hasCavityOrOpen = stat ? (stat.cav > 0.08 || stat.teeth > 0.05) : !isClosed;
          switchEvents.push({ t, si, curAtt, wasNull: baseAtt === null, isClosed, hasCavityOrOpen });
          if (!isClosed && (baseAtt !== null || hasCavityOrOpen)) {
            if (firstArticulationT === null) firstArticulationT = t;
          }
        }
        if (sl.deform && sl.deform.length > 0 && curAtt) {
          const baseD = initDeform.get(si) || [];
          let sumD = 0;
          const len = sl.deform.length;
          for (let k = 0; k < len; k++) sumD += Math.abs(sl.deform[k] - (baseD[k] || 0));
          if (len > 0 && sumD / len >= 0.65) {
            if (firstArticulationT === null) firstArticulationT = t;
            if (eventSpeechT === null || t >= eventSpeechT - 0.1) jawPulseTimes.push(t);
          }
        }
      }

      for (const bi of activeBones) {
        const b = scratch.bones[bi];
        const hist = boneHist.get(bi);
        const cur = { sx: b.scaleX, sy: b.scaleY, x: b.x, y: b.y, r: b.rotation };
        const prev = hist[Math.max(0, hist.length - histWin)];
        const init = initBone.get(bi);
        hist.push(cur);

        if (!hasVisibleMouth) continue;
        const fastScale = Math.max(Math.abs(cur.sx - prev.sx), Math.abs(cur.sy - prev.sy));
        const totalScale = Math.max(Math.abs(cur.sx - init.sx), Math.abs(cur.sy - init.sy));
        const fastTrans = Math.hypot(cur.x - prev.x, cur.y - prev.y);
        if (fastScale >= 0.22 || totalScale >= 0.30 || fastTrans >= 2.2) {
          if (firstArticulationT === null) firstArticulationT = t;
        }
        if (fastScale >= 0.16 || fastTrans >= 1.8) {
          if (eventSpeechT === null || t >= eventSpeechT - 0.1) jawPulseTimes.push(t);
        }
      }
    }

    const startTime = eventSpeechT !== null
      ? eventSpeechT
      : firstArticulationT !== null
        ? firstArticulationT
        : switchEvents.length >= 2
          ? switchEvents[0].t
          : null;
    if (startTime === null) return null;

    // Identify rapid speech-flap span in Start_Idle so silent baked mouth flaps can be held closed after audio ends,
    // without disturbing slow silent facial expressions (e.g. Kei/Mika late-intro smiles or pouts).
    const rapidTimes = [];
    for (let i = 1; i < slotChangeTimes.length; i++) {
      if (slotChangeTimes[i] - slotChangeTimes[i - 1] <= 0.60) {
        rapidTimes.push(slotChangeTimes[i - 1], slotChangeTimes[i]);
      }
    }
    const flapSignals = [...rapidTimes, ...jawPulseTimes].filter((t) => t >= startTime - 0.1).sort((a, b) => a - b);
    const hasBakedFlaps = rapidTimes.length >= 4 || talkEventTimes.length > 1 || jawPulseTimes.length >= 6;
    let speechEndTime = startTime + 0.5;
    if (flapSignals.length > 0) {
      const lastFlap = flapSignals[flapSignals.length - 1];
      speechEndTime = Math.min(dur, lastFlap + 0.35);
      // Include immediate resting-mouth reset keyframe right after a rapid speech burst (e.g. Azusa 14.83 -> 16.27s)
      const settleT = slotChangeTimes.find((t) => t > lastFlap && t - lastFlap <= 2.2);
      if (settleT !== undefined) speechEndTime = Math.max(speechEndTime, Math.min(dur, settleT + 0.12));
    }
    if (talkEventTimes.length > 0) {
      const lastEv = talkEventTimes[talkEventTimes.length - 1];
      speechEndTime = Math.max(speechEndTime, Math.min(dur, lastEv + 2.6));
    }

    return {
      startTime,
      speechEndTime: hasBakedFlaps ? speechEndTime : Math.min(dur, startTime + 0.5),
      hasBakedFlaps,
      multiCue: talkEventTimes.length > 1 || (hasBakedFlaps && speechEndTime - startTime >= 7.0),
      source: eventSpeechT !== null ? "event" : firstArticulationT !== null ? "mouth" : "slot_multi",
    };
  }

  function pickEnterVoicePool(student) {
    const hello = student?.voices?.length ? AzureCompanion.greeting(student.voices, greetingContext(student)) : null;
    if (hello) noteGreeting(student, hello);
    return hello ? [hello.parts[0]] : [];
  }

  function setupIntroSpeech(student, loaded, playTimeline, tlClips, token, isStale) {
    introSpeechState = null;
    if (!student || !student.voices || student.voices.length === 0) return;

    let targetItem = null;
    let startAnim = null;
    let clipIn = 0;
    let clipEnd = 0;

    if (playTimeline && Array.isArray(tlClips)) {
      const mainItem = loaded.find((item) => item.isMain);
      const ordered = mainItem ? [mainItem, ...loaded.filter((x) => x !== mainItem)] : loaded;
      for (const item of ordered) {
        const anim = item.skeletonData.animations.find((a) => /^start_idle_0?1$/i.test(a.name))
          || item.skeletonData.animations.find((a) => /^start_idle/i.test(a.name));
        if (!anim) continue;
        const matchClip = tlClips.find(
          (c) => (c.skeleton || "").toLowerCase() === item.key && /^start_idle/i.test(c.animation || "")
        );
        if (matchClip) {
          targetItem = item;
          startAnim = anim;
          clipIn = Math.max(0, Number(matchClip.clipIn) || 0);
          clipEnd = clipIn + (Number(matchClip.duration) || anim.duration);
          break;
        }
      }
    }

    if (!targetItem) {
      const mainItem = loaded.find((item) => item.isMain) || loaded[0];
      const candidates = mainItem ? [mainItem, ...loaded.filter((x) => x !== mainItem)] : loaded;
      for (const item of candidates) {
        const anim = item.skeletonData.animations.find((a) => /^start_idle_0?1$/i.test(a.name))
          || item.skeletonData.animations.find((a) => /^start_idle/i.test(a.name));
        if (anim) {
          targetItem = item;
          startAnim = anim;
          clipIn = 0;
          clipEnd = anim.duration;
          break;
        }
      }
    }

    if (!targetItem || !startAnim) return;

    const cue = detectIntroSpeechTime(targetItem.skeletonData, startAnim, targetItem.isMain ? lipProfile : null);
    if (!cue || cue.startTime < clipIn - 0.05 || cue.startTime >= clipEnd - 0.12) return;

    const pool = pickEnterVoicePool(student);
    const pick = pool[Math.floor(Math.random() * pool.length)];
    if (!pick || !pick.c) return;

    const targetTime = Math.max(clipIn, cue.startTime);
    const speechSpan = Math.max(0, (cue.speechEndTime || targetTime) - targetTime);

    const state = {
      token,
      spineInstance: targetItem.spineInstance,
      animName: startAnim.name,
      targetTime,
      speechEndTime: Math.min(clipEnd, cue.speechEndTime || targetTime),
      hasBakedFlaps: Boolean(cue.hasBakedFlaps),
      curTrackTime: 0,
      triggered: false,
      dispatched: false,
      failed: false,
      pick,
      readyData: null,
    };
    introSpeechState = state;

    // Pre-fetch and decode audio during the silent lead-in so intro playback starts frame-accurately.
    // On multi-burst / long spoken intros (e.g. Azusa ~12.9s), check UILobbyEnter durations and prefer
    // the greeting clip that best fills the spoken animation without cutting short half-way.
    (async () => {
      let chosen = pick;
      let data = null;

      if (speechSpan >= 7.0 && pool.length > 1) {
        const cands = pool.slice(0, 4);
        const results = await Promise.all(
          cands.map((v) => prepareVoiceData(`cdn/voice/${v.c}`).then((d) => ({ v, d })))
        );
        if (isStale() || introSpeechState !== state) return;
        const ready = results.filter((r) => r.d?.status === "ready");
        if (ready.length > 0) {
          const maxBudget = Math.max(speechSpan, (clipEnd - targetTime) + 0.8);
          ready.sort((a, b) => {
            const da = a.d.audioBuffer?.duration || 0;
            const db = b.d.audioBuffer?.duration || 0;
            const score = (d) => (d <= maxBudget ? d : maxBudget - (d - maxBudget) * 0.5);
            return score(db) - score(da);
          });
          chosen = ready[0].v;
          data = ready[0].d;
        }
      }

      if (!data) {
        data = await prepareVoiceData(`cdn/voice/${chosen.c}`);
        if (isStale() || introSpeechState !== state) return;
        if (data.status !== "ready" && student.voices[0]?.c && student.voices[0].c !== chosen.c) {
          chosen = student.voices[0];
          data = await prepareVoiceData(`cdn/voice/${chosen.c}`);
          if (isStale() || introSpeechState !== state) return;
        }
      }

      if (data.status !== "ready") state.failed = true;
      state.pick = chosen;
      state.readyData = data;
      if (state.triggered && !state.dispatched && !state.failed) {
        dispatchIntroSpeech(state);
      }
    })();
  }

  function dispatchIntroSpeech(state) {
    if (!state || state.dispatched || state.failed || state.token !== loadToken) return;
    if (!settings.voiceEnabled || settings.mode !== "live2d") return;
    state.dispatched = true;
    playStudentVoice("enter", {
      fromIntro: !introFinished,
      preloadedPick: state.pick,
      preloadedData: state.readyData,
    });
  }

  function updateIntroSpeech() {
    const state = introSpeechState;
    if (!state || state.token !== loadToken || nativeState.paused) return;
    const entry = state.spineInstance?.state?.getCurrent(TRACK_BASE);
    if (!entry || !entry.animation) return;
    if (entry.animation.name.toLowerCase() !== state.animName.toLowerCase()) return;
    state.curTrackTime = Number(entry.trackTime) || 0;
    if (!state.triggered && state.curTrackTime >= state.targetTime) {
      state.triggered = true;
      if (state.readyData && !state.dispatched && !state.failed) {
        dispatchIntroSpeech(state);
      }
    }
  }

  function buildLipProfile(sp, images) {
    const skelData = sp.skeleton.data;
    const { mouthSlotIdx, mouthBoneIdx } = collectMouthIndices(skelData);

    if (mouthSlotIdx.size === 0 && mouthBoneIdx.size === 0) return null;

    const attScores = measureMouthAttachmentScores(skelData, mouthSlotIdx, images);
    const attStats = attScores._stats || new Map();
    const nonMouthAnimMap = new Map();
    for (const anim of skelData.animations) {
      if (/^(?:Talk(?:End)?|Pat|Pinch|Touch)\d*_\d+_(?:A|M)$/i.test(anim.name)) {
        const nonMouthTls = anim.timelines.filter((tl) => !isLipArticulationTimeline(tl, mouthSlotIdx, mouthBoneIdx));
        nonMouthAnimMap.set(anim.name, new spine.Animation(`${anim.name}__expr`, nonMouthTls, anim.duration));
      }
    }

    const talkNums = [];
    for (const anim of skelData.animations) {
      const m = /^Talk_(\d+)_[AM]$/i.exec(anim.name);
      if (m && !talkNums.includes(m[1])) talkNums.push(m[1]);
    }
    const primaryVariant = talkNums.includes("01") ? "01" : (talkNums[0] || "01");

    const mixDirIn = spine.MixDirection?.mixIn ?? 0;
    const scratch = new spine.Skeleton(skelData);
    const idle = skelData.animations.find((a) => /^idle_0?1$/i.test(a.name) || /^idle$/i.test(a.name));
    const idleLipTls = idle ? idle.timelines.filter((tl) => isLipArticulationTimeline(tl, mouthSlotIdx, mouthBoneIdx)) : [];
    const idleMovesMouthTR = new Set();
    if (idle) {
      for (const tl of idle.timelines) {
        if (tl.boneIndex === undefined || !mouthBoneIdx.has(tl.boneIndex)) continue;
        if (tl instanceof spine.TranslateTimeline) {
          let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
          for (let k = 0; k < tl.frames.length; k += 3) {
            minX = Math.min(minX, tl.frames[k + 1]); maxX = Math.max(maxX, tl.frames[k + 1]);
            minY = Math.min(minY, tl.frames[k + 2]); maxY = Math.max(maxY, tl.frames[k + 2]);
          }
          if (Math.hypot(maxX - minX, maxY - minY) > 1.0) idleMovesMouthTR.add(tl.boneIndex);
        } else if (tl instanceof spine.RotateTimeline) {
          let mn = Infinity, mx = -Infinity;
          for (let k = 0; k < tl.frames.length; k += 2) {
            mn = Math.min(mn, tl.frames[k + 1]); mx = Math.max(mx, tl.frames[k + 1]);
          }
          if (mx - mn > 2.0) idleMovesMouthTR.add(tl.boneIndex);
        }
      }
    }
    const resetMouth = () => {
      for (const bi of mouthBoneIdx) scratch.bones[bi].setToSetupPose();
      for (const si of mouthSlotIdx) {
        scratch.slots[si].setToSetupPose();
        if (scratch.slots[si].deform) scratch.slots[si].deform.length = 0;
      }
      if (idle) idle.apply(scratch, 0, 0, false, null, 1, spine.MixBlend.first, mixDirIn);
      scratch.updateWorldTransform(2);
    };

    const getSlotVerts = (sl) => {
      const att = sl?.getAttachment();
      if (!att) return null;
      let arr = null;
      if (att instanceof spine.RegionAttachment) {
        arr = new Float32Array(8);
        att.computeWorldVertices(sl, arr, 0, 2);
      } else if (att instanceof spine.MeshAttachment && typeof att.computeWorldVertices === "function") {
        arr = new Float32Array(att.worldVerticesLength || 8);
        att.computeWorldVertices(sl, 0, arr.length, arr, 0, 2);
      }
      return arr;
    };

    const collectMeshBones = (att, outSet) => {
      const bones = att?.bones;
      if (!bones) return;
      for (let v = 0, n = bones.length; v < n;) {
        const cnt = bones[v++];
        for (let end = Math.min(n, v + cnt); v < end; v++) {
          const bi = bones[v];
          if (bi < scratch.bones.length && mouthBoneIdx.has(bi)) outSet.add(bi);
        }
      }
    };

    const measureOrientedSlots = (slotIndices, upX, upY) => {
      const lx = -upY, ly = upX;
      let l0 = Infinity, l1 = -Infinity, u0 = Infinity, u1 = -Infinity, pts = 0;
      for (const si of slotIndices) {
        const arr = getSlotVerts(scratch.slots[si]);
        if (!arr) continue;
        for (let k = 0; k < arr.length; k += 2) {
          const x = arr[k], y = arr[k + 1], lp = x * lx + y * ly, up = x * upX + y * upY;
          if (lp < l0) l0 = lp;
          if (lp > l1) l1 = lp;
          if (up < u0) u0 = up;
          if (up > u1) u1 = up;
          pts++;
        }
      }
      return pts > 0 ? { lip: l1 - l0, open: u1 - u0 } : { lip: 0, open: 0 };
    };

    const slotCenter = (si) => {
      const sl = scratch.slots[si];
      const arr = getSlotVerts(sl);
      if (arr && arr.length >= 2) {
        let sx = 0, sy = 0;
        const n = arr.length / 2;
        for (let k = 0; k < arr.length; k += 2) { sx += arr[k]; sy += arr[k + 1]; }
        return { x: sx / n, y: sy / n };
      }
      return { x: sl.bone.worldX, y: sl.bone.worldY };
    };

    const computeFaceFrameForCluster = (anchorX, anchorY) => {
      const eyePts = [];
      for (let i = 0; i < scratch.slots.length; i++) {
        const sl = scratch.slots[i];
        if (!EYE_SLOT_RE.test(sl.data.name) || EYE_NOISE_RE.test(sl.data.name) || !sl.getAttachment()) continue;
        const c = slotCenter(i);
        const d = Math.hypot(c.x - anchorX, c.y - anchorY);
        if (d >= 30 && d <= 450) eyePts.push({ x: c.x, y: c.y, d });
      }
      let eyeSlotVec = null;
      if (eyePts.length > 0) {
        eyePts.sort((a, b) => a.d - b.d);
        const near = eyePts.filter((e) => e.d <= eyePts[0].d * 1.65).slice(0, 6);
        const ex = near.reduce((s, e) => s + e.x, 0) / near.length;
        const ey = near.reduce((s, e) => s + e.y, 0) / near.length;
        const d = Math.hypot(ex - anchorX, ey - anchorY);
        if (d > 20) eyeSlotVec = { dx: ex - anchorX, dy: ey - anchorY, d };
      }
      let tEyeVec = null, bestTED = Infinity, bestTE = null;
      for (const b of scratch.bones) {
        if (!/touch_eye$/i.test(b.data.name) && !/_touch_eye$/i.test(b.data.name)) continue;
        const d = Math.hypot(b.worldX - anchorX, b.worldY - anchorY);
        if (d >= 35 && d <= 450 && d < bestTED) { bestTED = d; bestTE = b; }
      }
      if (bestTE) tEyeVec = { dx: bestTE.worldX - anchorX, dy: bestTE.worldY - anchorY, d: bestTED };

      let crownVec = null, bestCD = Infinity, bestC = null;
      for (const b of scratch.bones) {
        if (!/touch_point$/i.test(b.data.name)) continue;
        const d = Math.hypot(b.worldX - anchorX, b.worldY - anchorY);
        if (d >= 40 && d <= 600 && d < bestCD) { bestCD = d; bestC = b; }
      }
      if (bestC) {
        let hHead = bestC.parent;
        while (hHead && !/head_rot/i.test(hHead.data.name)) hHead = hHead.parent;
        if (hHead) {
          const dx = bestC.worldX - hHead.worldX, dy = bestC.worldY - hHead.worldY;
          const d = Math.hypot(dx, dy);
          if (d > 20) crownVec = { dx, dy, d };
        }
      }

      let upX = 0, upY = -1, faceScale = 155;
      if (eyeSlotVec) {
        let vx = eyeSlotVec.dx / eyeSlotVec.d, vy = eyeSlotVec.dy / eyeSlotVec.d;
        faceScale = eyeSlotVec.d;
        if (tEyeVec && tEyeVec.d >= eyeSlotVec.d * 0.65 && tEyeVec.d <= eyeSlotVec.d * 1.55) {
          const tx = tEyeVec.dx / tEyeVec.d, ty = tEyeVec.dy / tEyeVec.d;
          if (vx * tx + vy * ty > 0.35) {
            const bx = vx * 0.6 + tx * 0.4, by = vy * 0.6 + ty * 0.4;
            const bl = Math.hypot(bx, by) || 1;
            vx = bx / bl; vy = by / bl;
            faceScale = eyeSlotVec.d * 0.55 + tEyeVec.d * 0.45;
          }
        }
        upX = vx; upY = vy;
      } else if (tEyeVec) {
        upX = tEyeVec.dx / tEyeVec.d; upY = tEyeVec.dy / tEyeVec.d;
        faceScale = tEyeVec.d;
      } else if (crownVec) {
        upX = crownVec.dx / crownVec.d; upY = crownVec.dy / crownVec.d;
        faceScale = clamp(crownVec.d, 90, 260);
      }
      return { upX, upY, faceScale: clamp(faceScale, 75, 320) };
    };

    resetMouth();
    const talkAttSlots = new Set();
    for (const a of skelData.animations) {
      if (!/^Talk_\d+_A$/i.test(a.name)) continue;
      for (const tl of a.timelines) {
        if (tl instanceof spine.AttachmentTimeline && mouthSlotIdx.has(tl.slotIndex)) talkAttSlots.add(tl.slotIndex);
      }
    }

    const slotPos = [];
    for (const si of mouthSlotIdx) {
      const c = slotCenter(si);
      const isFar = Math.hypot(c.x, c.y) > 2600 && !talkAttSlots.has(si);
      let attCount = 0;
      for (const skin of skelData.skins) attCount += Object.keys(skin.attachments[si] || {}).length;
      if (isFar || attCount === 0) continue;
      slotPos.push({ si, x: c.x, y: c.y });
    }
    if (slotPos.length === 0) return null;

    // Group mouth slots by face proximity (handles dual-face characters like Noa and Aris_maid independently)
    const rawClusters = [];
    for (const spItem of slotPos) {
      let cl = rawClusters.find((c) => Math.hypot(c.x - spItem.x, c.y - spItem.y) < 180);
      if (!cl) { cl = { x: spItem.x, y: spItem.y, slots: [] }; rawClusters.push(cl); }
      cl.slots.push(spItem.si);
    }
    const validClusters = [];
    for (const cl of rawClusters) {
      cl.ff = computeFaceFrameForCluster(cl.x, cl.y);
      if (cl.slots.some((si) => talkAttSlots.has(si)) || rawClusters.length === 1) validClusters.push(cl);
    }
    const activeClusters = validClusters.length > 0 ? validClusters : rawClusters.slice(0, 1);

    const hoshinoClusters = [];
    const variantClusters = new Map();
    for (let clIdx = 0; clIdx < activeClusters.length; clIdx++) {
      const cl = activeClusters[clIdx];
      const { upX, upY, faceScale } = cl.ff;
      const candMap = new Map();
      const visSlots = cl.slots.filter((si) => !AUX_SLOT_RE.test(skelData.slots[si].name));
      const targetSlots = visSlots.length > 0 ? visSlots : cl.slots;
      const idleAtts = cl.slots.map((si) => [si, scratch.slots[si].getAttachment()?.name || null]);
      const idleSig = idleAtts.map((x) => x[1] || "-").join("|");

      for (const a of skelData.animations) {
        const vm = /^Talk_(\d+)_A$/i.exec(a.name);
        if (!vm) continue;
        const vNum = vm[1];
        const clTls = a.timelines.filter((tl) => tl instanceof spine.AttachmentTimeline && cl.slots.includes(tl.slotIndex));
        if (clTls.length === 0) continue;
        const times = new Set([0]);
        for (const tl of clTls) {
          for (let k = 0; k < tl.frames.length; k++) times.add(tl.frames[k]);
        }
        for (const t of times) {
          resetMouth();
          for (const tl of clTls) tl.apply(scratch, t, t, null, 1, spine.MixBlend.replace, mixDirIn);
          const atts = cl.slots.map((si) => [si, scratch.slots[si].getAttachment()?.name || null]);
          const sig = atts.map((x) => x[1] || "-").join("|");
          if (!candMap.has(sig)) candMap.set(sig, { sig, atts, talkFrames: 0, vars: new Map(), inTalk: true });
          const ce = candMap.get(sig);
          ce.talkFrames++;
          ce.vars.set(vNum, (ce.vars.get(vNum) || 0) + 1);
        }
      }

      const primSlot = cl.slots.find((si) => talkAttSlots.has(si) && !AUX_SLOT_RE.test(skelData.slots[si].name)) || targetSlots[0];
      for (const skin of skelData.skins) {
        for (const an of Object.keys(skin.attachments[primSlot] || {})) {
          const atts = cl.slots.map((si) => {
            if (si === primSlot) return [si, an];
            if (/cover/i.test(skelData.slots[si].name) && scratch.getAttachment(si, an)) return [si, an];
            if (AUX_SLOT_RE.test(skelData.slots[si].name)) return [si, scratch.slots[si].getAttachment()?.name || null];
            return [si, null];
          });
          const sig = atts.map((x) => x[1] || "-").join("|");
          if (!candMap.has(sig)) candMap.set(sig, { sig, atts, talkFrames: 0, vars: new Map(), inTalk: false });
        }
      }

      resetMouth();
      let idleFill = 0;
      let idleCav = 0;
      let idleTeeth = 0;
      let idleEff = 0;
      for (const si of targetSlots) {
        const a = scratch.slots[si].getAttachment();
        const st = a ? attStats.get(a.name) : null;
        if (st) {
          idleFill = Math.max(idleFill, st.fill);
          idleCav = Math.max(idleCav, st.cav);
          idleTeeth = Math.max(idleTeeth, st.teeth);
          idleEff += st.eff;
        }
      }
      const idleBox = measureOrientedSlots(targetSlots, upX, upY);
      const idleOpenRatio = idleBox.open / faceScale;
      const idleIsOpen =
        (idleFill >= 0.42 && idleEff >= 150 && idleOpenRatio >= 0.15 && (idleCav >= 0.55 || idleTeeth >= 0.25)) ||
        (idleFill >= 0.45 && idleEff >= 120 && idleOpenRatio >= 0.09 && (idleCav >= 0.65 || idleTeeth >= 0.28));

      const evals = [];
      let closedCand = null, closedScore = Infinity;
      for (const cand of candMap.values()) {
        resetMouth();
        let maxFill = 0, maxCav = 0, maxDark = 0, maxTeeth = 0, effSum = 0, hasStat = false;
        let cavHRWeightedSum = 0, cavHREffSum = 0, hasJawBone = false;
        for (const [si, an] of cand.atts) {
          const sl = scratch.slots[si];
          const attObj = an ? scratch.getAttachment(si, an) : null;
          sl.setAttachment(attObj);
          if (!an || AUX_SLOT_RE.test(sl.data.name) || AUX_SLOT_RE.test(an)) continue;
          if (!hasJawBone) {
            if (sl.bone && mouthBoneIdx.has(sl.bone.data.index) && !NON_MOUTH_CHILD_RE.test(sl.bone.data.name)) {
              hasJawBone = true;
            } else if (attObj) {
              const mb = new Set();
              collectMeshBones(attObj, mb);
              for (const bi of mb) {
                const bn = scratch.bones[bi]?.data?.name || "";
                if (mouthBoneIdx.has(bi) && !NON_MOUTH_CHILD_RE.test(bn)) { hasJawBone = true; break; }
              }
            }
          }
          const st = attStats.get(an);
          if (st) {
            hasStat = true;
            maxFill = Math.max(maxFill, st.fill);
            maxCav = Math.max(maxCav, st.cav);
            maxDark = Math.max(maxDark, st.dark);
            maxTeeth = Math.max(maxTeeth, st.teeth);
            effSum += st.eff;
            const wEff = Math.max(1, st.eff);
            cavHRWeightedSum += (st.cavHRatio ?? 0.78) * wEff;
            cavHREffSum += wEff;
          }
        }
        scratch.updateWorldTransform(2);
        const box = measureOrientedSlots(targetSlots, upX, upY);
        if (box.open < 1 || box.lip < 1) continue;

        const openRatio = box.open / faceScale;
        const lipRatio = box.lip / faceScale;
        const openCavHR = cavHREffSum > 0 ? (cavHRWeightedSum / cavHREffSum) : 0.78;
        const cavRatio = openRatio * openCavHR;
        const aspect = box.open / Math.max(1, box.lip);
        const fEff = hasStat ? effSum : box.open * box.lip * 0.45;
        const fFill = hasStat ? maxFill : 0.45;
        const fCav = hasStat ? maxCav : 0.85;

        const isThinClosedLine = openRatio < 0.08 && aspect < 0.35 && fEff < Math.max(85, idleEff * 0.32);
        if (idleIsOpen && cand.sig !== idleSig && (fFill < 0.24 || isThinClosedLine || CLOSED_ATT_RE.test(cand.sig) || BASE_ATT_RE.test(cand.sig)) && cavRatio < 0.24 && !SAD_ATT_RE.test(cand.sig)) {
          const cs = fFill * 75 + cavRatio * 90 + (cand.inTalk ? -30 : 0) + (CLOSED_ATT_RE.test(cand.sig) ? -25 : 0) + (isThinClosedLine ? -15 : 0);
          if (cs < closedScore) { closedScore = cs; closedCand = cand; }
        }

        evals.push({
          ...cand,
          box,
          openRatio,
          cavRatio,
          openCavHR,
          lipRatio,
          aspect,
          maxFill: fFill,
          maxCav: fCav,
          maxDark,
          maxTeeth,
          effSum: fEff,
          hasJawBone,
        });
      }
      if (evals.length === 0) continue;

      // A drawing without a dark inside is a closed smile, however tall it is: Hifumi used to shut her mouth when she got loud.
      const { closedMouths } = characterOf(currentStudentId), hollow = (e) => e.maxCav >= 0.25 && !closedMouths?.test(e.sig);
      const hasTalkOpen = evals.some((e) => e.inTalk && e.hasJawBone && hollow(e) && e.cavRatio <= 0.6 && e.maxFill >= 0.24 && e.cavRatio >= 0.08 && !SAD_ATT_RE.test(e.sig) && !CLOSED_ATT_RE.test(e.sig));
      const pool = hasTalkOpen ? evals.filter((e) => e.inTalk) : evals;

      const scoreOpen = (e, varFilter) => {
        let sc = 0;
        const cr = e.cavRatio;
        const cavDiff = cr < 0.20 ? (0.20 - cr) / 0.12 : (cr > 0.46 ? (cr - 0.46) / 0.14 : 0);
        sc += 165 * Math.exp(-(cavDiff * cavDiff));
        if (cr < 0.085) sc -= 155;
        if (cr > 0.52) sc -= 280 * (cr - 0.48);
        if (cr > 0.65) sc -= 120;
        const aspDiff = e.aspect < 0.36 ? (0.36 - e.aspect) / 0.22 : (e.aspect > 0.95 ? (e.aspect - 0.95) / 0.35 : 0);
        sc += 75 * Math.exp(-(aspDiff * aspDiff));
        if (e.maxFill >= 0.38) sc += 90 + Math.min(e.maxFill, 0.75) * 40;
        else if (e.maxFill >= 0.24) sc += (e.maxFill - 0.24) * 400;
        else sc -= (190 - e.maxFill * 250);
        if (!hollow(e)) sc -= 220;
        if (e.maxCav < 0.50 && e.maxTeeth > 0.35 && e.maxFill >= 0.24) sc -= 80;
        else if (e.maxCav < 0.52 && e.maxFill >= 0.20) sc -= 35;
        // Dark pixels inside a low-fill sprite mean a thin black stroke line; inside a filled sprite they are normal throat shading
        if (e.maxFill < 0.30 && e.maxDark > 0.30) sc -= (e.maxDark - 0.30) * 180;
        else if (e.maxDark > 0.78) sc -= (e.maxDark - 0.78) * 140;
        if (!e.hasJawBone) sc -= 220;
        if (SAD_ATT_RE.test(e.sig)) sc -= 140;
        if (/(?:surprise|shock|yawn|scream)/i.test(e.sig)) sc -= (varFilter ? 10 : 55);
        if (/(?:shy|embarrass|worry|clam|doya|lol|smug|wicked|evil)/i.test(e.sig)) sc -= 48;
        if (CLOSED_ATT_RE.test(e.sig)) sc -= 125;
        if (BASE_ATT_RE.test(e.sig) && (e.maxFill < 0.24 || !e.inTalk)) sc -= 75;
        if (e.sig === idleSig) sc -= 65;
        if (varFilter && e.vars.has(varFilter)) sc += 85 + Math.min(e.vars.get(varFilter), 8) * 3;
        else {
          if (e.inTalk) sc += 80;
          if (!varFilter && primaryVariant && e.vars.has(primaryVariant)) sc += 35;
        }
        sc += Math.min(35, Math.sqrt(Math.max(1, e.effSum)) * 0.7);
        return sc;
      };

      const pickMidFor = (targetOpen, varFilter) => {
        const oMood = MOOD_TAG_RE.exec(targetOpen.sig)?.[1]?.toLowerCase() || "";
        const oRestrictive = /^(?:serious|shy|doya|surprise|shock|yawn|scream|talk0?\d+)$/i.test(oMood);
        let midC = null, midSc = -Infinity;
        for (const e of pool) {
          if (e.sig === targetOpen.sig || (e.sig === idleSig && !idleIsOpen) || CLOSED_ATT_RE.test(e.sig) || SAD_ATT_RE.test(e.sig) || !e.hasJawBone) continue;
          if (e.cavRatio < 0.055 || e.cavRatio > targetOpen.cavRatio * 0.85) continue;
          if (e.effSum > targetOpen.effSum * 0.90) continue;
          // Bare teeth between two dark mouths flash white with every syllable.
          if (e.maxTeeth - targetOpen.maxTeeth > 0.25) continue;
          if (e.maxFill < 0.22 || (e.maxFill < 0.30 && e.maxDark > 0.30) || (BASE_ATT_RE.test(e.sig) && e.maxFill < 0.28)) continue;
          if (varFilter && !e.vars.has(varFilter) && targetOpen.cavRatio < 0.14) continue;
          const eMood = MOOD_TAG_RE.exec(e.sig)?.[1]?.toLowerCase() || "";
          const eRestrictive = /^(?:serious|shy|doya|surprise|shock|yawn|scream|talk0?\d+)$/i.test(eMood);
          if (eRestrictive && eMood !== oMood) continue;
          if (oRestrictive && eMood && eMood !== oMood && (!varFilter || !e.vars.has(varFilter))) continue;
          const ratioTarget = e.cavRatio / Math.max(0.01, targetOpen.cavRatio);
          const rd = (ratioTarget - 0.52) / 0.24;
          let sc = 100 * Math.exp(-(rd * rd)) + Math.min(e.maxFill, 0.65) * 80;
          if (varFilter && e.vars.has(varFilter)) sc += 65;
          else if (e.inTalk) sc += 30;
          if (sc > midSc) { midSc = sc; midC = e; }
        }
        return midC;
      };

      const probeJaws = (atts) => {
        resetMouth();
        for (const [si, an] of atts) scratch.slots[si].setAttachment(an ? scratch.getAttachment(si, an) : null);
        scratch.updateWorldTransform(2);
        const baseM = measureOrientedSlots(targetSlots, upX, upY);
        const boneJaws = new Map();
        for (const [si, an] of atts) {
          if (!an || AUX_SLOT_RE.test(skelData.slots[si].name)) continue;
          const sl = scratch.slots[si];
          const att = sl.getAttachment();
          if (!att) continue;
          const candBones = new Set();
          if (sl.bone && mouthBoneIdx.has(sl.bone.data.index)) candBones.add(sl.bone.data.index);
          collectMeshBones(att, candBones);
          if (candBones.size === 0 && sl.bone) candBones.add(sl.bone.data.index);
          const slotBase = measureOrientedSlots([si], upX, upY);
          if (slotBase.open < 1) continue;
          let bestForSlot = null, bestSc = -Infinity;
          for (const bi of candBones) {
            const b = scratch.bones[bi];
            if (!b || NON_MOUTH_CHILD_RE.test(b.data.name) || MOUTH_NOISE_RE.test(b.data.name)) continue;
            const ox = b.scaleX, oy = b.scaleY;
            const isSlotBone = sl.bone && sl.bone.data.index === bi;
            for (const ax of ["x", "y"]) {
              if (ax === "x") b.scaleX = ox * 0.5;
              else b.scaleY = oy * 0.5;
              scratch.updateWorldTransform(2);
              const m = measureOrientedSlots([si], upX, upY);
              b.scaleX = ox;
              b.scaleY = oy;
              const openShrink = (slotBase.open - m.open) / Math.max(1, slotBase.open);
              const lipChg = Math.abs(m.lip - slotBase.lip) / Math.max(1, slotBase.lip);
              const pSc = openShrink - lipChg * 1.4 + (isSlotBone && openShrink > 0.25 && lipChg < 0.15 ? 0.15 : 0);
              if (openShrink > 0.08 && pSc > bestSc) {
                bestSc = pSc;
                bestForSlot = { bi, axis: ax, sh50: openShrink, score: pSc };
              }
            }
            scratch.updateWorldTransform(2);
          }
          if (bestForSlot && (!boneJaws.has(bestForSlot.bi) || bestForSlot.score > boneJaws.get(bestForSlot.bi).score)) {
            boneJaws.set(bestForSlot.bi, bestForSlot);
          }
        }
        return { jaws: [...boneJaws.values()], baseM };
      };

      const clusterBones = new Set();
      for (const si of cl.slots) {
        const sl = scratch.slots[si];
        if (sl.bone && mouthBoneIdx.has(sl.bone.data.index)) clusterBones.add(sl.bone.data.index);
        for (const skin of skelData.skins) {
          for (const att of Object.values(skin.attachments[si] || {})) {
            if (att) collectMeshBones(att, clusterBones);
          }
        }
      }
      resetMouth();
      const baseBones = [...clusterBones].map((bi) => {
        const b = scratch.bones[bi];
        return [bi, b.x, b.y, b.rotation, b.scaleX, b.scaleY, b.shearX, b.shearY, !idleMovesMouthTR.has(bi)];
      });
      const baseIdleAtts = cl.slots.map((si) => [si, scratch.slots[si].getAttachment()?.name || null]);

      const buildClusterEntry = (openCand, varFilter) => {
        const pjOpen = probeJaws(openCand.atts);
        const lipTrim = openCand.lipRatio > 0.80 ? clamp(0.72 / openCand.lipRatio, 0.80, 1.00) : 1.00;
        const evalAtScale = (atts, jawsList, s, applyTrim) => {
          resetMouth();
          for (const [si, an] of atts) scratch.slots[si].setAttachment(an ? scratch.getAttachment(si, an) : null);
          for (const j of jawsList) {
            const b = scratch.bones[j.bi];
            if (!b) continue;
            if (j.axis === "x") {
              b.scaleX *= s;
              if (applyTrim && lipTrim < 0.999) b.scaleY *= lipTrim;
            } else {
              b.scaleY *= s;
              if (applyTrim && lipTrim < 0.999) b.scaleX *= lipTrim;
            }
          }
          scratch.updateWorldTransform(2);
          return measureOrientedSlots(targetSlots, upX, upY).open;
        };

        // Empirically calibrate small-whisper floor and wide-shout ceiling across rigs without distorting sprite art
        const openCavHR = openCand.openCavHR || 0.78;
        const cavAt = (atts, jawsList, s, hr, applyTrim) => evalAtScale(atts, jawsList, s, applyTrim) * hr;
        let sMax = 1.00;
        const natCavR = openCand.cavRatio;
        if (pjOpen.jaws.length > 0 && faceScale > 1) {
          // The game's own talk animations open the mouth as far as it is drawn. Small mouths get a little more, so that speech
          // stays visible on a desktop, but never the 2.45x stretch that made them wide and distorted before v1.5.
          // Who also laughs or shouts with a big mouth in the game may open a small one further.
          const widest = Math.max(0, ...pool.filter((e) => e.inTalk).map((e) => e.cavRatio));
          const targetPeakCav = Math.min(Math.max(natCavR * clamp(1.85 - 3 * natCavR, 1.08, 1.7), Math.min(0.3, widest * 0.5)), Math.max(0.45, natCavR * 0.93)) * faceScale;
          const hiCap = widest > 0.4 ? 2.1 : 1.75;
          let lo = natCavR > 0.46 ? Math.max(0.75, 0.35 / natCavR) : 0.85;
          let hi = hiCap;
          const cavLo = cavAt(openCand.atts, pjOpen.jaws, lo, openCavHR, true);
          const cavHi = cavAt(openCand.atts, pjOpen.jaws, hi, openCavHR, true);
          if (targetPeakCav <= cavLo) sMax = lo;
          else if (targetPeakCav >= cavHi) sMax = hi;
          else {
            for (let it = 0; it < 10; it++) {
              const midS = 0.5 * (lo + hi);
              if (cavAt(openCand.atts, pjOpen.jaws, midS, openCavHR, true) < targetPeakCav) lo = midS;
              else hi = midS;
            }
            sMax = 0.5 * (lo + hi);
          }
          // Never shrink normal/wide rigs below their natural expressive opening while bounding stretch
          const sFloor = natCavR > 0.46 ? 0.80 : 0.94;
          sMax = clamp(sMax, sFloor, hiCap);
        }

        let sMin = clamp(0.16 + (0.13 - Math.min(0.13, natCavR * 0.38)), 0.12, 0.26);
        if (pjOpen.jaws.length > 0 && faceScale > 1) {
          const openPeakCav = cavAt(openCand.atts, pjOpen.jaws, sMax, openCavHR, true);
          const targetMinCav = Math.min(openPeakCav * 0.25, clamp(natCavR * 0.22, 0.052, 0.072) * faceScale);
          let lo = Math.min(0.12, sMax * 0.28), hi = Math.max(0.18, sMax * 0.55);
          if (cavAt(openCand.atts, pjOpen.jaws, lo, openCavHR, true) >= targetMinCav) sMin = lo;
          else if (cavAt(openCand.atts, pjOpen.jaws, hi, openCavHR, true) <= targetMinCav) sMin = hi;
          else {
            for (let it = 0; it < 9; it++) {
              const midS = 0.5 * (lo + hi);
              if (cavAt(openCand.atts, pjOpen.jaws, midS, openCavHR, true) < targetMinCav) lo = midS;
              else hi = midS;
            }
            sMin = 0.5 * (lo + hi);
          }
          sMin = clamp(sMin, 0.12, 0.26);
        }

        let midCand = pickMidFor(openCand, varFilter);
        let midJaws = null, sMidMin = 0.25, sMidTop = 1.00, sOpenJoin = sMin;
        if (midCand) {
          const pjMid = probeJaws(midCand.atts);
          if (pjMid.jaws.length > 0 && pjOpen.jaws.length > 0) {
            midJaws = pjMid.jaws;
            const midCavHR = midCand.openCavHR || 0.75;
            const openPeakCav = cavAt(openCand.atts, pjOpen.jaws, sMax, openCavHR, true);
            const openMinCav = cavAt(openCand.atts, pjOpen.jaws, sMin, openCavHR, true);
            const targetMidTopCav = openPeakCav * 0.46;
            const cavMidLo = cavAt(midCand.atts, midJaws, 0.55, midCavHR, false);
            const cavMidHi = cavAt(midCand.atts, midJaws, 1.32, midCavHR, false);
            if (targetMidTopCav <= cavMidLo) sMidTop = 0.55;
            else if (targetMidTopCav >= cavMidHi) sMidTop = 1.32;
            else {
              let lo = 0.55, hi = 1.32;
              for (let it = 0; it < 9; it++) {
                const midS = 0.5 * (lo + hi);
                if (cavAt(midCand.atts, midJaws, midS, midCavHR, false) < targetMidTopCav) lo = midS;
                else hi = midS;
              }
              sMidTop = 0.5 * (lo + hi);
            }
            const midTopCav = cavAt(midCand.atts, midJaws, sMidTop, midCavHR, false);
            if (midTopCav <= openMinCav * 1.06 || midTopCav >= openPeakCav * 0.88) {
              midCand = null;
              midJaws = null;
            } else {
              const targetMidMinCav = Math.min(midTopCav * 0.50, faceScale * 0.064);
              let loM = 0.24, hiM = Math.max(0.32, sMidTop * 0.72);
              if (cavAt(midCand.atts, midJaws, loM, midCavHR, false) >= targetMidMinCav) sMidMin = loM;
              else if (cavAt(midCand.atts, midJaws, hiM, midCavHR, false) <= targetMidMinCav) sMidMin = hiM;
              else {
                for (let it = 0; it < 8; it++) {
                  const midS = 0.5 * (loM + hiM);
                  if (cavAt(midCand.atts, midJaws, midS, midCavHR, false) < targetMidMinCav) loM = midS;
                  else hiM = midS;
                }
                sMidMin = 0.5 * (loM + hiM);
              }
              sMidMin = clamp(sMidMin, 0.24, 0.52);

              let lo = Math.max(0.14, sMin * 0.85), hi = Math.max(0.24, sMax - 0.06);
              if (cavAt(openCand.atts, pjOpen.jaws, lo, openCavHR, true) >= midTopCav) {
                sOpenJoin = lo;
              } else {
                for (let it = 0; it < 9; it++) {
                  const midS = 0.5 * (lo + hi);
                  if (cavAt(openCand.atts, pjOpen.jaws, midS, openCavHR, true) < midTopCav) lo = midS;
                  else hi = midS;
                }
                sOpenJoin = 0.5 * (lo + hi);
              }
              if (sOpenJoin >= sMax - 0.05) {
                midCand = null;
                midJaws = null;
              }
            }
          } else {
            midCand = null;
          }
        }
        return {
          openAtts: openCand.atts,
          midAtts: midCand ? midCand.atts : null,
          midJaws,
          sMidMin,
          sMidTop,
          sOpenJoin,
          idleIsOpen,
          closedAtts: closedCand?.atts || null,
          idleAtts: baseIdleAtts,
          baseBones,
          jaws: pjOpen.jaws,
          sMin,
          sMax,
          lipTrim,
        };
      };

      let primaryOpen = null, primaryBestSc = -Infinity;
      for (const e of pool) {
        const sc = scoreOpen(e, null);
        if (sc > primaryBestSc) { primaryBestSc = sc; primaryOpen = e; }
      }
      if (!primaryOpen) continue;
      const primEntry = buildClusterEntry(primaryOpen, null);
      hoshinoClusters.push(primEntry);

      for (const vn of talkNums) {
        const vc = pool.filter((e) =>
          e.vars.has(vn) &&
          e.hasJawBone &&
          (hollow(e) || !hollow(primaryOpen)) &&
          e.sig !== idleSig &&
          e.maxFill >= 0.24 &&
          e.cavRatio >= Math.max(0.08, primaryOpen.cavRatio * 0.42) &&
          e.effSum >= primaryOpen.effSum * 0.22 &&
          !SAD_ATT_RE.test(e.sig) &&
          !CLOSED_ATT_RE.test(e.sig)
        );
        let vEntry = primEntry;
        if (vc.length > 0) {
          let vOpen = null, vBestSc = -Infinity;
          for (const e of vc) {
            const sc = scoreOpen(e, vn);
            if (sc > vBestSc) { vBestSc = sc; vOpen = e; }
          }
          if (vOpen) {
            const candEntry = buildClusterEntry(vOpen, vn);
            if (candEntry.jaws.length > 0 || primEntry.jaws.length === 0) vEntry = candEntry;
          }
        }
        if (!variantClusters.has(vn)) variantClusters.set(vn, []);
        variantClusters.get(vn)[clIdx] = vEntry;
      }
    }

    if (hoshinoClusters.length === 0) return null;
    for (const [vn, arr] of variantClusters.entries()) {
      for (let i = 0; i < hoshinoClusters.length; i++) {
        if (!arr[i]) arr[i] = hoshinoClusters[i];
      }
    }

    // Profile each Talk_XX variant's emotional intensity, mood traits, and active expression window
    // so voice playback pairs angry/shy/happy lines with matching emotions and seeks past flat intros.
    const EMO_SLOT_RE = /(?:eyebrow|brow|eyelid|eye|hitomi|flush|blush|shy|cheek|sweat|ang|tear|shock|mark|vein|emo)/i;
    const EMO_NOISE_RE = /(?:mouth|mouse|kuchi|mou|bg|halo|fx|shadow|light|hair|body|arm|hand|skirt|ribbon)/i;
    const BLINK_ONLY_RE = /(?:fill|close|blink)/i;
    const INTENSE_EMO_RE = /(?:flush|blush|shy|ang|sweat|tear|shock|surp|scream|doya|0[4-9]|1\d|eyelid_02|eye_02|eye_03)/i;
    const emoSlots = [];
    for (let i = 0; i < skelData.slots.length; i++) {
      if (mouthSlotIdx.has(i)) continue;
      const sn = skelData.slots[i].name;
      if (EMO_SLOT_RE.test(sn) && !EMO_NOISE_RE.test(sn)) emoSlots.push(i);
    }
    const headBones = [];
    for (let i = 0; i < skelData.bones.length; i++) {
      if (mouthBoneIdx.has(i)) continue;
      if (/(?:head|face|neck|brow|spine)/i.test(skelData.bones[i].name)) headBones.push(i);
    }

    scratch.setToSetupPose();
    if (idle) idle.apply(scratch, 0, 0, true, null, 1, spine.MixBlend.first, mixDirIn);
    const baseEmoAtts = emoSlots.map((si) => scratch.slots[si].attachment?.name || null);
    const baseHeadRots = headBones.map((bi) => scratch.bones[bi].rotation);

    const talkVariants = new Map();
    let talkTopScore = 0;
    let talkTopMouthEff = 0;
    for (const vn of talkNums) {
      const aA = skelData.animations.find((a) => a.name.toLowerCase() === `talk_${vn}_a`);
      const aM = skelData.animations.find((a) => a.name.toLowerCase() === `talk_${vn}_m`);
      if (!aA && !aM) continue;
      const dur = Math.max(aA?.duration || 0, aM?.duration || 0);
      let mouthPeakEff = 0;
      if (aA) {
        for (const tl of aA.timelines) {
          if (tl.slotIndex !== undefined && mouthSlotIdx.has(tl.slotIndex) && tl.attachmentNames) {
            for (const an of tl.attachmentNames) {
              const st = an ? attStats.get(an) : null;
              if (st && st.eff > mouthPeakEff) mouthPeakEff = st.eff;
            }
          }
        }
      }
      if (mouthPeakEff > talkTopMouthEff) talkTopMouthEff = mouthPeakEff;

      const step = 0.20;
      const times = [];
      const slotScores = [];
      const faceScores = [];
      let hasFlush = false;
      let hasAngry = false;

      for (let t = 0; t <= Math.max(0, dur - 0.04); t += step) {
        scratch.setToSetupPose();
        if (idle) idle.apply(scratch, 0, 0, true, null, 1, spine.MixBlend.first, mixDirIn);
        if (aA) aA.apply(scratch, t, t, false, null, 1, spine.MixBlend.replace, mixDirIn);
        if (aM) aM.apply(scratch, t, t, false, null, 1, spine.MixBlend.replace, mixDirIn);

        let sSc = 0;
        for (let idx = 0; idx < emoSlots.length; idx++) {
          const si = emoSlots[idx];
          const cur = scratch.slots[si].attachment?.name || null;
          if (cur === baseEmoAtts[idx]) continue;
          const sn = skelData.slots[si].name;
          const comb = `${cur || ""} ${sn}`;
          if (/flush|blush|shy|cheek/i.test(comb) && cur) {
            sSc += 8;
            hasFlush = true;
          } else if (/ang|sweat|vein|tear|shock/i.test(comb) && cur) {
            sSc += 8;
            hasAngry = true;
          } else if (/eyebrow|brow/i.test(sn)) {
            const intense = INTENSE_EMO_RE.test(cur || "");
            sSc += intense ? 5 : 2.5;
            if (/0[4-9]|1\d|ang|frown|shock/i.test(cur || "")) hasAngry = true;
          } else if (/eyelid/i.test(sn)) {
            if (BLINK_ONLY_RE.test(cur || "")) sSc += 0.8;
            else {
              sSc += /0[2-9]|ang|shock/i.test(cur || "") ? 5 : 3.5;
              if (/0[2-9]|ang|shock/i.test(cur || "")) hasAngry = true;
            }
          } else if (/eye/i.test(sn)) {
            sSc += INTENSE_EMO_RE.test(cur || "") ? 4.5 : 2;
          } else {
            sSc += 1.5;
          }
        }
        let boneRotSum = 0;
        for (let bIdx = 0; bIdx < headBones.length; bIdx++) {
          boneRotSum += Math.abs(scratch.bones[headBones[bIdx]].rotation - baseHeadRots[bIdx]);
        }
        const bSc = Math.min(6, boneRotSum * 0.25);
        times.push(t);
        slotScores.push(sSc);
        faceScores.push(sSc + 0.45 * bSc);
      }

      const maxSlot = slotScores.length ? Math.max(...slotScores) : 0;
      const maxScore = faceScores.length ? Math.max(...faceScores) : 0;
      if (maxScore > talkTopScore) talkTopScore = maxScore;

      let earlyMax = 0;
      for (let i = 0; i < times.length; i++) {
        if (times[i] > 0.05 && times[i] <= 1.5) earlyMax = Math.max(earlyMax, faceScores[i]);
      }

      const trackArr = maxSlot > 0 ? slotScores : faceScores;
      const trackMax = maxSlot > 0 ? maxSlot : maxScore;
      const nonFlatThresh = Math.max(2.0, trackMax * 0.28);
      let firstNonFlatT = 0;
      for (let i = 0; i < times.length; i++) {
        if (times[i] > 0.05 && trackArr[i] >= nonFlatThresh) {
          firstNonFlatT = times[i];
          break;
        }
      }

      const peakThresh = Math.max(2.5, maxScore * 0.62);
      let peakStart = 0, peakLen = 0, curStart = -1;
      for (let i = 0; i < times.length; i++) {
        if (times[i] > 0.05 && faceScores[i] >= peakThresh) {
          if (curStart < 0) curStart = times[i];
        } else if (curStart >= 0) {
          const len = times[i] - curStart;
          if (len > peakLen) { peakLen = len; peakStart = curStart; }
          curStart = -1;
        }
      }
      if (curStart >= 0) {
        const len = dur - curStart;
        if (len > peakLen) { peakLen = len; peakStart = curStart; }
      }

      talkVariants.set(vn, {
        vNum: vn,
        dur,
        maxScore,
        earlyMax,
        firstNonFlatT,
        peakStart,
        peakLen,
        hasFlush,
        hasAngry,
        mouthPeakEff,
      });
    }

    return {
      mouthSlotIdx,
      mouthBoneIdx,
      attStats,
      idleLipTls,
      lipDrivesTranslate: false,
      nonMouthAnimMap,
      hoshinoClusters,
      variantClusters,
      primaryVariant,
      talkVariants,
      talkTopScore,
      talkTopMouthEff,
    };
  }

  // Everything that is tuned for one character lives here.
  const CHARACTERS = {
    // Her intermediate mouth is mostly pale teeth and looks absent at normal scale.
    anna: { lip: { radius: 3, sigma: 1.3, up: [13, 12], down: [10, 9], openOnly: true, openCurve: 0.65 } },
    hoshino_battle_tank: { bodyTouch: true, lip: { radius: 3, sigma: 1.3, up: [13, 12], down: [10, 9] } },
    // White flashes over the intro's cuts, as [seconds, opacity]. They are not in the lobby data: measured from recordings of the game.
    aru: { flash: [[4.02, 0], [4.32, 0.26], [4.45, 0.5], [4.62, 0.77], [4.72, 0.88], [4.85, 1], [5.17, 1], [5.32, 0.8], [5.42, 0.65], [5.52, 0.41], [5.62, 0.17], [5.77, 0],
      [13.62, 0], [13.75, 0.14], [13.88, 0.45], [14.02, 0.72], [14.15, 0.87], [14.26, 1], [14.41, 1], [14.48, 0.64], [14.62, 0.36], [14.72, 0.2], [14.97, 0]] },
    akari: { flash: [[2.9, 0], [2.93, 0.3], [2.97, 0.3], [3, 1], [3.14, 1], [3.16, 0.62], [3.23, 0.6], [3.27, 0.34], [3.31, 0.11], [3.4, 0],
      [7.1, 0], [7.14, 0.44], [7.17, 0.7], [7.29, 0.7], [7.32, 0.97], [7.36, 1], [7.51, 1], [7.55, 0.53], [7.59, 0.33], [7.63, 0.25], [7.66, 0.14], [7.78, 0.04], [7.94, 0]] },
    // Closed smiles on a patch of rosy skin that passes for the inside of a mouth.
    tsurugi_swimsuit: { closedMouths: /^mouse_0[258]$/ },
    shimiko_magical: { lip: { radius: 4, sigma: 2.0, up: [11, 7], down: [8.5, 6] } },
  };
  const DEFAULT_LIP = { up: [15, 17], down: [11, 13] };
  const characterOf = (id) => (Object.hasOwn(CHARACTERS, id) ? CHARACTERS[id] : {});
  function flashAt(id, seconds) {
    const keys = characterOf(id).flash || [], i = keys.findIndex(([t]) => t > seconds);
    if (i < 1) return 0;
    const [t0, a0] = keys[i - 1], [t1, a1] = keys[i];
    return a0 + ((a1 - a0) * (seconds - t0)) / (t1 - t0);
  }
  const isIntroName = (name) => /^start_idle_0?1$/i.test(name || "");
  const isIdleName = (name) => /^idle(_0?1)?$/i.test(name || "");

  function setupBones(sp, images) {
    const bones = sp.skeleton.bones;
    eyeBone = bones.find((b) => /^touch_eye$/i.test(b.data.name)) || null;
    headBone =
      eyeBone?.parent ||
      bones.find((b) => b.data.name === "Head_Rot") ||
      bones.find((b) => /head_rot/i.test(b.data.name)) ||
      bones.find((b) => /head_01/i.test(b.data.name)) ||
      null;
    crownBone = bones.find((b) => /^touch_point$/i.test(b.data.name)) || null;

    const anims = sp.skeleton.data.animations.map((a) => a.name);
    cheekPrefix = ["Pinch", "Touch"].find((p) => anims.some((n) => new RegExp(`^${p}\\d*_01(_M)?$`, "i").test(n))) || null;

    const hasHandFollow = anims.some((n) => /^HandFollow_01(_M)?$/i.test(n));
    handBone = hasHandFollow ? findHandFollowBone(sp) : null;
    handSpotSlots = handBone && !/^handfollow$/i.test(handBone.data.name) ? findFingerSlots(sp, handBone) : [];
    cheekDragBones = cheekPrefix === "Pinch" ? findCheekDragBones(sp) : [];

    lipProfile = buildLipProfile(sp, images);
    lipActiveVariant = lipProfile?.primaryVariant || "01";
    lipActiveStage = 0;
    lipSmoothedLevel = 0;
    lipLastMs = 0;
    hadLipOverride = false;
    if (lipProfile) sp.autoUpdate = false;

    sp.beforeUpdateWorldTransforms = () => {
      applyIntroCut(sp);
      applyGaze();
      applyLipSync();
    };
    sp.afterUpdateWorldTransforms = () => restoreGaze();
  }

  function findCheekDragBones(sp) {
    const head = eyeBone?.parent || headBone;
    const isUnderHead = (bone) => {
      for (let b = bone.parent; b; b = b.parent) if (b === head) return true;
      return false;
    };
    return sp.skeleton.bones.filter((b) => CHEEK_BONE_RE.test(b.data.name) && isUnderHead(b));
  }

  function findFingerSlots(sp, hand) {
    const side = /^([lr])_/i.exec(hand.data.name)?.[1];
    if (!side) return [];
    const pat = new RegExp(`^${side}_?finger_?index`, "i");
    return sp.skeleton.slots.filter((s) => pat.test(s.data.name));
  }

  function getSlotsCentroid(slots) {
    let x = 0, y = 0, c = 0;
    for (const s of slots) {
      if (s.bone) { x += s.bone.worldX; y += s.bone.worldY; c++; }
    }
    return c > 0 ? { x: x / c, y: y / c } : null;
  }

  function findHandFollowBone(sp) {
    const dedicated = sp.skeleton.bones.find((b) => /^handfollow$/i.test(b.data.name));
    if (dedicated) return dedicated;
    const followers = new Map();
    const constraints = [
      ...(sp.skeleton.data.ikConstraints || []),
      ...(sp.skeleton.data.transformConstraints || []),
    ];
    for (const c of constraints) {
      const targetName = c.target?.name || "";
      if (/hand/i.test(targetName)) {
        followers.set(targetName, (followers.get(targetName) || 0) + (c.bones?.length || 1));
      }
    }
    let best = null;
    for (const [name, cnt] of followers) {
      if (!best || cnt > (followers.get(best) || 0)) best = name;
    }
    return best ? sp.skeleton.findBone(best) : null;
  }

  function getHeadFrame() {
    const head = headBone || eyeBone?.parent;
    if (!head || !crownBone) return null;
    const dx = crownBone.worldX - head.worldX;
    const dy = crownBone.worldY - head.worldY;
    const size = Math.hypot(dx, dy);
    if (size === 0) return null;
    return { x: head.worldX, y: head.worldY, ux: dx / size, uy: dy / size, size };
  }

  function offsetBone(bone, offset) {
    const parent = bone.parent;
    if (!parent) return { x: 0, y: 0 };
    const from = parent.worldToLocal(new spine.Vector2(bone.worldX, bone.worldY));
    const to = parent.worldToLocal(new spine.Vector2(bone.worldX + offset.x, bone.worldY + offset.y));
    const applied = { x: to.x - from.x, y: to.y - from.y };
    bone.x += applied.x;
    bone.y += applied.y;
    return applied;
  }

  function isInteractingTalk() {
    if (!mainSpine) return false;
    const entry = mainSpine.state.getCurrent(TRACK_TALK_BODY);
    return Boolean(entry && entry.animation && entry.animation.name !== "<empty>");
  }

  function isInteracting() {
    if (touchMode !== null || isPointerDown || activeTouchArea !== null) return true;
    if (!mainSpine) return false;
    for (const tr of reactionTracks) {
      const entry = mainSpine.state.getCurrent(tr);
      if (entry && entry.animation && entry.animation.name !== "<empty>" && !entry.isComplete()) return true;
    }
    return false;
  }

  function canTouch() {
    if (settings.interaction !== "enabled") return false;
    const now = performance.now() / 1000;
    return introFinished && now >= blockedUntil;
  }

  function clamp(v, min, max) {
    return Math.min(Math.max(v, Math.min(min, max)), Math.max(min, max));
  }

  function applyGaze() {
    const now = performance.now();
    const dt = lastLookUpdate ? Math.min((now - lastLookUpdate) / 1000, 0.1) : 0;
    lastLookUpdate = now;
    const ease = 1 - Math.exp(-LOOK_RESPONSIVENESS * dt);

    const hasTouchAreas = Boolean(sceneData?.touch && sceneData.touch.length > 0);
    if (hasTouchAreas) {
      applyDraggedBones(dt);
    } else {
      let desiredDragX = 0, desiredDragY = 0;
      const head = getHeadFrame();
      if (dragRest && lookTarget && head) {
        let dx = lookTarget.x - dragRest.x;
        let dy = lookTarget.y - dragRest.y;
        if (dragOutward) {
          const along = dx * dragOutward.x + dy * dragOutward.y;
          const sideX = dx - along * dragOutward.x;
          const sideY = dy - along * dragOutward.y;
          const pull = Math.max(0, along);
          dx = dragOutward.x * pull + sideX * CHEEK_SIDEWAYS_STRETCH;
          dy = dragOutward.y * pull + sideY * CHEEK_SIDEWAYS_STRETCH;
        }
        const dist = Math.hypot(dx, dy);
        const reach = Math.min(dist, dragLimit * head.size);
        if (dist > 0) {
          desiredDragX = (dx / dist) * reach;
          desiredDragY = (dy / dist) * reach;
        }
      }
      dragOffset.x += (desiredDragX - dragOffset.x) * ease;
      dragOffset.y += (desiredDragY - dragOffset.y) * ease;
      if (dragBone && Math.hypot(dragOffset.x, dragOffset.y) > 0.05) {
        dragApplied = offsetBone(dragBone, dragOffset);
      }
    }

    if (!eyeBone || !eyeBone.parent || !introFinished) return;
    const origin = headBone || eyeBone.parent;
    let desiredX = 0, desiredY = 0;

    const allowGaze = settings.interaction !== "disabled";
    const hoverActive = allowGaze && settings.hoverGaze && lookTarget !== null;
    const dragActive = allowGaze && isPointerDown && lookTarget !== null;

    const shouldFollow =
      (hoverActive || dragActive) &&
      !draggedBones.has(eyeBone) &&
      dragBone !== eyeBone &&
      touchMode !== "cheek" &&
      !isInteractingTalk();

    if (shouldFollow && lookTarget) {
      const lookMax = CAMERA.width * LOOK_MAX_OFFSET;
      const lookSat = CAMERA.width * LOOK_SATURATION_DISTANCE;
      const dx = lookTarget.x - origin.worldX;
      const dy = lookTarget.y - origin.worldY;
      const dist = Math.hypot(dx, dy);
      if (dist > 0) {
        const mag = lookMax * Math.min(dist / lookSat, 1);
        desiredX = (dx / dist) * mag;
        desiredY = (dy / dist) * mag;
      }
    }

    lookOffset.x += (desiredX - lookOffset.x) * ease;
    lookOffset.y += (desiredY - lookOffset.y) * ease;
    if (Math.hypot(lookOffset.x, lookOffset.y) >= 0.5) {
      lookApplied = offsetBone(eyeBone, lookOffset);
    }
  }

  function applyDraggedBones(dt) {
    const pointer = lookTarget;
    for (const dragged of draggedBones.values()) {
      const { area, bone, position } = dragged;
      const origin = area.origin || { x: 0, y: 0 };
      const parent = bone.parent;
      if (!parent) continue;

      const pressed = activeTouchArea === area && pointer !== null;
      let target = origin;
      if (pressed && area.min && area.max) {
        const local = parent.worldToLocal(new spine.Vector2(pointer.x, pointer.y));
        target = {
          x: clamp(local.x, area.min.x, area.max.x),
          y: clamp(local.y, area.min.y, area.max.y),
        };
      }
      const speed = (pressed ? area.dragSpeed : area.releaseSpeed) || 0.2;
      const ease = 1 - Math.pow(1 - Math.min(speed, 1), dt * 60);
      position.x += (target.x - position.x) * ease;
      position.y += (target.y - position.y) * ease;

      if (!pressed && Math.hypot(position.x - origin.x, position.y - origin.y) < 0.05) {
        draggedBones.delete(bone);
        continue;
      }
      dragged.saved = { x: bone.x, y: bone.y };
      bone.x = position.x;
      bone.y = position.y;
    }
  }

  function restoreGaze() {
    if (eyeBone && lookApplied) {
      eyeBone.x -= lookApplied.x;
      eyeBone.y -= lookApplied.y;
      lookApplied = null;
    }
    if (dragBone && dragApplied) {
      dragBone.x -= dragApplied.x;
      dragBone.y -= dragApplied.y;
      dragApplied = null;
    }
    for (const dragged of draggedBones.values()) {
      if (dragged.saved) {
        dragged.bone.x = dragged.saved.x;
        dragged.bone.y = dragged.saved.y;
        dragged.saved = null;
      }
    }
  }

  // Touch & zone detection
  function isInPolygon(x, y, poly) {
    let inside = false;
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
      const a = poly[i], b = poly[j];
      if (a.y > y !== b.y > y && x < ((b.x - a.x) * (y - a.y)) / (b.y - a.y) + a.x) {
        inside = !inside;
      }
    }
    return inside;
  }

  function touchAreaAt(point) {
    const areas = sceneData?.touch;
    if (!areas || areas.length === 0) return null;
    // Armed Hoshino has a body region beneath a full-screen gaze region.
    // Let a tap on her body speak instead of being swallowed by EyeIK.
    const priority = characterOf(currentStudentId).bodyTouch
      ? ["pinch", "poke", "hand", "pat", "body", "other", "look"]
      : ["pinch", "poke", "hand", "pat", "other", "look"];
    for (const kind of priority) {
      for (const area of areas) {
        if (
          area.kind === kind &&
          area.area &&
          isInPolygon(point.x, point.y, area.area.map((p) => ({ x: p.x, y: -p.y })))
        ) {
          return area;
        }
      }
    }
    return null;
  }

  function zoneAt(point) {
    const head = getHeadFrame();
    if (!head) return null;
    const along = (d) => ({ x: head.x + head.ux * d * head.size, y: head.y + head.uy * d * head.size });
    const projAlong = (point.x - head.x) * head.ux + (point.y - head.y) * head.uy;
    const ratio = projAlong / head.size;
    const patPos = along(PAT_ZONE_CENTER);
    const inPat = Math.hypot(point.x - patPos.x, point.y - patPos.y) <= PAT_ZONE_RADIUS * head.size;
    if (inPat && ratio > 0.2) return "pat";

    if (handBone) {
      const finger = getSlotsCentroid(handSpotSlots);
      const hx = finger ? finger.x : handBone.worldX;
      const hy = finger ? finger.y : handBone.worldY;
      const r = (finger ? FINGER_ZONE_RADIUS : HAND_ZONE_RADIUS) * head.size;
      if (Math.hypot(point.x - hx, point.y - hy) <= r) return "hand";
    }
    if (cheekPrefix && ratio <= 0.25) {
      const cheekPos = along(CHEEK_ZONE_CENTER);
      if (Math.hypot(point.x - cheekPos.x, point.y - cheekPos.y) <= CHEEK_ZONE_RADIUS * head.size) return "cheek";
    }
    return inPat ? "pat" : null;
  }

  function isOverSpot(local) {
    if (settings.interaction !== "enabled") return false;
    if (sceneData?.touch?.length) {
      const a = touchAreaAt(local);
      return Boolean(a && ["pat", "pinch", "poke", "hand"].includes(a.kind));
    }
    return zoneAt(local) !== null;
  }

  function touchVariants(sp, prefix) {
    if (!sp) return [""];
    const re = new RegExp(`^${prefix}(\\d*)_01(_[AM])?$`, "i");
    const variants = new Set();
    for (const a of sp.skeleton.data.animations) {
      const m = re.exec(a.name);
      if (m) variants.add(m[1]);
    }
    return variants.size > 0 ? [...variants] : [""];
  }

  function touchAnimationNames(prefix, suffix, variant = "") {
    const bare = suffix === "_M";
    const name = `${prefix}${variant}`;
    const ends = [`${name}End_01`, `${name}_End_01`, ...(variant ? [`${prefix}End${variant}_01`] : [])];
    return {
      intro: [`${name}_01${suffix}`, ...(bare ? [`${name}_01`] : [])],
      loop: [`${name}_02${suffix}`, ...(bare ? [`${name}_02`] : [])],
      end: [...ends.map((e) => `${e}${suffix}`), ...(bare ? ends : [])],
    };
  }

  function playTouchAnimation(prefix, isStart) {
    if (!mainSpine) return;
    const anims = mainSpine.skeleton.data.animations.map((a) => a.name);
    const state = mainSpine.state;
    for (const [track, suffix] of [[TRACK_TOUCH_MOUTH, "_M"], [TRACK_TOUCH_BODY, "_A"]]) {
      const names = touchAnimationNames(prefix, suffix, currentTouchVariant);
      const intro = names.intro.find((n) => anims.includes(n));
      const loop = names.loop.find((n) => anims.includes(n));
      const end = names.end.find((n) => anims.includes(n));
      if (isStart) {
        if (!intro) { state.setEmptyAnimation(track, 0.2); continue; }
        if (state.getCurrent(track)) state.setAnimation(track, intro, false);
        else { state.setEmptyAnimation(track, 0); state.addAnimation(track, intro, false, 0).mixDuration = 0.2; }
        if (loop) state.addAnimation(track, loop, true, 0).mixDuration = 0;
      } else {
        if (end) { state.setAnimation(track, end, false); state.addEmptyAnimation(track, 0.2, 0); }
        else state.setEmptyAnimation(track, 0.2);
      }
    }
  }

  function startAreaTouch(area) {
    activeTouchArea = area;
    activeAreaSince = performance.now() / 1000;
    activeAreaTriggered = false;
    const bone = area.bone ? mainSpine.skeleton.findBone(area.bone) : null;
    if (bone && area.origin) {
      const d = draggedBones.get(bone);
      if (d) d.area = area;
      else draggedBones.set(bone, { area, bone, position: { ...area.origin }, saved: null });
    }
    touchMode =
      area.kind === "pat" ? "pat" :
      (area.kind === "pinch" || area.kind === "poke") ? "cheek" :
      area.kind === "hand" ? "hand" :
      (area.kind === "look" || area.kind === "other") ? "look" : null;
    updateTouchTrigger();
  }

  function updateTouchTrigger() {
    const area = activeTouchArea;
    if (!area || activeAreaTriggered) return;
    const now = performance.now() / 1000;
    if (now - activeAreaSince < (area.triggerDelay || 0)) return;
    activeAreaTriggered = true;
    if (area.clip !== null && area.clip !== undefined) playClip(area.clip);
  }

  function endAreaTouch() {
    const area = activeTouchArea;
    const wasPatOrCheek = touchMode === "pat" || touchMode === "cheek";
    activeTouchArea = null;
    touchMode = null;
    if (!area || !sceneData?.controller) return;
    // A quick tap should not be silently discarded just because the rig's
    // hold-to-pat animation threshold has not elapsed.
    if (!activeAreaTriggered) {
      if (wasPatOrCheek && characterOf(currentStudentId).bodyTouch)
        playStudentVoice("affection");
      return;
    }
    if (area.endClip !== null && area.endClip !== undefined) {
      playClip(area.endClip);
    } else if (area.clip !== null && area.clip !== undefined) {
      const clip = sceneData.controller.clips[area.clip];
      if (clip && mainSpine) {
        [area.clip, ...(clip.sync || [])].forEach((idx) => {
          const c = sceneData.controller.clips[idx];
          if (c) mainSpine.state.setEmptyAnimation(c.track, clip.outroMix || 0.25);
        });
      }
    }
    if (wasPatOrCheek) playStudentVoice("affection");
  }

  function startFallbackTouch(mode, point) {
    touchMode = mode;
    const prefix = mode === "pat" ? "Pat" : mode === "cheek" ? cheekPrefix || "Pinch" : mode === "hand" ? "HandFollow" : "Look";
    const variants = touchVariants(mainSpine, prefix);
    currentTouchVariant = variants[Math.floor(Math.random() * variants.length)] || "";
    const nearest = (bones) => bones.reduce((b, c) => (!b || Math.hypot(c.worldX - point.x, c.worldY - point.y) < Math.hypot(b.worldX - point.x, b.worldY - point.y) ? c : b), null);
    const dragTargetBone = mode === "hand" ? handBone : mode === "cheek" ? nearest(cheekDragBones) : null;

    if (dragTargetBone) {
      if (dragBone !== dragTargetBone) dragOffset = { x: 0, y: 0 };
      dragBone = dragTargetBone;
      dragRest = { x: dragTargetBone.worldX, y: dragTargetBone.worldY };
      dragLimit = mode === "hand" ? HAND_MAX_OFFSET : CHEEK_MAX_STRETCH;
      dragOutward = null;
      if (mode === "cheek" && headBone) {
        const ox = dragTargetBone.worldX - headBone.worldX;
        const oy = dragTargetBone.worldY - headBone.worldY;
        const len = Math.hypot(ox, oy);
        if (len > 0) dragOutward = { x: ox / len, y: oy / len };
      }
    } else {
      if (dragBone && dragApplied) {
        dragBone.x -= dragApplied.x;
        dragBone.y -= dragApplied.y;
        dragApplied = null;
      }
      dragBone = null; dragRest = null; dragOffset = { x: 0, y: 0 }; dragLimit = 0; dragOutward = null;
    }
    playTouchAnimation(prefix, true);
  }

  function endFallbackTouch() {
    if (!touchMode) return;
    const mode = touchMode;
    touchMode = null;
    dragRest = null;
    if (dragBone && dragApplied) {
      dragBone.x -= dragApplied.x;
      dragBone.y -= dragApplied.y;
      dragApplied = null;
    }
    dragBone = null; dragOffset = { x: 0, y: 0 }; dragLimit = 0; dragOutward = null;
    const prefix = mode === "pat" ? "Pat" : mode === "cheek" ? cheekPrefix || "Pinch" : mode === "hand" ? "HandFollow" : "Look";
    playTouchAnimation(prefix, false);
    if (mode === "pat" || mode === "cheek") playStudentVoice("affection");
  }

  let japanese = null;
  const subtitleLanguage = () => (settings.subtitleLang === "auto" ? settings.lang : settings.subtitleLang);
  async function loadJapanese() {
    if (subtitleLanguage() !== "ja" || japanese) return;
    japanese = await fetch("/voices_ja.json").then((r) => r.json()).catch(() => null);
    refreshVoiceBubbleLanguage();
  }

  function getVoiceSubtitle(pick) {
    if (!pick) return "";
    const lang = subtitleLanguage();
    if (lang === "ja") return japanese?.[pick.c] || pick.t || "";
    if (lang === "id") return pick.t_id || pick.t || "";
    return pick.t || pick.t_id || "";
  }

  function refreshVoiceBubbleLanguage() {
    if (!activeVoiceMeta) return;
    const bubble = $("voice-bubble");
    if (!bubble || bubble.classList.contains("hidden") || bubble.classList.contains("voice-leaving")) return;
    const txt = getVoiceSubtitle(activeVoiceMeta.pick);
    if (txt && settings.showSubtitles) {
      $("voice-speaker").textContent = activeVoiceMeta.speaker;
      $("voice-text").textContent = txt;
    }
  }

  async function decodeVoiceBuffer(buf) {
    const OffAC = window.OfflineAudioContext || window.webkitOfflineAudioContext;
    const RealAC = window.AudioContext || window.webkitAudioContext;
    if (lipAudioCtx && typeof lipAudioCtx.decodeAudioData === "function") {
      try {
        return await lipAudioCtx.decodeAudioData(buf.slice(0));
      } catch (_) {
        lipAudioCtx = null;
      }
    }
    if (OffAC) {
      try {
        const tmp = new OffAC(1, 1, 22050);
        const decoded = await tmp.decodeAudioData(buf.slice(0));
        lipAudioCtx = tmp;
        return decoded;
      } catch (_) {}
    }
    if (RealAC) {
      if (!lipAudioCtx || !(lipAudioCtx instanceof RealAC)) {
        lipAudioCtx = new RealAC();
      }
      return await lipAudioCtx.decodeAudioData(buf.slice(0));
    }
    throw new Error("No AudioContext");
  }

  function buildGaussKernel(radius, sigma) {
    const k = new Float32Array(radius * 2 + 1);
    let sum = 0;
    for (let d = -radius; d <= radius; d++) {
      const w = Math.exp(-0.5 * (d / sigma) * (d / sigma));
      k[d + radius] = w;
      sum += w;
    }
    for (let i = 0; i < k.length; i++) k[i] /= sum;
    return k;
  }

  function convolveZeroPhaseEdge(arr, kernel) {
    const n = arr.length;
    const out = new Float32Array(n);
    if (n === 0) return out;
    const r = (kernel.length - 1) >> 1;
    for (let i = 0; i < n; i++) {
      let acc = 0;
      for (let d = -r; d <= r; d++) {
        const idx = i + d < 0 ? 0 : (i + d >= n ? n - 1 : i + d);
        acc += arr[idx] * kernel[d + r];
      }
      out[i] = acc;
    }
    return out;
  }

  const LIP_K_SYL = buildGaussKernel(3, 1.45);
  const LIP_K_LYR = buildGaussKernel(5, 2.30);
  const LIP_K_WIDE = buildGaussKernel(12, 5.40);
  const LIP_K_SPD = buildGaussKernel(10, 4.20);

  function buildZeroPhaseLipEnvelope(audioBuf) {
    const rate = 60; // 16.7ms frame spacing matching display refresh
    const sr = audioBuf.sampleRate;
    const ch0 = audioBuf.getChannelData(0);
    const nSamples = ch0.length;
    const halfWin = Math.max(1, Math.round(sr * 0.011)); // 22ms centered Hann window -> 0ms phase shift
    const nFrames = Math.max(1, Math.ceil((nSamples / sr) * rate));

    // Multi-band vocal analysis:
    // - low (120..480 Hz): vocal fundamental / hum suppression
    // - formant (500..2800 Hz): crisp vowel articulation & syllable cadence
    // - bright (1200..3500 Hz): open-vowel/pitch brightness ("nada") modulation
    // - speech (140..3800 Hz): full voiced body
    // - sib (>3800 Hz): sibilant/fricative softening
    const aHp120 = Math.exp((-2 * Math.PI * 120) / sr);
    const aHp140 = Math.exp((-2 * Math.PI * 140) / sr);
    const aHp500 = Math.exp((-2 * Math.PI * 500) / sr);
    const aHp1200 = Math.exp((-2 * Math.PI * 1200) / sr);
    const aLp480 = 1 - Math.exp((-2 * Math.PI * 480) / sr);
    const aLp2800 = 1 - Math.exp((-2 * Math.PI * 2800) / sr);
    const aLp3500 = 1 - Math.exp((-2 * Math.PI * 3500) / sr);
    const aLp3800 = 1 - Math.exp((-2 * Math.PI * 3800) / sr);

    const spBuf = new Float32Array(nSamples);
    const loBuf = new Float32Array(nSamples);
    const fmBuf = new Float32Array(nSamples);
    const brBuf = new Float32Array(nSamples);
    const sbBuf = new Float32Array(nSamples);

    let px = 0, h120 = 0, h140 = 0, h500 = 0, h1200 = 0;
    let l480 = 0, l2800 = 0, l3500 = 0, l3800 = 0;
    for (let i = 0; i < nSamples; i++) {
      const x = ch0[i];
      const dx = x - px;
      px = x;
      h120 = aHp120 * (h120 + dx);
      h140 = aHp140 * (h140 + dx);
      h500 = aHp500 * (h500 + dx);
      h1200 = aHp1200 * (h1200 + dx);
      l480 += aLp480 * (h120 - l480);
      l2800 += aLp2800 * (h500 - l2800);
      l3500 += aLp3500 * (h1200 - l3500);
      l3800 += aLp3800 * (h140 - l3800);
      loBuf[i] = l480;
      fmBuf[i] = l2800;
      brBuf[i] = l3500;
      spBuf[i] = l3800;
      sbBuf[i] = h140 - l3800;
    }

    const spArr = new Float32Array(nFrames);
    const loArr = new Float32Array(nFrames);
    const fmArr = new Float32Array(nFrames);
    const brArr = new Float32Array(nFrames);
    const sbArr = new Float32Array(nFrames);
    const vocArr = new Float32Array(nFrames);
    let maxSp = 0, maxVoc = 0;

    for (let f = 0; f < nFrames; f++) {
      const center = Math.round(((f + 0.5) / rate) * sr);
      const start = Math.max(0, center - halfWin);
      const end = Math.min(nSamples, center + halfWin + 1);
      let sSp = 0, sLo = 0, sFm = 0, sBr = 0, sSb = 0, sW = 0;
      for (let i = start; i < end; i++) {
        const u = (i - center) / halfWin;
        const w = 0.5 * (1 + Math.cos(Math.PI * u));
        sSp += spBuf[i] * spBuf[i] * w;
        sLo += loBuf[i] * loBuf[i] * w;
        sFm += fmBuf[i] * fmBuf[i] * w;
        sBr += brBuf[i] * brBuf[i] * w;
        sSb += sbBuf[i] * sbBuf[i] * w;
        sW += w;
      }
      const rSp = sW > 0 ? Math.sqrt(sSp / sW) : 0;
      const rLo = sW > 0 ? Math.sqrt(sLo / sW) : 0;
      const rFm = sW > 0 ? Math.sqrt(sFm / sW) : 0;
      const rBr = sW > 0 ? Math.sqrt(sBr / sW) : 0;
      const rSb = sW > 0 ? Math.sqrt(sSb / sW) : 0;
      spArr[f] = rSp;
      loArr[f] = rLo;
      fmArr[f] = rFm;
      brArr[f] = rBr;
      sbArr[f] = rSb;

      const loRatio = rLo / (rFm + 1e-4);
      const humAtten = clamp(1.0 - (loRatio - 4.2) * 0.10, 0.42, 1.0);
      const voc = Math.sqrt(0.45 * rFm * rFm + 0.55 * rSp * rSp) * humAtten;
      vocArr[f] = voc;
      if (rSp > maxSp) maxSp = rSp;
      if (voc > maxVoc) maxVoc = voc;
    }

    const env = new Float32Array(nFrames);
    let speed = new Float32Array(nFrames);
    if (maxSp > 0.004 && maxVoc > 0.003) {
      const vocSyl = convolveZeroPhaseEdge(vocArr, LIP_K_SYL);
      const vocLyr = convolveZeroPhaseEdge(vocArr, LIP_K_LYR);
      const fmSyl = convolveZeroPhaseEdge(fmArr, LIP_K_SYL);
      const fmLyr = convolveZeroPhaseEdge(fmArr, LIP_K_LYR);
      const fmWide = convolveZeroPhaseEdge(fmArr, LIP_K_WIDE);
      const loSyl = convolveZeroPhaseEdge(loArr, LIP_K_SYL);
      const brSyl = convolveZeroPhaseEdge(brArr, LIP_K_SYL);
      const sbSyl = convolveZeroPhaseEdge(sbArr, LIP_K_SYL);

      const allSorted = Float32Array.from(vocSyl).sort();
      const p06 = allSorted[Math.min(nFrames - 1, Math.floor(nFrames * 0.06))];
      const noiseFloor = Math.max(0.003, Math.min(Math.min(0.008, maxVoc * 0.045), p06 * 1.8));

      // Per-clip vocal dynamic range & spectral baseline:
      // lifts soft-mastered lines cleanly while keeping bright/expressive lines at full richness
      // and preserving genuine breathy whispers.
      const actVoc = [], actFm = [], brRatios = [];
      const actGate0 = Math.max(noiseFloor * 2.5, 0.011);
      for (let f = 0; f < nFrames; f++) {
        if (vocSyl[f] > actGate0) {
          actVoc.push(vocSyl[f]);
          actFm.push(fmSyl[f]);
          brRatios.push(brSyl[f] / (loSyl[f] * 0.45 + fmSyl[f] * 0.55 + 1e-4));
        }
      }
      actVoc.sort((a, b) => a - b);
      actFm.sort((a, b) => a - b);
      brRatios.sort((a, b) => a - b);
      const actP92 = actVoc.length
        ? actVoc[Math.min(actVoc.length - 1, Math.floor(actVoc.length * 0.92))]
        : maxVoc;
      const actFmP92 = actFm.length
        ? actFm[Math.min(actFm.length - 1, Math.floor(actFm.length * 0.92))]
        : 0;
      const baseBrRatio = clamp(brRatios.length ? brRatios[Math.floor(brRatios.length * 0.50)] : 0.65, 0.30, 1.40);

      const effSpan = clamp(actP92 * 1.12, 0.14, 0.42);
      const whisperScale = actFmP92 < 0.052 ? clamp((actFmP92 - 0.015) / 0.037, 0.42, 1.0) : 1.0;

      // Track true syllable cadence (1.8..5.6 syl/s) cleanly on formant energy regardless of mastering loudness
      let maxFm = 0;
      for (let f = 0; f < nFrames; f++) if (fmSyl[f] > maxFm) maxFm = fmSyl[f];
      const fmFloor = Math.max(0.0025, Math.min(0.007, maxFm * 0.04));
      const speechGate = Math.max(fmFloor * 3.0, Math.min(0.032, maxFm * 0.14));
      const peakGate = Math.max(fmFloor * 3.8, Math.min(0.045, maxFm * 0.19));
      const promGate = Math.max(fmFloor * 1.8, Math.min(0.022, maxFm * 0.08));
      const activeFlag = new Uint8Array(nFrames);
      const crestFlag = new Uint8Array(nFrames);
      const atkFlag = new Uint8Array(nFrames);
      const oscArr = new Float32Array(nFrames);

      let armed = true, trough = fmSyl[0], peakVal = fmSyl[0], lastAtk = -10;
      for (let f = 0; f < nFrames; f++) {
        const v = fmSyl[f];
        if (v > Math.max(fmFloor * 2.0, maxFm * 0.08)) activeFlag[f] = 1;
        if (v > speechGate) {
          const denom = Math.max(fmFloor * 5.0, Math.min(0.040, maxFm * 0.22), fmWide[f]);
          oscArr[f] = Math.abs(v - fmLyr[f]) / denom;
        }
        if (armed) {
          if (v < trough) trough = v;
          const rise = v - trough;
          if (v > peakGate && rise > promGate && rise / Math.max(1e-5, v) > 0.12 && f - lastAtk >= 6) {
            atkFlag[f] = 1;
            lastAtk = f;
            armed = false;
            peakVal = v;
          }
        } else {
          if (v > peakVal) peakVal = v;
          const drop = peakVal - v;
          if (v < speechGate || (drop > promGate * 0.65 && drop / Math.max(1e-5, peakVal) > 0.10)) {
            armed = true;
            trough = v;
          }
        }
        if (f >= 2 && f <= nFrames - 3 && v > peakGate) {
          if (v >= fmSyl[f - 1] && v > fmSyl[f + 1] && v >= fmSyl[f - 2] && v >= fmSyl[f + 2]) {
            let lmin = v, rmin = v;
            const loP = Math.max(0, f - 5), hiP = Math.min(nFrames - 1, f + 5);
            for (let k = loP; k <= f; k++) if (fmSyl[k] < lmin) lmin = fmSyl[k];
            for (let k = f; k <= hiP; k++) if (fmSyl[k] < rmin) rmin = fmSyl[k];
            const dropL = (v - lmin) / Math.max(1e-5, v);
            const dropR = (v - rmin) / Math.max(1e-5, v);
            const prom = v - Math.max(lmin, rmin);
            if (Math.min(dropL, dropR) > 0.08 && Math.max(dropL, dropR) > 0.13 && prom > promGate) {
              crestFlag[f] = 1;
            }
          }
        }
      }

      const winR = 18; // +/-0.30s context window tracks speaking-rate changes smoothly
      const rawSpeed = new Float32Array(nFrames);
      for (let f = 0; f < nFrames; f++) {
        const lo = Math.max(0, f - winR);
        const hi = Math.min(nFrames - 1, f + winR);
        let actCnt = 0, pkCnt = 0, atkCnt = 0, oscSum = 0;
        for (let k = lo; k <= hi; k++) {
          actCnt += activeFlag[k];
          pkCnt += crestFlag[k];
          atkCnt += atkFlag[k];
          oscSum += oscArr[k];
        }
        if (actCnt < 6) continue;
        const winSec = (hi - lo + 1) / rate;
        const effSec = Math.max(0.45, 0.72 * winSec + 0.28 * (actCnt / rate));
        const atkRate = atkCnt / effSec;
        const pkRate = pkCnt / effSec;
        const sylRate = Math.max(atkRate, pkRate * 1.04);
        const meanRate = 0.55 * atkRate + 0.45 * pkRate;
        const avgOsc = oscSum / actCnt;
        const sSyl = clamp((sylRate - 1.8) / 3.8, 0, 1);
        const sMean = clamp((meanRate - 1.6) / 3.4, 0, 1);
        const sOs = clamp((avgOsc - 0.06) / 0.14, 0, 1);
        rawSpeed[f] = clamp(0.46 * sSyl + 0.34 * sMean + 0.20 * sOs, 0, 1);
      }
      speed = convolveZeroPhaseEdge(rawSpeed, LIP_K_SPD);

      const vocalDriveBonus = clamp((actP92 - 0.22) / 0.18, 0, 1);
      for (let f = 0; f < nFrames; f++) {
        const sp = speed[f];
        const spBlend = Math.pow(sp, 0.95);
        const vf = vocSyl[f], vc = vocLyr[f];

        // Symmetric brightness/tone inflection ("nada") around 1.00 so rich voices are never attenuated
        const brRatio = brSyl[f] / (loSyl[f] * 0.45 + fmSyl[f] * 0.55 + 1e-4);
        const relTone = brRatio / baseBrRatio;
        const toneMod = clamp(1.00 + 0.14 * (relTone - 1.00), 0.92, 1.14);
        const sibRatio = sbSyl[f] / (fmSyl[f] + 0.35 * vocSyl[f] + 1e-5);
        const sibMod = clamp(1.14 - sibRatio * 0.36, 0.78, 1.0);

        const evalCurve = (v, smArr, rad, dipFloor) => {
          if (v <= noiseFloor * 1.12) return 0;
          const norm = clamp((v - noiseFloor) / effSpan, 0, 1);
          const loF = Math.max(0, f - rad), hiF = Math.min(nFrames - 1, f + rad);
          let crest = 0;
          for (let k = loF; k <= hiF; k++) if (smArr[k] > crest) crest = smArr[k];
          const rel = v / Math.max(1e-5, crest * 0.90);
          const dip = clamp(dipFloor + (1 - dipFloor) * rel, dipFloor, 1.0);
          const gamma = 1.02 - 0.14 * spBlend;
          const gain = 0.94 + 0.08 * spBlend + 0.12 * vocalDriveBonus * clamp((norm - 0.45) / 0.50, 0, 1);
          const val = Math.pow(norm, gamma) * gain * dip * toneMod * sibMod * whisperScale;
          return val < 0.015 ? 0 : clamp(val, 0.015, 1.06);
        };

        const ec = evalCurve(vc, vocLyr, 8, 0.68);
        const ef = evalCurve(vf, vocSyl, 4, 0.34);
        env[f] = ec * (1 - spBlend) + ef * spBlend;
      }

      let spSum = 0;
      for (let f = 0; f < nFrames; f++) spSum += speed[f];
      return {
        env,
        speed,
        rate,
        emotion: {
          actP92,
          maxRms: maxSp,
          meanSpeed: nFrames > 0 ? spSum / nFrames : 0,
        },
      };
    }
    return { env, speed, rate, emotion: { actP92: 0, maxRms: maxSp, meanSpeed: 0 } };
  }

  function prepareVoiceData(url) {
    if (!url) return Promise.resolve({ status: "failed", audioBuffer: null, env: null, speed: null, rate: 60, emotion: null, blobUrl: "" });
    const cached = voiceEnvelopeCache.get(url);
    if (cached && cached.status === "ready") return Promise.resolve(cached);
    if (voiceInflightCache.has(url)) return voiceInflightCache.get(url);

    const task = fetch(url)
      .then((r) => {
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        const mime = r.headers.get("content-type") || "audio/mpeg";
        return r.arrayBuffer().then((buf) => ({ buf, mime }));
      })
      .then(async ({ buf, mime }) => {
        const blobUrl = URL.createObjectURL(new Blob([buf], { type: mime }));
        let audioBuffer = null;
        let env = null;
        let speed = null;
        let rate = 60;
        let emotion = null;
        try {
          audioBuffer = await decodeVoiceBuffer(buf);
          const built = buildZeroPhaseLipEnvelope(audioBuffer);
          env = built.env;
          speed = built.speed;
          rate = built.rate;
          emotion = built.emotion || null;
        } catch (_) {}

        if (voiceEnvelopeCache.size >= 8) {
          for (const [k, v] of voiceEnvelopeCache.entries()) {
            if (k !== currentAudioUrl && (!currentAudio || currentAudio.src !== v.blobUrl)) {
              if (v.blobUrl) {
                try { URL.revokeObjectURL(v.blobUrl); } catch (_) {}
              }
              voiceEnvelopeCache.delete(k);
              break;
            }
          }
        }
        const entry = { status: "ready", audioBuffer, env, speed, rate, emotion, blobUrl };
        voiceEnvelopeCache.set(url, entry);
        return entry;
      })
      .catch(() => ({ status: "failed", audioBuffer: null, env: null, speed: null, rate: 60, emotion: null, blobUrl: "" }))
      .finally(() => {
        voiceInflightCache.delete(url);
      });

    voiceInflightCache.set(url, task);
    return task;
  }

  function sampleVoiceLipFrame() {
    const entry = currentAudioUrl ? voiceEnvelopeCache.get(currentAudioUrl) : null;
    if (!entry || !entry.env || entry.env.length === 0) return { level: 0, speed: 0 };
    let t = -1;
    if (voiceActiveFlag && currentVoiceSource && voiceAudioCtx && voiceAudioCtx.state === "running") {
      t = Math.max(0, (voiceAudioCtx.currentTime - voiceStartCtxTime) - voiceOutLatency);
      if (entry.audioBuffer && t > entry.audioBuffer.duration) return { level: 0, speed: 0 };
    } else if (currentAudio && !currentAudio.paused && !currentAudio.ended) {
      if (currentAudio.readyState < 2 && currentAudio.currentTime <= 0.001) return { level: 0, speed: 0 };
      t = currentAudio.currentTime;
    }
    if (t < 0) return { level: 0, speed: 0 };
    // Symmetric smoothing preserves the syllable centres. A small look-ahead
    // makes up for the visual response, 17 to 33 ms late on every character; the audio clock stays intact.
    const { lip } = characterOf(currentStudentId);
    let envelope = entry.env;
    if (lip) {
      const key = `${lip.radius}:${lip.sigma}`;
      entry.smoothed ??= new Map();
      if (!entry.smoothed.has(key)) entry.smoothed.set(key, convolveZeroPhaseEdge(entry.env, buildGaussKernel(lip.radius, lip.sigma)));
      envelope = entry.smoothed.get(key);
    }
    const fPos = (t + 0.025) * entry.rate;
    const i0 = clamp(Math.floor(fPos), 0, envelope.length - 1);
    const i1 = Math.min(envelope.length - 1, i0 + 1);
    const frac = clamp(fPos - i0, 0, 1);
    const level = envelope[i0] * (1 - frac) + envelope[i1] * frac;
    const speed = entry.speed && entry.speed.length === entry.env.length
      ? entry.speed[i0] * (1 - frac) + entry.speed[i1] * frac
      : 0.25;
    return { level, speed };
  }

  function sampleVoiceLipLevel() {
    return sampleVoiceLipFrame().level;
  }

  function applyClusterSlotsAndBones(skel, atts, baseBones, preserveTR = false) {
    for (let i = 0; i < atts.length; i++) {
      const [si, attName] = atts[i];
      const sl = skel.slots[si];
      if (!sl) continue;
      sl.setAttachment(attName ? skel.getAttachment(si, attName) : null);
      if (sl.deform && sl.deform.length > 0) sl.deform.length = 0;
    }
    for (let i = 0; i < baseBones.length; i++) {
      const [bi, bx, by, rot, sx, sy, shx, shy, resetTR] = baseBones[i];
      const bone = skel.bones[bi];
      if (!bone) continue;
      if (resetTR && !preserveTR) {
        bone.x = bx;
        bone.y = by;
        bone.rotation = rot;
      }
      bone.scaleX = sx;
      bone.scaleY = sy;
      bone.shearX = shx;
      bone.shearY = shy;
    }
  }

  function isIntroSpeechMouthSuppressed() {
    const st = introSpeechState;
    if (!st || st.failed || !st.triggered || !st.hasBakedFlaps || introFinished) return false;
    if (!settings.voiceEnabled || settings.mode !== "live2d") return false;
    const cur = mainSpine?.state?.getCurrent(TRACK_BASE);
    if (!cur || !cur.animation || cur.animation.name.toLowerCase() !== st.animName.toLowerCase()) return false;
    const t = Number(cur.trackTime) || 0;
    return t >= st.targetTime && t <= st.speechEndTime;
  }

  function lipResponseRates(studentId, speed) {
    const spEff = Math.pow(clamp(speed, 0, 1), 0.90);
    const { up, down } = characterOf(studentId).lip || DEFAULT_LIP;
    return { up: up[0] + spEff * up[1], down: down[0] + spEff * down[1] };
  }

  function applyLipSync() {
    if (!mainSpine || !lipProfile || !lipProfile.hoshinoClusters) return;
    const now = performance.now();
    const dt = lipLastMs ? Math.min((now - lipLastMs) / 1000, 0.1) : 0.016;
    lipLastMs = now;

    const { level: target, speed } = sampleVoiceLipFrame();
    const rates = lipResponseRates(currentStudentId, speed);
    const rate = target > lipSmoothedLevel ? rates.up : rates.down;
    const alpha = 1 - Math.exp(-rate * dt);
    lipSmoothedLevel += (target - lipSmoothedLevel) * alpha;
    if (target <= 0.01 && lipSmoothedLevel < 0.016) lipSmoothedLevel = 0;

    if (lipActiveStage === 0 && lipSmoothedLevel >= 0.028) lipActiveStage = 1;
    else if (lipActiveStage > 0 && lipSmoothedLevel < 0.016) lipActiveStage = 0;
    if (lipActiveStage === 1 && lipSmoothedLevel >= 0.40) lipActiveStage = 2;
    else if (lipActiveStage === 2 && lipSmoothedLevel < 0.33) lipActiveStage = 1;

    const fastLoudDrive = clamp((lipSmoothedLevel - 0.40) / 0.45, 0, 1) * clamp((speed - 0.25) / 0.55, 0, 1);
    const driveLevel = clamp(lipSmoothedLevel * (1 + 0.10 * fastLoudDrive), 0, 1.08);

    const skel = mainSpine.skeleton;
    const preserveTR = !introFinished;
    const clusters = lipProfile.variantClusters?.get(lipActiveVariant) || lipProfile.hoshinoClusters;
    if (lipActiveStage === 0) {
      // Hold a clean closed mouth both during speech pauses AND over silent Start_Idle baked mouth flaps
      // once intro speech has started (preventing e.g. Azusa's mouth from flapping silently after her line ends).
      if (isVoiceCurrentlyPlaying() || isIntroSpeechMouthSuppressed()) {
        for (const cl of clusters) {
          if (!cl.idleIsOpen) {
            applyClusterSlotsAndBones(skel, cl.idleAtts, cl.baseBones, preserveTR);
          } else if (cl.closedAtts) {
            applyClusterSlotsAndBones(skel, cl.closedAtts, cl.baseBones, preserveTR);
          } else {
            applyClusterSlotsAndBones(skel, cl.openAtts, cl.baseBones, preserveTR);
            for (const j of cl.jaws) {
              const b = skel.bones[j.bi];
              if (!b) continue;
              if (j.axis === "x") b.scaleX *= 0.16;
              else b.scaleY *= 0.16;
            }
          }
        }
        hadLipOverride = true;
      }
      return;
    }

    const { lip } = characterOf(currentStudentId);
    for (const cl of clusters) {
      const useMid = Boolean(cl.midAtts) && !lip?.openOnly;
      if (useMid && lipActiveStage === 1) {
        applyClusterSlotsAndBones(skel, cl.midAtts, cl.baseBones, preserveTR);
        const tMid = clamp((lipSmoothedLevel - 0.020) / 0.390, 0, 1.00);
        const tCurve = tMid * (0.72 + 0.28 * tMid);
        const s = cl.sMidMin + (cl.sMidTop - cl.sMidMin) * tCurve;
        for (const j of (cl.midJaws || cl.jaws)) {
          const b = skel.bones[j.bi];
          if (!b) continue;
          if (j.axis === "x") {
            b.scaleX *= s;
            if (cl.lipTrim < 0.999) b.scaleY *= cl.lipTrim;
          } else {
            b.scaleY *= s;
            if (cl.lipTrim < 0.999) b.scaleX *= cl.lipTrim;
          }
        }
      } else {
        applyClusterSlotsAndBones(skel, cl.openAtts, cl.baseBones, preserveTR);
        let s;
        if (useMid) {
          const tOpen = clamp((driveLevel - 0.40) / 0.60, 0, 1.02);
          const tCurve = tOpen * (0.64 + 0.36 * clamp(tOpen, 0, 1));
          s = cl.sOpenJoin + (cl.sMax - cl.sOpenJoin) * tCurve;
        } else {
          const tOpen = clamp((driveLevel - 0.020) / 0.980, 0, 1.02);
          const tCurve = lip?.openCurve ? Math.pow(tOpen, lip.openCurve) :
            tOpen * (0.60 + 0.40 * clamp(tOpen, 0, 1));
          s = cl.sMin + (cl.sMax - cl.sMin) * tCurve;
        }
        for (const j of cl.jaws) {
          const b = skel.bones[j.bi];
          if (!b) continue;
          if (j.axis === "x") {
            b.scaleX *= s;
            if (cl.lipTrim < 0.999) b.scaleY *= cl.lipTrim;
          } else {
            b.scaleY *= s;
            if (cl.lipTrim < 0.999) b.scaleX *= cl.lipTrim;
          }
        }
      }
    }
    hadLipOverride = true;
  }

  const VOICE_ANGRY_RE = /(?:ugh|tch|tsk|hmph|seri?ous|stop calling|don't treat|you laughed|rue the day|just you wait|smug look|teasing me|shut up|idiot|fool|annoy|unforgivable|execute|death penalty|\bmad\b|angry|how dare|what's with that|bothering me|say anything|listen here|excuse me|stop it|no way!)/i;
  const VOICE_SHY_RE = /(?:blush|shy|embarrass|heart is|teas|um+|uh+|th-thank|b-because|fluster|cute|d-do|i-it's)/i;
  const VOICE_CALM_RE = /(?:sigh|relax|calm|sleep|nap|peace|quiet|wonder what|taste|heehee|soft)/i;

  function analyzeVoiceEmotion(pick, data) {
    const txt = String(pick?.t || "");
    const grp = String(pick?.g || "");
    const exclam = (txt.match(/!/g)?.length || 0) + (txt.match(/\?/g)?.length || 0) * 0.65;
    const isAngry = VOICE_ANGRY_RE.test(txt) || (txt.includes("?!") || txt.includes("!!"));
    const isShy = VOICE_SHY_RE.test(txt) || grp.startsWith("RelationshipUp");
    const isCalmTxt = !isAngry && (VOICE_CALM_RE.test(txt) || /^\.{3,}$/.test(txt.trim()));

    const txInt = clamp(
      exclam * 0.28 +
      (isAngry ? 0.38 : 0) +
      (grp.startsWith("RelationshipUp") ? 0.24 : 0) -
      (isCalmTxt ? 0.22 : 0),
      0, 1
    );

    const emo = data?.emotion;
    let intensity = txInt;
    if (emo && emo.maxRms > 0.01) {
      const acInt = clamp((emo.actP92 - 0.17) / 0.25, 0, 1);
      const spdBoost = clamp((emo.meanSpeed - 0.30) / 0.40, 0, 0.20);
      intensity = clamp(0.54 * acInt + 0.46 * txInt + spdBoost, 0, 1);
      if (isAngry) intensity = Math.max(intensity, 0.62);
    }
    const isCalm = intensity < 0.36 && !isAngry && !isShy;
    return { intensity, isAngry, isShy, isCalm };
  }

  function selectTalkVariantForVoice(anims, emotion, audioDurSec, fallbackVar) {
    const talkAnims = anims.filter((n) => /^Talk_\d+_A$/i.test(n));
    const vars = [...new Set(talkAnims.map((n) => /^Talk_(\d+)_A$/i.exec(n)?.[1]).filter(Boolean))];
    if (vars.length === 0) return { variant: fallbackVar || "01", seekTime: 0 };

    const tvMap = lipProfile?.talkVariants;
    if (!tvMap || tvMap.size === 0) {
      return { variant: vars[Math.floor(Math.random() * vars.length)], seekTime: 0 };
    }

    const topScore = Math.max(1, lipProfile.talkTopScore || 1);
    const topMouth = Math.max(1, lipProfile.talkTopMouthEff || 1);
    const targetDur = Math.max(1.5, Number(audioDurSec) || 4.5);

    const scored = vars.map((vn) => {
      const info = tvMap.get(vn);
      if (!info) return { vn, score: 0.2, info: null };
      const emoNorm = clamp(info.maxScore / topScore, 0, 1);
      const mouthNorm = clamp(info.mouthPeakEff / topMouth, 0, 1);
      let sc = 0.25;

      if (emotion.intensity >= 0.52 || emotion.isAngry) {
        sc += emoNorm * 0.55 + mouthNorm * 0.22;
        if (info.hasAngry) sc += 0.32;
        if (emotion.isShy && info.hasFlush) sc += 0.26;
        if (emoNorm < 0.45 && !info.hasAngry) sc -= 0.55;
      } else if (emotion.isShy) {
        sc += (info.hasFlush ? 0.52 : 0) + emoNorm * 0.36;
        if (emoNorm < 0.35 && !info.hasFlush) sc -= 0.35;
      } else if (emotion.isCalm) {
        const calmFit = 1 - Math.abs(emoNorm - 0.32);
        sc += calmFit * 0.55 + (1 - mouthNorm) * 0.18;
        if (info.hasAngry && emoNorm >= 0.80) sc -= 0.45;
      } else {
        sc += 0.35 + emoNorm * 0.30 + (info.hasFlush ? 0.08 : 0);
      }

      if (info.peakLen >= Math.min(2.6, targetDur * 0.55)) sc += 0.12;
      else if (info.dur - info.peakStart < 1.8) sc -= 0.20;

      return { vn, score: sc, info };
    });

    scored.sort((a, b) => b.score - a.score);
    const bestSc = scored[0].score;
    const tier = scored.filter((x) => x.score >= bestSc - Math.max(0.14, Math.abs(bestSc) * 0.18));
    const chosen = tier[Math.floor(Math.random() * tier.length)];

    let seekTime = 0;
    const info = chosen.info;
    if (info && info.dur > 1.8) {
      const wantsPeak = emotion.intensity >= 0.48 || emotion.isAngry || emotion.isShy;
      const flatStart = info.firstNonFlatT > 1.1;
      if (wantsPeak && info.peakStart > 1.0 && (info.earlyMax < info.maxScore * 0.55 || targetDur < info.peakStart + 2.0)) {
        seekTime = Math.max(0, info.peakStart - 0.12);
      } else if (flatStart) {
        seekTime = Math.max(0, info.firstNonFlatT - 0.08);
      }
      const minRemain = Math.min(info.dur * 0.55, Math.max(2.4, Math.min(targetDur, 4.5)));
      if (seekTime > 0 && info.dur - seekTime < minRemain) {
        seekTime = Math.max(0, info.dur - minRemain);
        if (seekTime < 0.35) seekTime = 0;
      }
    }
    return { variant: chosen.vn, seekTime };
  }

  function startTalkVisuals(variantNum, stripMouth, seekTime = 0, audioDurSec = 0) {
    if (!mainSpine) return;
    const anims = mainSpine.skeleton.data.animations.map((a) => a.name);
    const bodyName = anims.find((n) => new RegExp(`^Talk_0?${Number(variantNum)}_A$`, "i").test(n) || n.toLowerCase() === `talk_${variantNum}_a`);
    if (!bodyName) return;
    const [prefix, index] = bodyName.split("_");
    const endBodyName = `${prefix}End_${index}_A`;
    const mouthName = bodyName.replace(/_A$/i, "_M");
    const endMouthName = endBodyName.replace(/_A$/i, "_M");
    const startOffset = Math.max(0, Number(seekTime) || 0);
    const targetCov = Math.max(0, Number(audioDurSec) || 0);

    const resolveAnim = (name) => {
      if (!name) return null;
      const custom = stripMouth ? lipProfile?.nonMouthAnimMap?.get(name) : null;
      return custom || mainSpine.skeleton.data.findAnimation(name) || null;
    };

    const playAnim = (track, name, addEnd) => {
      const animObj = resolveAnim(name);
      if (!animObj) return;
      const dur = Math.max(0.5, animObj.duration || 0);
      const effSeek = startOffset > 0.1 && startOffset < dur - 0.8 ? startOffset : 0;

      const cur = mainSpine.state.getCurrent(track);
      if (!cur) mainSpine.state.setEmptyAnimation(track, 0);
      const firstEntry = mainSpine.state.addAnimationWith(track, animObj, false, 0);
      firstEntry.mixDuration = effSeek > 0 ? 0.22 : 0.18;
      if (effSeek > 0) firstEntry.animationStart = effSeek;

      // For long emotional voice lines (e.g. 14-25s RelationshipUp), extend active expression cleanly
      // until stopTalkTracks() fires on src.onended instead of dropping flat early.
      let covered = Math.max(0.5, dur - effSeek);
      let reps = 0;
      while (targetCov > covered + 0.35 && reps < 4) {
        const rep = mainSpine.state.addAnimationWith(track, animObj, false, 0);
        rep.mixDuration = 0.35;
        if (effSeek > 0) rep.animationStart = effSeek;
        covered += Math.max(1.0, dur - effSeek);
        reps++;
      }

      if (addEnd && anims.includes(addEnd)) {
        const endObj = resolveAnim(addEnd);
        if (endObj) mainSpine.state.addAnimationWith(track, endObj, false, 0);
      }
      mainSpine.state.addEmptyAnimation(track, 0.25, 0);
      if (!cur) mainSpine.state.update(0);
    };

    playAnim(TRACK_TALK_BODY, bodyName, endBodyName);
    if (anims.includes(mouthName)) {
      playAnim(TRACK_TALK_MOUTH, mouthName, endMouthName);
    }
  }

  function stopTalkTracks() {
    if (!mainSpine) return;
    const bCur = mainSpine.state.getCurrent(TRACK_TALK_BODY);
    if (bCur && bCur.animation && bCur.animation.name !== "<empty>") {
      mainSpine.state.setEmptyAnimation(TRACK_TALK_BODY, 0.28);
    }
    const mCur = mainSpine.state.getCurrent(TRACK_TALK_MOUTH);
    if (mCur && mCur.animation && mCur.animation.name !== "<empty>") {
      mainSpine.state.setEmptyAnimation(TRACK_TALK_MOUTH, 0.22);
    }
  }

  function playTalkReaction(forceVoice = true) {
    const student = studentsById.get(settings.studentId);
    const hasVoices = Boolean(forceVoice && settings.voiceEnabled && settings.mode === "live2d" && student?.voices?.length);
    if (hasVoices) {
      playStudentVoice("talk", { withTalkBody: true });
      return;
    }

    let pickedVar = lipProfile?.primaryVariant || "01";
    let seekTime = 0;
    if (mainSpine) {
      const anims = mainSpine.skeleton.data.animations.map((a) => a.name);
      const sel = selectTalkVariantForVoice(anims, { intensity: 0.45, isAngry: false, isShy: false, isCalm: false }, 5, pickedVar);
      pickedVar = sel.variant;
      seekTime = sel.seekTime;
    }
    startTalkVisuals(pickedVar, false, seekTime, 0);
  }

  // ---------------------------------------------------------------------------
  // 5. Audio & Voice Lines
  // ---------------------------------------------------------------------------
  // Topics come in the game's order, first the lobby and then the café, and go on where the last visit ended.
  let topicLeft = null;
  const TOPICS = { talk: ["UILobbyIdle", "CafeIdle", "UIEventLobby", "UIEventMissionIdle"], affection: ["RelationshipUp"] };
  function nextTopic(student, kind) {
    const topics = AzureCompanion.topicsOf(student.voices, ...(TOPICS[kind] || TOPICS.talk));
    if (!topics.length) return AzureCompanion.topicsOf(student.voices, "")[0];
    const key = `az_topic_${kind}_${student.id}`, at = (Number(localStorage.getItem(key)) || 0) % topics.length;
    try { localStorage.setItem(key, String(at + 1)); } catch (_) {}
    return topics[at];
  }

  // Greetings: special days first, then a first meeting, then an ordinary hello with the time of day beside the name.
  let voiceNote = {}, greeted = false;
  const remembered = (key) => { try { return JSON.parse(localStorage.getItem(key)) || []; } catch (_) { return []; } };
  const remember = (key, list) => { try { localStorage.setItem(key, JSON.stringify(list)); } catch (_) {} };
  const birthdayOf = (student) => AzureCompanion.monthDay(student?.bday);
  const todayKey = () => new Date().toDateString();
  // Only one page speaks unasked: the main wallpaper, or the control window while there is no wallpaper.
  const speaks = () => (APP_ROLE === "wallpaper" ? SCREEN === 0 : !nativeState.wallpaperMode && !asleep);

  function greetingContext(student) {
    const now = new Date();
    return { now, birthday: settings.birthdays && AzureCompanion.isDay(birthdayOf(student), now), userBirthday: AzureCompanion.isDay(settings.userBirthday.slice(-5), now), met: remembered("az_met").includes(student.id) };
  }
  function noteGreeting(student, { kind, parts }, back = false) {
    const d = getDict(), text = kind === "user" ? d.greetUser : kind === "student" ? `🎂 ${d.bdayTitle(student.name)}` : kind === "season" ? d.greetDays[parts[0].g] : back ? d.greetBackNote : d.greetParts[AzureCompanion.dayPart(new Date())];
    voiceNote = { text, clips: parts.map((p) => p.c) };
    greeted = true;
    remember("az_met", [...new Set([...remembered("az_met"), student.id])]);
    remember("az_special", [...remembered("az_special").filter((k) => k.startsWith(todayKey())), `${todayKey()} ${kind} ${student.id}`]);
    if (kind === "user" || kind === "student") showToast(text, 15000, true);
  }
  function greet(back = false) {
    const student = studentsById.get(settings.studentId);
    if (!speaks() || settings.mode !== "live2d" || !settings.voiceEnabled || !student?.voices?.length || isVoiceCurrentlyPlaying()) return;
    const hello = AzureCompanion.greeting(student.voices, greetingContext(student));
    if (!hello) return;
    noteGreeting(student, hello, back);
    playStudentVoice("enter", { parts: hello.parts });
  }
  // The wallpaper changes characters silently, but greets once when it starts and on each special day.
  function greetOnIdle() {
    const student = studentsById.get(settings.studentId);
    if (!settings.greetBack || !student || nativeState.paused || resumeIdle) return;
    const hello = AzureCompanion.greeting(student.voices, greetingContext(student));
    const special = hello && ["user", "student", "season"].includes(hello.kind) && !remembered("az_special").includes(`${todayKey()} ${hello.kind} ${student.id}`);
    if (special || !greeted) greet();
  }

  function playStudentVoice(kind = "talk", opts = {}) {
    if (!settings.voiceEnabled || settings.mode !== "live2d") return;
    const now = Date.now();
    if (kind !== "enter" && !opts.parts && now - lastVoiceAt < 750) return;

    const student = studentsById.get(settings.studentId);
    if (!student || !student.voices || student.voices.length === 0) return;

    // One topic at a time, every part of it: a click during a topic goes on to its next part.
    const parts = opts.parts || (opts.preloadedPick ? AzureCompanion.restOf(student.voices, opts.preloadedPick)
      : kind === "enter" ? AzureCompanion.restOf(student.voices, pickEnterVoicePool(student)[0])
        : kind === "talk" && topicLeft?.id === student.id && isVoiceCurrentlyPlaying() ? topicLeft.parts : nextTopic(student, kind));
    const [pick, ...rest] = parts;
    topicLeft = rest.length ? { id: student.id, parts: rest } : null;
    if (!pick || !pick.c) return;

    lastVoiceAt = now;
    const seq = ++voiceSeq;
    stopActiveVoicePlayback();

    const fallbackVar = opts.talkVariant || lipProfile?.primaryVariant || "01";
    lipActiveVariant = fallbackVar;
    lipActiveStage = 0;
    lipSmoothedLevel = 0;

    const showSub = (voiceItem, durationSec = 0) => {
      const sub = getVoiceSubtitle(voiceItem);
      if (settings.showSubtitles && sub) {
        showVoiceBubble(voiceNote.clips?.includes(voiceItem.c) ? `${student.name} • ${voiceNote.text}` : student.name, sub, durationSec);
      } else {
        hideVoiceBubble(false);
      }
    };

    let visualsStarted = false;
    const startVisualsForVoice = (voiceItem, data, durationSec) => {
      if (visualsStarted || seq !== voiceSeq) return;
      visualsStarted = true;
      let chosenVar = fallbackVar;
      let seekTime = 0;
      if (mainSpine && !opts.talkVariant) {
        const anims = mainSpine.skeleton.data.animations.map((a) => a.name);
        const emo = analyzeVoiceEmotion(voiceItem, data);
        const sel = selectTalkVariantForVoice(anims, emo, durationSec, fallbackVar);
        chosenVar = sel.variant;
        seekTime = sel.seekTime;
      }
      lipActiveVariant = chosenVar;

      const allowTalkBody =
        Boolean(opts.withTalkBody) ||
        (kind === "affection" && opts.withTalkBody !== false) ||
        (kind === "enter" && !opts.fromIntro && mainSpine && !isInteracting());

      if (allowTalkBody && mainSpine) {
        startTalkVisuals(chosenVar, true, seekTime, durationSec);
      }
    };

    const ensureVoiceAudioContext = async () => {
      const RealAC = window.AudioContext || window.webkitAudioContext;
      if (!RealAC) return null;
      if (!voiceAudioCtx) {
        try { voiceAudioCtx = new RealAC(); } catch (_) { return null; }
      }
      if (voiceAudioCtx.state === "suspended") {
        await Promise.race([
          voiceAudioCtx.resume().catch(() => {}),
          new Promise((r) => setTimeout(r, 120)),
        ]);
      }
      return voiceAudioCtx.state === "running" ? voiceAudioCtx : null;
    };

    // The next part follows after a breath; its sound is fetched while this one plays.
    const goOn = () => {
      if (!rest.length || seq !== voiceSeq) return false;
      setTimeout(() => { if (seq === voiceSeq) playStudentVoice(kind, { withTalkBody: true, parts: rest }); }, 260);
      return true;
    };
    if (rest.length) prepareVoiceData(`cdn/voice/${rest[0].c}`).catch(() => {});

    const tryPlayVoice = async (voiceItem, fallbackAllowed, preData = null) => {
      const url = `cdn/voice/${voiceItem.c}`;
      if (seq !== voiceSeq || !settings.voiceEnabled || settings.mode !== "live2d") return;
      currentAudioUrl = url;
      activeVoiceMeta = { speaker: student.name, pick: voiceItem };

      const data = preData || await prepareVoiceData(url);
      if (seq !== voiceSeq || !settings.voiceEnabled || settings.mode !== "live2d") return;

      const tryFallbackOrStop = () => {
        if (seq !== voiceSeq) return;
        if (fallbackAllowed && student.voices[0]?.c && student.voices[0].c !== voiceItem.c) {
          tryPlayVoice(student.voices[0], false, null);
          return;
        }
        stopActiveVoicePlayback();
        lipActiveStage = 0;
        lipSmoothedLevel = 0;
        stopTalkTracks();
        scheduleHideBubble(350);
      };

      if (data.status !== "ready" && !fallbackAllowed) {
        tryFallbackOrStop();
        return;
      }

      const ac = data.audioBuffer ? await ensureVoiceAudioContext() : null;
      if (seq !== voiceSeq || !settings.voiceEnabled || settings.mode !== "live2d") return;

      if (ac && data.audioBuffer) {
        try {
          stopActiveVoicePlayback();
          const src = ac.createBufferSource();
          src.buffer = data.audioBuffer;
          const gain = ac.createGain();
          const v = voiceVolume();
          gain.gain.setValueAtTime(v, ac.currentTime);
          src.connect(gain);
          gain.connect(ac.destination);
          currentVoiceSource = src;
          currentVoiceGain = gain;
          voiceStartCtxTime = ac.currentTime;
          voiceOutLatency = Math.min(0.10, ac.outputLatency || ac.baseLatency || 0);
          voiceActiveFlag = true;
          src.onended = () => {
            if (currentVoiceSource === src && seq === voiceSeq) {
              stopActiveVoicePlayback();
              lipActiveStage = 0;
              lipSmoothedLevel = 0;
              stopTalkTracks();
              if (goOn()) return;
              $("voice-bubble")?.classList.add("voice-done");
              scheduleHideBubble(420);
            }
          };
          src.start(0);
          const dur = data.audioBuffer.duration || 0;
          showSub(voiceItem, dur);
          startVisualsForVoice(voiceItem, data, dur);
          return;
        } catch (_) {
          stopActiveVoicePlayback();
        }
      }

      const aud = new Audio(data.blobUrl || url);
      aud.volume = Math.min(1, voiceVolume());
      currentAudio = aud;

      let bubbleShownForAud = false;
      const syncAudBubbleAndVisuals = () => {
        if (currentAudio !== aud || seq !== voiceSeq) return;
        const dur = Number.isFinite(aud.duration) && aud.duration > 0
          ? aud.duration
          : (data.audioBuffer?.duration || 0);
        if (!bubbleShownForAud) {
          bubbleShownForAud = true;
          showSub(voiceItem, dur);
        } else if (dur > 0) {
          scheduleBubbleWatchdog(Math.ceil(dur * 1000) + 1500);
        }
        startVisualsForVoice(voiceItem, data, dur);
      };

      aud.addEventListener("loadedmetadata", () => {
        if (currentAudio === aud && seq === voiceSeq && bubbleShownForAud && Number.isFinite(aud.duration) && aud.duration > 0) {
          scheduleBubbleWatchdog(Math.ceil(aud.duration * 1000) + 1500);
        }
      });
      aud.addEventListener("playing", syncAudBubbleAndVisuals);
      aud.addEventListener("pause", () => {
        if (currentAudio === aud && aud.ended) stopTalkTracks();
      });
      aud.addEventListener("ended", () => {
        if (currentAudio === aud) {
          currentAudio = null;
          lipActiveStage = 0;
          lipSmoothedLevel = 0;
          stopTalkTracks();
          if (seq === voiceSeq && !goOn()) {
            $("voice-bubble")?.classList.add("voice-done");
            scheduleHideBubble(420);
          }
        }
      });
      aud.addEventListener("error", () => {
        if (currentAudio === aud) tryFallbackOrStop();
      });

      try {
        await aud.play();
        if (currentAudio === aud && seq === voiceSeq && !aud.paused) {
          syncAudBubbleAndVisuals();
        }
      } catch (_) {
        if (currentAudio === aud) tryFallbackOrStop();
      }
    };

    tryPlayVoice(pick, false, opts.preloadedData || null);
  }

  function scheduleBubbleWatchdog(ms) {
    clearTimeout(voiceHideTimer);
    voiceHideTimer = setTimeout(() => {
      if (isVoiceCurrentlyPlaying()) {
        scheduleBubbleWatchdog(1200);
        return;
      }
      hideVoiceBubble(false);
    }, Math.max(400, ms));
  }

  function showVoiceBubble(speaker, text, durationSec = 0) {
    clearTimeout(voiceHideTimer);
    clearTimeout(voiceOutAnimTimer);
    const bubble = $("voice-bubble");
    if (!bubble) return;
    $("voice-speaker").textContent = speaker;
    $("voice-text").textContent = text;
    bubble.classList.remove("voice-done");

    const needsEnter = bubble.classList.contains("hidden") || bubble.classList.contains("voice-leaving");
    if (needsEnter) {
      bubble.classList.remove("hidden", "voice-leaving");
      bubble.classList.add("voice-entering");
      void bubble.offsetWidth;
      requestAnimationFrame(() => {
        bubble.classList.remove("voice-entering");
      });
    } else {
      bubble.classList.remove("voice-entering");
    }

    const watchMs = durationSec > 0 ? Math.ceil(durationSec * 1000) + 1800 : 30000;
    scheduleBubbleWatchdog(watchMs);
  }

  function scheduleHideBubble(ms) {
    clearTimeout(voiceHideTimer);
    voiceHideTimer = setTimeout(() => {
      if (isVoiceCurrentlyPlaying()) {
        scheduleBubbleWatchdog(1200);
        return;
      }
      hideVoiceBubble(false);
    }, Math.max(0, ms));
  }

  function hideVoiceBubble(immediate = false) {
    clearTimeout(voiceHideTimer);
    clearTimeout(voiceOutAnimTimer);
    const bubble = $("voice-bubble");
    if (!bubble) return;
    if (immediate) {
      bubble.classList.remove("voice-entering", "voice-leaving", "voice-done");
      bubble.classList.add("hidden");
      return;
    }
    if (bubble.classList.contains("hidden")) return;
    bubble.classList.remove("voice-entering");
    bubble.classList.add("voice-done", "voice-leaving");
    voiceOutAnimTimer = setTimeout(() => {
      bubble.classList.add("hidden");
      bubble.classList.remove("voice-leaving", "voice-done");
    }, 460);
  }

  // ---------------------------------------------------------------------------
  // 6. Pointer Handling (Both Native Window & Desktop Wallpaper Forwarding)
  // ---------------------------------------------------------------------------
  function handlePointerMove(clientX, clientY) {
    if (settings.mode === "general") {
      if (settings.parallax && !calm.matches) {
        const nx = (clientX / Math.max(window.innerWidth, 1) - 0.5) * -18;
        const ny = (clientY / Math.max(window.innerHeight, 1) - 0.5) * -18;
        const target = $("general-video").classList.contains("hidden") ? $("general-image") : $("general-video");
        target.style.transform = `scale(1.04) translate(${nx.toFixed(1)}px, ${ny.toFixed(1)}px)`;
      }
      return;
    }

    if (!sceneContainer) return;
    if (settings.interaction === "disabled") {
      document.body.style.cursor = "default";
      lookTarget = null;
      return;
    }

    const local = sceneContainer.toLocal(new PIXI.Point(clientX, clientY));
    if (isPointerDown || settings.hoverGaze) {
      lookTarget = local;
    }

    if (!isPointerDown && canTouch() && APP_ROLE !== "wallpaper") {
      document.body.style.cursor = isOverSpot(local) ? "grab" : "default";
    }

    clearTimeout(hoverIdleTimer);
    hoverIdleTimer = setTimeout(() => {
      if (!isPointerDown) lookTarget = null;
    }, 2400);
  }

  function handlePointerDown(clientX, clientY) {
    if (settings.mode === "general") return;
    if (settings.interaction !== "enabled" || !canTouch() || isInteracting() || !mainSpine) return;

    const local = sceneContainer.toLocal(new PIXI.Point(clientX, clientY));
    lookTarget = local;
    isPointerDown = true;
    if (APP_ROLE !== "wallpaper") document.body.style.cursor = "grabbing";

    if (sceneData?.touch?.length) {
      const area = touchAreaAt(local);
      if (area?.kind === "body" && characterOf(currentStudentId).bodyTouch)
        playTalkReaction(true);
      else if (area) startAreaTouch(area);
      else playTalkReaction(true);
      return;
    }

    const zone = zoneAt(local);
    if (zone) startFallbackTouch(zone, local);
    else playTalkReaction(true);
  }

  function handlePointerUp() {
    isPointerDown = false;
    if (!settings.hoverGaze) lookTarget = null;
    if (APP_ROLE !== "wallpaper") {
      document.body.style.cursor = canTouch() ? "grab" : "default";
    }
    if (activeTouchArea) endAreaTouch();
    else if (touchMode) endFallbackTouch();
  }

  function setupPointerEvents() {
    window.addEventListener("pointermove", (e) => {
      handlePointerMove(e.clientX, e.clientY);
    });

    window.addEventListener("pointerdown", (e) => {
      if (e.button !== 0) return;
      if (
        e.target.closest("#top-bar") ||
        e.target.closest("#side-controls") ||
        e.target.closest("#settings-drawer") ||
        e.target.closest("#hub-modal") ||
        e.target.closest("#variant-modal") ||
        e.target.closest("#welcome-card") ||
        e.target.closest("#reveal-hud-btn")
      ) {
        return;
      }
      handlePointerDown(e.clientX, e.clientY);
    });

    window.addEventListener("pointerup", handlePointerUp);
    window.addEventListener("pointercancel", handlePointerUp);
    window.addEventListener("blur", handlePointerUp);

    // Ctrl+Wheel zoom in Control Window (prevents accidental touchpad zoom-out)
    window.addEventListener("wheel", (e) => {
      if (APP_ROLE === "wallpaper" || !e.ctrlKey) return;
      if (
        !$("hub-modal").classList.contains("hidden") ||
        !$("settings-drawer").classList.contains("hidden") ||
        !$("variant-modal").classList.contains("hidden")
      ) {
        return;
      }
      if (settings.mode === "general") return;
      const delta = e.deltaY < 0 ? 4 : -4;
      settings.cameraZoom = clamp((settings.cameraZoom || 100) + delta, 100, 200);
      keepCamera();
      syncSettingsInputs();
      onResize();
      saveSettings();
    }, { passive: true });
  }

  // Only automatic fitting transitions are eased. Explicit user zoom, flip,
  // viewport changes and the first frame remain immediate.
  function setCameraTarget(x, y, sx, sy, smooth, duration = 280) {
    const from = { x: sceneContainer.x, y: sceneContainer.y, sx: sceneContainer.scale.x, sy: sceneContainer.scale.y };
    const distance = Math.max(Math.abs(x - from.x), Math.abs(y - from.y),
      Math.abs(sx - from.sx) * 1000, Math.abs(sy - from.sy) * 1000);
    if (!smooth || distance < 0.01 || Math.sign(from.sx) !== Math.sign(sx) || from.sy <= 0) {
      cameraTransition = null;
      sceneContainer.position.set(x, y);
      sceneContainer.scale.set(sx, sy);
      return;
    }
    cameraTransition = { from, to: { x, y, sx, sy }, elapsed: 0, duration };
  }

  function advanceCameraTransition(deltaMs) {
    if (!cameraTransition || nativeState.paused || !sceneContainer) return;
    const t = cameraTransition;
    t.elapsed = Math.min(t.duration, t.elapsed + clamp(Number(deltaMs) || 0, 0, 50));
    const p = t.elapsed / t.duration, ease = p * p * (3 - 2 * p);
    const mix = (a, b) => a + (b - a) * ease;
    sceneContainer.position.set(mix(t.from.x, t.to.x), mix(t.from.y, t.to.y));
    sceneContainer.scale.set(mix(t.from.sx, t.to.sx), mix(t.from.sy, t.to.sy));
    if (p >= 1) cameraTransition = null;
  }

  // Fills the screen with `view`, a rectangle in scene units, plus the user's zoom,
  // flip and offsets. `inside` keeps those offsets from leaving the rectangle.
  function fitView(screenW, screenH, view, inside) {
    const zoom = Math.max(100, Number(settings.cameraZoom) || 100) / 100;
    const sy = Math.max(screenW / view.width, screenH / view.height) * zoom, sx = settings.flipX ? -sy : sy;
    const pan = (percent, screen, size) => {
      const spare = size * sy - screen, shift = (Number(percent) || 0) / 100 * Math.max(screen, spare);
      return inside ? clamp(shift, -spare / 2, spare / 2) : shift;
    };
    return { sx, sy, x: screenW / 2 + pan(settings.offsetX, screenW, view.width) - (view.x + view.width / 2) * sx,
      y: screenH / 2 + pan(settings.offsetY, screenH, view.height) - (view.y + view.height / 2) * sy };
  }

  // The game shows a whole lobby through its authored camera. The idle here shows
  // more of the art, but around the same centre.
  function idleView() {
    const cx = CAMERA.x + CAMERA.width / 2, cy = CAMERA.y + CAMERA.height / 2, art = sceneArtBounds;
    if (!art) return CAMERA;
    const halfW = Math.min(cx - art.minX, art.maxX - cx), halfH = Math.min(cy - art.minY, art.maxY - cy);
    return { x: cx - halfW, y: cy - halfH, width: 2 * halfW, height: 2 * halfH };
  }

  // A planned idle frame holds for every screen of the same shape and the same camera settings.
  const framingKey = () => [(app.screen.width / app.screen.height).toFixed(2), settings.cameraZoom,
    settings.offsetX, settings.offsetY, settings.flipX].join();

  function onResize() {
    if (!app || !sceneContainer) return;
    const screenW = Math.max(window.innerWidth || 0, document.documentElement?.clientWidth || 0, 1);
    const screenH = Math.max(window.innerHeight || 0, document.documentElement?.clientHeight || 0, 1);
    if (app.renderer && (app.screen.width !== screenW || app.screen.height !== screenH)) {
      app.renderer.resize(screenW, screenH);
    }

    const intro = idleShotAt > 0, plan = planIdleFrame;
    let { x, y, sx, sy } = fitView(screenW, screenH, intro ? CAMERA : idleView(), intro);
    // If actual edge pixels are missing, allow a bounded correction.
    bleedGuardMaxScale = sy * 1.25;
    if (!intro && plan?.key === framingKey()) [x, y, sx, sy] = [plan.x, plan.y, plan.sx, plan.sy].map((v) => v * screenW / plan.w);

    // Repeated native resize/state events with no actual change must not
    // undo an edge correction and start an endless zoom-in/zoom-out cycle.
    const nextFrame = [screenW, screenH, x, y, sx, sy];
    if (lastFramingTarget && nextFrame.every((v, i) => Math.abs(v - lastFramingTarget[i]) < 1e-6)) return;
    lastFramingTarget = nextFrame;
    setCameraTarget(x, y, sx, sy, false);
    // A new camera or viewport can expose an edge immediately. Recheck on
    // the next render instead of waiting for the old idle guard interval.
    bleedGuardLastMs = -Infinity;
    bleedGuardGeneration++;
    cancelBleedReadback();
  }

  // WebGL2 pixel-pack buffers let the GPU finish the miniature frame without
  // a synchronous readPixels stall on the animation thread. A bounded,
  // throttled synchronous fallback remains for older WebGL implementations.
  function cancelBleedReadback() {
    const p = bleedGuardPending;
    bleedGuardPending = null;
    if (!p) return;
    try { p.gl.deleteSync(p.fence); p.gl.deleteBuffer(p.buffer); } catch (_) {}
  }

  // A rig disappears after its last clip unless that clip is held or is the idle.
  function clipEnd(clips, i) {
    const { start, duration, animation, holdAfterEnd } = clips[i];
    return holdAfterEnd || clips[i + 1] || /^idle/i.test(animation) ? Infinity : Math.max(0, start || 0) + Math.max(0.05, duration || 0);
  }

  const gapBefore = (clips, i) => i > 0 && clips[i].start - clips[i - 1].start - clips[i - 1].duration > 0.02;

  // The game's timeline also switches rigs on and off and moves them: a short way is a slow
  // pan or zoom, a long way is a cut. A rig far off at its own size waits there for its turn.
  function placeRig(sp, key, t) {
    const { activations, transforms } = timeline ? sceneData.timeline : {};
    const keysOf = (tracks) => tracks?.find((track) => (track.skeleton || "").toLowerCase() === key)?.keys || [];
    const keys = keysOf(transforms), at = Math.max(0, keys.findLastIndex((k) => k.time <= t));
    const from = { x: 0, y: 0, scaleX: 1, ...keys[at] }, to = keys[at + 1];
    const slow = to && Math.hypot(to.x - from.x, to.y - from.y) < 500;
    const p = slow ? clamp((t - from.time) / (to.time - from.time), 0, 1) : 0, ease = p * p * (3 - 2 * p);
    const mix = (name) => (p ? from[name] + (to[name] - from[name]) * ease : from[name]);
    sp.position.set(mix("x"), -mix("y"));
    sp.scale.set(mix("scaleX"));
    const waits = from.scaleX === 1 && Math.hypot(from.x, from.y) > 900;
    return !waits && keysOf(activations).findLast((k) => k.time <= t)?.active !== false;
  }

  // Starts and hides the clips of a multi-skeleton intro on the clock that also
  // animates them. The skeletons update later in the same tick, hence the delay.
  function advanceTimeline(seconds) {
    if (!timeline) return;
    timeline.time += seconds;
    while (timeline.events[0]?.at <= timeline.time) {
      const { at, run } = timeline.events.shift();
      run(Math.max(0, seconds - (timeline.time - at)));
    }
    for (const { spineInstance, key } of loadedSpines) spineInstance.renderable = placeRig(spineInstance, key, timeline.time);
  }

  // The idle in the game's timeline: it can start before the intro's animation has run out.
  const idleClip = (name) => sceneData?.timeline?.clips?.find((c) => c.animation === name);

  // What a rig plays from which second on: its timeline clips, or the intro and then the idle.
  function introClips({ key, skeletonData: { animations } }) {
    const clips = timeline?.clips.get(key);
    if (clips) return clips.map((clip, i) => ({
      anim: animations.find((a) => a.name.toLowerCase() === (clip.animation || "").toLowerCase()),
      start: Math.max(0, clip.start || 0), end: clipEnd(clips, i), clipIn: Math.max(0, clip.clipIn || 0), loop: Boolean(clip.loop),
    })).filter((clip) => clip.anim);
    const intro = animations.find((a) => isIntroName(a.name)), idle = animations.find((a) => isIdleName(a.name)) || (intro ? null : animations[0]);
    return [
      ...(intro ? [{ anim: intro, start: 0, end: Infinity, clipIn: 0, loop: false }] : []),
      ...(idle ? [{ anim: idle, start: intro ? idleClip(idle.name)?.start || intro.duration : 0, end: Infinity, clipIn: 0, loop: true }] : []),
    ];
  }

  // The idle continues the last shot of the intro, so that shot already gets its frame.
  function startIdleShot() {
    idleShotAt = 0;
    onResize();
  }

  function applyIntroCut(sp) {
    const entry = sp.state.getCurrent(TRACK_BASE);
    const time = timeline ? timeline.time : isIntroName(entry?.animation?.name) ? entry.trackTime : 0;
    if (idleShotAt && time >= idleShotAt) startIdleShot();
  }

  // Share of visible slots that jumped, appeared or vanished between two poses.
  // A slot jumps only when it also breaks its own previous speed, so fast pans
  // and zooms are not cuts. Speeds are stored in `to` for the next call.
  function introPoseJump(from, to, width) {
    let hit = 0, total = to.size;
    for (const [slot, now] of to) {
      const old = from.get(slot);
      if (!old) { hit++; continue; }
      now[3] = Math.hypot(now[0] - old[0], now[1] - old[1]) / width;
      now[4] = old[2] > 1e-6 ? Math.abs(now[2] / old[2] - 1) : 0;
      if (now[3] > Math.max(0.02, 3 * (old[3] || 0)) || now[4] > Math.max(0.03, 3 * (old[4] || 0))) hit++;
    }
    for (const slot of from.keys()) if (!to.has(slot)) { hit++; total++; }
    return total ? hit / total : 0;
  }

  // The 30 fps steps in which many slots jump at once: a cut, an eye flash or a prop swap.
  function findPoseJumps(poseAt, from, to, width) {
    const jumps = [], step = 1 / 30;
    let pose = poseAt(from), last = Infinity; // the first step has no speed to compare with
    for (let t = from + step; t < to; t += step) {
      const next = poseAt(t), jump = introPoseJump(pose, next, width);
      if (jump > 0.12 && jump > last * 2.5) jumps.push(t);
      last = jump;
      pose = next;
    }
    return jumps;
  }

  // When the picture itself is replaced during the step that ends at `t`, to half
  // a millisecond so 60+ fps screens reframe on that very frame. Behind a white-out
  // any jump will do, because nobody sees the camera move. Null for a flash, a prop
  // or a fast move: their change fades as the two samples get closer.
  function findPictureCut(pixelsAt, change, isBlank, t) {
    let from = t - 1 / 30, to = t + 0.005, before = pixelsAt(from), after = pixelsAt(to);
    for (let i = 0; i < 10 && change(before, after) > CUT_CHANGE; i++) {
      const mid = (from + to) / 2, now = pixelsAt(mid);
      if (change(before, now) > change(now, after)) { to = mid; after = now; } else { from = mid; before = now; }
    }
    return change(before, after) > CUT_CHANGE || isBlank(after) ? to : null;
  }

  // Measured on all 285 characters: a new shot changes 21 or more, a jump inside a shot 13 or less.
  // Skipping a fainter cut only brings the idle's frame earlier; a false one would move the camera mid-shot.
  const CUT_CHANGE = 16;

  // Mean colour change (0-255) inside the viewport between two samples.
  function pictureChange(a, b, nx, ny, share) {
    const left = nx * (1 - share) / 2, top = ny * (1 - share) / 2;
    let sum = 0, count = 0;
    for (let y = top; y < ny - top; y++) for (let x = left; x < nx - left; x++, count += 3)
      for (let i = (y * nx + x) * 4, c = 0; c < 3; c++) sum += Math.abs(a[i + c] - b[i + c]);
    return sum / count;
  }

  // Smallest crop and nearest pan that keeps the viewport border opaque in `grid`,
  // whose centre `share` is the viewport. Null when no crop up to 2.5x does.
  function findShotCrop(grid, nx, ny, share) {
    const stride = nx + 1, sums = new Int32Array(stride * (ny + 1));
    for (let y = 0; y < ny; y++) for (let x = 0; x < nx; x++)
      sums[(y + 1) * stride + x + 1] = (grid[y * nx + x] ? 0 : 1) + sums[y * stride + x + 1] + sums[(y + 1) * stride + x] - sums[y * stride + x];
    const missing = (x, y, w, h) => sums[(y + h) * stride + x + w] - sums[y * stride + x + w] - sums[(y + h) * stride + x] + sums[y * stride + x];
    // Only the border counts, and a thin seam between two sprites is not an edge.
    const covered = (x, y, w, h) => missing(x, y, w, h) - missing(x + 1, y + 1, w - 2, h - 2) < 3;
    const vw = nx * share, vh = ny * share;
    if (covered((nx - vw) / 2, (ny - vh) / 2, vw, vh)) return { factor: 1, dx: 0, dy: 0 };
    for (let q = 1; q <= 2.51; q += 0.025) {
      const w = Math.ceil(vw / q), h = Math.ceil(vh / q);
      let best = null;
      for (let y = 0; y + h <= ny; y++) for (let x = 0; x + w <= nx; x++) {
        const dx = (x + w / 2 - nx / 2) / vw, dy = (y + h / 2 - ny / 2) / vh, dist = dx * dx + dy * dy;
        if ((!best || dist < best.dist) && covered(x, y, w, h)) best = { dx, dy, dist };
      }
      if (best) return { factor: q * 1.02, dx: best.dx, dy: best.dy };
    }
    return null;
  }

  // Runs behind the loading overlay. Finds the cut into the shot that the idle
  // continues, and the still frame that covers that shot and the whole idle loop.
  // Before that cut the intro plays through the game's own camera.
  function prepareFraming(loaded) {
    const idle = introClips(loaded.find((item) => item.isMain) || loaded[0]).at(-1);
    if (!idle) return;
    const idleAt = idle.start, screenW = app.screen.width, screenH = app.screen.height;
    const visible = new Map(activeSpines.map((sp) => [sp, sp.visible])), rigs = [];
    const nx = 320, ny = 180, share = 0.4;
    let texture = null, overlay = null, cut = 0;
    try {
      for (const sp of visible.keys()) sp.visible = false;
      for (const item of loaded) {
        if (!timeline && visible.get(item.spineInstance) === false) continue; // a cutscene of the skipped intro
        const ghost = new spine.Spine({ skeletonData: item.skeletonData, autoUpdate: false });
        rigs.push({ ghost, clips: introClips(item), key: item.key, isMain: item.isMain });
        if (item.skelConfig?.layers && item.skelConfig.pageQueues) drawInLayers(ghost, item.skelConfig.pageQueues, item.skelConfig.layers);
        sceneContainer.addChild(ghost);
      }
      // Puts every rig where the intro has it at `t`; returns the visible ones.
      const seek = (t) => rigs.filter((rig) => {
        const { ghost, clips } = rig, clip = clips.findLast((c) => c.start <= t);
        ghost.visible = placeRig(ghost, rig.key, t) && Boolean(clip) && t < clip.end;
        if (!ghost.visible) return false;
        if (rig.clip !== clip) {
          ghost.state.clearTracks();
          rig.entry = ghost.state.setAnimation(TRACK_BASE, clip.anim.name, clip.loop);
          rig.clip = clip;
        }
        ghost.skeleton.setToSetupPose();
        rig.entry.trackTime = t - clip.start + clip.clipIn;
        if (overlay) overlay.trackTime = t - idleAt;
        return true;
      });
      const poseAt = (t) => {
        const pose = new Map();
        for (const { ghost: { skeleton, state } } of seek(t)) {
          state.apply(skeleton);
          skeleton.updateWorldTransform(spine.Physics.pose);
          for (const slot of skeleton.slots) {
            const b = slot.bone;
            if (slot.attachment && b.active && slot.color.a * skeleton.color.a >= 0.05) pose.set(slot, [b.worldX, b.worldY, Math.hypot(b.a, b.c)]);
          }
        }
        return pose;
      };
      texture = PIXI.RenderTexture.create({ width: nx, height: ny, resolution: 1 });
      const matrix = new PIXI.Matrix();
      // 0.8 px less puts the centres of the border samples right on the screen edge.
      const vw = nx * share - 0.8, vh = ny * share - 0.8;
      matrix.scale(vw / screenW, vh / screenH);
      matrix.translate((nx - vw) / 2, (ny - vh) / 2);
      const draw = () => {
        app.renderer.render(sceneContainer, { renderTexture: texture, clear: true, transform: matrix });
        return app.renderer.extract.pixels(texture);
      };
      const pixelsAt = (t) => {
        seek(t).forEach(({ ghost }) => ghost.update(0));
        return draw();
      };
      if (!introFinished) {
        idleShotAt = Infinity;
        onResize();
        const change = (a, b) => pictureChange(a, b, nx, ny, share), centre = (nx * ny + nx) * 2;
        const isBlank = (pixels) => change(pixels, pixels.map((_, i) => pixels[centre + i % 4])) < CUT_CHANGE / 2;
        const swaps = rigs.flatMap(({ clips }) => clips.flatMap(({ start, end }) => [start, end])).filter((t) => t > 0 && t < idleAt);
        // Only the last cut matters, so look backwards; 0.1 s of overlap gives each stretch its speeds.
        for (let to = idleAt; to > 0 && !cut; to -= 3) {
          const from = Math.max(0, to - 3.1), jumps = findPoseJumps(poseAt, from, to, screenW / sceneContainer.scale.y);
          for (const t of [...jumps, ...swaps.filter((s) => s > from && s <= to)].sort((a, b) => b - a)) if ((cut = findPictureCut(pixelsAt, change, isBlank, t) || 0)) break;
        }
        idleShotAt = 0;
        onResize();
      }
      const grid = new Uint8Array(nx * ny).fill(1);
      const sample = (t) => {
        const pixels = pixelsAt(t);
        for (const { ghost } of rigs) for (const slot of ghost.skeleton.slots) if (slot.data.blendMode) slot.color.a = 0;
        const art = draw();
        let opaque = 0;
        for (let p = 0; p < pixels.length; p += 4) {
          // A light effect is opaque even over nothing: where it stays dark, the edge is bare.
          if (art[p + 3] < 245 && Math.max(pixels[p], pixels[p + 1], pixels[p + 2]) < 48) pixels[p + 3] = 0;
          if (pixels[p + 3] >= 245) opaque++;
        }
        // A scene that is still fading in says nothing about its edges.
        if (opaque >= grid.length * share * share * 0.35) for (let p = 0; p < grid.length; p++) if (pixels[p * 4 + 3] < 245) grid[p] = 0;
        return pixels;
      };
      // A quick pan can bare an edge for a few frames only, so look closer where the art's outline moves.
      const refine = (t0, a, t1, b) => {
        let moved = 0;
        for (let i = 3; i < a.length; i += 4) if ((a[i] < 245) !== (b[i] < 245)) moved++;
        if (t1 - t0 < 0.05 || moved < grid.length * 0.02) return;
        const mid = (t0 + t1) / 2, now = sample(mid);
        refine(t0, a, mid, now);
        refine(mid, now, t1, b);
      };
      const scan = (from, to) => {
        const count = clamp(Math.ceil((to - from) / 0.25), 1, 16);
        let last = sample(from);
        for (let k = 1; k <= count; k++) {
          const t = from + (to - from) * k / count, now = sample(t);
          refine(from + (to - from) * (k - 1) / count, last, t, now);
          last = now;
        }
      };
      if (!introFinished) scan(cut, idleAt - 0.002);
      scan(idleAt, idleAt + idle.anim.duration);
      // Clips that play over the idle can move its background too.
      const { clips, randomIdle = [] } = sceneData?.controller || {}, { ghost } = rigs.find((rig) => rig.isMain) || rigs[0];
      for (const { track, animation } of [...idleLayers(), ...randomIdle.map((i) => clips[i]).filter(Boolean)]) {
        const anim = ghost.skeleton.data.findAnimation(animation);
        if (!anim) continue;
        overlay = ghost.state.setAnimation(track, animation, false);
        scan(idleAt, idleAt + anim.duration);
        ghost.state.clearTrack(track);
      }
      const { factor, dx, dy } = findShotCrop(grid, nx, ny, share) || { factor: 1, dx: 0, dy: 0 }, { x, y, scale } = sceneContainer;
      planIdleFrame = { key: framingKey(), w: screenW, sx: scale.x * factor, sy: scale.y * factor,
        x: screenW / 2 + (x - screenW / 2 - dx * screenW) * factor,
        y: screenH / 2 + (y - screenH / 2 - dy * screenH) * factor };
    } catch (err) {
      console.warn("Could not plan the framing:", err);
    } finally {
      visible.forEach((shown, sp) => { sp.visible = shown; });
      for (const { ghost } of rigs) try {
        ghost.parent?.removeChild(ghost);
        ghost.destroy({ children: true });
      } catch (_) {}
      try { texture?.destroy(true); } catch (_) {}
      idleShotAt = cut;
      onResize();
    }
  }

  function applyIdleEdgeSample(pixels, screenW, screenH, nx, ny) {
    // The sample contains a 10% margin outside the viewport. Check only the visible
    // edge, then use the surrounding samples to calculate the smallest
    // uniform zoom/pan that can cover it; do not magnify a complete frame.
    const margin = .80, left = Math.floor(nx * .10), right = Math.ceil(nx * .90) - 1;
    const top = Math.floor(ny * .10), bottom = Math.ceil(ny * .90) - 1;
    let badEdge = 0, filled = 0;
    const grid = new Uint8Array(nx * ny);
    for (let y = 0; y < ny; y++) for (let x = 0; x < nx; x++) {
      const i = y * nx + x, ok = pixels[i * 4 + 3] >= 245;
      grid[i] = ok ? 1 : 0;
      if (x >= left && x <= right && y >= top && y <= bottom) {
        if (ok) filled++;
        else if (x === left || x === right || y === top || y === bottom) badEdge++;
      }
    }
    if (filled < (right-left+1)*(bottom-top+1)*.35 || badEdge < 3) return;
    const coverage={grid,nx,ny,gx0:0,gy0:0,dx:screenW/nx,dy:screenH/ny};
    const r=findOpaqueCoverBounds(coverage,screenW,screenH,{x:0,y:0,width:screenW,height:screenH});
    if (!r || r.width <= 0 || r.height <= 0) return;
    const unmapX = x => screenW/2+(x-screenW/2)/margin;
    const unmapY = y => screenH/2+(y-screenH/2)/margin;
    const minX=unmapX(r.minX),maxX=unmapX(r.maxX),minY=unmapY(r.minY),maxY=unmapY(r.maxY);
    const currentScale=Math.abs(sceneContainer.scale.x);
    const allowed=currentScale>0?Math.max(1,bleedGuardMaxScale/currentScale):1;
    const needed=Math.max(screenW/(maxX-minX),screenH/(maxY-minY));
    const factor=Math.min(1.5,allowed,Math.max(1,needed*1.01));
    const l=screenW/2+(minX-screenW/2)*factor, rgt=screenW/2+(maxX-screenW/2)*factor;
    const t=screenH/2+(minY-screenH/2)*factor, b=screenH/2+(maxY-screenH/2)*factor;
    const loX=screenW-rgt, hiX=-l, loY=screenH-b, hiY=-t;
    const px=loX<=hiX?clamp(0,loX,hiX):(loX+hiX)/2;
    const py=loY<=hiY?clamp(0,loY,hiY):(loY+hiY)/2;
    if (factor<=1.0001 && Math.abs(px)<.01 && Math.abs(py)<.01) return;
    const urgent=badEdge>=Math.max(12,Math.round((nx+ny)*.08));
    if (cameraTransition && !urgent) return;
    setCameraTarget(screenW/2+(sceneContainer.x-screenW/2)*factor+px,
      screenH/2+(sceneContainer.y-screenH/2)*factor+py,
      sceneContainer.scale.x*factor,sceneContainer.scale.y*factor,!urgent,280);
  }

  // The game's camera never leaves the art, so only the wider idle frame is watched.
  function guardLiveFullBleed() {
    if (!app || !sceneContainer || !activeSpines.length || idleShotAt || nativeState.paused || settings.mode === "general") return;
    const now = performance.now();
    if (bleedGuardPending) {
      const p = bleedGuardPending;
      try {
        const result = p.gl.clientWaitSync(p.fence, 0, 0);
        if (result === p.gl.TIMEOUT_EXPIRED) {
          // A fence can remain pending indefinitely after a GPU/driver fault.
          // Do not silently disable edge protection for the rest of the scene.
          if (now - p.startedAt < 2000) return;
          throw new Error("GPU edge readback timed out");
        }
        if (result === p.gl.WAIT_FAILED) throw new Error("GPU fence failed");
        const pixels = new Uint8Array(p.width * p.height * 4);
        p.gl.bindBuffer(p.gl.PIXEL_PACK_BUFFER, p.buffer);
        p.gl.getBufferSubData(p.gl.PIXEL_PACK_BUFFER, 0, pixels);
        p.gl.bindBuffer(p.gl.PIXEL_PACK_BUFFER, null);
        cancelBleedReadback();
        if (p.generation === bleedGuardGeneration) {
          applyIdleEdgeSample(pixels, p.screenW, p.screenH, p.width, p.height);
        }
      } catch (err) {
        try { p.gl.bindBuffer(p.gl.PIXEL_PACK_BUFFER, null); } catch (_) {}
        cancelBleedReadback();
        bleedGuardAsyncFailed = true;
        // Retry on the next tick using the synchronous compatibility path.
        bleedGuardLastMs = -Infinity;
        console.warn("Asynchronous edge check unavailable; using compatibility mode:", err);
      }
      return;
    }
    if (now - bleedGuardLastMs < 1200) return;
    bleedGuardLastMs = now;
    const screenW = Math.max(app.screen.width, 1), screenH = Math.max(app.screen.height, 1);
    const nx = 160, ny = 90;
    try {
      if (!bleedGuardTexture) bleedGuardTexture = PIXI.RenderTexture.create({ width: nx, height: ny, resolution: 1 });
      const matrix = new PIXI.Matrix();
      // Sample some surrounding artwork, so small corrections can preserve the full scene.
      const margin = 0.80;
      matrix.scale(nx * margin / screenW, ny * margin / screenH);
      matrix.translate(nx * (1-margin) / 2, ny * (1-margin) / 2);
      app.renderer.render(sceneContainer, { renderTexture: bleedGuardTexture, clear: true, transform: matrix });
      const gl = app.renderer.gl;
      if (!bleedGuardAsyncFailed && gl && typeof gl.fenceSync === "function" && typeof gl.getBufferSubData === "function" && gl.PIXEL_PACK_BUFFER) {
        let buffer = null, fence = null;
        try {
          buffer = gl.createBuffer();
          if (!buffer) throw new Error("Cannot allocate pixel buffer");
          app.renderer.renderTexture.bind(bleedGuardTexture);
          gl.bindBuffer(gl.PIXEL_PACK_BUFFER, buffer);
          gl.bufferData(gl.PIXEL_PACK_BUFFER, nx * ny * 4, gl.STREAM_READ);
          gl.readPixels(0, 0, nx, ny, gl.RGBA, gl.UNSIGNED_BYTE, 0);
          fence = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
          if (!fence) throw new Error("Cannot create GPU fence");
          gl.flush();
          bleedGuardPending = { gl, buffer, fence, width: nx, height: ny, screenW, screenH, generation: bleedGuardGeneration, startedAt: now };
        } catch (err) {
          if (fence) gl.deleteSync(fence);
          if (buffer) gl.deleteBuffer(buffer);
          bleedGuardAsyncFailed = true;
          console.warn("Asynchronous edge check unavailable; using compatibility mode:", err);
          bleedGuardLastMs = -Infinity;
        } finally {
          gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
          app.renderer.renderTexture.bind(null);
        }
      } else {
        applyIdleEdgeSample(app.renderer.extract.pixels(bleedGuardTexture), screenW, screenH, nx, ny);
      }
    } catch (err) {
      console.warn("Live edge guard unavailable:", err);
      bleedGuardLastMs = now + 10000;
    }
  }

  // ---------------------------------------------------------------------------
  // 7. Gallery, Variant Picker & Mode Hub UI
  // ---------------------------------------------------------------------------
  function buildGroupedStudents() {
    const map = new Map();
    for (const s of students) {
      const b = s.base || s.id;
      if (!map.has(b)) map.set(b, []);
      map.get(b).push(s);
    }
    const groups = [];
    for (const [baseId, variants] of map.entries()) {
      const def = variants.find((v) => v.id === baseId) || variants[0];
      const match = def.name.match(/^(.*?)\s*\((.*?)\)$/);
      const baseName = match ? match[1] : def.name;
      groups.push({
        baseId,
        baseName,
        school: def.school,
        schoolName: def.schoolName || def.school,
        club: def.club || "",
        cv: def.cv || "",
        defaultVariant: def,
        variants,
        hasAlts: variants.length > 1,
      });
    }
    groups.sort((a, b) => a.baseName.localeCompare(b.baseName));
    groupedStudents = groups;
    const badge = $("gallery-count-badge");
    if (badge) badge.textContent = String(students.length);

    // Hide empty school filter pills automatically (e.g. in 5-theme Tester Edition)
    const sf = $("school-filters");
    if (sf) {
      const MAIN_SCHOOLS = new Set([
        "Abydos", "Gehenna", "Trinity", "Millennium",
        "Hyakkiyako", "RedWinter", "Shanhaijing", "SRT", "Arius", "Valkyrie",
      ]);
      const presentSchools = new Set(groups.map((g) => g.school));
      const hasOther = groups.some((g) => !MAIN_SCHOOLS.has(g.school));
      sf.querySelectorAll(".filter-pill").forEach((btn) => {
        const sc = btn.dataset.school;
        if (sc === "ALL") btn.classList.remove("hidden");
        else if (sc === "OTHER") btn.classList.toggle("hidden", !hasOther);
        else btn.classList.toggle("hidden", !presentSchools.has(sc));
      });
    }
  }

  function isGroupCached(group) {
    return group.variants.some((v) => nativeState.cachedStudents.includes(v.id));
  }

  function isGroupFav(group) {
    return group.variants.some((v) => settings.favorites.includes(v.id));
  }

  function toggleFavorite(studentId) {
    const idx = settings.favorites.indexOf(studentId);
    if (idx >= 0) settings.favorites.splice(idx, 1);
    else settings.favorites.push(studentId);
    saveSettings();
    renderQuickPicks();
    renderGallery();
  }

  function createPortraitCard(group, compact = false) {
    const activeVariant = group.variants.find((v) => v.id === settings.studentId && settings.mode === "live2d");
    const displayVariant = activeVariant || group.defaultVariant;
    const cached = isGroupCached(group);
    const fav = isGroupFav(group);

    const card = document.createElement("div");
    card.className = `char-card ${activeVariant ? "active" : ""}`;
    card.title = `${group.baseName} (${group.schoolName})`;
    card.tabIndex = 0;
    card.setAttribute("role", "button");
    card.setAttribute("aria-label", card.title);
    card.addEventListener("keydown", (e) => {
      if (e.target === card && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); card.click(); }
    });

    const img = document.createElement("img");
    img.loading = "lazy";
    img.alt = group.baseName;
    img.src = `cdn/icon-collection/${displayVariant.sid}`;
    img.onerror = () => {
      img.onerror = null;
      img.src = `cdn/icon-avatar/${displayVariant.sid}`;
    };

    const scrim = document.createElement("div");
    scrim.className = "char-scrim";

    const badgesTop = document.createElement("div");
    badgesTop.className = "char-badges-top";

    if (group.hasAlts) {
      const layerBadge = document.createElement("span");
      layerBadge.className = "badge-circle badge-layers";
      layerBadge.innerHTML = `<svg viewBox="0 0 24 24" width="13" height="13" fill="currentColor"><path d="M12 2L2 7l10 5 10-5-10-5zm0 8.5l-8.5-4.25L2 7l10 5 10-5-1.5-.75L12 10.5zm0 4.5l-8.5-4.25L2 11.5l10 5 10-5-1.5-.75L12 15z"/></svg><span>${group.variants.length}</span>`;
      badgesTop.appendChild(layerBadge);
    } else {
      badgesTop.appendChild(document.createElement("span"));
    }

    const statusBadge = document.createElement("span");
    statusBadge.className = `badge-circle ${cached ? "badge-cached" : "badge-cloud"}`;
    statusBadge.title = cached ? t("cachedLabel") : t("cloudLabel");
    statusBadge.innerHTML = cached
      ? `<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"/></svg>`
      : `<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M18 10h-1.26A8 8 0 1 0 9 20h9a5 5 0 0 0 0-10z"/><polyline points="8 13 12 17 16 13"/><line x1="12" y1="9" x2="12" y2="17"/></svg>`;
    badgesTop.appendChild(statusBadge);

    if (!compact) {
      const favBtn = document.createElement("button");
      favBtn.type = "button";
      favBtn.className = `char-fav-btn ${fav ? "is-fav" : ""} ${group.hasAlts ? "shifted" : ""}`;
      favBtn.textContent = "★";
      favBtn.setAttribute("aria-label", `${fav ? "Hapus favorit" : "Tambah favorit"}: ${group.baseName}`);
      favBtn.addEventListener("click", (e) => {
        e.stopPropagation();
        toggleFavorite(displayVariant.id);
      });
      card.appendChild(favBtn);
    }

    const footer = document.createElement("div");
    footer.className = "char-footer";
    footer.innerHTML = `
      <div class="char-name">${group.baseName}</div>
      <div class="char-school">${activeVariant && activeVariant.name !== group.baseName ? `${group.schoolName} · ${activeVariant.name}` : group.schoolName}</div>
    `;

    if (!compact && settings.gallerySort === "birthday" && birthdayOf(group.defaultVariant)) {
      const date = new Date(`2024-${birthdayOf(group.defaultVariant)}T00:00`).toLocaleDateString(LOCALES[settings.lang] || "id-ID", { day: "numeric", month: "long" });
      footer.querySelector(".char-school").textContent = `${date} · ${getDict().bdayIn(AzureCompanion.daysUntil(birthdayOf(group.defaultVariant), new Date()))}`;
    }
    card.append(img, scrim, badgesTop, footer);
    const bytes = !compact && filterCachedOnly ? group.variants.reduce((n, v) => n + (v.id === "nonomi" ? 0 : cacheSizes[v.id] || 0), 0) : 0;
    if (bytes) {
      const del = document.createElement("button");
      del.type = "button";
      del.className = "char-delete";
      del.textContent = getDict().deleteCache((bytes / 1048576).toFixed(0));
      del.addEventListener("click", (e) => { e.stopPropagation(); deleteOffline(group); });
      card.append(del);
    }

    card.addEventListener("click", () => {
      if (group.hasAlts) {
        openVariantModal(group);
      } else {
        closeHub();
        loadStudentLobby(group.defaultVariant.id);
      }
    });

    return card;
  }

  function renderQuickPicks() {
    const grid = $("quick-picks-grid");
    if (!grid) return;
    grid.innerHTML = "";
    const picked = [];
    const seen = new Set();

    // Put active + favorites + cached + popular picks
    const priorityIds = [
      settings.studentId,
      ...settings.favorites,
      ...(nativeState.cachedStudents || []),
      ...QUICK_IDS,
    ];

    for (const id of priorityIds) {
      const st = studentsById.get(id);
      if (!st) continue;
      const g = groupedStudents.find((x) => x.baseId === st.base);
      if (g && !seen.has(g.baseId)) {
        seen.add(g.baseId);
        picked.push(g);
      }
      if (picked.length >= 12) break;
    }

    picked.forEach((g) => grid.appendChild(createPortraitCard(g, true)));
  }

  function renderGallery() {
    const grid = $("gallery-grid");
    if (!grid) return;
    grid.innerHTML = "";

    const MAIN_SCHOOLS = new Set([
      "Abydos", "Gehenna", "Trinity", "Millennium",
      "Hyakkiyako", "RedWinter", "Shanhaijing", "SRT", "Arius", "Valkyrie",
    ]);

    const q = gallerySearch.trim().toLowerCase();
    const filtered = groupedStudents.filter((g) => {
      if (gallerySchool !== "ALL") {
        if (gallerySchool === "OTHER") {
          if (MAIN_SCHOOLS.has(g.school)) return false;
        } else if (g.school !== gallerySchool) {
          return false;
        }
      }
      if (filterFavOnly && !isGroupFav(g)) return false;
      if (filterCachedOnly && !isGroupCached(g)) return false;
      if (q) {
        const hay = `${g.baseName} ${g.schoolName} ${g.club} ${g.cv} ${g.variants.map((v) => v.name).join(" ")}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    const resultLabel = $("gallery-results-label");
    if (resultLabel) resultLabel.textContent = getDict().archiveResults(filtered.length, groupedStudents.length);
    if (filtered.length === 0) {
      const empty = document.createElement("div");
      empty.style.cssText = "grid-column: 1 / -1; text-align:center; padding: 48px 16px; color: var(--text-dim);";
      empty.textContent = t("emptyGallery");
      grid.appendChild(empty);
      return;
    }

    const now = new Date(), born = (g) => AzureCompanion.daysUntil(birthdayOf(g.defaultVariant), now), released = (g) => Math.max(...g.variants.map((v) => v.rel ?? 1e6));
    if (settings.gallerySort === "birthday") filtered.sort((a, b) => born(a) - born(b));
    if (settings.gallerySort === "newest") filtered.sort((a, b) => released(b) - released(a));
    const frag = document.createDocumentFragment();
    filtered.forEach((g) => frag.appendChild(createPortraitCard(g, false)));
    grid.appendChild(frag);
  }

  function openVariantModal(group) {
    $("variant-title").textContent = group.baseName;
    $("variant-meta").textContent = [group.schoolName, group.club, group.cv ? `CV: ${group.cv}` : ""].filter(Boolean).join(" • ");
    const list = $("variant-list");
    list.innerHTML = "";

    group.variants.forEach((v) => {
      const isCurrent = settings.mode === "live2d" && v.id === settings.studentId;
      const isCached = nativeState.cachedStudents.includes(v.id);
      const match = v.name.match(/^(.*?)\s*\((.*?)\)$/);
      const variantLabel = match ? match[2] : "Original / Default";

      const item = document.createElement("div");
      item.className = `variant-item ${isCurrent ? "active" : ""}`;
      item.innerHTML = `
        <div class="variant-thumb">
          <img src="/cdn/icon-collection/${v.sid}" alt="${v.name}" onerror="this.src='/cdn/icon-avatar/${v.sid}'">
          <div class="char-badges-top">
            <span></span>
            <span class="badge-circle ${isCached ? "badge-cached" : "badge-cloud"}">${isCached ? "✓" : "↓"}</span>
          </div>
        </div>
        <div class="variant-info">
          <div class="variant-name">${variantLabel}</div>
          <div class="variant-sub">${v.bgm || "Memorial Lobby"}</div>
          <div class="variant-actions">
            <button type="button" class="variant-btn">${t("useBtn")}</button>
            <button type="button" class="variant-dl-btn" title="Download Offline">${isCached ? "✓" : "↓"}</button>
          </div>
        </div>
      `;

      item.querySelector(".variant-btn").addEventListener("click", (e) => {
        e.stopPropagation();
        $("variant-modal").classList.add("hidden");
        closeHub();
        loadStudentLobby(v.id);
      });

      item.querySelector(".variant-dl-btn").addEventListener("click", async (e) => {
        e.stopPropagation();
        const btn = e.currentTarget;
        btn.textContent = "…";
        try {
          await downloadStudent(v.id, (p) => { btn.textContent = `${p}%`; });
          await refreshCacheStats();
          openVariantModal(group);
          renderGallery();
        } catch (_) {
          btn.textContent = "!";
        }
      });

      item.addEventListener("click", () => {
        $("variant-modal").classList.add("hidden");
        closeHub();
        loadStudentLobby(v.id);
      });

      list.appendChild(item);
    });

    $("variant-modal").classList.remove("hidden");
  }

  function openHub(tab = "modes") {
    $("settings-drawer").classList.add("hidden");
    $("hub-modal").classList.remove("hidden");
    syncOverlayState();
    switchHubTab(tab);
  }

  function closeHub() {
    $("hub-modal").classList.add("hidden");
    $("variant-modal").classList.add("hidden");
    syncOverlayState();
  }

  function switchHubTab(tab) {
    const isGallery = tab === "gallery";
    $("tab-modes-btn").classList.toggle("active", !isGallery);
    $("tab-gallery-btn").classList.toggle("active", isGallery);
    $("view-modes").classList.toggle("hidden", isGallery);
    $("view-gallery").classList.toggle("hidden", !isGallery);
    if (isGallery) renderGallery();
    else renderQuickPicks();
  }

  // ---------------------------------------------------------------------------
  // 7b. Camera per character, automatic changes, lobby music
  // ---------------------------------------------------------------------------
  const cameraInUse = () => Object.fromEntries(Object.keys(NEUTRAL_CAMERA).map((k) => [k, settings[k]]));
  const cameraKey = () => (settings.mode === "local_spine" ? "local" : settings.studentId);

  function useCameraOf(key) {
    Object.assign(settings, NEUTRAL_CAMERA, settings.cameraDefault, settings.cameras[key]);
    settings.cameraZoom = clamp(Number(settings.cameraZoom) || 100, 100, 200);
  }
  function keepCamera() {
    if (settings.mode !== "general") settings.cameras = { ...settings.cameras, [cameraKey()]: cameraInUse() };
  }
  // A further monitor may show its own character.
  function useScreenStudent() {
    const own = SCREEN && settings.mode === "live2d" && studentsById.get(settings.screenStudents?.[SCREEN]);
    if (own) settings.studentId = own.id;
    if (own || SCREEN) useCameraOf(cameraKey());
  }

  let autoBag = [], autoAt = Infinity;
  function restartAutoTimer() {
    autoAt = Date.now() + Math.max(1, Number(settings.autoMinutes) || 30) * 60000;
  }
  // The four parts of the day in the order of autoSlots; each student's lobby has at most one of these moods.
  const MOODS = ["morning", "noon", "evening", "night"];
  function studentForSlot(slot) {
    if (studentsById.has(slot.id)) return slot.id;
    const mood = MOODS[slot.index], fits = (id) => studentsById.get(id)?.mood === mood, reachable = navigator.onLine ? students.map((s) => s.id) : nativeState.cachedStudents;
    const next = AzureCompanion.pickForDay(autoPool().filter(fits), reachable.filter(fits), settings.studentId, settings.moodTurns[mood]);
    if (next.id) settings.moodTurns = { ...settings.moodTurns, [mood]: next.memory };
    return next.id;
  }
  function autoPool() {
    const lists = { favorites: settings.favorites, cached: nativeState.cachedStudents, all: students.map((s) => s.id) };
    return (lists[settings.autoPool] || lists.favorites).map((id) => studentsById.get(id)?.id).filter(Boolean);
  }
  function showNextStudent() {
    let next = AzureCompanion.pickNext(autoPool(), settings.studentId, autoBag);
    if (!next.id) next = AzureCompanion.pickNext(nativeState.cachedStudents.filter((id) => studentsById.has(id)), settings.studentId, []);
    autoBag = next.bag;
    if (next.id) loadStudentLobby(next.id, true);
  }
  // Only the control page decides; the wallpapers follow its settings. Nothing is loaded behind a full-screen game.
  function advanceAutoChange() {
    if (APP_ROLE !== "control" || nativeState.platform === "android" || settings.mode !== "live2d" || nativeState.wallPaused || nativeState.paused) return;
    const born = settings.birthdays ? birthdayStudents() : [];
    if (born.length && settings.birthdayDone !== todayKey()) {
      settings.birthdayDone = todayKey();
      const guest = born.find((s) => settings.favorites.includes(s.id)) || born.find((s) => nativeState.cachedStudents.includes(s.id)) || born[0];
      if (guest.id !== settings.studentId) { loadStudentLobby(guest.id, true); return; }
    }
    if (settings.autoChange !== "off" && born.some((s) => s.id === settings.studentId)) return;
    if (settings.autoChange === "timer") {
      if (Date.now() >= autoAt) { restartAutoTimer(); showNextStudent(); }
      return;
    }
    const slot = settings.autoChange === "daily" ? AzureCompanion.currentSlot(settings.autoSlots, new Date()) : null;
    if (!slot || slot.key === settings.autoDone) return;
    settings.autoDone = slot.key;
    const next = studentForSlot(slot);
    if (next && next !== settings.studentId) loadStudentLobby(next, true);
    else saveSettings();
  }

  const birthdayStudents = () => students.filter((s) => AzureCompanion.isDay(birthdayOf(s), new Date()));

  // Students released after this version of the app, from the same public data it was built with.
  function mergeExtraStudents() {
    const have = new Set(students.map((s) => s.id)), extra = (settings.extraStudents || []).filter((s) => s?.id && s.sid && s.name && Array.isArray(s.voices) && !have.has(s.id));
    if (!extra.length) return;
    students = [...students, ...extra].sort((a, b) => a.name.localeCompare(b.name));
    for (const s of extra) studentsById.set(s.id, s);
    buildGroupedStudents();
  }
  async function findNewStudents() {
    if (APP_ROLE !== "control" || nativeState.platform === "android" || nativeState.testerMode) return;
    try {
      const upstream = await apiGet("/api/schale/en/students");
      if (!AzureCompanion.newStudents(students, upstream, {}).length) return;
      const [voices, names] = await Promise.all([apiGet("/api/schale/en/voice"), apiGet("/api/schale/en/localization")]), found = [];
      for (const s of AzureCompanion.newStudents(students, upstream, voices, names)) if ((await apiGet(`/api/has-lobby/${s.id}`)).ok) found.push(s);
      if (!found.length) return;
      settings.extraStudents = [...(settings.extraStudents || []), ...found];
      mergeExtraStudents();
      saveSettings();
      renderQuickPicks();
      if (!$("view-gallery").classList.contains("hidden")) renderGallery();
      showToast(getDict().newArrivals(found.map((s) => s.name).join(", ")), 9000);
    } catch (_) {}
  }

  let toastTimer = 0;
  function showToast(text, ms = 4000, festive = false) {
    const el = $("toast");
    el.textContent = text;
    el.className = festive ? "festive" : "";
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.add("hidden"), ms);
  }

  // The scene alone, without buttons, subtitles or clock.
  async function savePicture() {
    try {
      const media = settings.mode === "general" ? [$("general-video"), $("general-image")].find((e) => !e.classList.contains("hidden")) : null;
      let canvas = app.view;
      if (media) {
        canvas = document.createElement("canvas");
        canvas.width = media.videoWidth || media.naturalWidth;
        canvas.height = media.videoHeight || media.naturalHeight;
        canvas.getContext("2d").drawImage(media, 0, 0);
      } else app.render(); // the picture must be read in the same task that drew it
      const png = await new Promise((resolve) => canvas.toBlob(resolve, "image/png"));
      const name = media ? "Azure Live2D" : studentsById.get(settings.studentId)?.name || "Azure Live2D";
      const res = await fetch(`/api/save-picture?name=${encodeURIComponent(name)}`, { method: "POST", body: png });
      showToast(t(res.ok ? "pictureSaved" : "pictureFailed"));
    } catch (_) { showToast(t("pictureFailed")); }
  }

  let clockTimer = 0;
  function updateClock() {
    clearTimeout(clockTimer);
    const el = $("desk-clock"), on = settings.clock !== "off";
    el.className = on ? `at-${settings.clock}` : "hidden";
    if (!on) return;
    const now = new Date(), lang = LOCALES[settings.lang] || "id-ID";
    $("clock-time").textContent = now.toLocaleTimeString(lang, { hour: "2-digit", minute: "2-digit" });
    $("clock-date").textContent = now.toLocaleDateString(lang, { weekday: "long", day: "numeric", month: "long" });
    clockTimer = setTimeout(updateClock, 60050 - (now.getSeconds() * 1000 + now.getMilliseconds()));
  }

  // The control window rings; the page that speaks shows the text and lets the character say hello.
  let lastRing = Date.now(), alarmCtx = null;
  function chime() {
    try {
      alarmCtx ||= new AudioContext();
      alarmCtx.resume().catch(() => {});
      const loud = 0.25 * clamp(settings.volume / 100, 0.3, 1);
      for (let i = 0; i < 9; i++) {
        const at = alarmCtx.currentTime + 0.1 + Math.floor(i / 3) * 1.1 + (i % 3) * 0.22, osc = alarmCtx.createOscillator(), gain = alarmCtx.createGain();
        osc.frequency.value = [784, 988, 1319][i % 3];
        gain.gain.setValueAtTime(0, at);
        gain.gain.linearRampToValueAtTime(loud, at + 0.02);
        gain.gain.exponentialRampToValueAtTime(0.001, at + 0.5);
        osc.connect(gain).connect(alarmCtx.destination);
        osc.start(at);
        osc.stop(at + 0.55);
      }
    } catch (_) {}
  }
  function announce(text) {
    if (!speaks() || nativeState.paused) return;
    showToast(`⏰ ${text}`, 20000, true);
    setTimeout(() => {
      const student = studentsById.get(settings.studentId);
      if (settings.mode !== "live2d" || !student) return;
      const hello = AzureCompanion.greeting(student.voices, { ...greetingContext(student), met: true });
      if (!hello) return;
      voiceNote = { text, clips: hello.parts.map((p) => p.c) };
      playStudentVoice("enter", { parts: hello.parts });
    }, 3400);
  }
  function ring(title, text) {
    lastRing = Date.now();
    settings.ring = { at: lastRing, text };
    saveSettings();
    apiPost("/api/notify", { title, text }).catch(() => {});
    chime();
    announce(text);
  }
  function checkAlarms() {
    const now = new Date();
    if (settings.timerEnd && now >= settings.timerEnd) { settings.timerEnd = 0; ring(t("timerTitle"), t("timerText")); }
    if (settings.alarmOn && AzureCompanion.alarmDue(settings.alarmAt, now, settings.alarmDone)) {
      settings.alarmDone = AzureCompanion.alarmKey(settings.alarmAt, now);
      ring(t("alarmTitle"), getDict().alarmText(settings.alarmAt));
    }
    renderTimer();
  }
  function renderTimer() {
    const left = settings.timerEnd - Date.now();
    $("timer-left").textContent = left > 0 ? getDict().timerLeft(Math.ceil(left / 60000)) : "";
    $("timer-stop-btn").classList.toggle("hidden", !(left > 0));
  }

  // A Windows virtual desktop with its own character. The others share the one that was on before.
  function showDesktop({ index, count }) {
    const { index: was } = nativeState.desktop;
    nativeState.desktop = { index, count };
    renderAutoRows();
    if (index === was || settings.mode !== "live2d") return;
    if (!settings.desktopStudents[was]) settings.desktopMain = settings.studentId;
    const next = studentsById.get(settings.desktopStudents[index] || settings.desktopMain)?.id;
    if (next && next !== settings.studentId) loadStudentLobby(next, true);
    else saveSettings();
  }

  // Keeps the downloads under the chosen size, a while after a character was shown and its files have arrived.
  let trimTimer = 0;
  function noteUse(id) {
    if (APP_ROLE !== "control" || nativeState.platform === "android") return;
    let used = {};
    try { used = JSON.parse(localStorage.getItem("az_used")) || {}; } catch (_) {}
    try { localStorage.setItem("az_used", JSON.stringify({ ...used, [id]: Date.now() })); } catch (_) {}
    clearTimeout(trimTimer);
    trimTimer = setTimeout(trimCache, 45000);
  }
  async function trimCache() {
    if (!settings.cacheLimitGB || downloadingAll) return;
    const keep = [settings.studentId, settings.desktopMain, ...settings.favorites, ...settings.autoSlots.map((s) => s.id), ...Object.values(settings.screenStudents), ...Object.values(settings.desktopStudents)].filter(Boolean);
    let lastUsed = {};
    try { lastUsed = JSON.parse(localStorage.getItem("az_used")) || {}; } catch (_) {}
    try {
      await apiPost("/api/trim-cache", { limitMB: Math.round(settings.cacheLimitGB * 1024), keep, lastUsed });
      await refreshCacheStats();
    } catch (_) {}
  }

  // Every line of the character on screen, whole topics at a time.
  const lineKind = (g) => (/^RelationshipUp/.test(g) ? "bond" : /BDay|Halloween|Xmas|NewYear/.test(g) ? "day" : /^CharacterGet/.test(g) ? "first" : /^UILobbyEnter/.test(g) ? "hello" : "talk");
  function renderLines() {
    const student = studentsById.get(settings.studentId), d = getDict(), want = $("lines-search").value.trim().toLowerCase();
    if (!student) return;
    $("lines-title").textContent = d.linesTitle(student.name);
    const rows = AzureCompanion.topicsOf(student.voices, "").map((parts) => {
      const text = parts.map(getVoiceSubtitle).filter(Boolean).join(" ");
      if (want && !text.toLowerCase().includes(want)) return null;
      const row = document.createElement("li"), tag = document.createElement("span"), line = document.createElement("span"), play = document.createElement("button");
      tag.className = "line-kind";
      tag.textContent = d.lineKinds[lineKind(parts[0].g)];
      line.textContent = text;
      play.type = "button";
      play.className = "mini-btn";
      play.textContent = "▶";
      play.disabled = !settings.voiceEnabled;
      play.setAttribute("aria-label", `${d.linesPlay}: ${text.slice(0, 80)}`);
      play.addEventListener("click", () => playStudentVoice("talk", { parts, withTalkBody: true }));
      row.append(tag, line, play);
      return row;
    }).filter(Boolean);
    if (!rows.length) { const none = document.createElement("li"); none.textContent = d.linesEmpty; rows.push(none); }
    $("lines-list").replaceChildren(...rows);
  }

  // Once after an update: what it brought.
  function showNews() {
    $("news-title").textContent = getDict().newsTitle(nativeState.version);
    $("news-list").replaceChildren(...getDict().news.map((text) => { const li = document.createElement("li"); li.textContent = text; return li; }));
    $("news-dialog").showModal();
  }

  // Everything a character needs offline, through the same addresses the scene uses, so the server keeps each file.
  async function downloadStudent(id, show) {
    const base = `cdn/lobby/${encodeURIComponent(id)}`, get = async (file) => { const res = await fetch(`${base}/${file}`); if (!res.ok) throw new Error(`HTTP ${res.status}`); return res; };
    const lobby = (await (await get("manifest.json")).json()).lobbies[0], files = lobby.skeletons.flatMap((s) => [s.skel, s.atlas, ...(s.textures || [])]);
    const clips = (studentsById.get(id)?.voices || []).map((v) => `cdn/voice/${v.c}`), total = files.length + clips.length / 8;
    let done = 0;
    const stop = watchDownload(id, total, () => done, show);
    try {
      for (const file of files) { await (await get(file)).arrayBuffer(); done++; show(Math.round((100 * done) / total)); }
      // Missing voices do not spoil the download: they are fetched when they are needed.
      const next = clips.values();
      await Promise.all([1, 2, 3, 4].map(async () => { for (const url of next) { await fetch(url).then((r) => r.arrayBuffer()).catch(() => {}); done += 1 / 8; show(Math.min(99, Math.round((100 * done) / total))); } }));
      if (typeof lobby.scene?.effects === "string") { // an extra: offline works without it
        const fx = await get(lobby.scene.effects).then((r) => r.json()).catch(() => null);
        for (const file of new Set((fx?.materials || []).flatMap((m) => Object.values(m.textures).map((x) => x.texture)))) await get(file).catch(() => {});
      }
    } finally { stop(); }
    if (!nativeState.cachedStudents.includes(id)) nativeState.cachedStudents.push(id);
  }
  let downloadingAll = false;
  async function downloadFavorites() {
    if (downloadingAll) return;
    const want = settings.favorites.filter((id) => studentsById.has(id) && !nativeState.cachedStudents.includes(id)), label = $("download-favs-label");
    if (!want.length) { showToast(t("downloadNone")); return; }
    downloadingAll = true;
    let bad = 0;
    for (const [i, id] of want.entries()) {
      try { await downloadStudent(id, (p) => { label.textContent = getDict().downloadAll(i + 1, want.length, studentsById.get(id).name, p); }); } catch (_) { bad++; }
    }
    downloadingAll = false;
    label.textContent = t("btnDownloadFavs");
    showToast(getDict().downloadDone(want.length - bad, bad), 6000);
    await refreshCacheStats();
    renderGallery();
  }
  let cacheSizes = {};
  async function deleteOffline(group) {
    if (!confirm(getDict().confirmDelete(group.baseName))) return;
    for (const v of group.variants) if (v.id !== "nonomi" && cacheSizes[v.id]) await apiPost("/api/delete-cache", { studentId: v.id }).catch(() => {});
    nativeState.cachedStudents = ["nonomi"]; // the list from the disk replaces this
    await refreshCacheStats();
    await showCacheSizes();
  }
  async function showCacheSizes() {
    try { cacheSizes = await apiGet("/api/cache-list"); } catch (_) { cacheSizes = {}; }
    renderGallery();
  }

  const music = new Audio();
  music.loop = true;
  music.volume = 0;
  const musicTrack = () => AzureCompanion.matchTrack(nativeState.musicFiles || [], studentsById.get(settings.studentId)?.bgm);
  // One page plays at a time: the main wallpaper, or the control window while there is no wallpaper.
  function updateMusic() {
    const mine = APP_ROLE === "wallpaper" ? SCREEN === 0 : !nativeState.wallpaperMode, file = settings.musicEnabled && settings.mode !== "general" && mine ? musicTrack() : null;
    renderMusicStatus();
    if (!file || nativeState.paused) { music.pause(); return; }
    const url = `/local/music/${encodeURIComponent(file)}`;
    if (music.getAttribute("src") !== url) { music.setAttribute("src", url); music.volume = 0; }
    music.play().catch(() => {});
  }
  // Fades in, and steps back while a character is speaking.
  function levelMusic(deltaMs) {
    if (music.paused) return;
    const want = clamp(settings.musicVolume / 100, 0, 1) * (isVoiceCurrentlyPlaying() ? 0.3 : 1);
    music.volume = clamp(music.volume + clamp(want - music.volume, -deltaMs / 400, deltaMs / 1500), 0, 1);
  }
  function renderMusicStatus() {
    const el = $("music-status"), files = nativeState.musicFiles;
    if (el) el.textContent = !files ? t("musicNone") : files.length ? getDict().musicNow(musicTrack(), studentsById.get(settings.studentId)?.bgm) : t("musicEmpty");
  }

  const shownStudent = () => (settings.mode === "live2d" ? studentsById.get(settings.studentId) : null);
  function pickRow(label, name, onUse, onClear) {
    const row = document.createElement("div"), text = document.createElement("span"), use = document.createElement("button"), clear = document.createElement("button");
    row.className = "pick-row";
    text.className = "pick-name";
    text.textContent = name;
    use.type = clear.type = "button";
    use.className = clear.className = "mini-btn";
    use.textContent = t("btnUseShown");
    use.disabled = !shownStudent();
    use.addEventListener("click", onUse);
    clear.textContent = "×";
    clear.setAttribute("aria-label", `${{ id: "Kosongkan", ja: "解除" }[settings.lang] || "Clear"}: ${typeof label === "string" ? label : label.getAttribute("aria-label")}`);
    clear.addEventListener("click", onClear);
    row.append(label, text, use, clear);
    return row;
  }
  function renderAutoRows() {
    $("auto-timer-block").classList.toggle("hidden", settings.autoChange !== "timer");
    $("auto-daily-block").classList.toggle("hidden", settings.autoChange !== "daily");
    $("auto-pool-block").classList.toggle("hidden", settings.autoChange === "off");
    const change = (index, part) => {
      settings.autoSlots = settings.autoSlots.map((s, i) => (i === index ? { ...s, ...part } : s));
      settings.autoDone = AzureCompanion.currentSlot(settings.autoSlots, new Date())?.key || "";
      renderAutoRows();
      saveSettings();
    };
    $("auto-slots").replaceChildren(...settings.autoSlots.map((slot, i) => {
      const label = document.createElement("label"), time = document.createElement("input"), name = getDict().slotNames[i];
      label.className = "pick-label";
      label.setAttribute("aria-label", name);
      time.type = "time";
      time.value = slot.at;
      time.addEventListener("change", () => (AzureCompanion.minutes(time.value) === null ? renderAutoRows() : change(i, { at: time.value })));
      label.append(name, time);
      return pickRow(label, studentsById.get(slot.id)?.name || getDict().moodNames[MOODS[i]], () => change(i, { id: settings.studentId }), () => change(i, { id: "" }));
    }));
    const all = (id) => () => { settings.autoSlots = settings.autoSlots.map((s) => ({ ...s, id })); change(-1); if (!id) { settings.autoDone = ""; advanceAutoChange(); } };
    const allDay = $("btn-auto-all-day"), allMood = $("btn-auto-all-mood"), shown = studentsById.get(settings.studentId);
    allDay.textContent = getDict().autoAllDay(shown?.name || "—");
    allDay.disabled = !shown || settings.autoSlots.every((s) => s.id === shown.id);
    allDay.onclick = all(settings.studentId);
    allMood.disabled = settings.autoSlots.every((s) => !studentsById.has(s.id));
    allMood.onclick = all("");
    const many = nativeState.monitorCount > 1;
    $("row-monitors").classList.toggle("hidden", !many);
    $("screen-students").replaceChildren(...(many && settings.monitors === "all" ? Array.from({ length: nativeState.monitorCount - 1 }, (_, k) => {
      const n = k + 1, set = (id) => { settings.screenStudents = { ...settings.screenStudents, [n]: id }; renderAutoRows(); saveSettings(); };
      return pickRow(getDict().monitorName(n + 1), studentsById.get(settings.screenStudents[n])?.name || t("monitorSame"), () => set(settings.studentId), () => set(""));
    }) : []));
    const desktops = nativeState.desktop.count;
    $("row-desktops").classList.toggle("hidden", desktops < 2);
    $("desktop-students").replaceChildren(...Array.from({ length: desktops > 1 ? desktops : 0 }, (_, i) => {
      const set = (id) => { settings.desktopStudents = { ...settings.desktopStudents, [i]: id }; renderAutoRows(); saveSettings(); };
      return pickRow(getDict().desktopName(i + 1), studentsById.get(settings.desktopStudents[i])?.name || t("desktopSame"), () => set(settings.studentId), () => set(""));
    }));
    $("hotkey-keys").replaceChildren(...Object.entries(HOTKEYS).map(([action, key]) => {
      const label = document.createElement("label"), box = document.createElement("input");
      label.className = "key-row";
      box.maxLength = 1;
      box.value = settings.hotkeyKeys[action] ?? key;
      box.addEventListener("focus", () => box.select());
      box.addEventListener("change", () => {
        const next = /^[a-z0-9]$/i.test(box.value) ? box.value.toUpperCase() : "";
        settings.hotkeyKeys = { ...settings.hotkeyKeys, [action]: next };
        box.value = next;
        saveSettings();
      });
      label.append(getDict().hotkeyActions[action], box);
      return label;
    }));
    $("hotkey-busy").textContent = settings.hotkeys && nativeState.hotkeysBusy ? getDict().hotkeyBusy(nativeState.hotkeysBusy) : "";
  }

  // ---------------------------------------------------------------------------
  // 8. Settings Drawer Bindings
  // ---------------------------------------------------------------------------
  function syncSettingsInputs() {
    $("range-zoom").value = settings.cameraZoom;
    $("val-zoom").textContent = `${settings.cameraZoom}%`;
    $("range-offset-x").value = settings.offsetX;
    $("val-offset-x").textContent = `${settings.offsetX}%`;
    $("range-offset-y").value = settings.offsetY;
    $("val-offset-y").textContent = `${settings.offsetY}%`;
    $("chk-flip-x").checked = settings.flipX;
    $("chk-skip-intro").checked = Boolean(settings.skipIntro);

    $("chk-hover-gaze").checked = settings.hoverGaze;
    $("chk-voice").checked = settings.voiceEnabled;
    $("range-volume").value = settings.volume;
    $("val-volume").textContent = `${settings.volume}%`;
    $("range-volume-one").value = settings.voiceLevels[settings.studentId] ?? 100;
    $("val-volume-one").textContent = `${$("range-volume-one").value}%`;
    $("lbl-volume-one").textContent = getDict().lblVolumeOf(studentsById.get(settings.studentId)?.name || "—");
    $("row-volume-one").classList.toggle("hidden", settings.mode !== "live2d");
    $("chk-subtitles").checked = settings.showSubtitles;
    $("chk-auto-greet").checked = settings.autoGreet;
    $("chk-smart-sleep").checked = settings.smartSleep;
    $("chk-startup").checked = settings.runOnStartup;
    $("chk-parallax").checked = settings.parallax;

    const setSeg = (id, val) => {
      const el = $(id);
      if (!el) return;
      el.querySelectorAll(".seg-btn").forEach((b) => {
        const active = b.dataset.val === String(val);
        b.classList.toggle("active", active);
        b.setAttribute("aria-pressed", String(active));
      });
    };
    setSeg("seg-theme", settings.uiTheme);
    setSeg("seg-interaction", settings.interaction);
    setSeg("seg-desk-click", settings.desktopClickMode);
    setSeg("seg-fps", settings.fpsLimit);
    setSeg("seg-lang", settings.lang);
    setSeg("seg-media-fit", settings.mediaFit);
    setSeg("seg-auto", settings.autoChange);
    setSeg("seg-auto-minutes", settings.autoMinutes);
    setSeg("seg-auto-pool", settings.autoPool);
    setSeg("seg-battery", settings.batteryMode);
    setSeg("seg-monitors", settings.monitors);
    $("chk-particles").checked = settings.particles;
    $("chk-maximized").checked = settings.pauseMaximized;
    $("chk-hotkeys").checked = settings.hotkeys;
    $("chk-music").checked = settings.musicEnabled;
    $("range-music").value = settings.musicVolume;
    $("val-music").textContent = `${settings.musicVolume}%`;
    setSeg("seg-clock", settings.clock);
    setSeg("seg-graphics", settings.graphics);
    setSeg("seg-sub-lang", settings.subtitleLang);
    setSeg("seg-hotkey-mods", settings.hotkeyMods);
    $("chk-greet-back").checked = settings.greetBack;
    $("chk-birthdays").checked = settings.birthdays;
    // The calendar always reaches the end of the current year. A birthday saved without a year is shown in the latest year that has the day.
    const year = new Date().getFullYear(), born = settings.userBirthday;
    $("user-birthday").max = `${year}-12-31`;
    $("user-birthday").value = born.length === 5 ? `${born === "02-29" ? year - (year % 4) : year}-${born}` : born;
    $("gallery-sort").value = settings.gallerySort;
    $("chk-alarm").checked = settings.alarmOn;
    $("alarm-at").value = settings.alarmAt;
    setSeg("seg-slides", settings.slideSeconds);
    setSeg("seg-cache-limit", settings.cacheLimitGB);
    renderTimer();
    renderAutoRows();
    renderMusicStatus();
    updateClock();
  }

  function bindSettingsEvents() {
    $("open-settings-btn").addEventListener("click", () => {
      closeHub();
      syncSettingsInputs();
      refreshCacheStats();
      $("settings-drawer").classList.toggle("hidden");
      syncOverlayState();
    });
    $("close-settings-btn").addEventListener("click", () => {
      $("settings-drawer").classList.add("hidden");
      syncOverlayState();
    });

    $("range-zoom").addEventListener("input", (e) => {
      settings.cameraZoom = Number(e.target.value);
      keepCamera();
      $("val-zoom").textContent = `${settings.cameraZoom}%`;
      onResize();
      saveSettings();
    });
    $("range-offset-x").addEventListener("input", (e) => {
      settings.offsetX = Number(e.target.value);
      keepCamera();
      $("val-offset-x").textContent = `${settings.offsetX}%`;
      onResize();
      saveSettings();
    });
    $("range-offset-y").addEventListener("input", (e) => {
      settings.offsetY = Number(e.target.value);
      keepCamera();
      $("val-offset-y").textContent = `${settings.offsetY}%`;
      onResize();
      saveSettings();
    });
    $("chk-flip-x").addEventListener("change", (e) => {
      settings.flipX = e.target.checked;
      keepCamera();
      onResize();
      saveSettings();
    });
    $("chk-skip-intro").addEventListener("change", (e) => {
      settings.skipIntro = e.target.checked;
      saveSettings();
    });
    $("reset-camera-btn").addEventListener("click", () => {
      Object.assign(settings, NEUTRAL_CAMERA);
      keepCamera();
      syncSettingsInputs();
      onResize();
      saveSettings();
    });

    const bindSeg = (id, cb) => {
      $(id).addEventListener("click", (e) => {
        const btn = e.target.closest(".seg-btn");
        if (!btn) return;
        cb(btn.dataset.val);
        syncSettingsInputs();
        saveSettings();
      });
    };

    bindSeg("seg-theme", (v) => {
      settings.uiTheme = v;
      applyTheme();
    });
    for (const id of ["theme-toggle-btn", "hub-theme-toggle-btn"]) {
      $(id).addEventListener("click", () => {
        settings.uiTheme = document.documentElement.dataset.uiTheme === "dark" ? "light" : "dark";
        applyTheme();
        syncSettingsInputs();
        saveSettings();
      });
    }

    bindSeg("seg-interaction", (v) => {
      settings.interaction = v;
      if (v === "disabled") {
        lookTarget = null;
        isPointerDown = false;
        if (activeTouchArea) endAreaTouch();
        if (touchMode) endFallbackTouch();
      }
    });
    bindSeg("seg-desk-click", (v) => { settings.desktopClickMode = v; });
    bindSeg("seg-fps", (v) => {
      settings.fpsLimit = Number(v);
      applyFpsLimit(settings.fpsLimit);
    });
    bindSeg("seg-lang", (v) => {
      settings.lang = v;
      applyI18n();
      refreshVoiceBubbleLanguage();
      renderQuickPicks();
      if (!$("view-gallery").classList.contains("hidden")) renderGallery();
    });
    bindSeg("seg-media-fit", (v) => {
      settings.mediaFit = v;
      $("general-video").style.objectFit = v;
      $("general-image").style.objectFit = v;
    });

    $("chk-hover-gaze").addEventListener("change", (e) => {
      settings.hoverGaze = e.target.checked;
      if (!settings.hoverGaze && !isPointerDown) lookTarget = null;
      saveSettings();
    });
    $("chk-voice").addEventListener("change", (e) => {
      settings.voiceEnabled = e.target.checked;
      updateGeneralVideoAudio();
      if (!settings.voiceEnabled) stopCurrentVoice();
      saveSettings();
    });
    $("range-volume-one").addEventListener("input", (e) => {
      const { [settings.studentId]: _, ...others } = settings.voiceLevels, level = Number(e.target.value);
      settings.voiceLevels = level === 100 ? others : { ...others, [settings.studentId]: level };
      $("val-volume-one").textContent = `${level}%`;
      setActiveVoiceVolume(voiceVolume());
      saveSettings();
    });
    $("sound-out-btn").addEventListener("click", () => apiPost("/api/open-sound").catch(() => {}));
    $("range-volume").addEventListener("input", (e) => {
      settings.volume = Number(e.target.value);
      $("val-volume").textContent = `${settings.volume}%`;
      setActiveVoiceVolume(voiceVolume());
      updateGeneralVideoAudio();
      saveSettings();
    });
    $("chk-subtitles").addEventListener("change", (e) => {
      settings.showSubtitles = e.target.checked;
      if (!settings.showSubtitles) hideVoiceBubble(false);
      saveSettings();
    });
    $("chk-auto-greet").addEventListener("change", (e) => {
      settings.autoGreet = e.target.checked;
      saveSettings();
    });
    $("chk-smart-sleep").addEventListener("change", (e) => {
      settings.smartSleep = e.target.checked;
      saveSettings();
    });
    $("chk-startup").addEventListener("change", (e) => {
      settings.runOnStartup = e.target.checked;
      saveSettings();
    });
    $("chk-parallax").addEventListener("change", (e) => {
      settings.parallax = e.target.checked;
      saveSettings();
    });

    $("chk-alarm").addEventListener("change", (e) => { settings.alarmOn = e.target.checked; settings.alarmDone = ""; saveSettings(); });
    $("alarm-at").addEventListener("change", (e) => { if (e.target.value) { settings.alarmAt = e.target.value; settings.alarmDone = ""; saveSettings(); } });
    $("timer-buttons").addEventListener("click", (e) => {
      const minutes = Number(e.target.closest("[data-min]")?.dataset.min);
      if (!minutes) return;
      settings.timerEnd = Date.now() + minutes * 60000;
      saveSettings();
      renderTimer();
      showToast(t("timerSet"));
    });
    $("timer-stop-btn").addEventListener("click", () => { settings.timerEnd = 0; saveSettings(); renderTimer(); });
    bindSeg("seg-slides", (v) => { settings.slideSeconds = Number(v); showSlide(); });
    bindSeg("seg-cache-limit", (v) => { settings.cacheLimitGB = Number(v); clearTimeout(trimTimer); trimTimer = setTimeout(trimCache, 5000); });
    bindSeg("seg-clock", (v) => { settings.clock = v; updateClock(); });
    bindSeg("seg-graphics", (v) => { settings.graphics = v; applyGraphics(); startLobbyFx(); onResize(); });
    bindSeg("seg-sub-lang", (v) => { settings.subtitleLang = v; loadJapanese(); refreshVoiceBubbleLanguage(); });
    bindSeg("seg-hotkey-mods", (v) => { settings.hotkeyMods = v; });
    $("chk-greet-back").addEventListener("change", (e) => { settings.greetBack = e.target.checked; saveSettings(); });
    $("chk-birthdays").addEventListener("change", (e) => { settings.birthdays = e.target.checked; saveSettings(); });
    $("user-birthday").addEventListener("change", (e) => { settings.userBirthday = e.target.value; saveSettings(); });
    $("export-btn").addEventListener("click", async () => {
      try { if ((await apiPost("/api/export-settings")).ok) showToast(t("exportDone")); } catch (_) {}
    });
    $("import-btn").addEventListener("click", async () => {
      try {
        const res = await apiPost("/api/import-settings");
        if (!res.ok) { showToast(t("importBad")); return; }
        // Only settings this version knows, in the shape it expects, and nothing that names files of another PC.
        const { generalMediaPath, generalMediaKind, localSpineDir, mode, ...known } = DEFAULT_SETTINGS;
        for (const [key, fallback] of Object.entries(known)) {
          const value = res.settings[key];
          if (typeof value === typeof fallback && Array.isArray(value) === Array.isArray(fallback)) settings[key] = value;
        }
        settings.mode = "live2d";
        if (res.settings.cameraDefault) settings.cameraDefault = res.settings.cameraDefault;
        await apiPost("/api/settings", settings);
        location.reload();
      } catch (_) { showToast(t("importBad")); }
    });
    $("picture-btn").addEventListener("click", savePicture);
    $("previous-btn").addEventListener("click", showPreviousStudent);
    $("gallery-sort").addEventListener("change", (e) => { settings.gallerySort = e.target.value; saveSettings(); renderGallery(); });
    $("download-favs-btn").addEventListener("click", downloadFavorites);

    bindSeg("seg-auto", (v) => {
      settings.autoChange = v;
      autoBag = [];
      settings.autoDone = "";
      restartAutoTimer();
      if (v === "daily") advanceAutoChange();
    });
    bindSeg("seg-auto-minutes", (v) => { settings.autoMinutes = Number(v); restartAutoTimer(); });
    bindSeg("seg-auto-pool", (v) => { settings.autoPool = v; autoBag = []; });
    bindSeg("seg-battery", (v) => { settings.batteryMode = v; applyFpsLimit(settings.fpsLimit); });
    bindSeg("seg-monitors", (v) => { settings.monitors = v; });
    $("camera-all-btn").addEventListener("click", () => {
      settings.cameraDefault = cameraInUse();
      settings.cameras = {};
      saveSettings();
    });
    $("chk-particles").addEventListener("change", (e) => {
      settings.particles = e.target.checked;
      startLobbyFx();
      saveSettings();
    });
    $("chk-maximized").addEventListener("change", (e) => { settings.pauseMaximized = e.target.checked; saveSettings(); });
    $("chk-hotkeys").addEventListener("change", (e) => { settings.hotkeys = e.target.checked; renderAutoRows(); saveSettings(); });
    $("chk-music").addEventListener("change", (e) => { settings.musicEnabled = e.target.checked; updateMusic(); saveSettings(); });
    $("range-music").addEventListener("input", (e) => {
      settings.musicVolume = Number(e.target.value);
      $("val-music").textContent = `${settings.musicVolume}%`;
      saveSettings();
    });
    $("music-folder-btn").addEventListener("click", async () => {
      try {
        const res = await apiPost("/api/pick-music-folder", {});
        if (!res.ok) return;
        nativeState.musicFiles = res.files;
        settings.musicEnabled = res.files.length > 0;
        syncSettingsInputs();
        updateMusic();
        saveSettings();
      } catch (_) {}
    });

    $("open-cache-btn").addEventListener("click", () => {
      apiPost("/api/open-cache", {}).catch(() => {});
    });
    $("clear-cache-btn").addEventListener("click", async () => {
      if (!confirm(t("confirmClear"))) return;
      try {
        await apiPost("/api/clear-cache", {});
        await refreshCacheStats();
        renderQuickPicks();
        if (!$("view-gallery").classList.contains("hidden")) renderGallery();
      } catch (_) {}
    });
  }

  async function refreshCacheStats() {
    try {
      const st = await apiGet("/api/state");
      nativeState.cachedStudents = st.cachedStudents || ["nonomi"];
      nativeState.cacheBytes = st.cacheBytes || 0;
      nativeState.wallpaperMode = Boolean(st.wallpaperMode);
      updateCacheLabel();
    } catch (_) {
      updateCacheLabel();
    }
  }

  // ---------------------------------------------------------------------------
  // 9. Native WebView2 & Android WebView IPC Controls
  // ---------------------------------------------------------------------------
  function handleNativeMessage(msg) {
    if (!msg || typeof msg !== "object") return;

    if (msg.type === "pointer") {
      const cx = msg.nx * window.innerWidth;
      const cy = msg.ny * window.innerHeight;
      if (msg.action === "move") handlePointerMove(cx, cy);
      else if (msg.action === "down") handlePointerDown(cx, cy);
      else if (msg.action === "up" || msg.action === "cancel") handlePointerUp();
    } else if (msg.type === "modeChanged") {
      setWallpaperModeUI(msg.wallpaperMode);
    } else if (msg.type === "forceResize") {
      if (app) {
        onResize();
        requestAnimationFrame(() => onResize());
      }
    } else if (msg.type === "openHub") {
      if (APP_ROLE === "control") openHub(msg.tab || "gallery");
    } else if (msg.type === "openSettings") {
      if (APP_ROLE === "control") {
        closeHub();
        syncSettingsInputs();
        $("settings-drawer").classList.remove("hidden");
        syncOverlayState();
      }
    } else if (msg.type === "backPressed") {
      if (!$("variant-modal").classList.contains("hidden")) {
        $("variant-modal").classList.add("hidden");
      } else if (!$("settings-drawer").classList.contains("hidden")) {
        $("settings-drawer").classList.add("hidden");
        syncOverlayState();
      } else if (!$("hub-modal").classList.contains("hidden")) {
        closeHub();
      }
    } else if (msg.type === "paused") {
      nativeState.paused = Boolean(msg.paused);
      const vid = $("general-video");
      if (nativeState.paused) {
        if (app) app.stop();
        stopCurrentVoice();
        if (settings.mode === "general") vid.pause();
      } else {
        if (app && settings.mode !== "general") app.start();
        if (settings.mode === "general") vid.play().catch(() => {});
      }
      updateMusic();
    } else if (msg.type === "wallPaused") {
      nativeState.wallPaused = Boolean(msg.paused);
      advanceAutoChange();
    } else if (msg.type === "power") {
      nativeState.onBattery = Boolean(msg.battery);
      applyFpsLimit(settings.fpsLimit);
    } else if (msg.type === "margins") {
      // Room taken by the taskbar, in device pixels; an auto-hiding one takes none.
      for (const side of ["left", "top", "right", "bottom"]) document.documentElement.style.setProperty(`--safe-${side}`, `${(msg[side] || 0) / (window.devicePixelRatio || 1)}px`);
    } else if (msg.type === "asleep") {
      setAsleep(Boolean(msg.asleep));
    } else if (msg.type === "back") {
      if (settings.greetBack && msg.minutes >= 10 && !nativeState.paused) greet(true);
    } else if (msg.type === "savePicture") {
      savePicture();
    } else if (msg.type === "previousStudent") {
      if (APP_ROLE === "control") showPreviousStudent();
    } else if (msg.type === "nextStudent") {
      if (APP_ROLE === "control" && settings.mode === "live2d") showNextStudent();
    } else if (msg.type === "desktop") {
      showDesktop(msg);
    } else if (msg.type === "hotkeys") {
      nativeState.hotkeysBusy = msg.busy || "";
      renderAutoRows();
    } else if (msg.type === "monitors") {
      nativeState.monitorCount = msg.count || 1;
      renderAutoRows();
    } else if (msg.type === "syncState") {
      (async () => {
        try {
          const st = await apiGet("/api/state");
          nativeState.cachedStudents = st.cachedStudents || nativeState.cachedStudents;
          nativeState.cacheBytes = st.cacheBytes || 0;
          nativeState.wallpaperMode = Boolean(st.wallpaperMode);
          if (!st.settings) return;

          const prevMode = settings.mode;
          const prevSid = settings.studentId;
          const prevMedia = settings.generalMediaPath;
          const prevKind = settings.generalMediaKind;
          const prevSpine = settings.localSpineDir;
          const prevParticles = settings.particles, prevGraphics = settings.graphics;

          const prevLang = settings.lang;
          settings = { ...DEFAULT_SETTINGS, ...st.settings };
          if (st.musicFiles !== undefined) nativeState.musicFiles = st.musicFiles;
          if (st.slideFiles) nativeState.slideFiles = st.slideFiles;
          if (settings.ring?.at > lastRing && Date.now() - settings.ring.at < 60000) { lastRing = settings.ring.at; announce(settings.ring.text); }
          if (settings.generalMediaKind === "slides") showSlide();
          useScreenStudent();
          applyTheme();
          syncSettingsInputs();
          settings.cameraZoom = clamp(Number(settings.cameraZoom) || 100, 100, 200);
          if (settings.particles !== prevParticles || settings.graphics !== prevGraphics) startLobbyFx();
          updateMusic();
          try { if (!SCREEN) localStorage.setItem("ba_live2d_settings_v1", JSON.stringify(settings)); } catch (_) {}

          if (settings.lang !== prevLang) {
            applyI18n();
            syncSettingsInputs();
            refreshVoiceBubbleLanguage();
          }

          mergeExtraStudents();
          applyGraphics();
          loadJapanese();
          setActiveVoiceVolume(voiceVolume());
          if (!settings.voiceEnabled) stopCurrentVoice();
          updateGeneralVideoAudio();
          $("general-video").style.objectFit = settings.mediaFit;
          $("general-image").style.objectFit = settings.mediaFit;

          if (settings.interaction === "disabled") {
            lookTarget = null;
            isPointerDown = false;
            if (activeTouchArea) endAreaTouch();
            if (touchMode) endFallbackTouch();
          }

          if (
            settings.mode !== prevMode ||
            (settings.mode === "live2d" && settings.studentId !== prevSid) ||
            (settings.mode === "general" && (settings.generalMediaPath !== prevMedia || settings.generalMediaKind !== prevKind)) ||
            (settings.mode === "local_spine" && settings.localSpineDir !== prevSpine)
          ) {
            if (settings.mode === "general" && settings.generalMediaPath) {
              loadGeneralMedia(settings.generalMediaPath, settings.generalMediaKind || "image");
            } else if (settings.mode === "local_spine" && settings.localSpineDir) {
              loadLocalSpine(settings.localSpineDir);
            } else {
              loadStudentLobby(settings.studentId || "nonomi", true);
            }
          } else {
            onResize();
          }
        } catch (_) {}
      })();
    } else if (msg.type === "stateUpdated") {
      refreshCacheStats();
    }
  }

  function setupNativeBridge() {
    window.__azureNativeMsg = handleNativeMessage;
    window.__azureHasOpenModal = () => (
      !$("variant-modal").classList.contains("hidden") ||
      !$("settings-drawer").classList.contains("hidden") ||
      !$("hub-modal").classList.contains("hidden")
    );
    if (window.chrome?.webview) {
      window.chrome.webview.addEventListener("message", (ev) => handleNativeMessage(ev.data));
    }
  }

  // ---------------------------------------------------------------------------
  // 10. Boot
  // ---------------------------------------------------------------------------
  async function init() {
    // 1. Load Student Database & Native State
    try {
      const [studentsRes, stateRes] = await Promise.all([
        fetch("students.json").then((r) => r.json()),
        apiGet("/api/state").catch(() => null),
      ]);
      students = studentsRes || [];
      studentsById = new Map(students.map((s) => [s.id, s]));
      // Hoshino (Armed) was listed twice until v1.3.27; saved settings may still name the second entry.
      studentsById.set("hoshino_battle_dealer", studentsById.get("hoshino_battle_tank"));
      buildGroupedStudents();

      if (stateRes) {
        if (stateRes.settings && Object.keys(stateRes.settings).length > 0) {
          settings = { ...settings, ...stateRes.settings };
          settings.favorites = [...new Set(settings.favorites.map((id) => studentsById.get(id)?.id || id))];
        }
        const qLang = new URLSearchParams(window.location.search).get("lang");
        if (Object.hasOwn(LOCALES, qLang)) settings.lang = qLang;
        settings.cameraZoom = clamp(Number(settings.cameraZoom) || 100, 100, 200);
        // Up to v1.3 one camera served everyone; it stays the starting point for each of them.
        settings.cameraDefault ||= cameraInUse();
        // v1.4 filled the day with four fixed characters; untouched, they now follow the mood.
        if (JSON.stringify(settings.autoSlots?.map((s) => s.id)) === '["seia","airi","erika","mine"]') settings.autoSlots = settings.autoSlots.map((s) => ({ ...s, id: "" }));
        mergeExtraStudents();
        useScreenStudent();
        try { if (!SCREEN) localStorage.setItem("ba_live2d_settings_v1", JSON.stringify(settings)); } catch (_) {}
        if (stateRes.platform) {
          nativeState.platform = stateRes.platform;
          nativeState.isNative = true;
        }
        nativeState.wallpaperMode = Boolean(stateRes.wallpaperMode);
        nativeState.version = stateRes.version || "";
        nativeState.cachedStudents = stateRes.cachedStudents || ["nonomi"];
        nativeState.cacheBytes = stateRes.cacheBytes || 0;
        nativeState.musicFiles = stateRes.musicFiles ?? null;
        nativeState.slideFiles = stateRes.slideFiles ?? null;
        nativeState.desktop = stateRes.desktop || nativeState.desktop;
        nativeState.monitorCount = stateRes.monitorCount || 1;
        nativeState.hotkeysBusy = stateRes.hotkeysBusy || "";
        nativeState.onBattery = Boolean(stateRes.onBattery);
        nativeState.testerMode = Boolean(stateRes.testerMode) || (students.length > 0 && students.length <= 10);
      } else {
        nativeState.testerMode = (students.length > 0 && students.length <= 10);
      }
    } catch (e) {
      console.error("Failed init data:", e);
    }

    // 2. Initialize Pixi Application
    app = new PIXI.Application({
      view: $("canvas"),
      resizeTo: window,
      backgroundColor: 0x05070c,
      antialias: true,
      autoDensity: true,
      resolution: Math.min(window.devicePixelRatio || 1, 2),
      sharedTicker: true,
    });
    // Otherwise every new Spine instance would start a paused ticker again.
    PIXI.Ticker.shared.autoStart = false;
    if (nativeState.paused) app.stop(); // the pause arrived while this page was still loading
    if (asleep) app.stop();
    applyGraphics();
    app.view.addEventListener("webglcontextrestored", () => {
      cancelBleedReadback();
      bleedGuardAsyncFailed = false;
      bleedGuardLastMs = -Infinity;
    });

    sceneContainer = new PIXI.Container();
    app.stage.addChild(sceneContainer);

    // After the skeletons have moved, before the picture is drawn.
    app.ticker.add(() => {
      const seconds = Math.min(app.ticker.deltaMS / 1000, 0.1);
      sceneClock += app.ticker.deltaMS / 1000;
      lobbyFx?.update(seconds, sceneClock);
      const white = settings.mode === "live2d" && !calm.matches ? flashAt(currentStudentId, sceneClock) : 0;
      if (white !== flashShown) $("scene-flash").style.opacity = flashShown = white;
      levelMusic(app.ticker.deltaMS);
    }, null, -10);

    app.ticker.add(() => {
      advanceTimeline(app.ticker.deltaMS / 1000);
      advanceCameraTransition(app.ticker.deltaMS);
      guardLiveFullBleed();
      updateIntroSpeech();
      updateRandomIdle();
      updateTouchTrigger();
      if (mainSpine && lipProfile && !mainSpine.autoUpdate) {
        if (hadLipOverride) {
          for (const bi of lipProfile.mouthBoneIdx) {
            mainSpine.skeleton.bones[bi]?.setToSetupPose();
          }
          for (const si of lipProfile.mouthSlotIdx) {
            const sl = mainSpine.skeleton.slots[si];
            if (sl) {
              sl.setToSetupPose();
              if (sl.deform) sl.deform.length = 0;
            }
          }
          hadLipOverride = false;
        }
        mainSpine.internalUpdate(0, app.ticker.deltaMS / 1000);
      }
    }, null, PIXI.UPDATE_PRIORITY?.HIGH ?? 25);

    window.addEventListener("resize", onResize);
    setupPointerEvents();
    setupNativeBridge();
    bindSettingsEvents();

    // Top & Side Controls
    $("open-hub-btn").addEventListener("click", () => openHub("modes"));
    $("close-hub-btn").addEventListener("click", closeHub);
    $("hub-backdrop").addEventListener("click", closeHub);
    $("close-variant-btn").addEventListener("click", () => $("variant-modal").classList.add("hidden"));
    $("variant-backdrop").addEventListener("click", () => $("variant-modal").classList.add("hidden"));

    $("tab-modes-btn").addEventListener("click", () => switchHubTab("modes"));
    $("tab-gallery-btn").addEventListener("click", () => switchHubTab("gallery"));
    $("go-all-students-btn").addEventListener("click", () => switchHubTab("gallery"));

    for (const id of ["card-mode-live2d", "card-mode-general", "card-mode-localspine"]) {
      const card = $(id);
      card.setAttribute("role", "button");
      card.addEventListener("keydown", (e) => {
        if (e.target === card && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); card.click(); }
      });
    }
    $("card-mode-live2d").addEventListener("click", () => switchHubTab("gallery"));
    $("card-mode-general").addEventListener("click", async () => {
      try {
        const res = await apiPost("/api/pick-media", {});
        if (res.ok && res.path) {
          closeHub();
          loadGeneralMedia(res.path, res.kind);
        }
      } catch (_) {}
    });
    $("pick-slides-btn").addEventListener("click", async (e) => {
      e.stopPropagation();
      try {
        const res = await apiPost("/api/pick-slides");
        if (res.picked && !res.ok) showToast(t("slidesEmpty"));
        if (!res.ok) return;
        nativeState.slideFiles = res.files;
        closeHub();
        loadGeneralMedia(res.path, "slides");
      } catch (_) {}
    });
    $("card-mode-localspine").addEventListener("click", async () => {
      try {
        const res = await apiPost("/api/pick-spine-folder", {});
        if (res.ok && res.dir) {
          closeHub();
          loadLocalSpine(res.dir);
        }
      } catch (_) {}
    });

    const applyWallpaperAction = async () => {
      try {
        const nextMode = nativeState.platform === "android" ? true : !nativeState.wallpaperMode;
        const res = await apiPost("/api/set-mode", { wallpaperMode: nextMode });
        setWallpaperModeUI(Boolean(res.wallpaperMode));
      } catch (_) {
        setWallpaperModeUI(!nativeState.wallpaperMode);
      }
    };
    $("apply-wallpaper-btn").addEventListener("click", applyWallpaperAction);
    $("hub-apply-btn").addEventListener("click", applyWallpaperAction);

    const dismissWelcome = () => {
      const wc = $("welcome-card");
      if (wc) wc.classList.add("hidden");
      try { localStorage.setItem("ba_welcomed_v12", "1"); } catch (_) {}
    };
    $("welcome-close-btn")?.addEventListener("click", dismissWelcome);
    $("welcome-ok-btn")?.addEventListener("click", dismissWelcome);
    $("welcome-gallery-btn")?.addEventListener("click", () => {
      dismissWelcome();
      openHub("gallery");
    });
    $("welcome-wall-btn")?.addEventListener("click", async () => {
      await applyWallpaperAction();
      dismissWelcome();
    });

    if (APP_ROLE === "control") {
      const qPost = new URLSearchParams(window.location.search).get("postinstall") === "1";
      let seenWelcome = false;
      try { seenWelcome = localStorage.getItem("ba_welcomed_v12") === "1"; } catch (_) {}
      const updated = seenWelcome && nativeState.version && settings.seenVersion !== nativeState.version;
      if (nativeState.version && settings.seenVersion !== nativeState.version) { settings.seenVersion = nativeState.version; saveSettings(); }
      if (updated) showNews();
      else if (qPost || !seenWelcome) {
        $("welcome-card")?.classList.remove("hidden");
      }
    }

    $("lines-btn").addEventListener("click", () => { $("lines-search").value = ""; renderLines(); $("lines-dialog").showModal(); });
    $("lines-search").addEventListener("input", renderLines);
    for (const dialog of document.querySelectorAll("dialog")) {
      dialog.addEventListener("click", (e) => { if (e.target === dialog || e.target.closest(".dialog-close")) dialog.close(); });
    }
    $("voice-trigger-btn").addEventListener("click", () => playTalkReaction(true));
    $("replay-intro-btn").addEventListener("click", () => {
      if (settings.mode === "live2d") loadStudentLobby(settings.studentId, APP_ROLE === "wallpaper", true);
      else if (settings.mode === "local_spine" && settings.localSpineDir) loadLocalSpine(settings.localSpineDir);
    });

    const unlockVoiceCtx = () => {
      if (voiceAudioCtx && voiceAudioCtx.state === "suspended") {
        voiceAudioCtx.resume().catch(() => {});
      }
    };
    window.addEventListener("pointerdown", unlockVoiceCtx, { passive: true });
    window.addEventListener("keydown", unlockVoiceCtx, { passive: true });

    $("toggle-hud-btn").addEventListener("click", () => {
      document.body.classList.add("hud-hidden");
      $("reveal-hud-btn").classList.remove("hidden");
    });
    $("reveal-hud-btn").addEventListener("click", () => {
      document.body.classList.remove("hud-hidden");
      $("reveal-hud-btn").classList.add("hidden");
    });

    // Gallery Search & Filters
    $("student-search").addEventListener("input", (e) => {
      gallerySearch = e.target.value || "";
      renderGallery();
    });
    $("school-filters").addEventListener("click", (e) => {
      const btn = e.target.closest(".filter-pill");
      if (!btn) return;
      gallerySchool = btn.dataset.school;
      $("school-filters").querySelectorAll(".filter-pill").forEach((b) => b.classList.toggle("active", b === btn));
      renderGallery();
    });
    $("filter-fav-btn").addEventListener("click", () => {
      filterFavOnly = !filterFavOnly;
      $("filter-fav-btn").classList.toggle("active", filterFavOnly);
      renderGallery();
    });
    $("filter-cached-btn").addEventListener("click", () => {
      filterCachedOnly = !filterCachedOnly;
      $("filter-cached-btn").classList.toggle("active", filterCachedOnly);
      renderGallery();
      if (filterCachedOnly) showCacheSizes();
    });

    window.addEventListener("keydown", (e) => {
      if (e.key === "Escape") {
        if (!$("variant-modal").classList.contains("hidden")) $("variant-modal").classList.add("hidden");
        else if (!$("hub-modal").classList.contains("hidden")) closeHub();
        else if (!$("settings-drawer").classList.contains("hidden")) { $("settings-drawer").classList.add("hidden"); syncOverlayState(); }
      }
    });

    // Apply language, inputs, mode, and load initial wallpaper
    applyI18n();
    syncSettingsInputs();
    setWallpaperModeUI(nativeState.wallpaperMode);
    window.addEventListener("pointerdown", () => { if (music.paused) updateMusic(); }, { passive: true });
    if (APP_ROLE === "control" && nativeState.platform !== "android") setInterval(checkAlarms, 5000);
    setInterval(advanceAutoChange, 15000);
    setTimeout(advanceAutoChange, 3000);
    setTimeout(findNewStudents, 20000);
    setInterval(findNewStudents, 6 * 3600000);
    loadJapanese();
    // The character for this hour comes up right away instead of after yesterday's.
    const slotNow = APP_ROLE === "control" && settings.autoChange === "daily" ? AzureCompanion.currentSlot(settings.autoSlots, new Date()) : null;
    if (slotNow && slotNow.key !== settings.autoDone && settings.mode === "live2d") {
      settings.autoDone = slotNow.key;
      settings.studentId = studentForSlot(slotNow) || settings.studentId;
    }

    if (asleep && settings.mode !== "live2d") {
      // Shown when the window opens.
    } else if (settings.mode === "general" && settings.generalMediaPath) {
      loadGeneralMedia(settings.generalMediaPath, settings.generalMediaKind || "image");
    } else if (settings.mode === "local_spine" && settings.localSpineDir) {
      loadLocalSpine(settings.localSpineDir);
    } else {
      const targetId = studentsById.get(settings.studentId)?.id || students[0]?.id || "nonomi";
      loadStudentLobby(targetId, APP_ROLE === "wallpaper");
    }
  }

  window.addEventListener("DOMContentLoaded", init);
  window.demo = { show: (id) => loadStudentLobby(id, true), say: () => playTalkReaction(true), pause: (on) => (on ? app?.stop() : app?.start()), get ready() { return Boolean(mainSpine); }, get id() { return currentStudentId; } };
})();
                                         