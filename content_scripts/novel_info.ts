import { SELECTORS } from "./selectors"

/**
 * URLとページから取得できる情報
 */
export type NovelInfo = {
  novelId: string
  /** 話数。短編（URL に話数が無い）は `null` */
  episodeNo: number | null
  /** サブタイトル。短編は作品タイトル */
  subtitle: string
}

/**
 * 本文ページから作品の情報を取得する
 *
 * 連載の本文ページは `/{ncode}/{話数}/`、短編の本文ページは `/{ncode}/`。
 * 短編と作品トップ（目次）は URL では区別できないため、
 * 読み上げ対象のページかどうかは本文の有無で判定する。
 *
 * @returns 本文の無いページや要素が見つからない場合は `null`
 */
export function getNovelInfo(url: string, doc: Document): NovelInfo | null {
  const params = new URL(url).pathname.split("/").filter((v) => v !== "")
  const novelId = params[0]
  const episodeNo = params.length >= 2 ? Number(params[1]) : null

  // 作品情報（/novelview/infotop/...）など、作品・話数を表す URL でないページは対象外
  if (params.length === 0 || Number.isNaN(episodeNo)) return null

  if (!doc.querySelector(SELECTORS.body)) {
    // 話数付きの URL なのに本文が無いときは、サイトの構造が変わった可能性があるので警告する
    // （作品トップなど、本文が無いのが正常なページでは警告しない）
    if (episodeNo !== null) warnBodyNotFound()
    return null
  }

  const subtitle = doc.querySelector(SELECTORS.subtitle)
  if (!subtitle) {
    console.warn(
      `[NaReader] サブタイトルが見つかりません: ${SELECTORS.subtitle}`,
    )
    return null
  }

  return {
    novelId: novelId,
    episodeNo: episodeNo,
    subtitle:
      subtitle.textContent?.trim() ||
      (episodeNo === null ? novelId : `${novelId}_${episodeNo}`),
  }
}

/**
 * 本文（前書き・後書きを除く）の要素を取得する
 */
export function findBody(doc: Document): Element | null {
  const body = doc.querySelector(SELECTORS.body)
  if (!body) warnBodyNotFound()
  return body
}

function warnBodyNotFound() {
  console.warn(`[NaReader] 本文が見つかりません: ${SELECTORS.body}`)
}
