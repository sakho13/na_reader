import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { load } from "../content_scripts/load"
import { stubChromeStorage } from "./chrome_storage"
import {
  type FakeSpeechSynthesis,
  fireEnd,
  stubSpeechSynthesis,
} from "./fake_speech"
import {
  EPISODE_URL,
  SHORT_URL,
  TOP_URL,
  flushPromises,
  loadFixture,
  parseHtml,
} from "./helpers"

let storage: ReturnType<typeof stubChromeStorage>

beforeEach(() => {
  // Speaker が設定の読み込みに使う chrome.storage を偽物にする
  storage = stubChromeStorage()
})

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe("load", () => {
  it("本文ページではサブタイトルの直後に再生ボタンを追加する", () => {
    const doc = loadFixture("episode.html")

    const button = load(doc, EPISODE_URL)

    expect(button).not.toBeNull()
    expect(button!.id).toBe("na_reader_play_btn")
    expect(button!.textContent).toBe("Play")

    const title = doc.querySelector("h1.p-novel__title")!
    expect(title.nextElementSibling).toBe(button)
    // 見出しの中には入れない（見出しのテキストやスタイルを汚さない）
    expect(title.contains(button)).toBe(false)
  })

  it("前書き・後書きがあるページでも再生ボタンを追加する", () => {
    const doc = loadFixture("episode_with_preface_afterword.html")

    expect(load(doc, "https://ncode.syosetu.com/n0000aa/2/")).not.toBeNull()
    expect(doc.querySelectorAll("#na_reader_play_btn")).toHaveLength(1)
  })

  it("短編の本文ページでもタイトルの直後に再生ボタンを追加する", () => {
    const doc = loadFixture("short.html")

    const button = load(doc, SHORT_URL)

    expect(button).not.toBeNull()
    const title = doc.querySelector("h1.p-novel__title")!
    expect(title.nextElementSibling).toBe(button)
  })

  it("前書き・後書きがある短編でも再生ボタンを追加する", () => {
    const doc = loadFixture("short_with_preface_afterword.html")

    expect(load(doc, SHORT_URL)).not.toBeNull()
    expect(doc.querySelectorAll("#na_reader_play_btn")).toHaveLength(1)
  })

  it("作品トップページでは再生ボタンを追加せず、警告も出さない", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {})
    const doc = loadFixture("novel_top.html")

    expect(load(doc, TOP_URL)).toBeNull()
    expect(doc.querySelector("#na_reader_play_btn")).toBeNull()
    expect(warn).not.toHaveBeenCalled()
  })

  it("作品情報など本文の無い他のページでは再生ボタンを追加せず、警告も出さない", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {})
    const doc = parseHtml("<p>作品情報のページ</p>")

    expect(
      load(doc, "https://ncode.syosetu.com/novelview/infotop/ncode/n0000aa/"),
    ).toBeNull()
    expect(doc.querySelector("#na_reader_play_btn")).toBeNull()
    expect(warn).not.toHaveBeenCalled()
  })

  it("本文が見つからないときは警告を出し、再生ボタンを追加しない", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {})
    const doc = loadFixture("novel_top.html")

    // 話数付きの URL だが本文が無いページ
    expect(load(doc, EPISODE_URL)).toBeNull()
    expect(doc.querySelector("#na_reader_play_btn")).toBeNull()
    expect(warn).toHaveBeenCalledWith(
      expect.stringContaining("本文が見つかりません"),
    )
  })
})

describe("再生ボタン", () => {
  let synth: FakeSpeechSynthesis

  beforeEach(() => {
    synth = stubSpeechSynthesis()
  })

  /** 本文ページに再生ボタンを追加し、保存済みの設定の読み込みが終わるまで待つ */
  async function loadEpisode(): Promise<HTMLButtonElement> {
    const button = load(loadFixture("episode.html"), EPISODE_URL)!
    await flushPromises()
    return button
  }

  it("クリックするたびに Play → Pause → Play と切り替わり、再生と一時停止をする", async () => {
    const button = await loadEpisode()

    button.click()
    expect(button.textContent).toBe("Pause")
    expect(synth.spokenTexts).toEqual(["これは一行目の文章です。"])

    button.click()
    expect(button.textContent).toBe("Play")
    // 読み始めと一時停止で 1 回ずつ
    expect(synth.cancel).toHaveBeenCalledTimes(2)

    button.click()
    expect(button.textContent).toBe("Pause")
    // 止めた行から読み直す
    expect(synth.spokenTexts).toEqual([
      "これは一行目の文章です。",
      "これは一行目の文章です。",
    ])
  })

  it("最後まで読み終えると Play に戻り、もう一度押すと先頭から読む", async () => {
    const button = await loadEpisode()

    button.click()
    // 空行を除いた 5 行を読み終える
    for (let i = 0; i < 5; i++) fireEnd(synth.last)

    expect(synth.spokenTexts).toHaveLength(5)
    expect(synth.spokenTexts.at(-1)).toBe("最後の行です。")
    expect(button.textContent).toBe("Play")

    button.click()
    expect(button.textContent).toBe("Pause")
    expect(synth.spokenTexts.at(-1)).toBe("これは一行目の文章です。")
  })

  it("設定の読み込み中に押しても Pause になり、読み込みが終わると保存されている設定で読み始める", async () => {
    const responses = storage.holdGets()
    const button = load(loadFixture("episode.html"), EPISODE_URL)!

    button.click()

    expect(button.textContent).toBe("Pause")
    expect(synth.speak).not.toHaveBeenCalled()

    responses[0]({ VOLUME: 0.5 })
    await flushPromises()

    expect(button.textContent).toBe("Pause")
    expect(synth.spokenTexts).toEqual(["これは一行目の文章です。"])
    expect(synth.last.volume).toBe(0.5)
  })

  it("設定の読み込み中に Pause を押すと、読み込みが終わっても読み始めない", async () => {
    const responses = storage.holdGets()
    const button = load(loadFixture("episode.html"), EPISODE_URL)!

    button.click()
    button.click()
    expect(button.textContent).toBe("Play")

    responses[0]({})
    await flushPromises()

    expect(button.textContent).toBe("Play")
    expect(synth.speak).not.toHaveBeenCalled()
  })
})
