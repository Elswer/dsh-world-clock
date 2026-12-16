/**
 * dsh-world-clock — цены моделей и «пиковая» фаза DeepSeek.
 *
 * Таблицы и формула цены перенесены из пакета dsh-api-dashboard 1.7.2
 * (MIT, https://github.com/133563825as-ai/dsh-api-dashboard); снимок прайса —
 * его docs/PRICING-20261010.md. Перенесены только данные и чистые функции:
 * ни сети, ни балансов, ни конфигурации панели, ни зависимостей здесь нет.
 * Постатейные ссылки на официальные страницы вендоров остались в источнике.
 *
 * Условия MIT требуют нести copyright и текст разрешения источника вместе с
 * производной работой: они лежат в THIRD-PARTY-NOTICES.md (в архиве и в
 * установленном пакете), а сам LICENSE перечисляет оба copyright.
 *
 * Отличие от источника одно и сознательное: неизвестная модель НЕ получает
 * «цену по умолчанию». Токены такой модели считаются и показываются, деньги —
 * нет, а в подсказке появляется отметка «нет цены». Выдуманная цена хуже
 * отсутствия цены.
 *
 * Единицы: за 1 000 000 токенов в родной валюте модели (CNY у китайских
 * вендоров, USD у зарубежных). Валюты не конвертируются: каждая модель
 * считается в своей, итоги складываются по валютам.
 *
 * @module dsh-world-clock/pricing
 */

/** Версия снимка прайса — печатается в подсказке как «прайс от …». */
export const PRICES_VERSION = "2026-10-10"

/**
 * Приблизительный курс для пересчёта валют тех моделей, у которых нет
 * официальной таблицы во второй валюте: 1 USD = 7 CNY.
 *
 * DeepSeek считается по двум официальным таблицам (`V4_RATES.USD` и
 * `V4_RATES.CNY`), курс к нему не применяется. Для остальных моделей цена
 * публикуется в одной валюте, и вторая получается умножением/делением на этот
 * курс — так же приблизительно, как в dsh-api-dashboard 1.7.2.
 */
export const DEFAULT_CNY_PER_USD = 7

/** Допустимый курс: положительное конечное число, иначе значение по умолчанию. */
function normalizeRate(value) {
  return typeof value === "number" && Number.isFinite(value) && value > 0 ? value : DEFAULT_CNY_PER_USD
}

/**
 * Прайс DeepSeek с разделением на «пик» и «вне пика».
 *
 * Пик — понедельник–пятница, 09:00–12:00 и 14:00–18:00 по Пекину;
 * государственные праздники Китая целиком идут по цене вне пика (см. isPeakTime).
 * Значения — официальные CNY- и USD-таблицы DeepSeek, а не пересчёт одного в другое.
 */
export const V4_RATES = {
  CNY: {
    peak: { "deepseek-flash": { cacheHit: 0.04, cacheMiss: 2, output: 8 }, "deepseek-v4-pro": { cacheHit: 0.3, cacheMiss: 9, output: 27 } },
    offPeak: { "deepseek-flash": { cacheHit: 0.02, cacheMiss: 1, output: 4 }, "deepseek-v4-pro": { cacheHit: 0.15, cacheMiss: 4.5, output: 13.5 } },
  },
  USD: {
    peak: { "deepseek-flash": { cacheHit: 0.006, cacheMiss: 0.3, output: 1.2 }, "deepseek-v4-pro": { cacheHit: 0.044, cacheMiss: 1.32, output: 3.96 } },
    offPeak: { "deepseek-flash": { cacheHit: 0.003, cacheMiss: 0.15, output: 0.6 }, "deepseek-v4-pro": { cacheHit: 0.022, cacheMiss: 0.66, output: 1.98 } },
  },
}

/**
 * Государственные праздники Китая 2026 — в эти дни весь день тариф вне пика.
 *
 * Официальная формулировка DeepSeek: «Peak hours … Monday through Friday,
 * excluding Chinese public holidays. All other hours are off-peak, including
 * weekends and Chinese public holidays in full». Источник: постановление
 * Госсовета КНР об отдыхе в 2026 году.
 *
 * Обслуживание: постановление на следующий год публикуется в ноябре — перед
 * Новым годом таблицу надо дополнять. Для года вне таблицы праздников не
 * признаём (осторожное поведение: чуть завышенная цена).
 * Переносы рабочих выходных (в 2026: 02-14, 02-28, 05-09, 09-20, 10-10) в
 * таблицу не входят: по формулировке они и так вне пика.
 */
