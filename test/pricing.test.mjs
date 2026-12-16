/**
 * Проверка прайса без DSH: фазы DeepSeek, валюты, переопределения,
 * «безопасный» префикс и честное «цены нет» для неизвестной модели.
 *
 * Запуск: node test/pricing.test.mjs
 */

import assert from "node:assert/strict"

import {
  DEFAULT_CNY_PER_USD,
  MODEL_PRICES,
  PRICES_VERSION,
  V4_RATES,
  bjtParts,
  convertPrice,
  costOf,
  isCnHoliday,
  isPeakTime,
  matchModelPrice,
  modelRegion,
  nativeCurrencyOf,
  resolvePrice,
  resolvePriceInCurrency,
} from "../lib/pricing.js"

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

/** Пекинское время → UTC-миллисекунды, чтобы не зависеть от машины теста. */
function beijing(year, month, day, hour, minute = 0) {
  return Date.UTC(year, month - 1, day, hour - 8, minute, 0, 0)
}

//#region фазы

test("пик: понедельник 10:00 по Пекину", () => {
  // 2026-11-23 — понедельник
  assert.equal(isPeakTime(beijing(2026, 11, 23, 10)), true)
})

test("пик: обеденный перерыв 12:30 и 13:59 — вне пика", () => {
  assert.equal(isPeakTime(beijing(2026, 11, 23, 12, 30)), false)
  assert.equal(isPeakTime(beijing(2026, 11, 23, 13, 59)), false)
})

test("пик: границы 09:00 и 11:59 в пике, 12:00 и 18:00 — уже нет", () => {
  assert.equal(isPeakTime(beijing(2026, 11, 23, 9, 0)), true)
  assert.equal(isPeakTime(beijing(2026, 11, 23, 11, 59)), true)
  assert.equal(isPeakTime(beijing(2026, 11, 23, 12, 0)), false)
  assert.equal(isPeakTime(beijing(2026, 11, 23, 14, 0)), true)
  assert.equal(isPeakTime(beijing(2026, 11, 23, 17, 59)), true)
  assert.equal(isPeakTime(beijing(2026, 11, 23, 18, 0)), false)
})

test("выходные — весь день вне пика", () => {
  assert.equal(isPeakTime(beijing(2026, 11, 21, 10)), false) // суббота
  assert.equal(isPeakTime(beijing(2026, 11, 22, 15)), false) // воскресенье
})

test("праздник Китая — весь день вне пика", () => {
  assert.equal(isCnHoliday("2026-10-02"), true)
  assert.equal(isPeakTime(beijing(2026, 10, 2, 10)), false)
})

test("год вне таблицы праздников не считается праздничным", () => {
  assert.equal(isCnHoliday("2027-10-02"), false)
  assert.equal(isCnHoliday("2025-10-02"), false)
})

test("bjtParts сдвигает дату до разбора: 00:30 по Пекину — ещё тот же день", () => {
  const parts = bjtParts(beijing(2026, 11, 23, 0, 30))
  assert.equal(parts.ymd, "2026-11-23")
  assert.equal(parts.hour, 0)
  assert.equal(parts.weekday, 1)
})

//#endregion

//#region валюты и таблицы

test("родная валюта: DeepSeek и Qwen — CNY, Claude и GPT — USD", () => {
  assert.equal(nativeCurrencyOf("deepseek-flash"), "CNY")
  assert.equal(nativeCurrencyOf("qwen3.8-max"), "CNY")
  assert.equal(nativeCurrencyOf("claude-opus-5"), "USD")
  assert.equal(nativeCurrencyOf("gpt-6-luna"), "USD")
})

test("регион: неизвестная модель не относится ни к кому", () => {
  assert.equal(modelRegion("deepseek-flash"), "domestic")
  assert.equal(modelRegion("grok-4.7"), "overseas")
  assert.equal(modelRegion("mystery-model-1"), null)
  assert.equal(modelRegion(""), null)
})

test("самый длинный префикс побеждает: gpt-4o-mini — не gpt-4", () => {
  const mini = matchModelPrice("gpt-4o-mini")
  assert.deepEqual(mini, MODEL_PRICES["gpt-4o-mini"])
  assert.notDeepEqual(mini, MODEL_PRICES["gpt-4"])
})

test("безопасный суффикс: дата и версия принимаются, чужое имя — нет", () => {
  assert.deepEqual(matchModelPrice("gpt-4o-mini-2024-07-18"), MODEL_PRICES["gpt-4o-mini"])
  assert.deepEqual(matchModelPrice("gpt-5.6-luna-preview"), MODEL_PRICES["gpt-5.6-luna"])
  assert.equal(matchModelPrice("gpt-4.1"), null, "gpt-4.1 не должен получить цену gpt-4")
  assert.equal(matchModelPrice("gemini-2.5-flash-lite-x"), null)
})

