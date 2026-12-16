/**
 * Живая проверка внешнего вида: собирает настоящий компонент часов в HTML
 * страницу (с мини-React на месте react) и снимает скриншоты в темах через
 * headless Chrome — без DSH и без установки зависимостей.
 *
 * Запуск:  node test/render-preview.mjs [каталог-вывода]
 * Chrome ищется в стандартных местах; путь можно задать переменной CHROME_PATH.
 *
 * Макет повторяет раскладку оболочки: кадр с колонками (боковая панель, чат,
 * правая панель) и слой `shell.overlay` внутри кадра. Компонент находит
 * центральную колонку по `grid-area: 1/2` и садится ровно по ней — поэтому
 * скриншоты заодно проверяют измерение.
 *
 * Что видно на снимках:
 *   • плашка стоит в правом нижнем углу колонки чата, левее правой панели;
 *   • две строки — Москва и Пекин — с подписью, временем и смещением;
 *   • читаемость на светлой и тёмной теме;
 *   • все четыре привязки и перетаскивание с подсветкой ближайшего угла;
 *   • раскрытая панель расхода над строкой под плашкой.
 */

import { execFileSync } from "node:child_process"
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { dirname, join, resolve } from "node:path"
import { fileURLToPath } from "node:url"

const here = dirname(fileURLToPath(import.meta.url))
const root = resolve(here, "..")
const outDir = resolve(process.argv[2] ?? join(root, "out"))
const clientSource = readFileSync(join(root, "lib", "client.js"), "utf8")

mkdirSync(outDir, { recursive: true })

/** Раскладка и токены оболочки: страница не должна дублировать CSS плагина. */
const frameCss = `
  :root {
    --dsw-alias-bg-base: #ffffff;
    --dsw-alias-bg-overlay: #ffffff;
    --dsw-alias-border-l2: rgb(0 0 0 / 12%);
    --dsw-alias-border-l3: rgb(0 0 0 / 22%);
    --dsw-alias-label-primary: #0f1115;
    --dsw-alias-label-secondary: #61666b;
    --dsw-alias-label-tertiary: #81858c;
    --dsw-alias-brand-primary: #4d6bfe;
    --dsw-alias-font-ui: "Segoe UI", system-ui, sans-serif;
    --dsw-specific-sidebar-fill: #f6f7f9;
  }
  html[data-theme="dark"] {
    --dsw-alias-bg-base: #14161a;
    --dsw-alias-bg-overlay: #1e2126;
    --dsw-alias-border-l2: rgb(255 255 255 / 14%);
    --dsw-alias-border-l3: rgb(255 255 255 / 26%);
    --dsw-alias-label-primary: #f4f5f7;
    --dsw-alias-label-secondary: #b9bfc7;
    --dsw-alias-label-tertiary: #8b9199;
    --dsw-specific-sidebar-fill: #101216;
  }
  * { box-sizing: border-box; }
  html, body { height: 100%; margin: 0; }
  body {
    background: var(--dsw-alias-bg-base);
    color: var(--dsw-alias-label-primary);
    font: 13px/1.5 var(--dsw-alias-font-ui);
  }
  /* Кадр оболочки: три колонки, как в ui-layout. */
  .frame {
    position: absolute; inset: 0;
    display: grid;
    grid-template-columns: 280px minmax(0, 1fr) 300px;
    grid-template-rows: minmax(0, 1fr);
    overflow: hidden;
  }
  .sidebar { grid-area: 1 / 1; background: var(--dsw-specific-sidebar-fill); border-right: .5px solid var(--dsw-alias-border-l2); padding: 18px 14px; }
  .brand { font-weight: 600; letter-spacing: .06em; font-size: 12px; opacity: .75; }
  .nav { margin-top: 22px; display: grid; gap: 10px; }
  .nav span { height: 12px; border-radius: 6px; background: var(--dsw-alias-label-tertiary); opacity: .18; }
  .nav span:nth-child(1) { width: 78%; } .nav span:nth-child(2) { width: 64%; } .nav span:nth-child(3) { width: 71%; }
  .center { grid-area: 1 / 2; display: flex; flex-direction: column; min-width: 0; }
  /* Шапка колонки чата: заголовок сессии, режим и счётчик фоновых задач.
     Верхние привязки плашки должны начинаться под ней, а не на ней. */
  .convHeader {
    flex: none;
    display: grid;
    grid-template-columns: auto minmax(0, 1fr);
    grid-template-rows: auto auto;
    align-items: center;
    column-gap: 10px;
    min-height: 76px;
    padding: 10px 28px 0 20px;
    border-bottom: .5px solid var(--dsw-alias-border-l3);
  }
  .headerLeading { grid-area: 1 / 1; display: flex; align-items: center; }
  .headerMark { font-size: 13px; opacity: .5; }
  .titleRow { grid-area: 1 / 2; display: flex; align-items: center; gap: 14px; min-width: 0; }
  .chatTitle { font-size: 15px; font-weight: 600; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .metaChip { color: var(--dsw-alias-label-secondary); font-size: 12px; white-space: nowrap; }
  /* Правый кластер шапки: индикатор контекста, язык, режим, «⋯» — те самые
     чужие контролы, до которых часы не должны доставать. */
  .headerTools { margin-left: auto; display: flex; align-items: center; gap: 8px; }
  .headerTool { font-size: 11px; color: var(--dsw-alias-label-secondary); border: 1px solid var(--dsw-alias-border-l2); border-radius: 6px; padding: 1px 6px; }
  .headerTool--plain { border: 0; }
  .tabs { grid-column: 1 / -1; display: flex; gap: 16px; padding-top: 8px; font-size: 13px; }
  .tab { color: var(--dsw-alias-label-tertiary); padding-bottom: 6px; }
  .tab--on { color: var(--dsw-alias-label-primary); box-shadow: inset 0 -2px 0 var(--dsw-alias-brand-primary); }
  .right { grid-area: 1 / 3; border-left: .5px solid var(--dsw-alias-border-l2); padding: 18px 14px; }
  .chat { flex: 1; padding: 28px 40px; display: grid; align-content: start; gap: 14px; }
  .bubble { height: 14px; border-radius: 7px; background: var(--dsw-alias-label-tertiary); opacity: .14; }
  .bubble.w1 { width: 46%; } .bubble.w2 { width: 62%; } .bubble.w3 { width: 38%; } .bubble.w4 { width: 55%; }
  .composer {
    margin: 0 40px 28px; height: 96px; border-radius: 16px;
    border: 1px solid var(--dsw-alias-border-l2);
    background: color-mix(in srgb, var(--dsw-alias-bg-base) 92%, var(--dsw-alias-label-primary) 8%);
  }
  /* Слой shell.overlay: покрывает кадр, сквозь него кликает всё, кроме плашки. */
  .overlayLayer { position: absolute; inset: 0; z-index: 20; pointer-events: none; }
`

