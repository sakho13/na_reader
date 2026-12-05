import { vi } from "vitest"

type Items = { [key: string]: unknown }
type Changes = { [key: string]: chrome.storage.StorageChange }
type ChangedListener = (changes: Changes, areaName: string) => void

/**
 * chrome.storage を、メモリ上で読み書きする偽物に差し替える
 *
 * 実際の chrome.storage と同じく、local を書き換えると、値が変わったキーだけを onChanged に（newValue / oldValue で）通知する。
 * 後片付けは vi.unstubAllGlobals() で行う。
 *
 * @param initial chrome.storage.local に最初から保存されている値
 */
export function stubChromeStorage(initial: Items = {}) {
  const items: Items = { ...initial }
  const listeners = new Set<ChangedListener>()

  const notify = (changes: Changes, areaName = "local") => {
    if (Object.keys(changes).length === 0) return
    for (const listener of [...listeners]) listener(changes, areaName)
  }

  const get = vi.fn(async (keys: string[]) => {
    const result: Items = {}
    for (const key of keys) if (key in items) result[key] = items[key]
    return result
  })

  const set = vi.fn(async (values: Items) => {
    const changes: Changes = {}
    for (const [key, newValue] of Object.entries(values)) {
      if (key in items) {
        // 実際の chrome.storage と同じく、値が変わらないキーは通知しない
        if (JSON.stringify(items[key]) === JSON.stringify(newValue)) continue
        changes[key] = { oldValue: items[key], newValue }
      } else {
        changes[key] = { newValue }
      }
      items[key] = newValue
    }
    notify(changes)
  })

  const remove = vi.fn(async (keys: string | string[]) => {
    const changes: Changes = {}
    for (const key of typeof keys === "string" ? [keys] : keys) {
      if (!(key in items)) continue
      // 削除されたキーには newValue が無い
      changes[key] = { oldValue: items[key] }
      delete items[key]
    }
    notify(changes)
  })

  const onChanged = {
    addListener: vi.fn((listener: ChangedListener) => {
      listeners.add(listener)
    }),
    removeListener: vi.fn((listener: ChangedListener) => {
      listeners.delete(listener)
    }),
  }

  vi.stubGlobal("chrome", {
    storage: { local: { get, set, remove }, onChanged },
  })

  return {
    /** chrome.storage.local の今の中身 */
    items,
    get,
    set,
    remove,
    onChanged,
    /** 登録されているリスナーの数 */
    get listenerCount() {
      return listeners.size
    },
    /** local 以外（sync など）の変更を通知する */
    notify,
    /**
     * これ以降の get の応答を止めて、テストから好きな順番・値で返せるようにする
     *
     * @returns get が呼ばれた順に、その応答を返す関数を並べた配列
     */
    holdGets() {
      const responses: ((items: Items) => void)[] = []
      get.mockImplementation(
        () =>
          new Promise<Items>((resolve) => {
            responses.push(resolve)
          }),
      )
      return responses
    },
  }
}
