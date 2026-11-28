#!/usr/bin/env python3
"""Discover all 9-класс reshebniki on resheba.top and dump a catalog with GDZ trees.

Output: data/catalog.json
"""
import json, os, re, subprocess, sys, tempfile, urllib.parse
from concurrent.futures import ThreadPoolExecutor

BASE = "https://resheba.top"
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
CACHE = os.path.join(ROOT, "data", "cache")
os.makedirs(CACHE, exist_ok=True)

UA = ("Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 "
      "(KHTML, like Gecko) Chrome/126.0 Safari/537.36")


def path_for(url: str) -> str:
    p = urllib.parse.urlparse(url).path.lstrip("/") or "index"
    return os.path.join(CACHE, p.replace("/", "__") + ".html")


def fetch(url: str, binary: bool = False, force: bool = False):
    """Plain cached GET. Returns bytes (or text unless binary)."""
    fn = path_for(url) + ("" if binary else "")
    if os.path.exists(fn) and not force:
        with open(fn, "rb") as f:
            data = f.read()
    else:
        subprocess.run(["curl", "-sS", "--fail", "-A", UA, url, "-o", fn], check=True)
        with open(fn, "rb") as f:
            data = f.read()
    return data if binary else data.decode("utf-8", "replace")


def strip_tags(s: str) -> str:
    return re.sub(r"\s+", " ", re.sub(r"<[^>]+>", "", s)).strip()


def main_content(html: str) -> str:
    s = html.find("main-grid__content")
    e = html.find("main-grid__sidebar")
    if s < 0:
        s = 0
    if e < 0:
        e = len(html)
    seg = html[s:e]
    seg = re.sub(r"<script.*?</script>", "", seg, flags=re.S)
    seg = re.sub(r"<!--.*?-->", "", seg, flags=re.S)
    return seg


def card_links(html: str):
    """Book/category cards inside the main content (deduped by href)."""
    seg = main_content(html)
    out = []
    seen = set()

    def add(href, poster=None, title="", authors="", year=""):
        if href in seen or href.startswith("/") is False:
            return
        seen.add(href)
        out.append({"href": href, "poster": poster, "title": title,
                    "authors": authors, "year": year})

    for m in re.finditer(
            r'<a class="card__link card__inner" href="([^"]+)"(.*?)</a>', seg, re.S):
        href, body = m.group(1), m.group(2)
        poster = re.search(r'<img class="card__poster" src="([^"]+)"', body)
        title = re.search(r'<div class="card__title">(.*?)</div>', body, re.S)
        authors = re.search(r'<div class="card__authors">(.*?)</div>', body, re.S)
        year = re.search(r'<div class="card__year">(.*?)</div>', body, re.S)
        add(href, poster.group(1) if poster else None,
            strip_tags(title.group(1)) if title else "",
            strip_tags(authors.group(1)) if authors else "",
            strip_tags(year.group(1)) if year else "")
    return out


def crumbs(html: str):
    seg = main_content(html)
    items = []
    for m in re.finditer(r'<li class="crumbs__item".*?</li>', seg, re.S):
        a = re.search(r'href="([^"]+)"', m.group(0))
        name = re.search(r'itemprop="name">([^<]+)<', m.group(0))
        if name:
            items.append((strip_tags(name.group(1)), a.group(1) if a else None))
    return items


def answers_js_src(html: str):
    m = re.search(r'<script src="(/answers/[^"]+)"', html)
    return m.group(1) if m else None


def parse_gdz(js_text: str):
    """Evaluate the GDZ js object with node and return plain python data."""
    with tempfile.NamedTemporaryFile("w", suffix=".js", delete=False,
                                     encoding="utf-8") as f:
        f.write(js_text)
        tmp = f.name
    runner = os.path.join(os.path.dirname(os.path.abspath(__file__)), "gdz_dump.js")
    try:
        proc = subprocess.run(["node", runner, tmp],
                              capture_output=True, text=True)
        if proc.returncode != 0:
            raise RuntimeError("node parse failed: " + proc.stderr[:400])
        return json.loads(proc.stdout)
    finally:
        os.unlink(tmp)


def walk(branch, nesting, acc):
    """Collect leaf (folder-path, numbers) pairs like answers.js does."""
    cur = nesting + ([branch["folder"]] if branch.get("folder") else [])
    if branch.get("numbers"):
        acc.append({"path": "/".join(cur), "text": branch.get("text"),
                    "numbers": branch["numbers"]})
    for ch in branch.get("childrens") or []:
        walk(ch, cur, acc)


def ranges(str_):
    out = []
    for part in str_.split(","):
        p = part.strip()
        if not p:
            continue
        m = re.match(r"^(\d+)\s*-\s*(\d+)$", p)
        if m:
            out.extend(range(int(m.group(1)), int(m.group(2)) + 1))
        elif re.match(r"^\d+$", p):
            out.append(int(p))
        else:
            out.append(p)  # non numeric label, keep as is
    return out


