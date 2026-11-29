# リリース手順

1. develop でタグを打って push する

   ```sh
   git switch develop && git pull
   git tag v1.0.2
   git push origin v1.0.2
   ```

2. Actions の Release ワークフローが次を行う
   - typecheck と test
   - タグのバージョン（`v1.0.2` → `1.0.2`）を `manifest.json` に書き込んで `na_reader.zip` を作る（リポジトリの `manifest.json` は書き換えない）
   - Draft の GitHub Release を作り、zip を添付する
   - develop → main の PR を作る（すでに開いていれば、Draft Release のリンクをコメントする）
3. Draft Release から `na_reader.zip` をダウンロードし、Chrome ウェブストアのデベロッパーダッシュボードで「新しいパッケージをアップロード」→ 審査に提出する
4. PR をマージし、Draft Release を公開する

タグのバージョンはストアに出ている版より大きくすること（同じか小さいとダッシュボードで弾かれる）。

## 試しにビルドだけしたいとき

Actions > Release > Run workflow で、バージョンを指定して実行する。zip は実行結果の Artifact に置かれ、Release も PR も作られない。

## 初回の準備

Settings > Actions > General > Workflow permissions で「Allow GitHub Actions to create and approve pull requests」を有効にする（無効だと PR の作成で失敗する）。
