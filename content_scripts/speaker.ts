import {
  DEFAULT_VOICE_OPTIONS,
  type VoiceOptions,
  watchVoiceOptions,
} from "../base/voice_options"
import type { NovelInfo } from "./novel_info"
import type { QueueItem } from "./queue"

/**
 * `pause()` 以外で読み上げが止まった理由
 *
 * - `finished`: 最後の行まで読み終えた
 * - `error`: 読み上げ中の行でエラーが起きた、または読み始められなかった（位置はその行のまま）
 */
export type StopReason = "finished" | "error"

/**
 * 読み上げキューを順番に読み上げる
 *
 * キューは消費せず、現在位置のインデックスで管理する。
 * 一時停止は `speechSynthesis.cancel()` で止め、再開時は止めた行を頭から読み直す
 * （Chrome は長時間 `speechSynthesis.pause()` すると `resume()` が効かないことがあるため）
 *
 * 読み上げの設定（音量・速度・ピッチ）は、作ったときに保存済みの値を読み込み、その後の変更も受け取る。
 * 設定は行ごとに utterance を作るときに使うので、読み上げ中に変わった設定は次の行から反映する
 */
export class Speaker {
  private readonly items: QueueItem[]
  /** 読み上げ中の行（止まっているときは次に読む行）の位置 */
  private index = 0
  private isPlaying = false
  /**
   * 今有効な utterance
   *
   * cancel した utterance から後で届く end / error で位置が進まないよう、
   * イベントがこの utterance のものかどうかで判定する。
   * 参照を持っておくことで、読み上げ中に GC されて end が届かなくなるのも防ぐ
   */
  private utterance: SpeechSynthesisUtterance | null = null
  private speechSynthesizer: SpeechSynthesis = window.speechSynthesis
  private novelInfo: NovelInfo
  /** 読み上げの設定。watchVoiceOptions() から受け取ったものだけを入れる */
  private options: VoiceOptions = { ...DEFAULT_VOICE_OPTIONS }
  /**
   * 保存済みの設定の読み込みが終わったか（失敗した場合も含む）
   *
   * 終わるまでは `play()` されても読み始めず、終わったときに読み始める。
   * 最初の行を既定値で読まないため（#23）
   */
  private optionsLoaded = false

  /**
   * 最後まで読み終えたときなど、`pause()` 以外で読み上げが止まったときに呼ばれる
   *
   * `play()` の中から同期で呼ばれることがある（読む行が無いときなど）。
   * 設定の読み込みを待っている間に `play()` した場合は、読み込みが終わった後に非同期で呼ばれることもある。
   * onStop の中で `play()` を呼ぶと再帰しうる
   */
  public onStop: ((reason: StopReason) => void) | null = null

  constructor(items: QueueItem[], novelInfo: NovelInfo) {
    this.items = [...items]
    this.novelInfo = novelInfo

    // 購読はページが閉じるまで続ける（Speaker はページに 1 つで、作り直さないため解除しない）
    const watcher = watchVoiceOptions((options) => {
      this.options = options
    })
    void watcher.ready.then(() => {
      this.optionsLoaded = true
      // 読み込みを待っている間に play() されていて、pause() されていなければ読み始める
      if (this.isPlaying && this.utterance === null) this.start()
    })
  }

  /** 読み上げ中かどうか */
  public get playing(): boolean {
    return this.isPlaying
  }

  /** 最後の行まで読み終えたかどうか */
  public get finished(): boolean {
    return this.index >= this.items.length
  }

  /** 読み上げ中の行（止まっているときは次に読む行）の位置。読み終えたらキューの長さになる */
  public get currentIndex(): number {
    return this.index
  }

  /**
   * 現在位置の行から読み上げる。最後まで読み終えていたら先頭から読み直す
   *
   * 保存済みの設定の読み込みが終わっていなければ、終わってから読み始める。
   * その間も `playing` は true で、`pause()` すれば読み始めない
   */
  public play() {
    if (this.isPlaying) return
    if (this.finished) this.index = 0
    this.isPlaying = true
    if (this.optionsLoaded) this.start()
  }

  /**
   * 現在位置の行から読み始める
   *
   * 読み始められなかった（例外が出た）ときは警告を出し、その行で止めて `onStop("error")` を呼ぶ。
   * `play()` から同期で呼ぶときも、設定の読み込みを待った後に呼ぶときも、例外は外に出さない
   * （待った後の呼び出しで unhandled rejection にせず、どちらの場合も「再生中」のまま残さないため）
   */
  private start() {
    try {
      // Chrome の TTS の一時停止状態はブラウザ全体で共有されるため、旧版の
      // speechSynthesis.pause() などで残っていると新しい utterance が読まれない。
      // 読み始める前に cancel して一時停止状態と古いキューを消す。
      // cancel で届く古い utterance の end / error は、先に無効にして無視する
      this.utterance = null
      this.speechSynthesizer.cancel()
      this.speak()
    } catch (error) {
      console.warn("[NaReader] 読み上げを始められませんでした", error)
      this.stop("error")
    }
  }

  /**
   * 読み上げを止める。次に `play()` したときは止めた行を頭から読み直す
   */
  public pause() {
    if (!this.isPlaying) return
    this.isPlaying = false
    // 先に無効にしておき、cancel で届く end / error を無視する
    this.utterance = null
    this.speechSynthesizer.cancel()
  }

  /**
   * 現在位置の行を読み上げる。読むものが無い行は飛ばす
   */
  private speak() {
    while (!this.finished && this.items[this.index].text.trim() === "") {
      this.index++
    }
    if (this.finished) {
      this.stop("finished")
      return
    }

    const utterance = new SpeechSynthesisUtterance(this.items[this.index].text)
    // この時点の設定で読む。読み上げ中に設定が変わっても、この行は読み直さない
    utterance.volume = this.options.volume
    utterance.rate = this.options.rate
    utterance.pitch = this.options.pitch

    utterance.addEventListener("end", () => {
      if (utterance !== this.utterance) return
      this.index++
      this.speak()
    })

    utterance.addEventListener("error", (event) => {
      if (utterance !== this.utterance) return
      // 有効な utterance のエラーは、他から cancel された場合も含めてその行で止める。
      // 次の行へ進めると、続けて失敗する場合（not-allowed や network など）に
      // 残りの行をすべて飛ばしてしまうため
      console.warn(`[NaReader] 読み上げが中断されました: ${event.error}`)
      this.stop("error")
    })

    this.utterance = utterance
    this.speechSynthesizer.speak(utterance)
  }

  private stop(reason: StopReason) {
    this.isPlaying = false
    this.utterance = null
    this.onStop?.(reason)
  }
}
