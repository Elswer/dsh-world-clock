/**
 * dsh-world-clock — подсчёт токенов и денег по логу сессии.
 *
 * Модуль чистый: ни DSH, ни DOM, ни сети. Всё сводится к двум операциям —
 * `applyEvent(state, event)` (свернуть одно событие) и `summarizeUsage(state)`
 * (посчитать деньги). Проекция в хостовой половине вызывает первую на каждом
 * событии, история — прогоняет вторую по готовому логу (`foldUsage`), поэтому
 * число под часами и цифры в панели всегда согласованы.
 *
 * Правила счёта повторяют проверенную логику dsh-api-dashboard 1.7.2 (MIT):
 *
 *   • образец usage берётся из `assistant/message` (своё поле или последний
 *     usage-чанк стрима) и из `assistant/attempt` (попытка без видимого ответа);
 *   • повторный образец того же хода и шага **заменяет** прежний, а не
 *     добавляется: иначе ретрай посчитался бы дважды;
 *   • `llm/retry-started` закрывает слот замены — следующая попытка добавляется;
 *   • фаза (пик/вне пика) определяется по времени события, а не по времени
 *     подсчёта: иначе вся история пересчитывалась бы по текущему тарифу;
 *   • события, унаследованные от родительской сессии (fork), дают только
 *     контекст модели — деньги за них уже заплатил родитель.
 *
 * Условия MIT требуют нести copyright и текст разрешения источника вместе с
 * производной работой: они в THIRD-PARTY-NOTICES.md, перечень заимствованного
 * там же.
 *
 * @module dsh-world-clock/usage
 */

import { DEFAULT_CNY_PER_USD, costOf, isPeakTime, resolvePrice, resolvePriceInCurrency } from "./pricing.js"

/** Пустой набор токенов. */
export function zeroBuckets() {
  return { uncachedInputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0, outputTokens: 0 }
}

/** Поля usage из события → набор токенов. Отсутствующие считаются нулём. */
export function bucketsOf(usage) {
  if (usage === null || typeof usage !== "object") return zeroBuckets()
  return {
    uncachedInputTokens: numberOrZero(usage.inputTokens),
    cacheReadTokens: numberOrZero(usage.cacheReadTokens),
    cacheWriteTokens: numberOrZero(usage.cacheWriteTokens),
    outputTokens: numberOrZero(usage.outputTokens)
  }
}

function numberOrZero(value) {
  return typeof value === "number" && Number.isFinite(value) && value > 0 ? value : 0
}

export function addBuckets(a, b) {
  return {
    uncachedInputTokens: a.uncachedInputTokens + b.uncachedInputTokens,
    cacheReadTokens: a.cacheReadTokens + b.cacheReadTokens,
    cacheWriteTokens: a.cacheWriteTokens + b.cacheWriteTokens,
    outputTokens: a.outputTokens + b.outputTokens
  }
}

export function subBuckets(a, b) {
  return {
    uncachedInputTokens: a.uncachedInputTokens - b.uncachedInputTokens,
    cacheReadTokens: a.cacheReadTokens - b.cacheReadTokens,
    cacheWriteTokens: a.cacheWriteTokens - b.cacheWriteTokens,
    outputTokens: a.outputTokens - b.outputTokens
  }
}

export function bucketsEqual(a, b) {
  return (
    a.uncachedInputTokens === b.uncachedInputTokens &&
    a.cacheReadTokens === b.cacheReadTokens &&
    a.cacheWriteTokens === b.cacheWriteTokens &&
    a.outputTokens === b.outputTokens
  )
}

export function bucketsEmpty(a) {
  return (
    a.uncachedInputTokens === 0 && a.cacheReadTokens === 0 && a.cacheWriteTokens === 0 && a.outputTokens === 0
  )
}

function isText(value) {
  return typeof value === "string" && value !== ""
}

/**
 * Последний usage-чанк стрима — так же, как его читает dsh-llm.
 * Локальная копия нужна, чтобы пакет не тянул зависимость ради одной строки.
 */