/** Мини-React: createElement + хуки (с состоянием, ref и очисткой эффектов) и рендер в DOM. */
const miniReact = `
  (function () {
    var runtime = { current: null, hookIndex: 0 }
    function createElement(type, props) {
      var children = Array.prototype.slice.call(arguments, 2)
      var flat = []
      for (var i = 0; i < children.length; i++) {
        var child = children[i]
        if (Array.isArray(child)) flat = flat.concat(child)
        else if (child !== null && child !== undefined && child !== false) flat.push(child)
      }
      return { type: type, props: props || {}, children: flat }
    }
    function hooks() {
      if (!runtime.current) throw new Error("хук вне рендера")
      return runtime.current
    }
    function useState(initial) {
      var instance = hooks()
      var index = runtime.hookIndex++
      if (!(index in instance.state)) instance.state[index] = typeof initial === "function" ? initial() : initial
      return [instance.state[index], function (next) {
        var value = typeof next === "function" ? next(instance.state[index]) : next
        // Как React: то же значение не повод перерисовываться (иначе эффекты,
        // которые пишут измерение обратно в состояние, зациклятся).
        if (Object.is(value, instance.state[index])) return
        instance.state[index] = value
        instance.render()
      }]
    }
    function useEffect(fn) {
      var instance = hooks()
      instance.effects.push({ fn: fn })
    }
    function useRef(initial) {
      var instance = hooks()
      var index = runtime.hookIndex++
      if (!(index in instance.state)) instance.state[index] = { current: initial }
      return instance.state[index]
    }
    function useCallback(fn) { return fn }
    window.React = {
      createElement: createElement,
      useState: useState,
      useEffect: useEffect,
      useLayoutEffect: useEffect,
      useCallback: useCallback,
      useRef: useRef,
      Fragment: "fragment"
    }

    function applyStyle(node, style) {
      for (var key in style) {
        // Свои свойства (--dshwc-top) ставятся только через setProperty: React так и делает.
        if (key.indexOf("--") === 0) node.style.setProperty(key, style[key])
        else node.style[key] = style[key]
      }
    }
    function create(node) {
      if (node === null || node === undefined || node === false) return null
      if (typeof node === "string" || typeof node === "number") return document.createTextNode(String(node))
      if (node.type === "fragment") { var frag = document.createDocumentFragment(); (node.children || []).forEach(function (c) { var el = create(c); if (el) frag.appendChild(el) }); return frag }
      var el = document.createElement(node.type)
      var props = node.props || {}
      var deferredValue = null
      for (var key in props) {
        if (key === "children" || key === "key") continue
        if (key === "ref") { if (props[key] && typeof props[key] === "object") props[key].current = el; continue }
        if (key === "style") { applyStyle(el, props[key]); continue }
        if (key === "className") { el.setAttribute("class", props[key]); continue }
        if (key === "onClick") { el.addEventListener("click", props[key]); continue }
        if (key === "onChange") { el.addEventListener("change", props[key]); continue }
        if (key === "onContextMenu") { el.addEventListener("contextmenu", props[key]); continue }
        // У select значение ставится только после появления option.
        if (key === "value") { deferredValue = props[key]; continue }
        if (key === "checked") { if (props[key]) el.setAttribute("checked", "checked"); continue }
        if (key === "onPointerDown") { el.addEventListener("pointerdown", props[key]); continue }
        if (key === "onPointerMove") { el.addEventListener("pointermove", props[key]); continue }
        if (key === "onPointerUp") { el.addEventListener("pointerup", props[key]); continue }
        if (key === "onPointerCancel") { el.addEventListener("pointercancel", props[key]); continue }
        if (key === "onKeyDown") { el.addEventListener("keydown", props[key]); continue }
        if (props[key] === false || props[key] === null || props[key] === undefined) continue
        el.setAttribute(key, String(props[key]))
      }
      ;(node.children || []).forEach(function (child) {
        var built = create(child)
        if (built) el.appendChild(built)
      })
      if (deferredValue !== null && deferredValue !== undefined) el.value = String(deferredValue)
      return el
    }

    window.miniRender = function (component, props, container, onMount) {
      var instance = { state: {}, effects: [], disposers: [], render: null }
      instance.render = function () {
        var previous = instance.disposers
        instance.disposers = []
        runtime.current = instance
        runtime.hookIndex = 0
        instance.effects = []
        var tree = component(props)
        container.replaceChildren()
        var built = create(tree)
        if (built) container.appendChild(built)
        previous.forEach(function (dispose) { if (typeof dispose === "function") dispose() })
        instance.effects.forEach(function (effect) {
          var dispose = effect.fn()
          if (typeof dispose === "function") instance.disposers.push(dispose)
        })
        if (onMount) { onMount(container); onMount = null }
      }
      instance.render()
      return instance
    }
  })()
`

