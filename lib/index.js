/**
 * dsh-world-clock — хостовая половина плагина.
 *
 * Часы живут в браузере (`lib/client.js`), но число под ними считает хост:
 * токены и деньги берутся из лога сессии, а лог виден только здесь. Работа
 * хоста — одна проекция `worldClockSpend` в `ctx.sessionProjections`:
 * реестр сам прогоняет её по committed-событиям, кладёт значение в summary
 * каждой строки списка сессий и отдаёт в поток открытого чата. Клиенту
 * остаётся прочитать готовое число — без своих запросов и без опроса.
 *
 * Ничего обязательного у плагина нет: без `sessionProjections` (старый профиль)
 * часы продолжают работать без строки расхода, поэтому `inject` пуст, а все
 * сервисы берутся через `ctx.inject`. Ошибка в этой половине роняет загрузку
 * страницы целиком, поэтому каждый шаг обёрнут в try/catch и пишет warn.
 *
 * @module dsh-world-clock
 */

import { DEFAULT_CNY_PER_USD, PRICES_VERSION } from "./pricing.js"
import { applyEvent, initState, summarizeUsage } from "./usage.js"

/** Обязательных сервисов нет. */
export const inject = []

/** Схемы проверяются только через `.parse`, поэтому полноценный валидатор не нужен. */
const passthrough = { parse: (value) => value }

/** Ключ проекции: он же имя поля в `projectionValues` строки списка сессий. */
export const PROJECTION_KEY = "worldClockSpend"

/**
 * Версия состояния проекции. Поднимается при изменении полей состояния или
 * семантики свёртки — старые чекпойнты после этого не восстанавливаются.
 */
export const STATE_VERSION = 1

/**
 * Вид проекции для клиента: всё, что нужно строке под часами, и ничего лишнего.
 *
 * `tokens` вернулись в вид в 0.5.0: их просят и строка, и панель, и отчёт.
 * Разбивка — та же, по которой считаются деньги (`uncachedInput`, `cacheRead`,
 * `cacheWrite`, `output`); клиент сам решает, какие виды показывать.
 *
 * `displayCostByCurrency` — суммы в обеих валютах показа (USD и CNY); клиент
 * переключает их кликом по знаку, не пересчитывая ничего сам.
 *
 * Одинаковое состояние даёт **тот же** объект: реестр сравнивает виды через
 * `Object.is`, и без этого кэша каждое событие публиковало бы «изменение»,
 * даже когда расход не менялся.
 *
 * @param {object} state состояние проекции
 * @param {{prices?: object, cnyPerUsd?: number}|null} config конфигурация плагина
 * @param {WeakMap<object, object>} cache кэш «состояние → вид»
 * @returns {object} вид для клиента
 */
function viewOf(state, config, cache) {
  const cached = cache.get(state)
  if (cached !== undefined) return cached

  const summary = summarizeUsage(state, config)
  const providers = []
  for (const provider of summary.providers) {
    providers.push({
      id: provider.id,
      costByCurrency: provider.costByCurrency,
      displayCostByCurrency: provider.displayCostByCurrency,
      tokens: provider.tokens,
    })
  }

  const cnyPerUsd =
    config && typeof config.cnyPerUsd === "number" && Number.isFinite(config.cnyPerUsd) && config.cnyPerUsd > 0
      ? config.cnyPerUsd
      : DEFAULT_CNY_PER_USD

  const view = {
    sessionId: typeof state.sessionId === "string" ? state.sessionId : "",
    waiting: summary.waiting,
    costByCurrency: summary.costByCurrency,
    displayCostByCurrency: summary.displayCostByCurrency,
    tokens: summary.tokens,
    providers,
    models: summary.models,
    unpriced: summary.unpriced,
    unconverted: summary.unconverted,
    /** Момент последнего события с расходом — по нему клиент показывает «когда». */
    at: Number.isFinite(state.lastAt) ? state.lastAt : 0,
    /** Версия снимка прайса: клиент печатает её в подсказке. */
    prices: PRICES_VERSION,
    /** Курс, которым пересчитаны не-DeepSeek модели; клиент пишет его в панели. */
    cnyPerUsd,
  }
  cache.set(state, view)
  return view
}