export function lastUsageFromStream(stream) {
  if (!Array.isArray(stream)) return undefined
  for (let index = stream.length - 1; index >= 0; index -= 1) {
    const record = stream[index]
    if (record === null || typeof record !== "object") continue
    if (record.type === "chunk" && record.chunk && record.chunk.type === "usage") return record.chunk.usage
  }
  return undefined
}

/**
 * Образец usage из события: сам usage, ход и шаг.
 *
 * `assistant/message` предпочитает собственное поле `usage`, `assistant/attempt`
 * и остальные — последний usage-чанк стрима. Прочие события образцов не несут.
 *
 * @returns {{usage: object, turn: number, step: number}|null}
 */
export function usageSampleOf(event) {
  if (event === null || typeof event !== "object") return null
  const data = event.data
  if (data === null || typeof data !== "object") return null
  let usage
  if (event.type === "assistant/message" && data.usage !== undefined && data.usage !== null) usage = data.usage
  else if (event.type === "assistant/message" || event.type === "assistant/attempt") usage = lastUsageFromStream(data.stream)
  if (usage === undefined || usage === null || typeof usage !== "object") return null

  // Ход и шаг — ключ замены слота. Без них любой повтор считался бы тем же
  // образцом, поэтому отсутствующие значения заменяются на устойчивый
  // заменитель: -1 для хода и seq события для шага.
  const turn = Number.isFinite(data.turn) ? data.turn : -1
  const step = Number.isFinite(data.step) ? data.step : Number.isSafeInteger(event.seq) ? event.seq : -2
  return { usage, turn, step }
}

/**
 * Фаза модели на момент события: у DeepSeek тариф разный в пик и вне пика.
 * Остальные модели живут в одной фазе — null.
 *
 * Переопределение цены из config проверяется позже, в `resolvePrice`, и
 * побеждает фазу; разделять такую модель на два ведра всё равно безопасно,
 * потому что обе половины посчитаются по одной и той же цене.
 */
export function phaseOfModel(model, timestamp) {
  if (typeof model !== "string") return null
  if (!(model.startsWith("deepseek-v4") || model.startsWith("deepseek-flash"))) return null
  return isPeakTime(timestamp) ? "peak" : "offPeak"
}

/** Пустая ячейка провайдера: разбивка по моделям и по фазам. */
function emptyCell() {
  return { byModel: {}, phaseBuckets: {} }
}

/**
 * Начальное состояние проекции.
 *
 * @param {{id?: string}|null} header заголовок сессии
 * @param {number} [inheritedEventCount] сколько первых событий унаследовано от fork
 * @returns {object} состояние для `applyEvent`
 */
export function initState(header, inheritedEventCount) {
  return {
    sessionId: header && typeof header.id === "string" ? header.id : "",
    inheritedEventCount:
      Number.isSafeInteger(inheritedEventCount) && inheritedEventCount > 0 ? inheritedEventCount : 0,
    currentModel: null,
    currentProvider: null,
    last: null,
    providers: {},
    providerOrder: [],
    modelOrder: [],
    lastAt: 0
  }
}

/** Событие принадлежит этой сессии, а не унаследовано от родительской. */
function isOwnEvent(state, event) {
  if (state.inheritedEventCount <= 0) return true
  return Number.isSafeInteger(event.seq) && event.seq >= state.inheritedEventCount
}

/** Ячейка провайдера с добавленным образцом. */
function addToProvider(providers, provider, model, phase, buckets) {
  const cell = providers[provider] ?? emptyCell()
  const nextModel = addBuckets(cell.byModel[model] ?? zeroBuckets(), buckets)
  const byModel = { ...cell.byModel, [model]: nextModel }
  let phaseBuckets = cell.phaseBuckets
  if (phase === "peak" || phase === "offPeak") {
    const cur = cell.phaseBuckets[model] ?? {}
    phaseBuckets = { ...cell.phaseBuckets, [model]: { ...cur, [phase]: addBuckets(cur[phase] ?? zeroBuckets(), buckets) } }
  }
  return { ...providers, [provider]: { byModel, phaseBuckets } }
}

