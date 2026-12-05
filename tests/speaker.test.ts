import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import type { NovelInfo } from "../content_scripts/novel_info"
import { buildQueue } from "../content_scripts/queue"
import { Speaker } from "../content_scripts/speaker"
import { stubChromeStorage } from "./chrome_storage"
import {
  type FakeSpeechSynthesis,
  type FakeUtterance,
  fireEnd,
  fireError,
  stubSpeechSynthesis,
} from "./fake_speech"
import { flushPromises, parseHtml } from "./helpers"

const NOVEL_INFO: NovelInfo = {
  novelId: "n0000aa",
  episodeNo: 1,
  subtitle: "第一話　はじまり",
}

let synth: FakeSpeechSynthesis
let storage: ReturnType<typeof stubChromeStorage>

beforeEach(() => {
  // Speaker が設定の読み込みに使う chrome.storage を偽物にする（最初は何も保存されていない）
  storage = stubChromeStorage()
  synth = stubSpeechSynthesis()
})

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

/** HTML 片の body 直下の要素を行として Speaker を作る（保存済みの設定の読み込みは待たない） */
function newSpeaker(html: string): Speaker {
  return new Speaker(buildQueue(parseHtml(html).body.children), NOVEL_INFO)
}

/** HTML 片の body 直下の要素を行として Speaker を作り、保存済みの設定の読み込みが終わるまで待つ */
async function createSpeaker(html: string): Promise<Speaker> {
  const speaker = newSpeaker(html)
  await flushPromises()
  return speaker
}

/** 読み上げ中の行を最後まで読み終えたことにする */
function finishCurrentLine() {
  fireEnd(synth.last)
}