const CN_HOLIDAY_RANGES = {
  2026: [
    ['2026-01-01', '2026-01-03'],
    ['2026-02-15', '2026-02-23'],
    ['2026-04-04', '2026-04-06'],
    ['2026-05-01', '2026-05-05'],
    ['2026-06-19', '2026-06-21'],
    ['2026-09-25', '2026-09-27'],
    ['2026-10-01', '2026-10-07'],
  ],
}

/** Лежит ли пекинская дата (yyyy-mm-dd) в праздничном интервале. Год вне таблицы — false. */
export function isCnHoliday(ymd) {
  const ranges = CN_HOLIDAY_RANGES[Number(String(ymd).slice(0, 4))]
  if (!Array.isArray(ranges)) return false
  return ranges.some(([from, to]) => ymd >= from && ymd <= to)
}

/**
 * Дата, день недели и час по Пекину (UTC+8).
 * Сдвиг делается до разбора: иначе у событий между 00:00 и 08:00 по Пекину
 * день недели оказывается на сутки раньше.
 */
export function bjtParts(timestamp) {
  const d = new Date(timestamp + 8 * 3600 * 1000)
  return { weekday: d.getUTCDay(), hour: d.getUTCHours(), ymd: d.toISOString().slice(0, 10) }
}

/**
 * Идёт ли сейчас «пиковый» тариф DeepSeek.
 * Будни: 09–12 и 14–18 по Пекину. Выходные и праздники Китая — весь день вне пика.
 *
 * @param {number} [timestamp] момент в миллисекундах; по умолчанию — сейчас
 */
export function isPeakTime(timestamp = Date.now()) {
  const { weekday, hour, ymd } = bjtParts(timestamp)
  if (weekday === 0 || weekday === 6) return false
  if (isCnHoliday(ymd)) return false
  return (hour >= 9 && hour < 12) || (hour >= 14 && hour < 18)
}

/**
 * Общая таблица цен для всех вендоров, кроме DeepSeek (у него V4_RATES).
 *
 * Ключи — имена моделей как их отдаёт провайдер; запись хранится в родной
 * валюте вендора, поэтому «списать цифру с официальной страницы» и есть
 * правильное действие: никаких делений на семь и умножений на семь.
 */
