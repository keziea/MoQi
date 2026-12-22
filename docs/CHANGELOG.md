# 变更日志

> 格式：`日期 · 类型 · 改了什么 · 牵连了谁`
> 类型：`新增` / `修改` / `修复` / `重构` / `文档` / `BREAKING`

---

## 2026-12-22 · v0.13.1 修好「放大 / 缩小窗口就跳页」（修复 / 文档）

### 修复 · 窗口重排锚点定相（PagedView 等）

- 根因：窗口最大化后 `ResizeObserver` → 130ms 防抖 → `resetForLayout()` 按旧锚点 `pageForAnchor` 落到「含锚点的新页」，`reportNow` 又把新页页顶（比原锚点更靠前）写回 `anchorRef` 并落盘 progress —— 锚点逐次向前漂移；且旧锚点在新列网格里落在新页中部，看到的并非「上次读到的那一行」。
- `src/components/reader/PagedView.tsx`：`PendingTarget` 加 `phase?: boolean`；新增 `PhaseBreak { seg, blockId, offset }` 状态 + `phaseRef`；`onActiveMounted` 对 `pending.phase` 的落点比较 `findTopAnchorPaged(flow, p, w)` 与目标锚点，不一致则 setPhase + epoch+1 走第二趟；页顶是章标题且锚点紧随其后（新书 / 章首）不拆页；`initialize`（续读块目标）与 `resetForLayout`（仅锚点在当前段时）都带 `phase: true` 并先清旧 phase；`reportNow` / `onScroll` 在 clip 实际几何与 `widthRef`/`heightRef` 不符时直接跳过（重排中途不写坏锚点）；`persistCounts` 下定相中的段页数槽位写 0（不污染规范缓存）；`jumpToSegment` 换段时清 phase、旧段页数置 0 并 `persistCounts()`；活动段 `<SegmentContent phase={phase}>`，离屏测量层不传。
- `src/components/reader/SegmentContent.tsx`：`phase` prop → 章标题 `data-phase-break="1"`、段落 `breakAt={phase.offset}`。
- `src/components/reader/Paragraph.tsx`：新增 `breakAt?: number`；`0 < breakAt < totalText` 时在对应 segment 处切两段并插 `<span class="phase-break" aria-hidden />`；`breakAt === 0` 时图片 figure / Tag 加 `data-phase-break="1"`。
- `src/styles/reader.css`：新增 `.reader-page-flow .phase-break { display:block; height:0; margin:0; padding:0; overflow:hidden; break-before: column }` 与 `.reader-page-flow [data-phase-break="1"] { break-before: column }`。
- `docs/05-阅读引擎与定位.md`：§2.3 重排把「锚点定相」写成规则（临时列断、只作用于当前段、定相页数槽写 0、重排中不汇报不响应滚动、打开续读同样定相、新书章首不拆页）；§3.2 第 3 步补续读定相说明。
- 牵连：`docs/releases/v0.13.1.md`、README（最新改动 v0.13.1 与下载区链接）、AGENTS 状态表、`package.json` / `package-lock.json` 0.13.1；本机 `E:\MoQiReader\Program` 覆盖为 v0.13.1（`Data` 未动）。
- 离线翻译包分片按新版本重新生成 `tr-0.13.1-*.gzpart`（14 片，650.8 MiB），`shared/translatePack.ts` 的 `version` / `baseUrl` 指向 `v0.13.1`，重打 Setup（93,280,416 B）与 portable（87,104,664 B）。
- 发布：Gitee `--clean-old --keep-old=0` 清理 v0.13.0 的 16 个附件（约 822.8MB），发行版 **#1496273** 上传 16 附件 822.8 MiB；GitHub Release **#492915372** 上传同样 16 附件全部 `uploaded`；Gitee `main` 与 tag `v0.13.1` 指向 `e29c258`，GitHub `main` 与 tag `v0.13.1` 同步推送；API 核对 16/16 齐全、字节数与清单一致、Gitee 下载链接 HEAD 200。
- 验证：合成书 `repro-maximize.js`（986×557 ↔ 1536×688，锚点 `c0#7@98` 恒定）；真实《斗破》数据副本 `repro-real.js`（1306×673 ↔ 1536×688，页顶 `c3#10` 恒定，重开一致）；`verify-reading-pos.js` 44 项、`verify-reader-details.js` 16 项、`npm test`、`check:version -- --assets` 全过。

---

## 2026-12-19 · v0.13.0 覆盖安装（自动识别旧版位置）+ 双仓库发布（新增 / 修改）

### 新增 · 安装器覆盖安装

- `build/installer.nsh` 安装页新增旧版识别：`MoqiDetectOldInstall` 依次读自有指针 `HKCU\Software\MoQi\Install`、electron-builder 安装记录 `HKCU/HKLM\Software\<AppGUID>\InstallLocation` 与卸载项 `DisplayVersion`；`MoqiRootFromLocation` 把 `<根>\Program` 还原为 `<根>`；`MoqiOldInstallValid` 确认目录里确实有 `Program\墨栖.exe` 或 `墨栖.exe`。
- 检测到旧版时：标题改为「覆盖安装墨栖」，顶部说明显示版本号与原位置，安装位置输入框预填原 `MoQiReader` 根目录，目录框下方提示「将覆盖安装：Program 更新为新版，Data 原样保留。」。
- 用户把位置改到别处时弹出确认框，说明新位置不会读取旧书和笔记、旧数据仍留在原位置 `Data`，选「否」可回改；点「是」才继续全新安装。
- 新增 `!macro customInstall`：安装完成后把根目录、程序目录、版本号写入 `HKCU\Software\MoQi\Install`；卸载器 `customUnInstall` 清掉该键（旧版卸载器在覆盖安装的 `--updated` 模式下仍保留 `Data`）。
- `scripts/gen-names.js` 用 UUID v5(`appId`, electron-builder 命名空间) 算出与 electron-builder 一致的 App GUID（`ad56980e-f1cf-5b28-88a0-67add999321c`），写入 `build/folder-names.nsh` 的 `MOQI_EB_INSTALL_KEY` / `MOQI_EB_UNINSTALL_KEY` / `MOQI_OWN_REG_KEY`（`/ifndef`，测试可覆盖）。
- `scripts/test-installer-paths.js` / `.nsi`：扩到 **27 项**（新增 13 项覆盖安装识别与根目录推导，使用独立测试注册表键 `Software\MoQiTest\*`，不碰真实记录）。

### 修改 · 发布与版本

- 版本 0.13.0；离线翻译包分片按新版本重新生成 `tr-0.13.0-*.gzpart`（14 片，650.8 MiB），`shared/translatePack.ts` 的 `baseUrl`/`version` 指向 `v0.13.0`；从 v0.12.0 覆盖安装的用户 `Data/translate-model` 保留，无需重下。
- `scripts/publish-github.js` 扩展为同时上传 14 个离线翻译包分片（读取 `release/translate-pack/manifest.json`）。
- Gitee 发行版 v0.13.0 上传 16 个附件并按 `--clean-old --keep-old=0` 清理 v0.12.0 的 16 个旧附件；GitHub 合并旧镜像历史后推送 main + tag 并创建 v0.13.0 Release（16 个附件）。
- README / AGENTS / docs 10 / docs 12 / 发布说明 / 下载按钮图 / 截图同步到 v0.13.0。

---

## 2026-12-19 · v0.12.0 离线整句翻译 + 词典 v3（新增 / 修改 / 修复）

### 新增 · 离线多语种翻译（NLLB-200，202 语言）

- 新增 `electron/translate.ts`：主进程用 `@huggingface/transformers` + `onnxruntime-node` 跑 NLLB-200 distilled 600M（ONNX int8），`allowRemoteModels=false` 纯本地；模型定位顺序：`MOQI_TRANSLATE_MODEL` 环境变量 → 内置 `translate-model/` → `Data/translate-model`；翻译队列串行 + 内存缓存（重复 0ms）；长文按句切块（≤420 字符）译完按段拼回；`Ctrl+Enter` 可触发。
- 新增 `src/components/reader/TranslatePanel.tsx` + `xl-*` 样式：原文自动识别语种（`src/lib/langDetect.ts`：franc + 文字系统兜底，可手动改）、202 种目标语言（`shared/translateLangs.ts`，默认简体中文）、源/目标对调（`xl-arrow`）、字数统计、复制译文、结果标注「英语 → 中文（简体）· 5.8 秒」、未装模型时的安装引导与下载进度。
- 三个入口：阅读页顶栏「翻译」、段落操作坞「翻译」（带入整段原文）、划词工具条「翻译」（带入选中文字）；改 `Reader.tsx`、`ParaDock.tsx`、`SelectionToolbar.tsx`、`TopBar.tsx`、`Icon.tsx`、`electron/ipc/index.ts`、`electron/preload.ts`、`src/lib/ipc.ts`。
- 译文润色 `polishCjkPunctuation`：中文译文里的半角 `, . ; : ? !` 统一成全角（保护 `3.14`、`1,000`、`10:30`、`U.S.A` 等数字与缩写）、成对半角括号包中文时换全角、全角标点前不留空格。
- **离线翻译包分发**（因 Gitee 单附件 100MB / 仓库 1GB 上限，850MB 模型不进安装包）：`scripts/build-translate-pack.js` 把模型 8 个文件 gzip 后切成 14 个 ≤92MB 的 `.gzpart`（合计 650.8MB）并生成 `shared/translatePack.ts` 清单（路径/分片/偏移/字节数/SHA-256）；`electron/translate.ts` 的 `downloadPack` 依次下载分片 → 拼 `.gz` → gunzip → SHA-256 校验 → 写入 `Data/translate-model`，带进度/取消/失败提示；`electron/main.ts` 首次启动且在线时（3.5 秒后）自动调用 `autoInstallOfflinePack()` 后台装好。

### 修改 · 词典 v3（80,806 词 + 拆字 + 读音补齐）

- `scripts/build-dict.js`：词条 54,410 → **80,806**（《现代汉语词典》全量 54,402 + **成语 26,404**，成语带拼音·释义）；修复《现代汉语词典》两种漏读音写法——全角括号拼音 `（fēn•fù）` 与带大写声调字母 `Àoyùnhuì`（`parseXdhYcd`）；`words` 无拼音兜底用逐字最常用读音拼出；汉字读音 44,368 → **45,594**；`src/assets/dict/dict.json` 约 22.2MB（v2）。
- 新增 `src/lib/ids.ts`：IDS 表意文字描述序列解析（⿰⿱⿲⿳⿴⿵⿶⿷⿸⿹⿺⿻ 与三叠字），字词卡显示「拆字：上下结构 龍 + 龖」，部件可点查；`DictChar` 增 `ids`/`pinyinNote` 等字段。
- `src/components/reader/DictCard.tsx` + `src/styles/reader.css`：新增拆字区（结构名 + 可点部件）、词语/成语读音与释义排版、缺普通话读音时的「按部件参考读音」；`scripts/verify-dict-upgrade.js` 扩到 35 项（新增 U8 拆字系列、成语/无拼音词条校验）。

### 修改 · 打包、发布与瘦身

- `electron-builder.yml`：不再内置 `translate-model`；`files` 排除 onnxruntime 非 win32-x64 平台（约 150MB）、`onnxruntime-web`（约 90MB）、`DirectML.dll`（18MB）、transformers 浏览器构建与 wasm、`src/`、`types/`。
- `scripts/after-pack.js`：打包后移除 `sharp` / `@img`（约 19MB）并写入空壳（transformers 顶层 `require('sharp')` 成功，翻译不调用）。
- 安装版 **93,279,042 字节（约 89.0MB）**、绿色版约 83MB；`scripts/publish-gitee.js` 支持上传 `release/translate-pack/` 全部分片（curl 限速兜底 + 上传后校验附件在列 + 单附件 100MB 前置检查），`--clean-old --keep-old=0` 可清理全部旧版本附件。

### 新增 · 验证脚本

- `scripts/verify-translate-ui.js`（21 项：状态 / 8 语种 IPC 翻译 / 缓存 / 自动识别 / 面板端到端 / 全角标点 / 复制）、`scripts/verify-translate.js`（直接加载模型对比多语种）、`scripts/verify-packaged-translate.js`（验证解包产物运行库齐全并真实译出英/日/法）、`scripts/build-translate-pack.js`（分片 + 清单 + 校验）。

---

## 2026-12-19 · v0.11.0 全字库离线词典与字词卡深度升级（新增 / 修复）

### 新增 · 全字库词典 v2

- 重写 `scripts/build-dict.js`（输出 v2，`src/assets/dict/dict.json` 16.2MB / gzip 6.36MB）：合并 chinese-xinhua、XDHYCD7th、jieba 词频、Unicode Unihan.zip、samsonhoi/kangxi-dictionary（MIT）与 214 康熙部首表。
- 覆盖：汉字 **103,000**（旧 14,809，+88,191；基本区 + 扩展 A–J + 兼容表意文字）、词语 **54,410**（旧 25,000，+29,410）；读音 44,368、部首 102,933、笔画 103,000、现代释义 14,810、康熙释义 35,491、英文释义 23,310、关联字形 15,078、多语言读音/反切 63,083。
- 新脚本 `scripts/fetch-dict-sources.js`（构建前下载数据源到临时目录 `moqi-dict-sources/`）；`src/assets/dict/README.md` 记录来源、许可、结构与「不做整句离线翻译」的说明。
- `src/lib/dict.ts`：支持 v2 元组（读音/部首/笔画/结构/现代释义/英文/关联字形/其他读音/康熙）；`DictChar` 新增 `en`、`variants`、`misc`、`kangxi`、`codepoint`、`skeleton`；词表扩展到 2–5 字、索引 160；数据外汉字生成 Unicode 骨架兜底，不返回「暂未收录」错误。
- `src/lib/textHit.ts`：扩展区汉字（UTF-16 代理对）点击命中修复——候选下标改为 base + [0,-1,-2,+1,+2]，避免光标落在低代理项/字后时跳过当前字误命中后一个字。
- `src/components/reader/DictCard.tsx`：新增 扩展区/生僻字 徽标、Unicode 码位；缺现代释义时展示《康熙字典》/ Unihan 英文释义 / 明确兜底说明；新增「其他读音」标签组与可点击「关联字形」；组词/逐字沿用。
- `src/styles/reader.css` + `src/styles/index.css`：字体栈补 `SimSun-ExtB`、`MingLiU-ExtB`、`Noto Serif/Sans CJK SC`；新增 `.dict-classic`、`.dict-en`、`.dict-misc-grid`、`.dict-variants`、`.dict-empty--rare`、`.dict-badge--soft`、`.dict-meta-code` 样式。
- 新增 `scripts/verify-dict-upgrade.js`：数据 20 项 + UI/词语 15 项，覆盖 103,000 字 / 54,410 词、9 个代表生僻字、龘/㐀/𠮷/𪚥/䶮/𬭚/𰻞 逐字查、关联字形跳转、新增词「鲸鱼」查词；首次查字实测约 0.47s。

### 说明 · 离线多语种翻译

- 未内置整句离线翻译：可用模型 300MB–2GB 级，超出 100MB 安装包/纯本地轻量约束；字典内已含 Unihan 英文释义与粤/日/韩/越读音，详细取舍见 `src/assets/dict/README.md`。

### 发布

- 版本 0.11.0；`release/Moqi-0.11.0-Setup.exe`（82.1MB）与 `Moqi-0.11.0-portable.7z`（77.1MB）；`electron-builder.yml` 维持 8 个常用语言包（裁 47 个）。
- Gitee：`main` 推到 `1aa75cd`，tag `v0.11.0`；发行版 #1479523 上传两个安装包；按 `--clean-old --keep-old=2` 删除 v0.9.1 旧安装包附件（释放 146.4MB），保留 v0.10.1 / v0.10.0。README 顶部按钮图重绘为 v0.11.0（约 82 / 77MB），下载区与源码包链接升级，截图重拍（关于面板 0.11.0、新增 `10-dict-rare.png`）。

---

## 2026-12-19 · v0.10.1 标记交互修好、细节补全（修复 / 优化）

### 修复 · 段落标记（核心）

- **单击段落改为只打开操作坞**：不再自动写入 mark；操作坞未标记时显示「本段 / 读到这」，已标记时显示「已标记 / 取消标记」。解决 v0.10.0「操作坞永远显示取消标记、取消后重点又被标记、无法重新标记」。
- **操作坞标记 / 取消不再关坞**：点「读到这」设置标记并保持操作坞打开（标题变「已标记」、按钮变「取消标记」、边框变暖）；点「取消标记」清除 mark 与高亮并保持打开（回到「本段 / 读到这」），可立即重新标记。两动作都不改阅读位置。
- **不抢已有标记**：点另一段只换操作坞；在该段点「读到这」才移动唯一标记；再点已标记段保留标记并显示「取消标记」。
- **Ctrl+B 修复**：页首为章标题（`cN#title`）时回退到本章第一段正文，不再空操作；操作坞打开时只作用于坞内段落；弹层/面板/输入中不触发；切换后操作坞同步更新。
- **「回到那里」逻辑**：分页底栏文案改为「标记在《章节》· 回到那里」；滚动模式标记段在屏幕内时不显示 ResumeChip，滚出屏幕才出现，跳回后自动收起。
- `scripts/verify-reading-pos.js` 重写为 44 项：A 标记/取消/重标/不抢标记/重开/翻页/回到标记 25 项、B 跨页长段落 offset 4 项、C Ctrl+B 6 项、D 滚动模式 7 项。