/**
 * Определение проекции в терминах реестра.
 *
 * `init` получает заголовок сессии и точную границу наследования fork:
 * всё, что раньше неё, — чужая работа, и в расход не идёт.
 *
 * @param {() => object} getConfig конфигурация плагина
 * @param {WeakMap<object, object>} cache кэш видов
 */
export function createProjectionDefinition(getConfig, cache) {
  return {
    key: PROJECTION_KEY,
    stateVersion: STATE_VERSION,
    stateSchema: passthrough,
    init: (header, inheritedEventCount) => initState(header, inheritedEventCount),
    apply: (state, event) => applyEvent(state, event),
    wire: {
      viewSchema: passthrough,
      view: (state) => viewOf(state, getConfig(), cache)
    }
  }
}

/**
 * Конфигурация по умолчанию. Дублируется в `cordis.patch.yml`, чтобы профиль
 * видел те же значения, что и код без конфигурации.
 */
export const DEFAULT_CONFIG = Object.freeze({
  prices: {},
  cnyPerUsd: DEFAULT_CNY_PER_USD,
})

/**
 * Привести пользовательскую конфигурацию к известной форме.
 * Молчаливые исправления здесь безопаснее падения: часы не должны пропадать
 * из-за опечатки в цене или курсе. Настраиваются прайс моделей и курс USD/CNY.
 *
 * @param {object|null|undefined} config то, что пришло из `cordis.patch.yml`
 */
export function normalizeConfig(config) {
  const source = config !== null && typeof config === "object" ? config : {}
  const prices = source.prices
  const usable = prices !== null && typeof prices === "object" && !Array.isArray(prices)
  const rate = source.cnyPerUsd
  const cnyPerUsd =
    typeof rate === "number" && Number.isFinite(rate) && rate > 0 ? rate : DEFAULT_CNY_PER_USD
  return { prices: usable ? prices : {}, cnyPerUsd }
}

/** Лог, который не может уронить плагин. */
function warn(ctx, message, error) {
  const text = error && error.message ? `${message}: ${error.message}` : message
  try {
    if (ctx && ctx.logger && typeof ctx.logger.warn === "function") ctx.logger.warn(text)
    else if (typeof console !== "undefined" && console.warn) console.warn(text, error)
  } catch (nested) {
    /* молчим: плагин не должен ронять загрузку страницы */
  }
}

/** Регистрация проекции; ошибки логируются, но плагин остаётся живым. */
function registerProjection(ctx, config) {
  const cache = new WeakMap()
  try {
    ctx.inject(["sessionProjections"], (projectionCtx) => {
      let registry = null
      try {
        registry = projectionCtx.sessionProjections
      } catch (error) {
        warn(ctx, "dsh-world-clock: нет реестра проекций", error)
        return
      }
      if (!registry || typeof registry.register !== "function") return

      let registration = null
      try {
        registration = registry.register(createProjectionDefinition(() => config, cache))
      } catch (error) {
        warn(ctx, "dsh-world-clock: проекция не зарегистрирована", error)
        return
      }
      // Регистрация асинхронна (thenable): синхронный try/catch её не поймает.
      // Неудачу достаточно записать в лог — часы обойдутся без строки расхода.
      try {
        Promise.resolve(registration).catch((error) => {
          warn(ctx, "dsh-world-clock: проекция отклонена реестром", error)
        })
      } catch (error) {
        warn(ctx, "dsh-world-clock: регистрация проекции не принята", error)
      }
    })
  } catch (error) {
    warn(ctx, "dsh-world-clock: не удалось подключить проекцию", error)
  }
}

/**
 * Точка входа хостовой половины.
 *
 * @param {object} ctx контекст плагина Cordis
 * @param {object} [config] конфигурация из `cordis.patch.yml`
 */
export function apply(ctx, config) {
  if (ctx === null || ctx === undefined) return
  const normalized = normalizeConfig(config)
  registerProjection(ctx, normalized)
}

export const __testing = { viewOf }
