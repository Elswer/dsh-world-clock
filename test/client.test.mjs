/**
 * Node-проверка браузерной половины плагина без DSH и без браузера.
 *
 * Поднимает поддельный window.__ModuleLoader__, даёт модулю мини-React
 * (createElement + хуки), вызывает фабрику и проверяет:
 *   • формат времени Москвы и Пекина для известных моментов;
 *   • отсутствие переходов на летнее время (Москва +03, Пекин +08) в течение года;
 *   • смещения в формате UTC+03 / UTC+08;
 *   • выравнивание тика по границе секунды/минуты;
 *   • что apply() регистрирует слот shell.overlay и не падает без locale.
 *
 * Запуск: node test/client.test.mjs
 */

import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"
import vm from "node:vm"

const here = dirname(fileURLToPath(import.meta.url))
const clientPath = join(here, "..", "lib", "client.js")
const source = readFileSync(clientPath, "utf8")

let failures = 0
function test(name, fn) {
  try {
    fn()
    console.log(`ok   ${name}`)
  } catch (error) {
    failures += 1
    console.log(`FAIL ${name}`)
    console.log(`     ${error && error.message ? error.message : error}`)
  }
}

/** Мини-React: createElement, useState, useEffect, useCallback, useRef. */
function miniReact(runtime) {
  function createElement(type, props, ...children) {
    return { type, props: props ?? {}, children }
  }
  function useState(initial) {
    const index = runtime.hookIndex++
    if (!(index in runtime.state)) runtime.state[index] = typeof initial === "function" ? initial() : initial
    const setter = (next) => {
      runtime.state[index] = typeof next === "function" ? next(runtime.state[index]) : next
    }
    return [runtime.state[index], setter]
  }
  function useEffect() {}
  function useCallback(fn) {
    return fn
  }
  function useRef(initial) {
    const index = runtime.hookIndex++
    if (!(index in runtime.state)) runtime.state[index] = { current: initial }
    return runtime.state[index]
  }
  return { createElement, useState, useEffect, useCallback, useRef, Fragment: Symbol("Fragment") }
}

/** Загружает плагин в поддельном окне и возвращает его экспорты. */
function loadPlugin() {
  const runtime = { hookIndex: 0, state: {} }
  const registry = new Map()
  const window = {
    innerWidth: 1000,
    innerHeight: 700,
    getComputedStyle(element) {
      return (element && element.computedStyle) || {}
    },
    __ModuleLoader__: {
      load(registration) {
        registry.set(registration.id, registration)
      }
    }
  }
  const sandbox = {
    window,
    document: {
      hidden: false,
      documentElement: { getAttribute: () => "ru" },
      head: { appendChild() {} },
      getElementById: () => null,
      createElement: () => ({ dataset: {}, set textContent(v) {}, remove() {} }),
      addEventListener() {},
      removeEventListener() {}
    },
    navigator: { language: "ru-RU" },
    Intl,
    Date,
    setTimeout,
    clearTimeout,
    console
  }
  window.localStorage = {
    store: new Map(),
    getItem(key) {
      return this.store.has(key) ? this.store.get(key) : null
    },
    setItem(key, value) {
      this.store.set(key, String(value))
    }
  }
  vm.createContext(sandbox)
  vm.runInContext(source, sandbox, { filename: "client.js" })
  const registration = registry.get("dsh-world-clock")
  assert.ok(registration, "плагин зарегистрировал фабрику dsh-world-clock")
  const exports = registration.factory((spec) => {
    if (spec === "react") return miniReact(runtime)
    throw new Error(`неожиданный внешний модуль ${spec}`)
  })
  return { exports, runtime, sandbox }
}

const loaded = loadPlugin()
const { exports } = loaded
const api = exports.__testing

/** Ищет кнопку плашки внутри стека (подсказки идут первыми). */
function findButton(tree) {
  const stack = findStack(tree)
  return (stack.children || []).filter(Boolean).find((child) => child && child.type === "button")
}

/** Стек — средний этаж корня: в нём живут плашка, строка расхода и панель. */
function findStack(tree) {
  return (tree.children || []).filter(Boolean).find((child) => child && child.props && child.props.className === "dshwc__stack")
}

/** Строка расхода (кнопка ▶ и сумма) — второй этаж стека. */
function findMeter(tree) {
  const stack = findStack(tree)
  const meter = (stack.children || []).filter(Boolean).find((child) => child && child.props && child.props.className === "dshwc__meter")
  return meter ?? null
}

/** Раскрытая панель — третий этаж стека; null, когда закрыта. */
function findPanel(tree) {
  const stack = findStack(tree)
  const panel = (stack.children || []).filter(Boolean).find((child) => child && child.props && child.props.className === "dshwc__panel")
  return panel ?? null
}

/** Свежий экземпляр плагина + один рендер компонента с заданными props. */
function mount(props, prepare) {
  const instance = loadPlugin()
  let component = null
  const services = { sessions: props && props.__sessions }
  const context = {
    slots: {
      inject(name, factory) {
        factory()
      },
      register(options, fn) {
        component = fn
        return () => {}
      }
    },
    effect(factory) {
      const dispose = factory()
      return () => dispose && dispose()
    },
    get: (name) => services[name],
    logger: { warn() {} }
  }
  delete props?.__sessions
  instance.exports.apply(context)
  assert.equal(typeof component, "function", "компонент зарегистрирован")
  instance.runtime.hookIndex = 0
  if (typeof prepare === "function") prepare(instance.runtime, instance.sandbox)
  const tree = component(props)
  return { tree, runtime: instance.runtime, instance }
}

/**
 * Хранилище списка сессий с одной открытой строкой — так его видит компонент.
 * `spend` подставляется в `projectionValues.worldClockSpend`.
 */
function fakeSessionStore(spend, options = {}) {
  const row = {
    id: options.id ?? "session-1",
    title: options.title ?? "Задача",
    cwd: options.cwd ?? "D:\\Разработка\\Work_Design\\dsh-world-clock",
    retainedBy: { mainView: options.mainView ?? 1 },
    activityAt: options.activityAt ?? 1_700_000_000_000,
    projectionValues: spend === undefined ? {} : { worldClockSpend: spend }
  }
  const rows = options.rows ?? { [row.id]: row }
  return {
    snapshot: { phase: "ready", ids: Object.keys(rows), byId: rows },
    getSnapshot() {
      return this.snapshot
    },
    subscribe() {
      return () => {}
    }
  }
}

/** Вид проекции расхода, каким его отдаёт хост. */
function spendView(overrides = {}) {
  return {
    sessionId: "session-1",
    waiting: false,
    costByCurrency: { CNY: 1.26 },
    displayCostByCurrency: { USD: 0.18, CNY: 1.26 },
    providers: [
      {
        id: "deepseek-account",
        costByCurrency: { CNY: 1.26 },
        displayCostByCurrency: { USD: 0.18, CNY: 1.26 }
      }
    ],
    models: ["deepseek-flash"],
    unpriced: [],
    unconverted: [],
    at: 1_700_000_000_000,
    prices: "2026-10-10",
    cnyPerUsd: 7,
    ...overrides
  }
}

/** Строка сессии для тестов папки и субагентов. */
function sessionRow(id, spend, options = {}) {
  return {
    id,
    title: options.title ?? id,
    cwd: options.cwd ?? "D:\\Разработка\\Work_Design\\dsh-world-clock",
    parentId: options.parentId,
    origin: options.origin,
    retainedBy: { mainView: options.mainView ?? 0 },
    activityAt: options.activityAt ?? 1_700_000_000_000,
    projectionValues: spend === undefined ? {} : { worldClockSpend: spend }
  }
}

/** Поддельный DOM-элемент плашки для pointer-событий. */
function fakeElement(rect) {
  return {
    getBoundingClientRect: () => rect,
    setPointerCapture() {},
    releasePointerCapture() {}
  }
}

/** Поддельный DOM оболочки: корень → слой [data-shell-overlay] → кадр с тремя колонками. */
function fakeShell(options = {}) {
  const rect = (left, top, width, height) => ({ left, top, width, height })
  const node = (shape) => ({
    computedStyle: shape.style ?? {},
    className: shape.className ?? "",
    children: [],
    parentElement: null,
    getBoundingClientRect: () => shape.rect,
    hasAttribute: (name) => name === shape.attribute,
    querySelector: shape.querySelector ?? (() => null),
    querySelectorAll: shape.querySelectorAll ?? (() => [])
  })
  const sidebar = node({ rect: rect(0, 0, 280, 700), style: { gridColumnStart: "1" } })
  const center = node({
    rect: rect(280, 0, 800, 700),
    style: options.gridArea === false ? {} : { gridColumnStart: "2" },
    className: "mP3x-q_centerCol"
  })
  // Шапка колонки: заголовок сессии, режим и счётчик фоновых задач.
  const header = node({ rect: rect(280, 0, 800, options.headerHeight ?? 76) })
  const nested = options.nestedHeader === true ? [node({ rect: rect(420, 40, 240, 24) }), header] : [header]
  center.querySelectorAll = (selector) => (String(selector) === "header" ? nested : [])
  const rightbar = node({ rect: rect(1080, 0, 0, 0), style: { gridColumnStart: "3" } })
  const frame = node({
    rect: rect(0, 0, 1080, 700),
    querySelector: (selector) => (String(selector).includes("_centerCol") ? center : null)
  })
  frame.children = [sidebar, center, rightbar]
  const layer = node({ rect: rect(0, 0, 1080, 700), attribute: "data-shell-overlay" })
  layer.parentElement = frame
  const wrapper = node({ rect: rect(0, 0, 0, 0) })
  wrapper.parentElement = layer
  const root = node({ rect: rect(0, 0, 0, 0) })
  root.parentElement = wrapper
  return { root, wrapper, layer, frame, center, sidebar, rightbar, header }
}

