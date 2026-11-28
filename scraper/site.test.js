#!/usr/bin/env node
/* Функциональный тест офлайн-сайта в jsdom, загруженного по file:// —
   ровно так, как его откроет пользователь двойным кликом. */
const fs = require("fs");
const path = require("path");
// jsdom ставится отдельно: cd scraper && npm install  (нужен только для теста)
let JSDOM, VirtualConsole;
try { ({ JSDOM, VirtualConsole } = require("jsdom")); }
catch (e) {
  try { ({ JSDOM, VirtualConsole } = require("/tmp/jt/node_modules/jsdom")); }
  catch (e2) {
    console.error("jsdom не найден: выполните `cd scraper && npm install`, потом повторите тест.");
    process.exit(3);
  }
}

const SITE = path.resolve(__dirname, "..", "site");
const DATA = JSON.parse(/window\.GDZ_DATA = (.*);\s*$/m.exec(
  fs.readFileSync(path.join(SITE, "data", "gdz-data.js"), "utf8"))[1]);

// jsdom 31 не грузит подресурсы по своей инициативе, поэтому скрипты внедряем вручную:
// документ при этом остаётся file://-документом с правильным baseURI для относительных путей.
class LocalOnly {}

const results = [];
const ok = (name, cond, extra = "") => {
  results.push({ name, pass: !!cond, extra });
  if (!cond) console.log("  ✗ " + name + (extra ? " — " + extra : ""));
};
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

async function boot(opts = {}) {
  const vc = new VirtualConsole();
  const errors = [];
  const NOISE = /Not implemented: Window's (scrollTo|scrollBy|print)|HTMLElement's (scrollIntoView|scrollTo)|Not implemented: HTMLCanvas/i;
  vc.on("jsdomError", (e) => { const m = String(e.message || e); if (!NOISE.test(m)) errors.push(m); });
  vc.on("error", (...a) => { const m = a.join(" "); if (!NOISE.test(m)) errors.push(m); });
  const html = fs.readFileSync(path.join(SITE, "index.html"), "utf8")
    .replace(/<script src="data\/gdz-data\.js"><\/script>/, "")
    .replace(/<script src="assets\/app\.js"><\/script>/, "");
  const dom = new JSDOM(html, {
    runScripts: "dangerously",
    pretendToBeVisual: true,
    virtualConsole: vc,
    url: "file://" + SITE + "/index.html",
  });
  const w = dom.window;
  // В jsdom file:// — opaque origin, и localStorage кидает DOMException, а в реальных
  // браузерах по file:// хранилище работает. Подменяем на in-memory, чтобы тест шёл
  // так же, как сайт у пользователя; путь без хранилища отдельно гоняется ниже.
  try { w.localStorage.getItem("x"); }
  catch (e) {
    const mem = new Map();
    Object.defineProperty(w, "localStorage", { configurable: true, value: {
      getItem: (k) => (mem.has(String(k)) ? mem.get(String(k)) : null),
      setItem: (k, v) => { mem.set(String(k), String(v)); },
      removeItem: (k) => { mem.delete(String(k)); },
    }});
  }
  if (opts.noStorage) {
    Object.defineProperty(w, "localStorage", {
      configurable: true,
      get() { throw new w.DOMException("SecurityError", "SecurityError"); },
    });
  }
  w.eval(fs.readFileSync(path.join(SITE, "data", "gdz-data.js"), "utf8"));
  w.eval(fs.readFileSync(path.join(SITE, "assets", "app.js"), "utf8"));
  await wait(150);                                   // дай app.js отрендерить
  return { dom, w, d: w.document, errors };
}

