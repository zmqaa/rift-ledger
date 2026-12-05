# League of Legends Match History

面向《英雄联盟》国服的 Windows 战绩查询工具，由 AI 实现。

这是一个供个人娱乐和学习的非官方项目。在线查询会与已登录的国服客户端交互。目前无法确认使用本工具是否会触发账号限制或封禁，也无法保证账号安全。使用在线功能前，请自行了解并遵守适用的游戏规则。如果只想体验界面和统计功能，可以导入已有的 JSON 快照离线查看。

- 查询自己的战绩，也可通过 Riot ID 查询其他玩家的战绩，查看单局详情和计分板。
- 按日期筛选对局，查看对局趋势、胜率、KDA 和英雄使用情况。
- 分析已读取对局中的队友和对手，查看交手场次及胜负表现。
- 保存、导入和导出 JSON 战绩快照，支持离线查看。

## Windows 便携版

将 ZIP 全部解压到可写目录，双击 `rift-ledger.exe` 即可打开。便携版为 Windows x64 构建，使用系统的 Microsoft Edge WebView2 运行时。电脑缺少运行时，可从微软下载安装。[WebView2 下载页面](https://developer.microsoft.com/zh-cn/microsoft-edge/webview2/#download-section)

在线查询需要启动并登录国服客户端。也可以在首页点击「导入快照」，离线查看已有的 JSON 快照。玩家快照和首页索引保存在程序旁的 `snapshots/players`，手动导出的 JSON 保存在 `snapshots/exports`。

桌面版每次查询或导入快照时，会将同一区服、同一玩家的对局按对局 ID 去重并累积保存。查询场次决定本次向客户端请求的范围，快照可保留更多已获取的对局。已有的 JSON 导出文件也可以导入，用于补齐其中保存的旧对局。

登录国服客户端后，可以在「近期快照」点击玩家旁的「更新」，读取该玩家最近 200 场并合并。若本次返回的对局与旧快照完全没有重叠，页面会提示两个批次之间可能有缺口。

首次启动新版时，应用会把旧版的 `snapshots/recent.json` 迁移为按玩家存储的快照，并保留原文件。迁移后的快照以 `snapshots/players/index.json` 为准。备份整个档案时，请复制完整的 `snapshots/players` 目录。

准备好下节的开发环境后，从项目根目录运行以下命令重新打包。ZIP 会生成在 `release` 目录中。

```powershell
cd app
npm ci
powershell -NoProfile -ExecutionPolicy RemoteSigned -File .\package-windows.ps1
```

## 本地运行

在 Windows 上准备 Node.js、Rust 和 Tauri 所需的系统依赖，从项目根目录运行以下命令。在线查询需要启动并登录国服客户端。已有 JSON 快照可在应用中离线导入。

```powershell
cd app
npm ci
npm run tauri dev
```

## 代码结构与统计口径

- `app/src-tauri/src/sources/local.rs` 和 `sources/local/sgp.rs` 将 LCU、SGP 响应转换成同一套战绩结构。`snapshots.rs` 负责索引、迁移和读写，`snapshots/merge.rs` 负责按对局 ID 合并和保留已有字段。
- `app/src/domain` 放多个页面共用的模式、日期、记分板和统计规则。`features/group` 负责开黑视图，`features/statistics` 负责个人统计视图，通用日期选择器在 `components/calendar`。
- 海克斯大乱斗优先用原始队列号确认。缺少队列号的旧档仍可通过强化符文识别。计算胜率和 KDA 时按对局 ID 去重并排除重开。历史列表保留重开。开黑的每分钟指标优先使用秒级时长，有缺值时沿用旧档的分钟数。
- 队内伤害占比各页采用相同的记分板有效性判断。个人页的场均占比先逐场算比例再取平均，开黑页的累计占比用个人总伤害除以对应队伍总伤害。
- 桌面版和浏览器预览对已知区服按「区服、玩家编号」合并。新增字段允许缺失，真实的 `0` 是有效值。修改跨页面统计时优先复用 `app/src/domain` 中的规则，并用旧格式与增强格式各检查一遍。

## 实际开发参考

- [sunerpy/winer](https://github.com/sunerpy/winer)（MIT）。参考了 Windows 客户端发现、LCU 账号与战绩查询、国服 SGP 区服映射、战绩分页和响应结构。用于 LCU TLS 校验的 Riot 证书与核对过的 winer 归档中的证书逐字节一致，证书最初的取得渠道未能确认。
- 运行与构建依赖见 [前端清单](app/package.json) 和 [Rust 清单](app/src-tauri/Cargo.toml)。早期设计参考了 [shadcn/ui](https://ui.shadcn.com/) 的组件思路，现有记录未能确认具体组件的复制来源。

## 官方资料和社区记录

以下链接是整理项目来源时核对的资料。

- [Riot League Client API](https://developer.riotgames.com/docs/lol#league-client-api) 是 LCU 的官方说明。[lcu-schema](https://www.mingweisamuel.com/lcu-schema/) 保存了由历史版本客户端导出的 Swagger 和 OpenAPI 定义。
- [ShawnRZ/show-me 的战绩查询记录](https://github.com/ShawnRZ/show-me/blob/master/doc/%E6%88%98%E7%BB%A9%E6%9F%A5%E8%AF%A2.md) 记录了可对照的国服 SGP 历史列表接口、分页参数和响应样例。[League Akari 发布说明](https://github.com/LeagueAkari/LeagueAkari-Config/blob/main/releases/v1.4.0/en.md) 也记录了其使用 LCU 和 SGP 查询战绩。尚未找到这条国服 SGP 接口的官方开发者规范。
- [Riot Developer Portal API 目录](https://developer.riotgames.com/apis/) 提供账户和战绩的公开 API 规范。按代码中的来源注释，英雄头像和装备图集使用 Riot [Data Dragon](https://developer.riotgames.com/docs/lol#data-dragon) 16.23.1，已移除的装备 3097 补自 16.16.1。仓库随附界面使用的图片。需要重新取得原始素材时，可从官方页面下载对应版本，英雄方形头像位于 `img/champion/`，装备单图位于 `img/item/`。应用的装备界面使用图集及其坐标表，单张原图需要按坐标表重新排布才能替换图集。这些来源根据代码注释记录，现有图片尚未逐个与官方包比对。

## 许可证

本项目有权授权的源码采用 [MIT 许可证](LICENSE)。第三方代码、游戏素材和数据适用各自的许可或使用条款。

## 第三方许可

winer 的 MIT 许可原文保留如下。第三方库、游戏素材以及平台服务分别适用各自的许可或政策。参见 [Riot 开发者政策](https://developer.riotgames.com/policies/general)。

League of Legends Match History isn't endorsed by Riot Games and doesn't reflect the views or opinions of Riot Games or anyone officially involved in producing or managing Riot Games properties. Riot Games, and all associated properties are trademarks or registered trademarks of Riot Games, Inc.


```
MIT License

Copyright (c) 2026 winer contributors

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```
