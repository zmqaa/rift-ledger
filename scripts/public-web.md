# 群友战绩预览

在项目根目录准备好 gh-pages 分支的年报文件，以下命令假设它保存在项目外的 ../annual.html。

```sh
cd app
npm ci
npm run build:web -- --base /preview/
python3 ../scripts/public_summary.py ../../annual.html dist/annual.json
```

将 dist 目录的内容托管在 /preview/，同一域名的根路径继续托管年度报告。公开版本只使用年报中的玩家展示字段。更新年报后重新生成 annual.json，确保个人报告链接与当期玩家一致。请勿把 snapshots 目录复制到网站。

桌面客户端继续使用原有开发和打包命令。普通开发预览可能包含本地离线样例，公开发布请使用 build:web。