### 修复 · 相关细节

- **操作坞遮挡**：`ParaDock` 右侧定位让开滚动模式标记底色外扩的 18px（`MARK_SPREAD=18`，右缘 +30px、左侧对称、回退阈值 96px）；高度 228px；新增 ResizeObserver 跟随字号/重排重新定位。960×640 实测操作坞 x=793、标记右缘 781，无重叠、无横向溢出。
- **弹层键盘穿透**：`Reader` 的 `onKey` 在所有弹层打开时早退：`Ctrl+B` / 翻页 / 空格不穿透；`Esc` 依次关闭灯箱 / 选句记笔记 / 笔记编辑器 / 读完庆祝，不再落到 `onBack()` 退出阅读页。灯箱支持 Esc。
- **操作坞生命周期**：切换分页/滚动模式或换书时自动 `closeDock()`；点击段落时递增 `lookupSeq` 使旧查字请求失效。
- **文案同步**：首次引导改为「单击段落可查字、写笔记，点「读到这」标记」（key `moqi:hinted-v2`，若已有坞/标记则让路）；设置开关改为「点击段落打开操作坞」并更新描述。
- 新增 `scripts/verify-reader-details.js`（16 项）：弹层打开时方向键不翻页、Esc 不误退阅读页、滚动模式操作坞不重叠/不溢出、ResumeChip 显隐与跳回。

### 发布

- 版本 0.10.1；构建 `release/Moqi-0.10.1-Setup.exe`（78.9MB）与 `Moqi-0.10.1-portable.7z`（74.3MB）；`electron-builder.yml` 语言包保留 8 个常用语言（裁 47 个，避免批量清理超过构建工具 50 次上限，仍远低于 100MB）。
- Gitee：`main` 推到 `45d7911`（同树提交），tag `v0.10.1`；发行版 #1479086 上传两个安装包；按 `--clean-old --keep-old=2` 删除 v0.9.0 旧安装包附件（释放 146.4MB），保留 v0.10.0 / v0.9.1。README 顶部双按钮图重绘为 v0.10.1，源码包链接更新，截图重拍（关于面板显示 0.10.1）。

### 牵连

- `docs/05`（§2.5、§4.1、§4.4）、`docs/07`（§翻页交互、§3.6、§3.14、设置项）、`docs/08`（D4–D6、O1.1、§Q 验收）、`docs/12`（Gitee 发布记录）、`docs/releases/v0.10.1.md`、`README.md`、`AGENTS.md`、`electron-builder.yml`、`package.json` / lock。

---

## 2026-12-19 · v0.10.0 续读精准、大文件流畅、纸墨换装（修复 / 重构 / 新增）

### 修复 · 阅读位置与标记

- **位置锚点升级为 `blockId + offset`**：页顶锚点按阅读顺序取「第一个覆盖当前页的段落」；若本页从段落中间开始，则在段内二分字符偏移。解决「跨页段落/页首页顶落在段中 → 重开退回前面一页」。
- **`setMark` / `clearMark` 不再改写 position**：点击段落只设置「读到此处」高亮，不改当前阅读位置。未翻页重开 → 同一页高亮可见；往后翻 → 只更新 position，重开从后头那一页开始；底栏「回到标记」仍可跳回。
- **单击段落 = 立即标记**（同时打开操作坞）；再次点击已标记段保持标记，取消用操作坞「取消标记」/ Ctrl+B。
- **落盘时机**：翻页 / 标记 / 取消标记立即写 `progress.json`；`beforeunload`、`visibilitychange`、切书时同步 flush。
- **`Progress.offset?: number`**（可选新增字段，旧数据按 0 处理）。

### 重构 · 大文件分段渲染（不卡死）

- 新增 `src/lib/paginate.ts`（分段器：≤80 块 / 6000 字，blockId→段索引）、`src/lib/pageDom.ts`（字符偏移 ↔ 字符矩形 ↔ 页号）、`src/components/reader/SegmentContent.tsx`。
- `PagedView.tsx` 重写为**分段分页**：只挂当前段；其余段在离屏测量层按空闲帧逐段量页数，按排版签名缓存到 localStorage；未量完底栏显示「约 N 页」，量完自动精确；翻页时后台测量主动让路。
- 新增 `src/components/reader/ScrollView.tsx`：分段虚拟滚动，只挂当前段 ±1，占位高度 + 实测回写 + `scrollTop` 补偿；`blockId + offset` 精确恢复。
- `Reader.tsx` 不再整本挂载 `ChapterView`；`initialProgress` 快照稳定，翻页不重渲染正文视图。
- `electron/parsers/text.ts`：编码检测只抽样前 64KB；中文占比改抽样循环（不再整本 match 分配）；5MB 解码 1.4s → 0.11s。
- `TocTree.tsx`：窄栏模式超过 48 章时只渲染当前章附近（±16 / +25）并提示「全部」；组件 `memo`。
- 实测：5.2MB TXT 约 1s 出正文；15.7MB TXT 约 4.4s 就绪；连续 24 次翻页 5–12ms。

### 新增 · 视觉与排版升级

- 主题变量重调（纸白/米黄/护眼绿/夜间）：`--surface-2`、`--accent-strong`、`--gold`、`--shadow-card`；顶栏 54px / 底栏 46px。
- 工作台：深墨品牌方印、当前导航胶囊 + 暖金竖条、hero/按钮/目标环/继续阅读卡/指标卡/面板统一圆角与柔光阴影；书封纸感渐变 + 书脊 + 内框；书籍详情 `--shadow-card`。
- 书架：分类行只展示有书的分类（零计数隐藏，管理入口保留在工具栏「分类」）；搜索框胶囊化；书卡纸感封面 + 悬停轻抬 5px。
- 阅读页：衬线章标题 + 暖金细线；强化标记（淡金渐变底 + 细描边 + 4px 竖线 + 投影书签）；页码胶囊底栏、圆形翻页键、2px 渐变进度条；导航卡片/目录高亮/操作坞/抽屉统一纸感。
- `Sheet.tsx` 增加 `sheet-aside` 24px 圆角与衬线标题；`capture-screens.js` 修复隔离（`appData` 指向临时目录，读写 `USERDATA/MoQiData`），不再污染真实 `%APPDATA%/MoQiData`。

### 发布 · README 顶部下载按钮与 Gitee 发行版

- README 顶部改为「项目 logo + 墨栖 · MoQi + 两个直接下载大按钮」：`docs/assets/download-installer.png`（深墨金线，安装版）与 `docs/assets/download-portable.png`（暖纸描金，绿色版），点击直接跳 Gitee v0.10.0 安装包下载，不经过说明区；按钮下写明版本、体积与版本差异，历史更新继续放下面。
- README 下载区补充源码包入口（Gitee 主分支 / v0.10.0 标签归档、GitHub 源码包、`git clone`）与旧版附件保留说明。
- `scripts/publish-gitee.js` 增强：令牌可读 `GITEE_TOKEN` 或本机 gitee.com git 凭据；新增 `--clean-old [--keep-old=2]` 清理较老版本 `.exe` / `.7z` 附件（保留当前版本 + 最近 2 个旧版，保留全部 tag / 源码包 / Release 说明，不动 GitHub）；兼容 Gitee 查询不存在发行版返回 `200 + null`；同步发行版说明需带 `tag_name`；错误信息不再带令牌。
- Gitee 实际发布：创建发行版 `v0.10.0` 并上传 `Moqi-0.10.0-Setup.exe`（78.2MB）与 `Moqi-0.10.0-portable.7z`（73.7MB）；为腾出 1GB 附件配额，删除 v0.4.1、v0.4.2、v0.5.0、v0.5.1、v0.8.0 的安装包附件（10 个，释放约 715MB），保留 v0.9.0、v0.9.1 的附件；Gitee 首页 README 实测两个按钮正常加载。

### 牵连

- `docs/01`（性能策略）、`docs/02`（新文件）、`docs/03`（Progress.offset 与续读规则）、`docs/05`（§2.3–2.5、§3、§4）、`docs/06`（§12 视觉升级）、`docs/07`（§3.0/3.14）、`docs/08`（§O 验收）、`docs/releases/v0.10.0.md`、`README.md`、`AGENTS.md`、`package.json`。

---

## 2026-11-27 · v0.9.1 版本可见性与发版清单（新增 / 修复）

### 背景

用户装完新版后找不到「当前版本」；旧版工作台侧栏还硬编码 `v0.4`，和设置里的 `v0.8.0` 对不上，无法判断自己下的是不是最新版。

### 新增

- **关于墨栖**：全局弹层，显示版本、Electron / Chromium / Node、系统、数据目录，提供 GitHub / Gitee 发行版入口和「复制版本信息」。
- **三个入口**：工作台右上角 `vX` 胶囊、左侧栏底部版本号、阅读设置底部「关于墨栖 · vX」。
- **`app.info()` 扩展**：`electron` / `chrome` / `node` / `platform` / `arch`。
- **`app.openExternal`**：只允许打开写死的四个官方链接，避免渲染进程任意调系统浏览器。
- **`npm run check:version`**：检查 package / lock / README / AGENTS / CHANGELOG / 发布说明 / 四个下载链接；`predist`、`prepack`、`npm test` 自动跑；`--assets` 额外检查 `release/` 两个包。
- **`docs/12-版本管理与发布清单.md`**：必改清单、不许改清单、什么时候升/不升版本、发版 10 步、Gitee 配额处理。

### 修复

- 删除工作台侧栏硬编码的 `v0.4`；版本只来自 `package.json`（`app.getVersion()`）。
- 统一「版本可见位置」，以后发版只改 `package.json`，界面自动变。

### 文档 / 发布

- `README.md` 升到 v0.9.1，首屏下载按钮保留，下载区指向 v0.9.1。
- `docs/screenshots/05-home.png` 与新增 `09-about.png` 重拍（图里就是 v0.9.1）。
- `AGENTS.md` 版本、状态表、改动矩阵、发版守则；`docs/09` 指向 `docs/12`。
- `build/installer.nsh`、`electron-builder.yml` 的版本示例改为通用写法，避免下次发版误改注释。

### 牵连

`src/components/ui/AboutDialog.tsx`、`src/store/useAbout.ts`、`src/styles/about.css`、`src/App.tsx`、`src/pages/Workspace.tsx`、`src/components/reader/SettingsPanel.tsx`、`src/lib/ipc.ts`、`electron/{preload,ipc/index}.ts`、`scripts/check-version.js`、`package.json`。

---

## 2026-11-27 · v0.9.0 点字查字典（新增 / 修改）

### 背景

读书时遇到不认识的字，必须离开书、切到浏览器或手机查，再回来找刚才那一行——一次打断，半页白读。
同时，原来的段落菜单会按点击点在「上方 / 下方」之间翻转，位置不可预期，还会压住正文。

目标：**查字不离开这一页；工具固定在页边、不挡字。**

### 新增

- **查字模式**：段落操作坞点「查字」→ 当前段落变暖、鼠标变 `help`；点段落里任意汉字，`caretRangeFromPoint` 换算成段内下标，字外框（1.5px 描边 + 3px 外晕，不填充）跟随，页边弹出字词卡。
- **字词卡**：大字 / 词语 + 全部读音（多音字 badge）+ 部首 / 笔画 + 分条释义（最多 5 条）+ 组词（最多 8 个）；组词可继续点，词语可点逐字跳单字；含多音字的词语不猜词音。
- **划词查词**：选区工具条新增「查词」，1 字查字、2–8 字查词，超过 8 字提示。
- **生字本**：字词卡「收进生字本」→ `Settings.vocab`（最多 200 条，去重）；卡内可看列表、重查、移除；随「我的数据」备份一起走。
- **朗读**：`speechSynthesis` 读字/词，`zh-CN`、语速 0.85；系统没有中文语音时静默降级。
- **离线字词库**：`scripts/build-dict.js` 生成 `src/assets/dict/dict.json`——单字基础信息来自 chinese-xinhua（MIT），现代释义与整词拼音来自 CNMan/XDHYCD7th（《现代汉语词典》第 7 版社区文本）；动态 import 按需加载，进入查字态即预加载。全程不联网。数据授权说明见 `src/assets/dict/README.md`。

### 修改

- **段落菜单 → 段落操作坞**：删除 `ParaActionMenu`（跟随点击点上下翻转），改为 `ParaDock`：
  - 正文栏右缘 +14px、阅读区垂直居中；右侧放不下换左侧；两侧都放不下退底部居中横条。
  - 三个动作固定：查字 / 读到这 / 写笔记；顶部状态字「本段 / 查字中」。
  - 不覆盖正文；翻页、滚动、点空白、`Esc`、开抽屉都会收起。
- **段落视觉**：新增 `.blk-focus`（淡暖底）与 `.blk-lens`（加深 + `cursor: help`），只改背景，不改字号/行距，不触发重排。
- **`Paragraph` / `ChapterView`**：新增 `focused` / `lens` / `onCharClick`；查字态下高亮内的字也能点。
- **`Settings`**：新增可选字段 `vocab?: VocabEntry[]`（向后兼容，`DEFAULT_SETTINGS` 补空数组，不改 `dataVersion`）。

### 数据与体积

- 字词库构建脚本保留在 `scripts/build-dict.js`，数据源与许可见 `src/assets/dict/README.md`。
- 生成物为紧凑 JSON（单字元组 + 词语 `[拼音, 释义]`），4.3MB，只在首次查字时加载。

### 文档

- `docs/07`：重写 §3.13 选区工具条；新增 §3.14 段落操作坞、§3.15 查字与字词卡、§3.16 设计依据（拆分注意效应 / 弹出式注释 / 眼动回视 / 空间一致性 / 希克定律）；原笔记浮层改为 §3.17。
- `docs/06`：新增 §7.12 段落操作坞与字词卡的尺寸、颜色、动效、可访问性。
- `docs/08`：新增 M1–M12 验收项；E1 文案加入「查词」。
- `AGENTS.md`：版本、状态表、改动牵连矩阵；`README.md`：v0.9.0 说明。
- `README.md` 首屏新增「下载墨栖」大按钮（`#下载` 锚点），下载区改为「安装版 / 绿色版」两列，写清适合谁、怎么装、怎么解压；链接指向 v0.9.0（78MB / 68MB）。
- 发布：GitHub / Gitee 均已有 v0.9.0 Release；Gitee 附件配额 1GB 已满，删除 v0.3.0 / v0.4.0 的安装包附件（tag 与源码保留，GitHub 仍可下载旧版）。

### 牵连

`src/pages/Reader.tsx`、`src/components/reader/{ParaDock,DictCard,Paragraph,ChapterView,SelectionToolbar}.tsx`、`src/lib/{dict,textHit}.ts`、`src/styles/reader.css`、`shared/models.ts`、`package.json`（0.9.0）。

---

## 2026-11-21 · v0.8.0 单根布局（重构 / BREAKING）

### 背景

v0.7 的程序在 `MoQiReader`、数据在 `MoQiData`（默认还可能在 `%APPDATA%`），两个目录是分开的。用户希望：
**只选一个安装位置，自动创建 `MoQiReader`，里面固定 `Program` + `Data`；数据跟着软件走，设置里不再允许单独改数据位置。** 绿色版压缩包也按同一结构，解压到哪都能自己找到数据。

### 改动

