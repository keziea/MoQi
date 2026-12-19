# 内置全字库词典（离线）

`dict.json` 是构建产物（v3，约 22MB），不要手改。重新生成：

```bash
node scripts/fetch-dict-sources.js   # 首次：下载开放数据源到系统临时目录 moqi-dict-sources/
node scripts/build-dict.js           # 生成 src/assets/dict/dict.json
```

软件运行时**不联网**；只有构建脚本联网下载数据源。运行 `node scripts/verify-dict-upgrade.js` 可回归数据覆盖与查字 UI。

## 数据覆盖（2026-12-19 构建）

| 项目 | 数量 | 说明 |
|---|---|---|
| 汉字 | **103,000** | 覆盖 Unicode 扩展 A–J（旧版 14,809，新增 88,191） |
| 普通话读音 | 45,594 | Unihan kMandarin，缺失时回退 kHanyuPinyin / kXHC1983；仍缺时字词卡按部件给参考读音 |
| 部首 / 笔画 | 102,933 / 103,000 | Unihan kRSUnicode（214 康熙部首）/ kTotalStrokes |
| 现代汉语释义 | 14,810 | 新华字典 + 现代汉语词典 |
| 《康熙字典》释义 | 35,491 | 补足现代词典没有的生僻字 / 异体字（古典释义，繁体原文） |
| Unihan 英文释义 | 23,310 | 生僻字没有中文释义时的对译 |
| 关联字形 | 15,078 | 繁简 / 异体 / 兼容 / 形近 |
| 粤 / 日 / 韩 / 越 / 反切 | 63,083 | Unihan 多语言读音与反切 |
| 拆字（IDS） | 常用字与生僻字 | 表意文字描述序列（如 龘 = ⿱龍龖），字词卡展示结构与可点部件（`src/lib/ids.ts`） |
| 词语 | **80,806** | 《现代汉语词典》第 7 版全部词条 54,402 + 成语 26,404（**全部带拼音**，无拼音词条数 = 0） |

> 没有任何数据完全空白的汉字：即使极少数扩展区字没有读音和释义，也会显示部首、笔画与 Unicode 码位。
> 前端 `lookupChar()` 对数据之外的汉字还会兜底生成 Unicode 字形骨架，永不抛「暂未收录」错误。

## 许可与来源

- **Unihan 数据库**：<https://www.unicode.org/Public/UCD/latest/ucd/Unihan.zip>，Unicode License v3。
- **《康熙字典》数据**：[samsonhoi/kangxi-dictionary](https://github.com/samsonhoi/kangxi-dictionary)，MIT License（康熙原文属公有领域）。
- **新华字典 / 汉典字条**：[pwxcoo/chinese-xinhua](https://github.com/pwxcoo/chinese-xinhua)，MIT。
- **现代汉语词典第 7 版**：[CNMan/XDHYCD7th](https://github.com/CNMan/XDHYCD7th)，社区校对文本。
  - 《现代汉语词典》正文版权归商务印书馆所有；社区文本只适合个人学习使用。**如需商业发行，请自行取得授权，或替换为有明确授权的词库**（例如 CC-CEDICT）。
- **词频**：[fxsjy/jieba](https://github.com/fxsjy/jieba)，MIT。

## 生成物结构

```jsonc
{
  "v": 3,
  "chars": {
    "龘": ["dá", "龍", 48, "⿱龍龖", "龙飞舞状。", "the appearance of a dragon walking", "𮹝", "粤:daap6|日:TOU"],
    "㐀": ["qiū", "一", 5, "", "", "(same as 丘) hillock or mound", "", "粤:jau1|日:キュウ おか", "【正字通】同丘。…"],
    "𠮷": ["", "口", 6, "", "", "", "吉", "日:キチ キツ よい"]
  },
  "words": {
    "认真": ["rènzhēn", "信以为真；当真：…\n严肃对待，不马虎：…"],
    "鲸鱼": ["jīngyú", "鲸的俗称。"],
    "画蛇添足": ["huàshétiānzú", "蛇本来没有脚，画蛇添上脚…比喻做多余的事，反而不恰当。"]
  }
}
```

- `chars[字]` 数组下标：
  - `0` 全部读音（`|` 分隔）
  - `1` 部首
  - `2` 笔画数
  - `3` IDS 拆字（如 `⿱龍龖`，可选）
  - `4` 现代释义（`\n` 分隔）
  - `5` Unihan 英文释义（可选）
  - `6` 关联字形（`|` 分隔，可选）
  - `7` 其他语言读音 / 反切（`标签:值|…`，可选）
  - `8` 《康熙字典》摘要（仅现代释义缺失时写入，可选）
- `words[词]`：`[整词拼音, 释义用 \n 分隔]`。词语来自《现代汉语词典》（含括号拼音 `（fēn•fù）`、大写声调 `Àoyùnhuì` 的解析）与成语词典（`chinese-xinhua/idiom.json`）；仍缺拼音的用逐字最常用读音拼出。

## 说明：离线整句多语种翻译（v0.12 起）

整句离线翻译已经做了，但不放在 `dict.json` 里：模型是 NLLB-200 distilled 600M（ONNX int8，约 853MB），超出「单安装包 ≤ 100MB、纯本地」的约束，所以按 14 个 `.gzpart` 分片（约 650.8MB）上传 Gitee 发行版，由软件首次联网启动时自动下载装到 `Data/translate-model`，之后全程离线可译 202 种语言（实现见 `electron/translate.ts`、`docs/12` §11.1）。本词典仍负责单字 / 词语 / 成语的读音、部首、笔画、释义、拆字与关联字形。
