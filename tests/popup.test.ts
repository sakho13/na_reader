import { readFileSync } from "node:fs"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import {
  VOICE_OPTION_RANGES,
  type VoiceOptionName,
} from "../base/voice_options"
import { init } from "../popup/settings_form"
import { stubChromeStorage } from "./chrome_storage"
import { parseHtml } from "./helpers"

const POPUP_HTML = readFileSync("popup/popup.html", "utf8")

function input(name: VoiceOptionName): HTMLInputElement {
  return document.querySelector<HTMLInputElement>(`#settings_${name}`)!
}

function updateButton(): HTMLButtonElement {
  return document.querySelector<HTMLButtonElement>("#update_btn")!
}

function form(): HTMLFormElement {
  return document.querySelector<HTMLFormElement>("#settings")!
}

/** 溜まっている Promise の処理を進める */
function flush() {
  return new Promise((resolve) => setTimeout(resolve, 0))
}

/** 入力欄に値を入れて更新ボタンを押し、保存が終わるまで待つ */
async function submit(values: Partial<Record<VoiceOptionName, string>>) {
  for (const [name, value] of Object.entries(values)) {
    input(name as VoiceOptionName).value = value
  }
  updateButton().click()
  await flush()
}

beforeEach(() => {
  // フォームの送信にはブラウジングコンテキストが要るため、jsdom の document に popup.html の body を入れる
  document.body.innerHTML = parseHtml(POPUP_HTML).body.innerHTML
})

