/**
 * Проверка счёта токенов и денег на синтетических логах.
 *
 * Запуск: node test/usage.test.mjs
 */

import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"

import {
  applyEvent,
  bucketsOf,
  foldUsage,
  initState,
  lastUsageFromStream,
  phaseOfModel,
  summarizeUsage,
  usageSampleOf,
} from "../lib/usage.js"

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

const here = dirname(fileURLToPath(import.meta.url))
const usageSource = readFileSync(join(here, "..", "lib", "usage.js"), "utf8")

/** Пекинское время → UTC-миллисекунды. */
function beijing(year, month, day, hour, minute = 0) {
  return Date.UTC(year, month - 1, day, hour - 8, minute, 0, 0)
}

/** Будний день в пике и вне пика — фиксированные моменты, чтобы тест не плавал. */
const PEAK_AT = beijing(2026, 11, 23, 10)
const OFFPEAK_AT = beijing(2026, 11, 23, 20)

/** Событие-заголовок запроса: провайдер и модель. */
function headerEvent(seq, provider, model, at = OFFPEAK_AT) {
  return { type: "request/header", seq, time: at, data: { header: { config: { provider, model } } } }
}

/** Событие-ответ с usage. */
function messageEvent(seq, usage, turn, step, at = OFFPEAK_AT) {
  return { type: "assistant/message", seq, time: at, data: { turn, step, usage } }
}

/** Событие-ответ с usage внутри стрима. */
function streamEvent(seq, usage, turn, step, at = OFFPEAK_AT) {
  return {
    type: "assistant/message",
    seq,
    time: at,
    data: { turn, step, stream: [{ type: "chunk", chunk: { type: "text", text: "…" } }, { type: "chunk", chunk: { type: "usage", usage } }] }
  }
}

const USAGE_A = { inputTokens: 1e6, cacheReadTokens: 0, cacheWriteTokens: 0, outputTokens: 0 }
const USAGE_B = { inputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0, outputTokens: 1e6 }

//#region бакеты и образцы

test("bucketsOf: отрицательные и мусорные значения не проходят", () => {
  assert.deepEqual(bucketsOf({ inputTokens: -5, cacheReadTokens: "10", cacheWriteTokens: NaN, outputTokens: 3 }), {
    uncachedInputTokens: 0,
    cacheReadTokens: 0,
    cacheWriteTokens: 0,
    outputTokens: 3,
  })
})

test("lastUsageFromStream: берётся последний usage-чанк", () => {
  const first = { type: "chunk", chunk: { type: "usage", usage: { inputTokens: 1 } } }
  const second = { type: "chunk", chunk: { type: "usage", usage: { inputTokens: 2 } } }
  assert.deepEqual(lastUsageFromStream([first, second]), { inputTokens: 2 })
  assert.equal(lastUsageFromStream([]), undefined)
  assert.equal(lastUsageFromStream(null), undefined)
})

test("usageSampleOf: assistant/message предпочитает своё поле usage", () => {
  const sample = usageSampleOf({
    type: "assistant/message",
    data: { turn: 1, step: 2, usage: { inputTokens: 7 }, stream: [{ type: "chunk", chunk: { type: "usage", usage: { inputTokens: 9 } } }] },
  })
  assert.deepEqual(sample.usage, { inputTokens: 7 })
  assert.equal(sample.turn, 1)
  assert.equal(sample.step, 2)
})

test("usageSampleOf: assistant/attempt читает usage из стрима", () => {
  const sample = usageSampleOf({ type: "assistant/attempt", data: { turn: 3, step: 4, stream: [{ type: "chunk", chunk: { type: "usage", usage: { inputTokens: 5 } } }] } })
  assert.deepEqual(sample.usage, { inputTokens: 5 })
})

test("usageSampleOf: без usage образца нет", () => {
  assert.equal(usageSampleOf({ type: "assistant/message", data: { turn: 1, step: 1 } }), null)
  assert.equal(usageSampleOf({ type: "turn/start", data: {} }), null)
  assert.equal(usageSampleOf(null), null)
})

test("phaseOfModel: фаза только у моделей с тарифом по времени", () => {
  assert.equal(phaseOfModel("deepseek-flash", PEAK_AT), "peak")
  assert.equal(phaseOfModel("deepseek-flash", OFFPEAK_AT), "offPeak")
  assert.equal(phaseOfModel("claude-opus-5", PEAK_AT), null)
})

//#endregion

//#region свертка

