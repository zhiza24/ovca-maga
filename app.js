/* ============================================================================
 * БРАЧНОЕ АГЕНТСТВО 2027 — ОВЦА-КОЛДУНЬЯ (app.js)
 * Механика:
 * 1) Вход: «Козел мечты» (для женщин) / «Овца мечты» (для мужчин)
 * 2) Видео Овцы-колдуньи + кнопка «Вытянуть карту»
 * 3) 6 карт Таро рубашкой вверх (антиповтор через localStorage)
 * 4) Крупное фото «До» + «Нафиячить идеал!» / «Сохранить фото»
 * 5) 4 шага характеристик с репликами Овцы
 * 6) Паспорт заказа с глазами Овцы сверху и круглой печатью «ПОДТВЕРЖДАЮ»
 * 7) Потереть магический шар по кругу до 100%
 * 8) Крупное фото «После» + «Сохранить фото» + «Собрать еще раз» + Паспорт ниже
 *
 * Все тексты и пути к картинкам лежат в data.js.
 * ============================================================================ */

(function () {
  "use strict";

  var DATA = window.GAME_DATA;
  var CACHE_V = window.__CACHE_V || Date.now();

  /* Автообновление картинок и видео: к каждому пути добавляется метка времени */
  function assetUrl(path) {
    if (!path) return "";
    if (path.indexOf("data:") === 0 || path.indexOf("blob:") === 0) return path;
    var sep = path.indexOf("?") >= 0 ? "&" : "?";
    return path + sep + "v=" + CACHE_V;
  }

  var state = {
    branchId: "goat",
    pair: null,
    traits: {},
    traitStep: 0,
    bonus: "",
    soundOn: true,
    orbProgress: 0,
    orbDone: false,
    lastPointer: null,
    orbRubbing: false
  };

  var imageCache = {};

  function $(id) { return document.getElementById(id); }

  function branch() {
    return DATA.branches[state.branchId];
  }

  /* ---------- Звук: магические сигналы через Web Audio ---------- */
  var audioCtx = null;

  function ensureAudio() {
    if (!audioCtx) {
      var AC = window.AudioContext || window.webkitAudioContext;
      if (AC) audioCtx = new AC();
    }
    if (audioCtx && audioCtx.state === "suspended") {
      audioCtx.resume().catch(function () {});
    }
    return audioCtx;
  }

  function beep(freq, dur, type, gain) {
    if (!state.soundOn) return;
    var ctx = ensureAudio();
    if (!ctx) return;
    try {
      var o = ctx.createOscillator();
      var g = ctx.createGain();
      o.type = type || "sine";
      o.frequency.value = freq;
      g.gain.value = gain || 0.05;
      o.connect(g);
      g.connect(ctx.destination);
      var now = ctx.currentTime;
      g.gain.setValueAtTime(gain || 0.05, now);
      g.gain.exponentialRampToValueAtTime(0.0001, now + dur);
      o.start(now);
      o.stop(now + dur);
    } catch (e) {}
  }

  function sfxTap() { beep(520, 0.12, "triangle", 0.04); }
  function sfxStamp() {
    beep(180, 0.14, "sine", 0.07);
    setTimeout(function () { beep(640, 0.22, "triangle", 0.05); }, 90);
  }
  function sfxFlip() {
    beep(340, 0.18, "sine", 0.05);
    setTimeout(function () { beep(680, 0.22, "triangle", 0.04); }, 120);
  }
  function sfxMagic() {
    beep(420, 0.25, "sine", 0.05);
    setTimeout(function () { beep(640, 0.28, "triangle", 0.05); }, 140);
    setTimeout(function () { beep(880, 0.4, "sine", 0.045); }, 280);
  }

  function syncSoundUi() {
    $("soundIconOn").hidden = !state.soundOn;
    $("soundIconOff").hidden = state.soundOn;
    var video = $("introVideo");
    if (video) video.muted = !state.soundOn;
  }

  /* ---------- Экраны ---------- */
  var SCREENS = [
    "screenIntro",
    "screenVideo",
    "screenTarot",
    "screenBadResult",
    "screenTraits",
    "screenConfirm",
    "screenOrb",
    "screenFinal"
  ];

  function showScreen(id) {
    SCREENS.forEach(function (sid) {
      var el = $(sid);
      if (!el) return;
      el.classList.toggle("screen--active", sid === id);
    });
    $("btnHome").hidden = id === "screenIntro";
    if (id !== "screenVideo") {
      var video = $("introVideo");
      if (video && !video.paused) video.pause();
    }
    var active = $(id);
    if (active) {
      var sc = active.querySelector(".hero-scroll");
      if (sc) sc.scrollTop = 0;
    }
  }

  /* ---------- Картинки и заглушки ---------- */
  function probeImage(path) {
    if (!path) return Promise.resolve(false);
    if (imageCache[path] === true || imageCache[path] === false) {
      return Promise.resolve(imageCache[path]);
    }
    return new Promise(function (resolve) {
      var img = new Image();
      img.onload = function () {
        imageCache[path] = img.naturalWidth > 0;
        resolve(imageCache[path]);
      };
      img.onerror = function () {
        imageCache[path] = false;
        resolve(false);
      };
      img.src = assetUrl(path);
    });
  }

  function placeholderHtml(pair, kind) {
    var emoji = kind === "good" ? (pair.goodEmoji || "✨") : (pair.badEmoji || "🐑");
    var label = kind === "good" ? "Овца мечты" : "Версия судьбы";
    var sub = kind === "good" ? "Портрет скоро появится" : "Пока без портрета";
    return (
      '<div class="placeholder-art" role="img" aria-label="' + escapeHtml(label) + '">' +
        '<div class="placeholder-art__emoji">' + emoji + "</div>" +
        '<div class="placeholder-art__label">' + escapeHtml(label) + "</div>" +
        '<div class="placeholder-art__sub">' + escapeHtml(sub) + "</div>" +
      "</div>"
    );
  }

  function escapeHtml(s) {
    return String(s == null ? "" : s)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function fillPortrait(container, pair, kind) {
    var path = kind === "good" ? pair.goodImg : pair.badImg;
    container.innerHTML = "";
    return probeImage(path).then(function (ok) {
      if (ok) {
        var img = document.createElement("img");
        img.src = assetUrl(path);
        img.alt = kind === "good" ? pair.goodName : pair.badName;
        img.draggable = false;
        container.appendChild(img);
      } else {
        container.innerHTML = placeholderHtml(pair, kind);
      }
      return ok;
    });
  }

  function loadImage(path) {
    return probeImage(path).then(function (ok) {
      if (!ok) return null;
      return new Promise(function (resolve) {
        var img = new Image();
        img.crossOrigin = "anonymous";
        img.onload = function () { resolve(img); };
        img.onerror = function () { resolve(null); };
        img.src = assetUrl(path);
      });
    });
  }

  /* ---------- Антиповтор карт ---------- */
  function seenKey() {
    return "ovca_maga_seen_" + state.branchId;
  }

  function readSeen() {
    try {
      var raw = localStorage.getItem(seenKey());
      var arr = raw ? JSON.parse(raw) : [];
      return Array.isArray(arr) ? arr : [];
    } catch (e) {
      return [];
    }
  }

  function writeSeen(arr) {
    try { localStorage.setItem(seenKey(), JSON.stringify(arr)); } catch (e) {}
  }

  /* Карта №N открывает пару №N. Уже открытые карты помечаются, чтобы компания не повторялась. */
  function markSeen(id) {
    var seen = readSeen();
    if (seen.indexOf(id) < 0) seen.push(id);
    var ids = branch().pairs.map(function (p) { return p.id; });
    if (ids.every(function (x) { return seen.indexOf(x) >= 0; })) seen = [id];
    writeSeen(seen);
  }

  function findPair(id) {
    var pairs = branch().pairs;
    for (var i = 0; i < pairs.length; i++) {
      if (pairs[i].id === id) return pairs[i];
    }
    return pairs[0];
  }

  /* ---------- Экран 1 ---------- */
  function setupIntro() {
    $("introEyebrow").textContent = DATA.meta.eyebrow;
    $("introTitle").textContent = DATA.meta.agencyName;
    $("introSubtitle").textContent = DATA.meta.subtitle;
    $("btnChooseGoat").querySelector(".btn-gold__text").textContent = DATA.branches.goat.buttonLabel;
    $("btnChooseSheep").querySelector(".btn-gold__text").textContent = DATA.branches.sheep.buttonLabel;
    var witchImg = $("introWitchImg");
    if (!witchImg.getAttribute("src")) {
      witchImg.src = DATA.assets.witchFull;
    }
    witchImg.onerror = function () {
      if (!witchImg.dataset.retried) {
        witchImg.dataset.retried = "1";
        witchImg.src = assetUrl(DATA.assets.witchFull);
      }
    };
    $("confirmWitchEyes").src = DATA.assets.witchEyes;
    var video = $("introVideo");
    if (!video.getAttribute("src")) {
      video.src = DATA.assets.introVideo + "?v=4";
    }
  }

  function startBranch(id) {
    state.branchId = id;
    state.pair = null;
    state.traits = {};
    state.traitStep = 0;
    sfxTap();
    ensureAudio();
    showScreen("screenVideo");
    playIntroVideo();
  }

  /* ---------- Экран 2: видео ---------- */
  function playIntroVideo() {
    var video = $("introVideo");
    $("videoCaption").textContent = state.branchId === "sheep" ? DATA.video.captionSheep : DATA.video.captionGoat;
    $("btnSkipVideo").querySelector(".btn-gold__text").textContent = DATA.video.skipButton;
    video.playsInline = true;
    video.setAttribute("playsinline", "");
    video.setAttribute("webkit-playsinline", "");
    video.muted = !state.soundOn;
    video.volume = 1;
    try { if (video.readyState >= 1) video.currentTime = 0; } catch (e) {}
    var tryPlay = function () {
      var p = video.play();
      if (p && p.catch) {
        p.catch(function () {
          video.muted = true;
          var p2 = video.play();
          if (p2 && p2.catch) p2.catch(function () {});
        });
      }
    };
    tryPlay();
    if (video.readyState < 2) {
      video.addEventListener("canplay", function onCanPlay() {
        video.removeEventListener("canplay", onCanPlay);
        if (document.getElementById("screenVideo").classList.contains("screen--active") && video.paused) {
          tryPlay();
        }
      });
    }
  }

  function goToTarot() {
    sfxTap();
    renderTarot();
    showScreen("screenTarot");
  }

  /* ---------- Экран 3: карты ---------- */
  var tarotLocked = false;

  function renderTarot() {
    var b = branch();
    tarotLocked = false;
    $("tarotTitle").textContent = b.tarotTitle;
    $("tarotSub").textContent = b.tarotSub;
    $("tarotHint").textContent = b.tarotHint;
    var grid = $("tarotGrid");
    grid.innerHTML = "";
    var seen = readSeen();
    for (var i = 0; i < 6; i++) {
      var num = i + 1;
      var btn = document.createElement("button");
      btn.type = "button";
      btn.className = "tarot-card" + (seen.indexOf(num) >= 0 ? " is-seen" : "");
      btn.setAttribute("data-pair", String(num));
      btn.setAttribute("aria-label", "Карта №" + num);
      btn.innerHTML =
        '<div class="tarot-card__inner">' +
          '<div class="tarot-card__face tarot-card__back">' +
            '<div class="tarot-ornament">✦</div>' +
            '<span class="tarot-num">№' + num + '</span>' +
          '</div>' +
          '<div class="tarot-card__face tarot-card__front"></div>' +
        "</div>";
      btn.addEventListener("click", onTarotClick);
      grid.appendChild(btn);
    }
  }

  function onTarotClick(ev) {
    if (tarotLocked) return;
    tarotLocked = true;
    var card = ev.currentTarget;
    var pairId = parseInt(card.getAttribute("data-pair"), 10) || 1;
    markSeen(pairId);
    state.pair = findPair(pairId);
    sfxFlip();

    var front = card.querySelector(".tarot-card__front");
    fillPortrait(front, state.pair, "bad").then(function () {
      card.classList.add("is-flipped");
      setTimeout(function () {
        showBadResult();
      }, 900);
    });
  }

  /* ---------- Экран 4: До ---------- */
  function showBadResult() {
    var pair = state.pair;
    $("badCharName").textContent = pair.badName;
    $("badCharTitle").textContent = pair.badTitle;
    $("badWitchComment").textContent = pair.badComment;
    fillPortrait($("badPortraitWrap"), pair, "bad");
    showScreen("screenBadResult");
  }

  /* ---------- Экран 5: характеристики ---------- */
  function startTraits() {
    state.traits = {};
    state.traitStep = 0;
    sfxTap();
    renderTraitStep();
    showScreen("screenTraits");
  }

  function renderTraitStep() {
    var b = branch();
    var steps = b.traitsSteps;
    var step = steps[state.traitStep];
    $("traitStepLabel").textContent = "ШАГ " + (state.traitStep + 1) + " ИЗ " + steps.length;
    $("traitQuestion").textContent = step.question;
    if (state.traitStep === 0) {
      $("traitWitchReply").textContent = b.traitIntroReply;
    }

    var dots = $("traitDots");
    dots.innerHTML = "";
    for (var i = 0; i < steps.length; i++) {
      var d = document.createElement("span");
      d.className = "step-dot" + (i < state.traitStep ? " is-done" : "") + (i === state.traitStep ? " is-current" : "");
      dots.appendChild(d);
    }

    var list = $("traitsList");
    list.innerHTML = "";
    step.options.forEach(function (opt) {
      var btn = document.createElement("button");
      btn.type = "button";
      btn.className = "trait-btn";
      btn.textContent = opt.text;
      btn.addEventListener("click", function () {
        onTraitPick(step, opt, btn);
      });
      list.appendChild(btn);
    });
  }

  var traitBusy = false;

  function onTraitPick(step, opt, btn) {
    if (traitBusy) return;
    traitBusy = true;
    btn.classList.add("is-picked");
    state.traits[step.key] = opt.text;
    $("traitWitchReply").textContent = opt.reply;
    sfxTap();
    setTimeout(function () {
      traitBusy = false;
      if (state.traitStep < branch().traitsSteps.length - 1) {
        state.traitStep += 1;
        renderTraitStep();
      } else {
        showConfirmPassport();
      }
    }, 820);
  }

  /* ---------- Экран 5.5: Паспорт подтверждения с печатью ПОДТВЕРЖДАЮ ---------- */
  var confirmBusy = false;

  function showConfirmPassport() {
    var b = branch();
    confirmBusy = false;
    state.bonus = pickRandom(b.bonusQuirks);
    $("confirmTitle").textContent = b.confirmTitle;
    $("confirmWitchNote").textContent = b.confirmNote;
    var sealBtn = $("btnConfirmOrder");
    sealBtn.classList.remove("is-stamped");

    var box = $("confirmRows");
    box.innerHTML = "";
    b.traitsSteps.forEach(function (step) {
      var wrap = document.createElement("div");
      wrap.className = "passport-row";
      wrap.innerHTML = "<dt>" + escapeHtml(step.label) + "</dt><dd>" + escapeHtml(state.traits[step.key] || "—") + "</dd>";
      box.appendChild(wrap);
    });
    var bonusRow = document.createElement("div");
    bonusRow.className = "passport-row";
    bonusRow.innerHTML = "<dt>Бонус Овцы</dt><dd>" + escapeHtml(state.bonus) + "</dd>";
    box.appendChild(bonusRow);

    showScreen("screenConfirm");
  }

  function onConfirmSealClick() {
    if (confirmBusy) return;
    confirmBusy = true;
    sfxStamp();
    $("btnConfirmOrder").classList.add("is-stamped");
    setTimeout(function () {
      confirmBusy = false;
      startOrb();
    }, 340);
  }

  /* ---------- Экран 6: шар ---------- */
  var RING_LEN = 2 * Math.PI * 108;

  function startOrb() {
    state.orbProgress = 0;
    state.orbDone = false;
    state.lastPointer = null;
    state.orbRubbing = false;
    $("orbTitle").textContent = DATA.orb.title;
    $("orbSub").textContent = DATA.orb.sub;
    $("orbWitchLine").textContent = DATA.orb.lines[0];
    $("orbHandHint").classList.remove("is-hidden");
    updateOrbUi();
    showScreen("screenOrb");
  }

  function updateOrbUi() {
    var p = Math.max(0, Math.min(100, state.orbProgress));
    $("orbPercent").textContent = Math.round(p) + "%";
    var fg = $("orbRingFg");
    fg.style.strokeDasharray = String(RING_LEN);
    fg.style.strokeDashoffset = String(RING_LEN * (1 - p / 100));
    var ball = $("orbBall");
    ball.style.filter = "brightness(" + (1 + p / 140) + ") saturate(" + (1 + p / 180) + ")";
    if (p > 0) {
      $("orbHandHint").classList.add("is-hidden");
    }
    var lines = DATA.orb.lines;
    var idx = Math.min(lines.length - 1, Math.floor((p / 100) * lines.length));
    $("orbWitchLine").textContent = lines[idx];
  }

  function addOrbProgress(amount) {
    if (state.orbDone) return;
    state.orbProgress = Math.min(100, state.orbProgress + amount);
    updateOrbUi();
    if (state.orbProgress >= 100) finishOrb();
  }

  function spawnSpark(x, y) {
    var box = $("orbSparkles");
    var rect = $("orbWrap").getBoundingClientRect();
    var s = document.createElement("span");
    s.className = "spark";
    s.style.left = (x - rect.left) + "px";
    s.style.top = (y - rect.top) + "px";
    s.style.setProperty("--dx", (Math.random() * 60 - 30) + "px");
    s.style.setProperty("--dy", (-20 - Math.random() * 50) + "px");
    box.appendChild(s);
    setTimeout(function () { if (s.parentNode) s.parentNode.removeChild(s); }, 750);
  }

  function onOrbPointerDown(e) {
    if (state.orbDone) return;
    state.orbRubbing = true;
    state.lastPointer = { x: e.clientX, y: e.clientY };
    addOrbProgress(4);
    spawnSpark(e.clientX, e.clientY);
    try { $("orbWrap").setPointerCapture(e.pointerId); } catch (err) {}
  }

  function onOrbPointerMove(e) {
    if (!state.orbRubbing || state.orbDone) return;
    if (!state.lastPointer) {
      state.lastPointer = { x: e.clientX, y: e.clientY };
      return;
    }
    var dx = e.clientX - state.lastPointer.x;
    var dy = e.clientY - state.lastPointer.y;
    var dist = Math.sqrt(dx * dx + dy * dy);
    state.lastPointer = { x: e.clientX, y: e.clientY };
    if (dist < 2) return;
    addOrbProgress(Math.min(6, dist * 0.085));
    if (Math.random() < 0.55) spawnSpark(e.clientX, e.clientY);
  }

  function onOrbPointerUp() {
    state.orbRubbing = false;
    state.lastPointer = null;
  }

  function finishOrb() {
    if (state.orbDone) return;
    state.orbDone = true;
    sfxMagic();
    var flash = $("orbFlash");
    flash.classList.remove("is-on");
    void flash.offsetWidth;
    flash.classList.add("is-on");
    setTimeout(function () {
      showFinal();
    }, 520);
  }

  /* ---------- Экран 7: финал ---------- */
  function pickRandom(arr) {
    return arr[Math.floor(Math.random() * arr.length)];
  }

  function showFinal() {
    var b = branch();
    var pair = state.pair;
    if (!state.bonus) state.bonus = pickRandom(b.bonusQuirks);
    $("finalEyebrow").textContent = b.finalEyebrow;
    $("finalCharName").textContent = pair.goodName;
    $("finalWitchComment").textContent = pair.goodComment || pickRandom(b.finalComments);
    $("passportSign").textContent = DATA.meta.signature;
    fillPortrait($("finalPortraitWrap"), pair, "good");
    renderPassport();
    showScreen("screenFinal");
  }

  function passportItems() {
    var pair = state.pair;
    var steps = branch().traitsSteps;
    var rows = [{ label: "Имя", value: pair.goodName }];
    steps.forEach(function (step) {
      rows.push({ label: step.label, value: state.traits[step.key] || "—" });
    });
    rows.push({ label: "Сюрприз", value: state.bonus });
    rows.push({ label: "Статус", value: "Единственный экземпляр" });
    rows.push({ label: "Совместимость", value: "Овца-колдунья одобряет" });
    return rows;
  }

  function renderPassport() {
    var box = $("passportRows");
    box.innerHTML = "";
    passportItems().forEach(function (row) {
      var wrap = document.createElement("div");
      wrap.className = "passport-row";
      wrap.innerHTML = "<dt>" + escapeHtml(row.label) + "</dt><dd>" + escapeHtml(row.value) + "</dd>";
      box.appendChild(wrap);
    });
  }

  /* ---------- Canvas: сохранение фото ---------- */
  function roundRect(ctx, x, y, w, h, r) {
    var rr = Math.min(r, w / 2, h / 2);
    ctx.beginPath();
    ctx.moveTo(x + rr, y);
    ctx.arcTo(x + w, y, x + w, y + h, rr);
    ctx.arcTo(x + w, y + h, x, y + h, rr);
    ctx.arcTo(x, y + h, x, y, rr);
    ctx.arcTo(x, y, x + w, y, rr);
    ctx.closePath();
  }

  function wrapText(ctx, text, maxWidth) {
    var words = String(text || "").split(/\s+/);
    var lines = [];
    var line = "";
    words.forEach(function (word) {
      var test = line ? line + " " + word : word;
      if (ctx.measureText(test).width > maxWidth && line) {
        lines.push(line);
        line = word;
      } else {
        line = test;
      }
    });
    if (line) lines.push(line);
    return lines;
  }

  function drawCover(ctx, img, x, y, w, h) {
    var ir = img.width / img.height;
    var r = w / h;
    var sx, sy, sw, sh;
    if (ir > r) {
      sh = img.height;
      sw = sh * r;
      sx = (img.width - sw) / 2;
      sy = 0;
    } else {
      sw = img.width;
      sh = sw / r;
      sx = 0;
      sy = (img.height - sh) / 2;
    }
    ctx.drawImage(img, sx, sy, sw, sh, x, y, w, h);
  }

  function drawPlaceholder(ctx, pair, kind, x, y, w, h) {
    var g = ctx.createLinearGradient(x, y, x, y + h);
    g.addColorStop(0, "#3a2158");
    g.addColorStop(1, "#10081c");
    ctx.fillStyle = g;
    ctx.fillRect(x, y, w, h);
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.font = Math.round(h * 0.28) + "px serif";
    ctx.fillStyle = "#f6cf6a";
    ctx.fillText(kind === "good" ? (pair.goodEmoji || "✨") : (pair.badEmoji || "🐑"), x + w / 2, y + h * 0.46);
    ctx.font = "600 " + Math.round(h * 0.055) + "px Montserrat, sans-serif";
    ctx.fillStyle = "#fff1cc";
    ctx.fillText(kind === "good" ? "Овца мечты" : "Версия судьбы", x + w / 2, y + h * 0.72);
  }

  function drawGoldFrame(ctx, x, y, w, h, r) {
    ctx.save();
    ctx.strokeStyle = "#f6cf6a";
    ctx.lineWidth = 6;
    roundRect(ctx, x, y, w, h, r);
    ctx.stroke();
    ctx.strokeStyle = "rgba(255, 240, 184, 0.55)";
    ctx.lineWidth = 2;
    roundRect(ctx, x + 10, y + 10, w - 20, h - 20, Math.max(8, r - 6));
    ctx.stroke();
    ctx.restore();
  }

  function paintBackground(ctx, w, h) {
    var g = ctx.createLinearGradient(0, 0, 0, h);
    g.addColorStop(0, "#24143c");
    g.addColorStop(0.55, "#1c102e");
    g.addColorStop(1, "#0e0817");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
    ctx.save();
    for (var i = 0; i < 70; i++) {
      var sx = (i * 97) % w;
      var sy = (i * 173) % h;
      ctx.fillStyle = "rgba(246, 207, 106," + (0.15 + (i % 5) * 0.08) + ")";
      ctx.beginPath();
      ctx.arc(sx, sy, 1.2 + (i % 3) * 0.6, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  function canvasToBlob(canvas) {
    return new Promise(function (resolve) {
      if (canvas.toBlob) {
        canvas.toBlob(function (blob) { resolve(blob); }, "image/png");
      } else {
        resolve(null);
      }
    });
  }

  var lastBlobUrl = null;
  var lastFile = null;

  function openSaveModal(blob, filename, title) {
    if (lastBlobUrl) URL.revokeObjectURL(lastBlobUrl);
    lastBlobUrl = URL.createObjectURL(blob);
    lastFile = new File([blob], filename, { type: "image/png" });
    $("savePreviewImg").src = lastBlobUrl;
    $("saveDownloadLink").href = lastBlobUrl;
    $("saveDownloadLink").setAttribute("download", filename);
    $("saveModalTitle").textContent = title || "Готово к сохранению";
    var shareBtn = $("btnShareNative");
    var canShare = !!(navigator.share && navigator.canShare && navigator.canShare({ files: [lastFile] }));
    shareBtn.hidden = !canShare;
    $("saveModal").hidden = false;
  }

  async function renderBadCard() {
    var pair = state.pair;
    var canvas = document.createElement("canvas");
    canvas.width = 1080;
    canvas.height = 1920;
    var ctx = canvas.getContext("2d");
    paintBackground(ctx, 1080, 1920);

    ctx.textAlign = "center";
    ctx.fillStyle = "#f6cf6a";
    ctx.font = "700 36px Montserrat, sans-serif";
    ctx.fillText("БРАЧНОЕ АГЕНТСТВО 2027", 540, 120);

    ctx.fillStyle = "#fff6df";
    ctx.font = "700 78px 'Cormorant Garamond', serif";
    ctx.fillText("ВЕРСИЯ СУДЬБЫ", 540, 215);

    var img = await loadImage(pair.badImg);
    var px = 90, py = 270, pw = 900, ph = 900;
    ctx.save();
    roundRect(ctx, px, py, pw, ph, 32);
    ctx.clip();
    if (img) drawCover(ctx, img, px, py, pw, ph);
    else drawPlaceholder(ctx, pair, "bad", px, py, pw, ph);
    ctx.restore();
    drawGoldFrame(ctx, px, py, pw, ph, 32);

    ctx.fillStyle = "#ffe9b0";
    ctx.font = "700 62px 'Cormorant Garamond', serif";
    ctx.fillText(pair.badName, 540, 1265);

    ctx.fillStyle = "#d8c9b0";
    ctx.font = "600 34px Montserrat, sans-serif";
    ctx.fillText(pair.badTitle, 540, 1325);

    ctx.fillStyle = "#fff4dc";
    ctx.font = "500 34px Montserrat, sans-serif";
    var lines = wrapText(ctx, pair.badComment, 900);
    lines.slice(0, 5).forEach(function (ln, i) {
      ctx.fillText(ln, 540, 1410 + i * 48);
    });

    ctx.fillStyle = "#f6cf6a";
    ctx.font = "italic 600 36px 'Cormorant Garamond', serif";
    ctx.fillText(DATA.meta.signature, 540, 1835);

    var blob = await canvasToBlob(canvas);
    if (blob) openSaveModal(blob, "versiya-sudby-2027.png", "Фото версии судьбы");
  }

  async function renderFinalPhoto() {
    var b = branch();
    var pair = state.pair;
    var canvas = document.createElement("canvas");
    canvas.width = 1080;
    canvas.height = 1920;
    var ctx = canvas.getContext("2d");
    paintBackground(ctx, 1080, 1920);

    ctx.textAlign = "center";
    ctx.fillStyle = "#f6cf6a";
    ctx.font = "700 34px Montserrat, sans-serif";
    ctx.fillText("КОЛЛЕКЦИЯ 2027", 540, 100);

    ctx.fillStyle = "#fff6df";
    ctx.font = "700 78px 'Cormorant Garamond', serif";
    ctx.fillText(b.wallpaperTitle, 540, 188);

    var img = await loadImage(pair.goodImg);
    var px = 120, py = 232, pw = 840, ph = 840;
    ctx.save();
    roundRect(ctx, px, py, pw, ph, 32);
    ctx.clip();
    if (img) drawCover(ctx, img, px, py, pw, ph);
    else drawPlaceholder(ctx, pair, "good", px, py, pw, ph);
    ctx.restore();
    drawGoldFrame(ctx, px, py, pw, ph, 32);

    /* Паспорт */
    var bx = 80, by = 1110, bw = 920, bh = 630;
    ctx.fillStyle = "rgba(20, 10, 34, 0.82)";
    roundRect(ctx, bx, by, bw, bh, 28);
    ctx.fill();
    ctx.strokeStyle = "rgba(246, 207, 106, 0.72)";
    ctx.lineWidth = 3;
    roundRect(ctx, bx, by, bw, bh, 28);
    ctx.stroke();

    ctx.fillStyle = "#f6cf6a";
    ctx.font = "700 40px 'Cormorant Garamond', serif";
    ctx.fillText("ПАСПОРТ ЭКЗЕМПЛЯРА 2027", 540, by + 56);

    var rows = passportItems();
    ctx.textAlign = "left";
    var y = by + 114;
    rows.forEach(function (row) {
      ctx.fillStyle = "#f6cf6a";
      ctx.font = "700 27px Montserrat, sans-serif";
      ctx.fillText(row.label, bx + 38, y);
      ctx.fillStyle = "#fff6e6";
      ctx.font = "500 27px Montserrat, sans-serif";
      var lines = wrapText(ctx, row.value, 580);
      lines.slice(0, 2).forEach(function (ln, i) {
        ctx.fillText(ln, bx + 280, y + i * 33);
      });
      y += Math.max(46, lines.slice(0, 2).length * 33 + 15);
    });

    ctx.textAlign = "center";
    ctx.save();
    ctx.translate(870, 1055);
    ctx.rotate(-0.12);
    ctx.strokeStyle = "rgba(220, 70, 70, 0.95)";
    ctx.lineWidth = 4;
    ctx.strokeRect(-150, -34, 300, 68);
    ctx.fillStyle = "#ffd6d6";
    ctx.font = "800 22px Montserrat, sans-serif";
    ctx.fillText(DATA.meta.stamp, 0, 8);
    ctx.restore();

    ctx.fillStyle = "#f6cf6a";
    ctx.font = "italic 600 36px 'Cormorant Garamond', serif";
    ctx.fillText(DATA.meta.signature, 540, 1845);

    var blob = await canvasToBlob(canvas);
    if (blob) openSaveModal(blob, "ideal-2027.png", "Сохранить фото");
  }

  /* ---------- Звезды на фоне ---------- */
  function startStars() {
    var canvas = $("starsCanvas");
    var ctx = canvas.getContext("2d");
    var stars = [];
    function resize() {
      canvas.width = window.innerWidth;
      canvas.height = window.innerHeight;
      stars = [];
      var n = Math.round((canvas.width * canvas.height) / 14000);
      for (var i = 0; i < n; i++) {
        stars.push({
          x: Math.random() * canvas.width,
          y: Math.random() * canvas.height,
          r: Math.random() * 1.6 + 0.3,
          a: Math.random(),
          s: 0.004 + Math.random() * 0.01
        });
      }
    }
    function tick() {
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      stars.forEach(function (st) {
        st.a += st.s;
        var alpha = 0.25 + Math.abs(Math.sin(st.a)) * 0.6;
        ctx.fillStyle = "rgba(246, 220, 160," + alpha + ")";
        ctx.beginPath();
        ctx.arc(st.x, st.y, st.r, 0, Math.PI * 2);
        ctx.fill();
      });
      requestAnimationFrame(tick);
    }
    window.addEventListener("resize", resize);
    resize();
    tick();
  }

  /* ---------- Модалки и события ---------- */
  function closeModal(id) {
    $(id).hidden = true;
  }

  function bind() {
    $("btnChooseGoat").addEventListener("click", function () { startBranch("goat"); });
    $("btnChooseSheep").addEventListener("click", function () { startBranch("sheep"); });
    $("btnSkipVideo").addEventListener("click", goToTarot);
    $("introVideo").addEventListener("playing", function () {
      $("introVideo").classList.add("is-visible");
    });
    $("introVideo").addEventListener("ended", function () {
      if ($("screenVideo").classList.contains("screen--active")) goToTarot();
    });

    $("btnStartTraits").addEventListener("click", startTraits);
    $("btnSaveBad").addEventListener("click", function () {
      sfxTap();
      renderBadCard();
    });

    $("btnConfirmOrder").addEventListener("click", onConfirmSealClick);

    var orb = $("orbWrap");
    orb.addEventListener("pointerdown", onOrbPointerDown);
    orb.addEventListener("pointermove", onOrbPointerMove);
    orb.addEventListener("pointerup", onOrbPointerUp);
    orb.addEventListener("pointercancel", onOrbPointerUp);
    orb.addEventListener("pointerleave", onOrbPointerUp);

    $("btnOrbBoost").addEventListener("click", function () {
      sfxTap();
      addOrbProgress(18);
      var rect = orb.getBoundingClientRect();
      spawnSpark(rect.left + rect.width / 2, rect.top + rect.height / 2);
    });

    $("btnSaveFinal").addEventListener("click", function () {
      sfxTap();
      renderFinalPhoto();
    });

    $("btnPlayAgain").addEventListener("click", function () {
      sfxTap();
      state.pair = null;
      state.traits = {};
      state.bonus = "";
      renderTarot();
      showScreen("screenTarot");
    });

    $("btnSound").addEventListener("click", function () {
      state.soundOn = !state.soundOn;
      syncSoundUi();
      if (state.soundOn) sfxTap();
    });

    $("btnExit").addEventListener("click", function () {
      $("exitModal").hidden = false;
    });
    $("btnExitToStart").addEventListener("click", function () {
      closeModal("exitModal");
      showScreen("screenIntro");
    });
    $("btnHome").addEventListener("click", function () {
      showScreen("screenIntro");
    });

    document.querySelectorAll("[data-close-modal]").forEach(function (el) {
      el.addEventListener("click", function () {
        closeModal(el.getAttribute("data-close-modal"));
      });
    });

    $("btnShareNative").addEventListener("click", function () {
      if (!lastFile || !navigator.share) return;
      navigator.share({ files: [lastFile], title: "Брачное агентство 2027" }).catch(function () {});
    });
  }

  function init() {
    if (!DATA) return;
    setupIntro();
    syncSoundUi();
    bind();
    startStars();
    showScreen("screenIntro");
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})();
