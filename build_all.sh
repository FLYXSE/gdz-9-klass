#!/usr/bin/env bash
# Полное воспроизведение архива: каталог -> сканы -> данные сайта -> тест.
set -euo pipefail
cd "$(dirname "$0")"

echo "== 1/4 каталог учебников (resheba.top/gdz/9-klass)"
python3 scraper/discover.py

echo "== 2/4 сканы ответов"
python3 scraper/fetch_answers.py

echo "== 3/4 данные сайта"
python3 scraper/build.py

echo "== 4/4 офлайн-тест (нужен: cd scraper && npm install)"
node scraper/site.test.js

echo
echo "Готово. Откройте site/index.html двойным кликом."