const bundleScript = `
  window.__ModuleLoader__ = { load: function (registration) { window.__registration = registration } }
`

/** Подписи для превью: те же ключи, что у компонента. */
const labelsScript = `
  window.__labels = {
    moscow: "Москва",
    beijing: "Пекин",
    group: "Время по Москве и Пекину",
    toggle: "Показать или скрыть секунды",
    drag: "Перетащите в шапку чата или в другой угол колонки",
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
    tokenInput: "вход без кеша",
    tokenCache: "вход с кешем",
    tokenOutput: "вывод",
    tokenInShort: "вх",
    tokenCacheShort: "кеш",
    tokenOutShort: "вых",
    tokensHint: "Выбранные виды показываются по задаче, папке и субагентам",
    reportOpen: "Отчёт по затратам",
    reportTitle: "Отчёт по затратам",
    reportScope: "Папка",
    reportEmpty: "Нет данных для отчёта",
    reportDownloadMd: "Скачать .md",
    reportDownloadCsv: "Скачать .csv",
    reportDownloadXlsx: "Скачать .xlsx",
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
  }
  window.__t = function (key) { return window.__labels[key] || key }
`

/**
 * Поддельное хранилище списка сессий: открытая задача и четыре субагента —
 * так в панели видно общий итог, список с прокруткой и стоимость каждого.
 */
const storeScript = `
  window.__spend = {
    sessionId: "session-1",
    waiting: false,
    costByCurrency: { CNY: 1.26 },
    displayCostByCurrency: { USD: 0.18, CNY: 1.26 },
    tokens: { uncachedInput: 12000, cacheRead: 8000, cacheWrite: 1200, output: 4200 },
    providers: [
      { id: "deepseek-account", costByCurrency: { CNY: 1.26 },
        displayCostByCurrency: { USD: 0.18, CNY: 1.26 },
        tokens: { uncachedInput: 12000, cacheRead: 8000, cacheWrite: 1200, output: 4200 } }
    ],
    models: ["deepseek-flash"],
    unpriced: [],
    unconverted: [],
    at: Date.now() - 4 * 60 * 1000,
    prices: "2026-10-10",
    cnyPerUsd: 7
  }
  window.__subagentNames = ["Сборка профиля", "Проверка тестов", "Сверка прайса", "Поиск причины"]
  window.__makeStore = function (spend) {
    var value = spend === undefined ? window.__spend : spend
    var row = {
      id: "session-1",
      title: "Установка плагина в DSH",
      cwd: "D:\\\\Разработка\\\\Work_Design\\\\dsh-world-clock",
      retainedBy: { mainView: 1 },
      activityAt: Date.now(),
      projectionValues: value === null ? {} : { worldClockSpend: value }
    }
    var byId = { "session-1": row }
    var ids = ["session-1"]
    for (var index = 0; index < window.__subagentNames.length; index++) {
      var id = "sub-" + index
      ids.push(id)
      byId[id] = {
        id: id,
        title: window.__subagentNames[index],
        parentId: "session-1",
        origin: "subagent",
        retainedBy: { mainView: 0 },
        activityAt: Date.now() - index * 60000,
        projectionValues: {
          worldClockSpend: {
            sessionId: id,
            waiting: false,
            costByCurrency: { CNY: (0.42 - index * 0.08) * 7 },
            displayCostByCurrency: { USD: 0.42 - index * 0.08, CNY: (0.42 - index * 0.08) * 7 },
            tokens: { uncachedInput: 3200 - index * 400, cacheRead: 1800, cacheWrite: 0, output: 900 - index * 120 },
            providers: [{ id: "deepseek-account", costByCurrency: { CNY: (0.42 - index * 0.08) * 7 },
              displayCostByCurrency: { USD: 0.42 - index * 0.08, CNY: (0.42 - index * 0.08) * 7 },
              tokens: { uncachedInput: 3200 - index * 400, cacheRead: 1800, cacheWrite: 0, output: 900 - index * 120 } }],
            models: ["deepseek-flash"], unpriced: [], unconverted: [],
            at: Date.now() - index * 60000, prices: "2026-10-10", cnyPerUsd: 7
          }
        }
      }
    }
    return {
      getSnapshot: function () { return { phase: "ready", ids: ids, byId: byId } },
      subscribe: function () { return function () {} }
    }
  }
`

/**
 * Отчёт о геометрии в title страницы: где корень, где колонка чата, где стек
 * (плашка + строка расхода) и где сама плашка. Его читает проверка ниже —
 * так скриншот подтверждается числами.
 */
function reportScript(ids) {
  return `
  ;${JSON.stringify(ids)}.forEach(function (id) {
    var layer = document.getElementById(id)
    if (!layer) return
    var root = layer.querySelector(".dshwc")
    var stack = layer.querySelector(".dshwc__stack")
    var pill = layer.querySelector(".dshwc__pill")
    var meter = layer.querySelector(".dshwc__meter")
    var panel = layer.querySelector(".dshwc__panel")
    var chat = layer.parentElement.querySelector(".center")
    var header = layer.parentElement.querySelector(".center > header")
    var tools = layer.parentElement.querySelector(".headerTools")
    if (!root || !stack || !pill || !chat) return
    var box = function (element) {
      var rect = element.getBoundingClientRect()
      return {
        left: Math.round(rect.left),
        top: Math.round(rect.top),
        width: Math.round(rect.width),
        height: Math.round(rect.height)
      }
    }
    window.__report[id] = {
      area: root.getAttribute("data-area"),
      anchor: root.getAttribute("data-anchor"),
      mode: panel ? panel.getAttribute("data-mode") : null,
      root: box(root),
      chat: box(chat),
      header: header ? box(header) : null,
      tools: tools ? box(tools) : null,
      stack: box(stack),
      pill: box(pill),
      meter: meter ? box(meter) : null,
      panel: panel ? box(panel) : null
    }
  })
  document.title = "report " + JSON.stringify(window.__report)
  `
}