- **布局**：`<父目录>\MoQiReader\Program`（exe/resources）+ `<父目录>\MoQiReader\Data`（library/books/user/backups/exports/logs/runtime）。容器可改名，数据始终是 `Program` 的兄弟 `Data`。
- **运行时**：不再读 `data-root.txt` 指针；`programDir = exe 所在目录`，`dataDir = 父目录\Data`。`Data\runtime` 同时作为 Electron 的 `userData` / `sessionData`，整个文件夹搬走时缓存和单实例锁也跟着走。
- **安装器**：删掉第二个数据输入框，只留一个「安装位置」；选上级自动补 `MoQiReader`，框里直接显示最终软件目录；自动创建 `Program` + `Data`；`Program Files` / Windows / 系统盘根拦截；升级只覆盖 `Program`，卸载默认保留 `Data`。
- **绿色版**：压缩包根目录就是 `MoQiReader`，内含 `Program` + 空的 `Data` 骨架（只有目录和 `.moqi-data`，不带任何真实书/笔记）；附 `启动墨栖.cmd` 方便双击。
- **旧数据迁移**：首次启动发现 v0.7 的 `%APPDATA%\MoQiData`、旧指针或 `%APPDATA%\moqi-reader\data`，用进度小窗复制进新 `Data`；旧数据不删；`library.json` 绝对路径改写；失败会清掉本次新增条目并提示，下次启动可重试。
- **书库自包含**：启动时 `adoptExternalBooks()` 把 `Data` 外部的书复制进 `Data\books\{id}\source` 并改写路径；整个文件夹移动后，失效的绝对路径会按 `bookId` 自动找回 `Data` 内部文件。
- **设置页**：删除「浏览选择新位置 / 改回默认 / 清理旧位置」，只保留只读路径框 +「打开数据文件夹」；`Data` 固定。
- **数据入口显性化**：顶栏原来的两个无文字图标改为一个「我的数据」按钮；首页新增「我的数据」卡片（标题、完整路径、打开文件夹、备份/恢复、导入/导出数据）；阅读设置里也加「备份 / 恢复数据（导入导出）」。
- **命名**：`containerDir=MoQiReader`、`programDir=Program`、`dataDir=Data`；`legacyDataDir=MoQiData` 仅用于旧布局兼容。

### 修复（书架空状态）

- **删掉最后一本书后卡在「正在整理书库」**：`useLibrary.load()` 以前发现书架为空就自动触发扫描，扫描失败/未结束时 `scanning` 会一直为真，空书架看不到「导入书籍」按钮。现在 `load()` 只读现有书库，不再自动扫描；`load`/`remove` 在任何情况下都会把 `scanning` 复位。
- **删到一本不剩时回到初始导入样式**：书架清空时同时清掉搜索词、筛选和分类筛选，直接显示「书架还是空的 + 导入书籍」。
- **还有书时正常删除**：只更新列表，不触发“整理书籍”；导入/切换格式才显示扫描状态。

### 破坏性说明

- 旧版 `%APPDATA%\MoQiData` / 自定义数据目录不再是运行位置；首次启动会复制进新 `Data`。
- 旧版程序如果装在 `MoQiReader\墨栖.exe`，新版会装到 `MoQiReader\Program\墨栖.exe`；旧根目录程序文件需要手动删除（数据不受影响）。
- `data-root.txt` 指针在 v0.8 单根布局中不再使用；迁移成功后清掉旧指针。

### 测试

> 完整修复清单、逐项测试输出与上传校验见 [v0.8.0 修复与验证日志](releases/v0.8.0-verification.md)。

- 旧布局数据/迁移测试 **117 项**通过。
- 新单根布局测试 **29 项**通过：路径推导、容器改名、搬文件夹、旧数据迁移、外部书收编、失效路径修复。
- 安装器路径测试 **14 项**通过（单输入 → `MoQiReader`，路径长度/非法字符/受保护目录/空目录）。
- 打包版 UI 回归 **1 项**通过：真实启动 → 书架 → 更多操作 → 两次确认移除最后一本书 → 出现「书架还是空的」和可点击的「导入书籍」，且不出现「正在整理」。
- `electron-builder --win` 编译通过；绿色版启动冒烟通过，`Program\墨栖.exe` 自动使用 `Data`，不再写 `%APPDATA%` 业务数据。

### 牵连

- `electron/store/layout.ts`（新）、`paths.ts`、`migrate.ts`（新）、`first-run.ts`（新）、`main.ts`、`ipc/index.ts`
- `build/installer.nsh`（重写）、`scripts/gen-names.js`、`scripts/pack.js`
- `src/components/reader/SettingsPanel.tsx`、`src/components/workspace/DataBackup.tsx`
- `src/pages/Workspace.tsx`、`src/pages/Shelf.tsx`、`src/store/useLibrary.ts`
- `src/components/workspace/WorkspaceOverview.tsx`、`src/components/shelf/EmptyShelf.tsx`
- `scripts/test-single-root.js`（新）、`scripts/test-installer-paths.*`、`scripts/test-userdata.js`
- `docs/03`、`docs/09`、`docs/10`、`docs/08`、`docs/07`、`README`、`AGENTS`、`package.json`

---

## 2026-11-21 · v0.7.0 数据位置安全收口（新增 / 修复）

### 背景

v0.6.0 已经有同页双路径、扁平 `MoQiData` 和设置内迁移，但三处还不够硬：

1. 安装器数据区是「默认 / 自定义」单选，输入框默认空且禁用；默认态点「浏览」不会切到自定义，选择会被丢掉。
2. 设置内遇到目标已有同名目录时只会拒绝，没有「复用 / 覆盖 / 重命名」；移动模式下次启动就删旧目录，失败回滚只覆盖了部分阶段。
3. 命名还有一处混用：`paths.backups()` 指向 `backups`，`createSafetyBackup()` 却写 `_backups`，数据目录里会同时出现两个备份夹。

### 改动

**安装器（`build/installer.nsh`）**

- 数据区去掉两个单选，输入框始终可编辑并预填 `%APPDATA%\MoQiData`；浏览选中后把最终路径直接写回输入框（不再在下方另设「实际安装到 / 将创建」预览行），离开页面按框内内容落地。
- 新增 `MoqiIsInsideOrEqual`、`MoqiCheckPath`：拦截「程序/数据互相包含」、超过 240 字符、`< > " | ? *` 非法字符。
- 修复 `MoqiProtectedCheck` 用 `$2/$3` 做临时变量、覆盖调用方数据目录的隐患；改为只用 `$R` 寄存器。
- 数据目录等于默认位置时不写指针；选到具体文件夹原样使用，只有盘符根才追加 `MoQiReader`。
- 页脚文案明确「升级安装不会移动数据；要换位置装好后在设置里改」。

**设置内迁移（`electron/store/location.ts`、`electron/store/paths.ts`）**

- 目标已存在时支持：**复用 / 覆盖（先改名备份） / 重命名 / 取消**；非墨栖的非空目录只允许重命名或取消，绝不覆盖。
- 迁移前在 `backups/migration-<时间戳>/` 留 `library.json`、`settings.json`、`user/*.json` 和 `manifest.json` 快照。
- 校验从「文件数量」升级为「数量 + 每文件大小 + JSON 可解析 + 书数一致 + 关键 JSON sha256」，坏掉的 `library.json` 会中止迁移并原样保留旧数据。
- 目标盘剩余空间预检；跨盘复制不再依赖原地 rename。
- 移动模式旧目录保留 **7 天**，设置页可「立即清理」或「保留，不清理」；复制模式旧目录永久保留。
- 指针先写 `.tmp` 再原子替换；写新指针前记录 `data-root.previous.txt`；启动时新位置是空壳/打不开，会自动回退到有数据的上一位置并记录 `rolledBackFrom`。
- 新增 `migration.json` 迁移日志与 `recoverInterruptedMigration()`：崩溃后清理临时目录、把已改名的旧目标改回去；不会主动删看起来像数据的目录。
- 旧默认目录 `%APPDATA%\moqi-reader\data` 遇到空的 `%APPDATA%\MoQiData` 空壳时，会先清空壳再搬，不再出现「数据被藏起来」。

**命名与数据域**

