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
 * 本文の 1 行（`<p>` など）を読み上げる文字列にする
 *
 * ルビ以外の要素（`<span>` など）も中身を読む。読むものが無い行は空文字を返す
 */
export function readLine(line: Element): string {
  return readNodes(line.childNodes)
}

/**
 * ノードを順に読み、つなげる
 */
function readNodes(nodes: NodeListOf<ChildNode>): string {
  return Array.from(nodes, readNode).join("")
}

/**
 * 1 つのノードを読む。`<br>` や `<img>` のように文字の無い要素は空文字になる
 */
function readNode(node: Node): string {
  if (node.nodeType === Node.TEXT_NODE)
    return textParser(node.textContent ?? "")
  // コメントなどは読まない
  if (node.nodeType !== Node.ELEMENT_NODE) return ""
  if (node.nodeName === "RUBY") return readRuby(node as Element)
  return readNodes(node.childNodes)
}

/**
 * ルビ要素を読む
 *
 * 親文字（`<rt>` / `<rp>` 以外の子ノード。`<rb>` の中身も含む）の代わりに、
 * その後ろの `<rt>` を読む。`<rt>` が無いか空の場合は親文字を読む
 */
function readRuby(ruby: Element): string {
  let text = ""
  let base = ""

  for (const node of Array.from(ruby.childNodes)) {
    if (node.nodeName === "RP") continue
    if (node.nodeName === "RT") {
      text += pickReading(base, node.textContent ?? "")
      base = ""
      continue
    }
    base += readNode(node)
  }

  // 対応する <rt> の無い親文字はそのまま読む
  return text + base
}

/**
 * 親文字とルビのどちらを読むか決める
 */
function pickReading(base: string, ruby: string): string {
  // 傍点はルビではなく元の文字を読む
  if (ruby.includes("・")) return base
  return textParser(ruby) || base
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