/** Кадр оболочки: боковая панель, колонка чата, правая панель и слой overlay. */
function frameMarkup(layerId, options = {}) {
  const right = options.right === false ? "" : '<div class="right"><div class="brand" style="opacity:.45">ПАНЕЛЬ</div></div>'
  return `<div class="sidebar">
    <div class="brand">HARNESS</div>
    <div class="nav"><span></span><span></span><span></span></div>
  </div>
  <div class="center">
    <header class="convHeader">
      <div class="headerLeading"><span class="headerMark">◧</span></div>
      <div class="titleRow">
        <span class="chatTitle">Установка плагина в DSH</span>
        <span class="metaChip">Обычный режим</span>
        <span class="metaChip">1 фоновая задача</span>
        <span class="headerTools">
          <span class="headerTool">6:3~5%</span>
          <span class="headerTool headerTool--plain">RU</span>
          <span class="headerTool headerTool--plain">MD</span>
          <span class="headerTool headerTool--plain">⋯</span>
          <span class="headerTool headerTool--plain">▣</span>
        </span>
      </div>
      <div class="tabs"><span class="tab tab--on">Чат</span><span class="tab">Трассировка</span></div>
    </header>
    <div class="chat">
      <div class="bubble w2"></div><div class="bubble w1"></div>
      <div class="bubble w3"></div><div class="bubble w4"></div>
    </div>
    <div class="composer"></div>
  </div>
  ${right}
  <div class="overlayLayer" data-shell-overlay id="${layerId}"></div>`
}

function page(theme) {
  return `<!doctype html>
<html lang="ru" data-theme="${theme}">
<head>
<meta charset="utf-8">
<title>dsh-world-clock — ${theme}</title>
<style>${frameCss}</style>
<script>${bundleScript}</script>
<script>${clientSource}</script>
<script>${miniReact}</script>
<script>${labelsScript}</script>
<script>${storeScript}</script>
</head>
<body>
<div class="frame">
  ${frameMarkup("overlay")}
</div>
<script>
  window.__report = {}
  var registration = window.__registration
  var api = registration.factory(function (spec) {
    if (spec === "react") return window.React
    throw new Error("неожиданный модуль " + spec)
  })
  window.__clockExports = api
  var registered = null
  var store = window.__makeStore()
  api.apply({
    slots: {
      inject: function (name, factory) { factory() },
      register: function (options, component) { registered = { options: options, component: component }; return function () {} }
    },
    effect: function (factory) { return factory() },
    get: function (name) { return name === "sessions" ? { list: store } : undefined }
  })
  window.__clockComponent = registered.component
  var overlay = document.getElementById("overlay")
  window.__clockInstance = window.miniRender(registered.component, { t: window.__t, sessions: store }, overlay)
  ${reportScript(["overlay"])}
  window.__ready = true
</script>
</body>
</html>`
}

const chromeCandidates = [
  process.env.CHROME_PATH,
  "C:/Program Files/Google/Chrome/Application/chrome.exe",
  "C:/Program Files (x86)/Google/Chrome/Application/chrome.exe",
  "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",
  "C:/Program Files/Microsoft/Edge/Application/msedge.exe"
].filter(Boolean)

const chrome = chromeCandidates.find((candidate) => existsSync(candidate))

/** Снимает страницу headless Chrome'ом; молча пропускает, если Chrome недоступен. */
function shot(htmlPath, pngPath, size, label) {
  if (!chrome) return false
  try {
    execFileSync(chrome, [
      "--headless=new",
      "--disable-gpu",
      "--no-sandbox",
      "--no-first-run",
      "--disable-crash-reporter",
      `--user-data-dir=${join(outDir, "chrome-profile")}`,
      "--force-device-scale-factor=2",
      `--window-size=${size}`,
      "--virtual-time-budget=2500",
      `--screenshot=${pngPath}`,
      `file:///${htmlPath.replace(/\\/g, "/")}`
    ], { stdio: "ignore", timeout: 45000 })
    return true
  } catch (error) {
    console.log(`Chrome не смог снять ${label}: ${error && error.message ? error.message.split("\n")[0] : error}`)
    return false
  }
}

const shots = []

for (const theme of ["light", "dark"]) {
  const htmlPath = join(outDir, `preview-${theme}.html`)
  const pngPath = join(outDir, `preview-${theme}.png`)
  writeFileSync(htmlPath, page(theme), "utf8")
  if (shot(htmlPath, pngPath, "1440,900", theme)) shots.push(pngPath)
}

console.log(`страницы: ${join(outDir, "preview-light.html")}`)
if (shots.length > 0) console.log(`скриншоты: ${shots.join(", ")}`)

//#region страница привязок

/** Одна демо-ячейка: мини-кадр с колонкой чата и своей плашкой. */
function cell(anchor, caption) {
  return `
      <figure class="cell">
        <div class="frame mini">
          ${frameMarkup(`layer-${anchor}`, { right: false })}
        </div>
        <figcaption class="cap">${caption}</figcaption>
      </figure>`
}