//#region время

test("Москва и Пекин: 2026-11-13T12:00:00Z → 15:00 и 20:00", () => {
  const now = Date.parse("2026-11-13T12:00:00Z")
  assert.equal(api.timeText(now, api.ZONES[0], false), "15:00")
  assert.equal(api.timeText(now, api.ZONES[1], false), "20:00")
})

test("секунды включаются флагом", () => {
  const now = Date.parse("2026-11-13T12:34:56Z")
  assert.equal(api.timeText(now, api.ZONES[0], true), "15:34:56")
  assert.equal(api.timeText(now, api.ZONES[1], true), "20:34:56")
})

test("полночь печатается как 00, а не 24", () => {
  const now = Date.parse("2026-11-13T21:00:00Z") // 00:00 в Москве
  assert.equal(api.timeText(now, api.ZONES[0], false), "00:00")
})

test("смещения: Москва +03, Пекин +08 круглый год", () => {
  for (let month = 0; month < 12; month += 1) {
    const now = Date.UTC(2026, month, 15, 12, 0, 0)
    assert.equal(api.offsetText(api.ZONES[0], now), "+03", `Москва, месяц ${month + 1}`)
    assert.equal(api.offsetText(api.ZONES[1], now), "+08", `Пекин, месяц ${month + 1}`)
  }
})

test("UTC не путается со смещением зоны", () => {
  const now = Date.parse("2026-01-01T00:00:00Z")
  assert.equal(api.timeText(now, api.ZONES[0], false), "03:00")
  assert.equal(api.timeText(now, api.ZONES[1], false), "08:00")
})

//#endregion

//#region тик

test("тик выравнивается по границе минуты", () => {
  const now = Date.parse("2026-11-13T12:34:12.500Z")
  const delay = api.tickDelay(now, false)
  assert.ok(delay > 47000 && delay < 47800, `ожидалось ~47.5 c, получено ${delay}`)
})

test("тик выравнивается по границе секунды", () => {
  const now = Date.parse("2026-11-13T12:34:12.250Z")
  const delay = api.tickDelay(now, true)
  assert.ok(delay > 750 && delay < 800, `ожидалось ~0.75 c, получено ${delay}`)
})

test("задержка никогда не ноль и не отрицательна", () => {
  for (const offset of [0, 1, 999, 1000, 59999]) {
    const now = Date.parse("2026-11-13T12:34:00.000Z") + offset
    assert.ok(api.tickDelay(now, true) >= 32)
    assert.ok(api.tickDelay(now, false) >= 32)
  }
})

//#endregion

//#region подписи

test("подсказка перечисляет обе зоны с датой и смещением", () => {
  const text = api.detailText(Date.parse("2026-11-13T12:00:00Z"), api.makeTranslate(undefined))
  const lines = text.split("\n")
  assert.equal(lines.length, 2)
  assert.ok(lines[0].startsWith("Москва — "), lines[0])
  assert.ok(lines[0].includes("UTC+03"), lines[0])
  assert.ok(lines[1].startsWith("Пекин — "), lines[1])
  assert.ok(lines[1].includes("UTC+08"), lines[1])
})

test("перевод берёт словарь DICT и падает в подпись по умолчанию", () => {
  const t = api.makeTranslate(undefined)
  assert.equal(t("moscow"), "Москва")
  assert.equal(t("beijing"), "Пекин")
  assert.equal(t("неизвестно"), "неизвестно")
})

test("словари объявлены для ru/en/zh", () => {
  assert.deepEqual(Object.keys(api.DICT).sort(), ["en", "ru", "zh"])
  for (const locale of Object.keys(api.DICT)) {
    for (const key of ["moscow", "beijing", "group", "toggle", "drag"]) {
      assert.equal(typeof api.DICT[locale][key], "string")
      assert.ok(api.DICT[locale][key].length > 0)
    }
  }
})

//#endregion

//#region плагин

test("apply регистрирует shell.overlay через slots.inject", () => {
  const registrations = []
  const injections = []
  let effectCount = 0
  const ctx = {
    slots: {
      inject(name, factory) {
        injections.push(name)
        const dispose = factory()
        assert.equal(typeof dispose, "function", "регистрация возвращает disposer")
      },
      register(options, component) {
        registrations.push({ options, component })
        return () => {}
      }
    },
    effect(factory) {
      effectCount += 1
      const dispose = factory()
      return () => dispose && dispose()
    },
    get() {
      return undefined
    }
  }
  exports.apply(ctx)
  assert.deepEqual(injections, ["shell.overlay"])
  assert.equal(registrations.length, 1)
  assert.equal(registrations[0].options.name, "shell.overlay")
  assert.equal(registrations[0].options.id, "world-clock")
  assert.equal(typeof registrations[0].component, "function")
  assert.ok(effectCount >= 1, "стили ставятся через ctx.effect")
  const injected = registrations[0].options.inject()
  assert.equal(typeof injected.t, "function")
})

test("apply не падает без slots и без locale", () => {
  exports.apply({ get: () => undefined })
  exports.apply({})
  exports.apply(null)
})

test("apply не падает, если slots бросит", () => {
  exports.apply({
    slots: {
      inject() {
        throw new Error("slot недоступен")
      }
    },
    get: () => undefined
  })
})

//#region угол

test("углы объявлены в порядке обхода часовой стрелки", () => {
  assert.deepEqual([...api.ANCHORS], ["br", "bl", "tr", "tl"])
  assert.equal(api.DEFAULT_ANCHOR, "br")
  for (const anchor of api.ANCHORS) assert.ok(api.isAnchor(anchor), anchor)
  assert.ok(!api.isAnchor("tc"))
  assert.ok(!api.isAnchor(undefined))
})

test("ближайший угол выбирается по центру плашки", () => {
  const size = { width: 120, height: 40 }
  const at = (left, top) => api.nearestAnchor({ left, top, ...size }, 1000, 700)
  assert.equal(at(20, 20), "tl")
  assert.equal(at(800, 20), "tr")
  assert.equal(at(20, 600), "bl")
  assert.equal(at(800, 600), "br")
  assert.equal(at(440, 330), "br", "ровно в центре остаётся правый нижний")
  assert.equal(api.nearestAnchor(null, 1000, 700), "br")
})

test("стрелки переставляют привязку по одной оси", () => {
  assert.equal(api.shiftAnchor("br", "ArrowUp"), "tr")
  assert.equal(api.shiftAnchor("br", "ArrowLeft"), "bl")
  assert.equal(api.shiftAnchor("tl", "ArrowRight"), "tr")
  assert.equal(api.shiftAnchor("tl", "ArrowDown"), "bl")
  assert.equal(api.shiftAnchor("br", "ArrowDown"), "br", "ниже некуда")
  assert.equal(api.shiftAnchor("tl", "ArrowLeft"), "tl", "левее некуда")
  assert.equal(api.shiftAnchor("br", "PageDown"), "br", "не наша клавиша")
  assert.equal(api.shiftAnchor("не угол", "ArrowUp"), "br", "мусор — значение по умолчанию")
})

test("угол хранится в localStorage, мусор не принимается", () => {
  const instance = loadPlugin()
  const testing = instance.exports.__testing
  assert.equal(testing.readAnchorPreference(), "br", "по умолчанию правый нижний")
  testing.writeAnchorPreference("tl")
  assert.equal(instance.sandbox.window.localStorage.getItem("dsh-world-clock:anchor"), "tl")
  assert.equal(testing.readAnchorPreference(), "tl")
  instance.sandbox.window.localStorage.setItem("dsh-world-clock:anchor", "куда-то")
  assert.equal(testing.readAnchorPreference(), "br", "неизвестное значение игнорируется")
  testing.writeAnchorPreference("bl")
  assert.equal(testing.readAnchorPreference(), "bl")
})

test("CSS знает четыре угла и метки-подсказки", () => {
  for (const anchor of api.ANCHORS) {
    assert.ok(api.CSS.includes(`data-anchor="${anchor}"`), `правило для ${anchor}`)
  }
  assert.ok(api.CSS.includes(".dshwc__hint--on"), "подсветка ближайшего угла")
  assert.ok(api.CSS.includes("var(--dshwc-top"), "верхние углы отсчитываются от шапки колонки")
  assert.ok(api.CSS.includes("touch-action:none"), "жест не должен скроллить страницу")
  assert.ok(api.CSS.includes("cursor:grab"), "курсор подсказывает перетаскивание")
})

test("компонент собирает две строки и берёт привязку из props", () => {
  const labels = { moscow: "Москва", beijing: "Пекин", drag: "Перетащите", group: "Время", toggle: "Секунды" }
  const { tree } = mount({ t: (key) => labels[key] ?? key, anchor: "tl" })
  assert.equal(tree.type, "div")
  assert.equal(tree.props.className, "dshwc")
  assert.equal(tree.props["data-anchor"], "tl")
  const button = findButton(tree)
  assert.ok(button, "плашка — это кнопка")
  assert.equal(button.props.className, "dshwc__pill")
  for (const handler of ["onPointerDown", "onPointerMove", "onPointerUp", "onPointerCancel", "onKeyDown", "onClick"]) {
    assert.equal(typeof button.props[handler], "function", handler)
  }
  assert.match(button.props["aria-label"], /Перетащите/)
  const rows = button.children[0]
  assert.equal(rows.length, 2)
  assert.equal(rows[0].props.className, "dshwc__row")
  assert.equal(rows[0].children[1].children[0], "Москва")
  assert.equal(rows[1].children[1].children[0], "Пекин")
  assert.match(rows[0].children[2].children[0], /^\d{2}:\d{2}$/)
})