test("одно событие: модель, провайдер и деньги", () => {
  let state = initState({ id: "s1" }, 0)
  state = applyEvent(state, headerEvent(0, "deepseek-account", "deepseek-flash"))
  state = applyEvent(state, messageEvent(1, USAGE_A, 1, 1))

  assert.equal(state.currentModel, "deepseek-flash")
  assert.equal(state.currentProvider, "deepseek-account")
  const summary = summarizeUsage(state)
  // Flash вне пика: 1 ¥ за миллион входных токенов
  assert.equal(summary.costByCurrency.CNY, 1)
  assert.equal(summary.providers.length, 1)
  assert.equal(summary.providers[0].id, "deepseek-account")
  assert.equal(summary.waiting, false)
})

test("пик дороже вне пика — фаза берётся по времени события", () => {
  let state = initState({ id: "s1" }, 0)
  state = applyEvent(state, headerEvent(0, "deepseek-account", "deepseek-flash", PEAK_AT))
  state = applyEvent(state, messageEvent(1, USAGE_A, 1, 1, PEAK_AT))
  assert.equal(summarizeUsage(state).costByCurrency.CNY, 2)
})

test("пустой лог: waiting и нули", () => {
  const summary = summarizeUsage(initState({ id: "s1" }, 0))
  assert.equal(summary.waiting, true)
  assert.deepEqual(summary.costByCurrency, {})
  assert.deepEqual(summary.providers, [])
})

test("повторный образец того же хода и шага заменяет прежний, а не добавляется", () => {
  let state = initState({ id: "s1" }, 0)
  state = applyEvent(state, headerEvent(0, "deepseek-account", "deepseek-flash"))
  state = applyEvent(state, messageEvent(1, USAGE_A, 1, 1))
  state = applyEvent(state, messageEvent(2, USAGE_A, 1, 1))
  assert.equal(summarizeUsage(state).costByCurrency.CNY, 1, "двойного счёта быть не должно")
})

test("повтор с другими токенами заменяет сумму, а не прибавляет", () => {
  let state = initState({ id: "s1" }, 0)
  state = applyEvent(state, headerEvent(0, "deepseek-account", "deepseek-flash"))
  state = applyEvent(state, messageEvent(1, USAGE_A, 1, 1))
  state = applyEvent(state, messageEvent(2, USAGE_B, 1, 1))
  const summary = summarizeUsage(state)
  // вход 1M (¥1) заменён на выход 1M (¥4)
  assert.equal(summary.costByCurrency.CNY, 4)
  assert.equal(summary.tokens.uncachedInput, 0)
  assert.equal(summary.tokens.output, 1e6)
})

test("llm/retry-started закрывает замену: обе попытки в сумме", () => {
  let state = initState({ id: "s1" }, 0)
  state = applyEvent(state, headerEvent(0, "deepseek-account", "deepseek-flash"))
  state = applyEvent(state, { type: "assistant/attempt", seq: 1, time: OFFPEAK_AT, data: { turn: 1, step: 1, stream: [{ type: "chunk", chunk: { type: "usage", usage: { inputTokens: 1e6 } } }] } })
  state = applyEvent(state, { type: "llm/retry-started", seq: 2, time: OFFPEAK_AT, data: { turn: 1, step: 1 } })
  state = applyEvent(state, messageEvent(3, USAGE_A, 1, 1))
  assert.equal(summarizeUsage(state).costByCurrency.CNY, 2)
})

test("llm/retry-started по другому шагу ничего не меняет", () => {
  let state = initState({ id: "s1" }, 0)
  state = applyEvent(state, headerEvent(0, "deepseek-account", "deepseek-flash"))
  state = applyEvent(state, messageEvent(1, USAGE_A, 1, 1))
  const before = state
  state = applyEvent(state, { type: "llm/retry-started", seq: 2, data: { turn: 1, step: 9 } })
  assert.equal(state, before)
})

test("смена провайдера делит расход по двум группам без потерь", () => {
  let state = initState({ id: "s1" }, 0)
  state = applyEvent(state, headerEvent(0, "deepseek-account", "deepseek-flash"))
  state = applyEvent(state, messageEvent(1, USAGE_A, 1, 1))
  state = applyEvent(state, headerEvent(2, "deepseek-api-key", "deepseek-flash"))
  state = applyEvent(state, messageEvent(3, USAGE_A, 1, 2))

  const summary = summarizeUsage(state)
  assert.equal(summary.providers.length, 2)
  const total = summary.providers.reduce((sum, provider) => sum + (provider.costByCurrency.CNY ?? 0), 0)
  assert.equal(Math.round(total * 1e6) / 1e6, summary.costByCurrency.CNY)
  assert.equal(summary.costByCurrency.CNY, 2)
})