function cornersPage() {
  return `<!doctype html>
<html lang="ru">
<head>
<meta charset="utf-8">
<title>dsh-world-clock — привязка к колонке чата</title>
<style>${frameCss}
  body { height: auto; min-height: 100%; }
  .wrap { max-width: 1180px; margin: 0 auto; padding: 20px 0 28px; }
  h1 { font-size: 17px; margin: 0 0 4px; font-weight: 650; letter-spacing: -.01em; }
  .sub { color: var(--dsw-alias-label-secondary); font-size: 12.5px; margin: 0 0 16px; }
  .demo {
    position: relative; inset: auto; height: 300px; border: 1px solid var(--dsw-alias-border-l2);
    border-radius: 12px; overflow: hidden; background: var(--dsw-alias-bg-base);
    grid-template-columns: 210px minmax(0, 1fr) 230px;
  }
  .demo .sidebar { padding: 14px 11px; }
  .demo .convHeader { min-height: 52px; padding: 8px 22px 0 14px; }
  .demo .chat { padding: 18px 22px; gap: 10px; }
  .demo .composer { margin: 0 22px 16px; height: 62px; }
  .demo .right { padding: 14px 11px; }
  .dragDemo { position: relative; inset: auto; height: 220px; margin-top: 14px; grid-template-columns: 170px minmax(0, 1fr); }
  .dragDemo .convHeader { min-height: 38px; padding: 8px 16px 0 12px; }
  .dragDemo .tabs { display: none; }
  .dragDemo .chat { padding: 14px 16px; gap: 9px; }
  .dragDemo .composer { margin: 0 16px 12px; height: 52px; }
  .grid2 { display: grid; grid-template-columns: 1fr 1fr; gap: 14px; margin-top: 14px; }
  .mini { position: relative; inset: auto; height: 150px; grid-template-columns: 84px minmax(0, 1fr); border-radius: 10px; }
  .mini .sidebar { padding: 12px 8px; }
  .mini .convHeader { min-height: 28px; padding: 5px 10px 0 8px; column-gap: 6px; }
  .mini .tabs, .mini .metaChip { display: none; }
  .mini .chatTitle { font-size: 9.5px; }
  .mini .headerMark { font-size: 9px; }
  .mini .chat { padding: 12px 12px; gap: 8px; }
  .mini .bubble { height: 9px; }
  .mini .composer { margin: 0 12px 10px; height: 40px; border-radius: 12px; }
  .cell { margin: 0; }
  .cap { font-size: 11.5px; color: var(--dsw-alias-label-secondary); margin: 7px 2px 0; }
  .cap b { color: var(--dsw-alias-label-primary); font-weight: 600; }
  .hintline { margin-top: 14px; font-size: 11.5px; color: var(--dsw-alias-label-tertiary); }
</style>
<script>${bundleScript}</script>
<script>${clientSource}</script>
<script>${miniReact}</script>
<script>${labelsScript}</script>
<script>${storeScript}</script>
</head>
<body>
<div class="wrap">
  <h1>dsh-world-clock — привязка к углам колонки чата</h1>
  <p class="sub">Колонка чата измеряется по DOM (центральная колонка кадра, <code>grid-area: 1/2</code>), и плашка живёт в её углах: боковая панель и правая панель её больше не сдвигают. Верхние углы отсчитываются от низа шапки колонки, поэтому плашка не накрывает заголовок сессии и режим. Под плашкой — баланс текущей задачи: кнопка ▶, сумма в долларах, кликабельный знак валюты и подпись «чат/папка». Ниже — рабочее окно, перетаскивание и все четыре привязки, нарисованные настоящим компонентом плагина.</p>
  <div class="frame demo">
    ${frameMarkup("layer-demo")}
  </div>
  <div class="frame dragDemo">
    ${frameMarkup("layer-drag", { right: false })}
  </div>
  <div class="grid2">
    ${cell("br", "<b>br</b> — правый нижний, по умолчанию")}
    ${cell("bl", "<b>bl</b> — левый нижний")}
    ${cell("tr", "<b>tr</b> — правый верхний, под шапкой")}
    ${cell("tl", "<b>tl</b> — левый верхний, под шапкой")}
    <figure class="cell" style="grid-column: 1 / -1">
      <div class="frame mini" style="height: 440px">
        ${frameMarkup("layer-panel", { right: false })}
      </div>
      <figcaption class="cap"><b>▶</b> — раскрытая панель разбора: общий итог, вкладки «Чат | Папка» и список субагентов с прокруткой</figcaption>
    </figure>
  </div>
  <p class="hintline">Верхние привязки отсчитываются от низа шапки колонки: плашка больше не накрывает заголовок сессии, режим и счётчик фоновых задач. Перетаскивание ограничено колонкой чата: пунктирные метки стоят в её углах, ближайшая подсвечивается, а выше шапки плашку не отпустить. Стрелки на сфокусированной плашке переставляют её по одной оси. Кнопка ▶ раскрывает панель баланса: итог, «Чат/Папка», субагенты с прокруткой.</p>
</div>
<script>
  (function () {
    window.__report = {}
    var api = window.__registration.factory(function (spec) {
      if (spec === "react") return window.React
      throw new Error("неожиданный модуль " + spec)
    })
    function mount(layerId, props) {
      var options = props || {}
      var component = null
      var store = options.store || window.__makeStore()
      api.apply({
        slots: {
          inject: function (name, factory) { factory() },
          register: function (opts, fn) { component = fn; return function () {} }
        },
        effect: function (factory) { return factory() },
        get: function (name) { return name === "sessions" ? { list: store } : undefined }
      })
      return window.miniRender(component, { t: window.__t, sessions: store, anchor: options.anchor }, document.getElementById(layerId))
    }
    mount("layer-demo")
    mount("layer-br", { anchor: "br" })
    mount("layer-bl", { anchor: "bl" })
    mount("layer-tr", { anchor: "tr" })
    mount("layer-tl", { anchor: "tl" })

    // Раскрытая панель: клик по ▶ открывает разбор над строкой расхода.
    // Клик отложен на кадр: сразу после mount компонент ещё раскладывается,
    // а отчёт обязан увидеть уже открытую панель.
    mount("layer-panel", { anchor: "br" })
    function report() {
      ${reportScript(["layer-demo", "layer-br", "layer-bl", "layer-tr", "layer-tl", "layer-panel"])}
    }
    var panelLayer = document.getElementById("layer-panel")
    var panelCheck = panelLayer && panelLayer.querySelector(".dshwc__check")
    if (panelCheck) {
      setTimeout(function () {
        panelCheck.click()
        setTimeout(report, 0)
      }, 0)
    } else {
      report()
    }

    // Перетаскивание: тянем плашку к левому верхнему углу колонки чата.
    var layer = document.getElementById("layer-drag")
    mount("layer-drag", { anchor: "br" })
    var pill = layer.querySelector(".dshwc__pill")
    var chat = layer.parentElement.querySelector(".center")
    if (pill && chat) {
      var rect = pill.getBoundingClientRect()
      var chatRect = chat.getBoundingClientRect()
      var grab = 18
      var targetX = chatRect.left + 30
      var targetY = chatRect.top + 26
      function fire(type, x, y) {
        pill.dispatchEvent(new PointerEvent(type, {
          pointerId: 1,
          pointerType: "mouse",
          button: 0,
          buttons: 1,
          clientX: x,
          clientY: y,
          bubbles: true,
          cancelable: true
        }))
      }
      fire("pointerdown", rect.left + grab, rect.top + grab)
      fire("pointermove", targetX + grab, targetY + grab)
      window.__dragReady = true
    }
  })()
</script>
</body>
</html>`
}

