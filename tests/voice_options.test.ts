import { afterEach, describe, expect, it, vi } from "vitest"
import {
  DEFAULT_VOICE_OPTIONS,
  type VoiceOptionName,
  loadVoiceOptions,
  parseVoiceOption,
  parseVoiceOptions,
  saveVoiceOptions,
  watchVoiceOptions,
} from "../base/voice_options"
import { stubChromeStorage } from "./chrome_storage"
import { flushPromises } from "./helpers"

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe("parseVoiceOption", () => {
  it.each<[VoiceOptionName, number]>([
    ["volume", 0],
    ["volume", 0.5],
    ["volume", 1],
    ["rate", 0.1],
    ["rate", 2.5],
    ["rate", 10],
    ["pitch", 0],
    ["pitch", 1.5],
    ["pitch", 2],
  ])("%s: 範囲内の %s はそのまま使う", (name, value) => {
    expect(parseVoiceOption(name, value)).toBe(value)
  })

  it.each<VoiceOptionName>(["volume", "rate", "pitch"])(
    "%s: 保存されていなければ既定値 1 にする",
    (name) => {
      expect(parseVoiceOption(name, undefined)).toBe(1)
    },
  )

  it.each<[string, unknown]>([
    ["数字の文字列", "0.5"],
    ["空文字", ""],
    ["null", null],
    ["真偽値", true],
    ["NaN", NaN],
    ["Infinity", Infinity],
    ["オブジェクト", {}],
  ])("数値でない値（%s）は既定値にする", (_, value) => {
    expect(parseVoiceOption("volume", value)).toBe(1)
    expect(parseVoiceOption("rate", value)).toBe(1)
    expect(parseVoiceOption("pitch", value)).toBe(1)
  })

  it.each<[VoiceOptionName, number]>([
    ["volume", -0.1],
    ["volume", 10.5],
    ["rate", 0],
    ["rate", 0.05],
    ["rate", 10.1],
    ["pitch", -0.1],
    ["pitch", 2.1],
  ])("%s: 範囲外の %s は既定値にする", (name, value) => {
    expect(parseVoiceOption(name, value)).toBe(1)
  })

  it.each([
    [10, 1],
    [7, 0.7],
    [2, 0.2],
    [1.5, 0.15],
    // 1/10 したときの小数の誤差は丸める（1.1 / 10 = 0.11000000000000001）
    [1.1, 0.11],
    [3.3, 0.33],
  ])(
    "音量 %s は旧ポップアップ（0〜10）で保存された値とみなして %s にする",
    (saved, expected) => {
      expect(parseVoiceOption("volume", saved)).toBe(expected)
    },
  )

  it("1 より大きい速度・ピッチは 1/10 にしない", () => {
    expect(parseVoiceOption("rate", 5)).toBe(5)
    expect(parseVoiceOption("pitch", 5)).toBe(1)
  })
})

describe("parseVoiceOptions", () => {
  it("VOLUME / RATE / PITCH のキーから設定を作る", () => {
    expect(parseVoiceOptions({ VOLUME: 0, RATE: 1.5, PITCH: 0 })).toEqual({
      volume: 0,
      rate: 1.5,
      pitch: 0,
    })
  })

  it("何も保存されていなければすべて既定値にする", () => {
    expect(parseVoiceOptions({})).toEqual({ volume: 1, rate: 1, pitch: 1 })
  })

  it("項目ごとに読み、不正な項目だけ既定値にする", () => {
    expect(parseVoiceOptions({ VOLUME: 5, RATE: "fast", PITCH: 0.5 })).toEqual({
      volume: 0.5,
      rate: 1,
      pitch: 0.5,
    })
  })
})

describe("loadVoiceOptions", () => {
  it("chrome.storage.local から設定を読み込む", async () => {
    const storage = stubChromeStorage({ VOLUME: 0, RATE: 2, PITCH: 0 })

    await expect(loadVoiceOptions()).resolves.toEqual({
      volume: 0,
      rate: 2,
      pitch: 0,
    })
    expect(storage.get).toHaveBeenCalledWith(["VOLUME", "RATE", "PITCH"])
  })

  it("何も保存されていなければ既定値を返す", async () => {
    stubChromeStorage()

    await expect(loadVoiceOptions()).resolves.toEqual(DEFAULT_VOICE_OPTIONS)
  })

  it("旧ポップアップで保存された音量は 0〜1 に読み替える", async () => {
    stubChromeStorage({ VOLUME: 8 })

    await expect(loadVoiceOptions()).resolves.toEqual({
      volume: 0.8,
      rate: 1,
      pitch: 1,
    })
  })

  it("storage を読めなかったときは reject する", async () => {
    const storage = stubChromeStorage()
    storage.get.mockRejectedValueOnce(new Error("読めない"))

    await expect(loadVoiceOptions()).rejects.toThrow("読めない")
  })
})