afterEach(() => {
  document.body.innerHTML = ""
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe("popup.html", () => {
  it.each<[VoiceOptionName, string]>([
    ["volume", "(min: 0, max: 1)"],
    ["rate", "(min: 0.1, max: 10)"],
    ["pitch", "(min: 0, max: 2)"],
  ])(
    "%s の入力欄は number で、範囲が共有の定義と注記に合っている",
    (name, comment) => {
      const { min, max } = VOICE_OPTION_RANGES[name]
      const elem = input(name)

      expect(elem.type).toBe("number")
      expect(elem.min).toBe(String(min))
      expect(elem.max).toBe(String(max))
      expect(elem.step).toBe("0.1")
      expect(elem.closest(".form_group")!.nextElementSibling!.textContent).toBe(
        comment,
      )
    },
  )

  it("範囲外や step に合わない値でも送信を止めないよう、ブラウザの検証を使わない", () => {
    expect(form().noValidate).toBe(true)
  })
})

describe("init", () => {
  it("保存されている設定を表示する", async () => {
    stubChromeStorage({ VOLUME: 0.5, RATE: 2.5, PITCH: 1.5 })

    await init(document)

    expect(input("volume").value).toBe("0.5")
    expect(input("rate").value).toBe("2.5")
    expect(input("pitch").value).toBe("1.5")
  })

  it("何も保存されていなければ既定値 1 を表示する", async () => {
    stubChromeStorage()

    await init(document)

    expect(input("volume").value).toBe("1")
    expect(input("rate").value).toBe("1")
    expect(input("pitch").value).toBe("1")
  })

  it("0 が保存されていれば 0 を表示する", async () => {
    stubChromeStorage({ VOLUME: 0, RATE: 1, PITCH: 0 })

    await init(document)

    expect(input("volume").value).toBe("0")
    expect(input("pitch").value).toBe("0")
  })

  it("旧ポップアップ（0〜10）で保存された音量は 0〜1 に読み替えて表示する", async () => {
    stubChromeStorage({ VOLUME: 7 })

    await init(document)

    expect(input("volume").value).toBe("0.7")
  })

  it("保存されている値が範囲外なら既定値を表示する", async () => {
    stubChromeStorage({ VOLUME: 20, RATE: 0, PITCH: "high" })

    await init(document)

    expect(input("volume").value).toBe("1")
    expect(input("rate").value).toBe("1")
    expect(input("pitch").value).toBe("1")
  })

  it("読み込みが終わるまで更新ボタンを押せない", async () => {
    stubChromeStorage({ VOLUME: 0.5 })

    const initializing = init(document)
    expect(updateButton().disabled).toBe(true)

    await initializing
    expect(updateButton().disabled).toBe(false)
  })

  it("読み込みが終わる前に送信されても保存しない", async () => {
    const storage = stubChromeStorage({ VOLUME: 0.5, RATE: 2, PITCH: 0 })

    const initializing = init(document)
    // 入力欄はまだ空欄。ここで保存すると、保存済みの設定を既定値で上書きしてしまう
    form().requestSubmit()
    await initializing

    expect(storage.set).not.toHaveBeenCalled()
    expect(storage.items).toEqual({ VOLUME: 0.5, RATE: 2, PITCH: 0 })
    expect(input("volume").value).toBe("0.5")
  })

  it("読み込みに失敗したときは警告を出し、更新ボタンは押せないままにする", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {})
    const storage = stubChromeStorage()
    storage.get.mockRejectedValueOnce(new Error("読めない"))

    await expect(init(document)).resolves.toBeUndefined()

    expect(warn).toHaveBeenCalledWith(
      "[NaReader] 読み上げ設定を読み込めませんでした",
      expect.any(Error),
    )
    expect(updateButton().disabled).toBe(true)
    form().requestSubmit()
    expect(storage.set).not.toHaveBeenCalled()
  })

  it("更新ボタンで入力した設定を保存する", async () => {
    const storage = stubChromeStorage()
    const log = vi.spyOn(console, "log")
    await init(document)

    // step（0.1）に合わない 1.25 もそのまま保存する
    await submit({ volume: "0.3", rate: "1.25", pitch: "0" })

    expect(storage.set).toHaveBeenCalledTimes(1)
    expect(storage.set).toHaveBeenCalledWith({
      VOLUME: 0.3,
      RATE: 1.25,
      PITCH: 0,
    })
    expect(log).not.toHaveBeenCalled()
  })

  it("Enter（フォームの送信）でも保存する", async () => {
    const storage = stubChromeStorage()
    await init(document)

    input("volume").value = "0"
    form().requestSubmit()

    expect(storage.set).toHaveBeenCalledWith({ VOLUME: 0, RATE: 1, PITCH: 1 })
  })

  it("保存の間は更新ボタンを押せず、その間に送信されても保存しない", async () => {
    const storage = stubChromeStorage()
    await init(document)
    let finishSaving: () => void = () => {}
    storage.set.mockImplementationOnce(
      () =>
        new Promise<void>((resolve) => {
          finishSaving = resolve
        }),
    )

    input("volume").value = "0.3"
    updateButton().click()
    expect(updateButton().disabled).toBe(true)

    input("volume").value = "0.8"
    form().requestSubmit()
    expect(storage.set).toHaveBeenCalledTimes(1)

    finishSaving()
    await flush()
    expect(updateButton().disabled).toBe(false)
  })

  it("保存に失敗したときは警告を出し、空欄は保存できていた値に戻す", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {})
    const storage = stubChromeStorage({ VOLUME: 0.5 })
    await init(document)

    storage.set.mockRejectedValueOnce(new Error("書けない"))
    await submit({ volume: "0.2" })

    expect(warn).toHaveBeenCalledWith(
      "[NaReader] 読み上げ設定を保存できませんでした",
      expect.any(Error),
    )
    // もう一度押せば保存し直せるよう、入力欄はそのままにしてボタンを戻す
    expect(input("volume").value).toBe("0.2")
    expect(updateButton().disabled).toBe(false)

    await submit({ volume: "" })

    expect(storage.set).toHaveBeenLastCalledWith({
      VOLUME: 0.5,
      RATE: 1,
      PITCH: 1,
    })
  })

  it("範囲外の値は範囲内に丸めて保存し、表示も丸めた値にする", async () => {
    const storage = stubChromeStorage()
    await init(document)

    await submit({ volume: "5", rate: "0", pitch: "-1" })

    expect(storage.set).toHaveBeenLastCalledWith({
      VOLUME: 1,
      RATE: 0.1,
      PITCH: 0,
    })
    expect(input("volume").value).toBe("1")
    expect(input("rate").value).toBe("0.1")
    expect(input("pitch").value).toBe("0")

    await submit({ volume: "-0.5", rate: "20", pitch: "3" })

    expect(storage.set).toHaveBeenLastCalledWith({
      VOLUME: 0,
      RATE: 10,
      PITCH: 2,
    })
  })

  it("空欄（数値でない入力）は保存済みの値に戻して保存する", async () => {
    const storage = stubChromeStorage({ VOLUME: 0.5, RATE: 2, PITCH: 0 })
    await init(document)

    // type="number" の入力欄は数値として読めない入力を空文字にする
    input("rate").value = "abc"
    expect(input("rate").value).toBe("")
    await submit({ volume: "", pitch: "" })

    expect(storage.set).toHaveBeenLastCalledWith({
      VOLUME: 0.5,
      RATE: 2,
      PITCH: 0,
    })
    expect(input("volume").value).toBe("0.5")
    expect(input("rate").value).toBe("2")
    expect(input("pitch").value).toBe("0")
  })

  it("空欄は、最後に保存した値に戻す", async () => {
    const storage = stubChromeStorage()
    await init(document)

    await submit({ volume: "0.2" })
    await submit({ volume: "" })

    expect(storage.set).toHaveBeenLastCalledWith({
      VOLUME: 0.2,
      RATE: 1,
      PITCH: 1,
    })
    expect(input("volume").value).toBe("0.2")
  })

  it("旧ポップアップで保存された音量は、保存し直すと 0〜1 の値になる", async () => {
    const storage = stubChromeStorage({ VOLUME: 7, RATE: 2 })
    await init(document)

    await submit({})

    expect(storage.items).toEqual({ VOLUME: 0.7, RATE: 2, PITCH: 1 })
  })
})
