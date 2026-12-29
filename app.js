/* ============================================================================
 * БРАЧНОЕ АГЕНТСТВО 2027 — ОВЦА-КОЛДУНЬЯ (app.js)
 * Механика:
 * 1) Вход: «Козел мечты» (для женщин) / «Овца мечты» (для мужчин)
 * 2) Видео Овцы-колдуньи + кнопка «Вытянуть карту»
 * 3) 6 карт Таро рубашкой вверх (антиповтор через localStorage)
 * 4) Крупное фото «До» + «Нафеячить идеал!» / «Сохранить фото»
 * 5) 4 шага характеристик с репликами Овцы
 * 6) Паспорт заказа с глазами Овцы сверху и круглой печатью «ПОДТВЕРЖДАЮ»
 * 7) Потереть магический шар по кругу до 100%
 * 8) Крупное фото «После» + «Сохранить фото» + «Собрать еще раз» + Паспорт ниже
 *
 * Все тексты и пути к картинкам лежат в data.js.
 * ============================================================================ */

(function () {
  "use strict";

  (function stripQ(o) {
    if (!o || typeof o !== "object") return;
    Object.keys(o).forEach(function (k) {
      var v = o[k];
      if (typeof v === "string") { var t = v.trim(); if (t.charAt(0) === "«" && t.charAt(t.length - 1) === "»" && t.slice(1, -1).indexOf("«") < 0) o[k] = t.slice(1, -1); }
      else stripQ(v);
    });
  })([window.GAME_DATA, window.KOZYR]);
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
    "screenFinal",
    "screenPassport",
    "screenSpreadEnd",
    "screenThanks",
    "screenSpread"
  ];

  var FATE_KEY = "ovca_fate_2027";
  function loadFate() {
    try { return JSON.parse(localStorage.getItem(FATE_KEY) || "null"); } catch (e) { return null; }
  }
  function saveFate() {
    try { localStorage.setItem(FATE_KEY, JSON.stringify({ b: state.branchId, p: state.pair.id })); } catch (e) {}
  }
  function showScreen(id) {
    if (state.fateLocked && ["screenTarot", "screenBadResult", "screenTraits", "screenConfirm", "screenOrb"].indexOf(id) >= 0) id = "screenFinal";
    SCREENS.forEach(function (sid) {
      var el = $(sid);
      if (!el) return;
      el.classList.toggle("screen--active", sid === id);
    });
    $("btnHome").hidden = id === "screenIntro" || !!state.fateLocked;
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
      video.src = DATA.assets.introVideo + "?v=5";
    }
  }

  function startBranch(id) {
    /* Судьба уже выбрана: второй раз выбирать нельзя, открываем того же героя */
    if (state.fateLocked) { sfxTap(); showFinal(); return; }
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
    state.videoMode = "intro";
    $("videoCaption").classList.remove("kz-caption");
    $("videoCaption").textContent = state.branchId === "sheep" ? DATA.video.captionSheep : DATA.video.captionGoat;
    $("btnSkipVideo").querySelector(".btn-gold__text").textContent = DATA.video.skipButton;
    video.playsInline = true;
    video.setAttribute("playsinline", "");
    video.setAttribute("webkit-playsinline", "");
    video.muted = !state.soundOn;
    video.loop = false;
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
  /* Рубашка карт грузится заранее, при открытии игры */
  var backImg = new Image();
  var backReady = new Promise(function (resolve) {
    backImg.onload = function () { if (backImg.decode) backImg.decode().then(resolve, resolve); else resolve(); };
    backImg.onerror = resolve;
    backImg.src = "img/tarot_back.webp";
  });
  var tarotLocked = false;

  function renderTarot() {
    var b = branch();
    tarotLocked = true;
    $("tarotTitle").textContent = b.tarotTitle;
    $("tarotSub").textContent = (DATA.welcomeLines && DATA.welcomeLines.length) ? pickRandom(DATA.welcomeLines) : b.tarotSub;
    $("tarotHint").textContent = b.tarotHint;
    var grid = $("tarotGrid");
    grid.innerHTML = "";
    var seen = readSeen();

    /* Настоящее перемешивание колоды при каждом заходе */
    var order = [1, 2, 3, 4, 5, 6];
    for (var k = order.length - 1; k > 0; k--) {
      var r = Math.floor(Math.random() * (k + 1));
      var tmp = order[k];
      order[k] = order[r];
      order[r] = tmp;
    }

    var cards = [];
    for (var i = 0; i < 6; i++) {
      var num = order[i];
      var btn = document.createElement("button");
      btn.type = "button";
      btn.className = "tarot-card is-stack" + (seen.indexOf(num) >= 0 ? " is-seen" : "");
      btn.setAttribute("data-pair", String(num));
      btn.setAttribute("aria-label", "Карта Таро");
      /* Смещение к центру стопки: колонки 0,1,2 и ряды 0,1 */
      var col = i % 3;
      var row = Math.floor(i / 3);
      var dx = (1 - col) * 108;
      var dy = (row === 0 ? 54 : -54);
      var rot = (i - 2.5) * 3.5;
      btn.style.setProperty("--stack-x", dx + "%");
      btn.style.setProperty("--stack-y", dy + "%");
      btn.style.setProperty("--stack-rot", rot + "deg");
      btn.style.setProperty("--deal-delay", (i * 110) + "ms");
      btn.innerHTML =
        '<div class="tarot-card__inner">' +
          '<div class="tarot-card__face tarot-card__back"></div>' +
          '<div class="tarot-card__face tarot-card__front"></div>' +
        "</div>";
      btn.addEventListener("click", onTarotClick);
      grid.appendChild(btn);
      cards.push(btn);
    }

    /* Тасуем, когда рубашки уже видны (ждем не дольше 6 секунд) */
    var started = false;
    function begin() { if (!started) { started = true; shuffleAndDeal(cards); } }
    backReady.then(begin);
    setTimeout(begin, 6000);
  }

  function shuffleAndDeal(cards) {
    /* Анимация двойной тасовки (два заметных сдвига колоды) и веерной раскладки */
    setTimeout(function () {
      sfxFlip();
      cards.forEach(function (c, idx) {
        c.classList.add(idx % 2 === 0 ? "is-shuffle-a" : "is-shuffle-b");
      });
    }, 180);
    setTimeout(function () {
      cards.forEach(function (c) {
        c.classList.remove("is-shuffle-a", "is-shuffle-b");
      });
    }, 520);
    setTimeout(function () {
      sfxFlip();
      cards.forEach(function (c, idx) {
        c.classList.add(idx % 2 === 0 ? "is-shuffle-b" : "is-shuffle-a");
      });
    }, 760);
    setTimeout(function () {
      cards.forEach(function (c) {
        c.classList.remove("is-shuffle-a", "is-shuffle-b");
      });
    }, 1080);
    setTimeout(function () {
      sfxFlip();
      cards.forEach(function (c) {
        c.classList.remove("is-stack");
        c.classList.add("is-dealt");
      });
    }, 1260);
    setTimeout(function () {
      tarotLocked = false;
    }, 2050);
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
    if ($("badCharMotto")) $("badCharMotto").textContent = pair.badMotto || "";
    var saveBadText = $("btnSaveBadText");
    if (saveBadText) {
      saveBadText.textContent = state.branchId === "sheep" ? "СОХРАНИ ЛЮБИМУЮ ДО МАГИИ 💍" : "СОХРАНИ ЛЮБИМОГО ДО МАГИИ 💍";
    }
    fillPortrait($("badPortraitWrap"), pair, "bad");
    preloadPosterBlob(pair.badImg, pair.badName);
    preloadPhotoBlob(pair.goodImg);
    showScreen("screenBadResult");
  }

  /* ---------- Экран 5: характеристики ---------- */
  function startTraits() {
    state.traits = {};
    state.traitStep = 0;
    sfxTap();
    startOrb();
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
    var wrap = $("orbWrap");
    if (wrap) wrap.style.setProperty("--orb-glow", (p / 100).toFixed(3));
    if (p > 0) {
      $("orbHandHint").classList.add("is-hidden");
    }
    var lines = DATA.orb.lines;
    var idx = Math.min(lines.length - 1, Math.floor((p / 100) * lines.length));
    var ln = lines[idx];
    if (state.branchId === "sheep") ln = ln.replace("обычного козла", "обычной овцы");
    $("orbWitchLine").textContent = ln;
  }

  function addOrbProgress(amount) {
    if (state.orbDone) return;
    state.orbProgress = Math.min(100, state.orbProgress + amount);
    updateOrbUi();
    if (state.orbProgress >= 100) finishOrb();
  }

  function spawnSpark(x, y, aroundRim) {
    var box = $("orbSparkles");
    if (!box) return;
    var boxRect = box.getBoundingClientRect();
    var wrapRect = $("orbWrap").getBoundingClientRect();
    var px, py, dx, dy;
    if (aroundRim) {
      var angle = Math.random() * Math.PI * 2;
      var radius = wrapRect.width * (0.44 + Math.random() * 0.14);
      var cx = wrapRect.left + wrapRect.width / 2;
      var cy = wrapRect.top + wrapRect.height / 2;
      px = (cx + Math.cos(angle) * radius) - boxRect.left;
      py = (cy + Math.sin(angle) * radius) - boxRect.top;
      var dist = 36 + Math.random() * 68;
      dx = Math.cos(angle) * dist;
      dy = Math.sin(angle) * dist + (Math.random() * 24 - 8);
    } else {
      px = x - boxRect.left + (Math.random() * 22 - 11);
      py = y - boxRect.top + (Math.random() * 22 - 11);
      var a = Math.random() * Math.PI * 2;
      var d = 34 + Math.random() * 68;
      dx = Math.cos(a) * d;
      dy = Math.sin(a) * d;
    }
    var s = document.createElement("span");
    var r = Math.random();
    if (r < 0.36) {
      s.className = "spark spark--star";
      s.textContent = Math.random() < 0.5 ? "✦" : "✧";
      s.style.setProperty("--sz", (12 + Math.random() * 11).toFixed(0) + "px");
    } else if (r < 0.62) {
      s.className = "spark spark--violet";
      s.style.setProperty("--sz", (6 + Math.random() * 7).toFixed(0) + "px");
    } else {
      s.className = "spark";
      s.style.setProperty("--sz", (6 + Math.random() * 8).toFixed(0) + "px");
    }
    s.style.left = px + "px";
    s.style.top = py + "px";
    s.style.setProperty("--dx", dx.toFixed(1) + "px");
    s.style.setProperty("--dy", dy.toFixed(1) + "px");
    s.style.setProperty("--rot", (Math.random() * 220 - 110).toFixed(0) + "deg");
    var dur = 680 + Math.floor(Math.random() * 360);
    s.style.setProperty("--dur", dur + "ms");
    box.appendChild(s);
    setTimeout(function () { if (s.parentNode) s.parentNode.removeChild(s); }, dur + 60);
  }

  function spawnOrbBurst(count, x, y) {
    for (var i = 0; i < count; i++) {
      spawnSpark(x, y, i % 2 === 1 || x == null);
    }
  }

  function onOrbPointerDown(e) {
    if (state.orbDone) return;
    state.orbRubbing = true;
    $("orbWrap").classList.add("is-rubbing");
    state.lastPointer = { x: e.clientX, y: e.clientY };
    addOrbProgress(4);
    spawnOrbBurst(4, e.clientX, e.clientY);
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
    spawnSpark(e.clientX, e.clientY, false);
    if (Math.random() < 0.72) spawnSpark(e.clientX, e.clientY, true);
  }

  function onOrbPointerUp() {
    state.orbRubbing = false;
    state.lastPointer = null;
    if ($("orbWrap")) $("orbWrap").classList.remove("is-rubbing");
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

  function shortLine(t) {
    var s = String(t || "").replace(/^«|»$/g, "");
    var m = s.match(/^[^.!?…]+[.!?…]+/);
    return (m ? m[0].trim() : s);
  }

  function showFinal() {
    var b = branch();
    var pair = state.pair;
    if (!state.bonus) state.bonus = pickRandom(b.bonusQuirks);
    if ($("finalEyebrow")) $("finalEyebrow").textContent = b.finalEyebrow;
    if ($("finalCharName")) {
      var nm = String(pair.goodName || "").split(/\s+/);
      var sn = nm.slice(0, 2).join(" ");
      var el = $("finalCharName");
      el.textContent = sn;
      el.style.fontSize = "";
      setTimeout(function () {
        var fs = parseFloat(getComputedStyle(el).fontSize) || 30;
        var guard = 0;
        while (el.scrollWidth > el.clientWidth + 1 && fs > 16 && guard++ < 30) { fs -= 1; el.style.setProperty("font-size", fs + "px", "important"); }
      }, 30);
    }
    if ($("finalMottoBig")) $("finalMottoBig").textContent = pair.goodMotto || "";
    state.fateLocked = true;
    saveFate();
    if ($("passportSign")) $("passportSign").textContent = DATA.meta.signature;
    if ($("finalPortraitWrap")) fillPortrait($("finalPortraitWrap"), pair, "good");
    var saveBtnText = $("btnSaveFinal") && $("btnSaveFinal").querySelector(".btn-gold__text");
    if (saveBtnText) saveBtnText.textContent = state.branchId === "sheep" ? "Сохранить портрет любимой" : "Сохранить портрет любимого";
    showScreen("screenFinal");
  }

  /* ---------- Расклад «Козырь судьбы» ---------- */
  var KZ = window.KOZYR;
  var kz = { picked: [], opened: 0, busy: false };

  function kzParas(arr) {
    return arr.map(function (t) { return "<p>" + escapeHtml(t) + "</p>"; }).join("");
  }

  function openSpreadIntro() {
    var video = $("introVideo");
    state.videoMode = "spread";
    var cap = $("videoCaption");
    cap.classList.add("kz-caption");
    cap.innerHTML = kzParas([(state.branchId === "sheep" ? KZ.introShortSheep : KZ.introShortGoat) || KZ.introShort]);
    cap.scrollTop = 0;
    $("btnSkipVideo").querySelector(".btn-gold__text").textContent = "Разложить карты \u203a";
    showScreen("screenVideo");
    video.playsInline = true;
    video.muted = !state.soundOn;
    video.volume = 1;
    video.loop = true;
    try { if (video.readyState >= 1) video.currentTime = 0; } catch (e) {}
    var p = video.play();
    if (p && p.catch) p.catch(function () { video.muted = true; video.play().catch(function () {}); });
  }

  /* Нажатие листает на пол-экрана, удержание листает непрерывно */
  function bindDeckArrow(id, dir) {
    var btn = $(id), timer = null, raf = null, held = false;
    function stop() {
      clearTimeout(timer);
      if (raf) cancelAnimationFrame(raf);
      raf = null;
    }
    btn.addEventListener("pointerdown", function () {
      stop();
      held = false;
      timer = setTimeout(function () {
        held = true;
        var last = performance.now();
        (function step(now) {
          var t = now || last;
          $("spreadStrip").scrollLeft += dir * Math.max(1, (t - last) * 0.6);
          last = t;
          raf = requestAnimationFrame(step);
        })();
      }, 350);
    });
    ["pointerup", "pointerleave", "pointercancel"].forEach(function (n) { btn.addEventListener(n, stop); });
    btn.addEventListener("contextmenu", function (e) { e.preventDefault(); });
    btn.addEventListener("click", function () {
      if (held) { held = false; return; }
      var s = $("spreadStrip");
      s.scrollBy({ left: dir * s.clientWidth * 0.5, behavior: "smooth" });
    });
  }

  function kzShuffle() {
    var d = KZ.deck.map(function (c, i) { return i; });
    for (var i = d.length - 1; i > 0; i--) {
      var j = Math.floor(Math.random() * (i + 1));
      var t = d[i]; d[i] = d[j]; d[j] = t;
    }
    return d;
  }

  function kzSay(html) {
    var w = $("spreadWitch");
    w.classList.remove("kz-pop");
    void w.offsetWidth;
    w.innerHTML = html;
    w.classList.add("kz-pop");
  }

  function startSpread() {
    $("introVideo").loop = false;
    kz = { picked: [], opened: 0, busy: false, order: kzShuffle() };
    $("spreadTagline").textContent = KZ.tagline;
    kzSay("<p>Выбери пять карт: каждая ляжет на свое место в раскладе.</p>");
    var slots = $("spreadSlots");
    slots.innerHTML = KZ.positions.map(function (p, i) {
      return '<button type="button" class="kz-slot kz-slot--p' + (i + 1) + '" data-i="' + i + '">' +
        '<span class="kz-slot__card"><span class="kz-slot__inner">' +
        '<span class="kz-face kz-face--back"></span><span class="kz-face kz-face--front"></span>' +
        '</span><span class="kz-slot__num">' + (i + 1) + '</span></span>' +
        '<span class="kz-slot__label">' + escapeHtml(p.name) + '</span></button>';
    }).join("");
    Array.prototype.forEach.call(slots.querySelectorAll(".kz-slot"), function (b) {
      b.addEventListener("click", function () { onSlotClick(+b.getAttribute("data-i")); });
    });
    var strip = $("spreadStrip");
    strip.innerHTML = "";
    kz.order.forEach(function (ci, ix) {
      var b = document.createElement("button");
      b.type = "button";
      b.className = "kz-card";
      b.style.setProperty("--i", ix);
      b.setAttribute("aria-label", "Карта");
      b.addEventListener("click", function () { onDeckPick(b, ci); });
      strip.appendChild(b);
    });
    $("spreadDeckWrap").hidden = false;
    $("spreadReading").hidden = true;
    $("spreadReading").innerHTML = "";
    $("spreadActions").hidden = true;
    strip.classList.add("kz-strip--pile");
    strip.scrollLeft = 0;
    showScreen("screenSpread");
    KZ.deck.forEach(function (c) { var im = new Image(); im.src = c.img; });
    setTimeout(function () {
      strip.classList.add("kz-strip--shuffle");
      sfxMagic();
      setTimeout(function () {
        strip.classList.remove("kz-strip--shuffle");
        strip.classList.remove("kz-strip--pile");
      }, 900);
    }, 250);
  }

  function onDeckPick(btn, ci) {
    if (kz.busy || kz.picked.length >= 5 || btn.classList.contains("is-taken")) return;
    kz.busy = true;
    var k = kz.picked.length;
    kz.picked.push(ci);
    var slot = $("spreadSlots").children[k];
    var target = slot.querySelector(".kz-slot__card");
    var a = btn.getBoundingClientRect(), b = target.getBoundingClientRect();
    var fly = document.createElement("div");
    fly.className = "kz-fly";
    fly.style.left = a.left + "px";
    fly.style.top = a.top + "px";
    fly.style.width = a.width + "px";
    fly.style.height = a.height + "px";
    document.body.appendChild(fly);
    btn.classList.add("is-taken");
    sfxFlip();
    requestAnimationFrame(function () {
      requestAnimationFrame(function () {
        fly.style.transform = "translate(" + (b.left - a.left) + "px," + (b.top - a.top) + "px) scale(" + (b.width / a.width) + "," + (b.height / a.height) + ")";
      });
    });
    setTimeout(function () {
      if (fly.parentNode) fly.parentNode.removeChild(fly);
      slot.classList.add("is-filled");
      kz.busy = false;
      var left = 5 - kz.picked.length;
      if (left > 0) {
        kzSay("<p>" + (left === 4 ? "Есть первая! " : "") + "Осталось выбрать: " + left + ".</p>");
      } else {
        $("spreadDeckWrap").hidden = true;
        kzReadyNext();
      }
    }, 620);
  }

  function kzReadyNext() {
    var i = kz.opened;
    var slots = $("spreadSlots").children;
    Array.prototype.forEach.call(slots, function (s, j) { s.classList.toggle("is-next", j === i); });
    kzSay("<p>" + escapeHtml(KZ.positions[i].phrase) + "</p><p class=\"kz-tap\">Нажми на карту № " + (i + 1) + ", чтобы открыть</p>");
  }

  function kzRenderReading(i) {
    var c = KZ.deck[kz.picked[i]];
    var p = KZ.positions[i];
    var r = $("spreadReading");
    r.hidden = false;
    r.innerHTML =
      '<button type="button" class="kz-reading__close" aria-label="Свернуть">&#10005;</button>' +
      '<div class="kz-reading__pos">' + escapeHtml(p.name) + '</div>' +
      '<div class="kz-reading__body"><img class="kz-reading__img" src="' + c.img + '" alt="' + escapeHtml(c.name) + '">' +
      '<div><h3 class="kz-reading__name">' + escapeHtml(c.name) + '</h3></div></div>' +
      '<p class="kz-reading__text">' + escapeHtml(c.t[i]) + '</p>';
    r.querySelector(".kz-reading__close").addEventListener("click", function () { r.hidden = true; });
    if (r.parentNode !== document.body) document.body.appendChild(r);
    r.scrollTop = 0;
    r.classList.remove("kz-pop"); void r.offsetWidth; r.classList.add("kz-pop");
  }

  function onSlotClick(i) {
    if (kz.busy || kz.picked.length < 5) return;
    var slot = $("spreadSlots").children[i];
    if (slot.classList.contains("is-open")) { sfxTap(); kzRenderReading(i); return; }
    if (i !== kz.opened) return;
    kz.busy = true;
    var c = KZ.deck[kz.picked[i]];
    var front = slot.querySelector(".kz-face--front");
    front.style.backgroundImage = "url('" + c.img + "')";
    slot.classList.remove("is-next");
    slot.classList.add("is-open");
    sfxMagic();
    setTimeout(function () {
      kzRenderReading(i);
      kz.opened++;
      kz.busy = false;
      if (kz.opened < 5) {
        kzReadyNext();
      } else {
        kzSay("<p>Все пять карт открыты. Нажми на любую, чтобы перечитать.</p>");
        $("spreadFinal").innerHTML = kzParas(KZ.final);
        $("spreadActions").hidden = false;
        state.spreadDone = true;
      }
    }, 650);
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
    if (!box) return;
    box.innerHTML = "";
    passportItems().forEach(function (row) {
      var wrap = document.createElement("div");
      wrap.className = "passport-row";
      wrap.innerHTML = "<dt>" + escapeHtml(row.label) + "</dt><dd>" + escapeHtml(row.value) + "</dd>";
      box.appendChild(wrap);
    });
  }

  var FP_KEYS = ["Чем взял", "Побочный эффект для тебя", "Твоя роль рядом", "Предсказание тебе"];
  var fp = { rows: [], i: 0, done: false };

  function openPassport() {
    var P = DATA.passport, pair = state.pair;
    $("fpTitle").textContent = P.title;
    $("fpSub").textContent = state.branchId === "sheep" ? "НА КОГО ТЫ ПОПАЛСЯ И ЧТО ТЕПЕРЬ БУДЕТ" : "НА КОГО ТЫ ПОПАЛАСЬ И ЧТО ТЕПЕРЬ БУДЕТ";
    $("fpName").textContent = pair.goodName;
    $("fpStampTitle").textContent = P.stampTitle;
    $("fpStampSub").textContent = P.stampSub;
    $("fpStamp").hidden = true;
    $("fpStamp").classList.remove("is-slam");
    $("fpWitch").hidden = true;
    $("fpRows").innerHTML = "";
    fp.rows = (pair.passport || []).filter(function (r) { return FP_KEYS.indexOf(r[0]) >= 0; });
    fp.i = 0; fp.done = false; fp.opened = false;
    $("fpSheepSay").textContent = shortLine(pair.goodComment || pickRandom(branch().finalComments));
    $("fpSheep").classList.remove("is-small");
    $("fpBox").hidden = true;
    $("btnPassportNextText").textContent = "Открыть паспорт судьбы \u203a";
    showScreen("screenPassport");
  }

  function passportNext() {
    if (fp.done) { sfxTap(); openSpreadIntro(); return; }
    if (!fp.opened) {
      fp.opened = true;
      $("fpSheep").classList.add("is-small");
      $("fpBox").hidden = false;
      $("btnPassportNextText").textContent = "Открыть строку \u203a";
    }
    if (fp.i < fp.rows.length) {
      var r = fp.rows[fp.i++].slice();
      if (r[0] === "Чем взял") r[0] = state.branchId === "sheep" ? "Чем она тебя взяла" : "Чем он тебя взял";
      var w = document.createElement("div");
      w.className = "fp-row";
      w.innerHTML = "<dt>" + escapeHtml(r[0]) + "</dt><dd>" + escapeHtml(r[1]) + "</dd>";
      $("fpRows").appendChild(w);
      sfxFlip();
      var sc = $("passportScroll");
      setTimeout(function () { w.scrollIntoView({ behavior: "smooth", block: "nearest" }); }, 60);
      if (fp.i === fp.rows.length) $("btnPassportNextText").textContent = "Поставить печать \u203a";
      return;
    }
    var st = $("fpStamp");
    st.hidden = false;
    void st.offsetWidth;
    st.classList.add("is-slam");
    sfxStamp();
    fp.done = true;
    $("btnPassportNextText").textContent = "Дальше \u203a";
    setTimeout(function () { st.scrollIntoView({ behavior: "smooth", block: "nearest" }); }, 300);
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

  var blobCache = {};

  function preloadPhotoBlob(imgPath) {
    if (!imgPath || blobCache[imgPath]) return;
    fetch(assetUrl(imgPath))
      .then(function (r) { return r.ok ? r.blob() : null; })
      .then(function (b) { if (b) blobCache[imgPath] = b; })
      .catch(function () {});
  }

  function renderPosterCanvas(img, caption) {
    var w = img.naturalWidth || 1080;
    var h = img.naturalHeight || 1600;
    var canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    var ctx = canvas.getContext("2d");
    ctx.drawImage(img, 0, 0, w, h);

    /* Нижний плакатный градиент чуть выше (42% высоты кадра) от темного к полной прозрачности */
    var gradTop = Math.round(h * 0.58);
    var grad = ctx.createLinearGradient(0, gradTop, 0, h);
    grad.addColorStop(0, "rgba(10, 5, 18, 0)");
    grad.addColorStop(0.45, "rgba(10, 5, 18, 0.52)");
    grad.addColorStop(1, "rgba(10, 5, 18, 0.92)");
    ctx.fillStyle = grad;
    ctx.fillRect(0, gradTop, w, h - gradTop);

    /* Крупная размашистая плакатная подпись внизу кадра */
    if (caption) {
      var fontSize = Math.round(w * 0.088);
      ctx.save();
      ctx.font = "italic 700 " + fontSize + "px Georgia, \"Times New Roman\", serif";
      ctx.textAlign = "center";
      ctx.textBaseline = "bottom";

      var maxW = w * 0.88;
      var words = String(caption).split(" ");
      var lines = [];
      var cur = "";
      for (var i = 0; i < words.length; i++) {
        var test = cur ? (cur + " " + words[i]) : words[i];
        if (ctx.measureText(test).width > maxW && cur) {
          lines.push(cur);
          cur = words[i];
        } else {
          cur = test;
        }
      }
      if (cur) lines.push(cur);

      var lineH = Math.round(fontSize * 1.18);
      var bottomY = Math.round(h * 0.925);
      for (var li = lines.length - 1; li >= 0; li--) {
        var y = bottomY - (lines.length - 1 - li) * lineH;
        ctx.shadowColor = "rgba(0, 0, 0, 0.85)";
        ctx.shadowBlur = Math.round(fontSize * 0.32);
        ctx.shadowOffsetY = Math.round(fontSize * 0.06);
        ctx.fillStyle = "#fff4d4";
        ctx.fillText(lines[li], w / 2, y);
      }
      ctx.restore();
    }
    return canvas;
  }

  function preloadPosterBlob(imgPath, caption) {
    var key = "poster:" + imgPath + "|" + (caption || "");
    if (!imgPath || blobCache[key]) return;
    loadImage(imgPath).then(function (img) {
      if (!img) return;
      var canvas = renderPosterCanvas(img, caption);
      canvas.toBlob(function (blob) {
        if (blob) blobCache[key] = blob;
      }, "image/jpeg", 0.94);
    });
  }

  async function savePosterPhoto(imgPath, caption, filename, title) {
    var key = "poster:" + imgPath + "|" + (caption || "");
    var blob = blobCache[key] || null;
    if (!blob) {
      var img = await loadImage(imgPath);
      if (!img) return;
      var canvas = renderPosterCanvas(img, caption);
      blob = await new Promise(function (resolve) {
        canvas.toBlob(resolve, "image/jpeg", 0.94);
      });
    }
    if (!blob) return;
    blobCache[key] = blob;

    var file = null;
    try { file = new File([blob], filename, { type: "image/jpeg" }); } catch (e) {}

    if (file && navigator.canShare && navigator.canShare({ files: [file] })) {
      try {
        await navigator.share({ files: [file] });
        return;
      } catch (e) {
        if (e && e.name === "AbortError") return;
      }
    }
    openSaveModal(blob, filename, title);
  }

  function openSaveModal(blob, filename, title) {
    if (lastBlobUrl) URL.revokeObjectURL(lastBlobUrl);
    lastBlobUrl = URL.createObjectURL(blob);
    $("savePreviewImg").src = lastBlobUrl;
    $("saveDownloadLink").href = lastBlobUrl;
    $("saveDownloadLink").setAttribute("download", filename);
    $("saveModalTitle").textContent = title || "Сохранить фото";
    $("saveModal").hidden = false;
  }

  async function saveCleanPhoto(imgPath, filename, title) {
    var blob = blobCache[imgPath] || null;
    if (!blob) {
      try {
        var res = await fetch(assetUrl(imgPath));
        if (res.ok) blob = await res.blob();
      } catch (e) {}
    }
    if (!blob) {
      var img = await loadImage(imgPath);
      if (!img) return;
      var canvas = document.createElement("canvas");
      canvas.width = img.naturalWidth || 1080;
      canvas.height = img.naturalHeight || 1920;
      var ctx = canvas.getContext("2d");
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      blob = await new Promise(function (resolve) {
        canvas.toBlob(resolve, "image/jpeg", 0.94);
      });
    }
    if (!blob) return;
    blobCache[imgPath] = blob;

    var mime = blob.type || "image/jpeg";
    var file = null;
    try { file = new File([blob], filename, { type: mime }); } catch (e) {}

    /* Как в «Печеньках»: на iPhone/телефоне в 1 клик открываем системное сохранение прямо в «Фото» */
    if (file && navigator.canShare && navigator.canShare({ files: [file] })) {
      try {
        await navigator.share({ files: [file] });
        return;
      } catch (e) {
        if (e && e.name === "AbortError") return;
      }
    }

    /* На компьютере — сразу скачиваем файл в 1 клик */
    var iOS = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
    if (!iOS) {
      var url = URL.createObjectURL(blob);
      var a = document.createElement("a");
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(function () { URL.revokeObjectURL(url); }, 3000);
      return;
    }

    /* Запасной вариант только для старых браузеров без системного сохранения */
    openSaveModal(blob, filename, title);
  }

  async function renderBadCard() {
    var pair = state.pair;
    if (!pair) return;
    var name = state.branchId === "sheep" ? "lubimaya-do-2027.jpg" : "lubimyy-do-2027.jpg";
    var title = state.branchId === "sheep" ? "Фото любимой" : "Фото любимого";
    await saveCleanPhoto(pair.badImg, name, title);
  }

  async function renderFinalPhoto() {
    var pair = state.pair;
    if (!pair) return;
    var name = state.branchId === "sheep" ? "lubimaya-2027.jpg" : "lubimyy-2027.jpg";
    var title = state.branchId === "sheep" ? "Фото любимой" : "Фото любимого";
    await saveCleanPhoto(pair.goodImg, name, title);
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
    $("screenVideo").addEventListener("click", function () {
      var v = $("introVideo");
      if (state.soundOn && v.muted) { v.muted = false; v.volume = 1; }
    });
    $("btnSkipVideo").addEventListener("click", function () {
      if (state.videoMode === "spread") startSpread(); else goToTarot();
    });
    $("btnGoPassport").addEventListener("click", function () { sfxTap(); openPassport(); });
    bindDeckArrow("kzLeft", -1);
    bindDeckArrow("kzRight", 1);
    $("spreadStrip").addEventListener("wheel", function (e) {
      if (Math.abs(e.deltaY) <= Math.abs(e.deltaX)) return;
      e.preventDefault();
      this.scrollLeft += e.deltaMode === 1 ? e.deltaY * 30 : e.deltaY;
    }, { passive: false });
    $("btnSpreadNext").addEventListener("click", function () { sfxTap(); $("spreadReading").hidden = true; showScreen("screenSpreadEnd"); });
    $("btnToThanks").addEventListener("click", function () { sfxTap(); showScreen("screenThanks"); });
    $("btnPassportNext").addEventListener("click", function () { passportNext(); });
    $("introVideo").addEventListener("playing", function () {
      $("introVideo").classList.add("is-visible");
    });
    $("introVideo").addEventListener("ended", function () {
      if ($("screenVideo").classList.contains("screen--active") && state.videoMode !== "spread") goToTarot();
    });

    $("btnStartTraits").addEventListener("click", startTraits);
    $("btnSaveBad").addEventListener("click", function () {
      sfxTap();
      if (!state.pair) return;
      var label = state.branchId === "sheep" ? "Сохранить любимую до магии" : "Сохранить любимого до магии";
      savePosterPhoto(state.pair.badImg, state.pair.badName, "lyubimiy-do-magii-2027.jpg", label);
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
      spawnOrbBurst(10);
      var rect = orb.getBoundingClientRect();
      spawnSpark(rect.left + rect.width / 2, rect.top + rect.height / 2);
    });

    $("btnSaveFinal").addEventListener("click", function () {
      sfxTap();
      renderFinalPhoto();
    });


    $("btnSound").addEventListener("click", function () {
      state.soundOn = !state.soundOn;
      syncSoundUi();
      if (state.soundOn) sfxTap();
    });

    $("btnExit").addEventListener("click", function () {
      /* До выбора героя: на главный экран. После расклада: разложить карты еще раз */
      var again = !!(state.fateLocked && state.spreadDone);
      $("btnExitToStart").hidden = !!state.fateLocked && !again;
      $("btnExitToStart").querySelector(".btn-gold__text").textContent = again ? "Разложить карты еще раз" : "На главный экран";
      if (state.fateLocked) $("exitModal").querySelector(".modal-tip").textContent =
        (state.branchId === "sheep" ? "Спутница выбрана" : "Спутник выбран") + ", их так часто не меняют." + (again ? " А вот расклад доступен." : "");
      $("exitModal").hidden = false;
    });
    $("btnExitToStart").addEventListener("click", function () {
      closeModal("exitModal");
      if (state.fateLocked) { sfxTap(); startSpread(); return; }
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
  }

  function init() {
    if (!DATA) return;
    setupIntro();
    syncSoundUi();
    bind();
    startStars();
    if (/[?&]reset=1/.test(location.search)) { try { localStorage.removeItem(FATE_KEY); } catch (e) {} }
    var f = loadFate();
    if (f && DATA.branches[f.b]) {
      state.branchId = f.b;
      state.pair = findPair(f.p);
      showFinal();
      return;
    }
    showScreen("screenIntro");
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})();
