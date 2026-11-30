import {
  DEFAULT_VOICE_OPTIONS,
  VOICE_OPTION_NAMES,
  VOICE_OPTION_RANGES,
  type VoiceOptionName,
  type VoiceOptions,
  loadVoiceOptions,
  saveVoiceOptions,
} from "../base/voice_options"

/** 設定の項目ごとの入力欄の id */
const INPUT_IDS: Readonly<Record<VoiceOptionName, string>> = {
  volume: "settings_volume",
  rate: "settings_rate",
  pitch: "settings_pitch",
}

type Inputs = Record<VoiceOptionName, HTMLInputElement>

function findInputs(doc: Document): Inputs | null {
  const inputs: Partial<Inputs> = {}
  for (const name of VOICE_OPTION_NAMES) {
    const input = doc.querySelector<HTMLInputElement>(`#${INPUT_IDS[name]}`)
    if (!input) return null
    inputs[name] = input
  }
  return inputs as Inputs
}

function showOptions(inputs: Inputs, options: VoiceOptions) {
  for (const name of VOICE_OPTION_NAMES) {
    inputs[name].value = String(options[name])
  }
}

/**
 * 入力欄の値を読む
 *
 * - 数値でない（空欄を含む）ときは `fallback`（保存済みの値）に戻す
 * - 範囲外のときは範囲内に丸める
 */
function readOption(
  input: HTMLInputElement,
  name: VoiceOptionName,
  fallback: number,
): number {
  // type="number" の入力欄は、数値として読めない入力を空文字にする。
  // Number("") は 0 になるため、空欄は先に除く
  if (input.value.trim() === "") return fallback
  const value = Number(input.value)
  if (!Number.isFinite(value)) return fallback

  const { min, max } = VOICE_OPTION_RANGES[name]
  return Math.min(Math.max(value, min), max)
}

function readOptions(inputs: Inputs, fallback: VoiceOptions): VoiceOptions {
  return {
    volume: readOption(inputs.volume, "volume", fallback.volume),
    rate: readOption(inputs.rate, "rate", fallback.rate),
    pitch: readOption(inputs.pitch, "pitch", fallback.pitch),
  }
}

/**
 * ポップアップの設定フォームを初期化する
 *
 * 保存されている設定を読み込んで表示し、更新ボタン（または Enter）で入力した設定を保存する。
 * 更新ボタンは、読み込みが終わるまで押せない（読み込み前の空欄で保存し直さないため）。
 *
 * @returns 読み込みと表示が終わったら resolve する
 */
export async function init(doc: Document): Promise<void> {
  const form = doc.querySelector<HTMLFormElement>("#settings")
  const updateButton = doc.querySelector<HTMLButtonElement>("#update_btn")
  const inputs = findInputs(doc)
  if (!form || !updateButton || !inputs) return

  let saved: VoiceOptions = { ...DEFAULT_VOICE_OPTIONS }

  form.addEventListener("submit", (e) => {
    e.preventDefault()

    const options = readOptions(inputs, saved)
    // 丸めた値・戻した値を表示して、実際に保存する値がわかるようにする
    showOptions(inputs, options)
    saved = options
    void saveVoiceOptions(options)
  })

  saved = await loadVoiceOptions()
  showOptions(inputs, saved)
  updateButton.disabled = false
}
