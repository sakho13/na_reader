// @ts-check
import { resolve } from "node:path"
import js from "@eslint/js"
import { defineConfig, globalIgnores } from "eslint/config"
import prettier from "eslint-config-prettier/flat"
import { createTypeScriptImportResolver } from "eslint-import-resolver-typescript"
import { importX } from "eslint-plugin-import-x"
import unusedImports from "eslint-plugin-unused-imports"
import globals from "globals"
import tseslint from "typescript-eslint"

export default defineConfig([
  // ビルド成果物・配布 zip と、Claude Code の作業用 worktree（.claude/worktrees/）は対象外
  // （node_modules/ は ESLint が既定で除外する）
  globalIgnores(["dist/", "*.zip", ".claude/"]),

  js.configs.recommended,
  // 型情報を使わない recommended。型の誤りは typecheck（tsc）で検出するので、
  // tsconfig との連携が要り lint も遅くなる type-checked 系は入れない
  tseslint.configs.recommended,
  importX.flatConfigs.recommended,
  importX.flatConfigs.typescript,

  {
    settings: {
      // tsconfig.json の paths（@/*）も解決できるように TypeScript 用のリゾルバを使う。
      // 実行時のカレントディレクトリによらず、この設定ファイルの隣の tsconfig.json を読む
      "import-x/resolver-next": [
        createTypeScriptImportResolver({
          project: resolve(import.meta.dirname, "tsconfig.json"),
        }),
      ],
    },
    plugins: {
      "unused-imports": unusedImports,
    },
    rules: {
      // TypeScript の型検査で同じ誤りを検出できるため無効にする（typescript-eslint の推奨）。
      // typescript-eslint のように default export と同名の named export を持つパッケージで誤検知もする
      "import-x/no-named-as-default-member": "off",
      "import-x/order": [
        "error",
        {
          alphabetize: {
            order: "asc",
          },
        },
      ],
      // 未使用の import は unused-imports で検出する（--fix で削除できる）。
      // 未使用の変数も二重に報告されないよう unused-imports 側のルールに寄せる
      "@typescript-eslint/no-unused-vars": "off",
      "unused-imports/no-unused-imports": "error",
      "unused-imports/no-unused-vars": [
        "error",
        {
          vars: "all",
          varsIgnorePattern: "^_",
          args: "after-used",
          argsIgnorePattern: "^_",
          // ESLint 9 以降は catch の引数も既定で検査されるため、使わないものは _e のように書く
          caughtErrorsIgnorePattern: "^_",
        },
      ],
    },
  },

  // 実行環境ごとのグローバル変数。
  // typescript-eslint が TypeScript のファイルの no-undef を無効にする（tsc が検査する）ため、
  // 主に JavaScript のファイルと、グローバル変数を参照するルールに効く
  {
    // Chrome 拡張機能としてブラウザで動くコード（chrome.* を使う）
    files: ["content_scripts/**", "popup/**", "base/**"],
    languageOptions: {
      globals: {
        ...globals.browser,
        ...globals.webextensions,
      },
    },
    rules: {
      // tsconfig.json は @types/node を全体に読み込むため、Node のグローバル変数を使っても tsc では検出できない
      "no-restricted-globals": [
        "error",
        ...[
          "process",
          "Buffer",
          "__dirname",
          "__filename",
          "require",
          "global",
        ].map((name) => ({
          name,
          message: `${name} は Node のグローバル変数のため、ブラウザで動くコード（content_scripts, popup, base）では使えません。`,
        })),
      ],
    },
  },
  {
    // Node で動くスクリプトと設定ファイル
    files: ["scripts/**", "*.config.{js,ts}"],
    languageOptions: {
      globals: globals.node,
    },
  },
  {
    // テストは jsdom 上で動き、fixture の読み込みに Node の API も使う。
    // chrome.* のフェイクも書くため webextensions も入れる
    files: ["tests/**"],
    languageOptions: {
      globals: {
        ...globals.browser,
        ...globals.node,
        ...globals.webextensions,
      },
    },
  },

  // Prettier と競合するルールを無効にする（他の設定を上書きするため最後に置く）
  prettier,
])
