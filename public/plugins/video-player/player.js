/*
 * "Video" OLE plugin: plays videos embedded as OLE objects (data = video URL)
 * and lets users insert new ones. The web editor has no native media player
 * (sdkjs only plays media through the desktop app), so video objects are
 * stored as OLE objects whose appId is this plugin's guid — the same
 * mechanism the YouTube plugin uses.
 *
 * Keep parseVideo()/makePoster() in sync with src/utils/editor/media.ts.
 */
(function (window) {
  "use strict";

  var MEDIA_EXT = /\.(mp4|m4v|webm|ogv|ogg|mov|mp3|m4a|wav|oga|flac|aac)(?:[?#]|$)/i;
  var AUDIO_EXT = /\.(mp3|m4a|wav|oga|flac|aac)(?:[?#]|$)/i;

  function parseVideo(raw) {
    var url;
    try { url = new URL(String(raw || "").trim()); } catch (e) { return null; }
    if (!/^https?:$/.test(url.protocol)) return null;
    var host = url.hostname.replace(/^(www|m)\./, "");
    var m;
    if (host === "youtu.be") m = url.pathname.slice(1);
    else if (/(^|\.)youtube(-nocookie)?\.com$/.test(host)) {
      m = url.searchParams.get("v") || (/^\/(?:embed|shorts|live|v)\/([\w-]{6,})/.exec(url.pathname) || [])[1];
    }
    if (m && /^[\w-]{6,}$/.test(m)) {
      var start = parseInt(url.searchParams.get("t") || url.searchParams.get("start") || "0", 10) || 0;
      return { kind: "youtube", id: m, url: url.href,
        embed: "https://www.youtube-nocookie.com/embed/" + m + "?autoplay=1&rel=0" + (start ? "&start=" + start : ""),
        posters: ["https://img.youtube.com/vi/" + m + "/maxresdefault.jpg", "https://img.youtube.com/vi/" + m + "/hqdefault.jpg"] };
    }
    if (host === "bilibili.com" || host === "b23.tv") {
      var bv = /\/video\/(BV[\w]+)/i.exec(url.pathname), av = /\/video\/av(\d+)/i.exec(url.pathname);
      var page = url.searchParams.get("p") || "1";
      if (bv) return { kind: "bilibili", id: bv[1], url: url.href, embed: "https://player.bilibili.com/player.html?bvid=" + bv[1] + "&page=" + page + "&autoplay=1" };
      if (av) return { kind: "bilibili", id: av[1], url: url.href, embed: "https://player.bilibili.com/player.html?aid=" + av[1] + "&page=" + page + "&autoplay=1" };
    }
    if (host === "vimeo.com" || host === "player.vimeo.com") {
      var vm = /\/(?:video\/)?(\d+)/.exec(url.pathname);
      if (vm) return { kind: "vimeo", id: vm[1], url: url.href, embed: "https://player.vimeo.com/video/" + vm[1] + "?autoplay=1" };
    }
    if (MEDIA_EXT.test(url.pathname)) return { kind: AUDIO_EXT.test(url.pathname) ? "audio" : "file", url: url.href };
    return { kind: "page", url: url.href };
  }

  function makePoster(info, title) {
    var c = document.createElement("canvas");
    c.width = 1280; c.height = 720;
    var g = c.getContext("2d");
    var grad = g.createLinearGradient(0, 0, 1280, 720);
    grad.addColorStop(0, "#1f2937"); grad.addColorStop(1, "#111827");
    g.fillStyle = grad; g.fillRect(0, 0, 1280, 720);
    g.fillStyle = "rgba(255,255,255,0.92)";
    g.beginPath(); g.arc(640, 330, 92, 0, Math.PI * 2); g.fill();
    g.fillStyle = "#111827";
    g.beginPath(); g.moveTo(612, 280); g.lineTo(612, 380); g.lineTo(700, 330); g.closePath(); g.fill();
    g.fillStyle = "#fff"; g.textAlign = "center";
    g.font = "600 44px Helvetica, Arial, sans-serif";
    var text = title || ({ bilibili: "Bilibili video", vimeo: "Vimeo video", audio: "Audio", file: "Video" }[info.kind] || "Video");
    if (text.length > 48) text = text.slice(0, 47) + "…";
    g.fillText(text, 640, 520);
    g.fillStyle = "rgba(255,255,255,0.6)"; g.font = "30px Helvetica, Arial, sans-serif";
    var host = ""; try { host = new URL(info.url).hostname; } catch (e) {}
    g.fillText(host, 640, 570);
    return c.toDataURL("image/png");
  }

  var current = null;
  var initialData = "";

  function $(id) { return document.getElementById(id); }

  function hint(html, isError) {
    var h = $("hint");
    h.className = isError ? "error" : "";
    h.innerHTML = html || "";
  }

  function render(raw) {
    var stage = $("stage");
    stage.innerHTML = "";
    current = raw ? parseVideo(raw) : null;
    if (!raw) { stage.innerHTML = "<span>Paste a video link to preview</span>"; hint(""); return; }
    if (!current) { stage.innerHTML = "<span>Not a valid http(s) link</span>"; hint("", true); return; }
    var el;
    if (current.embed) {
      el = document.createElement("iframe");
      el.src = current.embed;
      el.allow = "autoplay; encrypted-media; picture-in-picture; fullscreen";
      el.allowFullscreen = true;
      el.referrerPolicy = "strict-origin-when-cross-origin";
    } else if (current.kind === "file" || current.kind === "audio") {
      el = document.createElement(current.kind === "audio" ? "audio" : "video");
      el.src = current.url; el.controls = true; el.autoplay = true; el.playsInline = true;
      el.onerror = function () { hint("This media file could not be played. <a target=\"_blank\" rel=\"noopener\" href=\"" + encodeURI(current.url) + "\">Open link</a>", true); };
    } else {
      el = document.createElement("iframe");
      el.src = current.url;
      el.allow = "autoplay; fullscreen";
    }
    stage.appendChild(el);
    hint("<a target=\"_blank\" rel=\"noopener\" href=\"" + encodeURI(current.url) + "\">" + current.url.replace(/</g, "&lt;") + "</a>"
      + (current.kind === "page" ? " — if the page refuses to load here, open it in a new tab." : ""));
  }

  function loadImageSize(src, cb) {
    var img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = function () { cb(src, img.naturalWidth, img.naturalHeight); };
    img.onerror = function () { cb(null); };
    img.src = src;
  }

  window.Asc.plugin.init = function (data) {
    initialData = typeof data === "string" ? data.trim() : "";
    var input = $("url");
    input.value = initialData;
    input.disabled = !!this.info.isViewMode;
    var timer = 0;
    input.oninput = function () { clearTimeout(timer); timer = setTimeout(function () { render(input.value.trim()); }, 400); };
    input.onkeyup = function (e) { if (e.keyCode === 13) window.Asc.plugin.button(0); };
    render(initialData);
    if (!initialData && !this.info.isViewMode) input.focus();
  };

  window.Asc.plugin.button = function (id) {
    var plugin = window.Asc.plugin;
    var info = plugin.info;
    var value = $("url").value.trim();
    if (id !== 0 || info.isViewMode || (info.objectId !== undefined && value === initialData)) {
      plugin.executeCommand("close", "");
      return;
    }
    var parsed = parseVideo(value);
    if (!parsed) { hint("Enter a valid http(s) video link.", true); return; }

    var insert = function (imgSrc, w, h) {
      var ratio = w && h ? h / w : 9 / 16;
      var widthMm = info.width || 160;
      var param = {
        guid: info.guid,
        width: widthMm,
        height: info.height && info.objectId !== undefined ? info.height : widthMm * ratio,
        widthPix: Math.round((info.mmToPx || 3.78) * widthMm),
        heightPix: Math.round((info.mmToPx || 3.78) * widthMm * ratio),
        imgSrc: imgSrc,
        data: parsed.url,
        objectId: info.objectId,
        resize: info.resize
      };
      plugin.executeMethod(info.objectId === undefined ? "AddOleObject" : "EditOleObject", [param], function () {
        plugin.executeCommand("close", "");
      });
    };
    var posters = (parsed.posters || []).slice();
    var next = function () {
      var candidate = posters.shift();
      if (!candidate) { insert(makePoster(parsed), 16, 9); return; }
      loadImageSize(candidate, function (src, w, h) {
        // YouTube serves a 120x90 placeholder when a size does not exist.
        if (src && w > 120) insert(src, w, h); else next();
      });
    };
    next();
  };

  window.Asc.plugin.onTranslate = function () {};
})(window);