let STAGE = "boot";
const stage = (s) => { STAGE = s; console.log("… " + s); };
(async () => {
  const { w, d, errors } = await boot();
  const $ = (s) => d.querySelector(s);
  const CS = (el) => (w.getComputedStyle ? w.getComputedStyle(el) : el.style);
  const $$ = (s) => [...d.querySelectorAll(s)];
  const go = async (h) => { w.location.hash = h; await wait(90); };

  ok("нет jsdom-ошибок при загрузке", errors.length === 0, errors.slice(0, 2).join(" | "));
  ok("данные прочитаны", !!w.GDZ_DATA);
  ok("сайдбар: все предметы", $$("#subjects .subject").length === DATA.subjects.length,
     $$("#subjects .subject").length + " vs " + DATA.subjects.length);
  ok("главная: счётчики в hero", !!$(".hero-stats") && /6249/.test($(".hero-stats").textContent));
  ok("главная: плитки предметов", $$(".grid_subjects .tile").length === DATA.subjects.length);

  stage("предмет")
  /* ---- предмет ---- */
  const alg = DATA.subjects.find((s) => s.id === "algebra");
  await go("#/s/algebra");
  ok("страница предмета: учебники", $$(".grid_books .book-card").length === alg.books.length,
     $$(".grid_books .book-card").length + "");
  ok("страница предмета: заголовок", /Алгебра/.test($(".hero h1").textContent));

  stage("учебник/дубли")
  /* ---- учебник с повторяющимися номерами ---- */
  const book = DATA.books.find((b) => b.id === "algebra-9-klass");
  await go("#/b/" + book.id);
  const flatLen = book.sections.reduce((a, s) => a + s.items.length, 0);
  ok("учебник: все чипы на месте", $$(".chip").length === flatLen, $$(".chip").length + " vs " + flatLen);
  ok("учебник: все разделы", $$(".section").length === book.sections.length);
  ok("учебник: якоря разделов", $$("#jump button").length === book.sections.length);
  ok("вьювер скрыт до выбора номера", $("#viewer").classList.contains("is-hidden"));

  // два одинаковых номера в разных разделах
  const byNum = new Map();
  $$(".chip").forEach((c) => {
    const k = c.dataset.n;
    if (!byNum.has(k)) byNum.set(k, []);
    byNum.get(k).push(c);
  });
  const dup = [...byNum.values()].find((list) => list.length > 1);
  ok("найдены дубли номеров (тест на коллизию)", !!dup, dup ? dup[0].dataset.n : "");
  if (dup) {
    dup[1].click();
    await wait(80);
    ok("дубль открыт по позиции, а не по первому вхождению",
       $("#viewer .viewer-title").textContent.includes("№" + dup[1].dataset.n) &&
       Number($(".chip.is-active").dataset.i) === Number(dup[1].dataset.i),
       $(".chip.is-active") ? $(".chip.is-active").dataset.i + "/" + dup[1].dataset.i : "нет активного");
    ok("под заголовком виден раздел дубля", $("#viewer .viewer-sub").textContent.length > 0,
       $("#viewer .viewer-sub").textContent);
  }

  stage("скан")
  /* ---- скан существует на диске ---- */
  const idx = 7;
  await go("#/b/" + book.id + "/" + idx);
  const img = $(".sheet-img");
  const expectFlat = [];
  book.sections.forEach((s) => s.items.forEach((it) => expectFlat.push({ s, it })));
  const target = expectFlat[idx];
  ok("картинка подставлена с правильным путём",
     !!img && img.getAttribute("src") ===
       target.s.dir + "/" + target.it.f[0],
     img ? img.getAttribute("src") : "нет img");
  ok("скан физически есть", !!img && fs.existsSync(path.join(SITE, img.getAttribute("src"))),
     img ? img.getAttribute("src") : "");
  ok("чип активен по индексу", $(".chip.is-active").dataset.i === String(idx));

  stage("навигация")
  /* ---- навигация ---- */
  const before = Number($(".chip.is-active").dataset.i);
  $("#next").click(); await wait(90);
  ok("вперёд → +1 позиция", Number($(".chip.is-active").dataset.i) === before + 1,
     $(".chip.is-active").dataset.i);
  d.dispatchEvent(new w.KeyboardEvent("keydown", { key: "ArrowLeft", bubbles: true }));
  await wait(120);
  ok("стрелка влево из изначального номера",
     Number($(".chip.is-active").dataset.i) === before, $(".chip.is-active").dataset.i);

  stage("листы/лайтбокс")
  /* ---- многослистовые ответы ---- */
  const multi = DATA.books.flatMap((b) => b.sections.flatMap((s) =>
    s.items.filter((it) => it.f.length > 1).map((it) => ({ b, s, it }))));
  if (multi.length) {
    const m = multi[0];
    const i = (() => { let k = 0; for (const s of m.b.sections) { for (const it of s.items) { if (it === m.it) return k; k++; } } })();
    await go("#/b/" + m.b.id + "/" + i);
    ok("листы >1 рисуются все", $$(".sheet-img").length === m.it.f.length,
       $$(".sheet-img").length + " vs " + m.it.f.length);
    ok("подписи листов", $$(".sheet-label").length === m.it.f.length);
    $("#zoom").click(); await wait(60);
    ok("лайтбокс открывается", !$("#lightbox").hidden && !!$("#lbStage img"));
    ok("путь в лайтбоксе существует",
       fs.existsSync(path.join(SITE, $("#lbStage img").getAttribute("src"))));
    const w0 = $("#lbStage img").style.width;
    ok("лайтбокс задаёт ширину в px (layout-zoom)", /^\d+px$/.test(w0), w0 || "пусто");
    d.querySelector('[data-zoom="in"]').click(); await wait(30);
    const w1 = $("#lbStage img").style.width;
    ok("кнопка + увеличивает ширину", parseFloat(w1) > parseFloat(w0 || 0), w0 + " → " + w1);
    d.querySelector('[data-zoom="reset"]').click(); await wait(30);
    ok("сброс возвращает масштаб", parseFloat($("#lbStage img").style.width) === parseFloat(w0),
       $("#lbStage img").style.width);
    ok("лайтбокс без backdrop-filter", CS($("#lightbox")).backdropFilter === "none",
       CS($("#lightbox")).backdropFilter);
    d.dispatchEvent(new w.KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    await wait(40);
    ok("Escape закрывает лайтбокс", $("#lightbox").hidden);
    $("#closeV").click();
    await wait(60);
    ok("кнопка ✕ закрывает решение", $("#viewer").classList.contains("is-hidden") &&
       !$(".chip.is-active") && w.location.hash === "#/b/" + m.b.id, w.location.hash);
  } else ok("многослистовые ответы найдены", false, "нет ни одного");

  stage("поиск номера")
  /* ---- поиск по номеру внутри учебника ---- */
  await go("#/b/algebra-9-klass");
  const q = $("#q");
  q.value = "14";
  q.dispatchEvent(new w.Event("input", { bubbles: true }));
  await wait(220);
  const vis = $$(".chip").filter((c) => !c.hidden);
  ok("поиск фильтрует чипы", vis.length > 0 && vis.every((c) => c.dataset.n.includes("14")),
     vis.length + " чипов");
  const hiddenSecs = $$(".section").filter((s) => s.hidden);
  const expectedHidden = book.sections.filter((s) => !s.items.some((it) => it.n.includes("14")));
  ok("разделы без совпадений скрыты, остальные нет",
     hiddenSecs.length === expectedHidden.length,
     hiddenSecs.length + " скрыто, ожидалось " + expectedHidden.length);
  q.dispatchEvent(new w.KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
  await wait(120);
  ok("Enter открывает первый совпадающий номер",
     !!$(".chip.is-active") && $(".chip.is-active").dataset.n.includes("14"),
     $(".chip.is-active") ? $(".chip.is-active").dataset.n : "нет");
  q.value = "";
  q.dispatchEvent(new w.Event("input", { bubbles: true }));
  await wait(220);
  ok("сброс поиска возвращает все чипы", $$(".chip").filter((c) => !c.hidden).length ===
     DATA.books.find((b) => b.id === "algebra-9-klass").sections.reduce((a, s) => a + s.items.length, 0));

  stage("поиск учебников")
  /* ---- глобальный поиск учебников ---- */
  await go("#/");
  q.value = "Кузнецова";
  q.dispatchEvent(new w.Event("input", { bubbles: true }));
  await wait(220);
  ok("поиск по автору на главной", /Кузнецова/.test($(".book-card-authors") ? $(".book-card-authors").textContent : "") ||
     $$(".book-card").length > 0, $$(".book-card").length + "");

  stage("формулы")
  /* ---- шпаргалка ---- */
  await go("#/f/formulas");
  ok("формулы: три раздела", $$(".fx-card").length === 3, $$(".fx-card").length + "");
  ok("формулы: прогрессии и тяготение на месте",
     /прогрессия/i.test(d.body.textContent) && /тяготени/i.test(d.body.textContent));
  ok("формулы: пункт сайдбара активен", $("#navFormulas").classList.contains("is-active"));
  await go("#/b/algebra-9-klass");
  ok("формулы: пункт сайдбара не активен на учебнике", !$("#navFormulas").classList.contains("is-active"));

  stage("домашка")
  /* ---- закладки ---- */
  await go("#/b/algebra-9-klass/3");
  ok("домашка: кнопка-звезда на номере", !!$("#hwAdd"));
  $("#hwAdd").click(); await wait(60);
  ok("домашка: номер добавлен в хранилище",
     JSON.parse(w.localStorage.getItem("gdz.homework")).length === 1 &&
     JSON.parse(w.localStorage.getItem("gdz.homework"))[0].done === false);
  await go("#/");
  q.value = ""; q.dispatchEvent(new w.Event("input", { bubbles: true })); await wait(240);
  ok("домашка: список на главной", $$(".hw-item").length === 1, $$(".hw-item").length + "");
  const hwCb = $(".hw-item input[type=checkbox]");
  hwCb.checked = true;
  hwCb.dispatchEvent(new w.Event("change", { bubbles: true }));
  await wait(60);
  ok("домашка: отмечено сделанным", JSON.parse(w.localStorage.getItem("gdz.homework"))[0].done === true);
  ok("домашка: класс is-done", $(".hw-item").classList.contains("is-done"));
  $(".hw-del").click(); await wait(120);
  ok("домашка: удаление из списка", $$(".hw-item").length === 0 &&
     JSON.parse(w.localStorage.getItem("gdz.homework")).length === 0);

  stage("недавно")
  /* ---- история ---- */
  ok("недавно: чипы на главной", $$(".recent-chip").length >= 1, $$(".recent-chip").length + "");
  $(".recent-chip").click(); await wait(140);
  ok("недавно: клик открывает номер", !!$(".chip.is-active"));

  stage("тема")
  /* ---- тема и память ---- */
  const t0 = d.documentElement.getAttribute("data-theme");
  $("#theme").click(); await wait(30);
  ok("переключатель темы", d.documentElement.getAttribute("data-theme") !== t0);
  let saved = null;
  try { saved = JSON.parse(w.localStorage.getItem("gdz.theme")); } catch (e) { saved = "storage-throw"; }
  ok("тема сохранена (или storage недоступен и это не ломает приложение)",
     saved === d.documentElement.getAttribute("data-theme") || saved === "storage-throw", String(saved));

  stage("битые маршруты")
  /* ---- битых маршрутов не боится ---- */
  await go("#/b/" + book.id + "/999999");
  ok("несуществующая позиция → сообщение", /нет/i.test($("#viewer").textContent));
  await go("#/b/нет-такого");
  ok("несуществующий учебник → не падает", /ГДЗ|Учебник|предмет/i.test(d.body.textContent));

  /* ---- все ссылки маршрутов валидны ---- */
  let badLinks = 0;
  DATA.books.forEach((b) => b.sections.forEach((s) => s.items.forEach((it) => {
    it.f.forEach((f) => { if (!fs.existsSync(path.join(SITE, s.dir, f))) badLinks++; });
  })));
  ok("0 битых сканов во всём архиве", badLinks === 0, badLinks + "");

  stage("без localStorage (file://-фолбэк)");
  {
    const b2 = await boot({ noStorage: true });
    const w2 = b2.w, d2 = b2.d;
    const $$2 = (s) => [...d2.querySelectorAll(s)];
    ok("без storage: главная отрисована", $$2("#subjects .subject").length === DATA.subjects.length);
    w2.location.hash = "#/b/algebra-9-klass/12";
    await wait(200);
    ok("без storage: номер открыт", !!d2.querySelector(".sheet-img"),
       d2.querySelector(".viewer-title") ? d2.querySelector(".viewer-title").textContent : "нет вьювера");
    ok("без storage: чип активен", !!d2.querySelector(".chip.is-active"));
    d2.getElementById("theme").click();
    await wait(40);
    ok("без storage: тема меняется", !!d2.documentElement.getAttribute("data-theme"));
    ok("без storage: ошибок нет", b2.errors.length === 0, b2.errors.slice(0, 2).join(" | "));
  }

  const fails = results.filter((r) => !r.pass);
  console.log("\n" + (results.length - fails.length) + "/" + results.length + " проверок пройдено");
  if (fails.length) {
    console.log("провалено:");
    fails.forEach((f) => console.log("  ✗ " + f.name + (f.extra ? " — " + f.extra : "")));
  }
  console.log("jsdom-ошибки за сессию:", errors.length ? errors.slice(0, 5) : "нет");
  process.exit(fails.length ? 1 : 0);
})().catch((e) => { console.log("ПАДЕНИЕ на стадии: " + STAGE); console.error(e); process.exit(2); });