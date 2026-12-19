/**
 * 离线翻译包清单（首发版在软件内自动下载离线翻译模型用）——
 * 由 scripts/build-translate-pack.js 生成，请勿手改。
 *
 * files 为空表示当前构建没有把分片上传到发行版；完整版把模型随安装包内置时不需要它。
 */
export interface PackPart {
  asset: string;
  size: number;
}

export interface PackFile {
  /** 解压/下载完成后相对模型目录的路径，例如 onnx/encoder_model_quantized.onnx */
  path: string;
  label?: string;
  /** direct：单个原始文件直接下载；gz-parts：先下载若干 .gzpart 分片、拼接、解压 */
  kind: 'direct' | 'gz-parts';
  /** direct 用：Gitee 附件名 */
  asset?: string;
  /** direct 用：原始字节数 */
  size?: number;
  /** gz-parts 用：分片列表 */
  parts?: PackPart[];
  /** gz-parts 用：全部分片合计压缩后字节数 */
  packedSize?: number;
  /** 该文件之前所有文件的字节数（用于下载进度） */
  offset?: number;
  /** 最终文件（direct 为原始文件；gz-parts 为解压后文件）的 SHA-256（小写 hex） */
  sha256?: string;
}

export interface TranslatePack {
  version: string;
  /** 发行版附件下载前缀，例如 https://gitee.com/azs_A/MoQi/releases/download/v0.12.0/ */
  baseUrl: string;
  /** 全部文件的下载字节总和 */
  totalBytes: number;
  files: PackFile[];
}

export const TRANSLATE_PACK: TranslatePack = {
  "version": "v0.13.0",
  "baseUrl": "https://gitee.com/azs_A/MoQi/releases/download/v0.13.0/",
  "totalBytes": 682383726,
  "files": [
    {
      "path": "config.json",
      "label": "config.json",
      "kind": "gz-parts",
      "parts": [
        {
          "asset": "tr-0.13.0-cfg-01.gzpart",
          "size": 412
        }
      ],
      "packedSize": 412,
      "offset": 0,
      "sha256": "52f035acb54ac80e5ef7fe78d6967f8ddf8e8799f078d1a92a2c8168d8ff4a20"
    },
    {
      "path": "generation_config.json",
      "label": "generation_config.json",
      "kind": "gz-parts",
      "parts": [
        {
          "asset": "tr-0.13.0-gen-01.gzpart",
          "size": 142
        }
      ],
      "packedSize": 142,
      "offset": 412,
      "sha256": "1ce846259ae04c572ae1863e358534bbc376ff3d3f100b1494feda6200b51de8"
    },
    {
      "path": "tokenizer_config.json",
      "label": "tokenizer_config.json",
      "kind": "gz-parts",
      "parts": [
        {
          "asset": "tr-0.13.0-tkc-01.gzpart",
          "size": 284
        }
      ],
      "packedSize": 284,
      "offset": 554,
      "sha256": "ddf411c9f790d081e72de76bb8e8b714d74e160e61bc10c9bd8f56022dcd7fd7"
    },
    {
      "path": "special_tokens_map.json",
      "label": "special_tokens_map.json",
      "kind": "gz-parts",
      "parts": [
        {
          "asset": "tr-0.13.0-stm-01.gzpart",
          "size": 877
        }
      ],
      "packedSize": 877,
      "offset": 838,
      "sha256": "992bd4ed610d644d6823081937bcc91bb8878dd556cea4ae5327f2480361330e"
    },
    {
      "path": "sentencepiece.bpe.model",
      "label": "sentencepiece.bpe.model",
      "kind": "gz-parts",
      "parts": [
        {
          "asset": "tr-0.13.0-spm-01.gzpart",
          "size": 2394240
        }
      ],
      "packedSize": 2394240,
      "offset": 1715,
      "sha256": "14bb8dfb35c0ffdea7bc01e56cea38b9e3d5efcdcb9c251d6b40538e1aab555a"
    },
    {
      "path": "tokenizer.json",
      "label": "tokenizer.json",
      "kind": "gz-parts",
      "parts": [
        {
          "asset": "tr-0.13.0-tok-01.gzpart",
          "size": 5172571
        }
      ],
      "packedSize": 5172571,
      "offset": 2395955,
      "sha256": "8ac789ad7dabea44d41537822d48c516ba358374c51813e2cba78c006e150c94"
    },
    {
      "path": "onnx/encoder_model_quantized.onnx",
      "label": "encoder_model_quantized.onnx",
      "kind": "gz-parts",
      "parts": [
        {
          "asset": "tr-0.13.0-enc-01.gzpart",
          "size": 96468992
        },
        {
          "asset": "tr-0.13.0-enc-02.gzpart",
          "size": 96468992
        },
        {
          "asset": "tr-0.13.0-enc-03.gzpart",
          "size": 96468992
        },
        {
          "asset": "tr-0.13.0-enc-04.gzpart",
          "size": 26029628
        }
      ],
      "packedSize": 315436604,
      "offset": 7568526,
      "sha256": "5cde664eacba07a62f198857ec6c06e09572b1ebb77c8137f1fa99ac604a3a28"
    },
    {
      "path": "onnx/decoder_model_merged_quantized.onnx",
      "label": "decoder_model_merged_quantized.onnx",
      "kind": "gz-parts",
      "parts": [
        {
          "asset": "tr-0.13.0-dec-01.gzpart",
          "size": 96468992
        },
        {
          "asset": "tr-0.13.0-dec-02.gzpart",
          "size": 96468992
        },
        {
          "asset": "tr-0.13.0-dec-03.gzpart",
          "size": 96468992
        },
        {
          "asset": "tr-0.13.0-dec-04.gzpart",
          "size": 69971620
        }
      ],
      "packedSize": 359378596,
      "offset": 323005130,
      "sha256": "dd66608c2a4194e78f95548fa0e64f24302303698c5b09fa8e1f9e16ec00676b"
    }
  ]
};
