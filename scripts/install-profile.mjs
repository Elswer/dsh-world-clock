/**
 * Обновление уже установленного плагина в профиле DSH без пересборки архива:
 * копирует файлы пакета поверх `node_modules/dsh-world-clock` и переставляет
 * ссылку в `dependencies` профиля на текущую версию.
 *
 * Запуск:
 *   node scripts/install-profile.mjs [профиль] [--dry]
 *
 * По умолчанию профиль `desktop` и каталог `~/.dsh/profiles`. Путь к профилям
 * можно задать переменной DSH_PROFILES.
 *
 * После копирования достаточно перезагрузить окно DSH (Ctrl+R): браузерная
 * половина читается с диска при загрузке страницы.
 */

import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { homedir } from "node:os"
import { dirname, join, resolve } from "node:path"
import { fileURLToPath } from "node:url"

const NAME = "dsh-world-clock"
/** Что именно уезжает в профиль: ровно то, что попадает и в `pnpm pack`. */
const FILES = [
  "package.json",
  "cordis.patch.yml",
  "README.md",
  "README.en.md",
  "LICENSE",
  "THIRD-PARTY-NOTICES.md",
  "screenshot.png",
  join("lib", "index.js"),
  join("lib", "client.js"),
  join("lib", "pricing.js"),
  join("lib", "usage.js")
]

const args = process.argv.slice(2)
const dry = args.includes("--dry")
const profileName = args.find((arg) => !arg.startsWith("--")) ?? "desktop"

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..")
const profilesRoot = process.env.DSH_PROFILES ?? join(homedir(), ".dsh", "profiles")
const profileDir = join(profilesRoot, profileName)
const target = join(profileDir, "node_modules", NAME)

if (!existsSync(profileDir)) {
  console.error(`профиль не найден: ${profileDir}`)
  process.exit(1)
}

const manifest = JSON.parse(readFileSync(join(root, "package.json"), "utf8"))
const version = manifest.version

if (!existsSync(target)) {
  console.error(`плагин не установлен в профиле: ${target}`)
  console.error(`сначала поставьте его: dsh plugin --profile ${profileName} add "${join(root, "dist", `${NAME}-${version}.tgz`)}"`)
  process.exit(1)
}

const plan = []
for (const relative of FILES) {
  const from = join(root, relative)
  if (!existsSync(from)) {
    console.error(`нет файла в пакете: ${from}`)
    process.exit(1)
  }
  plan.push({ from, to: join(target, relative) })
}

// Версия в зависимостях профиля: file:-архив текущей версии либо номер версии.
const profileManifestPath = join(profileDir, "package.json")
const profileManifest = JSON.parse(readFileSync(profileManifestPath, "utf8"))
const dependencies = profileManifest.dependencies ?? {}
const current = dependencies[NAME]

if (typeof current === "string") {
  const next = current.startsWith("file:")
    ? current.replace(/dist[\\/][^\\/]+\.tgz$/, `dist/${NAME}-${version}.tgz`).replace(/-\d+\.\d+\.\d+\.tgz$/, `-${version}.tgz`)
    : version
  if (next !== current) plan.push({ manifest: true, from: current, to: next })
}

const tarball = join(root, "dist", `${NAME}-${version}.tgz`)
if (plan.some((entry) => entry.manifest) && !existsSync(tarball)) {
  console.error(`архив версии ${version} не собран: ${tarball} (сначала pnpm pack)`)
  process.exit(1)
}

if (dry) {
  for (const entry of plan) {
    console.log(entry.manifest ? `зависимость: ${entry.from} → ${entry.to}` : `копия: ${entry.to}`)
  }
  console.log(`версия ${version}, профиль ${profileName}${plan.length === 0 ? " — уже актуален" : ""}`)
  process.exit(0)
}

for (const entry of plan) {
  if (entry.manifest) continue
  mkdirSync(dirname(entry.to), { recursive: true })
  copyFileSync(entry.from, entry.to)
  console.log(`скопировано: ${entry.to}`)
}

for (const entry of plan) {
  if (!entry.manifest) continue
  dependencies[NAME] = entry.to
  profileManifest.dependencies = dependencies
  writeFileSync(profileManifestPath, `${JSON.stringify(profileManifest, null, 2)}\n`, "utf8")
  console.log(`зависимость профиля: ${entry.from} → ${entry.to}`)
}

console.log(`\n${NAME} ${version} разложен в профиль ${profileName}. Перезагрузите окно DSH (Ctrl+R).`)