/** Ячейка провайдера без образца; пустая ячейка удаляется целиком. */
function subFromProvider(providers, provider, model, phase, buckets) {
  const cell = providers[provider]
  if (!cell) return providers
  const current = cell.byModel[model]
  if (!current) return providers
  const byModel = { ...cell.byModel, [model]: subBuckets(current, buckets) }
  let phaseBuckets = cell.phaseBuckets
  if (phase === "peak" || phase === "offPeak") {
    const cur = cell.phaseBuckets[model]
    if (cur !== undefined && cur[phase] !== undefined) {
      phaseBuckets = { ...cell.phaseBuckets, [model]: { ...cur, [phase]: subBuckets(cur[phase], buckets) } }
    }
  }
  if (bucketsEmpty(byModel[model])) {
    delete byModel[model]
    if (phaseBuckets[model] !== undefined) {
      const rest = { ...phaseBuckets }
      delete rest[model]
      phaseBuckets = rest
    }
  }
  const entry = { byModel, phaseBuckets }
  const next = { ...providers }
  if (Object.keys(byModel).length === 0) delete next[provider]
  else next[provider] = entry
  return next
}

function pushUnique(list, value) {
  return list.indexOf(value) === -1 ? [...list, value] : list
}

/**
 * Свернуть одно событие лога.
 *
 * Возвращает **тот же** объект состояния, если событие ничего не изменило:
 * реестр проекций считает неизменную ссылку признаком «публиковать нечего».
 *
 * @param {object} state состояние из `initState` или предыдущего вызова
 * @param {{type: string, seq?: number, time?: number, data?: object}} event
 * @returns {object} новое или прежнее состояние
 */
export function applyEvent(state, event) {
  if (state === null || typeof state !== "object") return state
  if (event === null || typeof event !== "object" || !isText(event.type)) return state

  // Ретрай закрывает слот замены: следующая попытка должна прибавиться,
  // а не затереть уже оплаченную неудачную.
  if (event.type === "llm/retry-started") {
    const turn = event.data && Number.isFinite(event.data.turn) ? event.data.turn : null
    const step = event.data && Number.isFinite(event.data.step) ? event.data.step : null
    if (state.last !== null && state.last.turn === turn && state.last.step === step) return { ...state, last: null }
    return state
  }

  let nextModel = state.currentModel
  let nextProvider = state.currentProvider
  if (event.type === "request/header") {
    const config = event.data && event.data.header && event.data.header.config
    if (config) {
      if (isText(config.model)) nextModel = config.model
      if (isText(config.provider)) nextProvider = config.provider
    }
  } else if (event.type === "request/context") {
    if (event.data) {
      if (isText(event.data.model)) nextModel = event.data.model
      if (isText(event.data.provider)) nextProvider = event.data.provider
    }
  }

  const contextChanged = nextModel !== state.currentModel || nextProvider !== state.currentProvider
  const withContext = contextChanged ? { ...state, currentModel: nextModel, currentProvider: nextProvider } : state

  // Унаследованное событие: контекст модели полезен, расход — нет.
  if (!isOwnEvent(state, event)) return withContext

  const sample = usageSampleOf(event)
  if (sample === null) return withContext

  const model = nextModel ?? "unknown"
  const provider = nextProvider ?? "unknown"
  const buckets = bucketsOf(sample.usage)
  const at = Number.isFinite(event.time) ? event.time : Date.now()
  const phase = phaseOfModel(model, at)

  const prev =
    state.last !== null && state.last.turn === sample.turn && state.last.step === sample.step ? state.last : null
  const duplicate =
    prev !== null && prev.model === model && prev.provider === provider && bucketsEqual(prev.buckets, buckets)
  if (duplicate) return withContext

  let providers = state.providers
  if (prev !== null) providers = subFromProvider(providers, prev.provider, prev.model, prev.phase, prev.buckets)
  if (!bucketsEmpty(buckets)) providers = addToProvider(providers, provider, model, phase, buckets)

  return {
    ...state,
    currentModel: nextModel,
    currentProvider: nextProvider,
    providers,
    providerOrder: pushUnique(state.providerOrder, provider),
    modelOrder: pushUnique(state.modelOrder, model),
    last: { turn: sample.turn, step: sample.step, model, provider, phase, buckets },
    lastAt: at
  }
}

