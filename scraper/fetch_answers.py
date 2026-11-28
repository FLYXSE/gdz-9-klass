#!/usr/bin/env python3
"""Добирает и проверяет сканы ответов по data/catalog.json.

Идемпотентен: все исходы запросов (hit/miss) пишутся в data/probes.json,
поэтому повторный запуск не трясёт сайт повторно.

Правило URL из /js/answers.js (updateImages):
    /<вложенные folder через />/<номер>[_<лист>].png, листов до maxPhotos (default 4),
    листы идут подряд — дырки не бывает.

Пишет:
  site/img/<учебник>/<папки>/...   сами файлы
  data/downloads.json              {slug: {"<remote path>|<номер>": листов}}
"""
import json, os, subprocess, sys, time
from collections import defaultdict
from concurrent.futures import ThreadPoolExecutor

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
IMG = os.path.join(ROOT, "site", "img")
DATA = os.path.join(ROOT, "data")
UA = ("Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 "
      "(KHTML, like Gecko) Chrome/126.0 Safari/537.36")
WORKERS = 10
EXT = "png"
MEMO = os.path.join(DATA, "probes.json")


def local_dir(slug, folder_path):
    parts = [p for p in slug.strip("/").split("/") if p]
    fp = [p for p in folder_path.split("/") if p]
    if fp and fp[0] == "GDZ":
        fp = fp[1:]
    return os.path.join(IMG, *parts, *fp)


def fname(n, sheet):
    return f"{n}{'' if sheet == 1 else '_' + str(sheet)}.{EXT}"


def load_memo():
    if os.path.exists(MEMO):
        try:
            return json.load(open(MEMO, encoding="utf-8"))
        except Exception:
            pass
    return {}


def save_memo(memo):
    tmp = MEMO + ".tmp"
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump(memo, f, ensure_ascii=False)
    os.replace(tmp, MEMO)


def fetch(url, local, memo):
    """-> 'ok' | 'cached' | 'missing' | 'error'"""
    if os.path.exists(local) and os.path.getsize(local) > 0:
        return "cached"
    verdict = memo.get(url)
    if verdict == "miss":
        return "missing"
    tmp = local + ".part"
    os.makedirs(os.path.dirname(local), exist_ok=True)
    p = subprocess.run(["curl", "-sS", "-A", UA, "--max-time", "30", "--retry", "2",
                        "--retry-delay", "2", "-o", tmp, "-w", "%{http_code}", url],
                       capture_output=True, text=True)
    code = (p.stdout or "").strip() or "000"
    if code == "200" and os.path.exists(tmp) and os.path.getsize(tmp) > 100:
        os.replace(tmp, local)
        memo[url] = "hit"
        return "ok"
    if os.path.exists(tmp):
        os.unlink(tmp)
    if code == "404":
        memo[url] = "miss"
        return "missing"
    print("  ERROR", code, url, flush=True)
    return "error"


def phase(todo, label, memo):
    t0 = time.time()
    res = defaultdict(int)
    done = 0
    with ThreadPoolExecutor(max_workers=WORKERS) as ex:
        futs = [(k, ex.submit(fetch, u, l, memo)) for u, l, k in todo]
        for k, fut in futs:
            r = fut.result()
            res[r] += 1
            done += 1
            if done % 1500 == 0:
                print(f"  {label}: {done}/{len(todo)} …{time.time()-t0:.0f}s", flush=True)
    print(f"  {label}: {len(todo)} запросов -> {res['ok']+res['cached']} есть, "
          f"{res['missing']} нет, {res['error']} ошибок ({time.time()-t0:.0f}s)", flush=True)
    return res


def main():
    cat = json.load(open(os.path.join(DATA, "catalog.json"), encoding="utf-8"))
    memo = load_memo()
    print(f"мемо запросов: {len(memo)}", flush=True)

    # фаза 1: основной лист каждого заявленного номера (+ повтор для 4 промахов)
    todo = []
    limit = {}
    for b in cat["books"]:
        limit[b["slug"]] = int(b["flags"].get("maxPhotos", 4))
        for leaf in b["leaves"]:
            d = local_dir(b["slug"], leaf["path"])
            for n in leaf["list"]:
                todo.append((f"https://resheba.top/{leaf['path']}/{n}.{EXT}",
                             os.path.join(d, fname(n, 1)), (b["slug"], leaf["path"], n)))
    phase(todo, "листы 1", memo)

    # фазы 2..4: следующий лист только там, где предыдущий реально лежит на диске
    for sheet in range(2, 5):
        todo = []
        for b in cat["books"]:
            if sheet > limit[b["slug"]]:
                continue
            for leaf in b["leaves"]:
                d = local_dir(b["slug"], leaf["path"])
                for n in leaf["list"]:
                    if os.path.exists(os.path.join(d, fname(n, sheet - 1))):
                        todo.append((f"https://resheba.top/{leaf['path']}/{n}_{sheet}.{EXT}",
                                     os.path.join(d, fname(n, sheet)),
                                     (b["slug"], leaf["path"], n)))
        if not todo:
            break
        phase(todo, f"листы {sheet}", memo)

    save_memo(memo)

    # манифест с диска
    man = defaultdict(dict)
    gaps = []
    for b in cat["books"]:
        for leaf in b["leaves"]:
            d = local_dir(b["slug"], leaf["path"])
            for n in leaf["list"]:
                sheets = 0
                while sheets + 1 <= limit[b["slug"]] and \
                        os.path.exists(os.path.join(d, fname(n, sheets + 1))):
                    sheets += 1
                if sheets:
                    man[b["slug"]][f"{leaf['path']}|{n}"] = sheets
                else:
                    gaps.append((b["slug"], leaf["path"], n))
    with open(os.path.join(DATA, "downloads.json"), "w", encoding="utf-8") as f:
        json.dump(man, f, ensure_ascii=False)

    n_files = sum(1 for _r, _d, fs in os.walk(IMG) for x in fs if x.endswith("." + EXT))
    declared = sum(len(l["list"]) for b in cat["books"] for l in b["leaves"])
    print("\n=== итог")
    print(f"номеров заявлено: {declared}, с ответами: {sum(len(v) for v in man.values())}, "
          f"картинок: {n_files}, без ответа: {len(gaps)}")
    for slug, path, n in gaps:
        print(f"  пусто: {slug} {path} #{n}")
    print("размер:", subprocess.run(["du", "-sh", IMG], capture_output=True, text=True).stdout.strip())
    return 0


if __name__ == "__main__":
    sys.exit(main())
