# imagegen

调用 OpenAI 标准图片接口的命令行小工具，支持生成（`/images/generations`）和编辑（`/images/edits`）。

- 独立工具，和所在项目无关，整个文件夹可以拷到任何地方用。
- 只用 Node 22 内置模块，不需要 `npm install`。

## 配置

把 `config.example.json` 复制为 `config.json`，填三项：

```json
{
  "base_url": "https://api.openai.com/v1",
  "api_key": "sk-...",
  "model": "gpt-image-1",
  "edit_model": "",
  "timeout_sec": 600
}
```

| 字段 | 说明 |
| --- | --- |
| `base_url` | 接口地址，带 `/v1`，中转服务填它的地址 |
| `api_key` | Key |
| `model` | 生图模型 |
| `edit_model` | 可选，编辑用的模型，不填就用 `model` |
| `timeout_sec` | 可选，单次请求超时秒数，默认 600 |

`config.json` 已在本目录的 `.gitignore` 里，不会被提交。也可以用 `--config` 指定别的配置文件，方便切换服务商。

## 用法

```
node imagegen.mjs generate --prompt "一只橘猫" --size 1024x1024 --quality high
node imagegen.mjs generate --prompt-file prompt.txt --out ./out --name cat --repeat 3
node imagegen.mjs edit --image ref.png --prompt "把背景换成纯白"
node imagegen.mjs edit --image a.png --image b.png --prompt "参考第二张的画风重画第一张"
node imagegen.mjs edit --image a.png --mask mask.png --prompt "把左上角改成星空"
```

完整参数见 `node imagegen.mjs --help`。要点：

- `--n`、`--size`、`--quality`、`--background`、`--format` 不传就不发送，由服务端用默认值。
- 接口支持但这里没列的参数，用 `--param key=value` 追加，可重复。
- 有的中转服务会忽略 `n`，一次只回一张，这时用 `--repeat` 重复请求。
- 编辑传多张图时，字段名用 `image[]`；只传一张时用 `image`。

## 输出

- 默认保存到本目录的 `output/`，可以用 `--out` 指定。
- 文件名为 `{前缀}-{日期-时间}-{序号}.{扩展名}`，扩展名按实际图片格式判断。
- 每张图旁边有一个同名 `.json`，记录提示词、请求参数、改写后的提示词和用量，不含 Key。
- 接口返回 URL 时会自动下载。
- 有请求失败时，退出码为 1。