export const MODEL_PRICES = {
  // ---- OpenAI — USD за миллион токенов ----
  'gpt-6.1-sol':          { cacheHit: 0.10, cacheMiss: 2.00, cacheWrite: 2.50,  output: 10.00 },
  'gpt-6.1-terra':        { cacheHit: 0.05, cacheMiss: 1.00, cacheWrite: 1.25,  output: 5.00 },
  'gpt-6-sol':            { cacheHit: 0.20, cacheMiss: 2.00, cacheWrite: 2.50,  output: 10.00 },
  'gpt-6-luna':           { cacheHit: 0.01, cacheMiss: 0.10, cacheWrite: 0.125, output: 0.50 },
  // ---- Anthropic Claude — USD ----
  'claude-opus-5-5':      { cacheHit: 0.20, cacheMiss: 4.00, cacheWrite: 5.00,  output: 20.00 },
  'claude-sonnet-5-5':    { cacheHit: 0.10, cacheMiss: 2.00, cacheWrite: 2.50,  output: 10.00 },
  'claude-haiku-5-5':     { cacheHit: 0.01, cacheMiss: 0.10, cacheWrite: 0.125, output: 0.50 },
  // ---- OpenAI — USD за миллион токенов ----
  'gpt-6-astra':          { cacheHit: 1.0,   cacheMiss: 10.0,  output: 50.0 },
  'gpt-5.6-sol':          { cacheHit: 0.5,   cacheMiss: 5.0,   output: 30.0 },
  'gpt-5.6-terra':        { cacheHit: 0.2,   cacheMiss: 2.0,   output: 12.0 },
  'gpt-5.6-luna':         { cacheHit: 0.02,  cacheMiss: 0.2,   output: 1.2 },
  'gpt-5.3-codex':        { cacheHit: 0.175, cacheMiss: 1.75,  output: 14.0 },
  // ---- Anthropic Claude — USD ----
  'claude-opus-5':        { cacheHit: 0.5,   cacheMiss: 5.0,   cacheWrite: 6.25,  output: 25.0 },
  'claude-sonnet-5':      { cacheHit: 0.2,   cacheMiss: 2.0,   cacheWrite: 2.5,   output: 10.0 },
  'claude-sonnet-4-6':    { cacheHit: 0.30,  cacheMiss: 3.00,  cacheWrite: 3.75,  output: 15.00 },
  'claude-haiku-4-5':     { cacheHit: 0.10,  cacheMiss: 1.00,  cacheWrite: 1.25,  output: 5.00 },
  'claude-fable-5.1':     { cacheHit: 0.25,  cacheMiss: 10.0,  cacheWrite: 12.5,  output: 50.0 },
  'claude-fable-5.2':     { cacheHit: 0.20,  cacheMiss: 8.0,   cacheWrite: 10.0,  output: 40.0 },
  'claude-fable-5':       { cacheHit: 1.0,   cacheMiss: 10.0,  cacheWrite: 12.5,  output: 50.0 },
  'claude-opus-4-8':      { cacheHit: 0.5,   cacheMiss: 5.0,   cacheWrite: 6.25,  output: 25.0 },
  'claude-sonnet-4-5':    { cacheHit: 0.30,  cacheMiss: 3.0,   cacheWrite: 3.75,  output: 15.0 },
  // ---- Google Gemini — USD ----
  'gemini-3.8-flash':     { cacheHit: 0.075, cacheMiss: 0.75,  output: 3.75 },
  'gemini-4-argon':       { cacheHit: 0.10,  cacheMiss: 2.0,   output: 10.0 },
  'gemini-4-carbon':      { cacheHit: 0.10,  cacheMiss: 2.0,   output: 10.0 },
  'gemini-3.7-flash':     { cacheHit: 0.075, cacheMiss: 0.75,  output: 3.75 },
  'gemini-3.6-flash':     { cacheHit: 0.075, cacheMiss: 0.75,  output: 3.75 },
  'gemini-3.5-flash':     { cacheHit: 0.15,  cacheMiss: 1.5,   output: 9.0 },
  'gemini-3.5-flash-lite':  { cacheHit: 0.03,  cacheMiss: 0.3,  output: 2.5 },
  'gemini-3.1-flash-lite':  { cacheHit: 0.025, cacheMiss: 0.25, output: 1.5 },
  'gemini-3-flash-preview': { cacheHit: 0.05,  cacheMiss: 0.5,  output: 3.0 },
  'gemini-3.1-pro':       { cacheHit: 0.20,  cacheMiss: 2.0,   output: 12.0 },
  'gemini-omni-flash':    { cacheHit: 1.5,   cacheMiss: 1.5,   output: 9.0 },
  'gemini-2.5-pro':       { cacheHit: 0.125, cacheMiss: 1.25,  output: 10.00 },
  'gemini-2.5-flash':     { cacheHit: 0.03,  cacheMiss: 0.3,   output: 2.5 },
  'gemini-2.5-flash-lite':{ cacheHit: 0.01,  cacheMiss: 0.10,  output: 0.40 },
  // ---- xAI Grok — USD ----
  'grok-4.7':             { cacheHit: 0.50,  cacheMiss: 2.0,   output: 6.0 },
  'grok-4.6':             { cacheHit: 0.50,  cacheMiss: 2.0,   output: 6.0 },
  'grok-4.5':             { cacheHit: 0.30,  cacheMiss: 2.0,   output: 6.0 },
  'grok-4.3':             { cacheHit: 0.20,  cacheMiss: 1.25,  output: 2.5 },
  'grok-4.20':            { cacheHit: 0.20,  cacheMiss: 1.25,  output: 2.5 },
  'grok-4.20-reasoning':  { cacheHit: 0.20,  cacheMiss: 1.25,  output: 2.5 },
  'grok-4.20-non-reasoning':       { cacheHit: 0.20, cacheMiss: 1.25, output: 2.5 },
  'grok-4.20-multi-agent-0309':    { cacheHit: 0.20, cacheMiss: 1.25, output: 2.5 },
  'grok-4.20-0309-reasoning':      { cacheHit: 0.20, cacheMiss: 1.25, output: 2.5 },
  'grok-4.20-0309-non-reasoning':  { cacheHit: 0.20, cacheMiss: 1.25, output: 2.5 },
  'grok-build-0.1':       { cacheHit: 0.20,  cacheMiss: 1.0,   output: 2.0 },
  'grok-code-fast-1':     { cacheHit: 0.20,  cacheMiss: 1.0,   output: 2.0 },
  'grok-code-fast':       { cacheHit: 0.20,  cacheMiss: 1.0,   output: 2.0 },
  // ---- Alibaba Bailian Qwen — CNY ----
  'qwen3.8-max':          { cacheHit: 1.5,  cacheMiss: 12,  output: 36 },
  'qwen3.7-max':          { cacheHit: 1.2,  cacheMiss: 12,  output: 36 },
  'qwen3.7-plus':         { cacheHit: 0.16, cacheMiss: 1.6, output: 6.4 },
  'qwen3.7-flash':        { cacheHit: 0.02, cacheMiss: 0.2, output: 0.8 },
  'qwen3.8-flash':        { cacheHit: 0.1,  cacheMiss: 0.8, output: 2.7 },
  'qwen3.8-max-prime':    { cacheHit: 2.4,  cacheMiss: 24,  output: 72 },
  'qwen3.8-omni-flash':   { cacheHit: 0.1,  cacheMiss: 0.8, output: 2.7 },
  'qwen3.5-plus':         { cacheHit: 0.08, cacheMiss: 0.8, output: 4.8 },
  'qwen3.8-27b':          { cacheHit: 0.3,  cacheMiss: 3,   output: 12 },
  'qwen3.6-plus':         { cacheHit: 0.2,  cacheMiss: 2,   output: 12 },
  // ---- Zhipu GLM — CNY ----
  'glm-5.3':              { cacheHit: 2,    cacheMiss: 8,   output: 28 },
  'glm-5.2':              { cacheHit: 2,    cacheMiss: 8,   output: 28 },
  'glm-5.1':              { cacheHit: 2,    cacheMiss: 8,   output: 28 },
  'glm-5-turbo':          { cacheHit: 1.8,  cacheMiss: 7,   output: 26 },
  'glm-5.3-flash':        { cacheHit: 0.23, cacheMiss: 0.8, output: 2.8 },
  'glm-5.3-flashx':       { cacheHit: 0.57, cacheMiss: 2,   output: 7 },
  'glm-5.3-flashx-legal': { cacheHit: 0.57, cacheMiss: 2,   output: 7 },
  'glm-5v-turbo':         { cacheHit: 1.8,  cacheMiss: 7,   output: 26 },
  'glm-5':                { cacheHit: 1.5,  cacheMiss: 6,   output: 22 },
  'glm-4.7':              { cacheHit: 0.8,  cacheMiss: 4,   output: 16 },
  'glm-4.7-flashx':       { cacheHit: 0.1,  cacheMiss: 0.5, output: 3 },
  'glm-4.5-air':          { cacheHit: 0.24, cacheMiss: 1.2, output: 8 },
  'glm-4-air-250414':     { cacheHit: 0.25, cacheMiss: 0.5, output: 0.5 },
  'glm-4-long':           { cacheHit: 0.5,  cacheMiss: 1,   output: 1 },
  'glm-4-flashx':         { cacheHit: 0.05, cacheMiss: 0.1, output: 0.1 },
  // ---- Kimi / Moonshot — CNY ----
  'kimi-k3':              { cacheHit: 2,    cacheMiss: 20,  cacheWrite: 20, output: 100 },
  'kimi-k3.1-pro':        { cacheHit: 1.3,  cacheMiss: 13,  cacheWrite: 13, output: 68 },
  'kimi-k3.1-pro-highspeed': { cacheHit: 1.3, cacheMiss: 26, cacheWrite: 26, output: 136 },
  'kimi-k2.7-code':       { cacheHit: 1.3,  cacheMiss: 6.5, output: 27 },
  'kimi-k2.7-code-highspeed': { cacheHit: 2.6, cacheMiss: 13, output: 54 },
  'kimi-k2.6':            { cacheHit: 1.1,  cacheMiss: 6.5, output: 27 },
  'kimi-k2.5':            { cacheHit: 0.679, cacheMiss: 3.864, output: 20.279 },
  // ---- ByteDance Seed — CNY ----
  'doubao-seed-2.0-pro-32k':   { cacheHit: 0.616, cacheMiss: 3.087, output: 15.449 },
  'doubao-seed-2.0-pro-128k':  { cacheHit: 0.924, cacheMiss: 4.634, output: 23.17 },
  'doubao-seed-2.0-pro-256k':  { cacheHit: 1.855, cacheMiss: 9.268, output: 46.347 },
  'doubao-seed-2.0-lite-32k':  { cacheHit: 0.119, cacheMiss: 0.581, output: 3.479 },
  'doubao-seed-2.0-lite-128k': { cacheHit: 0.175, cacheMiss: 0.868, output: 5.215 },
  'doubao-seed-2.0-lite-256k': { cacheHit: 0.35,  cacheMiss: 1.736, output: 10.43 },
  'doubao-seed-2.0-mini-32k':  { cacheHit: 0.042, cacheMiss: 0.196, output: 1.932 },
  'doubao-seed-2.0-mini-128k': { cacheHit: 0.077, cacheMiss: 0.385, output: 3.864 },
  'doubao-seed-2.0-mini-256k': { cacheHit: 0.154, cacheMiss: 0.77,  output: 7.721 },
  'doubao-seed-2.0-code-32k':  { cacheHit: 0.616, cacheMiss: 3.087, output: 15.449 },
  'doubao-seed-2.0-code-128k': { cacheHit: 0.924, cacheMiss: 4.634, output: 23.17 },
  'doubao-seed-2.0-code-256k': { cacheHit: 1.855, cacheMiss: 9.268, output: 46.347 },
  'seed-2.1-turbo':       { cacheHit: 0.6,  cacheMiss: 3,   output: 15 },
  'seed-2.1-pro':         { cacheHit: 1.2,  cacheMiss: 6,   output: 30 },
  // ---- MiniMax — CNY ----
  'minimax-m2.7':           { cacheHit: 0.42, cacheMiss: 2.1, output: 8.4 },
  'minimax-m2.7-highspeed': { cacheHit: 0.42, cacheMiss: 4.2, output: 16.8 },
  'minimax-m3':             { cacheHit: 0.42, cacheMiss: 2.1, output: 8.4 },
  'minimax-m3.1-flash':     { cacheHit: 0.10, cacheMiss: 1.0, output: 4.0 },
  // ---- Meituan LongCat — CNY ----
  'longcat-2.0':          { cacheHit: 0.1,  cacheMiss: 5,   output: 20 },
  // ---- Tencent Hunyuan — CNY ----
  'hunyuan-2.0-instruct-128k': { cacheHit: 4.347, cacheMiss: 4.347, output: 10.745 },
  'hunyuan-2.0-think-128k':    { cacheHit: 5.117, cacheMiss: 5.117, output: 20.468 },
  'hunyuan-turbo-s':           { cacheHit: 0.77,  cacheMiss: 0.77,  output: 1.932 },
  'hy4':                  { cacheHit: 0.3,  cacheMiss: 6,   output: 18 },
  // ---- StepFun Step — CNY ----
  'step-3.7-flash':       { cacheHit: 0.27, cacheMiss: 1.35, output: 8.1 },
  'step-3.5-flash':       { cacheHit: 0.14, cacheMiss: 0.7,  output: 2.1 },
  'step-5-preview':       { cacheHit: 0.70, cacheMiss: 7,    output: 20 },
  'step-1o-turbo-vision': { cacheHit: 0.5,  cacheMiss: 2.5,  output: 8 },
  // ---- Xiaomi MiMo — CNY ----
  'mimo-v2.6-pro':        { cacheHit: 0.025, cacheMiss: 3, output: 6 },
  'mimo-v2.6-flash':      { cacheHit: 0.02,  cacheMiss: 1, output: 2 },
  'mimo-v2.6-pro-ultraspeed': { cacheHit: 0.25, cacheMiss: 30, output: 60 },
  'mimo-v2.5':            { cacheHit: 0.02,  cacheMiss: 1, output: 2 },
  'mimo-v2.5-pro':        { cacheHit: 0.025, cacheMiss: 3, output: 6 },
  // ---- OpenAI — USD за миллион токенов ----
  'gpt-4o':               { cacheHit: 1.25,  cacheMiss: 2.5,  output: 10 },
  'gpt-4o-mini':          { cacheHit: 0.075, cacheMiss: 0.15, output: 0.6 },
  'gpt-4-turbo':          { cacheHit: 5,     cacheMiss: 10,   output: 30 },
  'gpt-4':                { cacheHit: 15,    cacheMiss: 30,   output: 60 },
  'o1':                   { cacheHit: 7.5,   cacheMiss: 15,   output: 60 },
  'o1-mini':              { cacheHit: 0.55,  cacheMiss: 1.1,  output: 4.4 },
  'o3-mini':              { cacheHit: 0.55,  cacheMiss: 1.1,  output: 4.4 },
  // ---- Anthropic Claude — USD ----
  'claude-3-5-sonnet':    { cacheHit: 0.3,   cacheMiss: 3,    output: 15 },
  'claude-3-5-haiku':     { cacheHit: 0.08,  cacheMiss: 0.8,  output: 4 },
  'claude-3-opus':        { cacheHit: 1.5,   cacheMiss: 15,   output: 75 },
  // ---- Google Gemini — USD ----
  'gemini-2.0-flash':     { cacheHit: 0.025, cacheMiss: 0.1,  output: 0.4 },
  'gemini-2.0-pro':       { cacheHit: 0.625, cacheMiss: 2.5,  output: 10 },
  'gemini-1.5-pro':       { cacheHit: 0.875, cacheMiss: 3.5,  output: 10.5 },
  // ---- DeepSeek (устаревшие имена; живой прайс — V4_RATES) — CNY ----
  'deepseek-chat':        { cacheHit: 0.1,   cacheMiss: 1,    output: 2 },
  'deepseek-reasoner':    { cacheHit: 0.2,   cacheMiss: 2,    output: 8 },
  'deepseek-r1':          { cacheHit: 0.2,   cacheMiss: 2,    output: 8 },
  // ---- Zhipu GLM — CNY ----
  'glm-4-plus':           { cacheHit: 2.5,   cacheMiss: 5,    output: 5 },
  'glm-4-flash':          { cacheHit: 0.05,  cacheMiss: 0.1,  output: 0.1 },
  // ---- Alibaba Bailian Qwen — CNY ----
  'qwen-plus':            { cacheHit: 0.08,  cacheMiss: 0.8,  output: 2 },
  'qwen-max':             { cacheHit: 0.24,  cacheMiss: 2.4,  output: 9.6 },
  'qwen-turbo':           { cacheHit: 0.03,  cacheMiss: 0.3,  output: 0.6 },
  'qwen2.5-72b-instruct': { cacheHit: 2,     cacheMiss: 4,    output: 12 },
  // ---- Kimi / Moonshot — CNY ----
  'moonshot-v1-8k':       { cacheHit: 0.6,   cacheMiss: 1.2,  output: 2.4 },
  'moonshot-v1-32k':      { cacheHit: 1.2,   cacheMiss: 2.4,  output: 4.8 },
  'moonshot-v1-128k':     { cacheHit: 3,     cacheMiss: 6,    output: 12 },
  // ---- StepFun Step — CNY ----
  'step-1-flash':         { cacheHit: 0.5,   cacheMiss: 1,    output: 2 },
  'step-1-8k':            { cacheHit: 2,     cacheMiss: 4,    output: 8 },
  'step-1-32k':           { cacheHit: 4,     cacheMiss: 8,    output: 15 },
  // ---- Прочие — USD ----
  'mistral-large':        { cacheHit: 1.5,   cacheMiss: 3,    output: 9 },
  'groq-llama-3.3-70b':  { cacheHit: 0.29,  cacheMiss: 0.59, output: 0.79 },
  'openrouter-auto':      { cacheHit: 0.5,   cacheMiss: 1,    output: 2 },
}

