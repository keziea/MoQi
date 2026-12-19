# 内置全字库词典（离线）

`dict.json` 是构建产物（v2，约 16MB / gzip 6.4MB），不要手改。重新生成：

```bash
node scripts/fetch-dict-sources.js   # 首次：下载开放数据源到系统临时目录 moqi-dict-sources/
node scripts/build-dict.js           # 生成 src/assets/dict/dict.json
```

软件运行时**不联网**；只有构建脚本联网下载数据源。运行 `node scripts/verify-dict-upgrade.js` 可回归数据覆盖与查字 UI。

## 数据覆盖（2026-12-19 构建）

| 项目 | 数量 | 说明 |
|---|---|---|
| 汉字 | **103,000** | 覆盖 Unicode 扩展 A–J（旧版 14,809，新增 88,191） |
| 普通话读音 | 44,368 | Unihan kMandarin，缺失时回退 kHanyuPinyin / kXHC1983 |
| 部首 / 笔画 | 102,933 / 103,000 | Unihan kRSUnicode（214 康熙部首）/ kTotalStrokes |
| 现代汉语释义 | 14,810 | 新华字典 + 现代汉语词典 |
| 《康熙字典》释义 | 35,491 | 补足现代词典没有的生僻字 / 异体字（古典释义，繁体原文） |
| Unihan 英文释义 | 23,310 | 生僻字没有中文释义时的对译 |
| 关联字形 | 15,078 | 繁简 / 异体 / 兼容 / 形近 |
| 粤 / 日 / 韩 / 越 / 反切 | 63,083 | Unihan 多语言读音与反切 |
| 词语 | **54,410** | 《现代汉语词典》第 7 版全部常用词条（旧版 25,000） |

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
  "v": 2,
  "chars": {
    "龘": ["dá", "龍", 48, "", "龙飞舞状。", "the appearance of a dragon walking", "𮹝", "粤:daap6|日:TOU"],
    "㐀": ["qiū", "一", 5, "", "", "(same as 丘) hillock or mound", "", "粤:jau1|日:キュウ おか", "【正字通】同丘。…"],
    "𠮷": ["", "口", 6, "", "", "", "吉", "日:キチ キツ よい"]
  },
  "words": {
    "认真": ["rènzhēn", "信以为真；当真：…\n严肃对待，不马虎：…"],
    "鲸鱼": ["jīngyú", "鲸的俗称。"]
  }
}
```

- `chars[字]` 数组下标：
  - `0` 全部读音（`|` 分隔）
  - `1` 部首
  - `2` 笔画数
  - `3` 结构（预留，当前空）
  - `4` 现代释义（`\n` 分隔）
  - `5` Unihan 英文释义（可选）
  - `6` 关联字形（`|` 分隔，可选）
  - `7` 其他语言读音 / 反切（`标签:值|…`，可选）
  - `8` 《康熙字典》摘要（仅现代释义缺失时写入，可选）
- `words[词]`：`[整词拼音, 释义用 \n 分隔]`。

## 说明：为什么没有离线整句多语种翻译

完整、可用的**整句离线神经翻译**（例如阿拉伯语、日语、英语 → 中文）需要把 300MB–2GB 级语言模型和推理运行时一起装进软件，超出当前「单安装包 ≤ 100MB、纯本地、安装快」的产品约束；折中塞一个超小模型只会得到不可用的结果，所以本版**没有做半成品翻译**。本版把离线能力集中在全字库词典：任何汉字/常见词都能查到读音、部首、笔画、释义、关联字形与多语言读音，并在生僻字上提供 Unihan 英文对译。若以后接受大体积语言包，可再单独做「下载语言包后才启用」的离线翻译扩展。