test("перетаскивание в левый верхний угол меняет привязку и запоминает её", () => {
  const mounted = mount({ t: (key) => key })
  const button = findButton(mounted.tree)
  const element = fakeElement({ left: 800, top: 600, width: 120, height: 40 })

  button.props.onPointerDown({
    currentTarget: element,
    pointerId: 1,
    clientX: 830,
    clientY: 610,
    pointerType: "mouse",
    button: 0
  })
  button.props.onPointerMove({ pointerId: 1, clientX: 200, clientY: 120, preventDefault() {} })
  assert.ok(mounted.runtime.state[3] !== null, "плашка следует за курсором")
  button.props.onPointerUp({ pointerId: 1, clientX: 200, clientY: 120, currentTarget: element })

  assert.equal(mounted.runtime.state[3], null, "после отпускания плашка снова в углу")
  assert.equal(mounted.runtime.state[1], "tl")
  assert.equal(mounted.instance.sandbox.window.localStorage.getItem("dsh-world-clock:anchor"), "tl")
})

test("короткий клик не двигает плашку и переключает секунды", () => {
  const mounted = mount({ t: (key) => key })
  const button = findButton(mounted.tree)
  const element = fakeElement({ left: 800, top: 600, width: 120, height: 40 })

  button.props.onPointerDown({
    currentTarget: element,
    pointerId: 1,
    clientX: 830,
    clientY: 610,
    pointerType: "mouse",
    button: 0
  })
  button.props.onPointerMove({ pointerId: 1, clientX: 832, clientY: 612, preventDefault() {} })
  button.props.onPointerUp({ pointerId: 1, clientX: 832, clientY: 612, currentTarget: element })
  assert.equal(mounted.runtime.state[3], null, "3 px — ещё не перетаскивание")

  button.props.onClick()
  assert.equal(mounted.runtime.state[0], true, "секунды включились")
  assert.equal(mounted.runtime.state[1], "br", "угол не изменился")
})

test("клик после перетаскивания не переключает секунды", () => {
  const mounted = mount({ t: (key) => key })
  const button = findButton(mounted.tree)
  const element = fakeElement({ left: 800, top: 600, width: 120, height: 40 })

  button.props.onPointerDown({
    currentTarget: element,
    pointerId: 1,
    clientX: 830,
    clientY: 610,
    pointerType: "mouse",
    button: 0
  })
  button.props.onPointerMove({ pointerId: 1, clientX: 300, clientY: 200, preventDefault() {} })
  button.props.onPointerUp({ pointerId: 1, clientX: 300, clientY: 200, currentTarget: element })
  button.props.onClick()
  assert.equal(mounted.runtime.state[0], false, "секунды не переключились")
})

test("стрелка на плашке переставляет угол и запоминает его", () => {
  const mounted = mount({ t: (key) => key })
  const button = findButton(mounted.tree)
  let prevented = false
  button.props.onKeyDown({
    key: "ArrowUp",
    preventDefault() {
      prevented = true
    }
  })
  assert.ok(prevented, "стрелка не должна прокручивать страницу")
  assert.equal(mounted.runtime.state[1], "tr")
  assert.equal(mounted.instance.sandbox.window.localStorage.getItem("dsh-world-clock:anchor"), "tr")
})

//#endregion

//#region место

/** Колонка чата в координатах окна: 380..880 по X и 40..340 по Y. */
const COLUMN_SEAT = { left: 100, top: 40, width: 500, height: 300, safeTop: 0, viewLeft: 380, viewTop: 40 }

/** Севший на колонку компонент: измерение подставляется вместо настоящего DOM. */
function mountInColumn(props, seat = COLUMN_SEAT) {
  return mount(props, (runtime) => {
    runtime.state[4] = seat
  })
}

test("колонка чата находится по grid-area 1/2", () => {
  const shell = fakeShell()
  const seat = api.measureSeat(shell.root)
  assert.ok(seat, "колонка измерена")
  assert.equal(seat.left, 280, "левая граница в координатах слоя")
  assert.equal(seat.top, 0)
  assert.equal(seat.width, 800)
  assert.equal(seat.height, 700)
  assert.equal(seat.safeTop, 76, "верхние привязки начинаются под шапкой колонки")
  assert.equal(seat.viewLeft, 280, "левая граница в координатах окна")
  assert.equal(seat.viewTop, 0)
})

test("шапка колонки отодвигает верхние привязки на свою высоту", () => {
  assert.equal(api.measureSeat(fakeShell({ headerHeight: 40 }).root).safeTop, 40)
  assert.equal(api.measureSeat(fakeShell({ headerHeight: 120 }).root).safeTop, 120, "высокая шапка тоже учитывается")
})

test("без шапки верхние привязки остаются у края колонки", () => {
  const shell = fakeShell()
  shell.center.querySelectorAll = () => []
  assert.equal(api.measureSeat(shell.root).safeTop, 0)
})

test("узкий заголовок внутри переписки за шапку не считается", () => {
  const shell = fakeShell({ nestedHeader: true })
  // Вложенный заголовок уже шапки (240 px против 800 px у колонки).
  assert.equal(api.measureSeat(shell.root).safeTop, 76, "берётся шапка на всю ширину, а не заголовок сообщения")
  assert.equal(api.headerGuard(shell.center, { left: 280, top: 0, width: 800, height: 700 }), 76)
})

test("колонка находится по имени CSS-модуля, если grid-раскладка незнакома", () => {
  const shell = fakeShell({ gridArea: false })
  assert.equal(api.findColumn(shell.frame).className, "mP3x-q_centerCol")
  const seat = api.measureSeat(shell.root)
  assert.ok(seat, "запасной путь тоже измеряет")
  assert.equal(seat.viewLeft, 280)
})

test("без слоя overlay привязка остаётся к окну", () => {
  const orphan = { parentElement: null, hasAttribute: () => false, children: [], getBoundingClientRect: () => ({ left: 0, top: 0, width: 100, height: 100 }) }
  assert.equal(api.measureSeat(orphan), null)
  assert.equal(api.measureSeat(null), null)
  assert.equal(api.findLayer(orphan), null)
})

test("доли пикселя не считаются переездом", () => {
  assert.ok(api.sameSeat(COLUMN_SEAT, { ...COLUMN_SEAT, left: 100.2, width: 499.8 }))
  assert.ok(!api.sameSeat(COLUMN_SEAT, { ...COLUMN_SEAT, width: 480 }))
  assert.ok(!api.sameSeat(COLUMN_SEAT, null))
  assert.ok(api.sameSeat(null, null))
})

test("корень растянут по колонке чата и помечен как chat", () => {
  const { tree } = mountInColumn({ t: (key) => key })
  assert.equal(tree.props["data-area"], "chat")
  assert.equal(tree.props.style.left, "100px")
  assert.equal(tree.props.style.top, "40px")
  assert.equal(tree.props.style.width, "500px")
  assert.equal(tree.props.style.height, "300px")
  assert.equal(tree.props.style.right, "auto", "правый край больше не тянется к окну")
  assert.equal(tree.props.style.bottom, "auto")
  assert.equal(tree.props.style["--dshwc-top"], "0px", "без шапки верхние углы у края колонки")
})

test("высота шапки уезжает в корень переменной --dshwc-top", () => {
  const { tree } = mountInColumn({ t: (key) => key }, { ...COLUMN_SEAT, safeTop: 76 })
  assert.equal(tree.props.style["--dshwc-top"], "76px")
})

test("пока колонка не измерена, корень занимает окно", () => {
  const { tree } = mount({ t: (key) => key })
  assert.equal(tree.props["data-area"], "window")
  assert.equal(tree.props.style, undefined, "работает правило inset:0 из CSS")
})

test("перетаскивание не выходит за колонку чата", () => {
  const mounted = mountInColumn({ t: (key) => key })
  const button = findButton(mounted.tree)
  const element = fakeElement({ left: 748, top: 288, width: 120, height: 40 })

  button.props.onPointerDown({
    currentTarget: element,
    pointerId: 1,
    clientX: 760,
    clientY: 300,
    pointerType: "mouse",
    button: 0
  })

  button.props.onPointerMove({ pointerId: 1, clientX: 3000, clientY: 3000, preventDefault() {} })
  assert.equal(mounted.runtime.state[3].left, 368, "правый край колонки: 500 − 120 − 12")
  assert.equal(mounted.runtime.state[3].top, 248, "нижний край колонки: 300 − 40 − 12")

  button.props.onPointerMove({ pointerId: 1, clientX: 100, clientY: 20, preventDefault() {} })
  assert.equal(mounted.runtime.state[3].left, 12, "левее отступа не уходит")
  assert.equal(mounted.runtime.state[3].top, 12, "выше верхней границы колонки не уходит")
})

test("перетаскивание в шапку переносит часы туда", () => {
  const seat = { ...COLUMN_SEAT, safeTop: 76, headTop: 0, headHeight: 76, headLeft: 12, headRight: 420, headBottom: 76 }
  const mounted = mountInColumn({ t: (key) => key }, seat)
  const button = findButton(mounted.tree)
  const element = fakeElement({ left: 748, top: 288, width: 120, height: 40 })
  const props = button.props

  props.onPointerDown({
    currentTarget: element,
    pointerId: 1,
    clientX: 760,
    clientY: 300,
    pointerType: "mouse",
    button: 0
  })

  props.onPointerMove({ pointerId: 1, clientX: 100, clientY: 20, preventDefault() {} })
  assert.equal(mounted.runtime.state[3].top, 12, "верхний предел — край колонки, 12 px")

  props.onPointerUp({ pointerId: 1, clientX: 100, clientY: 20, currentTarget: element })
  assert.equal(mounted.runtime.state[1], "header", "отпускание в шапке даёт привязку «header»")
  assert.equal(
    mounted.instance.sandbox.window.localStorage.getItem("dsh-world-clock:anchor"),
    "header",
    "привязка запомнена"
  )
})

