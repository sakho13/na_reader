import { afterEach, describe, expect, it, vi } from "vitest"
import {
  DEFAULT_VOICE_OPTIONS,
  type VoiceOptionName,
  loadVoiceOptions,
  parseVoiceOption,
  parseVoiceOptions,
  saveVoiceOptions,
  subscribeVoiceOptions,
} from "../base/voice_options"
import { stubChromeStorage } from "./chrome_storage"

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

describe("subscribeVoiceOptions", () => {
  it("一部の項目が変わったときも、ほかの項目を含めた変更後の設定を渡す", async () => {
    const storage = stubChromeStorage({ VOLUME: 0.5, RATE: 2, PITCH: 1.5 })
    const listener = vi.fn()
    subscribeVoiceOptions(listener)

    await chrome.storage.local.set({ PITCH: 0 })

    await vi.waitFor(() =>
      expect(listener).toHaveBeenCalledWith({ volume: 0.5, rate: 2, pitch: 0 }),
    )
    expect(listener).toHaveBeenCalledTimes(1)
    expect(storage.onChanged.addListener).toHaveBeenCalledTimes(1)
  })

  it("キーが削除されたときは、その項目を既定値に戻した設定を渡す", async () => {
    stubChromeStorage({ VOLUME: 0.5, RATE: 2, PITCH: 0 })
    const listener = vi.fn()
    subscribeVoiceOptions(listener)

    await chrome.storage.local.remove("RATE")

    await vi.waitFor(() =>
      expect(listener).toHaveBeenCalledWith({ volume: 0.5, rate: 1, pitch: 0 }),
    )
  })

  it("旧ポップアップの範囲の音量に変わったときも 0〜1 に読み替えて渡す", async () => {
    stubChromeStorage()
    const listener = vi.fn()
    subscribeVoiceOptions(listener)

    await chrome.storage.local.set({ VOLUME: 3 })

    await vi.waitFor(() =>
      expect(listener).toHaveBeenCalledWith({ volume: 0.3, rate: 1, pitch: 1 }),
    )
  })

  it("local 以外の storage の変更には反応しない", async () => {
    const storage = stubChromeStorage()
    const listener = vi.fn()
    subscribeVoiceOptions(listener)

    storage.notify({ VOLUME: { newValue: 0.5 } }, "sync")
    await new Promise((resolve) => setTimeout(resolve, 0))

    expect(storage.get).not.toHaveBeenCalled()
    expect(listener).not.toHaveBeenCalled()
  })

  it("設定以外のキーの変更には反応しない", async () => {
    const storage = stubChromeStorage()
    const listener = vi.fn()
    subscribeVoiceOptions(listener)

    await chrome.storage.local.set({ OTHER: 1 })
    await new Promise((resolve) => setTimeout(resolve, 0))

    expect(storage.get).not.toHaveBeenCalled()
    expect(listener).not.toHaveBeenCalled()
  })

  it("解除するとリスナーを外し、以降の変更を渡さない", async () => {
    const storage = stubChromeStorage()
    const listener = vi.fn()
    const unsubscribe = subscribeVoiceOptions(listener)

    unsubscribe()
    await chrome.storage.local.set({ VOLUME: 0.5 })
    await new Promise((resolve) => setTimeout(resolve, 0))

    expect(storage.listenerCount).toBe(0)
    expect(listener).not.toHaveBeenCalled()
  })

  it("読み直しの途中で解除したときは、読み直した設定を渡さない", async () => {
    stubChromeStorage()
    const listener = vi.fn()
    const unsubscribe = subscribeVoiceOptions(listener)

    // set の中で onChanged が呼ばれ、読み直しが始まる。終わる前に解除する
    const setting = chrome.storage.local.set({ VOLUME: 0.5 })
    unsubscribe()
    await setting
    await new Promise((resolve) => setTimeout(resolve, 0))

    expect(listener).not.toHaveBeenCalled()
  })

  it("読み直しに失敗したときは警告を出し、リスナーは呼ばない", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {})
    const storage = stubChromeStorage()
    const listener = vi.fn()
    subscribeVoiceOptions(listener)

    storage.get.mockRejectedValueOnce(new Error("読めない"))
    await chrome.storage.local.set({ VOLUME: 0.5 })

    await vi.waitFor(() =>
      expect(warn).toHaveBeenCalledWith(
        expect.stringContaining("読み上げ設定を読み込めませんでした"),
        expect.any(Error),
      ),
    )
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