/** Префиксы зарубежных вендоров (родная валюта — USD). */
const OVERSEAS_MODEL_PREFIXES = ["gpt-", "gpt", "o1", "o3", "o4", "chatgpt", "claude", "gemini", "grok", "mistral", "groq-", "llama", "command-", "openrouter-"]

/** Префиксы китайских вендоров (родная валюта — CNY). */
const DOMESTIC_MODEL_PREFIXES = ["deepseek", "glm", "kimi", "moonshot", "step-", "qwen", "mimo", "doubao", "seed-", "hunyuan", "minimax", "longcat", "abab", "ernie", "spark", "yi-", "hy4"]

/**
 * Вендорская принадлежность модели: "overseas" | "domestic" | null.
 * Берётся самый длинный подходящий префикс, чтобы короткий не перебил длинный.
 *
 * @param {string} model
 * @returns {"overseas"|"domestic"|null}
 */
export function modelRegion(model) {
  if (typeof model !== "string" || model === "") return null
  const name = model.toLowerCase()
  const longest = (list) => list.filter((prefix) => name.startsWith(prefix)).sort((a, b) => b.length - a.length)[0] ?? null
  const domestic = longest(DOMESTIC_MODEL_PREFIXES)
  const overseas = longest(OVERSEAS_MODEL_PREFIXES)
  if (domestic !== null && overseas !== null) return domestic.length >= overseas.length ? "domestic" : "overseas"
  if (domestic !== null) return "domestic"
  if (overseas !== null) return "overseas"
  return null
}

