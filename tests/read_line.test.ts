import { describe, expect, it } from "vitest"
import { readLine } from "../content_scripts/queue"
import { parseHtml } from "./helpers"

/** HTML 片の body 直下の最初の要素を行として返す */
function line(html: string): Element {
  return parseHtml(html).body.firstElementChild!
}

describe("readLine", () => {
  it("行の文字を読み、前後の空白を取り除く", () => {
    expect(readLine(line("<p>　一行目。</p>"))).toBe("一行目。")
  })

  it("コメントは読まない", () => {
    expect(readLine(line("<p>前<!-- コメント -->後</p>"))).toBe("前後")
  })

  describe("ルビ", () => {
    it("<rp> のあるルビはルビで読む", () => {
      expect(
        readLine(
          line(
            "<p>彼は<ruby>魔法<rp>(</rp><rt>まほう</rt><rp>)</rp></ruby>を使った。</p>",
          ),
        ),
      ).toBe("彼はまほうを使った。")
    })

    it("<rp> の無いルビもルビで読む", () => {
      expect(
        readLine(line("<p>彼は<ruby>魔法<rt>まほう</rt></ruby>を使った。</p>")),
      ).toBe("彼はまほうを使った。")
    })

    it("<rb> で親文字を囲んだルビもルビで読む", () => {
      expect(
        readLine(
          line(
            "<p>彼は<ruby><rb>魔法</rb><rp>(</rp><rt>まほう</rt><rp>)</rp></ruby>を使った。</p>",
          ),
        ),
      ).toBe("彼はまほうを使った。")
    })

    it("ルビの中に空白や改行があってもルビで読む", () => {
      expect(
        readLine(
          line(
            "<p><ruby>\n<rb>漢字</rb>\n<rp>(</rp><rt>かんじ</rt><rp>)</rp>\n</ruby></p>",
          ),
        ),
      ).toBe("かんじ")
    })

    it("<rt> の無いルビは親文字を読む", () => {
      expect(readLine(line("<p>彼は<ruby>魔法</ruby>を使った。</p>"))).toBe(
        "彼は魔法を使った。",
      )
    })

    it.each(["<rt></rt>", "<rt>　</rt>", "<rp>(</rp><rt></rt><rp>)</rp>"])(
      "<rt> が空のルビ（%s）は親文字を読む",
      (rt) => {
        expect(
          readLine(line(`<p>彼は<ruby>魔法${rt}</ruby>を使った。</p>`)),
        ).toBe("彼は魔法を使った。")
      },
    )

    it("傍点（ルビが「・」）の場合は親文字を読む", () => {
      expect(
        readLine(
          line(
            "<p>「<ruby>傍<rp>(</rp><rt>・</rt><rp>)</rp></ruby><ruby>点<rp>(</rp><rt>・</rt><rp>)</rp></ruby>」</p>",
          ),
        ),
      ).toBe("「傍点」")
    })

    it("複数の文字にまとめて振られた傍点も親文字を読む", () => {
      expect(
        readLine(
          line("<p><ruby>傍点<rp>(</rp><rt>・・</rt><rp>)</rp></ruby></p>"),
        ),
      ).toBe("傍点")
    })

    it("複数のルビが並ぶ行はそれぞれルビで読む", () => {
      expect(
        readLine(
          line(
            "<p><ruby>魔法<rp>(</rp><rt>まほう</rt><rp>)</rp></ruby>と<ruby>剣<rp>(</rp><rt>けん</rt><rp>)</rp></ruby><ruby>技<rt>わざ</rt></ruby></p>",
          ),
        ),
      ).toBe("まほうとけんわざ")
    })

    it("1 つのルビ要素に親文字とルビの組が複数ある場合は組ごとにルビで読む", () => {
      expect(
        readLine(line("<p><ruby>魔<rt>ま</rt>法<rt>ほう</rt></ruby></p>")),
      ).toBe("まほう")
    })
  })

  describe("ルビ以外の要素", () => {
    it.each(["span", "em", "a"])("<%s> の中の文字を読む", (tag) => {
      expect(readLine(line(`<p>前<${tag}>中</${tag}>後</p>`))).toBe("前中後")
    })

    it.each(["span", "em", "a"])("<%s> の中のルビもルビで読む", (tag) => {
      expect(
        readLine(
          line(
            `<p>前<${tag}>中<ruby>魔法<rp>(</rp><rt>まほう</rt><rp>)</rp></ruby></${tag}>後</p>`,
          ),
        ),
      ).toBe("前中まほう後")
    })

    it("入れ子になった要素の中の文字も読む", () => {
      expect(
        readLine(line("<p><span>外<em>中<a href='#'>奥</a></em></span></p>")),
      ).toBe("外中奥")
    })

    it("挿絵（<img>）は何も読まない", () => {
      expect(
        readLine(
          line(
            "<p>前<a href='https://example.com/'><img src='https://example.com/a.jpg' alt='挿絵' /></a>後</p>",
          ),
        ),
      ).toBe("前後")
    })
  })

  describe("読むものが無い行", () => {
    it("<br> だけの行は空文字を返す", () => {
      expect(readLine(line("<p><br /></p>"))).toBe("")
    })

    it("空の行は空文字を返す", () => {
      expect(readLine(line("<p></p>"))).toBe("")
    })

    it("挿絵だけの行は空文字を返す", () => {
      expect(
        readLine(
          line(
            "<p><a href='https://example.com/'><img src='https://example.com/a.jpg' alt='挿絵' /></a></p>",
          ),
        ),
      ).toBe("")
    })
  })
})
