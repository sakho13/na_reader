import { readFileSync } from "node:fs"
import { describe, expect, it } from "vitest"
import { parseVersion, replaceManifestVersion } from "../scripts/set_version"

describe("parseVersion", () => {
  it("タグ名の先頭の v を取り除く", () => {
    expect(parseVersion("v1.0.2")).toBe("1.0.2")
  })

  it("v なしでも受け付ける", () => {
    expect(parseVersion("1.0.2")).toBe("1.0.2")
  })

  it("1〜4 個の区切りを受け付ける", () => {
    expect(parseVersion("v2")).toBe("2")
    expect(parseVersion("v1.2.3.4")).toBe("1.2.3.4")
  })

  it("0 を含んでいても、すべて 0 でなければ受け付ける", () => {
    expect(parseVersion("v0.0.1")).toBe("0.0.1")
    expect(parseVersion("v1.0.0")).toBe("1.0.0")
  })

  it.each([
    "v1.0.2-beta",
    "v1..2",
    "v1.2.3.4.5",
    "v01.2.3",
    "v1.2.65536",
    "v0",
    "v0.0.0.0",
    "release",
    "",
  ])("%s は不正として弾く", (input) => {
    expect(() => parseVersion(input)).toThrow()
  })
})

describe("replaceManifestVersion", () => {
  it("version だけを書き換え、manifest_version や整形はそのまま残す", () => {
    const json =
      '{\n  "manifest_version": 3,\n  "version": "1.0.1",\n  "permissions": ["storage"]\n}\n'
    expect(replaceManifestVersion(json, "1.2.3")).toBe(
      '{\n  "manifest_version": 3,\n  "version": "1.2.3",\n  "permissions": ["storage"]\n}\n',
    )
  })

  it("実際の manifest.json を書き換えられる", () => {
    const json = readFileSync("manifest.json", "utf8")
    const replaced = replaceManifestVersion(json, "9.8.7")
    const before = JSON.parse(json)
    const after = JSON.parse(replaced)
    expect(after.version).toBe("9.8.7")
    expect({ ...after, version: before.version }).toEqual(before)
  })

  it("version がなければ失敗する", () => {
    expect(() =>
      replaceManifestVersion('{ "manifest_version": 3 }', "1.0.0"),
    ).toThrow()
  })
})