test("перетаскивание ниже шапки остаётся в углу колонки", () => {
  const seat = { ...COLUMN_SEAT, safeTop: 76, headTop: 0, headHeight: 76, headLeft: 12, headRight: 420, headBottom: 76 }
  const mounted = mountInColumn({ t: (key) => key }, seat)
  const button = findButton(mounted.tree)
  const element = fakeElement({ left: 748, top: 288, width: 120, height: 40 })
  const props = button.props

  props.onPointerDown({
    currentTarget: element,
    pointerId: 1,
    clientX: 760,
    clientY: 300,
    pointerType: "mouse",
    button: 0
  })
  props.onPointerMove({ pointerId: 1, clientX: 100, clientY: 250, preventDefault() {} })
  props.onPointerUp({ pointerId: 1, clientX: 100, clientY: 250, currentTarget: element })
  assert.notEqual(mounted.runtime.state[1], "header", "в шапку не попали")
})

test("отпускание прилипает к углу колонки, а не окна", () => {
  const mounted = mountInColumn({ t: (key) => key })
  const button = findButton(mounted.tree)
  const element = fakeElement({ left: 748, top: 288, width: 120, height: 40 })

  button.props.onPointerDown({
    currentTarget: element,
    pointerId: 1,
    clientX: 760,
    clientY: 300,
    pointerType: "mouse",
    button: 0
  })
  button.props.onPointerMove({ pointerId: 1, clientX: 560, clientY: 250, preventDefault() {} })
  button.props.onPointerUp({ pointerId: 1, clientX: 560, clientY: 250, currentTarget: element })

  // Точка левее центра окна (500), но правее центра колонки (630) — по колонке это правый нижний угол.
  assert.equal(mounted.runtime.state[1], "bl")
  assert.equal(mounted.instance.sandbox.window.localStorage.getItem("dsh-world-clock:anchor"), "bl")
})

//#endregion

//#region расход

test("formatMoney: рубли-юани с запятой и разрядами", () => {
  assert.equal(api.formatMoney("CNY", 1.26), "¥1,26")
  assert.equal(api.formatMoney("CNY", 0), "¥0,00")
  assert.equal(api.formatMoney("USD", 1234.5), "$1 234,50")
  assert.equal(api.formatMoney("RUB", 7), "₽7,00")
})

test("formatMoney: копейки не превращаются в ноль", () => {
  assert.equal(api.formatMoney("CNY", 0.004), "<¥0,01")
  assert.equal(api.formatMoney("CNY", 0.005), "¥0,01")
  assert.equal(api.formatMoney("CNY", -5), "¥0,00", "отрицательных расходов не бывает")
  assert.equal(api.formatMoney("CNY", Number.NaN), "¥0,00")
})

test("formatMoney: неизвестная валюта печатается кодом", () => {
  assert.equal(api.formatMoney("KZT", 2), "KZT 2,00")
})

test("formatMoneyParts: знак отдельно от цифр", () => {
  assert.deepEqual({ ...api.formatMoneyParts("USD", 1.26) }, { sign: "$", lead: "", digits: "1,26", text: "$1,26" })
  assert.deepEqual({ ...api.formatMoneyParts("CNY", 0.004) }, { sign: "¥", lead: "<", digits: "0,01", text: "<¥0,01" })
})

test("валюта: по умолчанию доллары, выбор хранится и чинится", () => {
  const instance = loadPlugin()
  const testing = instance.exports.__testing
  assert.equal(testing.readCurrencyPreference(), "USD")
  testing.writeCurrencyPreference("CNY")
  assert.equal(instance.sandbox.window.localStorage.getItem("dsh-world-clock:currency"), "CNY")
  assert.equal(testing.readCurrencyPreference(), "CNY")
  instance.sandbox.window.localStorage.setItem("dsh-world-clock:currency", "EUR")
  assert.equal(testing.readCurrencyPreference(), "USD")
  testing.writeCurrencyPreference("EUR")
  assert.equal(testing.readCurrencyPreference(), "USD", "чужая валюта не записывается")
})

test("объём: по умолчанию чат, выбор хранится", () => {
  const instance = loadPlugin()
  const testing = instance.exports.__testing
  assert.equal(testing.readScopePreference(), "session")
  testing.writeScopePreference("folder")
  assert.equal(instance.sandbox.window.localStorage.getItem("dsh-world-clock:scope"), "folder")
  assert.equal(testing.readScopePreference(), "folder")
  instance.sandbox.window.localStorage.setItem("dsh-world-clock:scope", "весь мир")
  assert.equal(testing.readScopePreference(), "session")
})

test("providerLabel: способ ключа читается по-человечески", () => {
  assert.equal(api.providerLabel("deepseek-account"), "DeepSeek · аккаунт")
  assert.equal(api.providerLabel("deepseek-api-key"), "DeepSeek · API-ключ")
  assert.equal(api.providerLabel("ollama"), "Ollama · локально")
  assert.equal(api.providerLabel("unknown-thing"), "unknown-thing")
  assert.equal(api.providerLabel(""), "—")
})

test("formatTaskTime: сегодня — часы, иначе ещё и дата", () => {
  const now = new Date(2026, 10, 25, 20, 0, 0).getTime()
  const today = new Date(2026, 10, 25, 9, 5, 0).getTime()
  const older = new Date(2026, 10, 23, 7, 42, 0).getTime()
  assert.equal(api.formatTaskTime(today, now), "09:05")
  assert.equal(api.formatTaskTime(older, now), "23.11 07:42")
  assert.equal(api.formatTaskTime(0, now), "")
})

test("currentRowOf: берётся строка, удержанная главной панелью", () => {
  const store = fakeSessionStore(undefined, {
    rows: {
      a: { id: "a", retainedBy: { mainView: 0 }, activityAt: 10 },
      b: { id: "b", retainedBy: { mainView: 1 }, activityAt: 20 },
      c: { id: "c", retainedBy: { mainView: 2 }, activityAt: 30 }
    }
  })
  assert.equal(api.currentRowOf(store.snapshot).id, "c", "из нескольких удержанных — самая свежая")
  assert.equal(api.currentRowOf({ byId: {}, ids: [] }), null)
  assert.equal(api.currentRowOf(null), null)
})

test("spendOfStore: проекция достаётся из строки, мусор игнорируется", () => {
  const view = spendView()
  assert.equal(api.spendOfStore(fakeSessionStore(view)), view)
  assert.equal(api.spendOfStore(fakeSessionStore(undefined)), null)
  assert.equal(api.spendOfStore(null), null)
  const broken = { getSnapshot: () => { throw new Error("нет") } }
  assert.equal(api.spendOfStore(broken), null)
})

test("panelPlacement: у нижних привязок вверх, у верхних вниз", () => {
  const anchor = { top: 600, bottom: 640, left: 400, right: 500 }
  const viewport = { width: 1000, height: 700 }
  assert.equal(api.panelPlacement(anchor, viewport, { width: 300, height: 200 }, "br").side, "up")
  assert.equal(api.panelPlacement(anchor, viewport, { width: 300, height: 200 }, "bl").side, "up")
  const top = { top: 80, bottom: 120, left: 400, right: 500 }
  assert.equal(api.panelPlacement(top, viewport, { width: 300, height: 200 }, "tr").side, "down")
  assert.equal(api.panelPlacement(top, viewport, { width: 300, height: 200 }, "tl").side, "down")
})

test("panelPlacement: выравнивание по краю привязки", () => {
  const anchor = { top: 600, bottom: 640, left: 400, right: 500 }
  const viewport = { width: 1000, height: 700 }
  assert.equal(api.panelPlacement(anchor, viewport, { width: 300, height: 200 }, "br").align, "right")
  assert.equal(api.panelPlacement(anchor, viewport, { width: 300, height: 200 }, "bl").align, "left")
  assert.equal(api.panelPlacement(anchor, viewport, { width: 300, height: 200 }, "tl").align, "left")
})

test("panelPlacement: при нехватке места сторона переворачивается", () => {
  // Нижняя привязка вплотную к верху: сверху места нет, уходим вниз.
  const cramped = { top: 30, bottom: 70, left: 400, right: 500 }
  const viewport = { width: 1000, height: 700 }
  assert.equal(api.panelPlacement(cramped, viewport, { width: 300, height: 200 }, "br").side, "down")
})

test("panelPlacement: высота ограничена остатком окна", () => {
  const anchor = { top: 500, bottom: 540, left: 400, right: 500 }
  const viewport = { width: 1000, height: 600 }
  const placement = api.panelPlacement(anchor, viewport, { width: 300, height: 200 }, "br")
  assert.ok(placement.maxHeight <= 420, "не выше 420 px")
  assert.ok(placement.maxHeight >= 80, "и не схлопывается в ноль")
  assert.ok(placement.maxHeight <= Math.round(anchor.top - 16), "влезает в остаток окна сверху")
})

/** Текст поддерева: строки и числа, склеенные по порядку. */
function textOf(node) {
  if (typeof node === "string" || typeof node === "number") return String(node)
  if (!node || typeof node !== "object") return ""
  return (node.children || []).map(textOf).join("")
}

/** Узел суммы внутри строки баланса. */
function findAmountNode(tree) {
  const meter = findMeter(tree)
  if (!meter) return null
  const body = meter.children[1]
  return body ? body.children[0] : null
}

/** Подпись «чат/папка» под суммой. */
function findScopeCaption(tree) {
  const meter = findMeter(tree)
  if (!meter) return null
  const body = meter.children[1]
  return body ? body.children[1] : null
}

