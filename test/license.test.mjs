/**
 * Проверка лицензионной гигиены пакета: MIT требует, чтобы уведомление об
 * авторских правах и текст разрешения шли вместе с производной работой.
 *
 * Тест читает реальные файлы пакета, а не строки в коде: важно, чтобы
 * THIRD-PARTY-NOTICES.md существовал, содержал полный текст MIT источника и
 * был перечислен там, откуда его заберут сборка архива (`files` в package.json)
 * и установка в профиль (`FILES` в scripts/install-profile.mjs). Иначе он
 * молча не доедет до пользователя — а именно это и было нарушено в 0.4.0.
 *
 * Запуск: node test/license.test.mjs
 */

import assert from "node:assert/strict"
import { existsSync, readFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"

const here = dirname(fileURLToPath(import.meta.url))
const root = join(here, "..")
const read = (...parts) => readFileSync(join(root, ...parts), "utf8")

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

/** Тело текста лицензии без строки copyright: она у каждой работы своя. */
const PERMISSION_BODY = [
  "Permission is hereby granted, free of charge, to any person obtaining a copy",
  "of this software and associated documentation files (the \"Software\"), to deal",
  "in the Software without restriction, including without limitation the rights",
  "to use, copy, modify, merge, publish, distribute, sublicense, and/or sell",
  "copies of the Software, and to permit persons to whom the Software is",
  "furnished to do so, subject to the following conditions:",
  "",
  "The above copyright notice and this permission notice shall be included in all",
  "copies or substantial portions of the Software.",
].join("\n")

const DISCLAIMER = [
  "THE SOFTWARE IS PROVIDED \"AS IS\", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR",
  "IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,",
  "FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT.",
].join("\n")

/** Переносы строк приводятся к \n: файл могли отредактировать на Windows. */
const normalize = (text) => text.replace(/\r\n/g, "\n")

/** JSON.parse не терпит BOM, а редакторы Windows его добавляют. */
const readJson = (...parts) => JSON.parse(read(...parts).replace(/^\uFEFF/, ""))

const noticesPath = join(root, "THIRD-PARTY-NOTICES.md")
const notices = existsSync(noticesPath) ? normalize(read("THIRD-PARTY-NOTICES.md")) : ""

const manifest = readJson("package.json")
const installer = normalize(read("scripts", "install-profile.mjs"))

//#region файлы на месте

test("THIRD-PARTY-NOTICES.md существует и непустой", () => {
  assert.ok(existsSync(noticesPath), "нет THIRD-PARTY-NOTICES.md в корне пакета")
  assert.ok(notices.trim().length > 500, "файл подозрительно короткий")
})

test("LICENSE пакета существует и остаётся MIT", () => {
  const license = normalize(read("LICENSE"))
  assert.match(license, /^MIT License\n/)
  assert.match(license, /Permission is hereby granted/)
})

//#endregion

//#region требование MIT

test("notices несут copyright источника дословно", () => {
  assert.ok(
    notices.includes("Copyright (c) 2026 dsh-api-dashboard contributors"),
    "нет строки copyright источника — MIT требует именно её",
  )
})

test("notices несут полный текст разрешения MIT источника", () => {
  assert.ok(notices.includes(PERMISSION_BODY), "текст разрешения (permission notice) отсутствует или искажён")
  assert.ok(notices.includes(DISCLAIMER), "отказ от гарантий отсутствует или искажён")
})

test("свой LICENSE объявляет и свой copyright, и copyright источника", () => {
  const license = normalize(read("LICENSE"))
  assert.ok(license.includes("Copyright (c) 2026 dsh-world-clock contributors"), "потерян собственный copyright")
  assert.ok(
    license.includes("Copyright (c) 2026 dsh-api-dashboard contributors"),
    "LICENSE снова содержит только свой copyright — это и было нарушением",
  )
})

test("notices называют источник ссылкой и версию, с которой снят прайс", () => {
  assert.ok(notices.includes("https://github.com/133563825as-ai/dsh-api-dashboard"), "нет ссылки на репозиторий источника")
  assert.ok(notices.includes("1.7.2"), "не указана версия источника")
})

test("notices называют автора исходного плагина и проверенную лицензию первоисточника", () => {
  assert.ok(notices.includes("https://github.com/133563825as-ai)"), "нет ссылки на разработчика исходного плагина")
  assert.ok(
    notices.includes("https://github.com/133563825as-ai/dsh-api-dashboard/blob/693a85f1d915fd6fcc5caba27aa06a25a4a4f6db/LICENSE"),
    "нет закреплённой ссылки на файл лицензии первоисточника",
  )
})

test("notices перечисляют заимствованное по файлам", () => {
  for (const file of ["lib/pricing.js", "lib/usage.js"]) {
    assert.ok(notices.includes(file), `не сказано, что заимствовано в ${file}`)
  }
})

//#endregion

//#region файл доедет до пользователя

test("package.json кладёт notices в архив", () => {
  assert.ok(Array.isArray(manifest.files), "нет списка files в package.json")
  assert.ok(
    manifest.files.includes("THIRD-PARTY-NOTICES.md"),
    "THIRD-PARTY-NOTICES.md не в files — pnpm pack его выбросит",
  )
  assert.ok(manifest.files.includes("LICENSE"), "LICENSE не в files")
})

test("package.json кладёт в архив обе локали документации и скриншот", () => {
  for (const file of ["README.md", "README.en.md", "screenshot.png"]) {
    assert.ok(manifest.files.includes(file), `${file} не в files`)
  }
})

test("package.json указывает репозиторий, домашнюю страницу и баг-трекер", () => {
  assert.match(manifest.repository?.url ?? "", /^git\+https:\/\/github\.com\/Elswer\/dsh-world-clock\.git$/)
  assert.equal(manifest.homepage, "https://github.com/Elswer/dsh-world-clock#readme")
  assert.equal(manifest.bugs?.url, "https://github.com/Elswer/dsh-world-clock/issues")
  assert.equal(manifest.license, "MIT")
})

test("scripts/install-profile.mjs копирует notices в профиль", () => {
  assert.ok(
    installer.includes("THIRD-PARTY-NOTICES.md"),
    "установщик не копирует notices — в профиле окажется пакет без лицензии источника",
  )
})

test("шапки заимствованных модулей ссылаются на notices, а не только на слово MIT", () => {
  for (const file of ["pricing.js", "usage.js"]) {
    const source = normalize(read("lib", file))
    assert.ok(source.includes("dsh-api-dashboard"), `${file}: нет упоминания источника`)
    assert.ok(source.includes("THIRD-PARTY-NOTICES.md"), `${file}: шапка не отсылает к THIRD-PARTY-NOTICES.md`)
  }
})

test("README ведёт читателя к notices и называет источник", () => {
  const readme = normalize(read("README.md"))
  assert.ok(readme.includes("THIRD-PARTY-NOTICES.md"), "README не ссылается на notices")
  assert.ok(readme.includes("dsh-api-dashboard"), "README не называет источник прайса")
  assert.ok(readme.includes("133563825as-ai/dsh-api-dashboard"), "README не даёт ссылку на репозиторий источника")
})

test("English README ведёт читателя к notices и называет исходный плагин и автора", () => {
  const readme = normalize(read("README.en.md"))
  assert.ok(readme.includes("THIRD-PARTY-NOTICES.md"), "README.en.md не ссылается на notices")
  assert.ok(readme.includes("133563825as-ai/dsh-api-dashboard"), "README.en.md не даёт ссылку на исходный плагин")
  assert.ok(readme.includes("https://github.com/133563825as-ai)"), "README.en.md не даёт ссылку на автора исходного плагина")
})

test("оба README сообщают об MIT и дают ссылку на разработчика исходного плагина", () => {
  for (const file of ["README.md", "README.en.md"]) {
    const text = normalize(read(file))
    assert.ok(text.includes("https://github.com/133563825as-ai)"), `${file}: нет ссылки на разработчика источника`)
    assert.ok(text.includes("MIT"), `${file}: не указана лицензия`)
  }
})

//#endregion

if (failures > 0) {
  console.log(`\n${failures} проверок упало`)
  process.exit(1)
}
console.log("\nвсе проверки лицензии прошли")
