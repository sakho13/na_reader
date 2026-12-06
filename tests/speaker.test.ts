import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import type { NovelInfo } from "../content_scripts/novel_info"
import { buildQueue } from "../content_scripts/queue"
import { Speaker } from "../content_scripts/speaker"
import {
  type FakeSpeechSynthesis,
  type FakeUtterance,
  fireEnd,
  fireError,
  stubSpeechSynthesis,
} from "./fake_speech"
import { parseHtml } from "./helpers"

const NOVEL_INFO: NovelInfo = {
  novelId: "n0000aa",
  episodeNo: 1,
  subtitle: "第一話　はじまり",
}

let synth: FakeSpeechSynthesis

beforeEach(() => {
  // Speaker が設定の読み込みに使う chrome.storage をモックする
  vi.stubGlobal("chrome", { storage: { local: { get: vi.fn() } } })
  synth = stubSpeechSynthesis()
})

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

/** HTML 片の body 直下の要素を行として Speaker を作る */
function createSpeaker(html: string): Speaker {
  return new Speaker(buildQueue(parseHtml(html).body.children), NOVEL_INFO)
}

/** 読み上げ中の行を最後まで読み終えたことにする */
function finishCurrentLine() {
  fireEnd(synth.last)
}

describe("Speaker", () => {
  describe("読み上げ", () => {
    it("先頭の行から最後の行まで順番に読む", () => {
      const speaker = createSpeaker("<p>一行目</p><p>二行目</p><p>三行目</p>")

      speaker.play()
      expect(synth.spokenTexts).toEqual(["一行目"])
      expect(speaker.currentIndex).toBe(0)

      finishCurrentLine()
      expect(synth.spokenTexts).toEqual(["一行目", "二行目"])
      expect(speaker.currentIndex).toBe(1)

      finishCurrentLine()
      // 最後の行も読む（#4）
      expect(synth.spokenTexts).toEqual(["一行目", "二行目", "三行目"])
      expect(speaker.currentIndex).toBe(2)
      expect(speaker.finished).toBe(false)

      finishCurrentLine()
      expect(synth.spokenTexts).toHaveLength(3)
      expect(speaker.finished).toBe(true)
      expect(speaker.playing).toBe(false)
    })

    it("本文が1行だけでも読む", () => {
      const speaker = createSpeaker("<p>一行だけ</p>")

      speaker.play()

      expect(synth.spokenTexts).toEqual(["一行だけ"])
      expect(speaker.playing).toBe(true)
      expect(speaker.finished).toBe(false)
    })

    it("空行は読まずに次の行へ進む", () => {
      const speaker = createSpeaker(
        "<p><br /></p><p>前</p><p><br /></p><p></p><p>後</p><p><br /></p>",
      )

      speaker.play()
      expect(synth.spokenTexts).toEqual(["前"])
      expect(speaker.currentIndex).toBe(1)

      finishCurrentLine()
      expect(synth.spokenTexts).toEqual(["前", "後"])
      expect(speaker.currentIndex).toBe(4)

      finishCurrentLine()
      expect(synth.spokenTexts).toEqual(["前", "後"])
      expect(speaker.finished).toBe(true)
    })

    it("読む行がなければ何も読まずに終了を通知する", () => {
      const speaker = createSpeaker("<p><br /></p><p></p>")
      const onStop = vi.fn()
      speaker.onStop = onStop

      speaker.play()

      expect(synth.speak).not.toHaveBeenCalled()
      expect(speaker.playing).toBe(false)
      expect(onStop).toHaveBeenCalledWith("finished")
    })

    it("読み上げ中に play() しても二重に読まない", () => {
      const speaker = createSpeaker("<p>一行目</p><p>二行目</p>")

      speaker.play()
      speaker.play()

      expect(synth.spokenTexts).toEqual(["一行目"])
    })

    it("読み始めるときは speak より先に1回だけ cancel し、行送りでは cancel しない", () => {
      const speaker = createSpeaker("<p>一行目</p><p>二行目</p>")

      speaker.play()

      // 一時停止状態が残っていても読めるよう、先に cancel する
      expect(synth.cancel).toHaveBeenCalledOnce()
      expect(synth.speak).toHaveBeenCalledOnce()
      expect(synth.cancel.mock.invocationCallOrder[0]).toBeLessThan(
        synth.speak.mock.invocationCallOrder[0],
      )

      finishCurrentLine()

      expect(synth.spokenTexts).toEqual(["一行目", "二行目"])
      expect(synth.cancel).toHaveBeenCalledOnce()
    })
  })

  describe("一時停止と再開", () => {
    it("一時停止は読み上げを cancel して止める", () => {
      const speaker = createSpeaker("<p>一行目</p><p>二行目</p>")

      speaker.play()
      synth.cancel.mockClear()
      speaker.pause()

      expect(synth.cancel).toHaveBeenCalledOnce()
      expect(synth.pause).not.toHaveBeenCalled()
      expect(speaker.playing).toBe(false)
      expect(speaker.currentIndex).toBe(0)
    })

    it("再開すると止めた行を頭から1回だけ読み直す", () => {
      const speaker = createSpeaker("<p>一行目</p><p>二行目</p><p>三行目</p>")

      speaker.play()
      finishCurrentLine()
      speaker.pause()
      speaker.play()

      expect(synth.spokenTexts).toEqual(["一行目", "二行目", "二行目"])
      expect(synth.resume).not.toHaveBeenCalled()
      expect(speaker.currentIndex).toBe(1)

      finishCurrentLine()
      expect(synth.spokenTexts).toEqual([
        "一行目",
        "二行目",
        "二行目",
        "三行目",
      ])
    })

    it.each<[string, (utterance: FakeUtterance) => void]>([
      ["end", fireEnd],
      ["error（interrupted）", (u) => fireError(u, "interrupted")],
      ["error（canceled）", (u) => fireError(u, "canceled")],
    ])(
      "cancel した utterance に後から %s が届いても位置は進まない",
      (_, fire) => {
        const speaker = createSpeaker("<p>一行目</p><p>二行目</p>")
        const onStop = vi.fn()
        speaker.onStop = onStop

        speaker.play()
        const canceled = synth.last
        speaker.pause()
        fire(canceled)

        expect(synth.spokenTexts).toEqual(["一行目"])
        expect(speaker.currentIndex).toBe(0)
        expect(speaker.playing).toBe(false)
        expect(onStop).not.toHaveBeenCalled()
      },
    )

    it("再開した後に cancel した utterance のイベントが届いても、二重に読んだり位置が進んだりしない", () => {
      const speaker = createSpeaker("<p>一行目</p><p>二行目</p>")

      speaker.play()
      const canceled = synth.last
      speaker.pause()
      speaker.play()
      fireError(canceled, "interrupted")
      fireEnd(canceled)

      expect(synth.spokenTexts).toEqual(["一行目", "一行目"])
      expect(speaker.currentIndex).toBe(0)
      expect(speaker.playing).toBe(true)

      finishCurrentLine()
      expect(synth.spokenTexts).toEqual(["一行目", "一行目", "二行目"])
    })

    it("止まっているときに pause() しても何もしない", () => {
      const speaker = createSpeaker("<p>一行目</p>")

      speaker.pause()

      expect(synth.cancel).not.toHaveBeenCalled()
    })
  })

  describe("終了", () => {
    it("最後まで読んだら終了を通知し、もう一度再生すると先頭から読む", () => {
      const speaker = createSpeaker("<p>一行目</p><p>二行目</p>")
      const onStop = vi.fn()
      speaker.onStop = onStop

      speaker.play()
      finishCurrentLine()
      expect(onStop).not.toHaveBeenCalled()
      finishCurrentLine()

      expect(onStop).toHaveBeenCalledOnce()
      expect(onStop).toHaveBeenCalledWith("finished")
      expect(speaker.finished).toBe(true)
      expect(speaker.playing).toBe(false)

      speaker.play()

      expect(synth.spokenTexts).toEqual(["一行目", "二行目", "一行目"])
      expect(speaker.currentIndex).toBe(0)
      expect(speaker.playing).toBe(true)
      expect(speaker.finished).toBe(false)
    })
  })

  describe("エラー", () => {
    it.each(["synthesis-failed", "not-allowed", "interrupted"])(
      "読み上げ中の行で error（%s）が起きたらその行で止まり、通知する",
      (error) => {
        vi.spyOn(console, "warn").mockImplementation(() => {})
        const speaker = createSpeaker("<p>一行目</p><p>二行目</p>")
        const onStop = vi.fn()
        speaker.onStop = onStop

        speaker.play()
        fireError(synth.last, error)

        expect(speaker.playing).toBe(false)
        expect(speaker.currentIndex).toBe(0)
        expect(synth.spokenTexts).toEqual(["一行目"])
        expect(onStop).toHaveBeenCalledWith("error")
        expect(console.warn).toHaveBeenCalledWith(
          expect.stringContaining(error),
        )
      },
    )

    it("エラーの後に end が届いても位置は進まない", () => {
      vi.spyOn(console, "warn").mockImplementation(() => {})
      const speaker = createSpeaker("<p>一行目</p><p>二行目</p>")

      speaker.play()
      const failed = synth.last
      fireError(failed, "synthesis-failed")
      fireEnd(failed)

      expect(speaker.currentIndex).toBe(0)
      expect(synth.spokenTexts).toEqual(["一行目"])
    })

    it("エラーで止まった後に再生すると、その行から読み直す", () => {
      vi.spyOn(console, "warn").mockImplementation(() => {})
      const speaker = createSpeaker("<p>一行目</p><p>二行目</p>")

      speaker.play()
      finishCurrentLine()
      fireError(synth.last, "synthesis-failed")
      speaker.play()

      expect(synth.spokenTexts).toEqual(["一行目", "二行目", "二行目"])
      expect(speaker.currentIndex).toBe(1)
    })
  })
})