- 安全备份统一写 `backups`；启动时把空的 `backups` 与旧的 `_backups` 做一次性归并，两者都有内容时保留旧目录不硬合并。
- 新增 `exports/` 数据子目录；单本笔记导出默认落到 `MoQiData\exports\`，全部笔记导出对话框默认也指向这里。备份 ZIP 仍默认在「文档」，避免备份跟着数据目录一起丢。
- 便携版「改回默认」按 `effectiveDefaultDataDir()` 走 `<exeDir>\MoQiData`，不再错误地搬去 `%APPDATA%`。

**界面（`SettingsPanel`、`DataBackup`）**

- 设置页的当前数据路径改为**只读输入框**，直接显示完整路径；点「浏览选择新位置」选完目录后，框内先显示最终目标 `<上级>\MoQiData`，再弹确认框；取消恢复原路径。
- 「更改」统一改为「浏览选择新位置」；显示旧位置保留倒计时、迁移失败原因。
- 迁移确认框列出当前/目标/数据量/剩余空间，明确「复制保留旧数据」「移动保留 7 天」。
- 修复复制模式仍提示「下次启动清理」的错误文案；修复目标已有非墨栖文件时点完确认没有任何提示的静默失败。

### 修复

- 安装器默认态点「浏览」不生效。
- `MoqiProtectedCheck` 覆盖 `$3`，可能导致后续「是否已有数据」判断用错路径。
- 空壳指针 / 空壳默认目录导致书架看起来空了（数据其实还在）。
- 迁移失败时指针可能指向新位置；现在按 `current.isCustom` 复位。
- `backups` / `_backups` 双目录混用。

### 验证

- `tsc --noEmit -p tsconfig.json`、`tsc -p tsconfig.electron.json`、`vite build` 通过。
- 数据测试扩展为 **117 项**：新增复用/覆盖/重命名、保留期、立即清理、快照、坏 JSON、上一位置、空壳回退、崩溃恢复、`_backups` 归并、`exports` 导出等用例，全部通过。
- 新增安装器逻辑测试 **22 项**（`scripts/test-installer-paths.js`）：真编 NSIS + 真运行，覆盖 `D:\` / `D:` / `D:\Apps` / `E:\MoQiData` 追加规则、`D:\Apps2` 前缀误判、路径长度/非法字符、受保护目录、空目录判断。**这项测试抓到了 v0.6 安装器 `GetFileName` 参数写反导致数据目录变成 `3\MoQiData` 的真实 bug**，已修复。
- `electron-builder --win` 成功编译 NSIS 安装包（v0.7.0），自定义页与卸载页均通过编译。
- 绿色版按 `scripts/pack.js` 同流程构建，并在临时目录启动冒烟：程序旁正确创建 `MoQiData`（`library.json` / `books` / `user` / `backups` / `exports` / `logs` / `.moqi-data`），不会写进程序目录。

### 牵连

- `build/installer.nsh`、`electron/store/paths.ts`、`electron/store/location.ts`、`electron/store/json.ts`
- `electron/ipc/index.ts`、`electron/preload.ts`、`src/lib/ipc.ts`
- `src/components/reader/SettingsPanel.tsx`、`src/components/workspace/DataBackup.tsx`
- `electron/store/backup.ts`、`electron/store/userdata.ts`
- `scripts/test-userdata.js`、`scripts/test-installer-paths.js`、`scripts/test-installer-paths.nsi`
- `docs/01`、`docs/02`、`docs/03`、`docs/07`、`docs/08`、`docs/09`、`docs/10`、`docs/11`、`README`
- `release/Moqi-0.7.0-Setup.exe`、`release/Moqi-0.7.0-portable.7z`

---

## 2026-11-21 · v0.6.0 命名收敛与扁平数据目录（重构 / BREAKING）

### 背景

v0.5.1 的数据目录是 `MoQiData\data`，两层 data 重复；安装器把程序页和数据页拆成两页；
程序目录只要末级不是固定名就再追加一层，选了具体文件夹也会被套娃。用户要求「最通透、
最见名知意」的命名，并把目录 / 安装 / 迁移整套一次性做完。

### 改动

- **三个名字彻底分开**：程序 `MoQiReader`（安装目录）、配置 `moqi-reader`
  （`%APPDATA%` 下只放 `data-root.txt` 与 `boot.log`）、数据 `MoQiData`。
- **数据布局扁平化（BREAKING）**：`MoQiData\library.json` / `books` / `user` /
  `backups` / `logs` 直接放数据目录，不再有内层 `data`。
  `paths.ts` 的 `DataRootInfo` 增加 `layout: 'flat' | 'nested'`；
  启动时把旧 `%APPDATA%\moqi-reader\data` 同盘 rename 成 `%APPDATA%\MoQiData`，
  rename 失败继续用旧目录；旧的「容器 + data」指针按 `nested` 解析，老数据不丢。
- **安装器同页双路径**：`build/installer.nsh` 两个 `Page custom` 合并为一个
  `MoqiPathsPage`，同页展示程序目录与数据目录，各自实时预览、受保护目录拦截、
  非空文件夹提示；升级 / 已有数据时整页只读汇总。
- **程序目录追加规则**：只有选到盘符根（`D:` / `D:\`）才追加 `MoQiReader`；
  选具体文件夹原样使用，不再嵌套。
- **安装器 / 卸载按扁平结构落盘**：写指针直接指向数据目录，创建 `MoQiData` 并写
  `.moqi-data`（`layout: flat, version: 2`）；卸载同时认得 flat 与 nested 两种布局。
- **迁移适配扁平**：`location.ts` 的 `planDataLocation` 让 `dataDir === root`，
  临时副本放在目标**同级**再 rename 落位（子目录改名成父目录会失败）；
  `isMoqiDataDir` 兼容旧 nested 容器；marker 与 `paths.ts` 统一为 version 2。
- **UI 文案**：阅读设置「数据」说明改为「书架、笔记、书文件都直接放在里面」。

### 修复

- `paths.ts` 已是扁平结构、但 `location.ts` / 安装器 / 测试仍按 `MoQiData\data` 处理，
  迁移后数据会落错位置（本轮一次性对齐）。
- 安装器写指针指向「容器」而非数据目录，与新解析逻辑不一致。

### 牵连

- `electron/store/paths.ts`（v0.6 扁平 + nested 兼容）、`location.ts`、`ipc/index.ts`
- `build/installer.nsh`（重写）、`src/components/reader/SettingsPanel.tsx`
- 测试：`npm run test:data` 71 项（新增扁平布局、标记版本、旧布局兼容断言）
- 文档：`README`、`CHANGELOG`、`AGENTS`、`03`、`08`、`09`、`10`、`11`、
  `releases/v0.6.0.md`

---

## 2026-11-21 · v0.5.1 安装器双路径与数据目录（新增 / 修复）

### 背景

0.5.0 的安装器只有一页数据位置，程序目录仍用 electron-builder 自带页（选完看不到最终路径）；
数据目录名 `MoQiReader` 不够直观；迁移只有「移动」；便携版仍把数据放 AppData；卸载不能选删数据。

### 改动

- **名字集中生成**：`package.json → moqi.{appNameEn,programDir,dataDir}`，
  `scripts/gen-names.js` 生成 `build/folder-names.nsh` 与 `shared/names.generated.ts`；
  安装器与运行时不再出现 `MoQiReader` / `MoQiData` 字面量。
- **数据目录改名**：`MoQiReader` → `MoQiData`（带 Data，用户更容易理解）。
- **安装器程序页**：关闭 `allowToChangeInstallationDirectory`，自定义页接管；
  选根目录实时预览 `根\{{PROGRAM_DIR}}`，已存在提示，受保护目录拦截。
- **安装器数据页**：默认系统位置 / 自定义上级目录；固定 `MoQiData`；已有数据只汇总不移动；
  创建失败当场阻断；升级按 `$INSTDIR\墨栖.exe` 是否存在跳过程序页。
- **复制 / 移动**：`relocateData(target, mode)`；确认框三选一；复制模式保留旧数据、不写 `pending-cleanup`。
- **便携版**：`pack.js` 写 `portable.flag`；`paths.ts` 识别便携模式，
  默认数据根 `<exeDir>\MoQiData`；只读介质回退系统目录；老用户 AppData 数据先沿用（`legacyPortable`）。
- **卸载**：自定义 `UninstPage`，默认不删数据；勾选 + 二次确认；只删带 `.moqi-data` 标记的目录；
  保留数据时保留指针，重装还能找回原位置。

### 修复

- 程序目录重复拼接 `moqi-reader\moqi-reader`。
- 数据目录已有非墨栖文件时误复用。
- 数据目录创建失败仍写指针。
- 卸载保留数据却删掉指针。

### 牵连

- `electron/store/paths.ts`（便携判定、指针位置）、`location.ts`（mode）、`ipc/index.ts`（三选一）
- `build/installer.nsh` 重写；`electron-builder.yml` 关闭自带目录页
- 测试：60 项（新增复制模式、路径改写、外部书收编）
- 文档：`10` 状态表与确认项、`02/03/07/08` 数据名、README 0.5.1 段落、`releases/v0.5.1.md`

---

## 2026-11-20 · v0.5.0 数据存放位置（新增）

### 背景

数据一直固定在 `%APPDATA%\moqi-reader\data`。用户装到 D 盘、或者想把数据放移动硬盘时，
既没有地方选，也看不懂 AppData 这种路径；安装器只能选程序装哪，不能选数据放哪。

### 改动

- **数据目录可配置**：`electron/store/paths.ts` 增加 `data-root.txt` 指针，
  启动时先读它再决定 `paths.data()`。
- **固定命名规则**：用户选一个目录 → 自动在里面建 `MoQiReader` → 数据放 `MoQiReader\data`；
  如果选的目录本身就叫 `MoQiReader`，不再套一层。
- **安装器新增一页** `build/installer.nsh`：全新安装时在「选择安装位置」之后出现
  「选择数据存放位置」，带浏览按钮，页面上直接写明将创建的 `MoQiReader` 与
  `MoQiReader\data`。升级安装自动跳过，避免把已改到别处的位置指回默认。
- **应用内入口**：备份面板新增「数据位置」，显示当前路径、更改位置、改回默认；
  阅读页「阅读设置 → 数据」里也有一份，读到一半也能改。
  迁移流程为「复制 → 核对文件数 → 改名落位 → 改写书路径 → 写指针 → 自动重启」，
  旧位置由下次启动通过 `data/pending-cleanup.json` 清理，避开迁移后仍有零星写入的竞态。
- **迁移时修正书文件路径**：`library.json` 的 `variants[].path` 是绝对路径，
  搬家后不换前缀，旧目录一删书就打不开。现在会按新旧目录改写；
  放在外部的书还会被复制进 `data/books/{id}/source`，新位置真正自带书。
- **README 图片改用 jsDelivr 绝对地址**：GitHub 的 raw 域名在国内常被墙、Gitee 不解析
  相对路径，导致两边截图都挂掉。
- **失败不丢数据**：复制不完整、目标已有墨栖数据、选到当前数据目录内部，都会拒绝并保持原数据不动。
- **位置不可用自动回退**：移动硬盘没插时退回默认位置，面板红字提示原路径；插回后重启自动回去。
- **恢复入口更直白**：原来的「压缩包 / 文件夹」两个小按钮改成两条整行入口，
  标题为「导入压缩包」「导入文件夹」，下面各带一句说明。

### 牵连

- `electron/store/location.ts` 新增；`electron/store/paths.ts` 重构为动态数据根
- IPC：`location:info` / `location:change` / `location:reset` + `location:progress` 事件
- `electron-builder.yml`：`nsis.include: installer.nsh`
- 文档：`02` / `03` §8 / `07` §2.8 / `08` §L / `09` / README
- 测试：`npm run test:data` 扩到 51 项，覆盖迁移、冲突、回退、改回默认

---

## 2026-11-20 · v0.5.0 完整备份（新增 / 修复）

### 问题

旧版「导出我的数据」只复制 `data/user/` 下的三个 JSON：阅读进度、笔记、阅读时长。
书架上的书、分类、封面、书文件本身都不在包里。换电脑后有两条路都不通：

1. 只恢复三个 JSON → 书架是空的，进度和笔记找不到对应的书；
2. 重新添加书 → `bookId` 由「书所在文件夹 + 书名」生成，新机器路径不同，
   id 就不同，笔记和进度全部对不上。

### 改动

- **导出改为完整备份**：一个 ZIP，内部按 `data/` 结构放
  `library.json`、`settings.json`（只含分类 / 笔记分类颜色 / 每日目标）、
  `user/*.json`、`books/{id}/cover.*`、`books/{id}/source/原书文件`。
- **不打包解析缓存** `book.json`：它是派生数据，恢复后第一次打开自动重建，
  避免包体积翻倍。书文件保留原文件名，用户解压后也认得。
- **自写流式 ZIP 读写**（`electron/store/zip.ts`）：写读都不把整包塞进内存，
  内存只跟单本书大小相关；读支持 ZIP64、UTF-8 与 GBK 文件名。
- **导入支持两种形态**：`.zip`（不用解压）与已解压的文件夹；`.7z`/`.rar` 给出明确提示。
- **恢复时沿用原 `bookId`**：书文件复制进 `data/books/{id}/source/`，
  `variants[].path` 改写成新路径，进度与笔记锚点原样复活。
- **安全垫**：导入前把 `library.json` / `settings.json` / `user/` 复制到
  `data/_backups/<时间戳>/`，附一份白话 `说明.txt`。
- 导出成功后写 `settings.lastBackupAt`，面板显示「今天 / 3 天前备份过」。
- 面板重做：数据概览（书架 / 笔记 / 天数 / 体积）、「连书一起打包」开关、
  两个恢复入口、分阶段进度条、结果卡片。
- 恢复成功后工作台同时刷新书架、笔记、进度、统计。

### 兼容

旧版「墨栖个人数据-日期」文件夹（三个 JSON 直接放根目录）仍可导入，
结果标记 `legacy: true`，界面提示「书架需要重新添加书」。

### 牵连

- `electron/store/userdata.ts` 只保留「读取 / 校验 / 合并」，导出导入逻辑移到 `electron/store/backup.ts`
- IPC：`data:*` → `backup:info` / `backup:export` / `backup:import` + `backup:progress` 事件
- 文档：`03` §7 重写，`07` §2.8 重写，README 换电脑章节更新
- 测试：`scripts/test-userdata.js` 重写，覆盖导出 → 换机恢复 → 重复导入 → 文件夹恢复 → 旧版兼容 → 轻量备份 → 坏包，34 项

---

## 2026-11-11 · v0.4.2 修复图标不一致（修复）

### 问题

用户反馈：桌面图标是墨栖的，打开软件后却是另一个图标。

根因是 `electron-builder.yml` 里的 `win.signAndEditExecutable: false`。这一行让 electron-builder **跳过 rcedit**，于是 exe 的图标资源、产品名、公司名、版本信息全部停留在 Electron 默认值。

实测打包产物 `out-app\win-unpacked\墨栖.exe` 的版本信息：

| 字段 | 实际值 | 应该是 |
|---|---|---|
| `ProductName` | `Electron` | `墨栖` |
| `CompanyName` | `GitHub, Inc.` | `Moqi` |
| `OriginalFilename` | `electron.exe` | `墨栖.exe` |
| `FileVersion` | `33.4.11`（Electron 的版本） | `0.4.2` |

桌面快捷方式由 NSIS 用 `build/icon.ico` 创建，所以桌面上看是对的；程序本身还是 Electron 默认图标 —— 两者自然对不上。

### 改动

- **删除** `win.signAndEditExecutable: false`，恢复 electron-builder 默认行为（调用 rcedit 写入图标与产品信息）。没有签名证书时它会自动跳过签名，不需要为了躲签名去关这个开关。
- `docs/09` 新增第 8、9 条注意事项：为什么不能关这个开关，以及怎么验收图标真的写进去了。
- 核验图标文件本身：`build/icon.ico` 含 7 个尺寸（16 / 24 / 32 / 48 / 64 / 128 / 256），256×256 为 32 位，文件合格。

### 牵连

只影响打包产物，不改运行时代码。升级后任务栏图标可能因 Windows 图标缓存需要重新固定一次；极端情况执行 `ie4uinit.exe -show` 刷新。

## 2026-11-11 · v0.4.1 安装器改为可选路径（修复）

### 问题

v0.4.0 的 `electron-builder.yml` **没有 `nsis` 段**，electron-builder 走默认值 `oneClick: true` —— 一键安装、不给选路径，直接装进 `C:\Users\<用户名>\AppData\Local\Programs\moqi-reader`。用户既不能换盘，也找不到装哪了。

更糟的是 `docs/09` 里其实早就写了 `oneClick: false` + `allowToChangeInstallationDirectory: true`，但实际配置文件从来没同步 —— 文档与实现脱节，属于流程问题，不是笔误。

### 改动

- `electron-builder.yml` 新增 `nsis` 段：`oneClick: false`、`allowToChangeInstallationDirectory: true`、`perMachine: false`、`allowElevation: true`、桌面与开始菜单快捷方式、`shortcutName: 墨栖`。
- 新增 `artifactName: Moqi-${version}-Setup.${ext}`：产物直接叫 `Moqi-0.4.1-Setup.exe`，不再需要手工改名，也不会和 README 链接对不上。
- 新增 `deleteAppDataOnUninstall: false`：卸载只删程序，保留 `%APPDATA%\moqi-reader` 里的进度、笔记、统计。
- `README.md` 安装说明改写：明确写「向导里可以选盘和文件夹」，并建议放 `D:\Moqi`。
- `docs/09` 补全配置示例，新增第 5-7 条注意事项（为什么必须成对写、artifactName 的作用、卸载不能删数据）。

### 牵连

只改打包行为，**运行时代码零改动**。v0.4.0 的安装包仍留在 Release 里可回溯，但引导用户装 0.4.1。

## 2026-11-11 · v0.4.0 个人数据可以带走（新增功能）

### 一句话

阅读进度、笔记、阅读时长现在能一键导出 / 导入，换电脑不用再翻 `%APPDATA%`。

### 新增

- **数据备份与恢复面板**（工作台右上角）：导出成 `墨栖个人数据-日期/`（三个 json + 一份白话说明）；导入时认任意一层目录、不挑文件夹名。
- **导入校验**：只接受结构正确的数据；不是墨栖的数据明确拒绝并说明原因，**失败时零写入**。
- **合并策略**：进度按 `updatedAt` 取新、笔记按 id 去重、会话按 id 去重 —— 重复导入不翻倍，不覆盖已有记录。
- **自动备份**：导入前把原数据复制到 `data/user/_backup-时间戳/`。
- **自动化测试** `npm run test:data`：19 项断言，覆盖导出、导入、拒绝、去重、合并优先级、书架隔离。

### 改动

- `electron/store/userdata.ts` 新增 `countUserData` / `exportUserData` / `importUserData`
- IPC 新增 `data:counts` / `data:export` / `data:import`
- 新组件 `src/components/workspace/DataBackup.tsx`
- 文档：`03` 新增 §7、`07` 新增 §2.8、`08` 新增 K 节
- **新增 `docs/releases/` 版本发布说明目录**，从本版起每版一个文件，与 tag 同名

### 牵连

只读写 `data/user/`，不碰书籍文件、书架索引、解析缓存。数据结构无破坏性变更，可直接覆盖升级。

面向用户的完整说明见 `docs/releases/v0.4.0.md`。

## 2026-11-11 · 让「下载下来就能改代码」真正成立（构建 · 文档）

### 为什么要做

要求是：刷机、把本地删干净，只要从 GitHub / Gitee 下载，就能完整改代码、编译、打包。**光有源码文件不够**，必须实测「干净克隆 → 装依赖 → 编译 → 打包」整条链路，能跑通才算数。

实测踩到三个真问题：

- **`npm install` 会失败**：直连 GitHub 下载 Electron 二进制时 `ECONNRESET`，安装中断，`node_modules/electron` 留下空壳，之后报 `Electron failed to install correctly`。国内网络下几乎必然踩到。
- `package.json` 没有声明 Node 版本要求，用户不知道装哪个版本。
- `scripts/pack.js` 的绿色版**输出目录写死成工作区顶层的 `Moqi/`**，会再次污染目录、和旧版混淆；且 exe 版本信息硬编码为 `0.1.6`，与实际版本不符。

### 改了什么

- **新增** `.npmrc`：Electron 运行时与 electron-builder 打包工具走 `npmmirror` 国内镜像，`npm install` 开箱即用；文件内注释说明国外网络可删掉。
- **新增** `package.json` 的 `engines`：`node >= 20`、`npm >= 9`。
- **修复** `scripts/pack.js`：
  - 输出目录改为 `~/Moqi-portable`（项目外、纯英文），支持 `MOQI_PACK_DIR` 覆盖；不再往工作区顶层吐东西。
  - exe 版本信息改为从 `package.json` 读取，不再硬编码 `0.1.6`。
- **文档** `README.md`「我想改这个软件」整节重写：Node 版本、真实耗时、镜像说明、命令表、**改完代码怎么发新版的 6 步流程**、4 类常见报错对照表。

### 实测结果（干净克隆 → 全流程）

| 步骤 | 结果 |
|---|---|
| `git clone` | 123 个文件 ✓ |
| `npm install` | 首次因 Electron 下载被重置失败；加镜像后 **20 秒**补齐 ✓ |
| `npm run build` | TypeScript + Vite 全通过，`dist/` + `dist-electron/` 正常 ✓ |
| `npm run dist` | **42 秒**产出 `墨栖 Setup 0.3.0.exe`（76.5MB）✓ |
| Electron 版本 | `33.4.11`，与 `package.json` 一致 ✓ |

### 牵连

只让构建链在国内网络下可靠，不改任何运行时逻辑与界面。已发布的 v0.3.0 安装包不受影响。

## 2026-11-11 · Gitee 仓库改名，全站链接统一为 `azs_A/MoQi`（文档 · 不改功能）

### 发生了什么

Gitee 上的仓库已经从 `azs_A/ink-residence` 改名为 `azs_A/MoQi`。旧地址目前仍会 302 跳转到新地址，但**重定向不是永久的**，README 里继续用旧名是隐患——尤其对「刷机后照着 README 一步步操作」的人，一旦跳转失效就会 404。

- **修改** `README.md` 共 5 处：顶部仓库地址、国内安装版 / 解压版下载直链、底部仓库链接、`git clone` 命令，全部 `azs_A/ink-residence` → `azs_A/MoQi`。
- **修改** 本地 `gitee` remote 为 `git@gitee.com:azs_A/MoQi.git`，不再依赖重定向。
- **修改** 用户级永久设定里的 Gitee 仓库地址，避免以后 AI 又写回旧名。
- **验证** 新地址网页 200；SSH `ls-remote` 返回同一提交 `66fb50c`；两个下载直链实测可匿名下载，最终落到 `foruda.gitee.com` 同一份附件。
- **牵连** GitHub 侧零影响——GitHub 显示的是同一份 `README.md`，推送后自动同步为新链接。

## 2026-11-10 · 项目内不再保留解压后的运行文件（文档 · 不改功能）

### 为什么

`release/` 里的 `Setup.exe` 和 `portable.7z` 是**还没安装的发布物**，属于源码仓库；而一旦安装或解压，得到的程序目录（`墨栖.exe` + `.dll` + `.pak`，两百多 MB）是**用户自己的运行环境**。把它放在项目里既占空间，又容易和源码混淆——误以为改了代码没生效，其实是打开了旧程序。

- **移除** 项目内 `墨栖-绿色版/`（约 247MB）。想直接运行请把 `release/Moqi-0.3.0-portable.7z` 解压到自选目录（建议 `D:\Moqi` 这类纯英文路径），或直接用安装版。
- **修改** `AGENTS.md` §8 硬规矩第 1 条：项目只放「没安装的包」，不放「装好 / 解压出来的运行文件」；后续条目顺延重编号。
- **修改** 用户级永久设定第 4 条，同步这条边界，保证以后任何 AI 接手都不会再把运行目录塞回项目。
- **保留** `release/` 两个安装包不变；GitHub / Gitee 发行版、国内 / 国外下载链接零影响。
- **牵连** 只影响本地目录摆放与文档，不改一行代码、不动云端内容。

## 2026-11-10 · 本地工作区整合为单一文件夹（文档 · 不改功能）

### 为什么要动

源码和最新软件其实**早就在同一个仓库里**：`Read Application/` 同时装着源码和 `release/` 里的 v0.3.0 安装包。真正的问题是外面还散着一堆东西——`E:/vibecoding/Moqi/` 是 v0.1.0 旧成品（误双击会以为新改的代码没生效）、根目录有两份与 `release/` **逐字节相同**的安装包副本、项目内堆了十几个历次打包的 `out-*` 残壳。所以要做的是「擦干净」，不是「搬来合并」。

- **整合** 以 `Read Application/` 为唯一工作文件夹：源码、`release/` 发布物、`docs/`、`AGENTS.md`、`.git/` 全在这里，工作区顶层不再放第二份源码或成品。
- **新增** `墨栖-绿色版/`（v0.3.0，取自 `out-app/win-unpacked/`），双击即可运行最新软件，替代旧版 `Moqi/`；被 `墨栖*/` 规则排除，不进仓库。
- **清理** 约 651MB 无用文件移入 `_待删除/`（可恢复，内含 `清理说明.md`）：v0.1 旧成品、两份重复安装包、11 个 `out-*` 打包残壳、4 个旧打包壳、临时数据。
- **保留** `node_modules/`、`.git/`、`dist/` + `dist-electron/`、用户自己导入的书籍、两处 `.workbuddy/`（系统记录目录）。
- **文档** `AGENTS.md` 新增 §8「本地工作区约定」，写清目录分工、可删/不可删边界与四条硬规矩；版本标注从 v0.1.0 更正为 v0.3.0。
- **牵连** 全部是本地文件摆放，**不改一行代码、不动云端仓库内容**；GitHub / Gitee 的源码、发行版附件、国内/国外下载链接均不受影响。
- **遗留** 若干 `app.asar` 被 Windows 后台句柄占用，对应空壳目录已归档并设为隐藏，重启后即可彻底删除（不影响可见结构与 Git 状态）。

## 2026-11-10 · 发布目录改名 download/ → release/（文档 · 不改功能）

### 为什么改名

`download/` 说的是「下载」这个动作，但仓库里这个目录存的其实是**已经打包好、准备对外发布的成品**，跟 GitHub / Gitee 的 Release（发行版）一一对应。改名 `release/` 语义准确，别人一眼就知道里面是发布物，不会误当成可以随手删掉的下载缓存。

- **修改** 仓库内 `download/` 重命名为 `release/`，两个安装包的存放路径随之变化。
- **修改** `.gitignore` 移除原有的 `release/` 忽略规则（留着会让新目录无法入库）；`win-unpacked/` 等构建中间产物仍被忽略，不会进仓库。
- **修改** `.github/workflows/release.yml` 的附件路径改为 `release/Moqi-0.3.0-Setup.exe` 与 `release/Moqi-0.3.0-portable.7z`，注释同步。
- **文档** `README.md`「项目结构」章节同步为 `release/`，并写清它与发行版附件的关系。
- **牵连** 只改仓库内目录名。GitHub / Gitee 已发布的 `v0.3.0` 发行版附件、README 里的国内 / 国外下载直链**全部不变**，用户下载体验零影响。

## 2026-11-10 · 打包瘦身：只保留中英文语言包

### 为什么要动这个

Gitee 的发行版**单个附件上限 100MB**（GVP 项目才 200MB），而绿色版原来 116MB，传不上去。
查体积构成发现 Electron 自带 **55 个语言包、共 41MB**——阿拉伯语、保加利亚语、捷克语……对中文用户毫无用处。

- **修改** `electron-builder.yml` 增加 `electronLanguages: [zh-CN, en-US]`，只打中文和英文语言包。
- **效果** 解压版目录 287MB → 约 246MB，压缩后从 116MB 降到 100MB 以内，Gitee 与 GitHub 都能上传。
- **牵连** 软件界面语言只剩简体中文与英文；日文、韩文等系统的 Electron 内置菜单会回退到英文。正文阅读、书库、笔记等功能完全不受影响。

## 2026-11-10 · 修复分页模式下「进度显示 0%」

### 翻到最后一页，进度还是 0%

- **修复（根因）** 分页模式的进度按「当前锚点块之前的累计字数」算。但锚点可能落在**章节标题**上（`c3#title`），而字数索引只统计正文块（`c3#0`、`c3#1`…），查不到就返回 0，于是显示成 0%。现在查不到时按页码比例兜底：第 4 / 4 页显示 75%，不再显示 0%。
- **牵连** 只影响分页模式的进度百分比显示；滚动模式、阅读位置记忆、目录锚点均不受影响。

