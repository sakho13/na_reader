import { existsSync, readFileSync } from "node:fs"
import { describe, expect, it } from "vitest"

const manifest = JSON.parse(readFileSync("manifest.json", "utf8"))
const packScript: string = JSON.parse(readFileSync("package.json", "utf8"))
  .scripts.pack

/** manifest.json が参照しているファイルのパス */
const referencedPaths: string[] = [
  ...manifest.content_scripts.flatMap(
    (cs: { js?: string[]; css?: string[] }) => [
      ...(cs.js ?? []),
      ...(cs.css ?? []),
    ],
  ),
  ...Object.values<string>(manifest.action.default_icon),
  manifest.action.default_popup,
  ...Object.values<string>(manifest.icons),
]

/** pack スクリプトが zip に入れるファイル・ディレクトリ（`7z a na_reader.zip` の後ろ） */
const packedEntries = packScript.split(/\s+/).slice(3)

describe("manifest.json が参照するファイル", () => {
  it.each(referencedPaths)(
    "%s は ./ や / で始まらない（ストアの検査で見つからない扱いになる）",
    (path) => {
      expect(path).not.toMatch(/^\.?\//)
    },
  )

  it.each(referencedPaths.filter((p) => !p.startsWith("dist/")))(
    "%s が存在する",
    (path) => {
      expect(existsSync(path)).toBe(true)
    },
  )

  it.each(referencedPaths)("%s が配布 zip に含まれる", (path) => {
    expect(
      packedEntries.some((e) => path === e || path.startsWith(`${e}/`)),
    ).toBe(true)
  })
})