const cornersPath = join(outDir, "preview-corners.html")
writeFileSync(cornersPath, cornersPage(), "utf8")
if (shot(cornersPath, join(outDir, "preview-corners.png"), "1260,1660", "привязки")) {
  console.log(`скриншот привязок: ${join(outDir, "preview-corners.png")}`)
}

//#endregion

//#region страница шапки, настроек и отчёта

/** Ячейка с мини-кадром и своей настройкой хранилища. */
function headerCell(id, caption, height) {
  return `
      <figure class="cell">
        <div class="frame mini headerDemo" style="height:${height ?? 260}px">
          ${frameMarkup(id, { right: false })}
        </div>
        <figcaption class="cap">${caption}</figcaption>
      </figure>`
}

function headerPage() {
  return `<!doctype html>
<html lang="ru">
<head>
<meta charset="utf-8">
<title>dsh-world-clock — шапка чата, настройки и отчёт</title>
<style>${frameCss}
  body { height: auto; min-height: 100%; }
  .wrap { max-width: 1120px; margin: 0 auto; padding: 20px 0 28px; }
  h1 { font-size: 17px; margin: 0 0 4px; font-weight: 650; letter-spacing: -.01em; }
  .sub { color: var(--dsw-alias-label-secondary); font-size: 12.5px; margin: 0 0 16px; }
  .grid2 { display: grid; grid-template-columns: 1fr; gap: 14px; margin-top: 14px; }
  .mini { position: relative; inset: auto; grid-template-columns: 84px minmax(0, 1fr); border-radius: 10px; }
  .mini .sidebar { padding: 12px 8px; }
  .mini .tabs, .mini .metaChip { display: none; }
  .mini .chat { padding: 12px; gap: 8px; }
  .mini .bubble { height: 9px; }
  .mini .composer { margin: 0 12px 10px; height: 40px; border-radius: 12px; }
  .headerDemo .convHeader { min-height: 44px; padding: 8px 14px 0 12px; column-gap: 8px; }
  .headerDemo .chatTitle { font-size: 11px; }
  .headerDemo .headerTool { font-size: 9.5px; padding: 0 4px; }
  .cap { font-size: 11.5px; color: var(--dsw-alias-label-secondary); margin: 7px 2px 0; }
  .cap b { color: var(--dsw-alias-label-primary); font-weight: 600; }
  .hintline { margin-top: 14px; font-size: 11.5px; color: var(--dsw-alias-label-tertiary); }
</style>
<script>${bundleScript}</script>
<script>${clientSource}</script>
<script>${miniReact}</script>
<script>${labelsScript}</script>
<script>${storeScript}</script>
</head>
<body>
<div class="wrap">
  <h1>dsh-world-clock — часы в шапке чата</h1>
  <p class="sub">Плашку можно перетащить в свободную полосу шапки: там она становится одной строкой — город, время и, по галочке, баланс задачи. Правый край берётся по левому краю чужих контролов справа (индикатор контекста, язык, режим, «⋯»), поэтому часы не накрывают их. Правый клик по часам открывает настройки: города, галочка баланса и виды токенов. Оттуда же — отчёт по затратам папки.</p>
  <div class="grid2">
    ${headerCell("layer-head-1", "<b>Шапка</b> — часы и баланс задачи, токены включены")}
    ${headerCell("layer-head-2", "<b>Шапка без баланса</b> — только часы, галочка снята")}
    ${headerCell("layer-head-3", "<b>Настройки</b> — города, галочка баланса, виды токенов и вход в отчёт", 420)}
    ${headerCell("layer-head-4", "<b>Отчёт</b> — по задачам, субагентам и провайдерам, с выгрузкой md/csv/xlsx", 460)}
  </div>
  <p class="hintline">Отчёт считается по тем же строкам списка сессий: каждая строка — пара «сессия + провайдер», поэтому смена провайдера внутри задачи не теряет деньги. Токены идут четырьмя колонками: вход без кеша, чтение кеша, запись кеша, вывод. Кнопки выгрузки собирают файл в браузере — .md, .csv с BOM и .xlsx без внешних библиотек.</p>
</div>
<script>
  (function () {
    window.__report = {}
    var api = window.__registration.factory(function (spec) {
      if (spec === "react") return window.React
      throw new Error("неожиданный модуль " + spec)
    })
    var storage = window.localStorage

    function mount(layerId, preset) {
      storage.clear()
      Object.keys(preset || {}).forEach(function (key) { storage.setItem(key, preset[key]) })
      var component = null
      var store = window.__makeStore()
      api.apply({
        slots: {
          inject: function (name, factory) { factory() },
          register: function (opts, fn) { component = fn; return function () {} }
        },
        effect: function (factory) { return factory() },
        get: function (name) { return name === "sessions" ? { list: store } : undefined }
      })
      return window.miniRender(component, { t: window.__t, sessions: store, anchor: "header" }, document.getElementById(layerId))
    }

    var on = JSON.stringify({ input: true, cache: true, output: true })
    var few = JSON.stringify({ input: true, cache: false, output: true })

    mount("layer-head-1", { "dsh-world-clock:balance": "1", "dsh-world-clock:tokens": on })
    mount("layer-head-2", { "dsh-world-clock:balance": "0", "dsh-world-clock:tokens": on })
    mount("layer-head-3", { "dsh-world-clock:balance": "1", "dsh-world-clock:tokens": few })
    mount("layer-head-4", { "dsh-world-clock:balance": "1", "dsh-world-clock:tokens": few })

    function clickIn(layerId, selector) {
      var layer = document.getElementById(layerId)
      var node = layer && layer.querySelector(selector)
      if (node) node.click()
      return node !== null
    }
    function clickByLabel(layerId, label) {
      var layer = document.getElementById(layerId)
      if (!layer) return false
      var buttons = layer.querySelectorAll("button")
      for (var index = 0; index < buttons.length; index++) {
        if (buttons[index].textContent.indexOf(label) !== -1) {
          buttons[index].click()
          return true
        }
      }
      return false
    }

    /** Режим раскрытой панели: по нему проверяется, что ▶ показывает баланс. */
    function panelMode(layerId) {
      var layer = document.getElementById(layerId)
      var panel = layer && layer.querySelector(".dshwc__panel")
      return panel ? panel.getAttribute("data-mode") : null
    }

    setTimeout(function () {
      clickIn("layer-head-3", ".dshwc__check")
      window.__modes = { afterCheck: panelMode("layer-head-3") }
      setTimeout(function () { clickIn("layer-head-3", ".dshwc__iconBtn") }, 20)
      setTimeout(function () {
        clickIn("layer-head-4", ".dshwc__check")
        window.__modes.reportCheck = panelMode("layer-head-4")
        setTimeout(function () {
          clickIn("layer-head-4", ".dshwc__iconBtn")
          setTimeout(function () { clickByLabel("layer-head-4", "Отчёт по затратам") }, 20)
        }, 20)
      }, 20)
      setTimeout(function () {
        ${reportScript(["layer-head-1", "layer-head-2", "layer-head-3", "layer-head-4"])}
        document.title = "modes " + JSON.stringify(window.__modes) + " " + document.title
        window.__ready = true
      }, 60)
    }, 0)
  })()
</script>
</body>
</html>`
}