function findByClass(node, className) {
  if (!node || typeof node !== "object") return null
  if (Array.isArray(node)) {
    for (const child of node) {
      const found = findByClass(child, className)
      if (found) return found
    }
    return null
  }
  if (node.props && node.props.className === className) return node
  for (const child of node.children || []) {
    const found = findByClass(child, className)
    if (found) return found
  }
  return null
}

/** Все узлы подходящие под условие: нужен, когда важен порядок кнопок. */
function findAllBy(node, predicate, out = []) {
  if (!node || typeof node !== "object") return out
  if (Array.isArray(node)) {
    node.forEach((child) => findAllBy(child, predicate, out))
    return out
  }
  if (predicate(node)) out.push(node)
  ;(node.children || []).forEach((child) => findAllBy(child, predicate, out))
  return out
}

/** Рендер с открытой панелью: клик по ▶ и повторный рендер. */
function renderPanel(store, props = {}) {
  const translate = (key) => (key === "rate" ? "Курс: 1 $ = {rate}" : key)
  const merged = { t: translate, __sessions: store, sessions: store, ...props }
  const mounted = mount(merged)
  findMeter(mounted.tree).children[0].props.onClick()
  mounted.runtime.hookIndex = 0
  const tree = mounted.instance.exports.WorldClock({ t: translate, sessions: store, ...props })
  return { mounted, tree, panel: findPanel(tree) }
}

/** Вид с заданными суммами в двух валютах: удобно для папки и субагентов. */
function moneyView(usd, cny) {
  return spendView({
    costByCurrency: { CNY: cny },
    displayCostByCurrency: { USD: usd, CNY: cny },
    providers: [{ id: "deepseek-account", costByCurrency: { CNY: cny }, displayCostByCurrency: { USD: usd, CNY: cny } }]
  })
}

test("строка баланса появляется с данными и по умолчанию в долларах", () => {
  const store = fakeSessionStore(spendView())
  const { tree } = mount({ t: (key) => key, __sessions: store, sessions: store })
  const meter = findMeter(tree)
  assert.ok(meter, "строка баланса на месте")
  const check = meter.children[0]
  assert.equal(check.props.className, "dshwc__check")
  assert.equal(check.props["aria-expanded"], "false")
  const amount = findAmountNode(tree)
  assert.equal(textOf(amount), "≈ $0,18", "доллары по умолчанию, знак отдельной кнопкой")
  assert.equal(amount.children[2].props.className, "dshwc__cur")
  assert.equal(amount.children[2].props["aria-pressed"], false)
  assert.equal(textOf(findScopeCaption(tree)), "scopeChat")
})

test("без проекции строки баланса нет, часы работают", () => {
  const store = fakeSessionStore(undefined)
  const { tree } = mount({ t: (key) => key, __sessions: store, sessions: store })
  assert.equal(findMeter(tree), null)
  assert.ok(findButton(tree), "плашка на месте")
})

test("пустая сессия: прочерк вместо суммы", () => {
  const store = fakeSessionStore(spendView({ waiting: true, costByCurrency: {}, displayCostByCurrency: {}, providers: [] }))
  const { tree } = mount({ t: (key) => key, __sessions: store, sessions: store })
  const meter = findMeter(tree)
  const amount = findAmountNode(tree)
  assert.equal(textOf(amount), "≈ —")
  assert.match(amount.props.className, /dshwc__amount--muted/)
})

test("▶ открывает панель с балансом задачи", () => {
  const store = fakeSessionStore(spendView())
  const { tree, panel } = renderPanel(store)
  const meter = findMeter(tree)
  assert.equal(meter.children[0].props["aria-expanded"], "true")
  assert.ok(panel, "панель отрисована")
  assert.equal(panel.props.role, "region")
  assert.equal(panel.props.id, api.PANEL_ID)
  assert.equal(panel.props["data-side"], "up", "у нижнего угла панель раскрывается вверх")
})

test("панель: итог, вкладки, провайдеры и курс — без токенов", () => {
  const store = fakeSessionStore(spendView())
  const { panel } = renderPanel(store)
  const text = JSON.stringify(panel)
  assert.match(text, /DeepSeek · аккаунт/, "провайдер назван по-человечески")
  assert.match(text, /\$0,18/, "сумма в долларах")
  assert.match(text, /2026-10-10/, "версия прайса")
  assert.match(text, /7,00/, "курс валюты")
  assert.match(text, /scopeChat|scopeFolder/, "вкладки чат/папка")
  assert.equal(/Токены|Из кэша|Запись в кэш|Новый ввод/.test(text), false, "токенов в панели нет")
})

test("панель показывает, когда был последний расход", () => {
  const store = fakeSessionStore(spendView())
  const { panel } = renderPanel(store)
  assert.match(JSON.stringify(panel), /updated \d{2}\.\d{2} \d{2}:\d{2}/, "в подписи есть дата события")
})

test("панель не рисуется, когда данных нет и она закрыта", () => {
  const store = fakeSessionStore(undefined)
  const { tree } = mount({ t: (key) => key, __sessions: store, sessions: store })
  assert.equal(findPanel(tree), null)
})

test("клик по знаку валюты переключает ¥ ↔ $ и запоминается", () => {
  const store = fakeSessionStore(spendView())
  const mounted = mount({ t: (key) => key, __sessions: store, sessions: store })
  const amount = findAmountNode(mounted.tree)
  amount.children[2].props.onClick()
  mounted.runtime.hookIndex = 0
  const tree = mounted.instance.exports.WorldClock({ t: (key) => key, sessions: store })
  assert.equal(textOf(findAmountNode(tree)), "≈ ¥1,26")
  assert.equal(mounted.instance.sandbox.window.localStorage.getItem("dsh-world-clock:currency"), "CNY")
  assert.equal(findPanel(tree), null, "переключение валюты не открывает панель")
})

test("подпись чат/папка переключает объём и запоминается", () => {
  const current = sessionRow("root", moneyView(1, 7), { mainView: 1, title: "Корень" })
  const other = sessionRow("other", moneyView(2, 14), { title: "Соседняя задача" })
  const store = fakeSessionStore(undefined, { rows: { root: current, other } })
  const mounted = mount({ t: (key) => key, __sessions: store, sessions: store })
  const caption = findScopeCaption(mounted.tree)
  assert.equal(textOf(caption), "scopeChat")
  caption.props.onClick()
  mounted.runtime.hookIndex = 0
  const tree = mounted.instance.exports.WorldClock({ t: (key) => key, sessions: store })
  assert.equal(textOf(findScopeCaption(tree)), "scopeFolder")
  assert.equal(textOf(findAmountNode(tree)), "≈ $3,00", "папка складывает обе задачи")
  assert.equal(mounted.instance.sandbox.window.localStorage.getItem("dsh-world-clock:scope"), "folder")
})

test("итог сессии: своя стоимость плюс все субагенты, каждый один раз", () => {
  const rows = {
    root: sessionRow("root", moneyView(0.18, 1.26), { mainView: 1 }),
    a: sessionRow("a", moneyView(0.02, 0.14), { parentId: "root", origin: "subagent", title: "Проверка" }),
    b: sessionRow("b", moneyView(0.03, 0.21), { parentId: "a", origin: "subagent", title: "Вложенный" }),
    other: sessionRow("other", moneyView(9, 63), { title: "Другая папка", cwd: "D:\\Other" })
  }
  const snapshot = { ids: Object.keys(rows), byId: rows }
  const balance = api.collectBalance(snapshot, { scope: "session", currency: "USD" })
  assert.equal(balance.amount, 0.23)
  assert.equal(balance.own, 0.18)
  assert.equal(balance.subagentsAmount, 0.05)
  assert.equal(balance.subagentsCount, 2)
  assert.deepEqual(Array.from(balance.subagents, (item) => item.title), ["Вложенный", "Проверка"])
  assert.equal(balance.scope, "session")
})

test("папка: свой чат и другие корни с тем же cwd, субагенты без двойного счёта", () => {
  const rows = {
    root: sessionRow("root", moneyView(1, 7), { mainView: 1, title: "Корень" }),
    child: sessionRow("child", moneyView(0.5, 3.5), { parentId: "root", origin: "subagent", title: "Субагент" }),
    same: sessionRow("same", moneyView(2, 14), { title: "Сосед" }),
    sameChild: sessionRow("sameChild", moneyView(0.25, 1.75), { parentId: "same", origin: "subagent", title: "Соседний субагент" }),
    outside: sessionRow("outside", moneyView(5, 35), { title: "Чужая папка", cwd: "D:\\Other" })
  }
  const snapshot = { ids: Object.keys(rows), byId: rows }
  const balance = api.collectBalance(snapshot, { scope: "folder", currency: "USD" })
  assert.equal(balance.amount, 3.75)
  assert.equal(balance.currentChat, 1.5)
  assert.equal(balance.otherChats, 2.25)
  assert.equal(balance.otherChatsCount, 1)
  assert.deepEqual(Array.from(balance.subagents, (item) => item.title), ["Субагент"], "в списке — субагенты текущего чата")
})

test("без cwd режим папки недоступен и не ломает показ", () => {
  const row = sessionRow("root", moneyView(1, 7), { mainView: 1, cwd: "" })
  const snapshot = { ids: ["root"], byId: { root: row } }
  const balance = api.collectBalance(snapshot, { scope: "folder", currency: "USD" })
  assert.equal(balance.scopeAvailable, false)
  assert.equal(balance.scope, "session")
  assert.equal(balance.amount, 1)
})

