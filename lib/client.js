/**
 * dsh-world-clock — браузерная половина: часы Москвы и Пекина в правом нижнем
 * углу колонки чата DeepSeek Harness.
 *
 * Модуль грузится ленивым CJS-загрузчиком DSH: скрипт только регистрирует
 * фабрику, тело выполняется при первом обращении. Зависимости берутся из
 * статической таблицы оболочки (react). Регистрация — слот `shell.overlay`
 * (list, root): он покрывает всё окно и не участвует в раскладке колонок.
 *
 * Колонка чата не имеет своего слота, поэтому её прямоугольник берётся из DOM:
 * от корня компонента вверх ищется слой `[data-shell-overlay]`, у его родителя
 * (кадра) — дочерний элемент с `grid-area: 1/2` (центральная колонка). Корень
 * компонента растягивается ровно по этой колонке, и четыре угла привязки
 * становятся её углами. Верхние углы при этом отсчитываются не от края колонки,
 * а от низа её шапки (`header`): иначе плашка ложится на заголовок сессии, режим
 * и счётчик фоновых задач. Нижние углы остаются у края колонки. Если колонку
 * найти не удалось (другая вёрстка, тесты, превью без кадра), корень занимает
 * весь слой, то есть прежние углы окна.
 *
 * Ошибка в этой половине роняет загрузку страницы целиком, поэтому apply()
 * полностью обёрнут в try/catch и ничего не требует, кроме сервиса `slots`.
 */