const headerPath = join(outDir, "preview-header.html")
writeFileSync(headerPath, headerPage(), "utf8")
if (shot(headerPath, join(outDir, "preview-header.png"), "1180,1400", "шапка")) {
  console.log(`скриншот шапки: ${join(outDir, "preview-header.png")}`)
}

//#endregion

//#region проверка геометрии

/** Отступ плашки от угла, объявленный в самом плагине. */
const INSET = Number((/SNAP_INSET_PX = (\d+)/.exec(clientSource) ?? [])[1] ?? 12)

/** Читает отчёт из title страницы: корень должен лечь на колонку, плашка — в её угол. */
function verifyGeometry(htmlPath, label) {
  if (!chrome) return
  let dom = ""
  try {
    dom = execFileSync(chrome, [
      "--headless=new",
      "--disable-gpu",
      "--no-sandbox",
      "--no-first-run",
      "--disable-crash-reporter",
      `--user-data-dir=${join(outDir, "chrome-profile")}`,
      "--window-size=1260,1460",
      "--virtual-time-budget=2500",
      "--dump-dom",
      `file:///${htmlPath.replace(/\\/g, "/")}`
    ], { encoding: "utf8", timeout: 45000, maxBuffer: 16 * 1024 * 1024 })
  } catch (error) {
    console.log(`геометрия (${label}): Chrome не ответил, проверка пропущена`)
    return
  }

  const match = /report (\{[\s\S]*?\})<\/title>/.exec(dom)
  if (match === null) {
    console.log(`геометрия (${label}): отчёт не найден в странице`)
    process.exitCode = 1
    return
  }

  const report = JSON.parse(match[1])
  let failures = 0

  for (const [id, entry] of Object.entries(report)) {
    const problems = []
    const { root, chat, header, stack, pill, meter } = entry
    if (entry.area !== "chat") problems.push(`корень не на колонке (data-area=${entry.area})`)
    for (const key of ["left", "top", "width", "height"]) {
      if (Math.abs(root[key] - chat[key]) > 1) problems.push(`${key} корня ${root[key]} ≠ ${chat[key]}`)
    }
    // Привязан к углу колонки весь стек (плашка + строка расхода), а не одна плашка.
    const guard = header ? header.top + header.height - chat.top : 0
    const sides = {
      br: { right: INSET, bottom: INSET },
      bl: { left: INSET, bottom: INSET },
      tr: { right: INSET, top: guard + INSET },
      tl: { left: INSET, top: guard + INSET }
    }
    const edges = {
      left: stack.left - chat.left,
      top: stack.top - chat.top,
      right: chat.left + chat.width - (stack.left + stack.width),
      bottom: chat.top + chat.height - (stack.top + stack.height)
    }
    for (const [side, expected] of Object.entries(sides[entry.anchor] ?? {})) {
      if (Math.abs(edges[side] - expected) > 1) problems.push(`${side} ${edges[side]} px вместо ${expected}`)
    }
    // Строка расхода стоит под плашкой и прижата к тому же краю.
    if (meter === null) {
      problems.push("строки расхода нет")
    } else {
      const gapToPill = meter.top - (pill.top + pill.height)
      if (gapToPill < 0) problems.push(`строка расхода накрыла плашку (${gapToPill} px)`)
      const alignRight = entry.anchor === "br" || entry.anchor === "tr"
      if (alignRight && Math.abs(meter.left + meter.width - (stack.left + stack.width)) > 1) {
        problems.push("строка расхода не прижата вправо")
      }
      if (!alignRight && Math.abs(meter.left - stack.left) > 1) problems.push("строка расхода не прижата влево")
    }
    if ((entry.anchor === "tr" || entry.anchor === "tl") && header !== null && stack.top < header.top + header.height) {
      problems.push(`плашка накрыла шапку: ${stack.top} < ${header.top + header.height}`)
    }
    // Раскрытая панель: над строкой расхода, у того же края и внутри окна.
    if (entry.panel !== null) {
      const { panel } = entry
      if (panel.top + panel.height > stack.top) problems.push("панель накрыла строку расхода")
      if (Math.abs(panel.left + panel.width - (stack.left + stack.width)) > 1) problems.push("панель не прижата к краю стека")
      if (panel.top < 0 || panel.left < 0 || panel.height < 40) problems.push("панель не влезла в окно")
    }
    if (problems.length > 0) {
      failures += 1
      console.log(`FAIL ${label} ${id}: ${problems.join("; ")}`)
    } else {
      const from = entry.anchor === "tr" || entry.anchor === "tl" ? `под шапкой (${guard} px) + ${INSET}` : `${INSET} px от края колонки`
      console.log(`ok   ${label} ${id}: ${entry.anchor}, ${from}, строка расхода под плашкой`)
    }
  }

  if (failures > 0) {
    console.log(`${failures} мест не на углах колонки`)
    process.exitCode = 1
  }
}