test("неизвестная модель: токены считаются, деньги — нет, есть отметка unpriced", () => {
  let state = initState({ id: "s1" }, 0)
  state = applyEvent(state, headerEvent(0, "local", "mystery-model-1"))
  state = applyEvent(state, messageEvent(1, USAGE_A, 1, 1))
  const summary = summarizeUsage(state)
  assert.deepEqual(summary.costByCurrency, {})
  assert.deepEqual(summary.unpriced, ["mystery-model-1"])
  assert.equal(summary.tokens.uncachedInput, 1e6)
  assert.equal(summary.providers[0].id, "local")
})

test("унаследованные события дают контекст модели, но не расход", () => {
  // 2 события унаследованы от родительской сессии
  let state = initState({ id: "s1" }, 2)
  state = applyEvent(state, headerEvent(0, "deepseek-account", "deepseek-flash"))
  state = applyEvent(state, messageEvent(1, USAGE_A, 1, 1))
  const inherited = summarizeUsage(state)
  assert.equal(state.currentModel, "deepseek-flash", "модель из fork видна")
  assert.equal(inherited.costByCurrency.CNY, undefined, "деньги родителя не списываются")
  assert.equal(inherited.waiting, true)

  state = applyEvent(state, messageEvent(2, USAGE_A, 1, 2))
  assert.equal(summarizeUsage(state).costByCurrency.CNY, 1, "своё событие считается")
})

test("событие без изменений возвращает тот же объект состояния", () => {
  const state = initState({ id: "s1" }, 0)
  assert.equal(applyEvent(state, { type: "turn/start", seq: 0, data: {} }), state)
  assert.equal(applyEvent(state, null), state)
  assert.equal(applyEvent(state, { type: "" }), state)
})

test("foldUsage совпадает с последовательным applyEvent", () => {
  const events = [
    headerEvent(0, "deepseek-account", "deepseek-flash"),
    messageEvent(1, USAGE_A, 1, 1),
    headerEvent(2, "deepseek-account", "deepseek-flash", PEAK_AT),
    messageEvent(3, USAGE_A, 1, 2, PEAK_AT),
    { type: "llm/retry-started", seq: 4, time: PEAK_AT, data: { turn: 1, step: 2 } },
    streamEvent(5, USAGE_B, 1, 2, PEAK_AT),
  ]
  let manual = initState({ id: "s1" }, 0)
  for (const event of events) manual = applyEvent(manual, event)

  const folded = foldUsage(events, { id: "s1" }, 0)
  assert.deepEqual(summarizeUsage(folded), summarizeUsage(manual))
})

test("foldUsage терпит мусор вместо лога", () => {
  const state = foldUsage(null, { id: "s1" }, 0)
  assert.equal(state.sessionId, "s1")
  assert.equal(summarizeUsage(state).waiting, true)
})

test("три провайдера: порядок появления сохраняется", () => {
  let state = initState({ id: "s1" }, 0)
  state = applyEvent(state, headerEvent(0, "a", "deepseek-flash"))
  state = applyEvent(state, messageEvent(1, USAGE_A, 1, 1))
  state = applyEvent(state, headerEvent(2, "b", "deepseek-flash"))
  state = applyEvent(state, messageEvent(3, USAGE_A, 1, 2))
  state = applyEvent(state, headerEvent(4, "c", "deepseek-flash"))
  state = applyEvent(state, messageEvent(5, USAGE_A, 1, 3))
  assert.deepEqual(
    summarizeUsage(state).providers.map((provider) => provider.id),
    ["a", "b", "c"]
  )
})

test("модели перечислены в порядке появления", () => {
  let state = initState({ id: "s1" }, 0)
  state = applyEvent(state, headerEvent(0, "p", "deepseek-flash"))
  state = applyEvent(state, messageEvent(1, USAGE_A, 1, 1))
  state = applyEvent(state, headerEvent(2, "p", "claude-opus-5"))
  state = applyEvent(state, messageEvent(3, USAGE_A, 1, 2))
  assert.deepEqual(summarizeUsage(state).models, ["deepseek-flash", "claude-opus-5"])
})

