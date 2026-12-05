/**
 * 読み上げの設定（Web Speech API の SpeechSynthesisUtterance に渡す値）
 */
export type VoiceOptions = {
  /** 音量 */
  volume: number
  /** 速度 */
  rate: number
  /** ピッチ */
  pitch: number
}

export type VoiceOptionName = keyof VoiceOptions

/** 設定の項目（保存や表示はこの順で行う） */
export const VOICE_OPTION_NAMES: readonly VoiceOptionName[] = [
  "volume",
  "rate",
  "pitch",
]

/**
 * chrome.storage.local に保存するときのキー
 *
 * 以前のバージョンで保存された設定を読めるよう、キーは変えない
 */
export const STORAGE_KEYS: Readonly<Record<VoiceOptionName, string>> = {
  volume: "VOLUME",
  rate: "RATE",
  pitch: "PITCH",
}

/** 保存されていないとき・保存されている値が不正なときに使う値 */
export const DEFAULT_VOICE_OPTIONS: Readonly<VoiceOptions> = {
  volume: 1,
  rate: 1,
  pitch: 1,
}

/** 受け付ける値の範囲（Web Speech API と同じ。両端を含む） */
export const VOICE_OPTION_RANGES: Readonly<
  Record<VoiceOptionName, { readonly min: number; readonly max: number }>
> = {
  volume: { min: 0, max: 1 },
  rate: { min: 0.1, max: 10 },
  pitch: { min: 0, max: 2 },
}

/** 旧ポップアップ（音量を 0〜10 で保存していた）の音量の最大値 */
const LEGACY_VOLUME_MAX = 10

const STORAGE_KEY_LIST = VOICE_OPTION_NAMES.map((name) => STORAGE_KEYS[name])

/**
 * 旧ポップアップ（0〜10）の音量を 0〜1 にする
 *
 * 1.1 / 10 = 0.11000000000000001 のような小数の誤差がポップアップに表示されないよう、小数 3 桁に丸める
 */
function fromLegacyVolume(raw: number): number {
  return Math.round((raw / LEGACY_VOLUME_MAX) * 1000) / 1000
}

/**
 * storage に保存されている値から設定の値を1つ作る
 *
 * - 保存されていない、数値でない（文字列・NaN・Infinity など）、範囲外のときは既定値にする
 * - 0 も範囲内であればそのまま使う
 * - 音量が 1 より大きく 10 以下のときは、旧ポップアップ（0〜10）で保存された値とみなして 1/10 にする（小数 3 桁に丸める）
 */
export function parseVoiceOption(name: VoiceOptionName, raw: unknown): number {
  if (typeof raw !== "number" || !Number.isFinite(raw)) {
    return DEFAULT_VOICE_OPTIONS[name]
  }

  const { min, max } = VOICE_OPTION_RANGES[name]
  const value =
    name === "volume" && raw > max && raw <= LEGACY_VOLUME_MAX
      ? fromLegacyVolume(raw)
      : raw
  if (value < min || value > max) return DEFAULT_VOICE_OPTIONS[name]

  return value
}

/**
 * storage から読んだ値（キーは VOLUME / RATE / PITCH）から設定を作る
 */
export function parseVoiceOptions(raw: {
  [key: string]: unknown
}): VoiceOptions {
  return {
    volume: parseVoiceOption("volume", raw[STORAGE_KEYS.volume]),
    rate: parseVoiceOption("rate", raw[STORAGE_KEYS.rate]),
    pitch: parseVoiceOption("pitch", raw[STORAGE_KEYS.pitch]),
  }
}

/**
 * chrome.storage.local から設定を1回だけ読み込む
 *
 * storage を読めなかったときは reject する。
 * 読み込んだ後の変更も受け取りたいときは、取りこぼしや古い値での上書きが起きないよう watchVoiceOptions() を使う。
 */
export async function loadVoiceOptions(): Promise<VoiceOptions> {
  const raw = await chrome.storage.local.get(STORAGE_KEY_LIST)
  return parseVoiceOptions(raw)
}

