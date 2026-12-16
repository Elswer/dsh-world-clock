/**
 * Проверка хостовой половины без DSH: регистрация проекции в фейковом реестре,
 * свёртка синтетического лога и вид, который уезжает клиенту.
 *
 * Запуск: node test/projection.test.mjs
 */

import assert from "node:assert/strict"

import {
  DEFAULT_CONFIG,
  PROJECTION_KEY,
  STATE_VERSION,
  apply,
  createProjectionDefinition,
  normalizeConfig,
} from "../lib/index.js"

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

/** Пекинское время → UTC-миллисекунды. */
function beijing(year, month, day, hour, minute = 0) {
  return Date.UTC(year, month - 1, day, hour - 8, minute, 0, 0)
}

const OFFPEAK_AT = beijing(2026, 11, 23, 20)

function headerEvent(seq, provider, model) {
  return { type: "request/header", seq, time: OFFPEAK_AT, data: { header: { config: { provider, model } } } }
}

function messageEvent(seq, usage, turn, step) {
  return { type: "assistant/message", seq, time: OFFPEAK_AT, data: { turn, step, usage } }
}

/** Минимальный контекст Cordis: inject и logger. */
function fakeContext(options = {}) {
  const registered = []
  const warnings = []
  const ctx = {
    logger: {
      warn(message) {
        warnings.push(message)
      },
    },
    inject(services, factory) {
      if (options.noInject) return
      const list = Array.isArray(services) ? services : [services]
      if (options.missing && list.some((name) => options.missing.includes(name))) return
      const child = {
        get: () => undefined,
      }
      if (list.includes("sessionProjections")) child.sessionProjections = options.registry ?? { register: (definition) => registered.push(definition) }
      factory(child)
    },
  }
  return { ctx, registered, warnings }
}

//#region конфигурация

test("конфигурация по умолчанию совпадает с DEFAULT_CONFIG", () => {
  assert.deepEqual(normalizeConfig(undefined), { ...DEFAULT_CONFIG })
  assert.deepEqual(normalizeConfig(null), { ...DEFAULT_CONFIG })
})

test("конфигурация: прайс переопределяет цены, мусор превращается в пустой прайс", () => {
  assert.deepEqual(normalizeConfig({ prices: { "my-model": { cacheHit: 1, cacheMiss: 2, output: 3 } } }).prices, {
    "my-model": { cacheHit: 1, cacheMiss: 2, output: 3 }
  })
  assert.deepEqual(normalizeConfig({ prices: "nope" }).prices, {})
  assert.deepEqual(normalizeConfig({ prices: [] }).prices, {})
  assert.deepEqual(normalizeConfig({ prices: null }).prices, {})
})

test("конфигурация: курс проверяется и чинится", () => {
  assert.equal(normalizeConfig(undefined).cnyPerUsd, 7)
  assert.equal(normalizeConfig({ cnyPerUsd: 7.2 }).cnyPerUsd, 7.2)
  assert.equal(normalizeConfig({ cnyPerUsd: 0 }).cnyPerUsd, 7)
  assert.equal(normalizeConfig({ cnyPerUsd: -1 }).cnyPerUsd, 7)
  assert.equal(normalizeConfig({ cnyPerUsd: "7" }).cnyPerUsd, 7)
  assert.equal(normalizeConfig({ cnyPerUsd: Number.NaN }).cnyPerUsd, 7)
})

//#endregion

//#region регистрация

test("apply регистрирует проекцию с ожидаемым ключом и версией", () => {
  const { ctx, registered } = fakeContext()
  apply(ctx, undefined)
  assert.equal(registered.length, 1)
  assert.equal(registered[0].key, PROJECTION_KEY)
  assert.equal(registered[0].stateVersion, STATE_VERSION)
})

test("apply без реестра не падает и не пишет предупреждений", () => {
  const { ctx, registered, warnings } = fakeContext({ missing: ["sessionProjections"] })
  apply(ctx, undefined)
  assert.equal(registered.length, 0)
  assert.deepEqual(warnings, [])
})

test("apply без ctx и без inject не падает", () => {
  assert.doesNotThrow(() => apply(null))
  assert.doesNotThrow(() => apply(undefined))
  const warnings = []
  const ctx = { logger: { warn: (message) => warnings.push(message) } }
  assert.doesNotThrow(() => apply(ctx, undefined))
  assert.equal(warnings.length, 1, "отсутствие inject объяснено в логе, а не проглочено")
})

test("ошибка реестра ловится и попадает в лог", () => {
  const { ctx, warnings } = fakeContext({
    registry: {
      register() {
        throw new Error("boom")
      },
    },
  })
  apply(ctx, undefined)
  assert.equal(warnings.length, 1)
  assert.match(warnings[0], /проекция не зарегистрирована/)
})