verifyGeometry(join(outDir, "preview-light.html"), "светлая")
verifyGeometry(cornersPath, "привязки")

/**
 * Геометрия шапки: стек стоит в её полосе, правее заголовка и левее чужих
 * контролов; раскрытая панель уходит вниз, а не накрывает шапку.
 */
function verifyHeaderGeometry(htmlPath, label) {
  if (!chrome) return
  let dom = ""
  try {
    dom = execFileSync(chrome, [
      "--headless=new",
      "--disable-gpu",
      "--no-sandbox",
      "--no-first-run",
      "--disable-crash-reporter",
      `--user-data-dir=${join(outDir, "chrome-profile")}`,
      "--window-size=1180,1400",
      "--virtual-time-budget=2500",
      "--dump-dom",
      `file:///${htmlPath.replace(/\\/g, "/")}`
    ], { encoding: "utf8", timeout: 45000, maxBuffer: 16 * 1024 * 1024 })
  } catch (error) {
    console.log(`геометрия (${label}): Chrome не ответил, проверка пропущена`)
    return
  }

  const match = /report (\{[\s\S]*?\})<\/title>/.exec(dom)
  if (match === null) {
    console.log(`геометрия (${label}): отчёт не найден`)
    process.exitCode = 1
    return
  }

  const report = JSON.parse(match[1])
  let failures = 0

  // ▶ — это «баланс задачи»: после настройки и отчёта он обязан показывать
  // разбор, а не прошлый режим панели. Проверяем прямо в браузере по клику.
  const modesMatch = /modes (\{[\s\S]*?\}) report /.exec(dom)
  if (modesMatch === null) {
    console.log(`FAIL ${label}: режимы панели не записались`)
    failures += 1
  } else {
    const modes = JSON.parse(modesMatch[1])
    for (const [key, expected] of [["afterCheck", "balance"], ["reportCheck", "balance"]]) {
      if (modes[key] !== expected) {
        console.log(`FAIL ${label}: ▶ показал ${modes[key]}, а ждали ${expected} (${key})`)
        failures += 1
      } else {
        console.log(`ok   ${label}: ▶ открывает ${modes[key]} (${key})`)
      }
    }
  }

  for (const [id, entry] of Object.entries(report)) {
    const problems = []
    const { stack, header, tools, chat, panel } = entry
    const expectedMode = { "layer-head-3": "settings", "layer-head-4": "report" }[id]
    if (expectedMode !== undefined && entry.mode !== expectedMode) {
      problems.push(`панель в режиме ${entry.mode}, а ждали ${expectedMode}`)
    }
    if (entry.anchor !== "header") problems.push(`привязка ${entry.anchor}, а ждали header`)
    if (header === null) {
      problems.push("шапки нет")
    } else {
      if (stack.top < header.top - 1) problems.push(`стек выше шапки: ${stack.top} < ${header.top}`)
      if (stack.top + stack.height > header.top + header.height + 1) {
        problems.push(`стек ниже шапки: ${stack.top + stack.height} > ${header.top + header.height}`)
      }
    }
    if (tools !== null && stack.left + stack.width > tools.left + 1) {
      problems.push(`стек накрыл контролы: ${stack.left + stack.width} > ${tools.left}`)
    }
    if (stack.left < chat.left - 1) problems.push("стек вышел левее колонки")
    if (entry.panel !== null && header !== null) {
      if (panel.top < header.top + header.height - 1) problems.push("панель накрыла шапку")
    }
    if (problems.length > 0) {
      failures += 1
      console.log(`FAIL ${label} ${id}: ${problems.join("; ")}`)
    } else {
      console.log(`ok   ${label} ${id}: шапка, стек ${stack.left}+${stack.width} ≤ контролов ${tools ? tools.left : "—"}`)
    }
  }
  if (failures > 0) {
    console.log(`${failures} мест не в шапке`)
    process.exitCode = 1
  }
}

verifyHeaderGeometry(headerPath, "шапка")

//#endregion

if (!chrome) console.log("Chrome не найден: страницы собраны, скриншоты не сняты (задайте CHROME_PATH)")