test("панель: общий итог и 5 субагентов, список прокручивается", () => {
  const rows = {
    root: sessionRow("root", moneyView(0.18, 1.26), { mainView: 1 })
  }
  const names = ["Альфа", "Бета", "Гамма", "Дельта", "Эпсилон"]
  const amounts = [0.5, 0.4, 0.3, 0.2, 0.1]
  names.forEach((name, index) => {
    rows["sub-" + index] = sessionRow("sub-" + index, moneyView(amounts[index], amounts[index] * 7), {
      parentId: "root",
      origin: "subagent",
      title: name
    })
  })
  const store = fakeSessionStore(undefined, { rows })
  const { tree, panel } = renderPanel(store)
  const list = findByClass(panel, "dshwc__subList")
  assert.ok(list, "список субагентов на месте")
  assert.equal(list.props.role, "list")
  assert.equal(list.props.tabIndex, 0)
  assert.equal(list.children.length, 5, "все строки в дереве")
  assert.equal(list.children[0].children[0].children[0], "Альфа", "сортировка по убыванию суммы")
  assert.equal(list.children[0].children[1].children[0], "$0,50")
  assert.equal(api.CSS.includes("max-height:72px"), true, "видны 3 строки по 24 px")
  assert.equal(api.CSS.includes("overflow-y:auto"), true)
  assert.equal(textOf(findAmountNode(tree)), "≈ $1,68")
})

test("субагент без данных показывается прочерком и считается missing", () => {
  const rows = {
    root: sessionRow("root", moneyView(1, 7), { mainView: 1 }),
    sub: sessionRow("sub", undefined, { parentId: "root", origin: "subagent", title: "Без лога" })
  }
  const balance = api.collectBalance({ ids: ["root", "sub"], byId: rows }, { scope: "session", currency: "USD" })
  assert.equal(balance.amount, 1)
  assert.equal(balance.subagentsCount, 1)
  assert.equal(balance.subagentsMissing, 1)
  assert.equal(balance.subagents[0].missing, true)
})

test("субагент есть в byId, но не в ids — всё равно учитывается", () => {
  const rows = {
    root: sessionRow("root", moneyView(1, 7), { mainView: 1 }),
    sub: sessionRow("sub", moneyView(0.5, 3.5), { parentId: "root", origin: "subagent", title: "Скрытый" })
  }
  const balance = api.collectBalance({ ids: ["root"], byId: rows }, { scope: "session", currency: "USD" })
  assert.equal(balance.amount, 1.5)
  assert.equal(balance.subagentsCount, 1)
})

test("панель без cwd: вкладка папки disabled", () => {
  const row = sessionRow("root", moneyView(1, 7), { mainView: 1, cwd: "" })
  const store = fakeSessionStore(undefined, { rows: { root: row } })
  const { panel } = renderPanel(store)
  const tabs = findByClass(panel, "dshwc__scopeTabs")
  assert.ok(tabs)
  assert.equal(tabs.children[1].props.disabled, true)
  assert.equal(tabs.children[1].props["aria-pressed"], false)
})

test("spendTooltip: итог, субагенты, курс, без токенов", () => {
  const store = fakeSessionStore(spendView())
  const balance = api.collectBalance(store.snapshot, { scope: "session", currency: "USD" })
  const tip = api.spendTooltip(balance, (key) => key)
  assert.match(tip, /\$0,18/)
  assert.match(tip, /rate/)
  assert.equal(api.formatRate(7), "7,00")
  assert.match(tip, /2026-10-10/)
  assert.equal(/Токены|tokens/.test(tip), false)
  assert.equal(api.spendTooltip(null, (key) => key).includes("noData"), true)
})

test("агрегат мемоизирован: тот же снапшот — тот же объект", () => {
  const store = fakeSessionStore(spendView())
  const mounted = mount({ t: (key) => key, __sessions: store, sessions: store })
  // Слот запоминания ищем по содержимому: номера хуков меняются при правках
  // компонента, а форма кэша — нет.
  const slotOf = (runtime) =>
    Object.keys(runtime.state)
      .map((key) => runtime.state[key])
      .find((value) => value && typeof value === "object" && value.value && typeof value.value.amount !== "undefined")
  const first = slotOf(mounted.runtime).value
  mounted.runtime.hookIndex = 0
  mounted.instance.exports.WorldClock({ t: (key) => key, sessions: store })
  assert.equal(slotOf(mounted.runtime).value, first)
})

test("CSS: строка баланса, вкладки и список субагентов", () => {
  for (const selector of [
    ".dshwc__stack",
    ".dshwc__meter",
    ".dshwc__check",
    ".dshwc__amount",
    ".dshwc__cur",
    ".dshwc__scopeCaption",
    ".dshwc__scopeTabs",
    ".dshwc__subList",
    ".dshwc__subRow",
    ".dshwc__panel"
  ]) {
    assert.ok(api.CSS.includes(selector), selector)
  }
  assert.ok(api.CSS.includes('data-side="up"'), "панель умеет раскрываться вверх")
  assert.ok(api.CSS.includes('data-side="down"'), "и вниз")
  assert.ok(api.CSS.includes("pointer-events:auto"), "панель принимает клики")
})

//#region города, настройки, токены, отчёт

/** Объект из песочницы плагина — в обычный объект этого процесса. */
function plain(value) {
  return JSON.parse(JSON.stringify(value))
}

/** Шапка с чужими контролами справа: по ним считается свободная полоса. */
function fakeHeader(rect, items) {
  const children = items.map((item) => ({
    getBoundingClientRect: () => item,
    children: [],
    parentElement: null
  }))
  const header = {
    getBoundingClientRect: () => rect,
    querySelectorAll: (selector) => (String(selector) === "*" ? children : []),
    children: []
  }
  return header
}

test("каталог городов: уникальные id, зоны принимает Intl, три названия", () => {
  const catalog = api.CITY_CATALOG
  assert.ok(catalog.length >= 20, "городов достаточно")
  const ids = new Set()
  for (const city of catalog) {
    assert.equal(ids.has(city.id), false, `id ${city.id} повторяется`)
    ids.add(city.id)
    assert.match(city.timeZone, /^[A-Za-z]+\/[A-Za-z_]+$/, `зона ${city.id}`)
    assert.doesNotThrow(() => new Intl.DateTimeFormat("en-GB", { timeZone: city.timeZone }), `Intl знает ${city.id}`)
    for (const lang of ["ru", "en", "zh"]) {
      assert.ok(city.names[lang], `${city.id}: нет названия ${lang}`)
    }
    assert.ok(city.accent, `${city.id}: нет цвета`)
    assert.equal(typeof city.fallbackOffsetMin, "number")
  }
  assert.equal(api.cityById("moscow").timeZone, "Europe/Moscow")
  assert.equal(api.cityById("нет-такого").id, "moscow", "неизвестный id падает в первый город")
})

test("город: по умолчанию Москва и Пекин, выбор хранится, мусор не принимается", () => {
  const instance = loadPlugin()
  const storage = instance.sandbox.window.localStorage
  assert.equal(instance.exports.__testing.readCityPreference(1), "moscow")
  assert.equal(instance.exports.__testing.readCityPreference(2), "beijing")
  const write = instance.exports.__testing.writeCityPreference
  const read = instance.exports.__testing.readCityPreference
  write(1, "tokyo")
  assert.equal(read(1), "tokyo")
  write(2, "almaty")
  assert.equal(read(2), "almaty")
  write(1, "абракадабра")
  assert.equal(read(1), "tokyo", "мусор не перезаписал выбор")
  assert.equal(storage.getItem("dsh-world-clock:city-1"), "tokyo")
})

test("галочка баланса: по умолчанию включена, выключается и хранится", () => {
  const instance = loadPlugin()
  const testing = instance.exports.__testing
  assert.equal(testing.readBalancePreference(), true)
  testing.writeBalancePreference(false)
  assert.equal(testing.readBalancePreference(), false)
  testing.writeBalancePreference(true)
  assert.equal(testing.readBalancePreference(), true)
})

test("токены: по умолчанию выключены, выбор хранится, мусор не принимается", () => {
  const instance = loadPlugin()
  const testing = instance.exports.__testing
  const storage = instance.sandbox.window.localStorage
  assert.deepEqual(plain(testing.readTokenPreference()), { input: false, cache: false, output: false })
  testing.writeTokenPreference({ input: true, cache: true, output: false })
  assert.deepEqual(plain(testing.readTokenPreference()), { input: true, cache: true, output: false })
  assert.equal(testing.anyTokenKind({ input: true, cache: false, output: false }), true)
  assert.equal(testing.anyTokenKind({ input: false, cache: false, output: false }), false)
  storage.setItem("dsh-world-clock:tokens", "{не json")
  assert.deepEqual(plain(testing.readTokenPreference()), { input: false, cache: false, output: false })
  storage.setItem("dsh-world-clock:tokens", JSON.stringify({ input: "да", output: 1 }))
  assert.deepEqual(plain(testing.readTokenPreference()), { input: false, cache: false, output: false })
})

test("формат токенов: тысячи, миллионы, запятая", () => {
  assert.equal(api.formatTokenCount(0), "0")
  assert.equal(api.formatTokenCount(987), "987")
  assert.equal(api.formatTokenCount(12345), "12,3k")
  assert.equal(api.formatTokenCount(1234567), "1,23M")
})

test("строка токенов: только выбранные виды и через разделитель", () => {
  const tokens = { uncachedInput: 12000, cacheRead: 3000, cacheWrite: 1000, output: 500 }
  const translate = (key) => key
  assert.equal(api.tokenText(tokens, { input: true, cache: false, output: true }, translate), "tokenInShort 12k · tokenOutShort 500")
  assert.equal(api.tokenText(tokens, { input: false, cache: true, output: false }, translate), "tokenCacheShort 4k")
  assert.equal(api.tokenText(tokens, { input: false, cache: false, output: false }, translate), "")
})