test("отклонённая асинхронная регистрация не роняет плагин", async () => {
  const warnings = []
  const ctx = {
    logger: { warn: (message) => warnings.push(message) },
    inject(services, factory) {
      factory({ sessionProjections: { register: () => Promise.reject(new Error("conflict")) } })
    },
  }
  assert.doesNotThrow(() => apply(ctx, undefined))
  await new Promise((resolve) => setTimeout(resolve, 0))
  assert.equal(warnings.length, 1)
  assert.match(warnings[0], /проекция отклонена/)
})

//#endregion

//#region свёртка и вид

/** Определение с собственной конфигурацией — как в проде, но без реестра. */
function definition(config = null) {
  return createProjectionDefinition(() => normalizeConfig(config), new WeakMap())
}

test("вид: пустая сессия помечена waiting и без провайдеров", () => {
  const def = definition()
  const state = def.init({ id: "s1" }, 0)
  const view = def.wire.view(state)
  assert.equal(view.sessionId, "s1")
  assert.equal(view.waiting, true)
  assert.deepEqual(view.providers, [])
  assert.deepEqual(view.costByCurrency, {})
  assert.deepEqual(view.displayCostByCurrency, {})
  assert.equal(view.cnyPerUsd, 7)
  assert.deepEqual(view.unconverted, [])
  assert.deepEqual(view.tokens, { uncachedInput: 0, cacheRead: 0, cacheWrite: 0, output: 0 })
  assert.equal(typeof view.prices, "string")
})

test("вид: расход и две валюты, токены по видам", () => {
  const def = definition()
  let state = def.init({ id: "s1" }, 0)
  state = def.apply(state, headerEvent(0, "deepseek-account", "deepseek-flash"))
  state = def.apply(state, messageEvent(1, { inputTokens: 1e6, outputTokens: 0 }, 1, 1))
  const view = def.wire.view(state)

  assert.equal(view.waiting, false)
  assert.equal(view.costByCurrency.CNY, 1)
  assert.deepEqual(view.displayCostByCurrency, { USD: 0.15, CNY: 1 })
  assert.equal(view.providers.length, 1)
  assert.equal(view.providers[0].id, "deepseek-account")
  assert.deepEqual(view.providers[0].displayCostByCurrency, { USD: 0.15, CNY: 1 })
  assert.deepEqual(view.providers[0].tokens, { uncachedInput: 1e6, cacheRead: 0, cacheWrite: 0, output: 0 })
  assert.deepEqual(view.tokens, { uncachedInput: 1e6, cacheRead: 0, cacheWrite: 0, output: 0 })
  assert.deepEqual(view.models, ["deepseek-flash"])
  assert.deepEqual(view.unpriced, [])
  assert.ok(view.at > 0)
})

test("вид: одинаковое состояние — тот же объект, новое — новый", () => {
  const def = definition()
  let state = def.init({ id: "s1" }, 0)
  const first = def.wire.view(state)
  assert.equal(def.wire.view(state), first, "тот же state должен давать тот же view")

  state = def.apply(state, headerEvent(0, "deepseek-account", "deepseek-flash"))
  const second = def.wire.view(state)
  assert.notEqual(second, first)
  assert.equal(def.wire.view(state), second)
})

test("вид: унаследованный fork не приносит чужих денег", () => {
  const def = definition()
  let state = def.init({ id: "s1" }, 1)
  state = def.apply(state, messageEvent(0, { inputTokens: 1e6 }, 1, 1))
  const view = def.wire.view(state)
  assert.equal(view.waiting, true)
  assert.deepEqual(view.costByCurrency, {})
})

test("вид: переопределение цены из конфигурации учитывается", () => {
  const def = definition({ prices: { "deepseek-flash": { cacheHit: 0, cacheMiss: 10, output: 0 } } })
  let state = def.init({ id: "s1" }, 0)
  state = def.apply(state, headerEvent(0, "deepseek-account", "deepseek-flash"))
  state = def.apply(state, messageEvent(1, { inputTokens: 1e6 }, 1, 1))
  assert.equal(def.wire.view(state).costByCurrency.CNY, 10)
})

test("вид: неизвестная модель попадает в unpriced и не даёт денег", () => {
  const def = definition()
  let state = def.init({ id: "s1" }, 0)
  state = def.apply(state, headerEvent(0, "local", "mystery-model-1"))
  state = def.apply(state, messageEvent(1, { inputTokens: 1e6 }, 1, 1))
  const view = def.wire.view(state)
  assert.deepEqual(view.costByCurrency, {})
  assert.deepEqual(view.unpriced, ["mystery-model-1"])
})

test("реестр видит вид как обычный JSON-объект", () => {
  const def = definition()
  const state = def.apply(def.init({ id: "s1" }, 0), headerEvent(0, "deepseek-account", "deepseek-flash"))
  const view = def.wire.view(state)
  assert.doesNotThrow(() => JSON.parse(JSON.stringify(view)))
  assert.equal(def.stateSchema.parse(state), state)
  assert.equal(def.wire.viewSchema.parse(view), view)
})

//#endregion

if (failures > 0) {
  console.log(`\n${failures} проверок упало`)
  process.exit(1)
}
console.log("\nвсе проверки проекции прошли")
