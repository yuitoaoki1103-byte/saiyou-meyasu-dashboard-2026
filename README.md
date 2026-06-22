# もりのまちクリニック 採用必要性ダッシュボード

React + TypeScript + Vite + Tailwind CSS + Rechartsで作成した、採用必要人数を一目で確認するWebアプリです。

必要定数と現状職員数を比較し、部門・職種・雇用区分・役職区分・診療科ごとの不足状況と採用優先度を可視化します。

Supabaseを設定すると、複数人での自動保存・自動更新・変更履歴に対応します。Supabase未設定の場合は、従来どおりブラウザのlocalStorageに保存されます。

## 主な機能

- ダッシュボード
- グラフ分析
- 全体一覧
- 不足職種一覧
- 採用優先リスト
- データ追加・編集・削除
- CSVインポート・エクスポート
- マスタ管理
- 自動保存
- 保存状態表示
- 最終更新者・最終更新日時表示
- Supabase連携時のリアルタイム更新
- 変更履歴
- localStorage保存
- 20件以上のサンプルデータ

## 自動保存と複数人編集

入力や編集を行うと、一定時間後に自動保存されます。

Supabase設定済みの場合:

- ブラウザを閉じてもSupabase上に保存されます。
- 他の担当者が保存した内容をリアルタイムで反映します。
- 最終更新者と最終更新日時を表示します。
- 変更履歴を保存します。
- 同時編集が重なった場合、画面上に確認メッセージを表示します。

Supabase未設定の場合:

- 同じブラウザ内ではlocalStorageに保存されます。
- 別端末・別担当者との共有保存はできません。
- 複数人利用を行う場合は、[Supabase設定手順](./SUPABASE_SETUP.md)を行ってください。

## マスタ管理

実務で追加・変更が発生しやすい項目を、画面上で管理できます。

- 事業所
- 部門
- 職種
- 診療科
- 雇用区分
- 役職区分

マスタ管理画面では、各項目の追加、名称編集、メモ編集、有効・無効の切り替え、削除ができます。

名称を変更した場合、その名称を使っている既存データにも自動反映されます。既存データで使用中のマスタは削除できません。使わなくなった項目は無効化してください。

## 採用優先度の判定

差引人数は次の式で自動計算します。

```txt
必要定数 - 現状職員数 = 差引人数
```

- プラス: 不足
- 0: 充足
- マイナス: 超過

採用優先度は次の条件で自動判定します。

- 最優先: 医師、院長、事務長、副事務長、部門責任者が不足、または不足3名以上
- 高: 不足2名、または正規職員不足
- 中: 不足1名
- 低: 充足または超過

## ローカル起動方法

最初にNode.jsをインストールしてください。推奨はLTS版です。

```bash
npm install
npm run dev
```

画面に表示されたURLをブラウザで開きます。通常は次のURLです。

```txt
http://localhost:5173
```

## 本番ビルドと確認

```bash
npm run build
npm run preview
```

Vercelでは `dist` フォルダが公開対象になります。

## GitHubアップロード手順

GitHubに新しいリポジトリを作成してから、ターミナルでこのフォルダを開いて実行します。

```bash
git init
git add .
git commit -m "Initial commit"
git branch -M main
git remote add origin https://github.com/ユーザー名/リポジトリ名.git
git push -u origin main
```

`ユーザー名` と `リポジトリ名` は、ご自身のGitHubに合わせて変更してください。

すでにGit管理されている場合は、次のように追加・保存・送信します。

```bash
git add .
git commit -m "Update recruitment dashboard"
git push
```

## Vercel公開手順

1. [Vercel](https://vercel.com/)にログインします。
2. `Add New...` から `Project` を選びます。
3. GitHub上のこのリポジトリを選びます。
4. 設定を次のようにします。

```txt
Framework Preset: Vite
Build Command: npm run build
Output Directory: dist
Install Command: npm install
```

5. 複数人同期を使う場合は、Environment Variablesに次を追加します。

```txt
VITE_SUPABASE_URL
VITE_SUPABASE_ANON_KEY
```

Supabaseを使わない場合は環境変数なしでも動きますが、保存は端末ごとのlocalStorageのみになります。

6. `Deploy` を押します。

公開後、Vercelが発行するURLからアプリを利用できます。

## 注意

職員情報や個人情報を扱う可能性がある場合は、Supabase Authを有効にし、ログインした担当者だけが読み書きできる状態で運用してください。詳しくは [Supabase設定手順](./SUPABASE_SETUP.md) を確認してください。