/**
 * Валюта, в которой вендор публикует цену модели.
 * Неизвестный вендор трактуется как китайский: большинство моделей в логах — оттуда.
 */
export function nativeCurrencyOf(model) {
  return modelRegion(model) === "overseas" ? "USD" : "CNY"
}

/**
 * Допустимые «безопасные» суффиксы имени модели: дата, версия, метка сборки.
 * Всё остальное — другая модель, и подставлять ей чужую цену нельзя
 * (иначе gpt-4.1 получил бы цену gpt-4, которая выше в разы).
 */
const SAFE_SUFFIX_RE = /^[-_](?:v?\d[\w.-]*|latest|preview|exp|experimental)$/i

/**
 * Поиск цены в общей таблице: сначала точное имя, затем «безопасный» префикс.
 *
 * @param {string} model
 * @returns {{cacheHit:number, cacheMiss:number, cacheWrite?:number, output:number}|null}
 */
export function matchModelPrice(model) {
  const exact = MODEL_PRICES[model]
  if (exact) return exact
  const candidates = Object.keys(MODEL_PRICES).filter((key) => model.startsWith(key)).sort((a, b) => b.length - a.length)
  for (const key of candidates) {
    if (SAFE_SUFFIX_RE.test(model.slice(key.length))) return MODEL_PRICES[key]
  }
  return null
}

