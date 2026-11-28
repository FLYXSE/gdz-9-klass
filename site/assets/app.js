/* ГДЗ 9 класс — офлайн-плеер. Работает от file://, без единого внешнего запроса. */
(function () {
  "use strict";

  var DATA = window.GDZ_DATA;
  if (!DATA) {
    document.getElementById("main").innerHTML =
      '<div class="empty">Нет данных. Запусти <code>scraper/build.py</code>, чтобы собрать <code>site/data/gdz-data.js</code>.</div>';
    return;
  }

  var $ = function (sel, root) { return (root || document).querySelector(sel); };
  var $$ = function (sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); };

  var esc = function (s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  };

  var plural = function (n, forms) { // [1, few, many]
    var a = Math.abs(n) % 100, b = a % 10;
    if (a > 10 && a < 20) return forms[2];
    if (b > 1 && b < 5) return forms[1];
    if (b === 1) return forms[0];
    return forms[2];
  };

  /* ---------- хранилище ---------- */
  var store = {
    get: function (k, d) { try { var v = localStorage.getItem(k); return v === null ? d : JSON.parse(v); } catch (e) { return d; } },
    set: function (k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} }
  };

  /* ---------- индекс ---------- */
  var books = DATA.books;
  var bookById = {};
  var flatByBook = {};      // bookId -> [{ n, f, dir, label, sIdx, i }]

  books.forEach(function (b) {
    bookById[b.id] = b;
    var flat = [];
    b.sections.forEach(function (sec, sIdx) {
      sec._offset = flat.length;
      sec.items.forEach(function (it) {
        flat.push({ n: it.n, f: it.f, dir: sec.dir, label: sec.label, sIdx: sIdx, i: flat.length, book: b.id });
      });
    });
    flatByBook[b.id] = flat;
    b._flat = flat;
    b._sheets = flat.reduce(function (a, r) { return a + r.f.length; }, 0);
  });

  var subjectById = {};
  DATA.subjects.forEach(function (s) { subjectById[s.id] = s; });

  /* Предметные знаки: линейные иконки (inline SVG — офлайн, без внешних запросов).
     Языковые предметы — буквенные маркеры, как в языковых переключалках. */
  var SUBJECT_ICONS = {
    algebra:
      '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M18 7V4H6l6 8-6 8h12v-3"/></svg>',
    geometrija:
      '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 4.5 4.5 19.5h15Z"/></svg>',
    fizika:
      '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="1.4" fill="currentColor" stroke="none"/><ellipse cx="12" cy="12" rx="9.5" ry="3.8" transform="rotate(45 12 12)"/><ellipse cx="12" cy="12" rx="9.5" ry="3.8" transform="rotate(135 12 12)"/></svg>',
    himiya:
      '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 3h6M10 3v5.2a2 2 0 0 1-.2.9L5.6 17a1.8 1.8 0 0 0 1.6 2.7h9.6a1.8 1.8 0 0 0 1.6-2.7l-4.2-7.9a2 2 0 0 1-.2-.9V3"/><path d="M7.5 14.5h9"/></svg>',
    biologija:
      '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 21v-8"/><path d="M12 13c0-3.6-2.6-5.5-7-5.5 0 4.2 2.6 5.5 7 5.5Z"/><path d="M12 10.5c0-2.9 2.1-4.5 5.5-4.5 0 3.4-2.1 4.5-5.5 4.5Z"/></svg>',
    geografija:
      '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9.5"/><path d="M12 2.5a14 14 0 0 0 0 19 14 14 0 0 0 0-19Z"/><path d="M2.5 12h19"/></svg>',
    obshchestvo:
      '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m5 14 2.5-6 2.5 6c-.8.6-1.6.9-2.5.9s-1.7-.3-2.5-.9Z"/><path d="m14 14 2.5-6 2.5 6c-.8.6-1.6.9-2.5.9s-1.7-.3-2.5-.9Z"/><path d="M12 4v16M7 20h10M3.5 7H6c1.5 0 4-1 6-2 2 1 4.5 2 6 2h2.5"/></svg>'
  };
  var subjectMark = function (s) {
    return SUBJECT_ICONS[s.id] || '<span class="subject-mark">' + esc(s.icon) + "</span>";
  };

  /* живописный ночной ландшафт для hero — луна над городом, луг с цветами */
  var HERO_LANDSCAPE =
    '<div class="hero-land" aria-hidden="true">' +
    '<svg viewBox="0 0 1200 120" preserveAspectRatio="xMidYMax slice">' +
    '<defs><linearGradient id="hl-sky" x1="0" y1="0" x2="0" y2="1">' +
    '<stop offset="0" stop-color="#0081c0"/><stop offset="1" stop-color="#1f1f29"/>' +
    "</linearGradient></defs>" +
    '<rect width="1200" height="120" fill="url(#hl-sky)"/>' +
    '<circle cx="880" cy="34" r="30" fill="#fefffc" opacity=".12"/>' +
    '<circle cx="880" cy="34" r="20" fill="#fefffc" opacity=".85"/>' +
    '<path d="M0 74 L40 74 44 66 78 66 82 74 120 74 124 60 130 60 130 74 170 74 ' +
    "176 58 200 58 204 74 250 74 254 64 262 58 270 64 274 74 330 74 336 62 356 62 362 74 " +
    "420 74 424 60 448 60 452 74 520 74 526 56 546 56 552 74 600 74 604 66 612 66 616 74 " +
    "680 74 686 58 706 58 712 74 760 74 764 64 772 64 776 74 840 74 846 60 866 60 872 74 " +
    "930 74 934 66 942 66 946 74 1000 74 1004 58 1024 58 1030 74 1090 74 1094 64 1102 64 1106 74 " +
    "1150 74 1156 60 1164 60 1168 74 1200 74 1200 120 0 120 Z\" fill=\"#282834\" opacity=\".55\"/>" +
    '<path d="M0 96 L60 96 66 84 84 84 90 96 130 96 136 78 152 78 158 96 210 96 216 86 228 86 234 96 ' +
    "300 96 306 80 318 72 330 80 336 96 400 96 406 84 424 84 430 96 500 96 508 78 522 78 528 96 " +
    "600 96 606 86 620 86 626 96 700 96 706 80 722 80 728 96 800 96 806 84 824 84 830 96 " +
    "900 96 906 78 918 78 924 96 990 96 996 86 1010 86 1016 96 1080 96 1086 80 1098 80 1104 96 " +
    "1160 96 1166 86 1178 86 1184 96 1200 96 1200 120 0 120 Z\" fill=\"#1f1f29\" opacity=\".92\"/>" +
    '<path d="M0 112 Q150 106 300 112 T600 112 T900 112 T1200 112 L1200 120 0 120 Z" fill="#141420"/>' +
    '<g fill="#41a1cf"><circle cx="180" cy="113" r="2"/><circle cx="420" cy="115" r="2"/>' +
    '<circle cx="660" cy="112" r="2"/><circle cx="900" cy="115" r="2"/><circle cx="1110" cy="113" r="2"/></g>' +
    '<g fill="#fefffc" opacity=".8"><circle cx="90" cy="115" r="1.6"/><circle cx="330" cy="113" r="1.6"/>' +
    '<circle cx="540" cy="116" r="1.6"/><circle cx="780" cy="113" r="1.6"/><circle cx="1010" cy="115" r="1.6"/></g>' +
    "</svg></div>";

  /* обложки для «полки» на главной */
  var HERO_BOOKS = ["anglijskij-jazyk-9-klass", "fizika-9-klass", "himija-9-klass",
                    "geometrija-9-klass", "russkij-jazyk-9-klass"];

  // полная фраза заголовком, короткая — списком в плитках предмета
  var bookTitle = function (b) { return b.title; };
  var shortName = function (b) {
    var m = b.title.match(/[—-]\s*(.+)$/);
    return m ? m[1].trim() : b.title.replace(/^ГДЗ по /, "").replace(/^Решебник (к|по) /, "");
  };

  /* ---------- тема ---------- */
  var applyTheme = function (t) {
    document.documentElement.setAttribute("data-theme", t);
    store.set("gdz.theme", t);
  };
  applyTheme(store.get("gdz.theme",
    window.matchMedia && matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light"));
  $("#theme").addEventListener("click", function () {
    applyTheme(document.documentElement.getAttribute("data-theme") === "dark" ? "light" : "dark");
  });

  /* ---------- роутинг ---------- */
  var route = { view: "home", id: null, num: null };

  var parseHash = function () {
    var raw = decodeURIComponent(location.hash.replace(/^#\/?/, ""));
    var sec = null;
    var qi = raw.indexOf("?");
    if (qi >= 0) {
      var qs = raw.slice(qi + 1);
      raw = raw.slice(0, qi);
      var m = qs.match(/sec=(\d+)/);
      if (m) sec = Number(m[1]);
    }
    var p = raw.split("/").filter(Boolean);
    if (!p.length) return { view: "home", sec: null, i: null };
    if (p[0] === "s" && p[1]) return { view: "subject", id: p[1], sec: null, i: null };
    if (p[0] === "b" && p[1]) {
      var i = p[2] != null && /^\d+$/.test(p[2]) ? Number(p[2]) : null;
      return { view: "book", id: p[1], i: i, sec: sec };
    }
    return { view: "home", sec: null, i: null };
  };

  var go = function (hash) {
    if (location.hash === hash) render();
    else location.hash = hash;
  };

  /* ---------- toast ---------- */
  var toastTimer;
  var toast = function (msg) {
    var t = $("#toast");
    t.textContent = msg;
    t.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { t.hidden = true; }, 2200);
  };

  /* ---------- топбар / сайдбар ---------- */
  function renderSidebar(activeSubject) {
    var html = DATA.subjects.map(function (s) {
      var n = s.books.length;
      return '<a class="subject' + (activeSubject === s.id ? " is-active" : "") +
        '" href="#/s/' + esc(s.id) + '">' +
        '<span class="subject-ico">' + subjectMark(s) + "</span>" +
        '<span class="subject-name">' + esc(s.name) + "</span>" +
        '<span class="subject-count num">' + s.answers + "</span></a>";
    }).join("");
    $("#subjects").innerHTML = html;

    var t = DATA.meta.totals;
    $("#totals").innerHTML = "<b>" + t.answers + "</b> " + plural(t.answers, ["номер", "номера", "номеров"]) +
      " · <b>" + t.images + "</b> " + plural(t.images, ["скан", "скана", "сканов"]) +
      " · <b>" + t.books + "</b> " + plural(t.books, ["учебник", "учебника", "учебников"]);
    $("#generated").textContent = "собрано " + DATA.meta.generated;
  }

  /* ---------- дом ---------- */
  function renderHome(q) {
    var main = $("#main");
    var t = DATA.meta.totals;
    var out = "";

    if (q) {
      var hits = books.filter(function (b) {
        var hay = (bookTitle(b) + " " + b.authors + " " + (subjectById[b.subject] || {}).name).toLowerCase();
        return hay.indexOf(q.toLowerCase()) >= 0;
      });
      out += '<h2 class="block">Учебники по запросу «' + esc(q) + '» — ' + hits.length + "</h2>";
      out += hits.length ? '<div class="grid grid_books">' + hits.map(bookCard).join("") + "</div>"
        : '<div class="empty">Ничего не найдено. В режиме учебника этот же поиск ищет номера.</div>';
      main.innerHTML = out;
      return;
    }

    var last = store.get("gdz.last", null);
    if (last && bookById[last.book] && bookById[last.book]._flat[last.i]) {
      var lb = bookById[last.book];
      var rec = lb._flat[last.i];
      out += '<div class="continue"><span class="muted">Продолжить:</span>' +
        "<b>" + esc(bookTitle(lb)) + "</b> · №" + esc(rec.n) + " · " + esc(rec.label) +
        '<a class="btn btn_primary" href="#/b/' + esc(lb.id) + "/" + rec.i + '">Открыть</a></div>';
    }

    var covers = HERO_BOOKS.map(function (id) {
      var hb = bookById[id];
      if (!hb || !hb.cover) return "";
      return '<a class="hero-cover" href="#/b/' + esc(hb.id) + '" title="' + esc(bookTitle(hb)) + '">' +
        '<img src="' + esc(hb.cover) + '" alt="Обложка: ' + esc(bookTitle(hb)) + '" loading="lazy"></a>';
    }).join("");

    out += '<div class="hero"><div class="hero-text"><h1>ГДЗ · 9 класс</h1>' +
      "<p>Все решебники за 9 класс, скачанные и разложенные локально: " +
      "предметы → учебники → главы и параграфы → номера → сканы решений. " +
      "Без рекламы, комментариев, оценок и прочего лишнего — работает без интернета.</p>" +
      '<div class="hero-stats">' +
      stat(t.subjects, "предметов") + stat(t.books, "учебников") +
      stat(t.answers, "номеров") + stat(t.images, "сканов") +
      '</div></div><div class="hero-covers">' + covers + "</div>" + HERO_LANDSCAPE + "</div>";

    out += '<h2 class="block">Предметы</h2><div class="grid grid_subjects">';
    out += DATA.subjects.map(function (s) {
      var names = s.books.map(function (id) { return shortName(bookById[id]); });
      return '<a class="tile" href="#/s/' + esc(s.id) + '">' +
        '<span class="tile-ico">' + subjectMark(s) + "</span>" +
        '<span class="tile-name">' + esc(s.name) + "</span>" +
        '<span class="tile-meta">' + s.books.length + " " + plural(s.books.length, ["учебник", "учебника", "учебников"]) +
        " · " + s.answers + " " + plural(s.answers, ["номер", "номера", "номеров"]) + "</span>" +
        '<span class="tile-meta muted">' + esc(names.slice(0, 2).join(" · ")) +
        (names.length > 2 ? " +" + (names.length - 2) : "") + "</span></a>";
    }).join("");
    out += "</div>";
    main.innerHTML = out;
  }

  var stat = function (v, label) {
    return '<div class="hero-stat"><b class="num">' + v + "</b><span>" + label + "</span></div>";
  };

  function bookCard(b) {
    var st = b._flat.length;
    return '<a class="book-card" href="#/b/' + esc(b.id) + '">' +
      (b.cover ? '<span class="cover" style="background-image:url(\'' + esc(b.cover) + '\')"></span>'
               : '<span class="cover cover-empty"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 19.5v-15A2.5 2.5 0 0 1 6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5Z"/><path d="M8.5 2v14.5"/></svg></span>') +
      '<span class="book-card-body">' +
      '<span class="book-card-title">' + esc(bookTitle(b)) + "</span>" +
      '<span class="book-card-authors">' + esc(b.authors) + (b.year ? ", " + esc(b.year) : "") + "</span>" +
      '<span class="meta num">' + st + " " + plural(st, ["номер", "номера", "номеров"]) +
      " · " + b.sections.length + " " + plural(b.sections.length, ["раздел", "раздела", "разделов"]) + "</span>" +
      "</span></a>";
  }

  /* ---------- предмет ---------- */
  function renderSubject(id) {
    var s = subjectById[id];
    var main = $("#main");
    if (!s) { main.innerHTML = '<div class="empty">Предмет не найден.</div>'; return; }
    var bs = s.books.map(function (x) { return bookById[x]; });
    main.innerHTML = '<div class="hero"><div class="hero-text"><h1><span class="h1-mark">' +
      subjectMark(s) + "</span>" + esc(s.name) + " · 9 класс</h1>" +
      "<p>" + bs.length + " " + plural(bs.length, ["учебник", "учебника", "учебников"]) + ", " +
      s.answers + " " + plural(s.answers, ["номер", "номера", "номеров"]) + " со сканами решений.</p></div>" +
      HERO_LANDSCAPE + "</div>" +
      '<div class="grid grid_books">' + bs.map(bookCard).join("") + "</div>";
  }

  /* ---------- учебник ---------- */
  function renderBook(b, num, secAnchor) {
    var route_sec = secAnchor;
    var main = $("#main");
    var s = subjectById[b.subject];
    var html = "";

    html += '<div class="book-head">' +
      (b.cover ? '<span class="cover" style="background-image:url(\'' + esc(b.cover) + '\')"></span>' : "") +
      "<div><h1>" + esc(bookTitle(b)) + "</h1>" +
      '<div class="sub">' + esc(b.authors) + (b.year ? " · " + esc(b.year) : "") +
      (s ? " · <a href=\"#/s/" + esc(s.id) + "\">" + esc(s.name) + "</a>" : "") + "</div>" +
      '<div class="meta num">' + b._flat.length + " " + plural(b._flat.length, ["номер", "номера", "номеров"]) +
      " · " + b._sheets + " " + plural(b._sheets, ["скан", "скана", "сканов"]) +
      " · " + b.sections.length + " " + plural(b.sections.length, ["раздел", "раздела", "разделов"]) + "</div>" +
      "</div>" +
      '<div class="book-head-actions">' +
      '<button class="btn" id="toTop">К началу</button>' +
      '<a class="btn" href="' + esc(b.url) + '" target="_blank" rel="noopener">На сайте ↗</a>' +
      "</div></div>";

    html += '<div class="book-layout"><div class="sections-col">';
    html += '<div class="jump" id="jump">' + b.sections.map(function (sec, i) {
      return '<button type="button" data-jump="' + i + '">' + esc(sec.label) + "</button>";
    }).join("") + "</div>";

    html += b.sections.map(function (sec, i) {
      return '<section class="section" id="sec-' + i + '">' +
        '<button class="section-head" data-sec="' + i + '" aria-expanded="false">' +
        '<span class="section-title">' + esc(sec.label) + "</span>" +
        '<span class="section-count num">' + sec.items.length + "</span>" +
        '<svg class="chev" viewBox="0 0 24 24" aria-hidden="true"><path d="M6 9l6 6 6-6"/></svg>' +
        "</button>" +
        '<div class="section-body"><div class="chips">' +
        sec.items.map(function (it, k) {
          return '<button class="chip' + (it.f.length > 1 ? " has-extra" : "") +
            '" data-i="' + (sec._offset + k) + '" data-n="' + esc(it.n) +
            '" data-sec="' + i + '">' + esc(it.n) + "</button>";
        }).join("") +
        '</div></div></section>';
    }).join("");
    html += "</div>";

    html += '<div class="viewer is-hidden" id="viewer"></div></div>';
    main.innerHTML = html;

    // поведение
    $$(".section-head").forEach(function (h) {
      h.addEventListener("click", function () { toggleSection(h.parentNode); });
    });
    $$(".chip").forEach(function (c) {
      c.addEventListener("click", function () {
        go("#/b/" + encodeURIComponent(b.id) + "/" + c.dataset.i);
      });
    });
    $("#toTop").addEventListener("click", function () { scrollTo(0, 0); });

    $$("#jump [data-jump]").forEach(function (btn) {
      btn.addEventListener("click", function () {
        var secEl = $("#sec-" + btn.dataset.jump);
        if (secEl) { openSection(secEl, true); scrollToEl(secEl); }
      });
    });

    // якорь раздела (#/b/<id>?sec=N) без открытия номера
    if (route_sec != null) {
      var secEl = $("#sec-" + route_sec);
      if (secEl) { openSection(secEl, true); setTimeout(function () { scrollToEl(secEl); }, 0); }
    }

    if (num != null) showAnswer(b, num);
    else { $("#viewer").classList.add("is-hidden"); main.classList.add("no-answer"); }
  }

  function toggleSection(sec) { openSection(sec, !sec.classList.contains("is-open")); }
  function openSection(sec, open) {
    sec.classList.toggle("is-open", !!open);
    var h = $(".section-head", sec);
    if (h) h.setAttribute("aria-expanded", open ? "true" : "false");
  }
  function scrollToEl(el) {
    var top = el.getBoundingClientRect().top + scrollY - 74;
    try { scrollTo({ top: top, behavior: "smooth" }); }
    catch (e) { scrollTo(0, top); }
  }

  /* ---------- ответ ---------- */
  function showAnswer(b, i) {
    var flat = b._flat;
    var idx = Number(i);
    var viewer = $("#viewer");
    main_noanswer(false);

    if (!(idx >= 0 && idx < flat.length)) {
      viewer.classList.remove("is-hidden");
      viewer.innerHTML = '<div class="viewer-empty">Такого номера в этом решебнике нет.</div>';
      return;
    }
    var rec = flat[idx];
    var prev = flat[idx - 1], next = flat[idx + 1];
    store.set("gdz.last", { book: b.id, i: idx, n: rec.n });

    viewer.classList.remove("is-hidden");
    viewer.innerHTML =
      '<div class="viewer-bar">' +
      '<button class="nav-arrow" id="prev"' + (prev ? "" : " disabled") + ">" +
      (prev ? "← №" + esc(prev.n) : "—") + "</button>" +
      "<div style=\"flex:1;min-width:0;text-align:center\">" +
      '<div class="viewer-title">Решение №' + esc(rec.n) + "</div>" +
      '<div class="viewer-sub">' + esc(rec.label) + "</div></div>" +
      '<button class="nav-arrow" id="next"' + (next ? "" : " disabled") + ">" +
      (next ? "№" + esc(next.n) + " →" : "—") + "</button>" +
      '<button class="nav-arrow nav-x" id="closeV" aria-label="Закрыть решение" title="Закрыть (Esc)">' +
      '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M18 6 6 18M6 6l12 12"/></svg></button>' +
      "</div>" +
      '<div class="viewer-body">' +
      rec.f.map(function (f, i) {
        var src = rec.dir + "/" + f;
        return '<figure class="sheet" style="margin:0">' +
          (rec.f.length > 1 ? '<figcaption class="sheet-label">лист ' + (i + 1) + " из " + rec.f.length + "</figcaption>" : "") +
          '<img class="sheet-img" loading="lazy" decoding="async" alt="Решение №' + esc(rec.n) +
          (rec.f.length > 1 ? ", лист " + (i + 1) : "") + '" data-src="' + esc(src) + '" data-i="' + i + '">' +
          "</figure>";
      }).join("") +
      "</div>" +
      '<div class="viewer-foot">' +
      '<button class="btn" id="print">Печать</button>' +
      '<button class="btn" id="zoom">Крупно</button>' +
      "<span>файл: " + esc(rec.dir.replace(/^img\//, "")) + "/" + esc(rec.f[0]) + "</span>" +
      "</div>";

    $$(".sheet-img", viewer).forEach(function (img) {
      img.src = img.dataset.src;
      img.addEventListener("load", function () {
        img.classList.add("is-loaded");
        if (img.naturalWidth) img.style.aspectRatio = img.naturalWidth + "/" + img.naturalHeight;
        img.style.minHeight = "";
      });
      img.addEventListener("error", function () {
        img.parentNode.innerHTML = '<div class="empty">Файл не найден: ' + esc(img.dataset.src) + "</div>";
      });
      img.addEventListener("click", function () { openLightbox(rec, Number(img.dataset.i)); });
    });
    if (prev) $("#prev").addEventListener("click", function () { go("#/b/" + encodeURIComponent(b.id) + "/" + prev.i); });
    if (next) $("#next").addEventListener("click", function () { go("#/b/" + encodeURIComponent(b.id) + "/" + next.i); });
    $("#closeV").addEventListener("click", hideViewer);
    $("#print").addEventListener("click", function () { print(); });
    $("#zoom").addEventListener("click", function () { openLightbox(rec, 0); });

    var secEl = $("#sec-" + rec.sIdx);
    if (secEl && !secEl.classList.contains("is-open")) openSection(secEl, true);
    $$(".chip").forEach(function (c) { c.classList.toggle("is-active", Number(c.dataset.i) === rec.i); });
    var active = $(".chip.is-active");
    if (active && !$("#q").value) {
      var r = active.getBoundingClientRect();
      if (r.top < 70 || r.bottom > innerHeight - 20) scrollToEl(active.parentNode.parentNode.parentNode);
    }
    // на узких экран вьювер и так поверх (fixed), скроллить его не нужно
  }

  function main_noanswer(on) { $("#main").classList.toggle("no-answer", !!on); }

  function hideViewer() {
    var v = $("#viewer");
    if (!v || v.classList.contains("is-hidden")) return;
    v.classList.add("is-hidden");
    main_noanswer(true);
    $$(".chip").forEach(function (c) { c.classList.remove("is-active"); });
    if (route.view === "book" && location.hash !== "#/b/" + encodeURIComponent(route.id)) {
      location.hash = "#/b/" + encodeURIComponent(route.id);   // file:// не любит replaceState
    }
  }

  /* ---------- лайтбокс ---------- */
  var lb = { rec: null, i: 0, scale: 1 };

  function openLightbox(rec, i) {
    lb.rec = rec; lb.i = i || 0; lb.scale = 1;
    $("#lightbox").hidden = false;
    document.body.style.overflow = "hidden";
    paintLightbox();
    $("#lbClose").focus();
  }
  /* Масштаб — через ширину, а не transform: тогда увеличенный скан остаётся
     прокручиваемым (панорамится), а не уезжает за границы layout.
     Длинные сшитые полосы вписываем по ширине и скроллим по вертикали. */
  function fitLb(img) {
    var stage = $("#lbStage");
    var availW = Math.max(200, stage.clientWidth - 32);
    var nat = img.naturalWidth || availW;
    // мелкие сканы апскейлим до читаемых ~820px, крупные вписываем в ширину
    img.style.width = Math.round(Math.min(availW, Math.max(nat, 820)) * lb.scale) + "px";
  }

  function paintLightbox() {
    var rec = lb.rec;
    $("#lbTitle").innerHTML = "Решение №" + esc(rec.n) + " · " + esc(rec.label) +
      (rec.f.length > 1 ? " · лист " + (lb.i + 1) + "/" + rec.f.length : "");
    var img = document.createElement("img");
    // слушатель ДО src: иначе уже закэшированный скан не поймает load
    img.addEventListener("load", function () { fitLb(img); });
    img.alt = "Решение №" + rec.n;
    img.src = rec.dir + "/" + rec.f[lb.i];
    var stage = $("#lbStage");
    stage.innerHTML = "";
    stage.appendChild(img);
    fitLb(img);
    if (img.complete && img.naturalWidth) fitLb(img);
    stage.scrollTop = 0;
    stage.scrollLeft = 0;
  }
  function closeLightbox() {
    $("#lightbox").hidden = true;
    document.body.style.overflow = "";
    lb.rec = null;
  }
  function zoom(delta) {
    lb.scale = Math.min(8, Math.max(0.3, +(lb.scale + delta).toFixed(2)));
    var img = $("#lbStage img");
    if (img) fitLb(img);
  }
  window.addEventListener("resize", function () {
    if (!$("#lightbox").hidden) {
      var img = $("#lbStage img");
      if (img) fitLb(img);
    }
  });
  $("#lbClose").addEventListener("click", closeLightbox);
  $$(".lightbox-tools [data-zoom]").forEach(function (btn) {
    btn.addEventListener("click", function () {
      var z = btn.dataset.zoom;
      if (z === "in") zoom(0.25);
      else if (z === "out") zoom(-0.25);
      else { lb.scale = 1; paintLightbox(); }
    });
  });
  $("#lbStage").addEventListener("click", function (e) {
    if (e.target.tagName !== "IMG") {
      if (lb.rec && lb.rec.f.length > 1) { lb.i = (lb.i + 1) % lb.rec.f.length; paintLightbox(); }
      else closeLightbox();
    }
  });

  /* ---------- поиск ---------- */
  var qInput = $("#q"), qClear = $("#qClear"), qTimer;
  function currentQuery() { return qInput.value.trim(); }

  qInput.addEventListener("input", function () {
    qClear.hidden = !qInput.value;
    clearTimeout(qTimer);
    qTimer = setTimeout(function () { applyQuery(); }, 120);
  });
  qInput.addEventListener("keydown", function (e) {
    if (e.key === "Enter") {
      e.preventDefault();
      var first = $(".chip:not([hidden])");
      if (route.view === "book" && first) go("#/b/" + encodeURIComponent(route.id) + "/" + first.dataset.i);
    }
    if (e.key === "Escape") { qInput.value = ""; qClear.hidden = true; applyQuery(); qInput.blur(); }
  });
  qClear.addEventListener("click", function () {
    qInput.value = ""; qClear.hidden = true; applyQuery(); qInput.focus();
  });

  function applyQuery() {
    var q = currentQuery();
    if (route.view === "book" && bookById[route.id]) {
      var b = bookById[route.id];
      var ql = q.toLowerCase();
      $$(".section").forEach(function (secEl) {
        var i = Number(secEl.id.replace("sec-", ""));
        var sec = b.sections[i];
        var labelHit = ql && sec.label.toLowerCase().indexOf(ql) >= 0;
        var shown = 0;
        $$(".chip", secEl).forEach(function (c) {
          var hit = !q || labelHit || c.dataset.n.indexOf(ql) >= 0;
          c.hidden = !hit;
          if (hit) shown++;
        });
        secEl.hidden = shown === 0 && q !== "";
        if (q) openSection(secEl, shown > 0);
        else openSection(secEl, false);
        var cnt = $(".section-count", secEl);
        if (cnt) cnt.textContent = q && !labelHit ? shown + "/" + sec.items.length : String(sec.items.length);
      });
      var total = $$(".chip:not([hidden])").length;
      if (q && total === 0) toast("Номер не найден");
    } else {
      renderHome(q);
    }
  }

  /* ---------- клавиатура ---------- */
  document.addEventListener("keydown", function (e) {
    var typing = /input|textarea|select/i.test((e.target.tagName || ""));
    if (e.key === "/" && !typing) { e.preventDefault(); qInput.focus(); return; }
    if (e.key === "Escape") {
      if (!$("#lightbox").hidden) { closeLightbox(); return; }
      if (document.body.classList.contains("nav-open")) { document.body.classList.remove("nav-open"); return; }
      if (route.view === "book") hideViewer();
      return;
    }
    if (!$("#lightbox").hidden) {
      if (e.key === "ArrowRight" || e.key === "ArrowLeft") {
        e.preventDefault();
        if (lb.rec && lb.rec.f.length > 1) {
          lb.i = (lb.i + (e.key === "ArrowRight" ? 1 : lb.rec.f.length - 1)) % lb.rec.f.length;
          paintLightbox();
        }
      }
      if (e.key === "+" || e.key === "=") zoom(0.25);
      if (e.key === "-") zoom(-0.25);
      return;
    }
    if (typing) return;
    if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
      if (route.view !== "book") return;
      var bb = bookById[route.id];
      if (!bb) return;
      var fl = bb._flat;
      if (route.i == null) {
        if (fl.length) go("#/b/" + encodeURIComponent(bb.id) + "/0");
        return;
      }
      var tgt = fl[route.i + (e.key === "ArrowRight" ? 1 : -1)];
      if (tgt) { e.preventDefault(); go("#/b/" + encodeURIComponent(bb.id) + "/" + tgt.i); }
    }
  });

  /* ---------- бургер ---------- */
  $("#burger").addEventListener("click", function () {
    var open = document.body.classList.toggle("nav-open");
    this.setAttribute("aria-expanded", open ? "true" : "false");
  });
  document.addEventListener("click", function (e) {
    if (!document.body.classList.contains("nav-open")) return;
    if ($("#sidebar").contains(e.target) || $("#burger").contains(e.target)) return;
    document.body.classList.remove("nav-open");
  });

  /* ---------- рендер ---------- */
  function render() {
    route = parseHash();
    var q = currentQuery();
    if (route.view === "book" && !bookById[route.id]) { toast("Учебник не найден"); route = { view: "home", sec: null, i: null }; }
    var subjFor = null;
    if (route.view === "book") subjFor = (bookById[route.id] || {}).subject;
    else if (route.view === "subject") subjFor = route.id;
    renderSidebar(subjFor);

    if (route.view === "book") {
      renderBook(bookById[route.id], route.i, route.sec);
      if (q) { qClear.hidden = false; applyQuery(); }   // фильтр по номеру живёт внутри учебника
    } else if (route.view === "subject") {
      renderSubject(route.id);
    } else {
      renderHome(q);
    }
    document.body.classList.remove("nav-open");
    $("#burger").setAttribute("aria-expanded", "false");
    if (route.i == null && !route.sec) scrollTo(0, 0);
    main_noanswer(route.view !== "book" || route.i == null);
  }

  window.addEventListener("hashchange", render);
  render();
})();
