import { afterEach, describe, expect, it, vi } from "vitest"
import { findBody, getNovelInfo } from "../content_scripts/novel_info"
import { buildQueue } from "../content_scripts/queue"
import {
  EPISODE_URL,
  SHORT_URL,
  TOP_URL,
  loadFixture,
  parseHtml,
} from "./helpers"

afterEach(() => {
  vi.restoreAllMocks()
})

describe("getNovelInfo", () => {
  it("本文ページから作品ID・話数・サブタイトルを取得する", () => {
    const doc = loadFixture("episode.html")

    expect(getNovelInfo(EPISODE_URL, doc)).toEqual({
      novelId: "n0000aa",
      episodeNo: 1,
      subtitle: "第一話　はじまり",
    })
  })

  it("クエリやハッシュが付いていても取得できる", () => {
    const doc = loadFixture("episode.html")

    expect(
      getNovelInfo("https://ncode.syosetu.com/n0000aa/12/?p=1#L3", doc),
    ).toMatchObject({ novelId: "n0000aa", episodeNo: 12 })
  })

  it("短編の本文ページから作品ID・タイトルを取得し、話数は null にする", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {})
    const doc = loadFixture("short.html")

    expect(getNovelInfo(SHORT_URL, doc)).toEqual({
      novelId: "n0000bb",
      episodeNo: null,
      subtitle: "テスト短編",
    })
    expect(warn).not.toHaveBeenCalled()
  })

  it("前書き・後書きがある短編の本文ページからも取得する", () => {
    const doc = loadFixture("short_with_preface_afterword.html")

    expect(getNovelInfo(SHORT_URL, doc)).toEqual({
      novelId: "n0000bb",
      episodeNo: null,
      subtitle: "前書き付きのテスト短編",
    })
  })

  it("作品トップページでは null を返し、警告は出さない", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {})
    const doc = loadFixture("novel_top.html")

    expect(getNovelInfo(TOP_URL, doc)).toBeNull()
    expect(warn).not.toHaveBeenCalled()
  })

  it("作品情報など、作品・話数を表す URL でないページでは null を返し、警告は出さない", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {})
    const doc = parseHtml("<p>作品情報のページ</p>")

    expect(
      getNovelInfo(
        "https://ncode.syosetu.com/novelview/infotop/ncode/n0000aa/",
        doc,
      ),
    ).toBeNull()
    expect(getNovelInfo("https://ncode.syosetu.com/", doc)).toBeNull()
    expect(warn).not.toHaveBeenCalled()
  })

  it("話数付きの URL で本文が見つからないときは null を返して警告を出す", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {})
    const doc = loadFixture("novel_top.html")

    expect(getNovelInfo(EPISODE_URL, doc)).toBeNull()
    expect(warn).toHaveBeenCalledWith(
      expect.stringContaining("本文が見つかりません"),
    )
  })

  it("サブタイトルが見つからないときは null を返して警告を出す", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {})
    // 本文はあるがサブタイトルの構造が変わったページ
    const doc = parseHtml(
      '<div class="js-novel-text p-novel__text"><p id="L1">本文です。</p></div>',
    )

    expect(getNovelInfo(EPISODE_URL, doc)).toBeNull()
    expect(getNovelInfo(SHORT_URL, doc)).toBeNull()
    expect(warn).toHaveBeenCalledTimes(2)
    expect(warn).toHaveBeenCalledWith(
      expect.stringContaining("サブタイトルが見つかりません"),
    )
  })

  it("サブタイトルが空のときは作品ID（連載は話数も）を代わりに使う", () => {
    const doc = parseHtml(
      '<h1 class="p-novel__title"> </h1><div class="js-novel-text p-novel__text"><p id="L1">本文です。</p></div>',
    )

    expect(getNovelInfo(EPISODE_URL, doc)?.subtitle).toBe("n0000aa_1")
    expect(getNovelInfo(SHORT_URL, doc)?.subtitle).toBe("n0000bb")
  })
})

describe("findBody", () => {
  it("本文の要素を取得する", () => {
    const body = findBody(loadFixture("episode.html"))

    expect(body).not.toBeNull()
    expect(body!.children).toHaveLength(6)
  })

  it("短編の本文の要素を取得する", () => {
    const body = findBody(loadFixture("short.html"))

    expect(body).not.toBeNull()
    expect(body!.children).toHaveLength(3)
  })

  it("前書き・後書きを除いた本文だけを取得する", () => {
    const body = findBody(loadFixture("episode_with_preface_afterword.html"))

    expect(body).not.toBeNull()
    expect(buildQueue(body!.children).map((item) => item.text)).toEqual([
      "本文の一行目です。",
      "本文の二行目です。",
    ])
  })

  it("前書き・後書きがある短編でも本文だけを取得する", () => {
    const body = findBody(loadFixture("short_with_preface_afterword.html"))

    expect(body).not.toBeNull()
    expect(Array.from(body!.children, (line) => line.id)).toEqual(["L1", "L2"])
  })

  it("本文が見つからないときは null を返して警告を出す", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {})

    expect(findBody(loadFixture("novel_top.html"))).toBeNull()
    expect(warn).toHaveBeenCalledWith(
      expect.stringContaining("本文が見つかりません"),
    )
  })
})