export type VoiceOptionsWatcher = {
  /**
   * 最初の設定を `listener` に渡し終えたら resolve する。reject はしない
   *
   * 最初の設定を渡す前に読み込みに失敗したとき・解除したときも（`listener` を呼ばずに）resolve する。
   * 再生を始める前に await すれば、最初の行から保存済みの設定で読み上げられる。
   */
  ready: Promise<void>
  /** 購読を解除する。解除した後は、読み込みの途中だった分も含めて `listener` を呼ばない */
  unsubscribe: () => void
}

/**
 * 設定を読み込み、その後の変更も受け取る
 *
 * 初回の読み込みの結果も、変更後に読み直した結果も、同じ `listener` に渡す。
 * 呼び出し側は loadVoiceOptions() などで読んだ結果を自分で代入しないこと
 * （`listener` で受けた新しい値を古い値で上書きしてしまうため）。
 *
 * - onChanged を登録してから初回の読み込みを行うので、読み込みの途中に保存された変更も取りこぼさない
 * - chrome.storage.local の VOLUME / RATE / PITCH のどれかが変わる（削除を含む）たびに storage を読み直し、
 *   すべての項目をそろえた設定を渡す（一部のキーだけが変わった・削除された場合も、ほかの項目を含めて渡すため）
 * - 読み込みには連番を振り、最後に始めた読み込みの結果だけを渡す。それより前の読み込みの結果は、
 *   後から届いても捨てる（古い値で上書きしない）
 * - 最後に始めた読み込みが失敗したときは console.warn を出し、`listener` は呼ばない
 *   （呼び出し側は直前の値、まだ受けていなければ既定値を使い続ける）
 * - 拡張機能の再読み込みで chrome.* が使えなくなったページなどでも、例外は外に出さない
 *   （購読できなければ警告を出し、初回の読み込みも失敗として扱う）
 *
 * @example
 * const watcher = watchVoiceOptions((options) => {
 *   this.options = options
 * })
 * await watcher.ready // 最初の設定が届くまで待ってから再生する
 */
export function watchVoiceOptions(
  listener: (options: VoiceOptions) => void,
): VoiceOptionsWatcher {
  let watching = true
  /** 最後に始めた読み込みの番号 */
  let latest = 0
  let resolveReady: () => void = () => {}
  const ready = new Promise<void>((resolve) => {
    resolveReady = resolve
  })

  const read = () => {
    const id = ++latest
    const isLatest = () => watching && id === latest

    loadVoiceOptions().then(
      (options) => {
        if (!isLatest()) return
        try {
          listener(options)
        } finally {
          resolveReady()
        }
      },
      (error: unknown) => {
        if (!isLatest()) return
        console.warn("[NaReader] 読み上げ設定を読み込めませんでした", error)
        resolveReady()
      },
    )
  }

  const onChanged = (
    changes: { [key: string]: chrome.storage.StorageChange },
    areaName: string,
  ) => {
    if (areaName !== "local") return
    if (!STORAGE_KEY_LIST.some((key) => key in changes)) return
    read()
  }

  try {
    chrome.storage.onChanged.addListener(onChanged)
  } catch (error) {
    console.warn("[NaReader] 読み上げ設定の変更を受け取れません", error)
  }
  // chrome.storage を使えないときは、読み込みの失敗として warn して ready を resolve する
  read()

  return {
    ready,
    unsubscribe: () => {
      watching = false
      try {
        chrome.storage.onChanged.removeListener(onChanged)
      } catch {
        // chrome.* が使えなくなった後は、変更が届くことも無いので外せなくてよい
      }
      resolveReady()
    },
  }
}

/**
 * 設定を chrome.storage.local に保存する
 *
 * すべての項目を保存するので、旧ポップアップ（0〜10）で保存された音量もここで 0〜1 に置き換わる。
 * 値は範囲内であること（範囲外の値は読み込むときに既定値になる）。
 */
export async function saveVoiceOptions(options: VoiceOptions): Promise<void> {
  await chrome.storage.local.set({
    [STORAGE_KEYS.volume]: options.volume,
    [STORAGE_KEYS.rate]: options.rate,
    [STORAGE_KEYS.pitch]: options.pitch,
  })
}