## 2026-11-10 · 撤下界面截图（合规）

### 为什么刚放上去又要撤

截图里是真实书库：《负动产时代》的封面、书名、作者，以及个人的阅读时长与笔记条数。**书籍封面版权归出版方，展示软件功能通常属合理使用，但没必要为一个开源项目留这种风险敞口。** 决定全部撤下。

- **移除** `docs/screenshots/` 六张截图（工作台 / 书架 / 书籍详情 / 正文 / 目录 / 阅读统计）。
- **修改** `README.md`「界面」章节由「每节一张配图」改为「六条纯文字描述」，撤图后阅读体验不塌。
- **保留** 顶部 logo `src/assets/logo.png`——本项目自己的图标，不涉第三方版权。
- **待办** 以后重新截图，改用**公版书**（《红楼梦》《三国演义》《史记》等进入公有领域的作品）或程序生成的示例书目，绝不出现任何第三方书名、封面、真实阅读数据。
- **牵连** 仓库体积减少约 2.1MB；README 暂无配图。

## 2026-11-10 · 开源发布准备（文档 · 不改功能）

### 仓库第一次对外见人，需要的东西补齐

- **文档** `README.md` 整篇重写：从「只写功能」改成「陌生人打开就知道这是什么、长什么样、怎么装」。新增六张真实界面截图、安装三种方式、项目结构、文档索引、快捷键表、数据位置说明。删掉原先写死的本机路径 `E://vibecoding//Moqi//墨栖.exe`（那是作者自己的机器，别人照着做必然失败）。
- **新增** `LICENSE`（MIT）。此前仓库没有任何开源协议，法律上等于「保留所有权利」，别人不能合法使用。
- **新增** `docs/screenshots/` 六张截图：工作台 / 书架 / 书籍详情 / 正文 / 目录 / 阅读统计。
  均来自真实运行实例、真实书库，不是设计稿。
- **新增** `scripts/capture-screens.js` 截图脚本。直接加载主进程复用全部 IPC，在真实数据下自动切页面并 `capturePage()`，保证截图和实际界面永远一致；以后改版重跑一次即可更新。
  - 坑：必须在非 `ELECTRON_RUN_AS_NODE` 环境下运行，否则 `require('electron')` 拿到的是字符串而非模块。
- **修改** `package.json` 版本 `0.1.0` → `0.3.0`，与 CHANGELOG 实际迭代保持一致；界面左下角 `v0.1` 同步改为 `v0.3`。
- **牵连** 仓库新增约 2.1MB 图片；`npm run dist` 产出的文件名会带 0.3.0。

## 2026-11-10 · 仓库清理（维护，不改代码）

### 为什么仓库里混进了编译产物

- **重构** 仓库此前误跟踪了 3 个 Electron 打包成品目录（`墨栖-v0.1.0/`、`墨栖阅读器/`、`墨栖阅读器-分页版/`）以及其中 4 个 `app.asar`，合计约 11.8MB 二进制。它们是 `npm run dist` 的输出，不是源码。现已从索引中移除，**源码一行未改**。
- **加固** `.gitignore` 新增 `*.asar`、`墨栖*/`、`mt*/`、`win-unpacked/` 四条规定，避免再次误提交。
- **牵连** 仓库体积变小、clone 变快；历史提交里仍保留这些文件（未重写历史，以免破坏已有克隆）。

## 2026-11-10 · v0.3.0 书架「未读」彻底修好 / 未分类位置

### 书架永远显示「未读」的真正原因

- **修复（根因）** `BookCard` 的 props 里声明了 `status`，但**函数参数解构时漏掉了它**。于是组件里那个 `status` 实际读到的是浏览器全局的 `window.status`（一个空字符串），永远不等于 `'reading'`——所以不管书读到哪、标没标记读完，书卡都走到最后一个分支显示「未读」。现在把 `status` 正确解构出来。
- **加固** 书卡内部再做一层兜底：父组件万一没传 `status`，只要进度 `ratio > 0` 就按「在读」渲染，不会退回「未读」。

### 未分类的位置

- **修改** 「未分类」从分类行**末尾**移到「全部」后面第二个位置，并用虚线框与普通分类区分，一眼能认出「这是没有归类的书」，而不是一个奇怪的分类名。

## 2026-11-10 · v0.2.9 书架状态联动 / 分类弹窗重做

### 书架状态为什么不联动

- **修复（根因）** 书架从来没给书卡传过 `status`，只传了 `ratio`。书卡里 `status` 是 `undefined`，所以不管里面读到哪，外面永远按「未读」渲染。现在传了。
- **修复** 同一本书有多种格式副本时，阅读进度可能记在**副本 id** 上，而书架只查主 id。新增 `progressOf(group)`：主 id 没有就依次查所有副本，筛选计数、继续阅读卡、书卡状态、进度百分比统一走它。
- **修复** 首页「继续阅读」卡的进度同理，改为查主 id + 副本。

### 分类弹窗：定位和外观一起修

- **修复（根因）** 弹窗渲染在工作台的 `motion.div` 里，父级带 `transform`，`position: fixed` 会相对它定位——所以弹窗位置会偏、会「整体不对劲」。改用 `createPortal` 挂到 `document.body`。
- **重做** 外观：去掉左上角的大图标块和两行说明，改成「分类管理 + 一句副标题 + 右上关闭」的干净头部；列表行 44px，悬停才浮出「改名 / 删除」；底部新增区改成灰底条，输入框加回描边，颜色点与添加按钮同一行。
- **修改** 删除按钮的确认文案从「确认删除」缩为「确认？」，避免撑开行宽。

### 笔记导出弹窗

- **修复** 上一版只加了状态没渲染 JSX，「导出全部笔记」点了没反应。现在补成独立组件 `ExportNotesDialog`，同样用 Portal 挂到 body。

## 2026-11-10 · v0.2.7 目标随便填 / 状态实时同步

- **新增** 今日目标改成可输入：点分钟数弹出面板，1–600 分钟随便填，附 5/10/15/20/30/45/60 快捷值；最小值从 5 分钟放宽到 1 分钟。
- **修复** 阅读页更新进度时只写磁盘和阅读器自己的状态，没有同步回书架缓存——所以标记读完退出后，书架仍显示未读。现在打开、滚动、标记读完、取消读完都会同步，退出即准。
- **修改** 文案统一为「阅读」：书架顶部的「接着读」、首页继续卡上的「翻开」全部改掉。
- **修改** 「管理分类」从分类行末尾挪到工具栏，和「导入书籍」并排。

## 2026-11-10 · v0.2.8 两套分类彻底分开 / 笔记导出

### 书籍分类和笔记分类，现在是两个弹窗

- **修改** 原来是一个带页签的侧边抽屉，两套分类挤在一个面板里，容易让人以为它们是一回事。现在拆成两个**独立的居中弹窗**：
  - **书籍分类**：只有名字和书本数量，没有颜色；
  - **笔记分类**：每条带自己的色点，可以换色，颜色仍然全局唯一。
- **修改** 弹窗样式重做：顶部图标 + 标题 + 一句说明 + 右上关闭，中间是可滚动的列表，底部是固定的「新增」区。列表行悬停才显形改名/删除，视觉更干净。
- **修改** 入口各自独立：书架（以及书籍详情页）打开的是书籍分类；笔记页右上打开的是笔记分类。

### 笔记导出：从「复制到剪贴板」变成真正的文件

- **新增** 「导出全部笔记」弹窗，两种方式：
  - **一个 Markdown 文件**：按书分组、按章节分段，带原文引用、笔记正文、分类与日期，默认存到「文档」；
  - **每条笔记一个文件**：选一个文件夹，每条存成单独的 `.md`，文件名是「书名-章节-标题」，重名自动加序号。
- **新增** 主进程 `note:exportAll` 接口，导出后返回文件数，成功会提示「已导出 N 条笔记」；选文件夹时自动打开该目录。
- **删除** 原来的「复制全部笔记」按钮和前端自己拼 Markdown 的代码，避免两套导出逻辑各说各话。

## 2026-11-10 · v0.2.6 重置一步到位 / 细节修整

### 重置不要再问第二遍

- **修改** 计时「重置」从两步确认改为**点一下就重置**，按钮文案从「重置本次 / 再点一次」改回「重置」，重置后给一句 toast 确认。计时本来就是随时可以重来的东西，多一次确认只是添堵。

### 修掉一个点了就崩的 bug

- **修复（严重）** 设置 store 的方法叫 `update`，但分类面板和笔记编辑器里写成了 `updateSettings`。`vite build` 不做类型检查，所以构建一路绿灯，**但点「添加分类 / 新建分类」会直接抛异常**。已改为 `update`，并单独跑了一次 `tsc --noEmit` 全量类型检查确认干净。

### 读完状态收尾

- **新增** 阅读页顶部「已读完」提示条：可以直接**取消读完**，也可以点 × 收起，不会一直挡着正文。
- **修改** 提示条出现条件从「≥96% 且未读完」改为「≥96% 或 已读完」，已读完的书也能在书里直接改回来。

### 文案与状态

- **修复** 书卡右上角：打开过但还没往下翻的书，之前显示「未读」，现在显示「在读」。
- **修复** 数据面板「重置只清空本次计时，今天的累计会保留」与实际行为不符，改为「重置会把这本书今天的阅读时间清零，不计入任何累计」。
- **新增** 设置面板快捷键表补上 `Ctrl + O 导入书籍`。

### 分类与笔记

- **新增** 书籍详情页分类区加「管理分类」入口，不用退回书架才能改名或删除。
- **修复** 笔记页筛选的分类被删除后，筛选条件会悬空导致列表空白，现在自动回到「全部」。
- **修复** 新建分类时若选中的颜色已被别的分类占用（比如刚删了一个分类、色池变了），会自动落到仍然空闲的颜色上，不会写出重复颜色。

### 导入

- **新增** 导入失败的弹窗：文件被占用或没有读取权限时，提示关掉占用它的软件或把书复制到「文档」再试。
- **新增** 导入成功后自动切回书架，新书立刻在眼前，不用自己再点一下。
- **修改** 正在读取文件时，点遮罩不会把弹窗关掉。

## 2026-11-10 · v0.2.5 导入统一入口 / 结果提示

### 只剩一个「导入书籍」

- **删除** 书架网格末尾的「添加一本书」卡片 —— 和导入是同一件事，重复。
- **删除** 书架工具栏「导入书籍」旁边的文件夹小图标 —— 两个按钮并排不好看，也没必要。
- **删除** 空书架状态的「导入文件夹」按钮。
- **统一** 全文案只剩「导入书籍」一个说法，所有入口（书架工具栏、顶栏加号、空书架、首页空态、Ctrl+O）都打开同一个弹窗。

### 点一下，先问你从哪儿导

- **新增** 导入弹窗：两张卡片，**选择文件** / **选择文件夹**，各自带一句说明（文件可多选；文件夹里的书会一起进来并自动合并多格式）。选完才跳系统对话框，不再"先弹文件框、取消又弹文件夹框"。

### 导完给一句明白话

- **新增** 结果弹窗分四种：
  - **这里是空的**：扫到 0 个文件，提示可能是选错位置或书在更里层，让他再检查路径；
  - **这些书已经在架子上了**：扫到了文件但一本没新增；
  - **已导入 N 本书**：正常结果；
  - **导入了 N 本，但这里不止一本书**：列出前 6 个不同的书名，说明如果它们本该是同一本书的几种格式，多半是文件名不一致（多了「校对版」「最终版」之类），所以没能合并成一本。
- **修改** 后端 `library:import` 额外返回 `scanned`（本次扫到几个文件）和 `titles`（本次扫到的不同书名），结果提示才有依据。
- **确认** 书名取自**文件名**（去扩展名、去 `[标签]`），不是文件夹名。

## 2026-11-10 · v0.2.4 导入修复 / 入口统一 / 项目瘦身

### 导入：单本书为什么一直进不来

- **修复（核心）** `scanForBooks` 只会遍历目录，把用户选中的**单个文件**也当成目录去 `readdirSync`，直接抛错跳过。所以「导入文件夹」能用、「导入书籍」永远没反应。现在文件走文件、目录走目录，两条路都能收。
- **修复** `library:import` 以前把文件路径也写进 `libraryDirs`（那是目录列表），导致扫描器每次都在一个"文件目录"上失败。现在只有真正的文件夹才进 `libraryDirs`，单文件只参与本次导入。
- **新增** 单次导入的文件会作为额外扫描路径并入本次扫描，不需要重启或手动刷新。
- **修复** 导入完成立刻回写 `books` 并提示「已导入 N 本书」，书马上出现在书架上；重复导入提示「这些书已经在书架上了」。
- **修复** 取消文件选择后不再自动弹第二个「选文件夹」对话框。

### 入口：只留一个名字，只留一个位置

- **修改** 顶栏的「导入书籍」按钮移除，导入入口只保留在书架里。
- **修改** 书架工具栏右侧：主按钮 **导入书籍**（选文件，可多选），右边一个小文件夹图标 = **导入整个文件夹**（文件夹里的多种格式会一起进来并自动归并成一本书）。
- **修改** 空书架状态：`导入书籍` + `导入文件夹` 两个按钮，不再是只有「选择书籍文件夹」。
- **统一** 全文案统一为「导入」，不再出现「添加书籍」。

### 清理

- **删除** 历次打包残留：`out-app2`（466MB）、`out-dir`、`out-final`、`out-final2`、`out-polish`、`out-release`、`out-release2`、`out-test`、`out-v2`、`out-v3b`、`release`、`dist-package`、`_empty`、`generated-images`、旧绿色版 `墨栖-v0.1.0` / `墨栖阅读器` / `墨栖阅读器-分页版`、`启动墨栖.bat`、`清理残留.bat`、`scripts/make-icon.js`（旧的逐像素图标脚本，误跑会覆盖现有图标）。
- **结果** 项目体积 1.5GB → 763MB。剩余约 79MB 是旧目录里的 `app.asar` 被系统句柄占用，需要重启电脑后才能删掉。
- **保留** `负动产时代_9787518083008/`：这是书库里一本书的实际来源文件，删了那本书会打不开。

## 2026-11-10 · v0.2.3 分类可管理 / 笔记独立页 / 返回保留位置

### 分类：从「只能加」变成「能管」

- **新增** 分类管理面板（书架分类行右侧「管理分类」、笔记页右上「管理分类」），两套分类分页签：
  - **改名**：书籍分类改名会同步到所有书；笔记分类改名会同步到已有笔记
  - **删除**：只去掉分类本身，书和笔记都保留（内容退回未分类）
  - **新增**：输入名字即可，书籍分类和笔记分类统一入口