describe("watchVoiceOptions", () => {
  it("保存されている設定を読み込んで listener に渡してから、ready を resolve する", async () => {
    stubChromeStorage({ VOLUME: 0, RATE: 2, PITCH: 0 })
    const listener = vi.fn()

    await watchVoiceOptions(listener).ready

    expect(listener.mock.calls).toEqual([[{ volume: 0, rate: 2, pitch: 0 }]])
  })

  it("一部の項目が変わったときも、ほかの項目を含めた変更後の設定を渡す", async () => {
    stubChromeStorage({ VOLUME: 0.5, RATE: 2, PITCH: 1.5 })
    const listener = vi.fn()
    await watchVoiceOptions(listener).ready

    await chrome.storage.local.set({ PITCH: 0 })
    await flushPromises()

    expect(listener).toHaveBeenCalledTimes(2)
    expect(listener).toHaveBeenLastCalledWith({
      volume: 0.5,
      rate: 2,
      pitch: 0,
    })
  })

  it("キーが削除されたときは、その項目を既定値に戻した設定を渡す", async () => {
    stubChromeStorage({ VOLUME: 0.5, RATE: 2, PITCH: 0 })
    const listener = vi.fn()
    await watchVoiceOptions(listener).ready

    await chrome.storage.local.remove("RATE")
    await flushPromises()

    expect(listener).toHaveBeenLastCalledWith({
      volume: 0.5,
      rate: 1,
      pitch: 0,
    })
  })

  it("旧ポップアップの範囲の音量に変わったときも 0〜1 に読み替えて渡す", async () => {
    stubChromeStorage()
    const listener = vi.fn()
    await watchVoiceOptions(listener).ready

    await chrome.storage.local.set({ VOLUME: 3 })
    await flushPromises()

    expect(listener).toHaveBeenLastCalledWith({
      volume: 0.3,
      rate: 1,
      pitch: 1,
    })
  })

  it("local 以外の storage の変更には反応しない", async () => {
    const storage = stubChromeStorage()
    const listener = vi.fn()
    await watchVoiceOptions(listener).ready

    storage.notify({ VOLUME: { newValue: 0.5 } }, "sync")
    await flushPromises()

    // 初回の読み込みだけ
    expect(storage.get).toHaveBeenCalledTimes(1)
    expect(listener).toHaveBeenCalledTimes(1)
  })

  it("設定以外のキーの変更には反応しない", async () => {
    const storage = stubChromeStorage()
    const listener = vi.fn()
    await watchVoiceOptions(listener).ready

    await chrome.storage.local.set({ OTHER: 1 })
    await flushPromises()

    expect(storage.get).toHaveBeenCalledTimes(1)
    expect(listener).toHaveBeenCalledTimes(1)
  })

  it("onChanged を登録してから初回の読み込みを始める", () => {
    const storage = stubChromeStorage()

    watchVoiceOptions(vi.fn())

    expect(
      storage.onChanged.addListener.mock.invocationCallOrder[0],
    ).toBeLessThan(storage.get.mock.invocationCallOrder[0])
  })

  it("初回の読み込みの途中に保存された変更を取りこぼさない", async () => {
    const storage = stubChromeStorage({ VOLUME: 0.5 })
    const responses = storage.holdGets()
    const listener = vi.fn()
    let ready = false
    void watchVoiceOptions(listener).ready.then(() => {
      ready = true
    })

    await chrome.storage.local.set({ VOLUME: 0.2 })
    // 初回の読み込みと、変更を受けての読み直し
    expect(responses).toHaveLength(2)

    // 初回の読み込みは変更前の値を返す。後に読み直しを始めているので捨てる
    responses[0]({ VOLUME: 0.5 })
    await flushPromises()
    expect(listener).not.toHaveBeenCalled()
    expect(ready).toBe(false)

    responses[1]({ VOLUME: 0.2 })
    await flushPromises()
    expect(listener.mock.calls).toEqual([[{ volume: 0.2, rate: 1, pitch: 1 }]])
    expect(ready).toBe(true)
  })

  it("初回の読み込みの結果が変更後の読み直しより遅れて届いても、古い値で上書きしない", async () => {
    const storage = stubChromeStorage({ VOLUME: 0.5 })
    const responses = storage.holdGets()
    const listener = vi.fn()
    watchVoiceOptions(listener)

    await chrome.storage.local.set({ VOLUME: 0.2 })
    responses[1]({ VOLUME: 0.2 })
    await flushPromises()
    responses[0]({ VOLUME: 0.5 })
    await flushPromises()

    expect(listener.mock.calls).toEqual([[{ volume: 0.2, rate: 1, pitch: 1 }]])
  })

  it("変更後の読み直しの応答順が入れ替わっても、最後の変更の値を残す", async () => {
    const storage = stubChromeStorage({ VOLUME: 0.5 })
    const responses = storage.holdGets()
    const listener = vi.fn()
    const watcher = watchVoiceOptions(listener)
    responses[0]({ VOLUME: 0.5 })
    await watcher.ready

    await chrome.storage.local.set({ VOLUME: 0.3 })
    await chrome.storage.local.set({ VOLUME: 0.2 })
    responses[2]({ VOLUME: 0.2 })
    await flushPromises()
    responses[1]({ VOLUME: 0.3 })
    await flushPromises()

    expect(listener.mock.calls).toEqual([
      [{ volume: 0.5, rate: 1, pitch: 1 }],
      [{ volume: 0.2, rate: 1, pitch: 1 }],
    ])
  })

  it("初回の読み込みに失敗したときは警告を出し、listener を呼ばずに ready を resolve する", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {})
    const storage = stubChromeStorage()
    storage.get.mockRejectedValueOnce(new Error("読めない"))
    const listener = vi.fn()

    await watchVoiceOptions(listener).ready

    expect(warn).toHaveBeenCalledWith(
      "[NaReader] 読み上げ設定を読み込めませんでした",
      expect.any(Error),
    )
    expect(listener).not.toHaveBeenCalled()
  })

  it("chrome.* が使えなくなったページでも例外を出さず、警告を出して ready を resolve する", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {})
    const storage = stubChromeStorage()
    // 拡張機能を再読み込みした後の古いページでは、chrome.* の呼び出しが同期で例外を出す
    const invalidated = () => {
      throw new Error("Extension context invalidated.")
    }
    storage.onChanged.addListener.mockImplementation(invalidated)
    storage.onChanged.removeListener.mockImplementation(invalidated)
    storage.get.mockImplementation(invalidated)
    const listener = vi.fn()

    const watcher = watchVoiceOptions(listener)
    await watcher.ready
    watcher.unsubscribe()

    expect(warn).toHaveBeenCalledWith(
      "[NaReader] 読み上げ設定の変更を受け取れません",
      expect.any(Error),
    )
    expect(warn).toHaveBeenCalledWith(
      "[NaReader] 読み上げ設定を読み込めませんでした",
      expect.any(Error),
    )
    expect(listener).not.toHaveBeenCalled()
  })

  it("chrome.storage が無くても例外を出さず、ready を resolve する", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {})
    vi.stubGlobal("chrome", {})
    const listener = vi.fn()

    const watcher = watchVoiceOptions(listener)
    await watcher.ready
    watcher.unsubscribe()

    expect(listener).not.toHaveBeenCalled()
  })

  it("読み直しに失敗したときは警告を出し、listener は呼ばない", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {})
    const storage = stubChromeStorage()
    const listener = vi.fn()
    await watchVoiceOptions(listener).ready

    storage.get.mockRejectedValueOnce(new Error("読めない"))
    await chrome.storage.local.set({ VOLUME: 0.5 })
    await flushPromises()

    expect(warn).toHaveBeenCalledWith(
      "[NaReader] 読み上げ設定を読み込めませんでした",
      expect.any(Error),
    )
    expect(listener).toHaveBeenCalledTimes(1)
  })

  it("解除するとリスナーを外し、以降の変更を渡さない", async () => {
    const storage = stubChromeStorage()
    const listener = vi.fn()
    const watcher = watchVoiceOptions(listener)
    await watcher.ready

    watcher.unsubscribe()
    await chrome.storage.local.set({ VOLUME: 0.5 })
    await flushPromises()

    expect(storage.listenerCount).toBe(0)
    expect(listener).toHaveBeenCalledTimes(1)
  })

  it("読み込みの途中で解除したときは、listener を呼ばずに ready を resolve する", async () => {
    const storage = stubChromeStorage({ VOLUME: 0.5 })
    const responses = storage.holdGets()
    const listener = vi.fn()
    const watcher = watchVoiceOptions(listener)

    watcher.unsubscribe()
    await watcher.ready
    responses[0]({ VOLUME: 0.5 })
    await flushPromises()

    expect(listener).not.toHaveBeenCalled()
  })
})

describe("saveVoiceOptions", () => {
  it("VOLUME / RATE / PITCH のキーで chrome.storage.local に保存する", async () => {
    const storage = stubChromeStorage()

    await saveVoiceOptions({ volume: 0, rate: 1.5, pitch: 0 })

    expect(storage.set).toHaveBeenCalledWith({ VOLUME: 0, RATE: 1.5, PITCH: 0 })
    await expect(loadVoiceOptions()).resolves.toEqual({
      volume: 0,
      rate: 1.5,
      pitch: 0,
    })
  })

  it("旧ポップアップで保存された音量を 0〜1 の値で保存し直す", async () => {
    const storage = stubChromeStorage({ VOLUME: 6 })

    await saveVoiceOptions(await loadVoiceOptions())

    expect(storage.items).toEqual({ VOLUME: 0.6, RATE: 1, PITCH: 1 })
  })
})