/** Снимок записи цены: наружу не уходит ссылка на таблицу. */
function snapshotPrice(entry) {
  const price = { cacheHit: entry.cacheHit, cacheMiss: entry.cacheMiss, output: entry.output }
  if (typeof entry.cacheWrite === "number") price.cacheWrite = entry.cacheWrite
  return price
}

/**
 * Цена модели на конкретную фазу.
 *
 * Приоритет: переопределение из config.prices, затем таблица фаз V4, затем
 * общая таблица, затем null. Последний шаг принципиален: null означает
 * «цены нет», и вызывающий код обязан показать это, а не подставить похожее число.
 *
 * @param {string} model имя модели из лога
 * @param {"peak"|"offPeak"|null} [phase] фаза на момент события; null — решать по текущему времени
 * @param {Record<string, {cacheHit:number, cacheMiss:number, cacheWrite?:number, output:number}>|null} [overrides]
 * @returns {{price: {cacheHit:number, cacheMiss:number, cacheWrite?:number, output:number}, currency: string}|null}
 */
export function resolvePrice(model, phase = null, overrides = null) {
  if (typeof model !== "string" || model === "") return null

  // Переопределение пользователя: валюта — его ответственность, ничего не подмешиваем.
  if (overrides && Object.prototype.hasOwnProperty.call(overrides, model) && overrides[model]) {
    const entry = overrides[model]
    const currency = typeof entry.currency === "string" && entry.currency !== "" ? entry.currency.toUpperCase() : nativeCurrencyOf(model)
    return { price: snapshotPrice(entry), currency }
  }

  const currency = nativeCurrencyOf(model)
  const bucket =
    model.startsWith("deepseek-v4") || model.startsWith("deepseek-flash")
      ? model.startsWith("deepseek-v4-pro")
        ? "deepseek-v4-pro"
        : "deepseek-flash"
      : null

  if (bucket !== null) {
    const table = V4_RATES[currency] ?? V4_RATES.CNY
    const slot = phase === "peak" ? table.peak : phase === "offPeak" ? table.offPeak : isPeakTime() ? table.peak : table.offPeak
    const hit = slot[bucket]
    if (hit) return { price: snapshotPrice(hit), currency }
  }

  const entry = matchModelPrice(model)
  if (entry) return { price: snapshotPrice(entry), currency }
  return null
}

