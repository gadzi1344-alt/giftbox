# GiftBox на Render

1. Создай репозиторий на GitHub и загрузи туда все файлы из этой папки.
2. Создай базу на upstash.com (Redis, бесплатный тариф) и скопируй REST URL и REST TOKEN.
3. На render.com: New → Blueprint (или Web Service) → выбери репозиторий.
4. В Environment задай переменные:
   - BOT_TOKEN: токен от @BotFather (отдельный бот для игры)
   - ADMIN_PASSWORD: длинный пароль для сайта /admin
   - ADMIN_IDS: твой Telegram id (несколько через запятую)
   - UPSTASH_REDIS_REST_URL и UPSTASH_REDIS_REST_TOKEN
5. После деплоя напиши боту /start. Адрес игры: https://имя.onrender.com
6. Админка: https://имя.onrender.com/admin. Команды админа в боте: /stats, /give ID N, /ban ID, /newpromo КОД N, /delpromo КОД.

Без Upstash игроки пропадают при каждом перезапуске сервера.
Локально: запусти start.bat (бот работает без webhook, админка на 127.0.0.1:3000/admin).
