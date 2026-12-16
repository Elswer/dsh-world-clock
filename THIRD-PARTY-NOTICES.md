# Сторонние компоненты / Third-party notices

Пакет `dsh-world-clock` — производная работа. Ниже перечислено, что именно
заимствовано и на каких условиях это разрешено. Файл обязан ехать вместе с
пакетом: он входит в `files` в `package.json` и в список `FILES` скрипта
`scripts/install-profile.mjs`.

## dsh-api-dashboard 1.7.2

- Исходный плагин: <https://github.com/133563825as-ai/dsh-api-dashboard>
- Автор исходного плагина: GitHub-пользователь
  [133563825as-ai](https://github.com/133563825as-ai) (публичное имя в
  профиле не указано; в лицензии первоисточника указан коллективный
  copyright).
- Лицензия: MIT
- Copyright (c) 2026 dsh-api-dashboard contributors
- Лицензия первоисточника: [LICENSE в репозитории
  dsh-api-dashboard](https://github.com/133563825as-ai/dsh-api-dashboard/blob/693a85f1d915fd6fcc5caba27aa06a25a4a4f6db/LICENSE),
  проверена 16.12.2026; в пакете первоисточника `dsh-api-dashboard@1.7.2`
  также объявлена MIT.

**Что заимствовано.**

| Файл | Заимствованный материал |
| --- | --- |
| `lib/pricing.js` | таблица `MODEL_PRICES` (143 записи), таблицы `V4_RATES` (CNY и USD), список праздников Китая `CN_HOLIDAY_RANGES`, функции `bjtParts`, `isCnHoliday`, `isPeakTime`, `matchModelPrice`, `nativeCurrencyOf`, `convertPrice`, регулярное выражение `SAFE_SUFFIX_RE`, а также снимок прайса `docs/PRICING-20261010.md` |
| `lib/usage.js` | правила свёртки лога: откуда берётся образец `usage`, замена образца по `(turn, step)`, граница `llm/retry-started`, учёт `inheritedEventCount` (fork) |

**Что НЕ заимствовано:** ассеты (`assets/`), браузерная половина
(`client/client.js`), сетевая часть, запросы балансов, конфигурация панели.
Совпадений по хэшам среди файлов `lib/`, `test/` и `scripts/` нет.

**Отличия от источника** (сознательные, зафиксированы в шапках файлов):
неизвестная модель не получает цену по умолчанию — вместо выдуманного числа
показывается «нет цены»; курс валюты `cnyPerUsd` вынесен в конфигурацию.

Полный текст лицензии источника воспроизводится ниже целиком.

```text
MIT License

Copyright (c) 2026 dsh-api-dashboard contributors

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

## Собственный вклад

Всё остальное в пакете — `lib/index.js`, `lib/client.js`, `test/`, `scripts/`,
документация — написано для этого проекта и распространяется на условиях
[LICENSE](LICENSE) (MIT, Copyright (c) 2026 dsh-world-clock contributors).

## English: upstream attribution

`dsh-world-clock` is a derivative work. The upstream plugin and its author must
be credited together with this package:

- Upstream plugin: [dsh-api-dashboard](https://github.com/133563825as-ai/dsh-api-dashboard), version 1.7.2.
- Upstream author/owner: GitHub user [133563825as-ai](https://github.com/133563825as-ai).
- Upstream license: MIT, Copyright (c) 2026 dsh-api-dashboard contributors.
- Verified upstream license text: [LICENSE at commit `693a85f1`](https://github.com/133563825as-ai/dsh-api-dashboard/blob/693a85f1d915fd6fcc5caba27aa06a25a4a4f6db/LICENSE).

Borrowed material: the pricing tables and calendar functions in
`lib/pricing.js`, and the session-log folding rules in `lib/usage.js`.
Everything else in this package is original work by the `dsh-world-clock`
contributors and is licensed under [LICENSE](LICENSE) (MIT).

The complete MIT permission notice and copyright notice of the upstream work
are reproduced above verbatim. They must remain with every copy or substantial
portion of this derivative work.