/**
 * Свернуть готовый лог — холодный путь истории.
 *
 * @param {Array<object>} events события лога по порядку
 * @param {{id?: string}|null} header заголовок сессии
 * @param {number} [inheritedEventCount] граница наследования fork
 */
export function foldUsage(events, header, inheritedEventCount) {
  let state = initState(header, inheritedEventCount)
  if (!Array.isArray(events)) return state
  for (let index = 0; index < events.length; index += 1) state = applyEvent(state, events[index])
  return state
}

function round6(value) {
  return Math.round(value * 1e6) / 1e6
}

function emptyTokens() {
  return { uncachedInput: 0, cacheRead: 0, cacheWrite: 0, output: 0 }
}

/** Валюты, в которых клиент умеет показывать итог. */
const DISPLAY_CURRENCIES = ["USD", "CNY"]

/** Допустимый курс из конфигурации; всё остальное — значение по умолчанию. */
function rateOf(config) {
  const value = config && typeof config === "object" ? config.cnyPerUsd : undefined
  return typeof value === "number" && Number.isFinite(value) && value > 0 ? value : DEFAULT_CNY_PER_USD
}

/**
 * Стоимость модели сразу в двух валютах отображения.
 *
 * Считается по тем же фазам, что и нативная стоимость, но каждая валюта — своим
 * вызовом `resolvePriceInCurrency`: у DeepSeek это две официальные таблицы, у
 * остальных — родная цена и пересчёт по курсу. Отсутствие ключа означает, что
 * цены в этой валюте нет (например, EUR из переопределения).
 *
 * @returns {Record<string, number>} суммы по валютам, только реально посчитанные
 */
function displayCostsOf(model, buckets, phases, overrides, rate) {
  const costs = {}
  const hasPhases = phases !== undefined && (phases.peak !== undefined || phases.offPeak !== undefined)
  for (const target of DISPLAY_CURRENCIES) {
    let sum = 0
    let priced = false
    if (hasPhases) {
      for (const phase of ["peak", "offPeak"]) {
        const part = phases[phase]
        if (part === undefined) continue
        const resolved = resolvePriceInCurrency(model, target, phase, overrides, rate)
        if (resolved === null) continue
        sum += costOf(part, resolved.price)
        priced = true
      }
    } else {
      const resolved = resolvePriceInCurrency(model, target, null, overrides, rate)
      if (resolved !== null) {
        sum = costOf(buckets, resolved.price)
        priced = true
      }
    }
    if (priced) costs[target] = sum
  }
  return costs
}

/**
 * Деньги и токены по состоянию проекции.
 *
 * Считается по провайдерам: каждый провайдер — своя группа в панели, и его
 * итог обязан быть суммой его же строк. Модель, сменившая провайдера посреди
 * задачи, попадёт в обе группы со своими долями, поэтому ни одна копейка
 * не потеряется и не удвоится.
 *
 * Нативные суммы (`costByCurrency`) остаются для диагностики и тестов; клиент
 * показывает `displayCostByCurrency` — те же деньги в USD и CNY.
 *
 * @param {object} state состояние после `foldUsage`/`applyEvent`
 * @param {{prices?: object, cnyPerUsd?: number}|null} [config] конфигурация плагина
 * @returns {{costByCurrency: object, displayCostByCurrency: object, providers: Array<object>, tokens: object, models: string[], unpriced: string[], unconverted: string[], cnyPerUsd: number, waiting: boolean}}
 */
