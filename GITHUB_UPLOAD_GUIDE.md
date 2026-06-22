# GitHubアップロード手順

この手順は、GitやGitHubに慣れていない方向けです。

## まず確認すること

GitHubにアップロードするのは、アプリを作るための「元ファイル」です。

アップロードする主なファイル:

- `src` フォルダ
- `index.html`
- `package.json`
- `README.md`
- `tailwind.config.js`
- `postcss.config.js`
- `tsconfig.json`
- `tsconfig.app.json`
- `vercel.json`
- `.env.example`
- `SUPABASE_SETUP.md`
- `.gitignore`

アップロードしないもの:

- `node_modules`
- `dist`
- `outputs`
- `work`

これらは `.gitignore` で除外済みです。

## 方法1: GitHub Desktopを使う場合

初心者の方にはGitHub Desktopが分かりやすいです。

1. GitHub Desktopをインストールします。
2. `File` から `Add local repository...` を選びます。
3. このフォルダを選びます。
4. リポジトリではないと言われた場合は `create a repository` を選びます。
5. Repository nameに分かりやすい名前を入れます。

例:

```txt
morino-machi-clinic-recruitment-dashboard
```

6. `Create repository` を押します。
7. 左下のSummaryに保存内容を書きます。

例:

```txt
Initial commit
```

8. `Commit to main` を押します。
9. `Publish repository` を押します。
10. `Keep this code private` は、非公開にしたい場合だけチェックします。
11. `Publish repository` を押します。

これでGitHubへのアップロードは完了です。

## 方法2: コマンドでアップロードする場合

ターミナルでこのフォルダを開いて、順番に実行します。

```bash
git init
git add .
git commit -m "Initial commit"
git branch -M main
git remote add origin https://github.com/ユーザー名/リポジトリ名.git
git push -u origin main
```

`ユーザー名` と `リポジトリ名` は、自分のGitHubに合わせて変更してください。

## Vercelで公開する手順

1. Vercelにログインします。
2. `Add New...` から `Project` を選びます。
3. GitHubにアップロードしたリポジトリを選びます。
4. 設定が次の内容になっていることを確認します。

```txt
Framework Preset: Vite
Install Command: npm install
Build Command: npm run build
Output Directory: dist
```

5. 複数人で自動保存・自動更新を使う場合は、VercelのEnvironment Variablesに次を追加します。

```txt
VITE_SUPABASE_URL
VITE_SUPABASE_ANON_KEY
```

6. Supabase側のテーブル作成は `SUPABASE_SETUP.md` を見ながら行います。
7. `Deploy` を押します。

公開後、VercelがURLを発行します。

## よくある注意点

- `node_modules` はアップロードしません。
- `dist` はアップロードしません。Vercelが自動で作ります。
- Supabaseを使う場合は環境変数が必要です。
- Supabase未設定でも動きますが、保存はブラウザごとのlocalStorageのみです。
- 複数人で同じデータを共有する場合は、Supabase設定が必要です。