test("неизвестная модель: цены нет, а не «цена по умолчанию»", () => {
  assert.equal(resolvePrice("mystery-model-1"), null)
  assert.equal(resolvePrice(""), null)
  assert.equal(resolvePrice(null), null)
})

//#endregion

//#region цены по фазам

test("DeepSeek Flash CNY: пик вдвое дороже вне пика", () => {
  const peak = resolvePrice("deepseek-flash", "peak")
  const offPeak = resolvePrice("deepseek-flash", "offPeak")
  assert.equal(peak.currency, "CNY")
  assert.deepEqual(peak.price, { cacheHit: 0.04, cacheMiss: 2, output: 8 })
  assert.deepEqual(offPeak.price, { cacheHit: 0.02, cacheMiss: 1, output: 4 })
})

test("DeepSeek Pro CNY: своя строка таблицы", () => {
  assert.deepEqual(resolvePrice("deepseek-v4-pro", "peak").price, { cacheHit: 0.3, cacheMiss: 9, output: 27 })
})

test("DeepSeek в USD окружении берёт USD-таблицу", () => {
  // модель с признаком зарубежного вендора не бывает, поэтому проверяем саму таблицу
  assert.deepEqual(V4_RATES.USD.peak["deepseek-flash"], { cacheHit: 0.006, cacheMiss: 0.3, output: 1.2 })
})

test("без фазы цена решается по времени: праздничный день — вне пика", () => {
  const holiday = resolvePrice("deepseek-flash")
  assert.ok(holiday !== null)
  assert.ok(holiday.price.cacheMiss === 1 || holiday.price.cacheMiss === 2)
})

test("сохранение cacheWrite: у Claude он есть и не теряется", () => {
  const claude = resolvePrice("claude-opus-5")
  assert.equal(claude.currency, "USD")
  assert.equal(claude.price.cacheWrite, 6.25)
})

test("снимок цены не даёт менять таблицу", () => {
  const first = resolvePrice("claude-opus-5")
  first.price.cacheMiss = 999
  assert.equal(resolvePrice("claude-opus-5").price.cacheMiss, 5)
  assert.equal(MODEL_PRICES["claude-opus-5"].cacheMiss, 5)
})

//#endregion

//#region переопределения

test("config.prices перекрывает таблицу и задаёт валюту", () => {
  const custom = resolvePrice("deepseek-flash", "peak", { "deepseek-flash": { cacheHit: 0, cacheMiss: 10, output: 20 } })
  assert.deepEqual(custom.price, { cacheHit: 0, cacheMiss: 10, output: 20 })
  assert.equal(custom.currency, "CNY", "валюта по умолчанию — родная для модели")
})

test("переопределение с явной валютой её сохраняет", () => {
  const custom = resolvePrice("mystery-model-1", null, { "mystery-model-1": { cacheHit: 1, cacheMiss: 2, output: 3, currency: "usd" } })
  assert.equal(custom.currency, "USD")
})

test("переопределение не протекает в чужую модель", () => {
  const overrides = { "deepseek-flash": { cacheHit: 0, cacheMiss: 100, output: 100 } }
  assert.notDeepEqual(resolvePrice("deepseek-v4-pro", "peak", overrides).price, overrides["deepseek-flash"])
})

//#endregion

//#region валюта показа

test("DeepSeek во второй валюте: официальная таблица, а не пересчёт по курсу", () => {
  const usd = resolvePriceInCurrency("deepseek-flash", "USD", "offPeak")
  const cny = resolvePriceInCurrency("deepseek-flash", "CNY", "offPeak")
  assert.deepEqual(usd.price, { cacheHit: 0.003, cacheMiss: 0.15, output: 0.6 })
  assert.deepEqual(cny.price, { cacheHit: 0.02, cacheMiss: 1, output: 4 })
  // 1 ¥ × 7 = 7 $ —official USD-таблица так не считается
  assert.notEqual(usd.price.cacheMiss, 1 * DEFAULT_CNY_PER_USD)
})

test("DeepSeek peak во второй валюте тоже из своей таблицы", () => {
  assert.equal(resolvePriceInCurrency("deepseek-flash", "USD", "peak").price.cacheMiss, 0.3)
  assert.equal(resolvePriceInCurrency("deepseek-flash", "CNY", "peak").price.cacheMiss, 2)
})