test("свободная полоса шапки: правый предел — левый край чужих контролов", () => {
  const columnBox = { left: 280, top: 0, width: 800, height: 700 }
  const header = fakeHeader({ left: 280, top: 0, width: 800, height: 76 }, [
    { left: 300, top: 20, width: 200, height: 20 },
    { left: 900, top: 20, width: 60, height: 24 },
    { left: 966, top: 20, width: 40, height: 24 },
    { left: 1012, top: 20, width: 30, height: 24 },
    { left: 1046, top: 20, width: 24, height: 24 }
  ])
  const column = {
    querySelectorAll: (selector) => (String(selector) === "header" ? [header] : [])
  }
  const slot = api.headerSlot(column, columnBox)
  assert.ok(slot, "полоса найдена")
  assert.equal(slot.top, 0)
  assert.equal(slot.height, 48, "полоса по первому ряду: 44 + 4")
  assert.equal(slot.right, 900 - 10 - 280, "справа отступ до всей группы контролов")
  assert.equal(slot.left, 300 + 200 + 10 - 280, "слева — от заголовка")
})

test("двухрядная шапка: часы встают вровень с заголовком, а не с вкладками", () => {
  const columnBox = { left: 0, top: 0, width: 900, height: 600 }
  const header = fakeHeader({ left: 0, top: 0, width: 900, height: 76 }, [
    { left: 20, top: 12, width: 220, height: 20 },
    { left: 700, top: 12, width: 60, height: 22 },
    { left: 768, top: 12, width: 24, height: 22 },
    { left: 20, top: 46, width: 90, height: 18 }
  ])
  const column = { querySelectorAll: () => [header] }
  const slot = api.headerSlot(column, columnBox)
  assert.ok(slot.height < 76, "полоса ниже всей шапки")
  assert.ok(slot.height >= 30, "но не меньше строки")
  assert.ok(slot.height <= 40, `полоса по первому ряду, получилось ${slot.height}`)
})

test("свободная полоса шапки: без контролов остаётся правый край", () => {  const columnBox = { left: 0, top: 0, width: 400, height: 300 }
  const header = fakeHeader({ left: 0, top: 0, width: 400, height: 60 }, [])
  const column = { querySelectorAll: () => [header] }
  const slot = api.headerSlot(column, columnBox)
  assert.equal(slot.right, 400 - 12)
  assert.equal(slot.height, 60)
})

test("замер места отдаёт полосу шапки", () => {
  const shell = fakeShell()
  const seat = api.measureSeat(shell.root)
  assert.equal(seat.headHeight, 76)
  assert.equal(seat.headBottom, 76)
  assert.equal(seat.headTop, 0)
  assert.ok(seat.headRight > 0)
})

test("рендер в шапке: одна строка, компактная плашка, без смещения", () => {
  const seat = { ...COLUMN_SEAT, headTop: 0, headHeight: 76, headLeft: 12, headRight: 420, headBottom: 76 }
  const mounted = mountInColumn({ t: (key) => key, anchor: "header" }, seat)
  const stack = findStack(mounted.tree)
  assert.equal(stack.props["data-anchor"], "header")
  assert.match(findButton(mounted.tree).props.className, /dshwc__pill--mini/)
  const rows = findButton(mounted.tree).children[0]
  assert.equal(rows.length, 1, "в шапке один город")
  assert.equal(rows[0].children[1].children[0], "Москва")
  assert.equal(rows[0].children[3], null, "смещение UTC в шапке не печатается")
  assert.equal(stack.props.style.height, "76px")
  assert.equal(stack.props.style.top, "0px")
})

test("рендер в углу: два города из настроек", () => {
  const mounted = mount({ t: (key) => key }, (runtime, sandbox) => {
    sandbox.window.localStorage.setItem("dsh-world-clock:city-2", "tokyo")
  })
  const rows = findButton(mounted.tree).children[0]
  assert.equal(rows.length, 2)
  assert.equal(rows[0].children[1].children[0], "Москва")
  assert.equal(rows[1].children[1].children[0], "Токио")
})

test("совпадение городов не дублирует строку", () => {
  const mounted = mount({ t: (key) => key }, (runtime, sandbox) => {
    sandbox.window.localStorage.setItem("dsh-world-clock:city-2", "moscow")
  })
  assert.equal(findButton(mounted.tree).children[0].length, 1)
})

test("галочка баланса выключает строку, правый клик открывает настройки", () => {
  const store = fakeSessionStore(spendView())
  const mounted = mount({ t: (key) => key, __sessions: store, sessions: store }, (runtime, sandbox) => {
    sandbox.window.localStorage.setItem("dsh-world-clock:balance", "0")
  })
  assert.equal(findMeter(mounted.tree), null, "строки баланса нет")

  const button = findButton(mounted.tree)
  button.props.onContextMenu({ preventDefault() {} })
  mounted.runtime.hookIndex = 0
  const tree = mounted.instance.exports.WorldClock({ t: (key) => key, sessions: store })
  const panel = findPanel(tree)
  assert.ok(panel, "панель открылась правым кликом")
  assert.equal(panel.props["data-mode"], "settings")
})

test("кнопка ▶ возвращает к балансу, даже если панель была в настройках", () => {
  const store = fakeSessionStore(spendView())
  const props = { t: (key) => key, __sessions: store, sessions: store }
  const mounted = mount(props)
  const render = () => {
    mounted.runtime.hookIndex = 0
    return mounted.instance.exports.WorldClock({ t: props.t, sessions: store })
  }

  // Правый клик — настройки; ▶ при открытых настройках переключает на баланс.
  findButton(mounted.tree).props.onContextMenu({ preventDefault() {} })
  let tree = render()
  assert.equal(findPanel(tree).props["data-mode"], "settings", "правый клик открыл настройки")

  findMeter(tree).children[0].props.onClick()
  tree = render()
  assert.equal(findPanel(tree).props["data-mode"], "balance", "▶ вернул к балансу")
  assert.ok(findPanel(tree), "панель осталась открытой")

  // Закрыли крестиком и нажали ▶ — тоже баланс, а не прошлые настройки.
  const iconButtons = findAllBy(tree, (n) => n.type === "button" && n.props && n.props.className === "dshwc__iconBtn")
  assert.equal(iconButtons.length, 2, "шестерня и крестик")
  iconButtons[1].props.onClick()
  tree = render()
  assert.equal(findPanel(tree), null, "крестик закрыл панель")

  findMeter(tree).children[0].props.onClick()
  tree = render()
  assert.equal(findPanel(tree).props["data-mode"], "balance", "после закрытия ▶ снова баланс")
})

test("токены в строке: выбранные виды появляются под суммой", () => {
  const view = moneyView(0.18, 1.26)
  view.tokens = { uncachedInput: 12000, cacheRead: 3000, cacheWrite: 0, output: 800 }
  const store = fakeSessionStore(view)
  const mounted = mount({ t: (key) => key, __sessions: store, sessions: store }, (runtime, sandbox) => {
    sandbox.window.localStorage.setItem("dsh-world-clock:tokens", JSON.stringify({ input: true, cache: false, output: true }))
  })
  const meter = findMeter(mounted.tree)
  const body = meter.children[1]
  assert.equal(body.children.length, 3, "сумма, подпись объёма, токены")
  assert.match(textOf(body.children[2]), /12k/)
  assert.match(textOf(body.children[2]), /800/)
  assert.equal(/кеш|tokenCacheShort/.test(textOf(body.children[2])), false)
})

test("collectBalance: токены по задаче, субагентам и провайдерам", () => {
  const root = moneyView(1, 7)
  root.tokens = { uncachedInput: 1000, cacheRead: 200, cacheWrite: 0, output: 50 }
  root.providers[0].tokens = { uncachedInput: 1000, cacheRead: 200, cacheWrite: 0, output: 50 }
  const sub = moneyView(0.5, 3.5)
  sub.tokens = { uncachedInput: 400, cacheRead: 0, cacheWrite: 0, output: 10 }
  sub.providers[0].tokens = { uncachedInput: 400, cacheRead: 0, cacheWrite: 0, output: 10 }
  const rows = {
    root: sessionRow("root", root, { mainView: 1 }),
    sub: sessionRow("sub", sub, { parentId: "root", origin: "subagent", title: "Помощник" })
  }
  const balance = api.collectBalance({ ids: ["root"], byId: rows }, { scope: "session", currency: "USD" })
  assert.deepEqual(plain(balance.tokens), { uncachedInput: 1400, cacheRead: 200, cacheWrite: 0, output: 60 })
  assert.deepEqual(plain(balance.ownTokens), { uncachedInput: 1000, cacheRead: 200, cacheWrite: 0, output: 50 })
  assert.deepEqual(plain(balance.subagentsTokens), { uncachedInput: 400, cacheRead: 0, cacheWrite: 0, output: 10 })
  assert.deepEqual(plain(balance.subagents[0].tokens), { uncachedInput: 400, cacheRead: 0, cacheWrite: 0, output: 10 })
  assert.deepEqual(plain(balance.providers[0].tokens), { uncachedInput: 1400, cacheRead: 200, cacheWrite: 0, output: 60 })
})