test("две валюты считаются раздельно и не складываются", () => {
  let state = initState({ id: "s1" }, 0)
  state = applyEvent(state, headerEvent(0, "p", "deepseek-flash"))
  state = applyEvent(state, messageEvent(1, USAGE_A, 1, 1))
  state = applyEvent(state, headerEvent(2, "p", "claude-opus-5"))
  state = applyEvent(state, messageEvent(3, USAGE_A, 1, 2))
  const summary = summarizeUsage(state)
  assert.deepEqual(Object.keys(summary.costByCurrency).sort(), ["CNY", "USD"])
  assert.equal(summary.costByCurrency.CNY, 1)
  assert.equal(summary.costByCurrency.USD, 5)
})

test("валюта показа: DeepSeek 1 ¥ — это официальные 0,15 $, а не 1/7", () => {
  let state = initState({ id: "s1" }, 0)
  state = applyEvent(state, headerEvent(0, "deepseek-account", "deepseek-flash"))
  state = applyEvent(state, messageEvent(1, USAGE_A, 1, 1))
  const summary = summarizeUsage(state)
  assert.deepEqual(summary.displayCostByCurrency, { USD: 0.15, CNY: 1 })
  assert.deepEqual(summary.providers[0].displayCostByCurrency, { USD: 0.15, CNY: 1 })
  assert.deepEqual(summary.unconverted, [])
})

test("смешанная сессия: USD — официальный DeepSeek плюс родной Claude", () => {
  let state = initState({ id: "s1" }, 0)
  state = applyEvent(state, headerEvent(0, "p", "deepseek-flash"))
  state = applyEvent(state, messageEvent(1, USAGE_A, 1, 1))
  state = applyEvent(state, headerEvent(2, "p", "claude-opus-5"))
  state = applyEvent(state, messageEvent(3, USAGE_A, 1, 2))
  const summary = summarizeUsage(state)
  assert.equal(summary.displayCostByCurrency.USD, 5.15)
  assert.equal(summary.displayCostByCurrency.CNY, 36)
})

test("курс из конфигурации влияет на не-DeepSeek, но не на официальный USD DeepSeek", () => {
  let state = initState({ id: "s1" }, 0)
  state = applyEvent(state, headerEvent(0, "p", "qwen3.8-max"))
  state = applyEvent(state, messageEvent(1, USAGE_A, 1, 1))
  const summary = summarizeUsage(state, { cnyPerUsd: 7.2 })
  assert.equal(summary.cnyPerUsd, 7.2)
  assert.equal(summary.displayCostByCurrency.USD, Math.round((12 / 7.2) * 1e6) / 1e6)

  let deepseek = initState({ id: "s2" }, 0)
  deepseek = applyEvent(deepseek, headerEvent(0, "p", "deepseek-flash"))
  deepseek = applyEvent(deepseek, messageEvent(1, USAGE_A, 1, 1))
  assert.equal(summarizeUsage(deepseek, { cnyPerUsd: 7.2 }).displayCostByCurrency.USD, 0.15)
})

test("неизвестная валюта переопределения попадает в unconverted", () => {
  let state = initState({ id: "s1" }, 0)
  state = applyEvent(state, headerEvent(0, "p", "euro-model"))
  state = applyEvent(state, messageEvent(1, USAGE_A, 1, 1))
  const summary = summarizeUsage(state, { prices: { "euro-model": { cacheHit: 1, cacheMiss: 2, output: 3, currency: "EUR" } } })
  assert.deepEqual(summary.costByCurrency, { EUR: 2 })
  assert.deepEqual(summary.displayCostByCurrency, {})
  assert.deepEqual(summary.unconverted, ["EUR"])
  assert.deepEqual(summary.unpriced, [])
})

test("config.prices меняет расчёт", () => {
  let state = initState({ id: "s1" }, 0)
  state = applyEvent(state, headerEvent(0, "p", "deepseek-flash"))
  state = applyEvent(state, messageEvent(1, USAGE_A, 1, 1))
  const custom = summarizeUsage(state, { prices: { "deepseek-flash": { cacheHit: 0, cacheMiss: 10, output: 0 } } })
  assert.equal(custom.costByCurrency.CNY, 10)
})

test("usage.js не содержит кириллических имён и остаётся ESM-модулем", () => {
  assert.match(usageSource, /^\/\*\*/)
  assert.match(usageSource, /export function applyEvent/)
  assert.equal(/module\.exports/.test(usageSource), false)
})

//#endregion

if (failures > 0) {
  console.log(`\n${failures} проверок упало`)
  process.exit(1)
}
console.log("\nвсе проверки счёта прошли")
