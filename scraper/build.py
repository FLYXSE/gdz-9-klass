#!/usr/bin/env python3
"""Turn data/catalog.json + data/downloads.json into the offline site payload.

Emits:
  site/data/gdz-data.js   window.GDZ_DATA = {...}  (a <script>, so the site opens
                                                   straight from file:// with no server)
  site/posters/*          book covers
  data/build-report.txt   per-book coverage
"""
import json, os, re, shutil, subprocess, sys, unicodedata
from datetime import datetime, timezone

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SITE = os.path.join(ROOT, "site")
POSTERS = os.path.join(SITE, "posters")
CACHE = os.path.join(ROOT, "data", "cache")
UA = ("Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 "
      "(KHTML, like Gecko) Chrome/126.0 Safari/537.36")


def cached(url: str) -> str:
    """GET once into data/cache, return the local path (or None on failure)."""
    path = url.split("://", 1)[-1].split("?", 1)[0]
    fn = os.path.join(CACHE, path.replace("/", "__"))
    if not os.path.exists(fn) or os.path.getsize(fn) == 0:
        os.makedirs(CACHE, exist_ok=True)
        r = subprocess.run(["curl", "-sS", "-A", UA, "--max-time", "25",
                            url, "-o", fn], capture_output=True, text=True)
        if r.returncode != 0 or not os.path.exists(fn):
            return None
    return fn

# display order + icon per subject
SUBJECTS = [
    ("algebra", "Алгебра", "∑"),
    ("geometrija", "Геометрия", "△"),
    ("rus-jaz", "Русский язык", "Аб"),
    ("bel-jaz", "Белорусский язык", "Бя"),
    ("anglijskij-jazyk", "Английский язык", "En"),
    ("nemeckij-jazyk", "Немецкий язык", "De"),
    ("fizika", "Физика", "⚛"),
    ("himiya", "Химия", "⚗"),
    ("biologija", "Биология", "❧"),
    ("geografija", "География", "🌐"),
    ("istorija", "История Беларуси", "⌛"),
    ("obshchestvo", "Обществоведение", "⚖"),
]
SUBJ_BY_URL = {
    "/gdz/9-klass/algebra": "algebra",
    "/gdz/9-klass/geometrija": "geometrija",
    "/gdz/9-klass/anglijskij-jazyk": "anglijskij-jazyk",
    "/gdz/9-klass/fizika": "fizika",
    "/gdz/9-klass/himiya": "himiya",
    "/gdz/9-klass/biologija": "biologija",
    "/russkij-jazyk-9-klass": "rus-jaz",
    "/belorusskij-jazyk-9-klass": "bel-jaz",
    "/nemeckij-jazyk-9-klass": "nemeckij-jazyk",
    "/geografija-9-klass-brilevskogo": "geografija",
    "/obshchestvovedenie-9-klass": "obshchestvo",
    "/istorija-belarusi-9-klass": "istorija",
}


def guess_subject(slug: str) -> str:
    # самые специфичные фрагменты первыми: "belorusskij" содержит "rus"
    for frag, k in (("beloruss", "bel-jaz"), ("algebra", "algebra"),
                    ("geometrija", "geometrija"), ("anglijskij", "anglijskij-jazyk"),
                    ("nemeckij", "nemeckij-jazyk"), ("russkij", "rus-jaz"),
                    ("fizika", "fizika"), ("him", "himiya"), ("biolog", "biologija"),
                    ("geograf", "geografija"), ("istorija", "istorija"),
                    ("obshchestv", "obshchestvo")):
        if frag in slug:
            return k
    return "other"


def expand(str_):
    """'1-5, 7, 10-12' -> [1,2,3,4,5,7,10,11,12] (как parseRange в answers.js)."""
    out = []
    for part in str_.split(","):
        p = part.strip()
        if not p:
            continue
        m = re.match(r"^(\d+)\s*-\s*(\d+)$", p)
        if m:
            out.extend(range(int(m.group(1)), int(m.group(2)) + 1))
        elif p.isdigit():
            out.append(int(p))
    return out


def leaves(node, chain, path, out):
    """Собирает листовые узлы: (узл, цепочка заголовков, полный путь папок).
    Полный путь = все вложенные folder от корня дерева, как nesting в answers.js."""
    lbl = node.get("text")
    c = chain + ([lbl] if lbl else [])
    fp = path + ([node["folder"]] if node.get("folder") else [])
    if node.get("numbers"):
        out.append((node, c, "/".join(fp)))
    for ch in node.get("childrens") or []:
        leaves(ch, c, fp, out)