- **新增** 笔记分类 = 名字 + 颜色。默认「想法 / 金句 / 疑问 / 资料 / 感想」，颜色池从 4 色扩到 **8 色**（新增绯红、青碧、紫檀、石青）。
- **新增** 颜色唯一约束：一个分类占一种颜色，已被占用的颜色在选择器里置灰不可选；后端 `category:setNoteColor` 同样做了兜底校验，不会出现两个分类同色。
- **修改** 写笔记时的「归类」从写死的四个词改为读取分类配置，每个胶囊带自己的色点；新增「＋ 新建分类」，可以当场起名、挑一种空着的颜色。

### 笔记：点开是一条完整的页面

- **新增** 笔记独立详情页：书名 / 章节 / 时间在最上，原文引文用衬线大字排，笔记正文独立成段，底部有分类标签和「回到原文位置」按钮。不再是一点就跳回书里。
- **新增** 面包屑「笔记 / 书名」，可逐级返回；左侧导航随时可用。
- **修改** 笔记页筛选去掉「按颜色」那一行（颜色只是分类的记号，不单独作为筛选维度），改为**按分类筛选**：每个分类带自己的色点并显示条数，另有「N 种分类」提示。
- **修改** 笔记概览增加「种分类」统计；分类标签也带上色点，扫一眼就知道这条属于哪类。
- **保留** 按书筛选、搜索笔记 / 书名 / 章节。

### 细节

- **修改** 从书籍详情返回书架，**回到原来那一行**，不再被甩回顶部。每个视图（书架 / 笔记 / 统计 / 详情）各自记住滚动位置。
- **修改** 详情页主按钮统一为「阅读」：未读、在读、读完都是这一个词，不再出现「再读一遍 / 继续阅读 / 打开这本书」三种说法。
- **新增** 高亮色补充 4 种主题变量与阅读页 `.hl[data-color]` 规则，新分类的颜色在正文里同样能正确着色。

## 2026-11-09 · v0.2.2 目录任意层级 / 读完状态锁定 / 统计口径

### 目录：层数不再写死，第四层也不会丢

- **修复** `TocTree` 原来只画三层（章 → 节 → 小节），第四层起直接不渲染。改为递归渲染，**目录有几层就画几层**，每层都能单独折叠、单独跳转。
- **修复** 缩进不再由固定 class 决定（25px / 36px 两档），改为按层级 `padding-left: depth × 13px`，层数再深也不会挤在一起。
- **修复** 目录面板默认把小节整层藏起来（`showSubsections=false`），必须手动点「展开 N 节」才看得见。这本书 9 章 + 26 节 + **107 个小节**，等于默认少了一整阶。现在打开目录就是完整层级，按钮改成「收起层级 / 展开全部 N 项」。
- **新增** 层级视觉：第 0 层 12px/500 主色，第 1 层 12px 次色，第 2 层 11.5px 三级色，第 3 层及更深 11px 并淡化，一眼看出谁在谁里面。
- **修复** 当前节点所在路径的每一级父级都会自动展开，深层高亮不会被折叠藏住。

### 阅读状态：读完就锁住，只有你能取消

- **修复（核心 bug）** 滚动保存进度时，`patchProgress` / `setMark` 重建了一个新的 `Progress` 对象，却没有带上 `finished` / `finishedAt`。结果就是：**标记读完后，只要打开书翻一下，标记就被抹掉，退回「在读」甚至「未读」。** 改为继承原进度字段。
- **修改** 「在读」的判定从 `ratio > 0` 改为 `openedAt`：只要在软件里打开过这本书就算在读，不必真的往下翻。`Progress` 新增 `openedAt`，每次打开书时写入。
- **修改** 状态规则固定为三条：从未打开 = 未读；打开过 = 正在阅读；用户明确标记 = 已读完，且**永久保持**，再翻、再看都不会变，只有点「取消『已读完』」才回到在读。
- **修改** 取消读完时补写 `openedAt`，不会掉回「未读」。
- **修改** 详情页入口按钮按状态区分：`打开这本书`（未读）/ `继续阅读`（在读）/ `再读一遍`（读完）；标记按钮改为 `标记为已读完` / `取消「已读完」`，语义不再含糊。

### 统计：去掉「最近 56 天」，补上「全部」

- **修改** 统计区间从 `7 / 30 / 56 天` 改为 `最近 7 天 / 最近 30 天 / 全部`。「全部」= 从第一次记录到今天，不再有莫名其妙的 56 天。
- **新增** 累计阅读时长：无论切到哪个区间，都能看到「累计 X · 在架 N 本」。
- **新增** 读过 / 读完本数：按去重后的书统计，读过 = 打开过或标记过，读完 = 明确标记过。
- **修改** 「读书天占比」在「全部」区间按从第一条记录到今天的实际跨度计算，不再除以固定天数。
- **修改** 首页统计卡补上「共 N 本 · 读完 N 本」；「正在读」改用统一的状态判定，刚打开还没翻页的书也算在读。
- **修改** 首页「继续阅读」卡改为按最近打开时间取，不再依赖进度百分比。

## 2026-11-09 · v0.2.1 目录精准落点 / PDF 排版重做 / 月窗图标

### 目录：点哪一级，亮的就是哪一级的标题

根因不在渲染，在**解析阶段的索引错位**：`toBook` 会删掉两种块——第一章开头的版权页（这本书删了 7 块）、章首与章名重复的标题块（每章 1 块）。正文因此整体前移，但目录锚点还是按删除前的下标记录的。于是每个目录项都向后偏一格：点二级，亮到三级标题；点三级，亮到正文段落。

- **修复** 删块时同步回推目录锚点（版权页偏移 + 重复标题偏移分别计算）。
- **修复** 章级目录项锚到「章标题」本身：`ChapterView` 的 `<h2>` 补 `id="{chapterId}#title"`，`buildTocTree` 登记该锚点，跳转与呼吸高亮直接作用在标题上，不再亮到下面的第一段正文。
- **新增** 章标题的呼吸高亮样式：底色 + 柔和外扩光环，2 秒淡出，只作提示、不产生任何标记、不改变布局。
- **实测** 这本书 142 个目录项：90 个非章首项，**90 个精确落在对应的 `<h2>/<h3>` 标题块上（100%）**；章级项全部落在章标题。

### PDF：把「字体忽大忽小、空白忽多忽少」的根子挖出来

- **修复（最严重）** PDF 文字层里大量字符是**康熙部首**（`⽇ ⼀ ⾦ ⽤ ⾏`，U+2E80–U+2FDF），不是正常汉字。字体没有这些字形，显示时大小、粗细全乱，这就是「字体出问题」的真正原因。现在只对部首区与兼容汉字区做 NFKC 归一（`⽇→日`、`⾦→金`），**不动全角标点**——整串 NFKC 会把 `，：；！？①②` 压成半角，中文排版会毁掉。
- **修复** 行内空格判断改用真实 `item.width`。原来用「字数 × 字号 × 0.55」估算，中文是全角、估算偏小，每个片段都被误判成需要空格，正文被撑得到处是缝。
- **修复** 段间距改用**全书正文行距中位数**做基准（这本书 18），原来是「平均字号 × 1.9 = 28.5」，而实际段间距是 22.5 —— 阈值永远够不着，多段被粘成一段。标题行按字号缩放行距阈值，避免两行标题被拆开。
- **修复** 段落切分改为**整本连续处理**。原来按页单独切，跨页续接逻辑从未生效，每页第一行都被硬切成新段。
- **新增** 按字号相对正文的比例分级：≥1.7 倍 h1、≥1.28 倍 h2、≥1.1 倍 h3、≤0.86 倍 caption（脚注），并在纯文本里保留 `①②` 上标注释号，自动并回前一段。
- **新增** 书前目录页识别：连续成页的短行、几乎不带句末标点（≥12 行且 80% 满足）判为目录页并剔除。这本书前言从 158 段降到 18 段，不再把一整页目录条目塞进正文。
- **新增** PDF 同页多级目录：outline 解析同时取页内纵向坐标，按 (页, y) 切章，同一页上的二级 / 三级标题各自独立成节，不再被「同页去重」吃掉。
- **实测** 192 页 PDF：1.8 秒解析，143 章，部首字符 0 残留，正文 778 段全部为正常中文与全角标点。

### 图标：换成「月窗」这一枚

- **修改** 应用图标改为墨绿底 + 米白月窗 + 细金环 + 竹影落在书页上，去掉生成图右下角的水印、统一 21.5% 圆角。
- **修改** `build/icon.png`、`build/icon.ico`（16/24/32/48/64/128/256 七档）、`src/assets/logo.png`（256px）、打包版 `resources/icon.ico` 四处同步为同一张图。
- **实测** exe 图标写入成功，窗口 / 任务栏 / 左上角品牌区与 exe 完全一致。

## 2026-11-09 · v0.2.0 记笔记弹窗 / 导航常驻 / 图标重绘

- **新增** 点段落 →「写笔记」打开统一弹窗：**整段 / 选句子**两个页签。
  - 「选句子」里可切 **单选一句 / 多选几句**，多选时逐句勾选，底部实时显示「已选 N 句」
  - 多选支持不相邻的句子（比如第 1 句和第 3 句连成一条笔记），保存后分别高亮
  - 「整段」页签直接展示段落全文，确认即整段高亮
- **修复** 进入书籍详情后左侧功能按钮失效：现在点任意导航项会先退出详情页，随时可用。
- **修改** 顶栏面包屑去掉多余的「我的阅读」，只保留当前层级；详情页显示「书架 / 书名」，书架可点返回。
- **修改** 目录层级三重区分：一级 13.5px/600、二级 12.5px/500 缩进 20px、三级 12px/400 缩进 40px，并加短横引导线，一眼看清从属关系。
- **重绘** 应用图标：摊开的书改为**三层堆叠书页**（有厚度与层次），深墨绿径向渐变底，金色书签，中缝上方三点微光。左上角品牌区同步使用同一张图。

## 2026-11-09 · v0.1.9 段落三选一 / 分类全展示 / 目录精锚点

- **新增** 点段落不再"一点就标记"，而是浮出三选一胶囊：**读到这 / 整段笔记 / 选一句**。
  - 「读到这」= 原来的读到此处标记，可再次点击取消
  - 「整段笔记」= 以整段为引用写笔记
  - 「选一句」= 把段落按句号问号切成句子，逐句列出让你挑，挑中哪句就只高亮哪句
- **新增** 句子笔记与整段笔记视觉分离：**句子用彩色下划线，整段用底色**，扫一眼就知道记的是句还是段。
- **修改** 书架分类行展示**全部分类**（含 0 本的，淡化显示），并补「全部 N」「未分类 N」；点任一分类即筛出该类书籍。
- **修改** 目录每一级都带精确段落锚点（`c#index`），一级 / 二级 / 三级点击都能落到具体段落；跳转后的定位提示加强为「底色 + 左侧竖线」2 秒淡出，只作提示、不产生任何标记。
- **修改** 左上角品牌区改用应用图标本身（`src/assets/logo.png`），与 exe 图标、任务栏图标完全一致。

## 2026-11-09 · v0.1.8 动画流畅度根治 + 书籍分类

### 动画卡顿的四层原因（全部修掉）

1. **首恶：GPU 被关掉了。** 早先为了修启动崩溃加了 `app.disableHardwareAcceleration()`，整个界面退化成 CPU 软件光栅化——不是特效不够好，是根本没有硬件合成。沙箱和 GPU 是两件事，之前混为一谈，白白牺牲了流畅度。现已恢复硬件加速（实测打包版 `exit=124` 正常）。
2. **粒子每帧都在造对象。** 190 个粒子 × 每帧 1 次 `createRadialGradient`，每秒新建上万个 CanvasGradient。改为预渲染光晕 sprite + `drawImage` + `lighter` 混合，每帧只有贴图绘制。
3. **全屏 `backdrop-filter: blur()`。** 弹层遮罩整屏模糊，是合成层最贵的操作。改为径向渐变实色遮罩，观感接近、开销归零。
4. **动画没进合成层。** 卡片补 `translateZ(0)` + `will-change`，过渡只走 `transform / opacity`。

### 新增书籍分类

- 预置 12 个分类：文学 / 历史 / 哲学 / 政治 / 经济 / 社科 / 科技 / 心理 / 艺术 / 传记 / 科普 / 生活。
- 详情页新增「分类」区：多选胶囊、选中带勾、右侧「新建分类」输入框（回车或点＋即可添加，自动进全局分类表）。
- 书架新增分类筛选行（带每类书数），书卡显示最多 2 个分类标签。
- `BookMeta.categories` 随书持久化，重新扫描不会丢。

## 2026-11-09 · v0.1.7 阅读状态三态 / 读完庆祝 / 图标修复

- **修复（重要）** 窗口与任务栏图标一直是 Electron 默认图标：`BrowserWindow` 从来没传过 `icon`，只改了 exe 资源没用。现在显式指定 `icon`，并在打包时把 `build/icon.ico` 放进 `resources/`。
- **新增** 阅读状态三态：`未读`（一页没翻）/ `在读`（有进度）/ `读完`（仅用户手动标记）。判定逻辑抽到 `src/lib/reading.ts`，书架筛选、详情页标签、统计口径统一走它。
- **修改** **翻到最后一页不再自动算读完**——必须用户自己点「标记为已读完」。阅读页读到 96% 时顶部浮出「快读完了？标记为已读完」。
- **修复** 「移回在读」后状态正确回到「在读」，并把进度收回到 98%，不再出现「100% 却没读完」的矛盾。
- **新增** 读完庆祝：金色粒子 + 暖白卡片，显示《书名》、笔记条数、陪伴时长、翻开天数、「这是你今年读完的第 N 本书」，以及一句鼓励。
- **修改** 面包屑可逐级点回去：`我的阅读 / 书架 / 书名`，每一级都是可点按钮，不必翻到最上面。
- **修改** 详情页状态区改为「EPUB · 读完 · 已完成」三枚标签，各自语义清晰。

## 2026-11-09 · v0.1.6 真正可运行的 exe + 目标达成动画

**终于能双击运行了。** 排查出三层原因，逐个击破：

1. **Electron 沙箱初始化失败** → 窗口刚建好进程就退出（exit=3）。加 `no-sandbox` / `disable-gpu-sandbox` 后正常。
2. **electron-builder 产出的 node_modules 含硬链接**，本机 Electron 读不了 → 用逐文件 `copyFileSync` 实体化复制（`cpSync` / `robocopy` 都会保留链接，无效）。
3. **中文目录名 / 本项目目录**下 Electron 无法启动 → 绿色版输出到 `E://vibecoding//Moqi`（项目外、纯英文路径）。

- **新增** `npm run pack`：一条命令完成 构建 → electron-builder → 写图标 → 实体化复制 → 清理，直接产出可双击的绿色版。
- **新增** 启动自检日志 `%APPDATA%/moqi-reader/boot.log`，以后启动异常可精确定位卡在哪一步。
- **新增** 每日目标达成动画：全屏星光粒子 + 暖白卡片「今天的阅读目标，完成了」，6 秒后自动淡出；同一天只放一次，**手动重置后可重新触发**。
- **新增** `stats:resetBookToday`：重置计时现在会真正撤销「今天 · 这本书」的阅读时长，并把今日累计退回去，而不是只清本次会话。
- **重做** 应用图标：深墨绿底 + 摊开的书页 + 金色书签，带文字暗纹，超采样绘制边缘平滑。
- **修改** 头部文案去重（不再出现「1 分钟 · 今天已读 1 分钟」）。

## 2026-11-09 · v0.2.0 记笔记弹窗 / 导航常驻 / 图标重绘

- **新增** 点段落 →「写笔记」打开统一弹窗：**整段 / 选句子**两个页签。
  - 「选句子」里可切 **单选一句 / 多选几句**，多选时逐句勾选，底部实时显示「已选 N 句」
  - 多选支持不相邻的句子（比如第 1 句和第 3 句连成一条笔记），保存后分别高亮
  - 「整段」页签直接展示段落全文，确认即整段高亮
- **修复** 进入书籍详情后左侧功能按钮失效：现在点任意导航项会先退出详情页，随时可用。
- **修改** 顶栏面包屑去掉多余的「我的阅读」，只保留当前层级；详情页显示「书架 / 书名」，书架可点返回。
- **修改** 目录层级三重区分：一级 13.5px/600、二级 12.5px/500 缩进 20px、三级 12px/400 缩进 40px，并加短横引导线，一眼看清从属关系。
- **重绘** 应用图标：摊开的书改为**三层堆叠书页**（有厚度与层次），深墨绿径向渐变底，金色书签，中缝上方三点微光。左上角品牌区同步使用同一张图。

## 2026-11-09 · v0.1.9 段落三选一 / 分类全展示 / 目录精锚点

