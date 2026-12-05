import { vi } from "vitest"

/**
 * テスト用の SpeechSynthesisUtterance
 *
 * end / error は自動では発火しないので、テストから `fireEnd` / `fireError` で発火させる
 */
export class FakeUtterance extends EventTarget {
  text: string
  volume = 1
  rate = 1
  pitch = 1

  constructor(text: string) {
    super()
    this.text = text
  }
}

/**
 * テスト用の speechSynthesis。渡された utterance を記録するだけで、読み上げはしない
 */
export class FakeSpeechSynthesis {
  /** speak() に渡された utterance（渡された順） */
  readonly utterances: FakeUtterance[] = []
  readonly speak = vi.fn((utterance: FakeUtterance) => {
    this.utterances.push(utterance)
  })
  /** 実際の Chrome と違い、cancel しても end / error は発火しない（テストから発火させる） */
  readonly cancel = vi.fn()
  readonly pause = vi.fn()
  readonly resume = vi.fn()

  /** speak() に渡された文字列（渡された順） */
  get spokenTexts(): string[] {
    return this.utterances.map((u) => u.text)
  }

  /** 最後に speak() に渡された utterance */
  get last(): FakeUtterance {
    const last = this.utterances.at(-1)
    if (!last) throw new Error("speak() がまだ呼ばれていません")
    return last
  }
}

/**
 * speechSynthesis と SpeechSynthesisUtterance をフェイクに差し替える
 *
 * 元に戻すには `vi.unstubAllGlobals()` を呼ぶ
 */
export function stubSpeechSynthesis(): FakeSpeechSynthesis {
  const synth = new FakeSpeechSynthesis()
  vi.stubGlobal("speechSynthesis", synth)
  vi.stubGlobal("SpeechSynthesisUtterance", FakeUtterance)
  return synth
}

/** utterance を最後まで読み終えたことにする */
export function fireEnd(utterance: FakeUtterance) {
  utterance.dispatchEvent(new Event("end"))
}

/** utterance の読み上げでエラーが起きたことにする */
export function fireError(utterance: FakeUtterance, error: string) {
  utterance.dispatchEvent(Object.assign(new Event("error"), { error }))
}