def main():
    cat = json.load(open(os.path.join(ROOT, "data", "catalog.json")))
    dl = json.load(open(os.path.join(ROOT, "data", "downloads.json")))
    os.makedirs(POSTERS, exist_ok=True)
    os.makedirs(os.path.join(SITE, "data"), exist_ok=True)

    books, report = [], []
    for b in cat["books"]:
        slug = b["slug"]
        bid = slug.strip("/").replace("/", "-")
        base = f"img/{slug.strip('/')}"
        subj = SUBJ_BY_URL.get(b.get("subject_url") or "") or guess_subject(slug)
        bd = dl.get(slug, {})

        dfs = []
        for br in b["tree"]:
            leaves(br, [], [], dfs)

        sections, seen = [], set()
        for node, chain, rel in dfs:
            parts = [p for p in rel.split("/") if p]
            rel_local = "/".join(parts[1:] if parts[:1] == ["GDZ"] else parts)
            if rel in seen:
                continue
            items = []
            for n in expand(node["numbers"]):
                sheets = bd.get(f"{rel}|{n}", 0)
                if not sheets:
                    continue
                files = [f"{n}.png"] + [f"{n}_{i}.png" for i in range(2, sheets + 1)]
                items.append({"n": str(n), "f": files})
            if not items:
                continue
            seen.add(rel)
            sections.append({
                "id": f"{bid}-{len(sections)}",
                "label": " · ".join(chain[1:]) or (chain[0] if chain else rel_local),
                "dir": f"{base}/{rel_local}",
                "items": items,
            })

        total = sum(len(s["items"]) for s in sections)
        declared = sum(len(expand(_n["numbers"])) for _n, _c, _p in dfs)
        report.append(f"{slug:56s} {total:5d}/{declared:5d}  разделов {len(sections):3d}")
        if not sections:
            continue

        cover = None
        if b.get("poster"):
            src = cached("https://resheba.top" + b["poster"])
            if src:
                cover = f"posters/{bid}.jpg"
                shutil.copyfile(src, os.path.join(SITE, cover))
        books.append({
            "id": bid, "subject": subj,
            "title": b["title"].strip(),
            "authors": b.get("authors") or "",
            "year": (b.get("year") or "").strip(),
            "cover": cover, "url": b["url"], "sections": sections,
        })

    order = {k: i for i, (k, _n, _i) in enumerate(SUBJECTS)}
    books.sort(key=lambda x: (order.get(x["subject"], 99), x["title"]))

    subjects = []
    for k, name, icon in SUBJECTS:
        bs = [b for b in books if b["subject"] == k]
        if not bs:
            continue
        subjects.append({
            "id": k, "name": name, "icon": icon,
            "books": [b["id"] for b in bs],
            "answers": sum(len(s["items"]) for b in bs for s in b["sections"]),
        })

    payload = {
        "meta": {
            "klass": 9,
            "source": "https://resheba.top/gdz/9-klass",
            "generated": datetime.now(timezone.utc).strftime("%d.%m.%Y %H:%M UTC"),
            "totals": {
                "books": len(books), "subjects": len(subjects),
                "answers": sum(len(s["items"]) for b in books for s in b["sections"]),
                "images": sum(len(i["f"]) for b in books for s in b["sections"] for i in s["items"]),
            },
        },
        "subjects": subjects,
        "books": books,
    }
    out = os.path.join(SITE, "data", "gdz-data.js")
    with open(out, "w", encoding="utf-8") as f:
        f.write("// avtomaticheski sobrano iz resheba.top/gdz/9-klass\n")
        f.write("window.GDZ_DATA = ")
        json.dump(payload, f, ensure_ascii=False, separators=(",", ":"))
        f.write(";\n")
    with open(os.path.join(ROOT, "data", "build-report.txt"), "w", encoding="utf-8") as f:
        f.write("\n".join(report) + "\n")

    print("\n".join(report))
    t = payload["meta"]["totals"]
    print(f"\nпредметов {t['subjects']} · учебников {t['books']} · "
          f"номеров {t['answers']} · картинок {t['images']}")
    print("дата-файл:", os.path.getsize(out) // 1024, "KiB")
    bad = sorted({b["subject"] for b in books} - {s["id"] for s in subjects})
    if bad:
        print("!!! без предмета:", bad)


if __name__ == "__main__":
    main()