test("панель: строки токенов у задачи, субагентов и провайдеров", () => {
  const root = moneyView(1, 7)
  root.tokens = { uncachedInput: 1000, cacheRead: 200, cacheWrite: 0, output: 50 }
  root.providers[0].tokens = { uncachedInput: 1000, cacheRead: 200, cacheWrite: 0, output: 50 }
  const sub = moneyView(0.5, 3.5)
  sub.tokens = { uncachedInput: 400, cacheRead: 0, cacheWrite: 0, output: 10 }
  sub.providers[0].tokens = { uncachedInput: 400, cacheRead: 0, cacheWrite: 0, output: 10 }
  const rows = {
    root: sessionRow("root", root, { mainView: 1 }),
    sub: sessionRow("sub", sub, { parentId: "root", origin: "subagent", title: "Помощник" })
  }
  const store = fakeSessionStore(undefined, { rows })
  const mounted = mount({ t: (key) => key, __sessions: store, sessions: store }, (runtime, sandbox) => {
    sandbox.window.localStorage.setItem("dsh-world-clock:tokens", JSON.stringify({ input: true, cache: true, output: true }))
  })
  findMeter(mounted.tree).children[0].props.onClick()
  mounted.runtime.hookIndex = 0
  const tree = mounted.instance.exports.WorldClock({ t: (key) => key, sessions: store })
  const panel = findPanel(tree)
  const own = findByClass(panel, "dshwc__lineTokens")
  assert.ok(own, "токены у своей сессии")
  assert.match(textOf(own), /tokenInShort 1k/)
  const subTokens = findByClass(panel, "dshwc__subTokens")
  assert.ok(subTokens, "токены у субагента")
  assert.match(textOf(subTokens), /400/)
})

test("настройки: два селекта городов, галочка баланса и три вида токенов", () => {
  const translate = (key) => key
  const children = api.settingsPanel(
    translate,
    { cityHeader: "moscow", citySecond: "tokyo", showBalance: true, kinds: { input: true, cache: false, output: false } },
    { onMode() {}, onClose() {}, onCity() {}, onBalance() {}, onKinds() {} }
  )
  const selects = []
  const checkboxes = []
  const walk = (node) => {
    if (!node || typeof node !== "object") return
    if (Array.isArray(node)) return node.forEach(walk)
    if (node.type === "select") selects.push(node)
    if (node.type === "input" && node.props && node.props.type === "checkbox") checkboxes.push(node)
    ;(node.children || []).forEach(walk)
  }
  children.forEach(walk)
  assert.equal(selects.length, 2, "два селекта")
  assert.equal(selects[0].children[0].length, api.CITY_CATALOG.length)
  assert.equal(checkboxes.length, 4, "баланс + три вида токенов")
  assert.equal(checkboxes[0].props.checked, true, "галочка баланса включена")
  assert.equal(checkboxes[1].props.checked, true, "вход без кеша включён")
})

test("настройки: смена города и видов токенов доходит до колбэков", () => {
  const calls = []
  const children = api.settingsPanel(
    (key) => key,
    { cityHeader: "moscow", citySecond: "beijing", showBalance: true, kinds: { input: false, cache: false, output: false } },
    {
      onCity: (slot, id) => calls.push(["city", slot, id]),
      onKinds: (next) => calls.push(["kinds", next]),
      onBalance: (value) => calls.push(["balance", value])
    }
  )
  const selects = []
  const checkboxes = []
  const walk = (node) => {
    if (!node || typeof node !== "object") return
    if (Array.isArray(node)) return node.forEach(walk)
    if (node.type === "select") selects.push(node)
    if (node.type === "input" && node.props && node.props.type === "checkbox") checkboxes.push(node)
    ;(node.children || []).forEach(walk)
  }
  children.forEach(walk)
  selects[0].props.onChange({ target: { value: "tokyo" } })
  assert.deepEqual(calls[0], ["city", 1, "tokyo"])

  checkboxes[2].props.onChange({ target: { checked: true } })
  const kindsCall = calls.find((call) => call[0] === "kinds")
  assert.ok(kindsCall, "виды токенов переданы")
  assert.equal(kindsCall[1].cache, true)
})

test("настройки: провайдеры задачи, ключей вводить некуда", () => {
  const children = api.settingsPanel(
    (key) => key,
    {
      cityHeader: "moscow",
      citySecond: "tokyo",
      showBalance: true,
      kinds: { input: true, cache: false, output: false },
      providers: [
        { id: "deepseek-account", amount: 1.5 },
        { id: "qcode", amount: 0.25 }
      ],
      currency: "USD"
    },
    { onMode() {}, onClose() {} }
  )
  const text = children.map(textOf).join("")
  assert.match(text, /providers/, "заголовок раздела провайдеров")
  assert.match(text, /DeepSeek · аккаунт/, "провайдер аккаунта назван по-человечески")
  assert.match(text, /qcode/, "сторонний провайдер из профиля")
  assert.match(text, /\$1,50/, "сумма провайдера в валюте показа")
  assert.match(text, /providersKeys/, "подсказка, где живут ключи")

  const inputs = findAllBy(children, (node) => node.type === "input")
  assert.equal(inputs.length, 4, "только галочки: баланс и три вида токенов")
  assert.ok(
    inputs.every((node) => node.props.type === "checkbox"),
    "ни одного поля для API-ключа: часам он не нужен"
  )
})

test("настройки без провайдеров: строка «запросов ещё не было»", () => {
  const children = api.settingsPanel(
    (key) => key,
    { cityHeader: "moscow", citySecond: "tokyo", showBalance: true, kinds: { input: true, cache: true, output: true } },
    {}
  )
  const text = children.map(textOf).join("")
  assert.match(text, /providersEmpty/)
  const values = findAllBy(children, (node) => node.props && node.props.className === "dshwc__lineValue")
  assert.equal(values.length, 0, "сумм без провайдеров нет")
})

test("отчёт: строки по задачам, субагентам и провайдерам", () => {
  const root = moneyView(1, 7)
  root.tokens = { uncachedInput: 1000, cacheRead: 200, cacheWrite: 0, output: 50 }
  root.providers[0].tokens = { uncachedInput: 1000, cacheRead: 200, cacheWrite: 0, output: 50 }
  const sub = moneyView(0.5, 3.5)
  sub.tokens = { uncachedInput: 400, cacheRead: 0, cacheWrite: 0, output: 10 }
  sub.providers[0].tokens = { uncachedInput: 400, cacheRead: 0, cacheWrite: 0, output: 10 }
  const other = moneyView(2, 14)
  other.tokens = { uncachedInput: 5000, cacheRead: 0, cacheWrite: 0, output: 100 }
  other.providers[0].tokens = { uncachedInput: 5000, cacheRead: 0, cacheWrite: 0, output: 100 }
  const rows = {
    root: sessionRow("root", root, { mainView: 1, title: "Основная" }),
    sub: sessionRow("sub", sub, { parentId: "root", origin: "subagent", title: "Помощник" }),
    other: sessionRow("other", other, { title: "Соседняя" })
  }
  const report = api.buildReport({ ids: ["root", "other"], byId: rows }, { currency: "USD" })
  assert.equal(report.chats.length, 2, "два чата в папке")
  assert.equal(report.chats[0].title, "Соседняя", "сортировка по стоимости")
  assert.equal(report.totals.amount, 3.5)
  assert.equal(report.totals.subagents, 1)
  assert.deepEqual(plain(report.totals.tokens), { uncachedInput: 6400, cacheRead: 200, cacheWrite: 0, output: 160 })

  const table = api.reportRows(report)
  assert.equal(table.length, 3, "чат, субагент и соседний чат")
  assert.equal(table.filter((row) => row[0] === "subagent").length, 1)
})

test("отчёт: markdown, csv и xlsx собираются из одних данных", () => {
  const rows = {
    root: sessionRow("root", moneyView(1, 7), { mainView: 1, title: "Основная" }),
    sub: sessionRow("sub", moneyView(0.5, 3.5), { parentId: "root", origin: "subagent", title: "Помощник" })
  }
  const report = api.buildReport({ ids: ["root"], byId: rows }, { currency: "USD" })
  const translate = (key) => key

  const md = api.reportMarkdown(report, translate)
  assert.match(md, /^# reportTitle/)
  assert.match(md, /\| reportKind \| reportSubject \| id \|/)
  assert.match(md, /Помощник/)
  assert.match(md, /reportTotal/)

  const csv = api.reportCsv(report, translate)
  const lines = csv.split("\r\n")
  assert.match(lines[0], /^"reportKind";/)
  assert.equal(lines.length, 4, "заголовок, чат, субагент, итог")
  assert.match(csv, /"Помощник"/)

  const book = api.reportXlsx(report, translate)
  assert.ok(ArrayBuffer.isView(book), "книга — байты")
  assert.equal(book[0], 0x50, "сигнатура zip: PK")
  assert.equal(book[1], 0x4b)
  const text = Buffer.from(book).toString("latin1")
  assert.match(text, /xl\/workbook\.xml/)
  assert.match(text, /xl\/worksheets\/sheet1\.xml/)
})

test("отчёт без проекции: null вместо пустой таблицы", () => {
  const store = fakeSessionStore(undefined)
  assert.equal(api.buildReport(store.snapshot, { currency: "USD" }), null)
})

test("имя файла отчёта: папка и дата, без запрещённых символов", () => {
  const name = api.reportFileName({ folderName: "dsh world:clock" }, "md")
  assert.match(name, /^world-clock-dsh-world-clock-\d{4}-\d{2}-\d{2}-\d{4}\.md$/)
})

test("панель отчёта: текст и три кнопки выгрузки", () => {
  const children = api.reportPanel(
    (key) => key,
    { report: { text: "# Отчёт", folderName: "Папка", folderKey: "d:/папка" } },
    { onDownload() {}, onMode() {}, onClose() {} }
  )
  const pre = children.find((child) => child && child.type === "pre")
  assert.ok(pre, "текст отчёта в панели")
  assert.equal(pre.children[0], "# Отчёт")
  const buttons = []
  const walk = (node) => {
    if (!node || typeof node !== "object") return
    if (Array.isArray(node)) return node.forEach(walk)
    if (node.type === "button") buttons.push(node)
    ;(node.children || []).forEach(walk)
  }
  children.forEach(walk)
  assert.ok(buttons.length >= 4, "крестик, md, csv, xlsx и возврат")
})

//#endregion


if (failures > 0) {
  console.log(`\n${failures} проверок не прошло`)
  process.exit(1)
}
console.log("\nвсе проверки прошли")