- **新增** 点段落不再"一点就标记"，而是浮出三选一胶囊：**读到这 / 整段笔记 / 选一句**。
  - 「读到这」= 原来的读到此处标记，可再次点击取消
  - 「整段笔记」= 以整段为引用写笔记
  - 「选一句」= 把段落按句号问号切成句子，逐句列出让你挑，挑中哪句就只高亮哪句
- **新增** 句子笔记与整段笔记视觉分离：**句子用彩色下划线，整段用底色**，扫一眼就知道记的是句还是段。
- **修改** 书架分类行展示**全部分类**（含 0 本的，淡化显示），并补「全部 N」「未分类 N」；点任一分类即筛出该类书籍。
- **修改** 目录每一级都带精确段落锚点（`c#index`），一级 / 二级 / 三级点击都能落到具体段落；跳转后的定位提示加强为「底色 + 左侧竖线」2 秒淡出，只作提示、不产生任何标记。
- **修改** 左上角品牌区改用应用图标本身（`src/assets/logo.png`），与 exe 图标、任务栏图标完全一致。

## 2026-11-09 · v0.1.8 动画流畅度根治 + 书籍分类

### 动画卡顿的四层原因（全部修掉）

1. **首恶：GPU 被关掉了。** 早先为了修启动崩溃加了 `app.disableHardwareAcceleration()`，整个界面退化成 CPU 软件光栅化——不是特效不够好，是根本没有硬件合成。沙箱和 GPU 是两件事，之前混为一谈，白白牺牲了流畅度。现已恢复硬件加速（实测打包版 `exit=124` 正常）。
2. **粒子每帧都在造对象。** 190 个粒子 × 每帧 1 次 `createRadialGradient`，每秒新建上万个 CanvasGradient。改为预渲染光晕 sprite + `drawImage` + `lighter` 混合，每帧只有贴图绘制。
3. **全屏 `backdrop-filter: blur()`。** 弹层遮罩整屏模糊，是合成层最贵的操作。改为径向渐变实色遮罩，观感接近、开销归零。
4. **动画没进合成层。** 卡片补 `translateZ(0)` + `will-change`，过渡只走 `transform / opacity`。

### 新增书籍分类

- 预置 12 个分类：文学 / 历史 / 哲学 / 政治 / 经济 / 社科 / 科技 / 心理 / 艺术 / 传记 / 科普 / 生活。
- 详情页新增「分类」区：多选胶囊、选中带勾、右侧「新建分类」输入框（回车或点＋即可添加，自动进全局分类表）。
- 书架新增分类筛选行（带每类书数），书卡显示最多 2 个分类标签。
- `BookMeta.categories` 随书持久化，重新扫描不会丢。

## 2026-11-09 · v0.1.7 阅读状态三态 / 读完庆祝 / 图标修复

- **修复（重要）** 窗口与任务栏图标一直是 Electron 默认图标：`BrowserWindow` 从来没传过 `icon`，只改了 exe 资源没用。现在显式指定 `icon`，并在打包时把 `build/icon.ico` 放进 `resources/`。
- **新增** 阅读状态三态：`未读`（一页没翻）/ `在读`（有进度）/ `读完`（仅用户手动标记）。判定逻辑抽到 `src/lib/reading.ts`，书架筛选、详情页标签、统计口径统一走它。
- **修改** **翻到最后一页不再自动算读完**——必须用户自己点「标记为已读完」。阅读页读到 96% 时顶部浮出「快读完了？标记为已读完」。
- **修复** 「移回在读」后状态正确回到「在读」，并把进度收回到 98%，不再出现「100% 却没读完」的矛盾。
- **新增** 读完庆祝：金色粒子 + 暖白卡片，显示《书名》、笔记条数、陪伴时长、翻开天数、「这是你今年读完的第 N 本书」，以及一句鼓励。
- **修改** 面包屑可逐级点回去：`我的阅读 / 书架 / 书名`，每一级都是可点按钮，不必翻到最上面。
- **修改** 详情页状态区改为「EPUB · 读完 · 已完成」三枚标签，各自语义清晰。

## 2026-11-09 · v0.1.6 真正可运行的 exe + 目标达成动画

**终于能双击运行了。** 排查出三层原因，逐个击破：

1. **Electron 沙箱初始化失败** → 窗口刚建好进程就退出（exit=3）。加 `no-sandbox` / `disable-gpu-sandbox` 后正常。
2. **electron-builder 产出的 node_modules 含硬链接**，本机 Electron 读不了 → 用逐文件 `copyFileSync` 实体化复制（`cpSync` / `robocopy` 都会保留链接，无效）。
3. **中文目录名 / 本项目目录**下 Electron 无法启动 → 绿色版输出到 `E:ibecoding\Moqi`（项目外、纯英文路径）。

- **新增** `npm run pack`：一条命令完成 构建 → electron-builder → 写图标 → 实体化复制 → 清理，直接产出可双击的绿色版。
- **新增** 启动自检日志 `%APPDATA%/moqi-reader/boot.log`，以后启动异常可精确定位卡在哪一步。
- **新增** 每日目标达成动画：全屏星光粒子 + 暖白卡片「今天的阅读目标，完成了」，6 秒后自动淡出；同一天只放一次，**手动重置后可重新触发**。
- **新增** `stats:resetBookToday`：重置计时现在会真正撤销「今天 · 这本书」的阅读时长，并把今日累计退回去，而不是只清本次会话。
- **重做** 应用图标：深墨绿底 + 摊开的书页 + 金色书签，带文字暗纹，超采样绘制边缘平滑。
- **修改** 头部文案去重（不再出现「1 分钟 · 今天已读 1 分钟」）。

## 2026-11-09 · v0.1.5 书籍详情页 / 笔记分类 / 目录层级

- **新增** 书籍详情页（`BookDetail`）：点击书架任意一本书先进入详情，而不是直接翻开。
  - 封面、书名、作者、出版社、字数、章节数、格式徽标、在读百分比
  - 四个指标：阅读进度（带进度条）、累计阅读时长、笔记条数、最近打开日期
  - 「继续阅读 / 开始阅读」+「标记为已读完 / 移回在读」
  - 「选择版本」四张卡（EPUB / MOBI / PDF / TXT），显示文件体积与选中态，默认沿用上次读的格式，点击即切换并保留进度
  - 「上次标记」原文摘录
- **新增** 手动「已读完」：`Progress.finished` / `finishedAt`，可在软件外读完后回来标记；书架筛选的「读完 / 在读 / 未读」全部改用该状态判断。
- **新增** 笔记分类：`Note.category` / `Note.title`。
  - 编辑器新增「给这条笔记取个名字」输入框与「未分类 / 金句 / 疑问 / 资料 / 感想」归类胶囊
  - 笔记页新增分类筛选行（带每种分类的条数），卡片显示分类标签与标题
- **修改** 目录默认展开策略：从「只展开当前章」改为「展开当前所在位置的整条路径」，一打开就能看到 章 → 节 → 小节 三层并落在正读的段落上；移除每行右侧的条目计数（视觉噪音）。
- **新增** `stats:books` 接口：按书返回累计阅读秒数与笔记条数，供详情页与统计使用。
- **清理** 删除 `out-app` 等打包残留，项目稳定在约 760MB；15 个被系统锁定的空壳目录需用 `清理残留.bat`（重启后）清掉。

## 2026-11-09 · v0.1.4 启动方式修复与深度清理

- **修复** `启动墨栖.bat` 打不开：原文件含中文注释与 `chcp 65001`，cmd 按 GBK 解析时块语句匹配错乱，双击即闪退。改为**纯 ASCII 内容**（`goto` 代替多行 `if` 块），并改用绝对路径 `"%~dp0."` 传参。实测启动稳定（4 个 Electron 进程）。
- **验证** 打包链路排查结论：同一份 `resources/app` 用 `node_modules/electron/dist/electron.exe` 加载正常（exit=124），但复制到 `win-unpacked` 后无论 asar 开关、签名开关、中英文名均 exit=3 —— 本机环境无法产出可运行的绿色版 exe，故交付方式定为 bat。
- **清理** 删除 `out-app`（332MB）、`_待删除`、`.memsearch`，项目从 3.4GB → 约 760MB。
- **说明** 15 个残留空壳目录（每个含一个被系统锁定的 `app.asar`）无法由程序删除，已提供 `清理残留.bat`；重启后锁释放即可清除。

## 2026-11-09 · v0.1.3 收尾修复与清理

- **修复** 首页「阅读节奏」卡：右侧改为「小字在上、大字在下」，与左侧 kicker+标题同构，视觉基线终于对齐。
- **修复** 面板内容少时中间留大片空洞 —— `.ws-panel` 改为纵向 flex，底部动作条/提示 `margin-top: auto` 贴底，留白均匀分布。
- **修复** `electron-builder.yml` 的 `dist/**` 在 Windows 下匹配不到目录内容（打出的 asar 只有 node_modules、应用白屏）→ 改为 `dist/**/*`，已用 `asar list` 验证 `\dist\index.html` 存在。
- **清理** 删除打包中间目录与临时解包目录，项目占用从 3.4GB → 761MB。
- **新增** `启动墨栖.bat`（直接运行源码，绕过本机打包限制）、`清理残留.bat`（一键清理被系统占用的残留目录）。
- **说明** 本机 `winCodeSign` 解压受权限限制、`app-builder` 复制二进制失败，绿色版 exe 无法稳定产出；源码运行验证正常，故交付方式改为 bat 启动。

## 2026-11-09 · v0.1.2 UI 精修（去拥挤）

用户反馈「细节不够美、比较拥挤」，逐屏截图排查后修正：

- **修复** 阅读页左侧导航默认展开、248px 挤压正文，导致正文偏右、整页失衡 → 改为默认收起（覆盖式抽屉），正文独占全宽居中。
- **修复** 顶栏「写笔记」按钮在 CSS 里**没有对应样式**（`.reader-compose-btn` 未定义），表现为无内边距的裸按钮 → 补齐胶囊样式（accent-soft 底、全圆角、13px 内边距）。
- **修改** 全局字号下限：47 处 `10px / 10.5px / 11px` 统一抬到 `11.5px / 12px`，消除"蚂蚁字"（三个样式表）。
- **修改** 工作台左栏 96 → 110px，导航项 gap 6 → 7、内边距加大，"阅读统计"不再贴边。
- **修改** 工作区内边距 `36/40/80` → `42/52/96`；卡片网格 gap `14/18` → `18/22`，解决"组内松、组间紧"。
- **修改** 今日目标卡重做：圆环 82 → 104px，中心只留百分比（27px + 小号 %），今日时长独立成行置于环下，不再和百分比挤在 60px 圆环内。
- **修改** 继续阅读卡：封面 86 → 92px，右列 196 → 152px，修正中部大面积空白与右端失衡。
- **修改** 统计卡数值 20 → 22px，标签/说明间距重排，三行信息不再挤压。
- **修改** 主标题强调色 `--accent` → `color-mix(accent 82%, text)`，浅底上不再发虚。
- **修改** 顶栏状态标签与按钮间距 8 → 10、标签右边距 6 → 14，右侧不再堆在一起。

## 2026-11-08 · v0.1.0 首页底部书架角落重排

- **修改** 首页「书架一角」不再用一整行网格硬塞书卡、导入卡和引文：新增 `.ws-strip-body`，左侧书卡 + 导入卡固定最大 170px、列距 24px，右侧引文独立成区；1–2 本时引文在右侧，与书架隔 32px、左侧 1px 竖线、内容居中；3 本以上隐藏引文。
- **修改** ≤860px 时书架角落改为上下结构，引文落到下方整行页脚；947×603 实测仍保持左右结构（左 364 + 右 351.2），引文两行居中，无横向溢出。
- **实测** 1320×824：书卡区 364×303.55，引文区 678.4×303.55；书卡与导入卡同高 255，引文不再贴着导入卡；首页底部无文本重叠。
- **构建** `npm run typecheck` + `npm run build` 通过：JS 416.69KB（gzip 132.71KB）、CSS 110.76KB（gzip 19.65KB），产物 `index-BbD9kxhR.js` / `index-I8RU2Kr2.css`。
- **绿色版** `墨栖阅读器-分页版/resources/app.asar` 更新为 3,119,111B（含 `index-I8RU2Kr2.css` / `index-BbD9kxhR.js`），冷启动首页正常。
- **牵连** `src/components/workspace/WorkspaceOverview.tsx`、`src/styles/workspace.css`、`docs/06 §7.11`、`docs/07 §2.2`、`docs/08` 第四轮实测与 W19。

## 2026-11-08 · v0.1.0 原生目录、通俗文案与整段笔记

- **修复** EPUB 目录层级被压平：`toc.ncx` 原生三层（章 → 节 → 小节）在解析时因锚点回溯到前一个标题而丢失二级；`snapToBlockStart` 改为包含锚点所在标签的 `html.slice(0, idx)`，无 content 的分组节点用第一个后代链接落点，章节切分不再 `uniq` 掉同位置目录项。`PARSE_VERSION` 6→7，强制旧缓存失效。
- **修改** 目录改为严格使用文件自带 NCX：`src/lib/toc.ts` 用 level 栈建父子，深度 1 为节、深度 ≥2 为小节；本书 31 章 / 142 条（9 章、26 节、107 小节）；目录面板显示 `9 章 · 26 节`、`展开 107 节`，默认展开当前章，当前处于「前言」等无子级根时展开第 1 章。
- **修改** 阅读页补显性笔记入口：顶栏新增带文字「写笔记」，以当前页第一段正文整段为引文；划词工具条的「写想法」改「写笔记」，编辑器 placeholder 改「写下你的笔记…」，笔记抽屉文案统一为「写笔记 / 导出笔记 / 留下笔记」。
- **修改** 界面名称通俗化（不改信息架构）：工作台导航 `总览/分析/足迹/偏好` → `首页/阅读统计/阅读记录/设置`；品牌与面包屑 `工作台` → `我的阅读`；分析页「活跃度/日均/书单偏好」→「读书天占比/平均每天/读得最多的书」；笔记页「复制全部 Markdown」→「复制全部笔记」；数据面板「分析模板」→「统计模板」；统计模板四卡改「今日小结 / 本周 / 这本书 / 我的笔记」，阅读页「本书今天/本书进度」改「这本书今天/这本书进度」。
- **修改** 书架卡片减负：百分比从格式行移到作者行右侧，格式 pill 单独一行，`.book-card-title` 13.5px、pill 行 gap 6 / margin-top 10；继续阅读卡「2 个版本已合并」简化为「2 个版本」，「同一本书的多个文件已合并」简化为「多个文件已合并」。
- **实测** 1320×824：打开书第 5/311 页；目录展开首章显示 5 个二级节及各自小节数，展开全部 142 行；点「突然变窄的人行道之谜」跳到第 7 页，正文以「碍事的空屋」h2 +「突然变窄」h3 开头；顶栏「写笔记」引文为整段正文。960×640：436 页，目录/笔记弹层/工作台均无横向溢出，写笔记按钮收成 38px 图标。
- **构建** `npm run typecheck` + `npm run build` 通过：JS 416.68KB（gzip 132.72KB）、CSS 109.84KB（gzip 19.48KB），产物 `index-Djq7HyGo.js` / `index-C1FCvoWa.css`。
- **绿色版** `墨栖阅读器-分页版/resources/app.asar` 更新为 3,118,188B（含 `index-C1FCvoWa.css` / `index-Djq7HyGo.js`）；冷启动进首页，打开书 5/311 页，原生目录 9 章 26 节，顶栏「写笔记」可见。
- **牵连** `electron/parsers/epub.ts`、`electron/parsers/index.ts`、`src/lib/toc.ts`、`src/components/reader/TocPanel.tsx`、`TocTree.tsx`、`TopBar.tsx`、`SelectionToolbar.tsx`、`NotesPanel.tsx`、`NoteEditor.tsx`、`src/pages/Reader.tsx`、`src/pages/Workspace.tsx`、`src/components/workspace/*`、`src/components/shelf/*`、`src/styles/*`、`docs/03/04/06/07/08`、`README.md`、`AGENTS.md`。

## 2026-11-08 · v0.1.0 工作台细节复核（第二轮）

