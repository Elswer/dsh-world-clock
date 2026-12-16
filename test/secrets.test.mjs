/**
 * Чего в плагине нет: ключей провайдеров и сетевых запросов.
 *
 * Часы считают расход по логам сессий, которые им отдаёт DSH. Ни к qcode, ни
 * к DeepSeek они не обращаются, ключей не читают и не хранят: провайдеры и их
 * API-ключи — забота DSH (настройки провайдеров или переменные окружения).
 * Этот тест сторожит границу: если кто-то однажды добавит `fetch` со ключом
 * или положит ключ в localStorage, проверка упадёт.
 *
 * Запуск: node test/secrets.test.mjs
 */

import assert from "node:assert/strict"
import { readdirSync, readFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"

const here = dirname(fileURLToPath(import.meta.url))
const root = join(here, "..")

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

/** Ровно то, что уезжает в профиль и в архив: код и конфигурация пакета. */
function publishedFiles() {
  const libDir = join(root, "lib")
  const lib = readdirSync(libDir)
    .filter((name) => name.endsWith(".js"))
    .map((name) => ({ name: join("lib", name), source: readFileSync(join(libDir, name), "utf8") }))
  const extra = ["cordis.patch.yml", "package.json"].map((name) => ({
    name,
    source: readFileSync(join(root, name), "utf8")
  }))
  return [...lib, ...extra]
}

const files = publishedFiles()

/** Вызовы сети: плагину они не нужны ни для часов, ни для расхода. */
const NETWORK = [
  { name: "fetch()", pattern: /(^|[^.\w])fetch\s*\(/ },
  { name: "XMLHttpRequest", pattern: /XMLHttpRequest/ },
  { name: "WebSocket", pattern: /new\s+WebSocket\s*\(/ },
  { name: "navigator.sendBeacon", pattern: /sendBeacon\s*\(/ },
  { name: "http/https-модуль Node", pattern: /(from|require\()\s*["'](node:)?https?["']/ }
]

/** Ключи: ни самих ключей, ни способа их прочитать из окружения. */
const KEYS = [
  { name: "ключ вида sk-…", pattern: /\bsk-[A-Za-z0-9_-]{8,}/ },
  { name: "заголовок Authorization", pattern: /Authorization\s*:/i },
  { name: "Bearer с токеном", pattern: /Bearer\s+[A-Za-z0-9._-]{8,}/ },
  { name: "поле apiKey с ключом", pattern: /["']?api[_-]?key["']?\s*[:=]\s*["'][A-Za-z0-9_\-]{16,}["']/i },
  { name: "ключ из окружения", pattern: /process\.env\.[A-Za-z0-9_]*(KEY|TOKEN|SECRET)/ },
  { name: "ввод пароля или ключа", pattern: /type\s*:\s*["'](password|secret)["']/i }
]

test("в плагине нет сетевых вызовов", () => {
  for (const file of files) {
    for (const check of NETWORK) {
      assert.ok(!check.pattern.test(file.source), `${file.name}: найден ${check.name}`)
    }
  }
})

test("в плагине нет ключей и полей для их ввода", () => {
  for (const file of files) {
    for (const check of KEYS) {
      assert.ok(!check.pattern.test(file.source), `${file.name}: найден ${check.name}`)
    }
  }
})

test("в браузерное хранилище попадают только настройки показа", () => {
  const client = files.find((file) => file.name === join("lib", "client.js")).source
  const prefix = "dsh-world-clock:"

  const literals = [...client.matchAll(/localStorage\.(?:setItem|getItem)\(\s*"([^"]*)"/g)].map((match) => match[1])
  for (const key of literals) assert.ok(key.startsWith(prefix), `литеральный ключ ${key} без префикса плагина`)

  const defs = [...client.matchAll(/var\s+(\w*KEY)\s*=\s*"([^"]+)"/g)]
  assert.ok(defs.length >= 8, "ключи настроек объявлены константами")
  for (const [, name, value] of defs) assert.ok(value.startsWith(prefix), `${name} = ${value} без префикса плагина`)

  // Значения — только предпочтения: город, валюта, объём, галочки. Ни сумм, ни ключей.
  const writes = [...client.matchAll(/window\.localStorage\.setItem\([^)]*\)/g)].map((match) => match[0])
  for (const write of writes) {
    assert.match(write, /_KEY/, `запись в хранилище мимо константы: ${write}`)
  }
})

if (failures > 0) {
  console.log(`\n${failures} проверок не прошло`)
  process.exit(1)
}
console.log("\nключей и сети в плагине нет")