;(function () {
  if (typeof window === "undefined" || !window.__ModuleLoader__ || typeof window.__ModuleLoader__.load !== "function") return

  window.__ModuleLoader__.load({
    id: "dsh-world-clock",
    factory: function (require) {
      "use strict"
      var module = { exports: {} }
      var exports = module.exports
      Object.defineProperty(exports, Symbol.toStringTag, { value: "Module" })

      var react = require("react")
      var h = react.createElement

      var NS = "dsh-world-clock"
      var STYLE_ID = "dsh-world-clock/styles"
      var SECONDS_KEY = "dsh-world-clock:show-seconds"
      var ANCHOR_KEY = "dsh-world-clock:anchor"
      var TICK_EPSILON_MS = 32
      var PANEL_ID = "dsh-world-clock-panel"

      /** Настройки показа баланса: валюта и объём (чат или папка). */
      var CURRENCY_KEY = "dsh-world-clock:currency"
      var SCOPE_KEY = "dsh-world-clock:scope"
      var CURRENCY_USD = "USD"
      var CURRENCY_CNY = "CNY"
      var DEFAULT_CURRENCY = CURRENCY_USD
      var DEFAULT_SCOPE = "session"
      var DEFAULT_CNY_PER_USD = 7
      /** Сколько строк субагентов видно без прокрутки; остальные — скроллом. */
      var SUBAGENT_ROWS_VISIBLE = 3
      var SUBAGENT_ROW_PX = 24
      /** Защита от гигантских списков и циклов в графе субагентов. */
      var SESSION_LIMIT = 2000
      var DEPTH_LIMIT = 32

      /** Углы колонки чата: вертикаль + горизонталь. Порядок — обход по часовой. */
      var ANCHORS = ["br", "bl", "tr", "tl"]
      var DEFAULT_ANCHOR = "br"
      var SNAP_INSET_PX = 12
      var DRAG_THRESHOLD_PX = 4

      /**
       * Пятое место — полоса в шапке колонки. Там плашка становится одной
       * строкой: город, время и (по галочке) баланс. Держим его отдельно от
       * ANCHORS: у шапки нет второй оси, перебор углов идёт только по четырём.
       */
      var HEADER_ANCHOR = "header"

      /** Город в шапке и второй город для углов; хранятся раздельно. */
      var CITY_KEY = "dsh-world-clock:city-1"
      var SECOND_CITY_KEY = "dsh-world-clock:city-2"
      var DEFAULT_CITY = "moscow"
      var DEFAULT_SECOND_CITY = "beijing"

      /** Галочка «Баланс задачи» и выбор видов токенов. */
      var BALANCE_KEY = "dsh-world-clock:balance"
      var TOKENS_KEY = "dsh-world-clock:tokens"
      var TOKEN_KINDS = ["input", "cache", "output"]

      /** Режимы панели: разбор баланса, настройки, отчёт. */
      var PANEL_MODES = { balance: "balance", settings: "settings", report: "report" }

      /** Маркеры вёрстки оболочки: слой overlay и центральная колонка кадра. */
      var LAYER_ATTRIBUTE = "data-shell-overlay"
      var COLUMN_CLASS_HINT = "_centerCol"
      var CENTER_TRACK = "2"
      var ANCESTOR_LIMIT = 64
      var SEAT_TOLERANCE_PX = 0.5

      /** Замер шапки: сколько потомков смотреть и какие отступы считать нормой. */
      var HEADER_SCAN_LIMIT = 80
      var HEADER_CLUSTER_GAP_PX = 40
      var HEADER_CHAIN_GAP_PX = 8
      var HEADER_GAP_PX = 10
      var HEADER_INSET_PX = 12
      /** Шапка выше этого значения считается двухрядной: часы встают в первый ряд. */
      var HEADER_ROW_MAX_PX = 56
      var HEADER_ROW_PAD_PX = 4

      // Запасные хранилища для песочниц без useRef (тесты, превью): одна плашка на страницу.
      var SHARED_DRAG_REF = { current: null }
      var SHARED_SKIP_CLICK = { current: false }
      var SHARED_ROOT_REF = { current: null }
      var SHARED_STACK_REF = { current: null }
      var SHARED_PANEL_REF = { current: null }
      var SHARED_CHECK_REF = { current: null }
      var SHARED_HEADER_PROMPT_REF = { current: false }
      var SHARED_READER_REF = { reader: null, scope: undefined }
      var SHARED_BALANCE_REF = { snapshot: undefined, scope: undefined, currency: undefined, value: null }

      /**
       * Каталог городов. Выбор живёт в интерфейсе: два селекта в настройках
       * (город в шапке и второй город для углов), без правки `cordis.patch.yml`.
       * `fallbackOffsetMin` — запасной путь для сред без Intl: смещение зоны,
       * сдвиг от UTC в минутах. `accent` — цвет точки перед названием.
       */
      var CITY_CATALOG = [
        { id: "moscow", timeZone: "Europe/Moscow", accent: "#4d6bfe", fallbackOffsetMin: 180, names: { ru: "Москва", en: "Moscow", zh: "莫斯科" } },
        { id: "beijing", timeZone: "Asia/Shanghai", accent: "#e0552b", fallbackOffsetMin: 480, names: { ru: "Пекин", en: "Beijing", zh: "北京" } },
        { id: "hongkong", timeZone: "Asia/Hong_Kong", accent: "#d0453c", fallbackOffsetMin: 480, names: { ru: "Гонконг", en: "Hong Kong", zh: "香港" } },
        { id: "tokyo", timeZone: "Asia/Tokyo", accent: "#c2417a", fallbackOffsetMin: 540, names: { ru: "Токио", en: "Tokyo", zh: "东京" } },
        { id: "seoul", timeZone: "Asia/Seoul", accent: "#3f78c0", fallbackOffsetMin: 540, names: { ru: "Сеул", en: "Seoul", zh: "首尔" } },
        { id: "singapore", timeZone: "Asia/Singapore", accent: "#c8512f", fallbackOffsetMin: 480, names: { ru: "Сингапур", en: "Singapore", zh: "新加坡" } },
        { id: "bangkok", timeZone: "Asia/Bangkok", accent: "#a4632a", fallbackOffsetMin: 420, names: { ru: "Бангкок", en: "Bangkok", zh: "曼谷" } },
        { id: "delhi", timeZone: "Asia/Kolkata", accent: "#b8862a", fallbackOffsetMin: 330, names: { ru: "Дели", en: "Delhi", zh: "德里" } },
        { id: "dubai", timeZone: "Asia/Dubai", accent: "#a1852c", fallbackOffsetMin: 240, names: { ru: "Дубай", en: "Dubai", zh: "迪拜" } },
        { id: "telaviv", timeZone: "Asia/Jerusalem", accent: "#4f79a8", fallbackOffsetMin: 120, names: { ru: "Тель-Авив", en: "Tel Aviv", zh: "特拉维夫" } },
        { id: "istanbul", timeZone: "Europe/Istanbul", accent: "#b0543a", fallbackOffsetMin: 180, names: { ru: "Стамбул", en: "Istanbul", zh: "伊斯坦布尔" } },
        { id: "tbilisi", timeZone: "Asia/Tbilisi", accent: "#8a5a9e", fallbackOffsetMin: 240, names: { ru: "Тбилиси", en: "Tbilisi", zh: "第比利斯" } },
        { id: "yerevan", timeZone: "Asia/Yerevan", accent: "#9a5b3f", fallbackOffsetMin: 240, names: { ru: "Ереван", en: "Yerevan", zh: "埃里温" } },
        { id: "almaty", timeZone: "Asia/Almaty", accent: "#3f8f7a", fallbackOffsetMin: 300, names: { ru: "Алматы", en: "Almaty", zh: "阿拉木图" } },
        { id: "tashkent", timeZone: "Asia/Tashkent", accent: "#4a86a8", fallbackOffsetMin: 300, names: { ru: "Ташкент", en: "Tashkent", zh: "塔什干" } },
        { id: "minsk", timeZone: "Europe/Minsk", accent: "#5a6f9e", fallbackOffsetMin: 180, names: { ru: "Минск", en: "Minsk", zh: "明斯克" } },
        { id: "warsaw", timeZone: "Europe/Warsaw", accent: "#9e5a6c", fallbackOffsetMin: 60, names: { ru: "Варшава", en: "Warsaw", zh: "华沙" } },
        { id: "berlin", timeZone: "Europe/Berlin", accent: "#6b6b8f", fallbackOffsetMin: 60, names: { ru: "Берлин", en: "Berlin", zh: "柏林" } },
        { id: "paris", timeZone: "Europe/Paris", accent: "#7a6ba8", fallbackOffsetMin: 60, names: { ru: "Париж", en: "Paris", zh: "巴黎" } },
        { id: "madrid", timeZone: "Europe/Madrid", accent: "#a86b3f", fallbackOffsetMin: 60, names: { ru: "Мадрид", en: "Madrid", zh: "马德里" } },
        { id: "london", timeZone: "Europe/London", accent: "#4f6f8f", fallbackOffsetMin: 0, names: { ru: "Лондон", en: "London", zh: "伦敦" } },
        { id: "newyork", timeZone: "America/New_York", accent: "#3f5f9e", fallbackOffsetMin: -300, names: { ru: "Нью-Йорк", en: "New York", zh: "纽约" } },
        { id: "losangeles", timeZone: "America/Los_Angeles", accent: "#6f8f3f", fallbackOffsetMin: -480, names: { ru: "Лос-Анджелес", en: "Los Angeles", zh: "洛杉矶" } },
        { id: "saopaulo", timeZone: "America/Sao_Paulo", accent: "#3f8f5a", fallbackOffsetMin: -180, names: { ru: "Сан-Паулу", en: "São Paulo", zh: "圣保罗" } },
        { id: "sydney", timeZone: "Australia/Sydney", accent: "#5a8f9e", fallbackOffsetMin: 600, names: { ru: "Сидней", en: "Sydney", zh: "悉尼" } }
      ]

      /** Две зоны по умолчанию — тот же порядок, что был до каталога. */
      var ZONES = [cityById(DEFAULT_CITY), cityById(DEFAULT_SECOND_CITY)]

      function cityById(id) {
        for (var index = 0; index < CITY_CATALOG.length; index += 1) {
          if (CITY_CATALOG[index].id === id) return CITY_CATALOG[index]
        }
        return CITY_CATALOG[0]
      }

      function isCityId(value) {
        if (typeof value !== "string" || value === "") return false
        for (var index = 0; index < CITY_CATALOG.length; index += 1) {
          if (CITY_CATALOG[index].id === value) return true
        }
        return false
      }

      /** Название города по языку интерфейса; неизвестный язык падает в русский. */
      function cityName(city) {
        if (!city || typeof city !== "object") return ""
        var names = city.names && typeof city.names === "object" ? city.names : null
        if (names === null) return city.id || ""
        var locale = uiLocale().slice(0, 2).toLowerCase()
        return names[locale] || names.ru || names.en || city.id || ""
      }

      /** Подписи по языкам интерфейса; ru — значения по умолчанию. */
      var DICT = {
        ru: {
          moscow: "Москва",
          beijing: "Пекин",
          group: "Мировые часы",
          toggle: "Показать или скрыть секунды",
          drag: "Перетащите в шапку чата или в другой угол колонки; стрелки тоже двигают",
          headerSlot: "Отпустите, чтобы перенести часы в шапку",
          settings: "Настройки",
          settingsOpen: "Настройки часов и баланса",
          settingsHint: "Правый клик по часам открывает настройки",
          cityHeader: "Город в шапке",
          citySecond: "Второй город",
          cityHint: "В шапке помещается один город; в углу показываются оба",
          showBalance: "Показывать баланс задачи",
          balanceHint: "Строка с ▶ и суммой — та же, что и раньше",
          tokensSection: "Токены",
          tokenInShort: "вх",
          tokenCacheShort: "кеш",
          tokenOutShort: "вых",
          tokenInput: "вход без кеша",
          tokenCache: "вход с кешем",
          tokenOutput: "вывод",
          tokensHint: "Выбранные виды показываются по задаче, папке и субагентам",
          reportOpen: "Отчёт по затратам",
          reportTitle: "Отчёт по затратам",
          reportScope: "Папка",
          reportEmpty: "Нет данных для отчёта",
          reportDownloadMd: "Скачать .md",
          reportDownloadCsv: "Скачать .csv",
          reportNote: "Оценка по логам сессий, а не счёт провайдера",
          reportTask: "Задача",
          reportSubagent: "Субагент",
          reportTotal: "Итого по папке",
          reportChats: "Чатов",
          reportSubagents: "Субагентов",
          reportKind: "Тип",
          reportSubject: "Задача / субагент",
          reportProvider: "Провайдер",
          reportCost: "Стоимость",
          reportCacheRead: "Кеш: чтение",
          reportCacheWrite: "Кеш: запись",
          reportDownloadXlsx: "Скачать .xlsx",
          back: "Назад к балансу",
          close: "Закрыть",
          tokensShort: "Токены",
          spend: "Баланс задачи",
          spendOpen: "Показать баланс задачи",
          spendClose: "Скрыть баланс задачи",
          spendHint: "Оценка по логу этой задачи",
          noData: "нет данных",
          panelTitle: "Баланс задачи",
          providers: "Провайдеры",
          providersEmpty: "В этой задаче запросов ещё не было",
          providersKeys: "Ключи живут в DSH, а не в часах: провайдер подключается в настройках DSH. Часы ключи не хранят и в сеть не ходят — сумма считается по логу сессии.",
          unpriced: "Без цены в прайсе",
          prices: "Прайс от",
          updated: "Обновлено",
          note: "Оценка по логу, а не счёт провайдера",
          scopeChat: "Чат",
          scopeFolder: "Папка",
          scopeChatHint: "Показать баланс текущего чата",
          scopeFolderHint: "Показать баланс всей рабочей папки",
          noFolder: "У задачи нет рабочей папки",
          ownSession: "Своя сессия",
          currentChat: "Текущий чат",
          subagents: "Субагенты ({n})",
          subagentsNone: "Субагентов нет",
          subagentsMissing: "Нет данных у {n}",
          otherChats: "Другие задачи ({n})",
          rate: "Курс: 1 $ = {rate} ¥",
          showInUsd: "Показать в долларах",
          showInCny: "Показать в юанях",
          unconverted: "Без пересчёта"
        },
        en: {
          moscow: "Moscow",
          beijing: "Beijing",
          group: "World clock",
          toggle: "Show or hide seconds",
          drag: "Drag into the chat header or to another corner of the column; arrows move it too",
          headerSlot: "Drop to move the clock into the header",
          settings: "Settings",
          settingsOpen: "Clock and balance settings",
          settingsHint: "Right-click the clock to open settings",
          cityHeader: "City in the header",
          citySecond: "Second city",
          cityHint: "The header fits one city; a corner shows both",
          showBalance: "Show the task balance",
          balanceHint: "The same ▶ row with the amount as before",
          tokensSection: "Tokens",
          tokenInShort: "in",
          tokenCacheShort: "cache",
          tokenOutShort: "out",
          tokenInput: "input, uncached",
          tokenCache: "input, cached",
          tokenOutput: "output",
          tokensHint: "Selected kinds appear for the task, folder and subagents",
          reportOpen: "Cost report",
          reportTitle: "Cost report",
          reportScope: "Folder",
          reportEmpty: "Nothing to report",
          reportDownloadMd: "Download .md",
          reportDownloadCsv: "Download .csv",
          reportNote: "Estimated from session logs, not a provider bill",
          reportTask: "Task",
          reportSubagent: "Subagent",
          reportTotal: "Folder total",
          reportChats: "Chats",
          reportSubagents: "Subagents",
          reportKind: "Kind",
          reportSubject: "Task / subagent",
          reportProvider: "Provider",
          reportCost: "Cost",
          reportCacheRead: "Cache read",
          reportCacheWrite: "Cache write",
          reportDownloadXlsx: "Download .xlsx",
          back: "Back to balance",
          close: "Close",
          tokensShort: "Tokens",
          spend: "Task balance",
          spendOpen: "Show task balance",
          spendClose: "Hide task balance",
          spendHint: "Estimate from this task's log",
          noData: "no data",
          panelTitle: "Task balance",
          providers: "Providers",
          providersEmpty: "No requests in this task yet",
          providersKeys: "Keys live in DSH, not in the clock: providers are connected in DSH settings. The clock stores no keys and makes no network calls — the amount comes from the session log.",
          unpriced: "Not in price list",
          prices: "Prices from",
          updated: "Updated",
          note: "Log estimate, not a provider bill",
          scopeChat: "Chat",
          scopeFolder: "Folder",
          scopeChatHint: "Show the current chat balance",
          scopeFolderHint: "Show the whole folder balance",
          noFolder: "This task has no working folder",
          ownSession: "This session",
          currentChat: "Current chat",
          subagents: "Subagents ({n})",
          subagentsNone: "No subagents",
          subagentsMissing: "No data for {n}",
          otherChats: "Other tasks ({n})",
          rate: "Rate: 1 $ = {rate} ¥",
          showInUsd: "Show in US dollars",
          showInCny: "Show in yuan",
          unconverted: "Not converted"
        },
        zh: {
          moscow: "莫斯科",
          beijing: "北京",
          group: "世界时钟",
          toggle: "显示或隐藏秒",
          drag: "拖到聊天标题栏或其他角落，也可以用方向键移动",
          headerSlot: "松开即可把时钟移到标题栏",
          settings: "设置",
          settingsOpen: "时钟和余额设置",
          settingsHint: "右键点击时钟可打开设置",
          cityHeader: "标题栏城市",
          citySecond: "第二个城市",
          cityHint: "标题栏只放一个城市；角落显示两个",
          showBalance: "显示任务余额",
          balanceHint: "与以前相同的 ▶ 和金额行",
          tokensSection: "令牌",
          tokenInShort: "入",
          tokenCacheShort: "缓",
          tokenOutShort: "出",
          tokenInput: "输入（未命中缓存）",
          tokenCache: "输入（命中缓存）",
          tokenOutput: "输出",
          tokensHint: "所选类型会按任务、文件夹和子代理显示",
          reportOpen: "费用报告",
          reportTitle: "费用报告",
          reportScope: "文件夹",
          reportEmpty: "没有可报告的数据",
          reportDownloadMd: "下载 .md",
          reportDownloadCsv: "下载 .csv",
          reportNote: "按会话日志估算，并非服务商账单",
          reportTask: "任务",
          reportSubagent: "子代理",
          reportTotal: "文件夹合计",
          reportChats: "聊天数",
          reportSubagents: "子代理数",
          reportKind: "类型",
          reportSubject: "任务 / 子代理",
          reportProvider: "服务商",
          reportCost: "费用",
          reportCacheRead: "缓存读取",
          reportCacheWrite: "缓存写入",
          reportDownloadXlsx: "下载 .xlsx",
          back: "返回余额",
          close: "关闭",
          tokensShort: "令牌",
          spend: "任务余额",
          spendOpen: "显示任务余额",
          spendClose: "隐藏任务余额",
          spendHint: "按本任务日志估算",
          noData: "暂无数据",
          panelTitle: "任务余额",
          providers: "服务商",
          providersEmpty: "此任务尚无请求",
          providersKeys: "密钥保存在 DSH，而非时钟：服务商在 DSH 设置中连接。时钟不保存密钥，也不发起网络请求——金额按会话日志计算。",
          unpriced: "价目表中没有",
          prices: "价目表版本",
          updated: "更新于",
          note: "按日志估算，并非服务商账单",
          scopeChat: "聊天",
          scopeFolder: "文件夹",
          scopeChatHint: "显示当前聊天的余额",
          scopeFolderHint: "显示整个工作文件夹的余额",
          noFolder: "该任务没有工作文件夹",
          ownSession: "本会话",
          currentChat: "当前聊天",
          subagents: "子代理（{n}）",
          subagentsNone: "没有子代理",
          subagentsMissing: "{n} 个没有数据",
          otherChats: "其他任务（{n}）",
          rate: "汇率：1 $ = {rate} ¥",
          showInUsd: "以美元显示",
          showInCny: "以人民币显示",
          unconverted: "未换算"
        }
      }

      var FALLBACK_LABELS = DICT.ru

      // Корень по умолчанию растянут на весь слой (углы окна). Когда колонка
      // чата измерена, инлайн-стили ставят его ровно по ней, а четыре правила
      // data-anchor раскладывают стек по углам корня — то есть по её углам.
      //
      // Внутри стека три этажа: плашка времени, строка расхода (кнопка ▶ и
      // сумма справа от неё) и раскрытая панель. Углы и координаты
      // перетаскивания живут на стеке, поэтому панель едет вместе с плашкой.
      var CSS = [
        ".dshwc{position:absolute;inset:0;z-index:30;pointer-events:none}",
        ".dshwc__stack{position:absolute;right:12px;bottom:12px;display:flex;flex-direction:column;gap:6px;",
        "align-items:flex-end;max-width:calc(100% - 24px);pointer-events:none}",
        ".dshwc[data-anchor=\"br\"] .dshwc__stack{right:12px;bottom:12px;left:auto;top:auto}",
        ".dshwc[data-anchor=\"bl\"] .dshwc__stack{align-items:flex-start;left:12px;right:auto}",
        ".dshwc[data-anchor=\"tr\"] .dshwc__stack{top:calc(var(--dshwc-top,0px) + 12px);bottom:auto}",
        ".dshwc[data-anchor=\"tl\"] .dshwc__stack{align-items:flex-start;left:12px;right:auto;top:calc(var(--dshwc-top,0px) + 12px);bottom:auto}",
        ".dshwc__pill{position:static;pointer-events:auto;display:inline-flex;flex-direction:column;gap:3px;margin:0;padding:6px 10px 6px 9px;",
        "border:1px solid var(--dsw-alias-border-l2,rgb(0 0 0/12%));border-radius:10px;",
        "background:var(--dsw-alias-bg-overlay,#fff);",
        "background:color-mix(in srgb,var(--dsw-alias-bg-overlay,#fff) 92%,transparent);",
        "backdrop-filter:blur(10px);-webkit-backdrop-filter:blur(10px);",
        "box-shadow:0 2px 10px rgb(0 0 0/10%);color:var(--dsw-alias-label-primary,#0f1115);",
        "font:500 12px/1.25 var(--dsw-alias-font-ui,system-ui,-apple-system,\"Segoe UI\",sans-serif);",
        "font-variant-numeric:tabular-nums;text-align:left;cursor:grab;user-select:none;-webkit-user-select:none;",
        "-webkit-user-drag:none;touch-action:none;",
        "transition:border-color .15s ease,box-shadow .15s ease}",
        ".dshwc__pill:hover{border-color:var(--dsw-alias-border-l3,rgb(0 0 0/22%));box-shadow:0 4px 16px rgb(0 0 0/14%)}",
        ".dshwc__pill:focus-visible{outline:2px solid var(--dsw-alias-brand-primary,#4d6bfe);outline-offset:2px}",
        ".dshwc[data-dragging=\"1\"] .dshwc__pill{cursor:grabbing}",
        ".dshwc[data-dragging=\"1\"] .dshwc__stack{box-shadow:0 10px 28px rgb(0 0 0/20%)}",
        ".dshwc__hints{position:absolute;inset:0;pointer-events:none}",
        ".dshwc__hint{position:absolute;width:36px;height:36px;border:1.5px dashed var(--dsw-alias-border-l3,rgb(0 0 0/22%));",
        "border-radius:9px;opacity:0;transition:opacity .12s ease,background-color .12s ease,border-color .12s ease}",
        ".dshwc__hint[data-corner=\"br\"]{right:8px;bottom:8px}",
        ".dshwc__hint[data-corner=\"bl\"]{left:8px;bottom:8px}",
        ".dshwc__hint[data-corner=\"tr\"]{right:8px;top:calc(var(--dshwc-top,0px) + 8px)}",
        ".dshwc__hint[data-corner=\"tl\"]{left:8px;top:calc(var(--dshwc-top,0px) + 8px)}",
        ".dshwc[data-dragging=\"1\"] .dshwc__hint{opacity:1}",
        ".dshwc__hint--on{border-color:var(--dsw-alias-brand-primary,#4d6bfe);background:rgb(77 107 254/12%)}",
        ".dshwc__row{display:flex;align-items:center;gap:6px;white-space:nowrap}",
        ".dshwc__dot{width:6px;height:6px;border-radius:50%;flex:none}",
        ".dshwc__city{color:var(--dsw-alias-label-secondary,#61666b);font-size:11px;min-width:44px}",
        ".dshwc__time{color:var(--dsw-alias-label-primary,#0f1115);font-size:13px;font-weight:600;letter-spacing:.01em}",
        ".dshwc__offset{color:var(--dsw-alias-label-tertiary,#81858c);font-size:10px;margin-left:1px}",
        // Строка расхода: кнопка ▶ слева, сумма справа от неё, вся строка
        // прижата к тому же краю, что и плашка.
        ".dshwc__meter{pointer-events:auto;display:inline-flex;align-items:center;gap:6px;direction:ltr;",
        "padding:2px 4px 2px 2px;border-radius:8px;",
        "color:var(--dsw-alias-label-secondary,#61666b);",
        "font:500 12px/1.2 var(--dsw-alias-font-ui,system-ui,-apple-system,\"Segoe UI\",sans-serif);",
        "font-variant-numeric:tabular-nums}",
        ".dshwc__check{display:inline-flex;align-items:center;justify-content:center;width:18px;height:18px;flex:none;margin:0;padding:0;",
        "border:1px solid var(--dsw-alias-border-l2,rgb(0 0 0/12%));border-radius:5px;background:transparent;",
        "color:var(--dsw-alias-label-tertiary,#81858c);cursor:pointer;",
        "transition:color .15s ease,border-color .15s ease,background-color .15s ease,transform .15s ease}",
        ".dshwc__check:hover{border-color:var(--dsw-alias-border-l3,rgb(0 0 0/22%));color:var(--dsw-alias-label-primary,#0f1115)}",
        ".dshwc__check:focus-visible{outline:2px solid var(--dsw-alias-brand-primary,#4d6bfe);outline-offset:2px}",
        ".dshwc__check[aria-expanded=\"true\"]{border-color:var(--dsw-alias-brand-primary,#4d6bfe);color:var(--dsw-alias-brand-primary,#4d6bfe)}",
        // Треугольник ▶ нарисован рамками, а не svg: иконка не зависит от того,
        // как фабрика элементов оболочки обходится с SVG-namespace.
        ".dshwc__check::before{content:\"\";display:block;width:0;height:0;margin-left:1px;",
        "border-top:5px solid transparent;border-bottom:5px solid transparent;border-left:7px solid currentColor;",
        "transition:transform .15s ease}",
        ".dshwc__check[aria-expanded=\"true\"]::before{transform:rotate(90deg)}",
        ".dshwc__amount{color:var(--dsw-alias-label-primary,#0f1115);font-weight:600;white-space:nowrap;",
        "display:inline-flex;align-items:baseline;gap:0}",
        ".dshwc__amount--muted{color:var(--dsw-alias-label-tertiary,#81858c);font-weight:500}",
        ".dshwc__meterBody{display:inline-flex;flex-direction:column;align-items:flex-start;gap:1px;min-width:0}",
        ".dshwc__approx{margin-right:3px}",
        ".dshwc__cur{display:inline;margin:0 1px 0 0;padding:0;border:0;background:transparent;color:inherit;",
        "font:inherit;font-weight:600;line-height:inherit;cursor:pointer;border-radius:3px}",
        ".dshwc__cur:hover{color:var(--dsw-alias-brand-primary,#4d6bfe)}",
        ".dshwc__cur:focus-visible{outline:2px solid var(--dsw-alias-brand-primary,#4d6bfe);outline-offset:1px}",
        ".dshwc__value{white-space:nowrap}",
        ".dshwc__scopeCaption{margin:0;padding:0;border:0;background:transparent;color:var(--dsw-alias-label-tertiary,#81858c);",
        "font:500 10px/1.1 var(--dsw-alias-font-ui,system-ui,-apple-system,\"Segoe UI\",sans-serif);cursor:pointer;",
        "border-radius:3px;white-space:nowrap}",
        ".dshwc__scopeCaption:hover{color:var(--dsw-alias-label-primary,#0f1115)}",
        ".dshwc__scopeCaption:focus-visible{outline:2px solid var(--dsw-alias-brand-primary,#4d6bfe);outline-offset:1px}",
        ".dshwc__scopeCaption:disabled{cursor:default;opacity:.75}",
        ".dshwc__panel{position:absolute;pointer-events:auto;box-sizing:border-box;width:min(340px,calc(100vw - 16px));",
        "display:flex;flex-direction:column;overflow:auto;overscroll-behavior:contain;",
        "padding:10px 12px;border:1px solid var(--dsw-alias-border-l2,rgb(0 0 0/12%));border-radius:10px;",
        "background:var(--dsw-alias-bg-overlay,#fff);box-shadow:0 10px 28px rgb(0 0 0/18%);",
        "color:var(--dsw-alias-label-primary,#0f1115);",
        "font:400 12px/1.35 var(--dsw-alias-font-ui,system-ui,-apple-system,\"Segoe UI\",sans-serif);",
        "font-variant-numeric:tabular-nums;text-align:left}",
        ".dshwc__panel[data-side=\"up\"]{bottom:calc(100% + 8px)}",
        ".dshwc__panel[data-side=\"down\"]{top:calc(100% + 8px)}",
        ".dshwc__panel[data-align=\"right\"]{right:0;left:auto}",
        ".dshwc__panel[data-align=\"left\"]{left:0;right:auto}",
        ".dshwc__panelTitle{display:flex;align-items:baseline;justify-content:space-between;gap:8px;margin-bottom:6px}",
        ".dshwc__panelName{font-size:11px;font-weight:600;letter-spacing:.02em;text-transform:uppercase;color:var(--dsw-alias-label-secondary,#61666b)}",
        ".dshwc__panelSum{font-size:13px;font-weight:600}",
        ".dshwc__scopeTabs{display:flex;align-items:center;gap:4px;margin-bottom:6px}",
        ".dshwc__scopeTab{margin:0;padding:2px 8px;border:1px solid var(--dsw-alias-border-l2,rgb(0 0 0/12%));border-radius:999px;",
        "background:transparent;color:var(--dsw-alias-label-secondary,#61666b);cursor:pointer;",
        "font:500 11px/1.3 var(--dsw-alias-font-ui,system-ui,-apple-system,\"Segoe UI\",sans-serif)}",
        ".dshwc__scopeTab[aria-pressed=\"true\"]{border-color:var(--dsw-alias-brand-primary,#4d6bfe);color:var(--dsw-alias-brand-primary,#4d6bfe);background:rgb(77 107 254/8%)}",
        ".dshwc__scopeTab:disabled{opacity:.45;cursor:default}",
        ".dshwc__scopeTab:focus-visible{outline:2px solid var(--dsw-alias-brand-primary,#4d6bfe);outline-offset:1px}",
        ".dshwc__scopePath{margin:0 0 6px;color:var(--dsw-alias-label-tertiary,#81858c);font-size:10.5px;",
        "overflow:hidden;text-overflow:ellipsis;white-space:nowrap}",
        ".dshwc__line{display:flex;align-items:baseline;justify-content:space-between;gap:10px;padding:2px 0}",
        ".dshwc__lineName{color:var(--dsw-alias-label-secondary,#61666b);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}",
        ".dshwc__lineValue{font-weight:500;white-space:nowrap}",
        ".dshwc__subHead{display:flex;align-items:baseline;justify-content:space-between;gap:10px;padding:2px 0;color:var(--dsw-alias-label-secondary,#61666b)}",
        ".dshwc__subHeadValue{font-weight:500;white-space:nowrap;color:var(--dsw-alias-label-primary,#0f1115)}",
        ".dshwc__subList{max-height:72px;overflow-y:auto;overscroll-behavior:contain;scrollbar-width:thin;",
        "scrollbar-color:var(--dsw-alias-border-l3,rgb(0 0 0/22%)) transparent;padding-right:2px}",
        ".dshwc__subList:focus-visible{outline:2px solid var(--dsw-alias-brand-primary,#4d6bfe);outline-offset:2px;border-radius:4px}",
        ".dshwc__subList::-webkit-scrollbar{width:7px}",
        ".dshwc__subList::-webkit-scrollbar-thumb{background:var(--dsw-alias-border-l3,rgb(0 0 0/22%));border-radius:4px}",
        ".dshwc__subList::-webkit-scrollbar-track{background:transparent}",
        ".dshwc__subRow{display:flex;align-items:baseline;justify-content:space-between;gap:10px;height:24px;line-height:24px}",
        ".dshwc__subName{color:var(--dsw-alias-label-secondary,#61666b);overflow:hidden;text-overflow:ellipsis;white-space:nowrap;min-width:0}",
        ".dshwc__subCost{font-weight:500;white-space:nowrap;flex:none}",
        ".dshwc__subCost--muted{color:var(--dsw-alias-label-tertiary,#81858c);font-weight:400}",
        ".dshwc__section{margin-top:8px;padding-top:8px;border-top:1px solid var(--dsw-alias-border-l1,rgb(0 0 0/7%))}",
        ".dshwc__note{margin-top:8px;color:var(--dsw-alias-label-tertiary,#81858c);font-size:11px;line-height:1.3}",
        // Шапка: строка «часы + баланс» в один ряд. Координаты полосы приходят
        // инлайн-стилем из замера, потому что зависят от чужих контролов справа.
        ".dshwc[data-anchor=\"header\"] .dshwc__stack{flex-direction:row;align-items:center;gap:8px;max-width:none}",
        ".dshwc__pill--mini{flex-direction:row;align-items:baseline;gap:5px;padding:3px 8px;border-radius:8px}",
        ".dshwc__pill--mini .dshwc__dot{align-self:center}",
        ".dshwc__pill--mini .dshwc__city{min-width:0;font-size:11px;white-space:nowrap}",
        ".dshwc__pill--mini .dshwc__time{font-size:12px}",
        // В шапке места мало: сумма и подпись объёма в одну строку, токены — под ними.
        ".dshwc[data-anchor=\"header\"] .dshwc__meterBody{flex-direction:row;flex-wrap:wrap;align-items:baseline;gap:0 6px}",
        ".dshwc[data-anchor=\"header\"] .dshwc__tokens{flex-basis:100%}",
        ".dshwc[data-anchor=\"header\"] .dshwc__meter{gap:4px}",
        ".dshwc__hint[data-corner=\"header\"]{border-style:dashed;border-radius:8px}",
        // Токены: третья строка плашки и хвост строк панели.
        ".dshwc__tokens{color:var(--dsw-alias-label-tertiary,#81858c);font-size:10px;line-height:1.15;white-space:nowrap}",
        ".dshwc__lineTokens{margin-left:auto;color:var(--dsw-alias-label-tertiary,#81858c);font-size:10px;white-space:nowrap}",
        ".dshwc__subTokens{color:var(--dsw-alias-label-tertiary,#81858c);font-size:10px;margin-left:6px;flex:none}",
        // Панель: шапка с кнопкой настроек, поля выбора, отчёт.
        ".dshwc__panelHead{display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:6px}",
        ".dshwc__iconBtn{display:inline-flex;align-items:center;justify-content:center;width:20px;height:20px;margin:0;padding:0;",
        "border:1px solid transparent;border-radius:5px;background:transparent;color:var(--dsw-alias-label-tertiary,#81858c);",
        "font:600 12px/1 var(--dsw-alias-font-ui,system-ui,-apple-system,\"Segoe UI\",sans-serif);cursor:pointer}",
        ".dshwc__iconBtn:hover{color:var(--dsw-alias-label-primary,#0f1115);border-color:var(--dsw-alias-border-l2,rgb(0 0 0/12%))}",
        ".dshwc__iconBtn:focus-visible{outline:2px solid var(--dsw-alias-brand-primary,#4d6bfe);outline-offset:1px}",
        ".dshwc__field{display:flex;align-items:center;justify-content:space-between;gap:8px;padding:3px 0}",
        ".dshwc__fieldName{color:var(--dsw-alias-label-secondary,#61666b);white-space:nowrap}",
        ".dshwc__select{max-width:150px;margin:0;padding:2px 4px;border:1px solid var(--dsw-alias-border-l2,rgb(0 0 0/12%));",
        "border-radius:6px;background:var(--dsw-alias-bg-overlay,#fff);color:var(--dsw-alias-label-primary,#0f1115);",
        "font:500 11.5px/1.3 var(--dsw-alias-font-ui,system-ui,-apple-system,\"Segoe UI\",sans-serif)}",
        ".dshwc__select:focus-visible{outline:2px solid var(--dsw-alias-brand-primary,#4d6bfe);outline-offset:1px}",
        ".dshwc__switch{display:inline-flex;align-items:center;gap:6px;cursor:pointer;color:var(--dsw-alias-label-secondary,#61666b)}",
        ".dshwc__switch input{margin:0;accent-color:var(--dsw-alias-brand-primary,#4d6bfe)}",
        ".dshwc__switchBody{display:flex;flex-direction:column;gap:1px}",
        ".dshwc__tokenRows{display:flex;flex-direction:column;gap:3px;padding:2px 0}",
        ".dshwc__sectionTitle{margin:8px 0 2px;color:var(--dsw-alias-label-tertiary,#81858c);font-size:10px;",
        "letter-spacing:.04em;text-transform:uppercase}",
        ".dshwc__actions{display:flex;flex-wrap:wrap;gap:6px;margin-top:8px}",
        ".dshwc__btn{margin:0;padding:3px 9px;border:1px solid var(--dsw-alias-border-l2,rgb(0 0 0/12%));border-radius:6px;",
        "background:transparent;color:var(--dsw-alias-label-secondary,#61666b);cursor:pointer;",
        "font:500 11.5px/1.3 var(--dsw-alias-font-ui,system-ui,-apple-system,\"Segoe UI\",sans-serif)}",
        ".dshwc__btn:hover{color:var(--dsw-alias-label-primary,#0f1115);border-color:var(--dsw-alias-border-l3,rgb(0 0 0/22%))}",
        ".dshwc__btn:focus-visible{outline:2px solid var(--dsw-alias-brand-primary,#4d6bfe);outline-offset:1px}",
        ".dshwc__reportPre{margin:0;padding:6px 8px;max-height:240px;overflow:auto;white-space:pre;",
        "border:1px solid var(--dsw-alias-border-l1,rgb(0 0 0/7%));border-radius:6px;",
        "background:var(--dsw-alias-bg-l2,rgb(0 0 0/3%));color:var(--dsw-alias-label-secondary,#61666b);",
        "font:400 10.5px/1.4 ui-monospace,SFMono-Regular,Consolas,\"Liberation Mono\",monospace}",
        "@media (prefers-reduced-motion:reduce){.dshwc__pill,.dshwc__hint,.dshwc__check,.dshwc__check::before{transition:none}}"
      ].join("")

      //#region время

      function pad2(value) {
        return (value < 10 ? "0" : "") + value
      }

      function tryIntl(locale, options) {
        try {
          return new Intl.DateTimeFormat(locale, options)
        } catch (error) {
          return null
        }
      }

      var timeFormats = Object.create(null)

      function timeFormat(timeZone, withSeconds) {
        var key = timeZone + "|" + (withSeconds ? "s" : "m")
        var formatter = timeFormats[key]
        if (formatter === void 0) {
          formatter = tryIntl("en-GB", {
            timeZone: timeZone,
            hour: "2-digit",
            minute: "2-digit",
            second: withSeconds ? "2-digit" : void 0,
            hourCycle: "h23"
          })
          timeFormats[key] = formatter
        }
        return formatter
      }

      /** Время ЧЧ:ММ (или ЧЧ:ММ:СС) в указанной зоне; запасной путь без Intl. */
      function timeText(nowMs, zone, withSeconds) {
        var formatter = timeFormat(zone.timeZone, withSeconds)
        if (formatter !== null) {
          try {
            return formatter.format(new Date(nowMs))
          } catch (error) {
            /* падаем в запасной путь */
          }
        }
        var minutes = zone.fallbackOffsetMin
        var shifted = new Date(nowMs + minutes * 60000)
        var text = pad2(shifted.getUTCHours()) + ":" + pad2(shifted.getUTCMinutes())
        return withSeconds ? text + ":" + pad2(shifted.getUTCSeconds()) : text
      }

      var offsetFormats = Object.create(null)
      var offsetTexts = Object.create(null)

      /** Смещение зоны от UTC в виде +03 / +05:30; результат кешируется по зоне и месяцу. */
      function offsetText(zone, nowMs) {
        var monthKey = zone.timeZone + "|" + new Date(nowMs).toISOString().slice(0, 7)
        var cached = offsetTexts[monthKey]
        if (cached !== void 0) return cached

        var formatter = offsetFormats[zone.timeZone]
        if (formatter === void 0) {
          formatter = tryIntl("en-US", { timeZone: zone.timeZone, timeZoneName: "shortOffset" })
          offsetFormats[zone.timeZone] = formatter
        }

        var label = ""
        if (formatter !== null) {
          try {
            var parts = formatter.formatToParts(new Date(nowMs))
            for (var index = 0; index < parts.length; index += 1) {
              if (parts[index].type === "timeZoneName") {
                label = parts[index].value
                break
              }
            }
          } catch (error) {
            label = ""
          }
        }

        var match = /^GMT([+-])(\d{1,2})(?::(\d{2}))?$/.exec(label)
        if (match !== null) {
          label = match[1] + pad2(Number(match[2])) + (match[3] ? ":" + match[3] : "")
        } else if (/^GMT$/.test(label)) {
          label = "+00"
        } else {
          var total = zone.fallbackOffsetMin
          var sign = total < 0 ? "-" : "+"
          var absolute = Math.abs(total)
          label = sign + pad2(Math.floor(absolute / 60)) + (absolute % 60 ? ":" + pad2(absolute % 60) : "")
        }

        offsetTexts[monthKey] = label
        return label
      }

      function uiLocale() {
        try {
          var lang = document.documentElement && document.documentElement.getAttribute("lang")
          if (lang) return lang
        } catch (error) {
          /* игнорируем */
        }
        try {
          return navigator.language || "ru"
        } catch (error) {
          return "ru"
        }
      }

      /** Подробная строка для нативной подсказки: дата и время каждой зоны. */
      function detailText(nowMs, translate, zones) {
        var list = Array.isArray(zones) && zones.length > 0 ? zones : ZONES
        var locale = uiLocale()
        var lines = []
        for (var index = 0; index < list.length; index += 1) {
          var zone = list[index]
          var text
          if (typeof Intl !== "undefined" && typeof Intl.DateTimeFormat === "function") {
            var formatter = tryIntl(locale, {
              timeZone: zone.timeZone,
              dateStyle: "medium",
              timeStyle: "medium",
              hourCycle: "h23"
            })
            if (formatter !== null) {
              try {
                text = formatter.format(new Date(nowMs))
              } catch (error) {
                text = timeText(nowMs, zone, true)
              }
            } else {
              text = timeText(nowMs, zone, true)
            }
          } else {
            text = timeText(nowMs, zone, true)
          }
          lines.push(cityName(zone) + " — " + text + " (UTC" + offsetText(zone, nowMs) + ")")
        }
        return lines.join("\n")
      }

      /** Задержка до ближайшей границы секунды или минуты (плюс небольшой запас). */
      function tickDelay(nowMs, withSeconds) {
        var unit = withSeconds ? 1000 : 60000
        return unit - (nowMs % unit) + TICK_EPSILON_MS
      }

      //#endregion

      //#region настройка

      function readSecondsPreference() {
        try {
          var stored = window.localStorage.getItem(SECONDS_KEY)
          if (stored === "1") return true
          if (stored === "0") return false
        } catch (error) {
          /* приватный режим или запрет хранилища */
        }
        return false
      }

      function writeSecondsPreference(value) {
        try {
          window.localStorage.setItem(SECONDS_KEY, value ? "1" : "0")
        } catch (error) {
          /* не критично: выбор живёт до перезагрузки страницы */
        }
      }

      /** Привязка — один из четырёх углов или полоса шапки. */
      function isAnchor(value) {
        return value === HEADER_ANCHOR || ANCHORS.indexOf(value) !== -1
      }

      function readAnchorPreference() {
        try {
          var stored = window.localStorage.getItem(ANCHOR_KEY)
          if (stored !== null && isAnchor(stored)) return stored
        } catch (error) {
          /* приватный режим или запрет хранилища */
        }
        return DEFAULT_ANCHOR
      }

      function writeAnchorPreference(value) {
        try {
          window.localStorage.setItem(ANCHOR_KEY, value)
        } catch (error) {
          /* не критично: угол живёт до перезагрузки страницы */
        }
      }

      function isCurrency(value) {
        return value === CURRENCY_USD || value === CURRENCY_CNY
      }

      /** Валюта показа: по умолчанию доллары, сохранённый выбор важнее. */
      function readCurrencyPreference() {
        try {
          var stored = window.localStorage.getItem(CURRENCY_KEY)
          if (isCurrency(stored)) return stored
        } catch (error) {
          /* приватный режим или запрет хранилища */
        }
        return DEFAULT_CURRENCY
      }

      function writeCurrencyPreference(value) {
        if (!isCurrency(value)) return
        try {
          window.localStorage.setItem(CURRENCY_KEY, value)
        } catch (error) {
          /* не критично: выбор живёт до перезагрузки страницы */
        }
      }

      function isScope(value) {
        return value === "session" || value === "folder"
      }

      /** Объём показа: текущий чат или вся рабочая папка. */
      function readScopePreference() {
        try {
          var stored = window.localStorage.getItem(SCOPE_KEY)
          if (isScope(stored)) return stored
        } catch (error) {
          /* приватный режим или запрет хранилища */
        }
        return DEFAULT_SCOPE
      }

      function writeScopePreference(value) {
        if (!isScope(value)) return
        try {
          window.localStorage.setItem(SCOPE_KEY, value)
        } catch (error) {
          /* не критично: выбор живёт до перезагрузки страницы */
        }
      }

      /** Город: первый (шапка) или второй (углы). Мусор и чужой id не принимаются. */
      function readCityPreference(slot) {
        var key = slot === 2 ? SECOND_CITY_KEY : CITY_KEY
        var fallback = slot === 2 ? DEFAULT_SECOND_CITY : DEFAULT_CITY
        try {
          var stored = window.localStorage.getItem(key)
          if (isCityId(stored)) return stored
        } catch (error) {
          /* приватный режим или запрет хранилища */
        }
        return fallback
      }

      function writeCityPreference(slot, value) {
        if (!isCityId(value)) return
        try {
          window.localStorage.setItem(slot === 2 ? SECOND_CITY_KEY : CITY_KEY, value)
        } catch (error) {
          /* не критично: выбор живёт до перезагрузки страницы */
        }
      }

      /** Галочка «Баланс задачи»: по умолчанию включена — так было до неё. */
      function readBalancePreference() {
        try {
          var stored = window.localStorage.getItem(BALANCE_KEY)
          if (stored === "1") return true
          if (stored === "0") return false
        } catch (error) {
          /* приватный режим или запрет хранилища */
        }
        return true
      }

      function writeBalancePreference(value) {
        try {
          window.localStorage.setItem(BALANCE_KEY, value ? "1" : "0")
        } catch (error) {
          /* не критично */
        }
      }

      /**
       * Виды токенов. Хранятся одной строкой JSON; повреждённое значение
       * считается «ничего не выбрано» — строка без токенов безопаснее мусора.
       */
      function normalizeTokenKinds(value) {
        var source = value !== null && typeof value === "object" ? value : {}
        var result = {}
        for (var index = 0; index < TOKEN_KINDS.length; index += 1) {
          result[TOKEN_KINDS[index]] = source[TOKEN_KINDS[index]] === true
        }
        return result
      }

      function readTokenPreference() {
        try {
          var stored = window.localStorage.getItem(TOKENS_KEY)
          if (typeof stored === "string" && stored !== "") return normalizeTokenKinds(JSON.parse(stored))
        } catch (error) {
          /* приватный режим или испорченное значение */
        }
        return normalizeTokenKinds(null)
      }

      function writeTokenPreference(value) {
        try {
          window.localStorage.setItem(TOKENS_KEY, JSON.stringify(normalizeTokenKinds(value)))
        } catch (error) {
          /* не критично */
        }
      }

      /** Выбраны ли хотя бы одни токены: только тогда строка их печатает. */
      function anyTokenKind(kinds) {
        if (!kinds || typeof kinds !== "object") return false
        for (var index = 0; index < TOKEN_KINDS.length; index += 1) {
          if (kinds[TOKEN_KINDS[index]] === true) return true
        }
        return false
      }

      function clampValue(value, min, max) {
        if (max < min) return min
        if (value < min) return min
        if (value > max) return max
        return value
      }

      /** Угол, к которому ближе центр перетаскиваемой плашки. */
      function nearestAnchor(box, viewportWidth, viewportHeight) {
        if (!box) return DEFAULT_ANCHOR
        var centerX = box.left + box.width / 2
        var centerY = box.top + box.height / 2
        var vertical = centerY < viewportHeight / 2 ? "t" : "b"
        var horizontal = centerX < viewportWidth / 2 ? "l" : "r"
        return vertical + horizontal
      }

      /**
       * Сдвиг привязки стрелкой: меняется только одна ось, вторая сохраняется.
       * Из шапки стрелка вниз возвращает в правый верхний угол, остальные
       * стрелки там ничего не делают — у шапки нет второй оси.
       */
      function shiftAnchor(anchor, key) {
        if (!isAnchor(anchor)) return DEFAULT_ANCHOR
        if (anchor === HEADER_ANCHOR) return key === "ArrowDown" ? "tr" : HEADER_ANCHOR
        var vertical = anchor.charAt(0)
        var horizontal = anchor.charAt(1)
        if (key === "ArrowLeft") horizontal = "l"
        else if (key === "ArrowRight") horizontal = "r"
        else if (key === "ArrowUp") vertical = "t"
        else if (key === "ArrowDown") vertical = "b"
        else return anchor
        // Шапка — над верхними углами: второй шаг вверх уже упирается в неё.
        if (key === "ArrowUp" && anchor.charAt(0) === "t") return HEADER_ANCHOR
        return vertical + horizontal
      }

      function anchorFromProps(props) {
        if (props && isAnchor(props.anchor)) return props.anchor
        return readAnchorPreference()
      }

      function defaultTranslate(key) {
        return FALLBACK_LABELS[key] || key
      }

      /** Переводит ключ через словари оболочки, если сервис locale доступен. */
      function makeTranslate(locale) {
        var bound = null
        if (locale && typeof locale.bind === "function") {
          try {
            bound = locale.bind(NS)
          } catch (error) {
            bound = null
          }
        }
        if (typeof bound !== "function") return defaultTranslate
        return function (key) {
          try {
            var value = bound(key)
            if (typeof value === "string" && value !== "" && value !== key) return value
          } catch (error) {
            /* уходим в подписи по умолчанию */
          }
          return defaultTranslate(key)
        }
      }

      function installStyles() {
        if (typeof document === "undefined") return function () {}
        var existing = document.getElementById(STYLE_ID)
        if (existing !== null) return function () {}
        var style = document.createElement("style")
        style.id = STYLE_ID
        style.dataset.plugin = "dsh-world-clock"
        style.textContent = CSS
        document.head.appendChild(style)
        return function () {
          if (style.parentNode !== null) style.parentNode.removeChild(style)
        }
      }

      //#endregion

      //#region место

      function viewportWidth() {
        try {
          return window.innerWidth || 0
        } catch (error) {
          return 0
        }
      }

      function viewportHeight() {
        try {
          return window.innerHeight || 0
        } catch (error) {
          return 0
        }
      }

      /** Слой `shell.overlay`, внутри которого смонтирован корень: идём вверх по родителям. */
      function findLayer(node) {
        var current = node
        var depth = 0
        while (current && typeof current === "object" && depth < ANCESTOR_LIMIT) {
          if (typeof current.hasAttribute === "function" && current.hasAttribute(LAYER_ATTRIBUTE)) return current
          current = current.parentElement || null
          depth += 1
        }
        return null
      }

      /** Проверка «это элемент кадра из центральной колонки» по вычисленной grid-раскладке. */
      function isCenterTrack(element) {
        if (typeof window === "undefined" || typeof window.getComputedStyle !== "function") return false
        var style = null
        try {
          style = window.getComputedStyle(element)
        } catch (error) {
          style = null
        }
        if (!style) return false
        return style.gridColumnStart === CENTER_TRACK
      }

      function boxOf(element) {
        if (!element || typeof element.getBoundingClientRect !== "function") return null
        var rect = null
        try {
          rect = element.getBoundingClientRect()
        } catch (error) {
          return null
        }
        if (!rect) return null
        return { left: rect.left, top: rect.top, width: rect.width, height: rect.height }
      }

      /**
       * Центральная колонка кадра: сначала по grid-координате (вёрстка оболочки),
       * затем по имени CSS-модуля (`…_centerCol`) — на случай смены раскладки.
       */
      function findColumn(frame) {
        if (!frame || typeof frame !== "object") return null
        var children = frame.children
        if (children && typeof children.length === "number") {
          for (var index = 0; index < children.length; index += 1) {
            var child = children[index]
            if (!child || typeof child !== "object") continue
            if (!isCenterTrack(child)) continue
            var rect = boxOf(child)
            if (rect === null || !(rect.width > 0) || !(rect.height > 0)) continue
            return child
          }
        }
        if (typeof frame.querySelector === "function") {
          var named = null
          try {
            named = frame.querySelector('[class*="' + COLUMN_CLASS_HINT + '"]')
          } catch (error) {
            named = null
          }
          if (named && typeof named.getBoundingClientRect === "function") return named
        }
        return null
      }

      /**
       * Шапка колонки: самая верхняя подходящая по размеру. Ширина не меньше
       * половины колонки и разумная высота отсекают заголовки внутри переписки.
       */
      function headerElement(column, columnBox) {
        if (!column || typeof column.querySelectorAll !== "function" || !columnBox) return null
        var headers = null
        try {
          headers = column.querySelectorAll("header")
        } catch (error) {
          return null
        }
        if (!headers || typeof headers.length !== "number") return null
        var limit = columnBox.height * 0.6
        var best = null
        for (var index = 0; index < headers.length; index += 1) {
          var headerBox = boxOf(headers[index])
          if (headerBox === null) continue
          if (!(headerBox.width >= columnBox.width * 0.5)) continue
          if (!(headerBox.height > 0) || headerBox.height > limit) continue
          if (best === null || headerBox.top < best.box.top) best = { element: headers[index], box: headerBox }
        }
        return best
      }

      /**
       * Верхняя граница для плашки — низ шапки колонки. Шапка ищется по
       * семантике (`header`), поэтому переименование CSS-модулей ей не мешает;
       * из нескольких подходящих берётся самая верхняя.
       * @returns отступ от верха колонки в пикселях; 0 — шапки нет, как раньше.
       */
      function headerGuard(column, columnBox) {
        var found = headerElement(column, columnBox)
        if (found === null) return 0
        var offset = found.box.top + found.box.height - columnBox.top
        return offset > 0 ? offset : 0
      }

      /** Прямоугольники потомков шапки: по ним ищется свободное место слева от контролов. */
      function descendantBoxes(element) {
        var boxes = []
        if (!element || typeof element.querySelectorAll !== "function") return boxes
        var nodes = null
        try {
          nodes = element.querySelectorAll("*")
        } catch (error) {
          return boxes
        }
        if (!nodes || typeof nodes.length !== "number") return boxes
        var limit = Math.min(nodes.length, HEADER_SCAN_LIMIT)
        for (var index = 0; index < limit; index += 1) {
          var box = boxOf(nodes[index])
          if (box === null) continue
          if (!(box.width > 0) || !(box.height > 0)) continue
          boxes.push(box)
        }
        return boxes
      }

      /**
       * Свободная полоса в шапке — куда встают часы.
       *
       * Справа в шапке живут чужие контролы (индикатор контекста, язык, режим,
       * «⋯»). Их левый край и есть правый предел плашки: считаем его по самому
       * левому элементу, который прижат к правому краю шапки. Слева — заголовок
       * сессии: его правый край задаёт левый предел. Классы не используются,
       * поэтому переименование CSS-модулей оболочки замер не ломает.
       *
       * @returns {{left: number, right: number, top: number, height: number}|null}
       *   отступы от левого верхнего угла колонки
       */
      function headerSlot(column, columnBox) {
        var found = headerElement(column, columnBox)
        if (found === null || !columnBox) return null
        var box = found.box
        if (!(box.height > 0) || !(box.width > 40)) return null

        var boxes = descendantBoxes(found.element)
        var clusterLeft = box.left + box.width
        var titleRight = box.left
        var minLeft = box.left + box.width * 0.55
        for (var index = 0; index < boxes.length; index += 1) {
          var item = boxes[index]
          if (item.height > box.height) continue
          var rightGap = box.left + box.width - (item.left + item.width)
          if (rightGap <= HEADER_CLUSTER_GAP_PX && item.left > minLeft) {
            if (item.left < clusterLeft) clusterLeft = item.left
          }
          // Заголовок — только то, что целиком лежит в левой половине: контейнер
          // строки тянется до правого края и иначе «съел» бы всё свободное место.
          if (item.left + item.width <= minLeft) {
            if (item.left + item.width > titleRight) titleRight = item.left + item.width
          }
        }
        // Контролы справа идут группой с мелкими зазорами: тянем границу влево,
        // пока сосед примыкает к уже собранной группе.
        var grown = true
        while (grown) {
          grown = false
          for (var chainIndex = 0; chainIndex < boxes.length; chainIndex += 1) {
            var neighbour = boxes[chainIndex]
            if (neighbour.height > box.height) continue
            if (neighbour.left >= clusterLeft || neighbour.left <= minLeft) continue
            if (neighbour.left + neighbour.width >= clusterLeft - HEADER_CHAIN_GAP_PX) {
              clusterLeft = neighbour.left
              grown = true
            }
          }
        }

        var left = Math.max(box.left + HEADER_INSET_PX, titleRight + HEADER_GAP_PX)
        var right = Math.min(box.left + box.width - HEADER_INSET_PX, clusterLeft - HEADER_GAP_PX)
        if (!(right > left)) {
          // Места не нашлось (узкое окно, незнакомая вёрстка): держимся правого края.
          right = box.left + box.width - HEADER_INSET_PX
          left = Math.min(left, right)
        }
        return {
          left: left - columnBox.left,
          right: right - columnBox.left,
          top: box.top - columnBox.top,
          height: headerBandHeight(box, boxes)
        }
      }

      /**
       * Высота полосы часов внутри шапки.
       *
       * У шапки бывает второй ряд — вкладки «Чат / Трассировка». Часы должны
       * встать вровень с заголовком, а не посередине всей шапки, поэтому при
       * высокой шапке полоса обрезается по низу первого ряда.
       */
      function headerBandHeight(box, boxes) {
        if (!(box.height > HEADER_ROW_MAX_PX)) return box.height
        var half = box.top + box.height / 2
        var rowBottom = 0
        for (var index = 0; index < boxes.length; index += 1) {
          var item = boxes[index]
          if (item.top + item.height / 2 >= half) continue
          if (item.top + item.height > rowBottom) rowBottom = item.top + item.height
        }
        if (!(rowBottom > box.top)) return box.height
        var height = rowBottom + HEADER_ROW_PAD_PX - box.top
        if (!(height > 30)) height = 30
        return Math.min(box.height, height)
      }

      /**
       * Место плашки: прямоугольник колонки чата. `left`/`top` — в координатах
       * слоя (для инлайн-стилей корня), `viewLeft`/`viewTop` — в координатах окна
       * (для курсора при перетаскивании), `safeTop` — низ шапки колонки, ниже
       * которого начинаются верхние привязки.
       * @returns прямоугольник или null, если колонку найти не удалось.
       */
      function measureSeat(node) {
        var layer = findLayer(node)
        if (layer === null) return null
        var frame = layer.parentElement || null
        var column = findColumn(frame)
        if (column === null) return null
        var seat = boxOf(column)
        var origin = boxOf(layer)
        if (seat === null || origin === null) return null
        if (!(seat.width >= 1) || !(seat.height >= 1)) return null
        var head = headerSlot(column, seat)
        return {
          left: seat.left - origin.left,
          top: seat.top - origin.top,
          width: seat.width,
          height: seat.height,
          safeTop: headerGuard(column, seat),
          viewLeft: seat.left,
          viewTop: seat.top,
          headLeft: head === null ? 0 : head.left,
          headRight: head === null ? seat.width : head.right,
          headTop: head === null ? 0 : head.top,
          headHeight: head === null ? 0 : head.height,
          headBottom: head === null ? 0 : head.top + head.height
        }
      }

      /** Сравнение двух измерений с допуском: доли пикселя не повод перерисовываться. */
      function sameSeat(previous, next) {
        if (previous === null || next === null) return previous === next
        if (typeof previous !== "object" || typeof next !== "object") return false
        var keys = ["left", "top", "width", "height", "safeTop", "viewLeft", "viewTop", "headLeft", "headRight", "headTop", "headHeight", "headBottom"]
        for (var index = 0; index < keys.length; index += 1) {
          var key = keys[index]
          var before = previous[key]
          var after = next[key]
          // Замеры без полей шапки (старый вид места) считаются совпадающими:
          // отсутствие поля с обеих сторон — не переезд.
          if (before === void 0 && after === void 0) continue
          if (typeof before !== "number" || typeof after !== "number") return false
          var delta = before - after
          if (!(Math.abs(delta) <= SEAT_TOLERANCE_PX)) return false
        }
        return true
      }

      /** Верхний предел плашки внутри области: низ шапки, если он измерен. */
      function topLimit(seat) {
        if (seat === null || typeof seat !== "object") return 0
        var value = seat.safeTop
        return typeof value === "number" && value > 0 ? value : 0
      }

      /** Ширина и высота области, внутри которой живёт плашка. */
      function areaSize(seat) {
        if (seat === null) return { width: viewportWidth(), height: viewportHeight() }
        return { width: seat.width, height: seat.height }
      }

      /** Левый верхний угол корня в координатах окна: от него считаются координаты курсора. */
      function areaOrigin(seat) {
        if (seat === null) return { left: 0, top: 0 }
        return { left: seat.viewLeft, top: seat.viewTop }
      }

      //#endregion

      //#region расход

      /** Значки валют: остальные печатаются кодом. */
      var CURRENCY_SIGNS = { CNY: "¥", USD: "$", EUR: "€", RUB: "₽", GBP: "£", JPY: "¥" }

      /** Человеческое имя провайдера: id DSH → подпись для человека. */
      var PROVIDER_LABELS = {
        "deepseek-account": "DeepSeek · аккаунт",
        "deepseek-api-key": "DeepSeek · API-ключ",
        "deepseek-official": "DeepSeek · API-ключ",
        ollama: "Ollama · локально",
        openrouter: "OpenRouter",
        anthropic: "Anthropic",
        openai: "OpenAI",
        qcode: "qcode"
      }

      /** Провайдер в подписи: известные — по-человечески, прочие — как есть. */
      function providerLabel(id) {
        if (typeof id !== "string" || id === "") return "—"
        return PROVIDER_LABELS[id] || id
      }

      /**
       * Разбор суммы на знак и цифры: строке нужен отдельный кликабельный знак
       * валюты, а подсказкам и панели — готовая строка.
       *
       * Суммы меньше копейки печатаются как «<¥0,01»: ноль в этой строке означал
       * бы «ничего не потрачено», а это неправда.
       *
       * @param {string} currency код валюты
       * @param {number} value сумма
       * @returns {{sign: string, lead: string, digits: string, text: string}}
       */
      function formatMoneyParts(currency, value) {
        var code = typeof currency === "string" && currency !== "" ? currency.toUpperCase() : "CNY"
        var sign = CURRENCY_SIGNS[code] || code + " "
        var amount = typeof value === "number" && Number.isFinite(value) ? value : 0
        if (amount < 0) amount = 0
        if (amount > 0 && amount < 0.005) {
          return { sign: sign, lead: "<", digits: "0,01", text: "<" + sign + "0,01" }
        }
        var rounded = Math.round(amount * 100) / 100
        var text = rounded.toFixed(2).replace(".", ",")
        // Разряды тысячами: 1234,50 → 1 234,50
        var parts = text.split(",")
        parts[0] = parts[0].replace(/\B(?=(\d{3})+(?!\d))/g, " ")
        var digits = parts.join(",")
        return { sign: sign, lead: "", digits: digits, text: sign + digits }
      }

      function formatMoney(currency, value) {
        return formatMoneyParts(currency, value).text
      }

      /** Число токенов коротко: 987 → «987», 12 345 → «12,3k», 1 234 567 → «1,23M». */
      function formatTokenCount(value) {
        var count = typeof value === "number" && Number.isFinite(value) && value > 0 ? value : 0
        if (count === 0) return "0"
        if (count < 1000) return String(Math.round(count))
        var text
        if (count < 1e6) text = (count / 1000).toFixed(1)
        else text = (count / 1e6).toFixed(2)
        text = text.replace(/0+$/, "").replace(/\.$/, "")
        return text.replace(".", ",") + (count < 1e6 ? "k" : "M")
      }

      /** Пустой набор токенов в терминах вида проекции. */
      function emptyTokenTotals() {
        return { uncachedInput: 0, cacheRead: 0, cacheWrite: 0, output: 0 }
      }

      function addTokenTotals(a, b) {
        return {
          uncachedInput: a.uncachedInput + b.uncachedInput,
          cacheRead: a.cacheRead + b.cacheRead,
          cacheWrite: a.cacheWrite + b.cacheWrite,
          output: a.output + b.output
        }
      }

      function tokensEmpty(tokens) {
        if (tokens === null || typeof tokens !== "object") return true
        return (
          tokens.uncachedInput <= 0 && tokens.cacheRead <= 0 && tokens.cacheWrite <= 0 && tokens.output <= 0
        )
      }

      function countOrZero(value) {
        return typeof value === "number" && Number.isFinite(value) && value > 0 ? value : 0
      }

      /** Токены из вида проекции в канонической форме; null — данных нет. */
      function normalizeTokens(value) {
        if (value === null || typeof value !== "object") return null
        return {
          uncachedInput: countOrZero(value.uncachedInput),
          cacheRead: countOrZero(value.cacheRead),
          cacheWrite: countOrZero(value.cacheWrite),
          output: countOrZero(value.output)
        }
      }

      /** Токены строки из вида проекции; null — проекция старая и токенов не несёт. */
      function tokensOf(row) {
        var view = projectionOf(row)
        var tokens = view && typeof view === "object" ? view.tokens : null
        return normalizeTokens(tokens)
      }

      /**
       * Группа «вход с кешем» = чтение из кеша + запись в кеш: обе строки прайса
       * относятся к кешированному контексту. В отчёте они снова разведены.
       */
      function tokenKindsOf(tokens) {
        if (tokens === null || typeof tokens !== "object") return { input: 0, cache: 0, output: 0 }
        return {
          input: countOrZero(tokens.uncachedInput),
          cache: countOrZero(tokens.cacheRead) + countOrZero(tokens.cacheWrite),
          output: countOrZero(tokens.output)
        }
      }

      /** Короткие подписи видов токенов для строки и панели. */
      function tokenLabels(translate) {
        return {
          input: translate("tokenInShort"),
          cache: translate("tokenCacheShort"),
          output: translate("tokenOutShort")
        }
      }

      /**
       * Строка токенов: только выбранные виды, через разделитель.
       * Пустая строка означает, что печатать нечего.
       */
      function tokenText(tokens, kinds, translate, separator) {
        if (tokens === null || typeof tokens !== "object") return ""
        var picked = tokenKindsOf(tokens)
        var labels = tokenLabels(translate)
        var parts = []
        for (var index = 0; index < TOKEN_KINDS.length; index += 1) {
          var kind = TOKEN_KINDS[index]
          if (!kinds || kinds[kind] !== true) continue
          parts.push(labels[kind] + " " + formatTokenCount(picked[kind]))
        }
        return parts.join(separator === void 0 ? " · " : separator)
      }

      /** Время события: сегодня — часы и минуты, иначе ещё и дата. */
      function formatTaskTime(at, now) {
        var stamp = typeof at === "number" && Number.isFinite(at) && at > 0 ? at : 0
        if (stamp === 0) return ""
        var date = new Date(stamp)
        var current = new Date(typeof now === "number" && Number.isFinite(now) ? now : Date.now())
        var sameDay =
          date.getFullYear() === current.getFullYear() &&
          date.getMonth() === current.getMonth() &&
          date.getDate() === current.getDate()
        var hh = pad2(date.getHours())
        var mm = pad2(date.getMinutes())
        if (sameDay) return hh + ":" + mm
        return pad2(date.getDate()) + "." + pad2(date.getMonth() + 1) + " " + hh + ":" + mm
      }

      /**
       * Строка списка сессий, которая сейчас открыта в главном окне.
       *
       * Счётчик удержания `retainedBy.mainView` — единственный надёжный признак:
       * открытой считается сессия, которую держит основная панель. Если таких
       * несколько (переключение вкладок), берётся самая свежая.
       */
      function currentRowOf(state) {
        if (!state || typeof state !== "object" || !state.byId) return null
        var best = null
        var ids = Array.isArray(state.ids) ? state.ids : Object.keys(state.byId)
        for (var index = 0; index < ids.length; index += 1) {
          var row = state.byId[ids[index]]
          if (!row || typeof row !== "object") continue
          var retained = row.retainedBy && typeof row.retainedBy.mainView === "number" ? row.retainedBy.mainView : 0
          if (retained <= 0) continue
          if (best === null) {
            best = row
            continue
          }
          var bestAt = activityOf(best)
          var rowAt = activityOf(row)
          if (rowAt > bestAt) best = row
        }
        return best
      }

      function activityOf(row) {
        var candidates = [row.activityAt, row.updatedAt, row.createdAt]
        for (var index = 0; index < candidates.length; index += 1) {
          if (typeof candidates[index] === "number" && Number.isFinite(candidates[index])) return candidates[index]
        }
        return 0
      }

      /**
       * Значение расхода из хранилища сессий: сама проекция без обёрток.
       * Возвращает null, если проекции нет вовсе (старый профиль).
       */
      function spendOfStore(store) {
        if (!store || typeof store.getSnapshot !== "function") return null
        var snapshot = null
        try {
          snapshot = store.getSnapshot()
        } catch (error) {
          return null
        }
        var row = currentRowOf(snapshot)
        if (row === null || !row.projectionValues) return null
        var value = row.projectionValues.worldClockSpend
        if (value === null || typeof value !== "object") return null
        return value
      }

      /**
       * Подписка на снапшот списка сессий.
       *
       * `useSyncExternalStore` сравнивает результат через `Object.is`, а
       * `getSnapshot()` возвращает стабильную ссылку, пока список не изменился,
       * поэтому кэшировать значение вручную не нужно: тик часов не перерисует
       * строку баланса.
       */
      function makeSnapshotReader(store) {
        if (!store || typeof store.getSnapshot !== "function") {
          return {
            read: function () {
              return null
            },
            subscribe: function () {
              return function () {}
            }
          }
        }
        var read = function () {
          try {
            return store.getSnapshot()
          } catch (error) {
            return null
          }
        }
        var subscribe = function (listener) {
          if (typeof store.subscribe !== "function") return function () {}
          return store.subscribe(function () {
            listener()
          })
        }
        return { read: read, subscribe: subscribe }
      }

      function round6(value) {
        return Math.round(value * 1e6) / 1e6
      }

      function idOf(row, fallback) {
        if (row && typeof row.id === "string" && row.id !== "") return row.id
        if (row && typeof row.sessionId === "string" && row.sessionId !== "") return row.sessionId
        return typeof fallback === "string" ? fallback : ""
      }

      /** Вид расхода строки или null, если проекции ещё нет (старый профиль). */
      function projectionOf(row) {
        if (!row || !row.projectionValues) return null
        var value = row.projectionValues.worldClockSpend
        return value !== null && typeof value === "object" ? value : null
      }

      /**
       * Все строки снапшота: сначала `ids` (список Host), затем остальные
       * `byId` — там лежат удержанные субагенты, которых в списке может не быть.
       * Без второго прохода их стоимость потерялась бы.
       */
      function rowsOf(snapshot) {
        if (!snapshot || typeof snapshot !== "object" || !snapshot.byId) return []
        var rows = []
        var seen = {}
        var ids = Array.isArray(snapshot.ids) ? snapshot.ids : []
        for (var index = 0; index < ids.length && rows.length < SESSION_LIMIT; index += 1) {
          var id = ids[index]
          var row = snapshot.byId[id]
          if (!row || typeof row !== "object" || seen[id]) continue
          seen[id] = true
          rows.push(row)
        }
        var keys = Object.keys(snapshot.byId)
        for (var keyIndex = 0; keyIndex < keys.length && rows.length < SESSION_LIMIT; keyIndex += 1) {
          var key = keys[keyIndex]
          var extra = snapshot.byId[key]
          if (!extra || typeof extra !== "object" || seen[key]) continue
          seen[key] = true
          rows.push(extra)
        }
        return rows
      }

      /**
       * Граф субагентов.
       *
       * Основной источник рёбер — `origin === "subagent"` + `parentId`. Каталог
       * субагентов (`projectionValues.subagentCatalog`) добавляет детей, которых
       * ещё нет в списке, но только если запись похожа на id сессии: чужая форма
       * значения не должна ломать счёт. Обычный fork корнем считается сам.
       */
      function buildGraph(rows) {
        var byId = {}
        var parentOf = {}
        var childrenOf = {}
        var index
        for (index = 0; index < rows.length; index += 1) {
          var id = idOf(rows[index])
          if (id !== "") byId[id] = rows[index]
        }
        for (index = 0; index < rows.length; index += 1) {
          var row = rows[index]
          var rowId = idOf(row)
          if (rowId === "") continue
          if (row.origin === "subagent" && typeof row.parentId === "string" && row.parentId !== rowId && byId[row.parentId]) {
            parentOf[rowId] = row.parentId
          }
        }
        for (index = 0; index < rows.length; index += 1) {
          var owner = rows[index]
          var ownerId = idOf(owner)
          if (ownerId === "") continue
          var catalog = owner.projectionValues && owner.projectionValues.subagentCatalog
          if (!Array.isArray(catalog)) continue
          for (var entryIndex = 0; entryIndex < catalog.length; entryIndex += 1) {
            var entry = catalog[entryIndex]
            var childId =
              typeof entry === "string"
                ? entry
                : entry && typeof entry === "object"
                  ? entry.sessionId || entry.id
                  : null
            if (typeof childId !== "string" || childId === "" || childId === ownerId) continue
            if (entry && typeof entry === "object" && entry.mode === "external") continue
            if (!byId[childId]) continue
            if (parentOf[childId] === undefined) parentOf[childId] = ownerId
          }
        }
        for (var child in parentOf) {
          if (!Object.prototype.hasOwnProperty.call(parentOf, child)) continue
          var parent = parentOf[child]
          if (!childrenOf[parent]) childrenOf[parent] = []
          childrenOf[parent].push(child)
        }
        return { byId: byId, parentOf: parentOf, childrenOf: childrenOf }
      }

      /** Корень чата: идём по родителям субагентов с защитой от циклов и глубины. */
      function rootOf(graph, id) {
        var current = id
        var depth = 0
        var seen = {}
        while (
          graph &&
          Object.prototype.hasOwnProperty.call(graph.parentOf, current) &&
          depth < DEPTH_LIMIT &&
          !seen[current]
        ) {
          seen[current] = true
          current = graph.parentOf[current]
          depth += 1
        }
        return current
      }

      /** Все потомки сессии (включая её саму), каждая строка ровно один раз. */
      function subtreeOf(graph, id) {
        var result = []
        var seen = {}
        var queue = [id]
        while (queue.length > 0 && result.length < SESSION_LIMIT) {
          var current = queue.shift()
          if (typeof current !== "string" || current === "" || seen[current]) continue
          seen[current] = true
          result.push(current)
          var children = graph.childrenOf[current]
          if (!Array.isArray(children)) continue
          for (var index = 0; index < children.length; index += 1) queue.push(children[index])
        }
        return result
      }

      /** Ключ рабочей папки: прямые слэши, без хвостовых, диск — в нижнем регистре. */
      function folderKeyOf(cwd) {
        if (typeof cwd !== "string" || cwd === "") return null
        var key = cwd.replace(/\\/g, "/").replace(/\/+$/, "")
        if (/^[A-Za-z]:$/.test(key)) key = key.toLowerCase()
        return key === "" ? null : key
      }

      function folderNameOf(key) {
        if (typeof key !== "string" || key === "") return ""
        var parts = key.split("/")
        return parts[parts.length - 1] || key
      }

      /** Имя строки: заголовок сессии, человеческая подпись, иначе короткий id. */
      function rowNameOf(row) {
        var title = typeof row.title === "string" ? row.title : ""
        if (title === "" && typeof row.displayTitle === "string") title = row.displayTitle
        if (title === "" && typeof row.name === "string") title = row.name
        title = title.replace(/\s+/g, " ").trim()
        if (title !== "") return title
        return idOf(row).slice(0, 8)
      }

      /** Стоимость строки в выбранной валюте; `known: false` — данных нет. */
      function rowCostOf(row, currency) {
        var view = projectionOf(row)
        if (view === null) return { known: false, value: 0, view: null }
        var money = view.displayCostByCurrency
        var value = money && typeof money === "object" ? money[currency] : undefined
        if (typeof value !== "number" || !Number.isFinite(value)) return { known: false, value: 0, view: view }
        return { known: true, value: value, view: view }
      }

      function emptyTotals() {
        return {
          amount: 0,
          tokens: emptyTokenTotals(),
          providers: {},
          providerOrder: [],
          models: [],
          unpriced: [],
          unconverted: [],
          at: 0,
          prices: "",
          cnyPerUsd: DEFAULT_CNY_PER_USD
        }
      }

      function pushUnique(list, value) {
        if (typeof value !== "string" || value === "" || list.indexOf(value) !== -1) return
        list.push(value)
      }

      /** Добавить строку в общие детали: провайдеры, токены, модели, прайс, время. */
      function addRowToTotals(totals, row, currency) {
        var view = projectionOf(row)
        if (view === null) return
        var cost = rowCostOf(row, currency)
        totals.amount += cost.value

        var rowTokens = tokensOf(row)
        if (rowTokens !== null) totals.tokens = addTokenTotals(totals.tokens, rowTokens)

        var providers = Array.isArray(view.providers) ? view.providers : []
        for (var index = 0; index < providers.length; index += 1) {
          var provider = providers[index]
          if (!provider || typeof provider !== "object") continue
          var providerValue =
            provider.displayCostByCurrency && typeof provider.displayCostByCurrency === "object"
              ? provider.displayCostByCurrency[currency]
              : undefined
          if (typeof providerValue !== "number" || !Number.isFinite(providerValue)) continue
          var providerId = typeof provider.id === "string" && provider.id !== "" ? provider.id : "—"
          if (totals.providers[providerId] === undefined) {
            totals.providers[providerId] = { amount: 0, tokens: emptyTokenTotals() }
            totals.providerOrder.push(providerId)
          }
          totals.providers[providerId].amount = round6(totals.providers[providerId].amount + providerValue)
          var providerTokens = normalizeTokens(provider.tokens)
          if (providerTokens !== null) {
            totals.providers[providerId].tokens = addTokenTotals(totals.providers[providerId].tokens, providerTokens)
          }
        }

        var models = Array.isArray(view.models) ? view.models : []
        for (var modelIndex = 0; modelIndex < models.length; modelIndex += 1) pushUnique(totals.models, models[modelIndex])
        var unpriced = Array.isArray(view.unpriced) ? view.unpriced : []
        for (var unpricedIndex = 0; unpricedIndex < unpriced.length; unpricedIndex += 1) {
          pushUnique(totals.unpriced, unpriced[unpricedIndex])
        }
        var unconverted = Array.isArray(view.unconverted) ? view.unconverted : []
        for (var convertedIndex = 0; convertedIndex < unconverted.length; convertedIndex += 1) {
          pushUnique(totals.unconverted, unconverted[convertedIndex])
        }

        if (typeof view.at === "number" && Number.isFinite(view.at) && view.at > totals.at) totals.at = view.at
        if (totals.prices === "" && typeof view.prices === "string" && view.prices !== "") totals.prices = view.prices
        if (typeof view.cnyPerUsd === "number" && Number.isFinite(view.cnyPerUsd) && view.cnyPerUsd > 0) {
          totals.cnyPerUsd = view.cnyPerUsd
        }
      }

      function subagentOf(row, currency) {
        var cost = rowCostOf(row, currency)
        return {
          sessionId: idOf(row),
          title: rowNameOf(row),
          amount: cost.known ? round6(cost.value) : null,
          missing: !cost.known,
          tokens: tokensOf(row),
          at: activityOf(row)
        }
      }

      function sortSubagents(list) {
        return list.sort(function (left, right) {
          if (left.missing !== right.missing) return left.missing ? 1 : -1
          var delta = (right.amount || 0) - (left.amount || 0)
          if (delta !== 0) return delta
          return left.title < right.title ? -1 : left.title > right.title ? 1 : 0
        })
      }

      /**
       * Баланс для строки под часами.
       *
       * `session` — текущая строка плюс всё её поддерево субагентов (каждая
       * сессия ровно один раз). `folder` — все корневые чаты с тем же `cwd`,
       * включая их субагентов; другие папки не входят. Если `cwd` нет, режим
       * «папка» недоступен и эффективным остаётся `session`.
       *
       * @param {object} snapshot снапшот списка сессий
       * @param {{scope?: string, currency?: string}} [options]
       * @returns {object|null} баланс или null, если у открытой строки нет проекции
       */
      function collectBalance(snapshot, options) {
        var current = currentRowOf(snapshot)
        if (current === null || projectionOf(current) === null) return null

        var settings = options && typeof options === "object" ? options : {}
        var currency = isCurrency(settings.currency) ? settings.currency : DEFAULT_CURRENCY
        var wantedScope = isScope(settings.scope) ? settings.scope : DEFAULT_SCOPE
        var rows = rowsOf(snapshot)
        var graph = buildGraph(rows)
        var currentId = idOf(current)
        var currentRoot = rootOf(graph, currentId)
        var rootRow = graph.byId[currentRoot] || current
        var folderKey = folderKeyOf(current.cwd) || folderKeyOf(rootRow.cwd)
        var scopeAvailable = folderKey !== null
        var scope = wantedScope === "folder" && scopeAvailable ? "folder" : "session"

        var included = []
        var subagents = []
        var totals = emptyTotals()
        var own = 0
        var ownTokens = null
        var currentChat = 0
        var currentChatTokens = null
        var otherChats = 0
        var otherChatsTokens = null
        var otherChatsCount = 0

        if (scope === "session") {
          var ids = subtreeOf(graph, currentId)
          for (var index = 0; index < ids.length; index += 1) {
            var row = graph.byId[ids[index]]
            if (!row) continue
            included.push(row)
            if (ids[index] !== currentId) subagents.push(subagentOf(row, currency))
          }
          var currentCost = rowCostOf(current, currency)
          own = currentCost.known ? round6(currentCost.value) : 0
          ownTokens = tokensOf(current)
        } else {
          // Группы по корням: все строки чата и все субагенты внутри него.
          var groups = {}
          var roots = []
          for (var rowIndex = 0; rowIndex < rows.length; rowIndex += 1) {
            var item = rows[rowIndex]
            var itemId = idOf(item)
            if (itemId === "") continue
            var root = rootOf(graph, itemId)
            if (!groups[root]) {
              groups[root] = []
              roots.push(root)
            }
            groups[root].push(item)
          }
          var currentGroup = groups[currentRoot] || [current]
          for (var currentIndex = 0; currentIndex < currentGroup.length; currentIndex += 1) {
            var currentItem = currentGroup[currentIndex]
            included.push(currentItem)
            currentChat += rowCostOf(currentItem, currency).value
            var currentItemTokens = tokensOf(currentItem)
            if (currentItemTokens !== null) {
              currentChatTokens = addTokenTotals(currentChatTokens || emptyTokenTotals(), currentItemTokens)
            }
            if (idOf(currentItem) !== currentRoot) subagents.push(subagentOf(currentItem, currency))
          }
          currentChat = round6(currentChat)
          for (var rootIndex = 0; rootIndex < roots.length; rootIndex += 1) {
            var otherRoot = roots[rootIndex]
            if (otherRoot === currentRoot) continue
            var otherRow = graph.byId[otherRoot]
            if (!otherRow || folderKeyOf(otherRow.cwd) !== folderKey) continue
            var group = groups[otherRoot]
            var groupAmount = 0
            for (var groupIndex = 0; groupIndex < group.length; groupIndex += 1) {
              included.push(group[groupIndex])
              groupAmount += rowCostOf(group[groupIndex], currency).value
              var groupTokens = tokensOf(group[groupIndex])
              if (groupTokens !== null) {
                otherChatsTokens = addTokenTotals(otherChatsTokens || emptyTokenTotals(), groupTokens)
              }
            }
            if (groupAmount > 0) {
              otherChats += groupAmount
              otherChatsCount += 1
            }
          }
          otherChats = round6(otherChats)
          own = currentChat
          ownTokens = currentChatTokens
        }

        for (var totalIndex = 0; totalIndex < included.length; totalIndex += 1) {
          addRowToTotals(totals, included[totalIndex], currency)
        }
        totals.amount = round6(totals.amount)
        sortSubagents(subagents)

        var waiting = true
        for (var waitingIndex = 0; waitingIndex < included.length; waitingIndex += 1) {
          var includedView = projectionOf(included[waitingIndex])
          if (includedView !== null && includedView.waiting === false) {
            waiting = false
            break
          }
        }

        var subagentsAmount = 0
        var subagentsMissing = 0
        var subagentsTokens = null
        for (var subIndex = 0; subIndex < subagents.length; subIndex += 1) {
          if (subagents[subIndex].missing) subagentsMissing += 1
          else subagentsAmount += subagents[subIndex].amount
          if (subagents[subIndex].tokens !== null) {
            subagentsTokens = addTokenTotals(subagentsTokens || emptyTokenTotals(), subagents[subIndex].tokens)
          }
        }

        var providers = []
        for (var providerIndex = 0; providerIndex < totals.providerOrder.length; providerIndex += 1) {
          var providerKey = totals.providerOrder[providerIndex]
          var providerTotals = totals.providers[providerKey]
          providers.push({ id: providerKey, amount: providerTotals.amount, tokens: providerTotals.tokens })
        }

        return {
          currency: currency,
          scope: scope,
          scopeAvailable: scopeAvailable,
          folderKey: folderKey,
          folderName: folderNameOf(folderKey),
          own: round6(own),
          ownTokens: ownTokens,
          amount: totals.amount > 0 ? totals.amount : null,
          tokens: totals.tokens,
          currentChat: round6(currentChat),
          currentChatTokens: currentChatTokens,
          otherChats: round6(otherChats),
          otherChatsTokens: otherChatsTokens,
          otherChatsCount: otherChatsCount,
          subagents: subagents,
          subagentsAmount: round6(subagentsAmount),
          subagentsTokens: subagentsTokens,
          subagentsCount: subagents.length,
          subagentsMissing: subagentsMissing,
          providers: providers,
          models: totals.models,
          unpriced: totals.unpriced,
          unconverted: totals.unconverted,
          at: totals.at,
          prices: totals.prices,
          cnyPerUsd: totals.cnyPerUsd,
          waiting: waiting
        }
      }

      /**
       * Отчёт по затратам папки.
       *
       * Строка отчёта — пара «сессия + провайдер»: у одной задачи провайдер
       * мог смениться, и тогда её расход разложен по двум строкам с разными
       * ценами. Поэтому же токены в отчёте идут четырьмя колонками: вход без
       * кеша, чтение кеша, запись кеша, вывод — так их и считает прайс.
       *
       * @param {object} snapshot снапшот списка сессий
       * @param {{currency?: string}} [options]
       * @returns {object|null} данные отчёта или null, если считать нечего
       */
      function buildReport(snapshot, options) {
        var current = currentRowOf(snapshot)
        if (current === null || projectionOf(current) === null) return null

        var settings = options && typeof options === "object" ? options : {}
        var currency = isCurrency(settings.currency) ? settings.currency : DEFAULT_CURRENCY
        var rows = rowsOf(snapshot)
        var graph = buildGraph(rows)
        var currentRoot = rootOf(graph, idOf(current))
        var rootRow = graph.byId[currentRoot] || current
        var folderKey = folderKeyOf(current.cwd) || folderKeyOf(rootRow.cwd)

        var groups = {}
        var roots = []
        for (var index = 0; index < rows.length; index += 1) {
          var row = rows[index]
          var rowId = idOf(row)
          if (rowId === "") continue
          var root = rootOf(graph, rowId)
          if (!groups[root]) {
            groups[root] = []
            roots.push(root)
          }
          groups[root].push(row)
        }

        var chats = []
        var totals = {
          amount: 0,
          tokens: emptyTokenTotals(),
          providers: {},
          providerOrder: [],
          subagents: 0,
          at: 0
        }

        for (var rootIndex = 0; rootIndex < roots.length; rootIndex += 1) {
          var rootId = roots[rootIndex]
          var chatRow = graph.byId[rootId]
          if (!chatRow) continue
          if (folderKey !== null && folderKeyOf(chatRow.cwd) !== folderKey) continue
          var group = groups[rootId]
          var chat = {
            id: rootId,
            title: rowNameOf(chatRow),
            amount: 0,
            tokens: emptyTokenTotals(),
            at: activityOf(chatRow),
            subagents: [],
            lines: []
          }

          var ordered = [chatRow]
          for (var memberIndex = 0; memberIndex < group.length; memberIndex += 1) {
            if (idOf(group[memberIndex]) !== rootId) ordered.push(group[memberIndex])
          }

          for (var member = 0; member < ordered.length; member += 1) {
            var session = ordered[member]
            var sessionId = idOf(session)
            var isSub = sessionId !== rootId
            var view = projectionOf(session)
            var cost = rowCostOf(session, currency)
            var sessionTokens = tokensOf(session) || emptyTokenTotals()
            chat.amount += cost.known ? cost.value : 0
            chat.tokens = addTokenTotals(chat.tokens, sessionTokens)
            if (isSub) {
              chat.subagents.push({ id: sessionId, title: rowNameOf(session), amount: cost.known ? cost.value : null })
              totals.subagents += 1
            }
            if (view === null) continue
            var at = typeof view.at === "number" && Number.isFinite(view.at) ? view.at : 0
            if (at > totals.at) totals.at = at

            var providers = Array.isArray(view.providers) ? view.providers : []
            if (providers.length === 0) {
              chat.lines.push({
                kind: isSub ? "subagent" : "chat",
                sessionId: sessionId,
                title: rowNameOf(session),
                isSub: isSub,
                provider: "",
                amount: null,
                tokens: sessionTokens
              })
              continue
            }
            for (var providerIndex = 0; providerIndex < providers.length; providerIndex += 1) {
              var provider = providers[providerIndex]
              if (!provider || typeof provider !== "object") continue
              var providerId = typeof provider.id === "string" ? provider.id : ""
              var money = provider.displayCostByCurrency
              var value = money && typeof money === "object" ? money[currency] : undefined
              var providerTokens = normalizeTokens(provider.tokens) || emptyTokenTotals()
              chat.lines.push({
                kind: isSub ? "subagent" : "chat",
                sessionId: sessionId,
                title: rowNameOf(session),
                isSub: isSub,
                provider: providerId,
                amount: typeof value === "number" && Number.isFinite(value) ? round6(value) : null,
                tokens: providerTokens
              })
              if (totals.providers[providerId] === undefined) {
                totals.providers[providerId] = { amount: 0, tokens: emptyTokenTotals() }
                totals.providerOrder.push(providerId)
              }
              totals.providers[providerId].amount = round6(
                totals.providers[providerId].amount + (typeof value === "number" && Number.isFinite(value) ? value : 0)
              )
              totals.providers[providerId].tokens = addTokenTotals(
                totals.providers[providerId].tokens,
                providerTokens
              )
            }
          }

          chat.amount = round6(chat.amount)
          totals.amount = round6(totals.amount + chat.amount)
          totals.tokens = addTokenTotals(totals.tokens, chat.tokens)
          chats.push(chat)
        }

        chats.sort(function (left, right) {
          if (right.amount !== left.amount) return right.amount - left.amount
          return left.title < right.title ? -1 : left.title > right.title ? 1 : 0
        })

        return {
          currency: currency,
          folderKey: folderKey,
          folderName: folderNameOf(folderKey),
          prices: (projectionOf(current) || {}).prices || "",
          rate: (projectionOf(current) || {}).cnyPerUsd || DEFAULT_CNY_PER_USD,
          at: totals.at,
          chats: chats,
          totals: totals
        }
      }

      /** Строки таблицы отчёта — общие для md, csv и xlsx. */
      function reportRows(report) {
        var rows = []
        for (var index = 0; index < report.chats.length; index += 1) {
          var chat = report.chats[index]
          for (var lineIndex = 0; lineIndex < chat.lines.length; lineIndex += 1) {
            var line = chat.lines[lineIndex]
            rows.push([
              line.isSub ? "subagent" : "chat",
              line.title,
              line.sessionId,
              line.provider,
              line.amount === null ? "" : line.amount,
              line.tokens.uncachedInput,
              line.tokens.cacheRead,
              line.tokens.cacheWrite,
              line.tokens.output
            ])
          }
        }
        return rows
      }

      /** Заголовки таблицы отчёта. */
      function reportColumns(translate) {
        return [
          translate("reportKind"),
          translate("reportSubject"),
          "id",
          translate("reportProvider"),
          translate("reportCost"),
          translate("tokenInput"),
          translate("reportCacheRead"),
          translate("reportCacheWrite"),
          translate("tokenOutput")
        ]
      }

      /** Отчёт в Markdown: шапка с условиями счёта и таблица. */
      function reportMarkdown(report, translate) {
        if (report === null) return translate("reportEmpty")
        var currency = report.currency
        var lines = []
        lines.push("# " + translate("reportTitle") + " — " + (report.folderName || translate("reportScope")))
        lines.push("")
        lines.push("- " + translate("reportScope") + ": `" + (report.folderKey || "—") + "`")
        lines.push("- " + translate("reportChats") + ": " + report.chats.length + ", " + translate("reportSubagents").toLowerCase() + ": " + report.totals.subagents)
        lines.push("- " + translate("panelTitle") + ": ≈ " + formatMoney(currency, report.totals.amount))
        if (typeof report.prices === "string" && report.prices !== "") lines.push("- " + translate("prices") + " " + report.prices)
        lines.push("- " + translate("rate").replace("{rate}", formatRate(report.rate)))
        var when = formatTaskTime(report.at, Date.now())
        if (when !== "") lines.push("- " + translate("updated") + " " + when)
        lines.push("")
        lines.push("| " + reportColumns(translate).join(" | ") + " |")
        lines.push("|" + reportColumns(translate).map(function () { return " --- "; }).join("|") + "|")
        var rows = reportRows(report)
        for (var index = 0; index < rows.length; index += 1) {
          var row = rows[index]
          var cells = []
          for (var cellIndex = 0; cellIndex < row.length; cellIndex += 1) {
            var value = row[cellIndex]
            if (cellIndex === 0) value = translate(value === "subagent" ? "reportSubagent" : "reportTask")
            else if (cellIndex === 3) value = value === "" ? "—" : providerLabel(value)
            else if (cellIndex === 4) value = value === "" ? "—" : formatMoney(currency, value)
            else if (cellIndex >= 5) value = formatTokenCount(value)
            cells.push(String(value))
          }
          lines.push("| " + cells.join(" | ") + " |")
        }
        lines.push("")
        lines.push("**" + translate("reportTotal") + ":** ≈ " + formatMoney(currency, report.totals.amount))
        lines.push("")
        lines.push("_" + translate("reportNote") + "_")
        return lines.join("\n")
      }

      /** Отчёт в CSV: точка с запятой и кавычки — так его ест Excel с русской локалью. */
      function reportCsv(report, translate) {
        if (report === null) return ""
        var rows = [reportColumns(translate)]
        var data = reportRows(report)
        for (var index = 0; index < data.length; index += 1) {
          var row = data[index].slice()
          row[0] = translate(row[0] === "subagent" ? "reportSubagent" : "reportTask")
          row[3] = row[3] === "" ? "" : providerLabel(row[3])
          row[4] = row[4] === "" ? "" : String(row[4])
          rows.push(row)
        }
        rows.push([
          translate("reportTotal"),
          "",
          "",
          "",
          String(report.totals.amount),
          String(report.totals.tokens.uncachedInput),
          String(report.totals.tokens.cacheRead),
          String(report.totals.tokens.cacheWrite),
          String(report.totals.tokens.output)
        ])
        var lines = []
        for (var rowIndex = 0; rowIndex < rows.length; rowIndex += 1) {
          var cells = []
          for (var cellIndex = 0; cellIndex < rows[rowIndex].length; cellIndex += 1) {
            var text = String(rows[rowIndex][cellIndex] === null || rows[rowIndex][cellIndex] === undefined ? "" : rows[rowIndex][cellIndex])
            cells.push('"' + text.replace(/"/g, '""') + '"')
          }
          lines.push(cells.join(";"))
        }
        return lines.join("\r\n")
      }

      //#region xlsx

      /** Таблица CRC32 для ZIP: без неё Excel не откроет книгу. */
      var CRC_TABLE = null

      function crcTable() {
        if (CRC_TABLE !== null) return CRC_TABLE
        var table = new Array(256)
        for (var index = 0; index < 256; index += 1) {
          var value = index
          for (var bit = 0; bit < 8; bit += 1) {
            value = value & 1 ? 0xedb88320 ^ (value >>> 1) : value >>> 1
          }
          table[index] = value >>> 0
        }
        CRC_TABLE = table
        return table
      }

      function crc32(bytes) {
        var table = crcTable()
        var crc = 0xffffffff
        for (var index = 0; index < bytes.length; index += 1) {
          crc = table[(crc ^ bytes[index]) & 0xff] ^ (crc >>> 8)
        }
        return (crc ^ 0xffffffff) >>> 0
      }

      /** Строка → UTF-8 байты. */
      function utf8Bytes(text) {
        var value = String(text)
        if (typeof TextEncoder === "function") return new TextEncoder().encode(value)
        var bytes = []
        for (var index = 0; index < value.length; index += 1) {
          var code = value.charCodeAt(index)
          if (code < 0x80) bytes.push(code)
          else if (code < 0x800) bytes.push(0xc0 | (code >> 6), 0x80 | (code & 0x3f))
          else bytes.push(0xe0 | (code >> 12), 0x80 | ((code >> 6) & 0x3f), 0x80 | (code & 0x3f))
        }
        return new Uint8Array(bytes)
      }

      /** ZIP без сжатия: xlsx — это обычный zip из нескольких xml. */
      function zipStore(entries) {
        var parts = []
        var central = []
        var offset = 0
        for (var index = 0; index < entries.length; index += 1) {
          var entry = entries[index]
          var nameBytes = utf8Bytes(entry.name)
          var data = entry.data
          var crc = crc32(data)
          var local = new Uint8Array(30 + nameBytes.length)
          var localView = new DataView(local.buffer)
          localView.setUint32(0, 0x04034b50, true)
          localView.setUint16(4, 20, true)
          localView.setUint16(6, 0, true)
          localView.setUint16(8, 0, true)
          localView.setUint16(10, 0, true)
          localView.setUint16(12, 0, true)
          localView.setUint32(14, crc, true)
          localView.setUint32(18, data.length, true)
          localView.setUint32(22, data.length, true)
          localView.setUint16(26, nameBytes.length, true)
          localView.setUint16(28, 0, true)
          local.set(nameBytes, 30)
          parts.push(local, data)

          var header = new Uint8Array(46 + nameBytes.length)
          var headerView = new DataView(header.buffer)
          headerView.setUint32(0, 0x02014b50, true)
          headerView.setUint16(4, 20, true)
          headerView.setUint16(6, 20, true)
          headerView.setUint16(8, 0, true)
          headerView.setUint16(10, 0, true)
          headerView.setUint16(12, 0, true)
          headerView.setUint16(14, 0, true)
          headerView.setUint32(16, crc, true)
          headerView.setUint32(20, data.length, true)
          headerView.setUint32(24, data.length, true)
          headerView.setUint16(28, nameBytes.length, true)
          headerView.setUint16(30, 0, true)
          headerView.setUint16(32, 0, true)
          headerView.setUint16(34, 0, true)
          headerView.setUint16(36, 0, true)
          headerView.setUint32(38, 0, true)
          headerView.setUint32(42, offset, true)
          header.set(nameBytes, 46)
          central.push(header)
          offset += local.length + data.length
        }
        var centralSize = 0
        for (var centralIndex = 0; centralIndex < central.length; centralIndex += 1) centralSize += central[centralIndex].length
        var end = new Uint8Array(22)
        var endView = new DataView(end.buffer)
        endView.setUint32(0, 0x06054b50, true)
        endView.setUint16(8, entries.length, true)
        endView.setUint16(10, entries.length, true)
        endView.setUint32(12, centralSize, true)
        endView.setUint32(16, offset, true)

        var total = offset + centralSize + end.length
        var out = new Uint8Array(total)
        var cursor = 0
        for (var partIndex = 0; partIndex < parts.length; partIndex += 1) {
          out.set(parts[partIndex], cursor)
          cursor += parts[partIndex].length
        }
        for (var headerIndex = 0; headerIndex < central.length; headerIndex += 1) {
          out.set(central[headerIndex], cursor)
          cursor += central[headerIndex].length
        }
        out.set(end, cursor)
        return out
      }

      function xmlEscape(value) {
        return String(value)
          .replace(/&/g, "&amp;")
          .replace(/</g, "&lt;")
          .replace(/>/g, "&gt;")
          .replace(/"/g, "&quot;")
      }

      /** Имя листа: Excel запрещает `: \ / ? * [ ]`, больше 31 знака и пустое. */
      function sheetTitle(value) {
        var text = String(value === null || value === undefined ? "" : value)
          .replace(/[:\\/?*\[\]]/g, " ")
          .replace(/\s+/g, " ")
          .trim()
        if (text === "") text = "Report"
        return text.slice(0, 31)
      }

      /** Буква колонки по номеру: 1 → A, 27 → AA. */
      function columnName(index) {
        var value = index
        var name = ""
        while (value > 0) {
          var rest = (value - 1) % 26
          name = String.fromCharCode(65 + rest) + name
          value = Math.floor((value - 1) / 26)
        }
        return name || "A"
      }

      /**
       * Книга xlsx из одной таблицы: заголовок жирным, числа — числами.
       * Собирается вручную: тянуть библиотеку ради выгрузки отчёта не нужно.
       */
      function buildXlsx(sheetName, header, rows) {
        var sheetRows = []
        var headerCells = []
        for (var column = 0; column < header.length; column += 1) {
          headerCells.push(
            '<c r="' +
              columnName(column + 1) +
              '1" t="inlineStr" s="1"><is><t xml:space="preserve">' +
              xmlEscape(header[column]) +
              "</t></is></c>"
          )
        }
        sheetRows.push('<row r="1">' + headerCells.join("") + "</row>")
        for (var index = 0; index < rows.length; index += 1) {
          var rowNumber = index + 2
          var cells = []
          for (var cellIndex = 0; cellIndex < rows[index].length; cellIndex += 1) {
            var value = rows[index][cellIndex]
            var ref = columnName(cellIndex + 1) + rowNumber
            if (typeof value === "number" && Number.isFinite(value)) cells.push('<c r="' + ref + '"><v>' + value + "</v></c>")
            else cells.push('<c r="' + ref + '" t="inlineStr"><is><t xml:space="preserve">' + xmlEscape(value === null || value === undefined ? "" : value) + "</t></is></c>")
          }
          sheetRows.push('<row r="' + rowNumber + '">' + cells.join("") + "</row>")
        }

        var sheet =
          '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
          '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>' +
          sheetRows.join("") +
          "</sheetData></worksheet>"
        var workbook =
          '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
          '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">' +
          '<sheets><sheet name="' +
          xmlEscape(sheetTitle(sheetName)) +
          '" sheetId="1" r:id="rId1"/></sheets></workbook>'
        var workbookRels =
          '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
          '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
          '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>' +
          '<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>' +
          "</Relationships>"
        var styles =
          '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
          '<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">' +
          '<fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts>' +
          '<fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills>' +
          '<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>' +
          '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>' +
          '<cellXfs count="2"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>' +
          '<xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/></cellXfs>' +
          '<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>' +
          "</styleSheet>"
        var contentTypes =
          '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
          '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
          '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
          '<Default Extension="xml" ContentType="application/xml"/>' +
          '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>' +
          '<Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>' +
          '<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>' +
          "</Types>"
        var rootRels =
          '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
          '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
          '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>' +
          "</Relationships>"

        return zipStore([
          { name: "[Content_Types].xml", data: utf8Bytes(contentTypes) },
          { name: "_rels/.rels", data: utf8Bytes(rootRels) },
          { name: "xl/workbook.xml", data: utf8Bytes(workbook) },
          { name: "xl/_rels/workbook.xml.rels", data: utf8Bytes(workbookRels) },
          { name: "xl/styles.xml", data: utf8Bytes(styles) },
          { name: "xl/worksheets/sheet1.xml", data: utf8Bytes(sheet) }
        ])
      }

      /** Отчёт в xlsx: та же таблица, числа — числами. */
      function reportXlsx(report, translate) {
        if (report === null) return null
        var rows = reportRows(report)
        var data = []
        for (var index = 0; index < rows.length; index += 1) {
          var row = rows[index].slice()
          row[0] = translate(row[0] === "subagent" ? "reportSubagent" : "reportTask")
          row[3] = row[3] === "" ? "" : providerLabel(row[3])
          row[4] = row[4] === "" ? "" : row[4]
          data.push(row)
        }
        data.push([
          translate("reportTotal"),
          "",
          "",
          "",
          report.totals.amount,
          report.totals.tokens.uncachedInput,
          report.totals.tokens.cacheRead,
          report.totals.tokens.cacheWrite,
          report.totals.tokens.output
        ])
        return buildXlsx(translate("reportTitle"), reportColumns(translate), data)
      }

      //#endregion

      /** Имя файла отчёта: дата и папка, чтобы выгрузки не сливались. */
      function reportFileName(report, extension) {
        var name = report && report.folderName ? report.folderName : "report"
        name = name.replace(/[^\w\u0400-\u04FF.-]+/g, "-").replace(/^-+|-+$/g, "")
        var stamp = new Date()
        var date =
          stamp.getFullYear() +
          "-" +
          pad2(stamp.getMonth() + 1) +
          "-" +
          pad2(stamp.getDate()) +
          "-" +
          pad2(stamp.getHours()) +
          pad2(stamp.getMinutes())
        return "world-clock-" + (name || "report") + "-" + date + "." + extension
      }

      /** Выгрузка файла из браузера; в песочницах без DOM молча возвращает false. */
      function downloadFile(name, data, mime) {
        try {
          if (typeof document === "undefined" || !document.body || typeof Blob !== "function") return false
          var blob = new Blob([data], { type: mime })
          var url =
            typeof URL !== "undefined" && typeof URL.createObjectURL === "function"
              ? URL.createObjectURL(blob)
              : null
          if (url === null) return false
          var link = document.createElement("a")
          link.href = url
          link.download = name
          link.rel = "noopener"
          document.body.appendChild(link)
          link.click()
          document.body.removeChild(link)
          setTimeout(function () {
            try {
              URL.revokeObjectURL(url)
            } catch (error) {
              /* уже отозван */
            }
          }, 1000)
          return true
        } catch (error) {
          return false
        }
      }


      /**
       * Где показать раскрытую панель.
       *
       * У нижних привязок панель раскрывается вверх, у верхних — вниз; если
       * места не хватает, сторона переворачивается. Высота ограничивается
       * остатком окна, поэтому панель никогда не уезжает за край.
       *
       * @param {{top: number, bottom: number, left: number, right: number}} anchor прямоугольник строки в координатах окна
       * @param {{width: number, height: number}} viewport размер окна
       * @param {{width: number, height: number}} panel желаемый размер панели
       * @param {string} anchorName текущая привязка
       */
      function panelPlacement(anchor, viewport, panel, anchorName) {
        var width = typeof viewport.width === "number" && viewport.width > 0 ? viewport.width : 0
        var height = typeof viewport.height === "number" && viewport.height > 0 ? viewport.height : 0
        // Из шапки панель раскрывается только вниз: вверху её нет.
        var wanted = anchorName === "header" ? "down" : anchorName === "tr" || anchorName === "tl" ? "down" : "up"
        var gap = 8
        var margin = 8
        var roomUp = anchor ? anchor.top - gap - margin : 0
        var roomDown = anchor ? height - anchor.bottom - gap - margin : 0
        var side = wanted
        var room = side === "up" ? roomUp : roomDown
        var otherRoom = side === "up" ? roomDown : roomUp
        if (anchorName !== HEADER_ANCHOR && room < 120 && otherRoom > room) {
          side = side === "up" ? "down" : "up"
          room = otherRoom
        }
        var maxHeight = Math.max(80, Math.min(420, Math.round(height * 0.6), Math.round(room)))
        var panelHeight = panel && typeof panel.height === "number" && panel.height > 0 ? panel.height : 0
        if (panelHeight > 0 && panelHeight < maxHeight) maxHeight = Math.round(panelHeight)
        var align = anchorName === "bl" || anchorName === "tl" ? "left" : "right"
        return { side: side, align: align, maxHeight: maxHeight }
      }

      /**
       * Треугольник ▶ в кнопке рисует CSS (`.dshwc__check::before`), поэтому
       * у кнопки нет собственных детей: подпись несёт `aria-label`, а форма
       * поворачивается на 90° при раскрытой панели.
       */

      /** Подсказка к числу: что именно посчитано, по какому прайсу и курсу. */
      function spendTooltip(balance, translate) {
        if (!balance || balance.waiting) return translate("spend") + ": " + translate("noData")
        var currency = balance.currency
        var parts = [translate("spendHint")]
        parts.push(translate(balance.scope === "folder" ? "scopeFolder" : "scopeChat"))
        if (balance.amount === null) parts.push(translate("noData"))
        else parts.push("≈ " + formatMoney(currency, balance.amount))

        if (balance.scope === "folder") {
          parts.push(translate("currentChat") + ": " + formatMoney(currency, balance.own))
          if (balance.otherChatsCount > 0) {
            parts.push(
              translate("otherChats").replace("{n}", String(balance.otherChatsCount)) +
                ": " +
                formatMoney(currency, balance.otherChats)
            )
          }
        } else {
          parts.push(translate("ownSession") + ": " + formatMoney(currency, balance.own))
        }

        if (balance.subagentsCount > 0) {
          parts.push(
            translate("subagents").replace("{n}", String(balance.subagentsCount)) +
              ": " +
              formatMoney(currency, balance.subagentsAmount)
          )
          var top = balance.subagents.slice(0, 3)
          for (var index = 0; index < top.length; index += 1) {
            var subagent = top[index]
            parts.push(
              "  " +
                subagent.title +
                ": " +
                (subagent.missing ? "≈ —" : formatMoney(currency, subagent.amount))
            )
          }
        }

        var providers = Array.isArray(balance.providers) ? balance.providers : []
        for (var providerIndex = 0; providerIndex < providers.length; providerIndex += 1) {
          parts.push(providerLabel(providers[providerIndex].id) + ": " + formatMoney(currency, providers[providerIndex].amount))
        }
        if (typeof balance.prices === "string" && balance.prices !== "") parts.push(translate("prices") + " " + balance.prices)
        parts.push(translate("rate").replace("{rate}", formatRate(balance.cnyPerUsd)))
        if (Array.isArray(balance.unpriced) && balance.unpriced.length > 0) {
          parts.push(translate("unpriced") + ": " + balance.unpriced.join(", "))
        }
        if (Array.isArray(balance.unconverted) && balance.unconverted.length > 0) {
          parts.push(translate("unconverted") + ": " + balance.unconverted.join(", "))
        }
        return parts.join("\n")
      }

      /** Курс в подписи: 7 → «7,00». */
      function formatRate(value) {
        var rate = typeof value === "number" && Number.isFinite(value) && value > 0 ? value : DEFAULT_CNY_PER_USD
        return rate.toFixed(2).replace(".", ",")
      }

      /** Строка «имя — сумма — токены» для панели. */
      function moneyLine(key, name, currency, value, muted, tokensText) {
        var line = [
          h("span", { className: "dshwc__lineName" }, name),
          h(
            "span",
            { className: muted ? "dshwc__lineValue dshwc__subCost--muted" : "dshwc__lineValue" },
            value === null ? "≈ —" : formatMoney(currency, value)
          )
        ]
        if (typeof tokensText === "string" && tokensText !== "") {
          line.push(h("span", { className: "dshwc__lineTokens" }, tokensText))
        }
        return h.apply(null, ["div", { className: "dshwc__line", key: key }].concat(line))
      }

      /** Шапка панели: заголовок, сумма (если есть), шестерёнка настроек и крестик. */
      function panelHead(title, sumText, translate, handlers) {
        var buttons = []
        if (handlers && typeof handlers.onMode === "function") {
          buttons.push(
            h(
              "button",
              {
                type: "button",
                key: "gear",
                className: "dshwc__iconBtn",
                title: translate("settingsOpen"),
                "aria-label": translate("settingsOpen"),
                onClick: function () {
                  handlers.onMode(PANEL_MODES.settings)
                }
              },
              "⚙"
            )
          )
        }
        if (handlers && typeof handlers.onClose === "function") {
          buttons.push(
            h(
              "button",
              {
                type: "button",
                key: "close",
                className: "dshwc__iconBtn",
                title: translate("close"),
                "aria-label": translate("close"),
                onClick: handlers.onClose
              },
              "×"
            )
          )
        }
        return h(
          "div",
          { className: "dshwc__panelHead", key: "head" },
          h(
            "div",
            { className: "dshwc__panelTitle" },
            h("span", { className: "dshwc__panelName" }, title),
            sumText === null ? null : h("span", { className: "dshwc__panelSum" }, sumText)
          ),
          h.apply(null, ["div", { style: { display: "flex", gap: "2px" } }].concat(buttons))
        )
      }

      /**
       * Содержимое панели баланса: общий итог, переключатель «чат/папка»,
       * стоимость субагентов (список с прокруткой), провайдеры и токены —
       * только те виды, что выбраны в настройках.
       */
      function balancePanel(balance, translate, handlers, options) {
        var settings = options && typeof options === "object" ? options : {}
        var kinds = settings.kinds || normalizeTokenKinds(null)
        var onScope = handlers && typeof handlers.onScope === "function" ? handlers.onScope : null
        var children = []
        var scope = balance ? balance.scope : "session"
        var currency = balance ? balance.currency : DEFAULT_CURRENCY
        var amountText =
          balance && balance.amount !== null ? "≈ " + formatMoney(currency, balance.amount) : "≈ —"

        children.push(panelHead(translate("panelTitle"), amountText, translate, handlers))

        var folderDisabled = !balance || !balance.scopeAvailable
        var tabs = [
          h(
            "button",
            {
              type: "button",
              key: "tab-session",
              className: "dshwc__scopeTab",
              title: translate("scopeChatHint"),
              "aria-pressed": scope === "session",
              onClick: function () {
                if (typeof onScope === "function") onScope("session")
              }
            },
            translate("scopeChat")
          ),
          h(
            "button",
            {
              type: "button",
              key: "tab-folder",
              className: "dshwc__scopeTab",
              title: folderDisabled ? translate("noFolder") : translate("scopeFolderHint"),
              "aria-pressed": scope === "folder",
              disabled: folderDisabled,
              onClick: function () {
                if (!folderDisabled && typeof onScope === "function") onScope("folder")
              }
            },
            translate("scopeFolder")
          )
        ]
        children.push(
          h.apply(
            null,
            [
              "div",
              { className: "dshwc__scopeTabs", key: "tabs", role: "group", "aria-label": translate("panelTitle") }
            ].concat(tabs)
          )
        )

        if (scope === "folder" && balance.folderName !== "") {
          children.push(
            h(
              "div",
              { className: "dshwc__scopePath", key: "path", title: balance.folderKey || "" },
              balance.folderName
            )
          )
        }

        if (!balance || balance.waiting) {
          children.push(
            h("div", { className: "dshwc__line", key: "empty" }, h("span", { className: "dshwc__lineName" }, translate("noData")))
          )
          return children
        }

        children.push(
          moneyLine(
            "own",
            translate(scope === "folder" ? "currentChat" : "ownSession"),
            currency,
            balance.own,
            false,
            tokenText(balance.ownTokens, kinds, translate)
          )
        )

        var subagentSection = []
        subagentSection.push(
          h(
            "div",
            { className: "dshwc__subHead", key: "subhead" },
            h("span", null, translate("subagents").replace("{n}", String(balance.subagentsCount))),
            h(
              "span",
              { className: "dshwc__subHeadValue" },
              formatMoney(currency, balance.subagentsAmount) +
                (tokenText(balance.subagentsTokens, kinds, translate) === ""
                  ? ""
                  : " · " + tokenText(balance.subagentsTokens, kinds, translate))
            )
          )
        )
        if (balance.subagentsCount === 0) {
          subagentSection.push(
            h(
              "div",
              { className: "dshwc__line", key: "nosub" },
              h("span", { className: "dshwc__lineName" }, translate("subagentsNone"))
            )
          )
        } else {
          var subagentRows = []
          for (var index = 0; index < balance.subagents.length; index += 1) {
            var subagent = balance.subagents[index]
            var subTokens = tokenText(subagent.tokens, kinds, translate)
            var subCells = [
              h("span", { className: "dshwc__subName", title: subagent.title }, subagent.title)
            ]
            if (subTokens !== "") subCells.push(h("span", { className: "dshwc__subTokens" }, subTokens))
            subCells.push(
              h(
                "span",
                { className: subagent.missing ? "dshwc__subCost dshwc__subCost--muted" : "dshwc__subCost" },
                subagent.missing ? "≈ —" : formatMoney(currency, subagent.amount)
              )
            )
            subagentRows.push(
              h.apply(null, ["div", { className: "dshwc__subRow", key: "sub-" + subagent.sessionId, role: "listitem" }].concat(subCells))
            )
          }
          subagentSection.push(
            h.apply(
              null,
              [
                "div",
                {
                  className: "dshwc__subList",
                  key: "sublist",
                  role: "list",
                  tabIndex: 0,
                  "aria-label": translate("subagents").replace("{n}", String(balance.subagentsCount))
                }
              ].concat(subagentRows)
            )
          )
        }
        if (balance.subagentsMissing > 0) {
          subagentSection.push(
            h(
              "div",
              { className: "dshwc__line", key: "submissing" },
              h(
                "span",
                { className: "dshwc__lineName" },
                translate("subagentsMissing").replace("{n}", String(balance.subagentsMissing))
              )
            )
          )
        }
        children.push(h("div", { className: "dshwc__section", key: "subagents" }, subagentSection))

        if (scope === "folder" && balance.otherChatsCount > 0) {
          children.push(
            moneyLine(
              "others",
              translate("otherChats").replace("{n}", String(balance.otherChatsCount)),
              currency,
              balance.otherChats,
              false,
              tokenText(balance.otherChatsTokens, kinds, translate)
            )
          )
        }

        if (balance.providers.length > 0) {
          var providerLines = []
          for (var providerIndex = 0; providerIndex < balance.providers.length; providerIndex += 1) {
            var provider = balance.providers[providerIndex]
            providerLines.push(
              moneyLine(
                "p-" + provider.id,
                providerLabel(provider.id),
                currency,
                provider.amount,
                false,
                tokenText(provider.tokens, kinds, translate)
              )
            )
          }
          children.push(
            h.apply(null, ["div", { className: "dshwc__section", key: "providers" }].concat(providerLines))
          )
        }

        var notes = []
        if (Array.isArray(balance.models) && balance.models.length > 0) {
          var names = balance.models.slice(0, 8).join(", ")
          notes.push(balance.models.length > 8 ? names + " …" : names)
        }
        if (Array.isArray(balance.unpriced) && balance.unpriced.length > 0) {
          notes.push(translate("unpriced") + ": " + balance.unpriced.join(", "))
        }
        if (Array.isArray(balance.unconverted) && balance.unconverted.length > 0) {
          notes.push(translate("unconverted") + ": " + balance.unconverted.join(", "))
        }
        if (typeof balance.prices === "string" && balance.prices !== "") notes.push(translate("prices") + " " + balance.prices)
        notes.push(translate("rate").replace("{rate}", formatRate(balance.cnyPerUsd)))
        var when = formatTaskTime(balance.at, Date.now())
        if (when !== "") notes.push(translate("updated") + " " + when)
        notes.push(translate("note"))
        children.push(h("div", { className: "dshwc__note", key: "note" }, notes.join(" · ")))

        if (handlers && typeof handlers.onMode === "function") {
          children.push(
            h(
              "div",
              { className: "dshwc__actions", key: "actions" },
              h(
                "button",
                {
                  type: "button",
                  className: "dshwc__btn",
                  title: translate("reportOpen"),
                  onClick: function () {
                    handlers.onMode(PANEL_MODES.report)
                  }
                },
                translate("reportOpen")
              )
            )
          )
        }

        return children
      }

      /** Поле «подпись — контрол». */
      function panelField(key, label, control) {
        return h(
          "div",
          { className: "dshwc__field", key: key },
          h("span", { className: "dshwc__fieldName" }, label),
          control
        )
      }

      /** Селект города: весь каталог, подписи по языку интерфейса. */
      function citySelect(value, label, onPick) {
        var items = []
        for (var index = 0; index < CITY_CATALOG.length; index += 1) {
          var city = CITY_CATALOG[index]
          items.push(h("option", { key: city.id, value: city.id }, cityName(city)))
        }
        return h(
          "select",
          {
            className: "dshwc__select",
            "aria-label": label,
            title: label,
            value: value,
            onChange: function (event) {
              var next = event && event.target ? event.target.value : ""
              if (typeof onPick === "function") onPick(next)
            }
          },
          items
        )
      }

      /** Галочка с подписью. */
      function checkboxRow(key, label, checked, onToggle, hint) {
        return h(
          "label",
          { className: "dshwc__switch", key: key, title: hint || label },
          h("input", {
            type: "checkbox",
            checked: checked === true,
            "aria-label": label,
            onChange: function (event) {
              var next = event && event.target ? event.target.checked === true : false
              if (typeof onToggle === "function") onToggle(next)
            }
          }),
          h("span", null, label)
        )
      }

      /**
       * Настройки: города, галочка баланса и виды токенов. Здесь же вход
       * в отчёт — чтобы он был доступен и при скрытой строке баланса.
       */
      function settingsPanel(translate, options, handlers) {
        var settings = options && typeof options === "object" ? options : {}
        var kinds = settings.kinds || normalizeTokenKinds(null)
        var onCity = handlers && typeof handlers.onCity === "function" ? handlers.onCity : null
        var onKinds = handlers && typeof handlers.onKinds === "function" ? handlers.onKinds : null
        var onBalance = handlers && typeof handlers.onBalance === "function" ? handlers.onBalance : null
        var children = [panelHead(translate("settings"), null, translate, handlers)]

        children.push(
          panelField(
            "cityHeader",
            translate("cityHeader"),
            citySelect(settings.cityHeader, translate("cityHeader"), function (value) {
              if (onCity !== null) onCity(1, value)
            })
          )
        )
        children.push(
          panelField(
            "citySecond",
            translate("citySecond"),
            citySelect(settings.citySecond, translate("citySecond"), function (value) {
              if (onCity !== null) onCity(2, value)
            })
          )
        )
        children.push(h("div", { className: "dshwc__note", key: "cityHint" }, translate("cityHint")))

        children.push(
          h(
            "div",
            { className: "dshwc__section", key: "balance" },
            h(
              "label",
              { className: "dshwc__switch", title: translate("balanceHint") },
              h("input", {
                type: "checkbox",
                checked: settings.showBalance === true,
                "aria-label": translate("showBalance"),
                onChange: function (event) {
                  if (onBalance !== null) onBalance(event && event.target ? event.target.checked === true : false)
                }
              }),
              h(
                "span",
                { className: "dshwc__switchBody" },
                h("span", null, translate("showBalance")),
                h("span", { className: "dshwc__tokens" }, translate("balanceHint"))
              )
            )
          )
        )

        children.push(h("div", { className: "dshwc__sectionTitle", key: "provTitle" }, translate("providers")))
        // Провайдеры задачи: только те подключения, что реально попали в расход.
        // Ключи здесь не вводятся: они живут в DSH, и часы их не читают.
        var providers = Array.isArray(settings.providers) ? settings.providers : []
        var currency = typeof settings.currency === "string" && settings.currency !== "" ? settings.currency : DEFAULT_CURRENCY
        if (providers.length === 0) {
          children.push(
            h(
              "div",
              { className: "dshwc__line", key: "provEmpty" },
              h("span", { className: "dshwc__lineName" }, translate("providersEmpty"))
            )
          )
        } else {
          var providerLines = []
          for (var providerIndex = 0; providerIndex < providers.length; providerIndex += 1) {
            var provider = providers[providerIndex]
            providerLines.push(
              moneyLine("sp-" + provider.id, providerLabel(provider.id), currency, provider.amount, false, "")
            )
          }
          children.push(h.apply(null, ["div", { className: "dshwc__section", key: "providers" }].concat(providerLines)))
        }
        children.push(h("div", { className: "dshwc__note", key: "provKeys" }, translate("providersKeys")))

        children.push(h("div", { className: "dshwc__sectionTitle", key: "tokTitle" }, translate("tokensSection")))
        var tokenRows = []
        var labels = {
          input: translate("tokenInput"),
          cache: translate("tokenCache"),
          output: translate("tokenOutput")
        }
        for (var index = 0; index < TOKEN_KINDS.length; index += 1) {
          var kind = TOKEN_KINDS[index]
          tokenRows.push(
            checkboxRow("tok-" + kind, labels[kind], kinds[kind], (function (name) {
              return function (checked) {
                if (onKinds === null) return
                var next = {}
                for (var cursor = 0; cursor < TOKEN_KINDS.length; cursor += 1) {
                  next[TOKEN_KINDS[cursor]] = kinds[TOKEN_KINDS[cursor]] === true
                }
                next[name] = checked === true
                onKinds(next)
              }
            })(kind))
          )
        }
        children.push(h("div", { className: "dshwc__tokenRows", key: "tokens" }, tokenRows))
        children.push(h("div", { className: "dshwc__note", key: "tokHint" }, translate("tokensHint")))

        if (handlers && typeof handlers.onMode === "function") {
          children.push(
            h(
              "div",
              { className: "dshwc__actions", key: "actions" },
              h(
                "button",
                {
                  type: "button",
                  className: "dshwc__btn",
                  title: translate("reportOpen"),
                  onClick: function () {
                    handlers.onMode(PANEL_MODES.report)
                  }
                },
                translate("reportOpen")
              )
            )
          )
        }
        children.push(h("div", { className: "dshwc__note", key: "dragHint" }, translate("settingsHint")))
        return children
      }

      /**
       * Отчёт: готовый текст в прокручиваемом блоке и две кнопки выгрузки.
       * Файл собирается в браузере, поэтому плагину не нужен доступ к диску.
       */
      function reportPanel(translate, options, handlers) {
        var settings = options && typeof options === "object" ? options : {}
        var report = settings.report || null
        var children = [panelHead(translate("reportTitle"), null, translate, handlers)]

        if (report === null) {
          children.push(
            h("div", { className: "dshwc__line", key: "empty" }, h("span", { className: "dshwc__lineName" }, translate("reportEmpty")))
          )
          return children
        }

        if (typeof report.folderName === "string" && report.folderName !== "") {
          children.push(
            h("div", { className: "dshwc__scopePath", key: "path", title: report.folderKey || "" }, report.folderName)
          )
        }
        children.push(
          h("pre", { className: "dshwc__reportPre", key: "pre", tabIndex: 0 }, report.text || translate("reportEmpty"))
        )

        var actions = []
        if (handlers && typeof handlers.onDownload === "function") {
          actions.push(
            h(
              "button",
              {
                type: "button",
                key: "md",
                className: "dshwc__btn",
                onClick: function () {
                  handlers.onDownload("md")
                }
              },
              translate("reportDownloadMd")
            )
          )
          actions.push(
            h(
              "button",
              {
                type: "button",
                key: "csv",
                className: "dshwc__btn",
                onClick: function () {
                  handlers.onDownload("csv")
                }
              },
              translate("reportDownloadCsv")
            )
          )
        }
        if (handlers && typeof handlers.onMode === "function") {
          actions.push(
            h(
              "button",
              {
                type: "button",
                key: "back",
                className: "dshwc__btn",
                onClick: function () {
                  handlers.onMode(PANEL_MODES.balance)
                }
              },
              translate("back")
            )
          )
        }
        if (actions.length > 0) children.push(h.apply(null, ["div", { className: "dshwc__actions", key: "actions" }].concat(actions)))
        return children
      }

      //#endregion

      //#region компонент

      /** useLayoutEffect, если он есть: первый кадр уже должен стоять на своём месте. */
      var useLayout = typeof react.useLayoutEffect === "function" ? react.useLayoutEffect : react.useEffect

      function WorldClock(props) {
        var translate = props && typeof props.t === "function" ? props.t : defaultTranslate

        var seconds = react.useState(readSecondsPreference)
        var showSeconds = seconds[0]
        var setShowSeconds = seconds[1]

        var anchorState = react.useState(function () {
          return anchorFromProps(props)
        })
        var anchor = anchorState[0]
        var setAnchor = anchorState[1]

        var clock = react.useState(function () {
          return Date.now()
        })
        var now = clock[0]
        var setNow = clock[1]

        // Координаты на время перетаскивания; null — плашка стоит в своём углу.
        var dragState = react.useState(null)
        var drag = dragState[0]
        var setDrag = dragState[1]

        // Прямоугольник колонки чата; null — колонку не нашли, живём в углах окна.
        var seatState = react.useState(null)
        var seat = seatState[0]
        var setSeat = seatState[1]

        var dragRef = typeof react.useRef === "function" ? react.useRef(null) : SHARED_DRAG_REF
        var skipClickRef = typeof react.useRef === "function" ? react.useRef(false) : SHARED_SKIP_CLICK
        var rootRef = typeof react.useRef === "function" ? react.useRef(null) : SHARED_ROOT_REF
        var stackRef = typeof react.useRef === "function" ? react.useRef(null) : SHARED_STACK_REF
        var panelRef = typeof react.useRef === "function" ? react.useRef(null) : SHARED_PANEL_REF
        var checkRef = typeof react.useRef === "function" ? react.useRef(null) : SHARED_CHECK_REF
        var headerPromptRef = typeof react.useRef === "function" ? react.useRef(false) : SHARED_HEADER_PROMPT_REF

        // Баланс приходит из хранилища списка сессий: строки открытой сессии и
        // её субагентов несут готовые суммы в двух валютах. Подписка делает
        // число живым без единого запроса; агрегат пересчитывается только при
        // изменении снапшота, объёма или валюты — не на каждом тике часов.
        var readerRef = typeof react.useRef === "function" ? react.useRef(null) : SHARED_READER_REF
        var spendStore = props && props.sessions && typeof props.sessions.getSnapshot === "function" ? props.sessions : null
        if (readerRef.scope !== spendStore) {
          readerRef.scope = spendStore
          readerRef.reader = makeSnapshotReader(spendStore)
        }
        var reader = readerRef.reader
        var snapshot = typeof react.useSyncExternalStore === "function"
          ? react.useSyncExternalStore(reader.subscribe, reader.read, reader.read)
          : reader.read()

        // Раскрыта ли панель. Переживает перерисовки, закрывается по Esc и клику вне.
        var openState = react.useState(false)
        var open = openState[0]
        var setOpen = openState[1]

        // Куда встала панель: сторона, выравнивание и предельная высота.
        var placementState = react.useState(null)
        var placement = placementState[0]
        var setPlacement = placementState[1]

        var currencyState = react.useState(readCurrencyPreference)
        var currency = currencyState[0]
        var setCurrency = currencyState[1]

        var scopeState = react.useState(readScopePreference)
        var scopePreference = scopeState[0]
        var setScopePreference = scopeState[1]

        // Города, галочка баланса и виды токенов — настройки самого виджета.
        var cityHeaderState = react.useState(function () {
          return readCityPreference(1)
        })
        var cityHeader = cityHeaderState[0]
        var setCityHeader = cityHeaderState[1]

        var citySecondState = react.useState(function () {
          return readCityPreference(2)
        })
        var citySecond = citySecondState[0]
        var setCitySecond = citySecondState[1]

        var balanceOnState = react.useState(readBalancePreference)
        var showBalance = balanceOnState[0]
        var setShowBalance = balanceOnState[1]

        var kindsState = react.useState(readTokenPreference)
        var kinds = kindsState[0]
        var setKinds = kindsState[1]

        // Режим панели: разбор баланса, настройки или отчёт.
        var modeState = react.useState(PANEL_MODES.balance)
        var panelMode = modeState[0]
        var setPanelMode = modeState[1]

        // Мемоизация агрегата: снапшот стабилен, пока список не изменился.
        var balanceRef = typeof react.useRef === "function" ? react.useRef(null) : SHARED_BALANCE_REF
        if (
          balanceRef.snapshot !== snapshot ||
          balanceRef.scope !== scopePreference ||
          balanceRef.currency !== currency
        ) {
          balanceRef.snapshot = snapshot
          balanceRef.scope = scopePreference
          balanceRef.currency = currency
          balanceRef.value = collectBalance(snapshot, { scope: scopePreference, currency: currency })
        }
        var balance = balanceRef.value

        /** Пересчёт места по текущему DOM; вызывается из жеста и из наблюдателей. */
        var measure = react.useCallback(function () {
          var node = rootRef.current
          if (!node) return
          var next = measureSeat(node)
          setSeat(function (previous) {
            return sameSeat(previous, next) ? previous : next
          })
        }, [])

        react.useEffect(
          function () {
            var timer = 0
            var schedule = function () {
              timer = setTimeout(function () {
                setNow(Date.now())
                schedule()
              }, tickDelay(Date.now(), showSeconds))
            }
            schedule()

            var onVisibility = function () {
              if (!document.hidden) setNow(Date.now())
            }
            document.addEventListener("visibilitychange", onVisibility)

            return function () {
              if (timer) clearTimeout(timer)
              document.removeEventListener("visibilitychange", onVisibility)
            }
          },
          [showSeconds]
        )

        var commitAnchor = react.useCallback(function (next) {
          if (!isAnchor(next)) return
          writeAnchorPreference(next)
          setAnchor(next)
        }, [])

        // Место меняется вместе с раскладкой: ширина боковой панели, правая
        // панель, размер окна, подмена колонки. ResizeObserver ловит размеры,
        // MutationObserver — подмену самой колонки, resize — окно.
        useLayout(
          function () {
            var node = rootRef.current
            if (!node) return

            var scheduled = 0
            var observedFrame = null
            var observedColumn = null
            var mutatedFrame = null
            var resized = null
            var mutated = null

            var settle = function () {
              scheduled = 0
              var layer = findLayer(node)
              var frame = layer === null ? null : layer.parentElement || null
              var column = frame === null ? null : findColumn(frame)
              if (resized !== null) {
                if (frame !== observedFrame) {
                  if (observedFrame !== null) resized.unobserve(observedFrame)
                  observedFrame = frame
                  if (observedFrame !== null) resized.observe(observedFrame)
                }
                if (column !== observedColumn) {
                  if (observedColumn !== null) resized.unobserve(observedColumn)
                  observedColumn = column
                  if (observedColumn !== null) resized.observe(observedColumn)
                }
              }
              if (mutated !== null && frame !== mutatedFrame) {
                mutated.disconnect()
                mutatedFrame = frame
                if (mutatedFrame !== null) mutated.observe(mutatedFrame, { childList: true })
              }
              var next = measureSeat(node)
              setSeat(function (previous) {
                return sameSeat(previous, next) ? previous : next
              })
            }

            var schedule = function () {
              if (scheduled !== 0) return
              if (typeof requestAnimationFrame === "function") scheduled = requestAnimationFrame(settle)
              else settle()
            }

            var geometryChanged = function () {
              schedule()
            }

            if (typeof window !== "undefined" && typeof window.ResizeObserver === "function") {
              resized = new window.ResizeObserver(geometryChanged)
            }
            if (typeof window !== "undefined" && typeof window.MutationObserver === "function") {
              mutated = new window.MutationObserver(geometryChanged)
            }

            settle()
            window.addEventListener("resize", geometryChanged)

            return function () {
              if (scheduled !== 0 && typeof cancelAnimationFrame === "function") cancelAnimationFrame(scheduled)
              window.removeEventListener("resize", geometryChanged)
              if (resized !== null) resized.disconnect()
              if (mutated !== null) mutated.disconnect()
            }
          },
          [measure, setSeat]
        )

        var onKeyDown = react.useCallback(
          function (event) {
            var next = shiftAnchor(anchor, event.key)
            if (next === anchor) return
            event.preventDefault()
            commitAnchor(next)
          },
          [anchor, commitAnchor]
        )

        // Жест: pointerdown запоминает точку захвата, сдвиг на 4 px включает
        // перетаскивание, отпускание прилипает к ближайшему углу колонки.
        var onPointerDown = react.useCallback(
          function (event) {
            if (event.pointerType === "mouse" && event.button !== 0) return
            var element = event.currentTarget
            if (!element || typeof element.getBoundingClientRect !== "function") return
            var rect = element.getBoundingClientRect()
            skipClickRef.current = false
            dragRef.current = {
              pointerId: event.pointerId,
              startX: event.clientX,
              startY: event.clientY,
              offsetX: event.clientX - rect.left,
              offsetY: event.clientY - rect.top,
              width: rect.width,
              height: rect.height,
              moved: false
            }
            try {
              if (typeof element.setPointerCapture === "function") element.setPointerCapture(event.pointerId)
            } catch (error) {
              /* синтетические события и старые движки: обходимся без захвата */
            }
            // Раскладка могла уехать с последнего замера — уточняем перед жестом.
            measure()
          },
          [measure]
        )

        var onPointerMove = react.useCallback(
          function (event) {
            var gesture = dragRef.current
            if (!gesture || gesture.pointerId !== event.pointerId) return
            var dx = event.clientX - gesture.startX
            var dy = event.clientY - gesture.startY
            if (!gesture.moved) {
              if (Math.abs(dx) < DRAG_THRESHOLD_PX && Math.abs(dy) < DRAG_THRESHOLD_PX) return
              gesture.moved = true
            }
            if (typeof event.preventDefault === "function") event.preventDefault()
            var size = areaSize(seat)
            var origin = areaOrigin(seat)
            setDrag({
              left: clampValue(
                event.clientX - gesture.offsetX - origin.left,
                SNAP_INSET_PX,
                size.width - gesture.width - SNAP_INSET_PX
              ),
              top: clampValue(
                event.clientY - gesture.offsetY - origin.top,
                // Верхний предел — край колонки, а не низ шапки: в шапку теперь
                // можно перетащить, и подсказка там подсвечивается.
                SNAP_INSET_PX,
                size.height - gesture.height - SNAP_INSET_PX
              ),
              width: gesture.width,
              height: gesture.height
            })
          },
          [seat, setDrag]
        )

        var onPointerUp = react.useCallback(
          function (event) {
            var gesture = dragRef.current
            if (!gesture || gesture.pointerId !== event.pointerId) return
            dragRef.current = null
            try {
              if (event.currentTarget && typeof event.currentTarget.releasePointerCapture === "function") {
                event.currentTarget.releasePointerCapture(event.pointerId)
              }
            } catch (error) {
              /* уже отпущен */
            }
            if (!gesture.moved) {
              setDrag(null)
              return
            }
            // Клик после перетаскивания не должен переключать секунды.
            skipClickRef.current = true
            var origin = areaOrigin(seat)
            var size = areaSize(seat)
            var box = {
              left: event.clientX - gesture.offsetX - origin.left,
              top: event.clientY - gesture.offsetY - origin.top,
              width: gesture.width,
              height: gesture.height
            }
            setDrag(null)
            // Отпускание в полосе шапки — перенос туда, иначе ближайший угол.
            var inHeader = seat !== null && seat.headHeight > 0 && box.top + box.height / 2 < seat.headBottom
            commitAnchor(inHeader ? HEADER_ANCHOR : nearestAnchor(box, size.width, size.height))
            if (inHeader && !headerPromptRef.current) {
              headerPromptRef.current = true
              setPanelMode(PANEL_MODES.settings)
              setOpen(true)
            }
          },
          [commitAnchor, seat, setDrag, setOpen, setPanelMode]
        )

        var onPointerCancel = react.useCallback(
          function () {
            dragRef.current = null
            setDrag(null)
          },
          [setDrag]
        )

        var toggle = react.useCallback(
          function () {
            if (skipClickRef.current) {
              skipClickRef.current = false
              return
            }
            setShowSeconds(function (value) {
              var next = !value
              writeSecondsPreference(next)
              return next
            })
          },
          [setShowSeconds]
        )

        /**
         * Кнопка ▶ — это «баланс задачи», а не «панель вообще»: она всегда
         * показывает разбор. Режим панели переживал закрытие, поэтому после
         * настроек или отчёта ▶ открывал их же. Теперь он возвращает баланс,
         * а настройки и отчёт открываются шестернёй и правым кликом.
         */
        var onTogglePanel = react.useCallback(
          function () {
            if (open && panelMode !== PANEL_MODES.balance) {
              setPanelMode(PANEL_MODES.balance)
              return
            }
            var next = !open
            if (next) setPanelMode(PANEL_MODES.balance)
            setOpen(next)
            if (!next && checkRef.current && typeof checkRef.current.focus === "function") {
              try {
                checkRef.current.focus()
              } catch (error) {
                /* фокус не критичен */
              }
            }
          },
          [open, panelMode, setOpen, setPanelMode]
        )

        /** Клик по знаку валюты: ¥ ↔ $, выбор запоминается. */
        var onToggleCurrency = react.useCallback(
          function () {
            setCurrency(function (value) {
              var next = value === CURRENCY_USD ? CURRENCY_CNY : CURRENCY_USD
              writeCurrencyPreference(next)
              return next
            })
          },
          [setCurrency]
        )

        /** Переключить объём: текущий чат или вся рабочая папка. */
        var onScope = react.useCallback(
          function (next) {
            if (!isScope(next)) return
            if (next === "folder" && balance !== null && !balance.scopeAvailable) return
            writeScopePreference(next)
            setScopePreference(next)
          },
          [balance, setScopePreference]
        )

        /** Выбор города: слот 1 — шапка, слот 2 — второй город углов. */
        var onCity = function (slot, id) {
          if (!isCityId(id)) return
          writeCityPreference(slot, id)
          if (slot === 2) setCitySecond(id)
          else setCityHeader(id)
        }

        /** Галочка «Баланс задачи». */
        var onBalanceToggle = function (value) {
          writeBalancePreference(value === true)
          setShowBalance(value === true)
        }

        /** Виды токенов: пишутся целиком, чтобы не разъезжались ключи. */
        var onKindsToggle = function (next) {
          var normalized = normalizeTokenKinds(next)
          writeTokenPreference(normalized)
          setKinds(normalized)
        }

        var onMode = function (next) {
          setPanelMode(next === PANEL_MODES.settings || next === PANEL_MODES.report ? next : PANEL_MODES.balance)
        }

        var onClosePanel = function () {
          setOpen(false)
        }

        /** Правый клик по часам открывает настройки — вход без строки баланса. */
        var onContextMenu = function (event) {
          if (typeof event.preventDefault === "function") event.preventDefault()
          setPanelMode(PANEL_MODES.settings)
          setOpen(true)
        }

        /** Выгрузка отчёта: md, csv или xlsx — из одних и тех же данных. */
        var onDownload = function (kind) {
          var data = buildReport(snapshot, { currency: currency })
          if (data === null) return
          if (kind === "csv") {
            // BOM: без него Excel читает кириллицу как cp1251.
            downloadFile(reportFileName(data, "csv"), "\uFEFF" + reportCsv(data, translate), "text/csv;charset=utf-8")
            return
          }
          if (kind === "xlsx") {
            var book = reportXlsx(data, translate)
            if (book !== null) {
              downloadFile(
                reportFileName(data, "xlsx"),
                book,
                "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
              )
            }
            return
          }
          downloadFile(reportFileName(data, "md"), reportMarkdown(data, translate), "text/markdown;charset=utf-8")
        }

        // Панель закрывается по Esc и по клику вне стека: иначе она перекрывает
        // переписку и «залипает» открытой. Слушатели живут только пока открыта.
        react.useEffect(
          function () {
            if (!open) return
            var onKeyDown = function (event) {
              if (event.key === "Escape" || event.key === "Esc") {
                if (typeof event.preventDefault === "function") event.preventDefault()
                setOpen(false)
              }
            }
            var onPointerDownOutside = function (event) {
              var stack = stackRef.current
              var target = event && event.target
              if (stack && target && typeof stack.contains === "function" && stack.contains(target)) return
              setOpen(false)
            }
            document.addEventListener("keydown", onKeyDown)
            document.addEventListener("pointerdown", onPointerDownOutside, true)
            return function () {
              document.removeEventListener("keydown", onKeyDown)
              document.removeEventListener("pointerdown", onPointerDownOutside, true)
            }
          },
          [open, setOpen]
        )

        // Пересчёт места панели после её отрисовки: поверхность может не влезть
        // у нижнего края окна, и тогда она переворачивается в другую сторону.
        useLayout(
          function () {
            if (!open) {
              if (placement !== null) setPlacement(null)
              return
            }
            var node = panelRef.current
            var stack = stackRef.current
            var anchorBox = stack && typeof stack.getBoundingClientRect === "function" ? stack.getBoundingClientRect() : null
            if (anchorBox === null || !node || typeof node.getBoundingClientRect !== "function") return
            var box = node.getBoundingClientRect()
            var next = panelPlacement(
              { top: anchorBox.top, bottom: anchorBox.bottom, left: anchorBox.left, right: anchorBox.right },
              { width: viewportWidth(), height: viewportHeight() },
              { width: box.width, height: box.height },
              anchor
            )
            if (placement === null || placement.side !== next.side || placement.align !== next.align || placement.maxHeight !== next.maxHeight) {
              setPlacement(next)
            }
          },
          [open, anchor, placement, setPlacement]
        )

        // В шапке помещается один город, в углу — два. Совпадение выбора
        // не дублирует строку.
        var compact = anchor === HEADER_ANCHOR
        var zones = [cityById(cityHeader)]
        if (!compact && citySecond !== cityHeader) zones.push(cityById(citySecond))

        var rows = []
        for (var index = 0; index < zones.length; index += 1) {
          var zone = zones[index]
          var time = timeText(now, zone, showSeconds)
          rows.push(
            h(
              "span",
              { className: "dshwc__row", key: zone.id },
              h("span", { className: "dshwc__dot", style: { background: zone.accent }, "aria-hidden": "true" }),
              h("span", { className: "dshwc__city" }, cityName(zone)),
              h("time", { className: "dshwc__time" }, time),
              compact ? null : h("span", { className: "dshwc__offset" }, "UTC" + offsetText(zone, now))
            )
          )
        }

        var highlighted = null
        var hints = null
        if (drag !== null) {
          var area = areaSize(seat)
          highlighted = nearestAnchor(drag, area.width, area.height)
          if (seat !== null && seat.headHeight > 0 && drag.top + drag.height / 2 < seat.headBottom) {
            highlighted = HEADER_ANCHOR
          }
          var hintItems = []
          if (seat !== null && seat.headHeight > 0) {
            var headWidth = seat.headRight - seat.headLeft
            hintItems.push(
              h("span", {
                key: HEADER_ANCHOR,
                className: highlighted === HEADER_ANCHOR ? "dshwc__hint dshwc__hint--on" : "dshwc__hint",
                "data-corner": HEADER_ANCHOR,
                title: translate("headerSlot"),
                style: {
                  left: seat.headLeft + "px",
                  top: seat.headTop + "px",
                  width: Math.max(24, headWidth) + "px",
                  height: seat.headHeight + "px"
                }
              })
            )
          }
          for (var cornerIndex = 0; cornerIndex < ANCHORS.length; cornerIndex += 1) {
            var corner = ANCHORS[cornerIndex]
            hintItems.push(
              h("span", {
                key: corner,
                className: corner === highlighted ? "dshwc__hint dshwc__hint--on" : "dshwc__hint",
                "data-corner": corner
              })
            )
          }
          hints = h("div", { className: "dshwc__hints", "aria-hidden": "true" }, hintItems)
        }

        // Строка баланса: ▶ слева, сумма с переключателем валюты и подпись
        // «чат/папка» справа от него. Есть проекция — есть строка: пусть даже
        // она пока «≈ —», кнопка обязана открыть разбор.
        var meter = null
        if (balance !== null && showBalance) {
          var checked = open ? "true" : "false"
          var amountNode
          if (balance.amount === null) {
            amountNode = h(
              "span",
              {
                className: "dshwc__amount dshwc__amount--muted",
                title: spendTooltip(balance, translate),
                "data-world-clock-spend": "1"
              },
              "≈ —"
            )
          } else {
            var moneyParts = formatMoneyParts(currency, balance.amount)
            var currencyTitle = translate(currency === CURRENCY_USD ? "showInCny" : "showInUsd")
            amountNode = h(
              "span",
              {
                className: "dshwc__amount",
                title: spendTooltip(balance, translate),
                "data-world-clock-spend": "1"
              },
              h("span", { className: "dshwc__approx", "aria-hidden": "true" }, "≈ "),
              moneyParts.lead === ""
                ? null
                : h("span", { className: "dshwc__lead", "aria-hidden": "true" }, moneyParts.lead),
              h(
                "button",
                {
                  type: "button",
                  className: "dshwc__cur",
                  title: currencyTitle,
                  "aria-label": currencyTitle,
                  "aria-pressed": currency === CURRENCY_CNY,
                  onClick: onToggleCurrency
                },
                moneyParts.sign
              ),
              h("span", { className: "dshwc__value" }, moneyParts.digits)
            )
          }

          var caption
          if (balance.scopeAvailable) {
            var nextScope = balance.scope === "folder" ? "session" : "folder"
            caption = h(
              "button",
              {
                type: "button",
                className: "dshwc__scopeCaption",
                title: translate(nextScope === "folder" ? "scopeFolderHint" : "scopeChatHint"),
                "aria-label": translate(nextScope === "folder" ? "scopeFolderHint" : "scopeChatHint"),
                onClick: function () {
                  onScope(nextScope)
                }
              },
              translate(balance.scope === "folder" ? "scopeFolder" : "scopeChat")
            )
          } else {
            caption = h(
              "span",
              { className: "dshwc__scopeCaption", title: translate("noFolder") },
              translate("scopeChat")
            )
          }

          var meterTokens = tokenText(balance.tokens, kinds, translate)
          var meterBodyChildren = [amountNode, caption]
          if (meterTokens !== "") {
            meterBodyChildren.push(h("span", { className: "dshwc__tokens", key: "tokens" }, meterTokens))
          }

          meter = h(
            "div",
            { className: "dshwc__meter", key: "meter" },
            h(
              "button",
              {
                type: "button",
                className: "dshwc__check",
                ref: checkRef,
                title: translate(open ? "spendClose" : "spendOpen"),
                "aria-label": translate("spend") + ". " + translate(open ? "spendClose" : "spendOpen"),
                "aria-expanded": checked,
                "aria-controls": PANEL_ID,
                onClick: onTogglePanel
              }
            ),
            h.apply(null, ["span", { className: "dshwc__meterBody" }].concat(meterBodyChildren))
          )
        }

        // Раскрытая панель: разбор текущей задачи. Абсолютна внутри стека,
        // поэтому едет вместе с плашкой и при перетаскивании, и при смене угла.
        var panel = null
        if (open) {
          var side =
            placement === null
              ? anchor === "tr" || anchor === "tl" || anchor === HEADER_ANCHOR
                ? "down"
                : "up"
              : placement.side
          var align = placement === null ? (anchor === "bl" || anchor === "tl" ? "left" : "right") : placement.align
          var panelHandlers = {
            onScope: onScope,
            onMode: onMode,
            onClose: onClosePanel,
            onCity: onCity,
            onBalance: onBalanceToggle,
            onKinds: onKindsToggle,
            onDownload: onDownload
          }
          var panelChildren
          if (panelMode === PANEL_MODES.settings) {
            panelChildren = settingsPanel(
              translate,
              {
                cityHeader: cityHeader,
                citySecond: citySecond,
                showBalance: showBalance,
                kinds: kinds,
                // Провайдеры и валюта — из того же разбора, что и строка баланса.
                providers: balance === null ? [] : balance.providers,
                currency: balance === null ? currency : balance.currency
              },
              panelHandlers
            )
          } else if (panelMode === PANEL_MODES.report) {
            var reportData = buildReport(snapshot, { currency: currency })
            panelChildren = reportPanel(
              translate,
              {
                report:
                  reportData === null
                    ? null
                    : {
                        text: reportMarkdown(reportData, translate),
                        folderName: reportData.folderName,
                        folderKey: reportData.folderKey
                      }
              },
              panelHandlers
            )
          } else {
            panelChildren = balancePanel(balance, translate, panelHandlers, { kinds: kinds })
          }
          var panelLabel =
            panelMode === PANEL_MODES.settings
              ? "settings"
              : panelMode === PANEL_MODES.report
                ? "reportTitle"
                : "panelTitle"
          panel = h(
            "div",
            {
              className: "dshwc__panel",
              key: "panel",
              id: PANEL_ID,
              ref: panelRef,
              role: "region",
              "aria-label": translate(panelLabel),
              "data-side": side,
              "data-align": align,
              "data-mode": panelMode,
              style: placement === null ? void 0 : { maxHeight: placement.maxHeight + "px" }
            },
            panelChildren
          )
        }

        var pillProps = {
          type: "button",
          className: compact ? "dshwc__pill dshwc__pill--mini" : "dshwc__pill",
          title: compact
            ? cityName(zones[0]) + " · UTC" + offsetText(zones[0], now)
            : detailText(now, translate, zones),
          "aria-label": translate("group") + ". " + translate("drag") + ". " + translate("toggle"),
          "aria-pressed": showSeconds,
          "data-world-clock": "1",
          onPointerDown: onPointerDown,
          onPointerMove: onPointerMove,
          onPointerUp: onPointerUp,
          onPointerCancel: onPointerCancel,
          onKeyDown: onKeyDown,
          onContextMenu: onContextMenu,
          onClick: toggle
        }

        var stackProps = {
          className: "dshwc__stack",
          ref: stackRef,
          "data-anchor": anchor
        }
        if (drag !== null) {
          // Двигается весь стек: панель, если она открыта, едет вместе с плашкой.
          stackProps.style = {
            left: drag.left + "px",
            top: drag.top + "px",
            right: "auto",
            bottom: "auto",
            width: drag.width > 0 ? drag.width + "px" : "auto"
          }
        } else if (anchor === HEADER_ANCHOR && seat !== null && seat.headHeight > 0) {
          // Полоса шапки: держимся её низа и правого края свободного места.
          stackProps.style = {
            top: seat.headTop + "px",
            height: seat.headHeight + "px",
            right: Math.max(0, seat.width - seat.headRight) + "px",
            left: "auto",
            bottom: "auto",
            width: "auto"
          }
        }

        var rootProps = {
          className: "dshwc",
          ref: rootRef,
          "data-anchor": anchor,
          "data-area": seat === null ? "window" : "chat",
          "data-dragging": drag === null ? void 0 : "1"
        }
        if (seat !== null) {
          // Корень садится ровно на колонку чата; углы корня = её углы,
          // а --dshwc-top отодвигает верхние привязки под шапку.
          rootProps.style = {
            left: seat.left + "px",
            top: seat.top + "px",
            width: seat.width + "px",
            height: seat.height + "px",
            right: "auto",
            bottom: "auto",
            "--dshwc-top": topLimit(seat) + "px"
          }
        }

        var children = [h("button", pillProps, rows)]
        if (meter !== null) children.push(meter)
        children.push(panel)

        return h("div", rootProps, hints, h.apply(null, ["div", stackProps].concat(children)))
      }

      //#endregion

      //#region плагин

      var inject = ["slots"]

      function apply(ctx) {
        if (ctx === null || ctx === void 0) return
        try {
          mountInner(ctx)
        } catch (error) {
          try {
            if (ctx && ctx.logger && typeof ctx.logger.warn === "function") {
              ctx.logger.warn("dsh-world-clock: " + (error && error.message ? error.message : String(error)))
            } else if (typeof console !== "undefined" && console.warn) {
              console.warn("dsh-world-clock: не удалось запустить часы", error)
            }
          } catch (nested) {
            /* молчим: плагин не должен ронять загрузку страницы */
          }
        }
      }

      function mountInner(ctx) {
        var slots = ctx.slots
        if (!slots && typeof ctx.get === "function") slots = ctx.get("slots")
        if (!slots || typeof slots.register !== "function") return

        var locale = typeof ctx.get === "function" ? ctx.get("locale") : void 0
        var translate = makeTranslate(locale)

        if (locale && typeof locale.register === "function") {
          // Повторная регистрация того же namespace+локали бросает ошибку (HMR,
          // повторный apply) — молча оставляем уже зарегистрированный словарь.
          var registerDicts = function () {
            try {
              locale.register(NS, DICT)
            } catch (error) {
              /* словарь уже есть */
            }
          }
          if (typeof ctx.effect === "function") ctx.effect(registerDicts, "dsh-world-clock: dictionaries")
          else registerDicts()
        }

        if (typeof ctx.effect === "function") ctx.effect(installStyles, "dsh-world-clock: styles")
        else installStyles()

        var register = function () {
          return slots.register(
            {
              name: "shell.overlay",
              id: "world-clock",
              order: 100,
              inject: function () {
                // Расход читается из корневого хранилища списка сессий: строка
                // открытой сессии несёт готовое значение проекции.
                var sessions = typeof ctx.get === "function" ? ctx.get("sessions") : void 0
                return { t: translate, sessions: sessions && sessions.list ? sessions.list : sessions }
              }
            },
            WorldClock
          )
        }

        if (typeof slots.inject === "function") slots.inject("shell.overlay", register)
        else register()
      }

      //#endregion

      exports.apply = apply
      exports.inject = inject
      exports.WorldClock = WorldClock
      exports.__testing = {
        ZONES: ZONES,
        DICT: DICT,
        ANCHORS: ANCHORS,
        DEFAULT_ANCHOR: DEFAULT_ANCHOR,
        HEADER_ANCHOR: HEADER_ANCHOR,
        PANEL_MODES: PANEL_MODES,
        TOKEN_KINDS: TOKEN_KINDS,
        CITY_CATALOG: CITY_CATALOG,
        cityById: cityById,
        cityName: cityName,
        isCityId: isCityId,
        readCityPreference: readCityPreference,
        writeCityPreference: writeCityPreference,
        readBalancePreference: readBalancePreference,
        writeBalancePreference: writeBalancePreference,
        readTokenPreference: readTokenPreference,
        writeTokenPreference: writeTokenPreference,
        normalizeTokenKinds: normalizeTokenKinds,
        anyTokenKind: anyTokenKind,
        formatTokenCount: formatTokenCount,
        tokenText: tokenText,
        tokenKindsOf: tokenKindsOf,
        tokensOf: tokensOf,
        buildReport: buildReport,
        reportRows: reportRows,
        reportMarkdown: reportMarkdown,
        reportCsv: reportCsv,
        reportXlsx: reportXlsx,
        buildXlsx: buildXlsx,
        reportFileName: reportFileName,
        downloadFile: downloadFile,
        balancePanel: balancePanel,
        settingsPanel: settingsPanel,
        reportPanel: reportPanel,
        PANEL_ID: PANEL_ID,
        timeText: timeText,
        offsetText: offsetText,
        tickDelay: tickDelay,
        detailText: detailText,
        makeTranslate: makeTranslate,
        isAnchor: isAnchor,
        nearestAnchor: nearestAnchor,
        shiftAnchor: shiftAnchor,
        clampValue: clampValue,
        readAnchorPreference: readAnchorPreference,
        writeAnchorPreference: writeAnchorPreference,
        findLayer: findLayer,
        findColumn: findColumn,
        headerGuard: headerGuard,
        headerElement: headerElement,
        headerSlot: headerSlot,
        topLimit: topLimit,
        measureSeat: measureSeat,
        sameSeat: sameSeat,
        areaSize: areaSize,
        areaOrigin: areaOrigin,
        formatMoney: formatMoney,
        formatMoneyParts: formatMoneyParts,
        formatTaskTime: formatTaskTime,
        formatRate: formatRate,
        providerLabel: providerLabel,
        currentRowOf: currentRowOf,
        spendOfStore: spendOfStore,
        collectBalance: collectBalance,
        rowsOf: rowsOf,
        buildGraph: buildGraph,
        rootOf: rootOf,
        folderKeyOf: folderKeyOf,
        projectionOf: projectionOf,
        readCurrencyPreference: readCurrencyPreference,
        writeCurrencyPreference: writeCurrencyPreference,
        readScopePreference: readScopePreference,
        writeScopePreference: writeScopePreference,
        spendTooltip: spendTooltip,
        panelPlacement: panelPlacement,
        SUBAGENT_ROWS_VISIBLE: SUBAGENT_ROWS_VISIBLE,
        SUBAGENT_ROW_PX: SUBAGENT_ROW_PX,
        CSS: CSS
      }

      return module.exports
    }
  })
})()