describe("Speaker", () => {
  describe("読み上げ", () => {
    it("先頭の行から最後の行まで順番に読む", async () => {
      const speaker = await createSpeaker(
        "<p>一行目</p><p>二行目</p><p>三行目</p>",
      )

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

    it("本文が1行だけでも読む", async () => {
      const speaker = await createSpeaker("<p>一行だけ</p>")

      speaker.play()

      expect(synth.spokenTexts).toEqual(["一行だけ"])
      expect(speaker.playing).toBe(true)
      expect(speaker.finished).toBe(false)
    })

    it("空行は読まずに次の行へ進む", async () => {
      const speaker = await createSpeaker(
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

    it("読む行がなければ何も読まずに終了を通知する", async () => {
      const speaker = await createSpeaker("<p><br /></p><p></p>")
      const onStop = vi.fn()
      speaker.onStop = onStop

      speaker.play()

      expect(synth.speak).not.toHaveBeenCalled()
      expect(speaker.playing).toBe(false)
      expect(onStop).toHaveBeenCalledWith("finished")
    })

    it("読み上げ中に play() しても二重に読まない", async () => {
      const speaker = await createSpeaker("<p>一行目</p><p>二行目</p>")

      speaker.play()
      speaker.play()

      expect(synth.spokenTexts).toEqual(["一行目"])
    })

    it("読み始めるときは speak より先に1回だけ cancel し、行送りでは cancel しない", async () => {
      const speaker = await createSpeaker("<p>一行目</p><p>二行目</p>")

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
    it("一時停止は読み上げを cancel して止める", async () => {
      const speaker = await createSpeaker("<p>一行目</p><p>二行目</p>")

      speaker.play()
      synth.cancel.mockClear()
      speaker.pause()

      expect(synth.cancel).toHaveBeenCalledOnce()
      expect(synth.pause).not.toHaveBeenCalled()
      expect(speaker.playing).toBe(false)
      expect(speaker.currentIndex).toBe(0)
    })

    it("再開すると止めた行を頭から1回だけ読み直す", async () => {
      const speaker = await createSpeaker(
        "<p>一行目</p><p>二行目</p><p>三行目</p>",
      )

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
      async (_, fire) => {
        const speaker = await createSpeaker("<p>一行目</p><p>二行目</p>")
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

    it("再開した後に cancel した utterance のイベントが届いても、二重に読んだり位置が進んだりしない", async () => {
      const speaker = await createSpeaker("<p>一行目</p><p>二行目</p>")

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

    it("止まっているときに pause() しても何もしない", async () => {
      const speaker = await createSpeaker("<p>一行目</p>")

      speaker.pause()

      expect(synth.cancel).not.toHaveBeenCalled()
    })
  })

  describe("終了", () => {
    it("最後まで読んだら終了を通知し、もう一度再生すると先頭から読む", async () => {
      const speaker = await createSpeaker("<p>一行目</p><p>二行目</p>")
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
      async (error) => {
        vi.spyOn(console, "warn").mockImplementation(() => {})
        const speaker = await createSpeaker("<p>一行目</p><p>二行目</p>")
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

    it("エラーの後に end が届いても位置は進まない", async () => {
      vi.spyOn(console, "warn").mockImplementation(() => {})
      const speaker = await createSpeaker("<p>一行目</p><p>二行目</p>")

      speaker.play()
      const failed = synth.last
      fireError(failed, "synthesis-failed")
      fireEnd(failed)

      expect(speaker.currentIndex).toBe(0)
      expect(synth.spokenTexts).toEqual(["一行目"])
    })

    it("エラーで止まった後に再生すると、その行から読み直す", async () => {
      vi.spyOn(console, "warn").mockImplementation(() => {})
      const speaker = await createSpeaker("<p>一行目</p><p>二行目</p>")

      speaker.play()
      finishCurrentLine()
      fireError(synth.last, "synthesis-failed")
      speaker.play()

      expect(synth.spokenTexts).toEqual(["一行目", "二行目", "二行目"])
      expect(speaker.currentIndex).toBe(1)
    })
  })

  describe("読み上げの設定", () => {
    it("保存されている設定で最初の行から読む（#23）", async () => {
      Object.assign(storage.items, { VOLUME: 0.5, RATE: 2, PITCH: 1.5 })
      const speaker = await createSpeaker("<p>一行目</p><p>二行目</p>")

      speaker.play()

      expect(synth.last).toMatchObject({
        text: "一行目",
        volume: 0.5,
        rate: 2,
        pitch: 1.5,
      })
    })

    it("何も保存されていなければ既定値で読む", async () => {
      const speaker = await createSpeaker("<p>一行目</p>")

      speaker.play()

      expect(synth.last).toMatchObject({ volume: 1, rate: 1, pitch: 1 })
    })

    it("音量 0・ピッチ 0 が保存されていれば、そのまま使う（#6）", async () => {
      Object.assign(storage.items, { VOLUME: 0, RATE: 1, PITCH: 0 })
      const speaker = await createSpeaker("<p>一行目</p>")

      speaker.play()

      expect(synth.last).toMatchObject({ volume: 0, rate: 1, pitch: 0 })
    })

    it("旧ポップアップ（0〜10）で保存された音量は 0〜1 に読み替える（#6）", async () => {
      Object.assign(storage.items, { VOLUME: 7 })
      const speaker = await createSpeaker("<p>一行目</p>")

      speaker.play()

      expect(synth.last.volume).toBe(0.7)
    })

    it("読み上げ中に設定を変えると、今の行は読み直さず次の行から反映する", async () => {
      const speaker = await createSpeaker("<p>一行目</p><p>二行目</p>")
      speaker.play()
      const first = synth.last

      await chrome.storage.local.set({ VOLUME: 0.3, RATE: 1.5, PITCH: 0 })
      await flushPromises()

      // 今の行はそのまま読み続ける
      expect(synth.utterances).toEqual([first])
      expect(first).toMatchObject({ volume: 1, rate: 1, pitch: 1 })
      expect(synth.cancel).toHaveBeenCalledOnce()

      finishCurrentLine()

      expect(synth.last).toMatchObject({
        text: "二行目",
        volume: 0.3,
        rate: 1.5,
        pitch: 0,
      })
    })

    it("止めている間に設定を変えると、再開して読み直す行から反映する", async () => {
      const speaker = await createSpeaker("<p>一行目</p><p>二行目</p>")
      speaker.play()
      speaker.pause()

      await chrome.storage.local.set({ VOLUME: 0.3 })
      await flushPromises()
      speaker.play()

      expect(synth.spokenTexts).toEqual(["一行目", "一行目"])
      expect(synth.last.volume).toBe(0.3)
    })

    it("設定を読み込めなかったときは、既定値で読む", async () => {
      const warn = vi.spyOn(console, "warn").mockImplementation(() => {})
      storage.get.mockRejectedValueOnce(new Error("読めない"))
      const speaker = await createSpeaker("<p>一行目</p>")

      speaker.play()

      expect(synth.last).toMatchObject({
        text: "一行目",
        volume: 1,
        rate: 1,
        pitch: 1,
      })
      expect(warn).toHaveBeenCalledWith(
        "[NaReader] 読み上げ設定を読み込めませんでした",
        expect.any(Error),
      )
    })

    it("拡張機能の再読み込みで chrome.* が使えなくなっていても、例外を出さずに既定値で読む", async () => {
      vi.spyOn(console, "warn").mockImplementation(() => {})
      const invalidated = () => {
        throw new Error("Extension context invalidated.")
      }
      storage.onChanged.addListener.mockImplementation(invalidated)
      storage.get.mockImplementation(invalidated)

      const speaker = await createSpeaker("<p>一行目</p>")
      speaker.play()

      expect(synth.spokenTexts).toEqual(["一行目"])
      expect(speaker.playing).toBe(true)
    })
  })

  describe("設定の読み込みを待つ間", () => {
    it("読み込みが終わるまでは読み始めず、終わったら保存されている設定で読み始める", async () => {
      const responses = storage.holdGets()
      const speaker = newSpeaker("<p>一行目</p><p>二行目</p>")

      speaker.play()

      // 呼び出し側（再生ボタン）から見ると再生中
      expect(speaker.playing).toBe(true)
      expect(synth.speak).not.toHaveBeenCalled()

      responses[0]({ VOLUME: 0.4 })
      await flushPromises()

      expect(synth.spokenTexts).toEqual(["一行目"])
      expect(synth.last.volume).toBe(0.4)
      expect(speaker.playing).toBe(true)
      // 一時停止状態を消す cancel は、待った後の読み始めの直前に 1 回だけ
      expect(synth.cancel).toHaveBeenCalledOnce()
      expect(synth.cancel.mock.invocationCallOrder[0]).toBeLessThan(
        synth.speak.mock.invocationCallOrder[0],
      )
    })

    it("待っている間に pause() されたら、読み込みが終わっても読み始めない", async () => {
      const responses = storage.holdGets()
      const speaker = newSpeaker("<p>一行目</p><p>二行目</p>")
      const onStop = vi.fn()
      speaker.onStop = onStop

      speaker.play()
      speaker.pause()
      expect(speaker.playing).toBe(false)

      responses[0]({})
      await flushPromises()

      expect(synth.speak).not.toHaveBeenCalled()
      expect(speaker.playing).toBe(false)
      expect(onStop).not.toHaveBeenCalled()

      // 読み込みが終わった後は、play() するとすぐ読む
      speaker.play()
      expect(synth.spokenTexts).toEqual(["一行目"])
    })

    it("待っている間に play() と pause() を繰り返しても、1 回だけ読み始める", async () => {
      const responses = storage.holdGets()
      const speaker = newSpeaker("<p>一行目</p><p>二行目</p>")

      speaker.play()
      speaker.play()
      speaker.pause()
      speaker.play()
      speaker.play()

      responses[0]({})
      await flushPromises()

      expect(synth.spokenTexts).toEqual(["一行目"])
      expect(speaker.playing).toBe(true)

      finishCurrentLine()
      expect(synth.spokenTexts).toEqual(["一行目", "二行目"])
    })

    it("待っている間に設定が変わったら、変わった後の設定で読み始める", async () => {
      const responses = storage.holdGets()
      const speaker = newSpeaker("<p>一行目</p>")
      speaker.play()

      // 初回の読み込みの途中で保存され、読み直しが始まる
      await chrome.storage.local.set({ VOLUME: 0.2 })
      responses[1]({ VOLUME: 0.2 })
      await flushPromises()
      // 初回の読み込みの結果（変更前の値）が遅れて届いても使わない
      responses[0]({ VOLUME: 0.5 })
      await flushPromises()

      expect(synth.spokenTexts).toEqual(["一行目"])
      expect(synth.last.volume).toBe(0.2)
    })

    it("待っている間に play() して読む行が無ければ、読み込みが終わってから終了を通知する", async () => {
      const responses = storage.holdGets()
      const speaker = newSpeaker("<p><br /></p>")
      const onStop = vi.fn()
      speaker.onStop = onStop

      speaker.play()
      expect(onStop).not.toHaveBeenCalled()

      responses[0]({})
      await flushPromises()

      expect(synth.speak).not.toHaveBeenCalled()
      expect(speaker.playing).toBe(false)
      expect(onStop).toHaveBeenCalledWith("finished")
    })

    it("待った後に読み始めた行も、cancel した後に届いた古いイベントでは位置が進まない", async () => {
      const responses = storage.holdGets()
      const speaker = newSpeaker("<p>一行目</p><p>二行目</p>")
      speaker.play()
      responses[0]({})
      await flushPromises()

      const canceled = synth.last
      speaker.pause()
      speaker.play()
      fireError(canceled, "interrupted")
      fireEnd(canceled)

      expect(synth.spokenTexts).toEqual(["一行目", "一行目"])
      expect(speaker.currentIndex).toBe(0)
      expect(speaker.playing).toBe(true)
    })

    it("待った後に読み始められなかったときは、警告を出してその行で止まる（すぐ読み始めるときと同じ）", async () => {
      const warn = vi.spyOn(console, "warn").mockImplementation(() => {})
      synth.speak.mockImplementation(() => {
        throw new Error("speak できない")
      })
      const responses = storage.holdGets()
      const speaker = newSpeaker("<p>一行目</p><p>二行目</p>")
      const onStop = vi.fn()
      speaker.onStop = onStop

      // 待った後に読み始める経路。例外は unhandled rejection にならない
      speaker.play()
      responses[0]({})
      await flushPromises()

      expect(warn).toHaveBeenCalledWith(
        "[NaReader] 読み上げを始められませんでした",
        expect.any(Error),
      )
      expect(speaker.playing).toBe(false)
      expect(speaker.currentIndex).toBe(0)
      expect(onStop).toHaveBeenCalledWith("error")

      // 読み込みが終わった後、play() の中ですぐ読み始める経路も同じ扱いになる
      warn.mockClear()
      onStop.mockClear()
      expect(() => speaker.play()).not.toThrow()
      expect(warn).toHaveBeenCalledOnce()
      expect(speaker.playing).toBe(false)
      expect(speaker.currentIndex).toBe(0)
      expect(onStop).toHaveBeenCalledWith("error")
    })
  })
})
