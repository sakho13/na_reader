import { describe, expect, it } from "vitest"
import { findBody } from "../content_scripts/novel_info"
import { buildQueue, readLine, textParser } from "../content_scripts/queue"
import { loadFixture, parseHtml } from "./helpers"

/** HTML 片の body 直下の要素を行として返す */
function lines(html: string): HTMLCollection {
  return parseHtml(html).body.children
}

/** HTML 片の最初の要素を 1 行として返す */
function line(html: string): Element {
  return parseHtml(html).body.firstElementChild!
}

describe("buildQueue", () => {
  it("行要素ごとに、読み上げる文字列と元の要素を順番どおりに入れる", () => {
    const rows = lines("<p>　一行目。</p><p>　二行目。</p>")

    expect(buildQueue(rows)).toEqual([
      { text: "一行目。", element: rows[0] },
      { text: "二行目。", element: rows[1] },
    ])
  })

  it("キューの i 番目の要素は i 番目の行要素そのものを指す", () => {
    const rows = lines("<p>一</p><p>二</p><p>三</p>")
    const queue = buildQueue(rows)

    queue.forEach((item, i) => expect(item.element).toBe(rows[i]))
  })

  it("配列で渡した行要素からも作れる", () => {
    const rows = Array.from(lines("<p>一</p><p>二</p>"))

    expect(buildQueue(rows).map((item) => item.element)).toEqual(rows)
  })

  it("空行（<br>のみの行）は空文字として入り、要素との対応は崩れない", () => {
    const rows = lines("<p>前</p><p><br /></p><p>後</p>")

    expect(buildQueue(rows)).toEqual([
      { text: "前", element: rows[0] },
      { text: "", element: rows[1] },
      { text: "後", element: rows[2] },
    ])
  })

  it("中身のない行も空文字として入り、要素との対応は崩れない", () => {
    const rows = lines("<p>前</p><p></p><p>後</p>")

    expect(buildQueue(rows)).toEqual([
      { text: "前", element: rows[0] },
      { text: "", element: rows[1] },
      { text: "後", element: rows[2] },
    ])
  })

  it("行要素がなければ空のキューを返す", () => {
    expect(buildQueue([])).toEqual([])
  })

  it("本文ページ全体からキューを作る", () => {
    const body = findBody(loadFixture("episode.html"))!
    const queue = buildQueue(body.children)

    expect(queue.map((item) => item.text)).toEqual([
      "これは一行目の文章です。",
      "彼はまほうを使った。",
      "",
      "「傍点」の例です。",
      "、　、　、",
      "最後の行です。",
    ])
    expect(queue.map((item) => item.element.id)).toEqual([
      "L1",
      "L2",
      "L3",
      "L4",
      "L5",
      "L6",
    ])
  })
})

describe("readLine", () => {
  it("前後の空白を取り除く", () => {
    expect(readLine(line("<p>　一行目。</p>"))).toBe("一行目。")
  })

  it("ルビが振られている場合はルビで読む", () => {
    expect(
      readLine(
        line(
          "<p>　彼は<ruby>魔法<rp>(</rp><rt>まほう</rt><rp>)</rp></ruby>を使った。</p>",
        ),
      ),
    ).toBe("彼はまほうを使った。")
  })

  it("傍点（ルビが「・」）の場合は元の文字を読む", () => {
    expect(
      readLine(
        line(
          "<p><ruby>傍<rp>(</rp><rt>・</rt><rp>)</rp></ruby><ruby>点<rp>(</rp><rt>・</rt><rp>)</rp></ruby></p>",
        ),
      ),
    ).toBe("傍点")
  })

  it("<br>のみの行は空文字を返す", () => {
    expect(readLine(line("<p><br /></p>"))).toBe("")
  })

  it("中身のない行は空文字を返す", () => {
    expect(readLine(line("<p></p>"))).toBe("")
  })
})

describe("textParser", () => {
  it("前後の空白（全角スペースを含む）を取り除く", () => {
    expect(textParser("　 テキスト \n")).toBe("テキスト")
  })

  it.each(["※", "―", "…", "・", "◇"])(
    "区切り文字「%s」を読点に置き換える",
    (c) => {
      expect(textParser(`前${c}${c}後`)).toBe("前、、後")
    },
  )

  it("区切り文字を含まない場合はそのまま返す", () => {
    expect(textParser("普通の文章。")).toBe("普通の文章。")
  })
})
