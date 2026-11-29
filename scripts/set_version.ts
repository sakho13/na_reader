/**
 * manifest.json の version を書き換える。
 * リリース時に Git タグ（v1.2.3）から呼ばれ、配布 zip に入る manifest.json の version をタグにそろえる。
 *
 * 使い方: node scripts/set_version.ts v1.2.3
 */
import { readFileSync, writeFileSync } from "node:fs"
import { resolve } from "node:path"
import { pathToFileURL } from "node:url"

/**
 * タグ名（v1.2.3）またはバージョン文字列（1.2.3）を Chrome 拡張機能の version として検証して返す。
 * Chrome の version は 1〜4 個のドット区切りの整数で、各値は 0〜65535、先頭の 0 は不可、
 * すべて 0 も不可。
 * https://developer.chrome.com/docs/extensions/reference/manifest/version
 */
export function parseVersion(input: string): string {
  const version = input.trim().replace(/^v/, "")
  const parts = version.split(".")
  const valid =
    parts.length >= 1 &&
    parts.length <= 4 &&
    parts.every((p) => /^(0|[1-9]\d*)$/.test(p) && Number(p) <= 65535) &&
    parts.some((p) => Number(p) > 0)
  if (!valid) {
    throw new Error(
      `"${input}" は Chrome 拡張機能の version として使えません（例: v1.2.3）`,
    )
  }
  return version
}

/** manifest.json の文字列の version だけを書き換える（整形は崩さない） */
export function replaceManifestVersion(json: string, version: string): string {
  const pattern = /("version"\s*:\s*)"[^"]*"/
  if (!pattern.test(json)) {
    throw new Error('manifest.json に "version" が見つかりません')
  }
  const replaced = json.replace(pattern, `$1"${version}"`)
  if (JSON.parse(replaced).version !== version) {
    throw new Error("manifest.json の version の書き換えに失敗しました")
  }
  return replaced
}

function main(): void {
  const arg = process.argv[2]
  if (!arg) {
    throw new Error("使い方: node scripts/set_version.ts v1.2.3")
  }
  const version = parseVersion(arg)
  const path = resolve("manifest.json")
  writeFileSync(
    path,
    replaceManifestVersion(readFileSync(path, "utf8"), version),
  )
  console.log(`manifest.json の version を ${version} にしました`)
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  main()
}
