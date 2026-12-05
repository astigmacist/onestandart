#!/bin/zsh
cd "$(dirname "$0")" || exit 1
if ! command -v node >/dev/null; then
  echo 'Нужен Node.js 22.13 или новее.'
  read -r 'reply?Нажмите Enter для выхода'
  exit 1
fi
if [ ! -d node_modules ]; then npm ci || exit 1; fi
if [ ! -f dist/index.html ]; then npm run build || exit 1; fi
echo 'One Standart — локальная версия'
echo 'Откройте http://127.0.0.1:4311 в браузере. Для остановки нажмите Ctrl+C.'
npm start