/**
 * Пересчитать цену из одной валюты в другую.
 *
 * Пересчёт возможен только между USD и CNY: для остальных валют курса нет, и
 * возвращается null — вызывающий код обязан показать «нет пересчёта», а не
 * выдуманное число. Одинаковая валюта возвращает копию с сохранением
 * `cacheWrite`.
 *
 * @param {{cacheHit:number, cacheMiss:number, cacheWrite?:number, output:number}} price
 * @param {string} from код исходной валюты
 * @param {string} to код целевой валюты
 * @param {number} [cnyPerUsd] сколько юаней в долларе
 * @returns {{cacheHit:number, cacheMiss:number, cacheWrite?:number, output:number}|null}
 */
export function convertPrice(price, from, to, cnyPerUsd = DEFAULT_CNY_PER_USD) {
  if (!price || typeof price !== "object") return null
  const source = typeof from === "string" ? from.toUpperCase() : ""
  const target = typeof to === "string" ? to.toUpperCase() : ""
  if (source === "" || target === "") return null
  if (source === target) return snapshotPrice(price)

  const rate = normalizeRate(cnyPerUsd)
  let factor
  if (source === "USD" && target === "CNY") factor = rate
  else if (source === "CNY" && target === "USD") factor = 1 / rate
  else return null

  const converted = {
    cacheHit: price.cacheHit * factor,
    cacheMiss: price.cacheMiss * factor,
    output: price.output * factor,
  }
  if (typeof price.cacheWrite === "number") converted.cacheWrite = price.cacheWrite * factor
  return converted
}