export function summarizeUsage(state, config = null) {
  const overrides = config && config.prices && typeof config.prices === "object" ? config.prices : null
  const rate = rateOf(config)
  const tokens = emptyTokens()
  const costByCurrency = {}
  const displayCostByCurrency = {}
  const providers = []
  const unpriced = []
  const unconverted = []
  const models = []
  const empty = {
    costByCurrency,
    displayCostByCurrency,
    providers,
    tokens,
    models,
    unpriced,
    unconverted,
    cnyPerUsd: rate,
    waiting: true,
  }

  if (state === null || typeof state !== "object" || !state.providers) return empty

  for (const providerId of state.providerOrder) {
    const cell = state.providers[providerId]
    if (!cell) continue
    const providerTokens = emptyTokens()
    const providerCost = {}
    const providerDisplay = {}
    let providerEmpty = true

    for (const model of Object.keys(cell.byModel)) {
      const buckets = cell.byModel[model]
      const phases = cell.phaseBuckets[model]

      let modelCost = 0
      let modelCurrency = null
      if (phases !== undefined && (phases.peak !== undefined || phases.offPeak !== undefined)) {
        for (const phase of ["peak", "offPeak"]) {
          const part = phases[phase]
          if (part === undefined) continue
          const resolved = resolvePrice(model, phase, overrides)
          if (resolved === null) continue
          modelCurrency = resolved.currency
          modelCost += costOf(part, resolved.price)
        }
      } else {
        const resolved = resolvePrice(model, null, overrides)
        if (resolved !== null) {
          modelCurrency = resolved.currency
          modelCost = costOf(buckets, resolved.price)
        }
      }

      const hasTokens =
        buckets.uncachedInputTokens + buckets.cacheReadTokens + buckets.cacheWriteTokens + buckets.outputTokens > 0
      if (resolvedMissing(modelCost, modelCurrency) && hasTokens) {
        if (unpriced.indexOf(model) === -1) unpriced.push(model)
      }
      if (models.indexOf(model) === -1) models.push(model)

      // Цена есть, но в валюту показа не пересчитывается: честно помечаем валюту.
      const display = displayCostsOf(model, buckets, phases, overrides, rate)
      if (modelCurrency !== null && (display.USD === undefined || display.CNY === undefined)) {
        if (unconverted.indexOf(modelCurrency) === -1) unconverted.push(modelCurrency)
      }
      for (const currency of Object.keys(display)) {
        providerDisplay[currency] = round6((providerDisplay[currency] ?? 0) + display[currency])
      }

      providerTokens.uncachedInput += buckets.uncachedInputTokens
      providerTokens.cacheRead += buckets.cacheReadTokens
      providerTokens.cacheWrite += buckets.cacheWriteTokens
      providerTokens.output += buckets.outputTokens

      if (modelCost > 0 && modelCurrency !== null) {
        providerCost[modelCurrency] = round6((providerCost[modelCurrency] ?? 0) + modelCost)
      }
      providerEmpty = false
    }

    if (providerEmpty) continue

    for (const currency of Object.keys(providerCost)) {
      costByCurrency[currency] = round6((costByCurrency[currency] ?? 0) + providerCost[currency])
    }
    for (const currency of Object.keys(providerDisplay)) {
      displayCostByCurrency[currency] = round6((displayCostByCurrency[currency] ?? 0) + providerDisplay[currency])
    }

    tokens.uncachedInput += providerTokens.uncachedInput
    tokens.cacheRead += providerTokens.cacheRead
    tokens.cacheWrite += providerTokens.cacheWrite
    tokens.output += providerTokens.output

    providers.push({
      id: providerId,
      costByCurrency: providerCost,
      displayCostByCurrency: providerDisplay,
      tokens: providerTokens,
    })
  }

  return {
    costByCurrency,
    displayCostByCurrency,
    providers,
    tokens,
    models,
    unpriced,
    unconverted,
    cnyPerUsd: rate,
    waiting: models.length === 0,
  }
}

/** Модель не получила цены: деньги нулевые, потому что цены нет, а не потому что их не потратили. */
function resolvedMissing(cost, currency) {
  return cost === 0 && currency === null
}
