import { findBody, getNovelInfo } from "./novel_info"
import { buildQueue } from "./queue"
import { SELECTORS } from "./selectors"
import { Speaker } from "./speaker"

/**
 * 本文ページに再生ボタンを追加する
 *
 * @returns 追加したボタン。対象外のページや要素が見つからない場合は `null`
 */
export function load(doc: Document, url: string): HTMLButtonElement | null {
  const novelInfo = getNovelInfo(url, doc)
  if (novelInfo === null) return null

  const body = findBody(doc)
  if (!body) return null
  const speaker = new Speaker(buildQueue(body.children), novelInfo)

  const button = doc.createElement("button")
  button.id = "na_reader_play_btn"
  button.textContent = "Play"

  /** 読み上げ中は「Pause」、止まっているときは「Play」にする */
  const updateButton = () => {
    button.textContent = speaker.playing ? "Pause" : "Play"
  }

  // 最後まで読み終えたときなど、Speaker が自分で止まったときも表記を戻す
  speaker.onStop = updateButton

  const toggleSpeak = () => {
    if (speaker.playing) {
      speaker.pause()
    } else {
      // 最後まで読み終えていたら先頭から読み直す
      speaker.play()
    }
    updateButton()
  }

  button.addEventListener("click", toggleSpeak)

  // 見出しの中に入れるとサイト側の見出しのスタイルを受けるため、直後に置く
  const targetElement = doc.querySelector(SELECTORS.subtitle)
  if (!targetElement) return null
  targetElement.after(button)

  return button
}