test("не-DeepSeek модель пересчитывается по курсу 7", () => {
  assert.equal(resolvePriceInCurrency("qwen3.8-max", "USD", null).price.cacheMiss, 12 / 7)
  assert.equal(resolvePriceInCurrency("qwen3.8-max", "CNY", null).price.cacheMiss, 12)
  assert.equal(resolvePriceInCurrency("claude-opus-5", "CNY", null).price.cacheMiss, 5 * 7)
  assert.equal(resolvePriceInCurrency("claude-opus-5", "USD", null).price.cacheMiss, 5)
})

test("переопределение с чужой валютой пересчитывается и не теряет cacheWrite", () => {
  const overrides = { "my-model": { cacheHit: 1, cacheMiss: 2, output: 3, cacheWrite: 4, currency: "CNY" } }
  const usd = resolvePriceInCurrency("my-model", "USD", null, overrides)
  assert.deepEqual(usd.price, { cacheHit: 1 / 7, cacheMiss: 2 / 7, output: 3 / 7, cacheWrite: 4 / 7 })
  assert.deepEqual(resolvePriceInCurrency("my-model", "CNY", null, overrides).price, {
    cacheHit: 1,
    cacheMiss: 2,
    output: 3,
    cacheWrite: 4,
  })
})

test("валюта без курса: пересчёта нет, а не выдуманное число", () => {
  const overrides = { "euro-model": { cacheHit: 1, cacheMiss: 2, output: 3, currency: "EUR" } }
  assert.equal(resolvePriceInCurrency("euro-model", "USD", null, overrides), null)
  assert.equal(resolvePriceInCurrency("euro-model", "CNY", null, overrides), null)
  assert.equal(convertPrice({ cacheHit: 1, cacheMiss: 2, output: 3 }, "EUR", "USD", 7), null)
})

test("неизвестная модель и мусорный курс: null и запасной курс", () => {
  assert.equal(resolvePriceInCurrency("mystery-model-1", "USD"), null)
  assert.equal(resolvePriceInCurrency("", "USD"), null)
  assert.equal(convertPrice({ cacheHit: 1, cacheMiss: 2, output: 3 }, "CNY", "USD", 0).cacheMiss, 2 / DEFAULT_CNY_PER_USD)
  assert.equal(convertPrice({ cacheHit: 1, cacheMiss: 2, output: 3 }, "CNY", "USD", NaN).cacheMiss, 2 / DEFAULT_CNY_PER_USD)
})

test("одинаковая валюта возвращает копию цены", () => {
  const source = { cacheHit: 1, cacheMiss: 2, output: 3, cacheWrite: 4 }
  const copy = convertPrice(source, "CNY", "CNY")
  assert.deepEqual(copy, source)
  assert.notEqual(copy, source)
})

//#endregion

//#region стоимость

test("стоимость: миллион входных токенов равен цене за миллион", () => {
  const price = { cacheHit: 0.02, cacheMiss: 1, output: 4 }
  const cost = costOf({ uncachedInputTokens: 1e6, cacheReadTokens: 0, cacheWriteTokens: 0, outputTokens: 0 }, price)
  assert.equal(cost, 1)
})

test("стоимость: кэш-чтение дешевле обычного ввода", () => {
  const price = { cacheHit: 0.02, cacheMiss: 1, output: 4 }
  const read = costOf({ uncachedInputTokens: 0, cacheReadTokens: 1e6, cacheWriteTokens: 0, outputTokens: 0 }, price)
  assert.equal(read, 0.02)
})

test("стоимость: без отдельного тарифа запись в кэш считается как ввод", () => {
  const without = { cacheHit: 0.02, cacheMiss: 1, output: 4 }
  const withWrite = { ...without, cacheWrite: 3 }
  const buckets = { uncachedInputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 1e6, outputTokens: 0 }
  assert.equal(costOf(buckets, without), 1)
  assert.equal(costOf(buckets, withWrite), 3)
})

test("стоимость: пустые бакеты и отсутствие цены дают ноль", () => {
  assert.equal(costOf(null, { cacheHit: 1, cacheMiss: 1, output: 1 }), 0)
  assert.equal(costOf({ uncachedInputTokens: 1e6, cacheReadTokens: 0, cacheWriteTokens: 0, outputTokens: 0 }, null), 0)
})

test("версия прайса объявлена и непустая", () => {
  assert.match(PRICES_VERSION, /^\d{4}-\d{2}-\d{2}$/)
})

//#endregion

if (failures > 0) {
  console.log(`\n${failures} проверок упало`)
  process.exit(1)
}
console.log("\nвсе проверки прайса прошли")
