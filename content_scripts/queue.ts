/**
 * 読み上げキューの 1 件。本文の行要素 1 つに対応する
 */
export type QueueItem = {
  /** 読み上げる文字列。読むものが無い行（空行など）は空文字 */
  text: string
  /** この行の元になった本文の行要素 */
  element: Element
}

/**
 * 本文の行要素（`<p>` など）から、読み上げキューを作る
 *
 * 行要素 1 つにつき必ず 1 件を本文と同じ順番で入れる（`queue[i].element === lines[i]`）。
 * 読むものが無い行（`<br>` だけの行や中身のない行）も `text: ""` で入れ、
 * キューの位置と本文の要素の対応を崩さない
 */
export function buildQueue(lines: HTMLCollection | Element[]): QueueItem[] {
  return Array.from(lines, (element) => ({ text: readLine(element), element }))
}

/**
 * 1 行分の要素を読み上げる文字列にする
 */
export function readLine(line: Element): string {
  const nodes = line.childNodes
  const parse: string[] = []

  for (let j = 0; j < nodes.length; j++) {
    const c = nodes.item(j)

    if (c.nodeType === Node.TEXT_NODE && c.textContent) {
      parse.push(textParser(c.textContent))
      continue
    }

    if (c.nodeName === "BR") {
      parse.push("")
      continue
    }

    if (c.nodeName === "RUBY") {
      const word = c.childNodes[0]?.textContent
      const ruby = c.childNodes[2]?.textContent
      if (word && ruby) {
        if (ruby.includes("・")) {
          // 傍点はルビではなく元の文字を読む
          parse.push(textParser(word))
        } else {
          parse.push(textParser(ruby))
        }
      }
      continue
    }

    console.warn("skipped text:", c.nodeName)
  }

  return parse.join("")
}

/**
 * 読み上げ用にテキストを整形する
 */
export function textParser(text: string): string {
  const str = text.trim()
  // Divider
  const divChars = ["※", "―", "…", "・", "◇"]
  if (divChars.some((c) => str.includes(c)))
    return divChars.reduce(
      (str, char) => str.replace(new RegExp(char, "g"), "、"),
      str,
    )
  return str
}