- **修复** 今日目标环百分比偏右：`.ws-goal-visual` 的 `gap:18px` 与 `.ws-goal-center { margin-left:-82px }` 叠加，导致环内文字右移 18px；改为 `gap:0` 后 `52%`/`16 分钟` 严格居中于环心。
- **修改** 目标卡原生 select 外包 `.ws-goal-select-wrap`，补 12px chevron-down；箭头覆盖在 select 右侧，点击箭头区域也能展开。顶栏导入按钮改为 tonal，把唯一实心主按钮留给 hero「接着读」。
- **修改** 总览与书架继续阅读卡的 2px 进度线加全宽 `--line` 轨道，2% 时不再只剩孤立圆点；书架网格末尾补「添加一本书」虚线尾卡，格式 pill 提到 9.5px / 3×7。
- **修改** 分析页书单偏好底部补「按最近 N 天实际阅读时长统计」收口；笔记统计条右侧 16px quote 图标换成 27px 衬线 `“`，不再像数字「66」。
- **实测** 目标环 DOM：环 `x=974.8..1056.8`，百分比文本中心 `1015.8`，与环心误差 0；工作台叶子文本相交检测仍为 `[]`；1320/960 无横向溢出。
- **构建** `npm run typecheck` + `npm run build` 通过：JS 416.40KB（gzip 132.78KB）、CSS 109.03KB（gzip 19.36KB）。
- **绿色版** `墨栖阅读器-分页版/resources/app.asar` 更新为 3,115,967B（含 `index-DX7nFcNo.css` / `index-v4inFzbf.js`），冷启动总览正常，目标环居中、导入 tonal、书架尾卡可见。
- **牵连** `docs/06 §7.10/7.11`、`docs/07 §2.2/2.4/2.5/2.7.3`、`docs/08` 细节复核与 W16、`AGENTS.md` 构建指标。

## 2026-11-08 · v0.1.0 工作台排版与视觉打磨

- **修改** 工作台左栏 92→96px；导航标签 11.5→12px、副标 8.5→9.5px；顶栏左右内边距 30→40px，与 `.ws-view` 对齐，面包屑与页面标题左缘一致。
- **修改** 总览 hero：标题 `clamp(35px, 3.35vw, 46px)`、行高 1.34，副文 13.5px；右侧目标卡 302px、gap 44px；指标值 20px、标签 10px、说明 10px。
- **修改** 继续阅读卡：删除中间进度条/孤立圆点，百分比独立；进度改由卡片底边 2px 细线表达；书架内嵌视图同步，右栏 196/128px。
- **修改** 分析画像删除 170px「讀」水印；右侧统计拆成三格并加 1px 分隔线；≤1000px 横排。统一卡片标题 17.5px、报告正文 12.5px、元信息 ≥9.5px。
- **修改** 7 天/趋势图零值柱改为中性短线；7 天图高 158px，补「这周有 N 天翻开书」说明；最近笔记底部补入口提示。
- **修复** 工作台书架「全部书籍」重复的版本计数；分析页右侧统计与大字水印重叠；继续阅读 2% 时进度条只剩孤立圆点。
- **实测** 1320/960：`.ws-view` 叶子文本无重叠（矩形相交检测 `[]`）、无横向溢出；阅读页未改。
- **构建** `npm run typecheck` + `npm run build` 通过：JS 415.71KB（gzip 132.62KB）、CSS 106.75KB（gzip 19.07KB）。
- **牵连** `docs/06 §7.10/7.11/§8`、`docs/07 §2.1/2.2`、`docs/08 W1/W15`、`AGENTS.md` 构建指标。

## 2026-11-08 · v0.1.0 工作台（总览 / 书架 / 笔记 / 分析 / 足迹）

- **新增** 独立工作台作为启动页：左栏 92px + 顶栏 64px + 内容独立滚动；不再是“把功能都塞进阅读页”。五个分区：总览、书架、笔记、自我分析、阅读足迹；`Ctrl+1..5` 切换，返回阅读页时保留离开前的分区。
- **新增** 总览：问候、今日目标环（15/30/45/60/90 分钟，可改，不参与计时）、继续阅读、4 指标、7 天图、最近笔记、书架一角；书少时补引文卡，避免空洞。
- **新增** 全库笔记：按书分组，搜索摘录/想法/章节，颜色筛选，复制全部 Markdown；点击笔记通过 `OpenTarget` 打开对应书并高亮原文。
- **新增** 自我分析：7/30/56 天；阅读画像、14 天趋势、书单排行（同名副本合并）、四类分析模板（阅读节奏/专注画像/书单偏好/笔记习惯）与复制；36 周热力图。
- **新增** 阅读足迹：52 周年度热力图、四项统计、最近 24 天时间线；同一天同书副本合并为一条 chip。
- **新增** `Settings.dailyGoalMinutes?`（默认 30）；工作台冷启动主动 `useStats.init()`，今日累计不再显示 0。
- **重做** 书架嵌入工作台：去掉独立顶栏/概览；继续阅读、搜索/筛选/排序、格式 pill、版本徽标保留；格式并集与 `lastOpenedAt` 语义沿用。
- **修复** 工作台书架页头贴顶；总览/分析误用物理副本数（显示 2 本而 UI 合并 1 本）；52 周热力图溢出；热力格被拉成横条；月份标签重复；时间线同书副本重复。
- **实测** 1320×824：总览 1 本/2%/目标 51%；笔记开书定位 `c0#6` 并返回笔记分区；分析 30 天/1 本在架/四模板；足迹 52 周 `overflow=0`；冷启动今日 15 分钟；960×640：左栏 5 项 + 纸白/偏好可见，无横向溢出。
- **构建** `npm run typecheck` + `npm run build` 通过：JS 415.31KB（gzip 132.50KB）、CSS 106.25KB（gzip 18.97KB）。
- **牵连** `src/App.tsx`、`src/pages/Workspace.tsx`、`src/pages/Reader.tsx`、`src/pages/Shelf.tsx`、`src/lib/workspace.ts`、`src/lib/library.ts`、`src/styles/workspace.css`、`shared/models.ts`、`docs/01/02/03/05/06/07/08`、`AGENTS.md`、`README.md`。

## 2026-11-08 · v0.1.0 书架、导航、目录与分析模板升级

- **新增** 书架概览：书库数量、在读/读完/未读、今日时长；搜索书名/作者/出版社；在读/读完/未读筛选；最近/书名排序；继续阅读卡。
- **新增** 同一本书按标题+作者合并：2 条不同 id、4 种格式归并成 1 张卡，封面右上「N 个版本」，不删除原始数据。
- **新增** 格式 pill 常显：EPUB/MOBI/PDF/TXT 直接可见，点击切换 `library.switchVariant`，Toast 确认，不需要 hover/右键。
- **重做** 书架视觉：68px 顶栏、衬线大标题、概览大卡、继续阅读渐变卡、sticky 工具栏、168px 封面网格；960 下统计折成 2×2。
- **重做** 导航栏：品牌头「墨栖/阅读空间」、带 kicker 的当前书卡、计时卡、翻页/滚动切换、阅读分析入口；整栏可滚动，窄屏不再裁掉笔记。
- **重做** 目录：`TocPanel` 加当前阅读摘要（标题/百分比/进度条）和搜索；`TocTree` 支持 `query` 平铺命中、`data-read` 已读态、同章同名去重、层级时间线；默认只展开当前章。
- **新增** 分析模板：数据面板 424px，今日小结/本周复盘/本书档案/笔记回顾四卡切换；报告卡可复制，失败走 `execCommand` 兜底；本周复盘、笔记归属文案修正。
- **修复** 搜索结果同章同名节/小节重复；「读得最多的是日」改为「周日」；笔记回顾在本书 0、今日其他书有笔记时的矛盾文案。
- **修复** 短窗口（960×640）导航目录被挤成一条线：`.reader-nav-toc` 最小高度 168px，`.reader-nav` 整栏滚动；`max-height:720px` 下取消目录内层滚动。
- **修复** 重复条目合并后的格式边界：格式 pill 取所有副本 variants 的并集；点击只存在于另一副本的格式时，切换到真正持有该格式的副本，并更新 `lastOpenedAt` 让合并卡选中它，避免“点了没反应/打开错文件”。
- **实测** 1320×824：书架 1 张合并卡 + 4 个格式 pill；目录默认 17 行/展开 117 行，搜「税」12 条去重命中；四模板切换与复制；导航 248px 不重排正文，时钟秒跳；960×640：书架 2×2 统计、阅读 412 页、导航 282px 抽屉且无底栏溢出。
- **构建** `npm run typecheck` + `npm run build` 通过：JS 376.06KB（gzip 120.87KB）、CSS 67.91KB（gzip 13.11KB）。
- **牵连** `docs/02` 文件树、`docs/06 §7.2/7.8/7.9/7.10/§8`、`docs/07 §2.1–2.3/2.5/3.7/3.8/3.10`、`docs/08 A/C/E/F/H`、`AGENTS.md` 状态表。

## 2026-11-08 · v0.1.0 导航、计时与目录升级

- **新增** 左侧导航栏：宽屏 248px 覆盖式、不改变版心；窄屏 282px 抽屉 + 遮罩；顶栏 `panel-left` 与 `Ctrl+\` 开关。
- **新增** 导航栏内容：封面/书名/进度、本次实时大时钟（秒级，tabular-nums）、今天/本书今日、暂停/继续、重置本次（两步确认）、翻页/滚动切换、章节树、最新笔记、写笔记/全部笔记。
- **新增** 计时控制：手动暂停与失焦暂停分离（manualPaused），重置只清本次、今日累计保留；底栏实时 `mm:ss` + 今日 + 暂停；今日按书明细按书名合并同名历史书，当前书实时叠加且不重复计时。
- **新增** 今日小结：一句人话总结今天读了多久、其中本书多久、本书进度、今日笔记；数据面板含实时时钟、2×2 指标、按书明细、7 天图、本书/累计。
- **新增** 目录树 `src/lib/toc.ts` + `TocTree`：章→节→章内小节；无 blockId 的 L2/L3 与“章下第一个带 blockId 的目录项”都算节，其余为小节；默认只展开当前章，`小节 64` 显式展开；当前项按 `progress.blockId` 顺序判断，翻页/滚动自动跟随。
- **新增** 目录抽屉改为 360px，显示 `9 章 · 44 节 · 已读 X%`，默认不铺满所有小节；导航栏目录只显示章+节。
- **新增** 笔记闭环：导航栏/笔记抽屉「写一条」以当前段前 240 字为引文；保存后正文高亮、计数+1、最新笔记出现；删除后高亮与计数回退。
- **新增** 连续翻页：长按底栏箭头 380ms 后每 240ms 翻一页；键盘方向键长按连续。
- **优化** 底栏页码 13.5px、实时时钟 12.5px，宽屏更清楚；960 宽仍不挤行。
- **修复** 目录项单位混用（章下标 vs block 序号）导致当前章永远高亮在根；`chapterStart` 统一为本章首个 block 的 blockOrder。
- **修复** 导航目录根行 `width:100%` + 折叠箭头撑出横向滚动条。
- **修复** 统计“本书今天”与“按书”不一致；`fetchToday` 按 `bookId`/书名合并，`refreshToday` 同步两个值。
- **实测** 目录默认 9 章+44 节、64 小节折叠（默认 9 根 + 17 行，展开全部 117 行）；当前节随翻页高亮；1.2s 长按连翻 4 页；笔记保存/删除闭环；暂停后时钟停、重置后 00:00 且今日累计不变；导航时钟 1.5s 内从 00:02 跳到 00:04；1320 导航 248px、960 抽屉 282px，底栏均无溢出；960 底栏「今天」可见，页面 412 页。
- **构建** `npm run typecheck` + `npm run build` 通过：JS 367.58KB（gzip 117.76KB）、CSS 51.02KB（gzip 10.83KB）。
- **牵连** `docs/02` 文件树、`docs/05 §7` 计时规则、`docs/06 §7.2/7.8/7.9`、`docs/07 §3.3/3.5/3.7–3.10`、`docs/08 C6/F/E`、`AGENTS.md` 状态表。

## 2026-11-08 · v0.1.0 分页阅读升级

- **新增** 默认分页阅读：CSS 多列一页一屏，`column-fill: auto`；页宽 = 实际小数宽度，版心 34em 居中，上下留白 `clamp(28–44)` / 54。
- **新增** 页码与进度：底栏「第 N / M 页」+ 上一页/下一页（40×40，首末页禁用）+ 百分比 + 3px 进度条；`←` `→` `PageUp` `PageDown` `Space` `Home` `End` 与滚轮均可翻页。
- **新增** 分页锚点：优先取“从本页开始”的第一个 block，次选 caret / 续段；`blockId` 主 + `pageIndex` 辅；换字号、切模式都不丢页。
- **新增** 一级章（level === 1）另起一页，二级/三级节用 40px 细线分隔；末页「全书完」放在下留白，不再多出空白页。
- **新增** 设置「翻页方式」与「顶栏自动淡出」；数据迁移 v1→v2：分页成为默认。
- **修复** 底栏 `backdrop-filter` 把穿过的正文模糊成脏痕 → 改为纯色不透明；阅读页全面禁止毛玻璃。
- **修复** 页宽用 `clientWidth` 取整导致翻页累计错位（1306.4 被当成 1306，第 60 页偏 24px）→ 改用 `getBoundingClientRect().width`。
- **修复** 分页下划词失效：正文根节点没有挂到 `bodyRef` → 选区无法提取 block 范围。
- **优化** 翻页只做 160ms 透明度淡入，不做位移；动画放在视口层而不是几十万像素宽的正文层。
- **优化** 图片按页内容高度 60% 限制，图片与图注同页；顶栏淡出从 0.42 提到 0.62，可在设置关闭。
- **优化** 「回到标记」在分页模式移到底栏中间，不再浮在正文上；标记在当前页时不显示。
- **优化** 分页下所有 block 宽度 = 版心居中，标记背景不再向两侧外扩，竖线仍在版心左侧。
- **实测** 1320×824 → 317 页；960×640 → 412 页；字号 19→20 后仍停在同一页同一段；分页划词高亮正常；顶栏/底栏 `backdrop-filter` 均为 `none`。

## 2026-11-08 · v0.1.0 实现

- **新增** 完整工程：Electron 33 + Vite 6 + React 18 + TS + Tailwind + zustand + framer-motion。
- **新增** 四格式解析器：TXT（编码检测 + 目录区跳过）、EPUB（NCX 四级目录 + 按锚点切分 + 封面）、MOBI（手写 PalmDOC 解压 + EXTH 元数据）、PDF（pdfjs 文本流 + outline 切章）。
- **新增** 多格式归并：同书 4 种格式自动合并为 1 本，按质量分（EPUB 100 > MOBI 90 > PDF 70 > TXT 60）选默认，可手动切换。
- **新增** 书架：继续阅读卡、封面网格、进度环、拖拽导入、右键切版本/移除、空状态引导。
- **新增** 阅读引擎：`blockId = chapterId#index` + `delta` 定位，与排版无关。
- **新增** 「读到此处」标记：竖线 + 书签 + 淡底三重信号，点击段落即标记，再点取消。
- **新增** 续读：滚动防抖 420ms 落盘，打开书精确回到上次那一行；有标记时底部浮出「回到那里」胶囊。
- **新增** 笔记：划词工具条（4 色 + 写想法 + 复制）、跨段落选择、笔记抽屉（色筛/跳转/编辑/删除/导出 Markdown）。
- **新增** 计时与数据面板：今日时长/笔记、7 天 SVG 柱状图、本书进度、累计统计。
- **新增** 设置：字号 14–32、行距 4 档、字体 3 种、版心 5 档、首行缩进、4 套主题、计时开关、点击标记开关、快捷键表。
- **新增** 全文搜索、图片放大、目录抽屉（层级缩进 + 当前章高亮）、快捷键体系。
- **修复** EPUB 按锚点切分时把 `<body id=...>` 标签漏进正文。
- **修复** 章节标题与正文首个 h1 重复显示。
- **修复** 默认书库路径少回退一层（`__dirname` 层级错误）。
- **修复** 目录中出现「未知」重复项。
- **修复** 打包版把 `LICENSE.electron.txt` 当成书扫进书架：打包后不再扫描安装目录，并增加文件名与体积白名单（`license/readme/changelog/…`、< 2KB）。
- **优化** 顶栏毛玻璃不透明度调至 96%，避免正文透字发脏。
- **优化** 图片最大高度限制为 70vh，竖构图插图不再占满整屏。
- **优化** 「回到标记」胶囊移到正文外的底部空白区，不再遮挡文字。
- **优化** 首次打开书时提示「单击任意段落，可以标记读到此处」（只提示一次）。
- **交付** 免安装绿色版 `墨栖阅读器/`（286MB，双击 `墨栖.exe` 即用，已写入图标与版本信息）。
- **实测** 本书 EPUB：145ms 解析，31 章，119 节目录，封面正确。
- **实测** 续读：关闭前 `scrollTop=3000`，重开后完全一致。

## 2026-11-08 · v0.1.0 立项

- **文档** 建立完整文档体系：`AGENTS.md`（宪法）+ `docs/` 11 份。
- **文档** 确定技术栈：Electron 33 + Vite 6 + React 18 + TS + Tailwind + zustand + framer-motion。
- **文档** 确定核心架构：四格式统一解析为 `Book` 中间模型，渲染层与格式解耦。
- **文档** 确定定位系统：`blockId = chapterId#index` + `delta`，与排版无关。
- **文档** 确定「读到此处」标记与自动续读并存的规则（`05 §4`）。
- **文档** 确定视觉规范：纸白/米黄/护眼绿/夜间 四主题，茶褐强调色，版心 34em。