/**
 * Цена модели сразу в валюте отображения.
 *
 * DeepSeek получает точную цену из официальной таблицы нужной валюты: USD и
 * CNY — две независимые таблицы, а не пересчёт одна из другой. Остальные
 * модели пересчитываются с курсом `cnyPerUsd`; если валюты несовместимы
 * (например, EUR из переопределения), возвращается null.
 *
 * @param {string} model имя модели из лога
 * @param {"USD"|"CNY"|string} currency целевая валюта
 * @param {"peak"|"offPeak"|null} [phase] фаза DeepSeek; null — решать по текущему времени
 * @param {Record<string, object>|null} [overrides] переопределения цен
 * @param {number} [cnyPerUsd] курс для не-DeepSeek моделей
 * @returns {{price: object}|null} цена в целевой валюте или null
 */
export function resolvePriceInCurrency(model, currency, phase = null, overrides = null, cnyPerUsd = DEFAULT_CNY_PER_USD) {
  if (typeof model !== "string" || model === "") return null
  const target = typeof currency === "string" ? currency.toUpperCase() : ""
  if (target === "") return null

  // Переопределение пользователя: валюта записи важнее родной валюты модели.
  if (overrides && Object.prototype.hasOwnProperty.call(overrides, model) && overrides[model]) {
    const entry = overrides[model]
    const source =
      typeof entry.currency === "string" && entry.currency !== "" ? entry.currency.toUpperCase() : nativeCurrencyOf(model)
    const price = convertPrice(entry, source, target, cnyPerUsd)
    return price === null ? null : { price }
  }

  const bucket =
    model.startsWith("deepseek-v4") || model.startsWith("deepseek-flash")
      ? model.startsWith("deepseek-v4-pro")
        ? "deepseek-v4-pro"
        : "deepseek-flash"
      : null

  if (bucket !== null && V4_RATES[target]) {
    const table = V4_RATES[target]
    const slot = phase === "peak" ? table.peak : phase === "offPeak" ? table.offPeak : isPeakTime() ? table.peak : table.offPeak
    const hit = slot[bucket]
    if (hit) return { price: snapshotPrice(hit) }
  }

  const entry = matchModelPrice(model)
  if (!entry) return null
  const price = convertPrice(entry, nativeCurrencyOf(model), target, cnyPerUsd)
  return price === null ? null : { price }
}

/**
 * Стоимость набора токенов по цене за миллион.
 *
 * Запись в кэш оценивается отдельным тарифом, а если вендор его не публикует —
 * по цене обычного ввода (так же считает источник).
 *
 * @param {{uncachedInputTokens:number, cacheReadTokens:number, cacheWriteTokens:number, outputTokens:number}} buckets
 * @param {{cacheHit:number, cacheMiss:number, cacheWrite?:number, output:number}} price
 * @returns {number} стоимость в валюте цены
 */
export function costOf(buckets, price) {
  if (!buckets || !price) return 0
  const write = typeof price.cacheWrite === "number" ? price.cacheWrite : price.cacheMiss
  return (
    buckets.uncachedInputTokens * price.cacheMiss +
    buckets.cacheWriteTokens * write +
    buckets.cacheReadTokens * price.cacheHit +
    buckets.outputTokens * price.output
  ) / 1e6
}