def main():
    seed = BASE + "/gdz/9-klass"
    html = fetch(seed)
    candidates = []
    seen = set()
    for c in card_links(html):
        if c["href"] not in seen:
            seen.add(c["href"])
            candidates.append(c)
    print(f"books on /gdz/9-klass: {len(candidates)}")

    books = []
    categories = {}

    def work(c):
        url = BASE + c["href"]
        h = fetch(url)
        js = answers_js_src(h)
        return c, url, h, js

    with ThreadPoolExecutor(max_workers=6) as ex:
        results = list(ex.map(work, candidates))

    extra = []
    for c, url, h, js in results:
        if not js:
            # category page (русский/белорусский/немецкий/география open a book directly
            # or a list) -> harvest its cards
            for k in card_links(h):
                if k["href"] not in seen and not k["href"].startswith("/gdz/"):
                    seen.add(k["href"])
                    extra.append(k)
            continue
        cr = crumbs(h)
        subj = None
        subj_url = None
        for name, href in cr[1:]:
            if href and href != "/gdz/9-klass":
                subj, subj_url = name.strip(), href
        if not subj:
            for name, href in cr:
                if name.lower().startswith("✍"):
                    continue
        txt = fetch(BASE + js)
        gdz = parse_gdz(txt)
        flags = {k: v for k, v in gdz.items() if k != "tree"}
        leaves = []
        for br in gdz["tree"]:
            walk(br, [], leaves)
        h1 = re.search(r'<h1 class="heading__h"[^>]*>(.*?)</h1>', h, re.S)
        auth = re.search(r'itemprop="author"[^>]*>(.*?)</', h, re.S)
        rate = re.search(r'itemprop="ratingValue">([^<]+)<', h)
        cnt = re.search(r'itemprop="ratingCount">([^<]+)<', h)
        poster = re.search(r'<img class="card__poster" src="([^"]+)"[^>]*itemprop="image"', h)
        if not poster:
            poster = re.search(r'<div class="card__poster-holder"><img class="card__poster" src="([^"]+)"', h)
        books.append({
            "slug": urllib.parse.urlparse(url).path,
            "url": url,
            "subject": subj or "Прочее",
            "subject_url": subj_url,
            "title": strip_tags(h1.group(1)) if h1 else c["title"],
            "authors": strip_tags(auth.group(1)) if auth else c["authors"],
            "year": c["year"],
            "poster": poster.group(1) if poster else c.get("poster"),
            "answers_js": js,
            "flags": flags,
            "rating": [rate.group(1) if rate else None, cnt.group(1) if cnt else None],
            "tree": gdz["tree"],
            "leaves": [{**l, "list": ranges(l["numbers"])} for l in leaves],
        })

    if extra:
        print("extra books:", [e["href"] for e in extra])
        with ThreadPoolExecutor(max_workers=6) as ex:
            results2 = list(ex.map(work, extra))
        for c, url, h, js in results2:
            if not js:
                continue
            cr = crumbs(h)
            subj = None
            subj_url = None
            for name, href in cr[1:]:
                if href and href != "/gdz/9-klass":
                    subj, subj_url = name.strip(), href
            txt = fetch(BASE + js)
            gdz = parse_gdz(txt)
            leaves = []
            for br in gdz["tree"]:
                walk(br, [], leaves)
            h1 = re.search(r'<h1 class="heading__h"[^>]*>(.*?)</h1>', h, re.S)
            auth = re.search(r'itemprop="author"[^>]*>(.*?)</', h, re.S)
            poster = re.search(r'<div class="card__poster-holder"><img class="card__poster" src="([^"]+)"', h)
            books.append({
                "slug": urllib.parse.urlparse(url).path,
                "url": url,
                "subject": subj or "Прочее",
                "subject_url": subj_url,
                "title": strip_tags(h1.group(1)) if h1 else c["title"],
                "authors": strip_tags(auth.group(1)) if auth else c.get("authors", ""),
                "year": c.get("year", ""),
                "poster": poster.group(1) if poster else c.get("poster"),
                "answers_js": js,
                "flags": {k: v for k, v in gdz.items() if k != "tree"},
                "rating": [None, None],
                "tree": gdz["tree"],
                "leaves": [{**l, "list": ranges(l["numbers"])} for l in leaves],
            })

    # subjects order from nav
    nav = re.split(r'<button class="nav__btn"', fetch(BASE + "/gdz/9-klass/algebra"))
    order = []
    for g in nav:
        m = re.match(r'[^>]*>\s*(9 класс)\s*<svg', g)
        if m:
            for mm in re.finditer(r'<a class="nav__link" href="([^"]+)"[^>]*>([^<]+)</a>', g):
                order.append((mm.group(2).strip(), mm.group(1)))
            break

    cat = {"seed": seed, "subjects_nav": order, "books": books}
    out = os.path.join(ROOT, "data", "catalog.json")
    with open(out, "w", encoding="utf-8") as f:
        json.dump(cat, f, ensure_ascii=False, indent=1)

    total = 0
    print("\n%-18s %-42s %6s %s" % ("SUBJECT", "BOOK", "ITEMS", "SECTIONS"))
    for b in books:
        n = sum(len(l["list"]) for l in b["leaves"])
        total += n
        print("%-18s %-42s %6d %d" % (b["subject"][:18], b["slug"][:42], n, len(b["leaves"])))
    print(f"\nbooks: {len(books)}   declared answer items: {total}")
    print("catalog ->", out)


if __name__ == "__main__":
    main()
