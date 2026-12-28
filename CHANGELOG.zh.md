# 中文更新说明

本文件记录 `dsh-codex-plus` 的版本更新内容。

## 0.1.13（2026-12-28）

### 兼容性

- 增加正式的 `engines.dsh` 版本声明，明确支持 DSH 0.1、0.2、0.3 与从 `0.4.0-rc.1` 起的 0.4 版本线，并以 `<0.5.0-0` 作为尚未验证版本的上限。
- 适配 DSH 0.4 的客户端计时器服务：注入键由 `timer` 更新为 `std:timer`，访问路径由 `ctx.timer` 更新为 `ctx.std.timer`。
- 增加兼容性回归测试，防止 DSH 版本范围或计时器 API 在后续发布中意外回退。

## 0.1.12（2026-12-23）

### 修复

- 修复 Codex 在线模型目录返回 `audio` 等额外输入模态时，DSH 拒绝整个 provider 配置的问题：同步时现在只注册 `llm-pi-ai` 支持的 `text` 与 `image`。
- 在线 `model/list` 与本地 `models_cache.json` 回退路径统一执行输入模态过滤；仅含不支持模态的模型不再写入非法的 `input` 字段。
- 增加模型目录回归测试，覆盖不支持模态、重复模态、推理档位过滤、隐藏模型选择与分页读取。

## 0.1.11（2026-12-11）

### 修复

- 推理档位只使用 Codex 模型目录明确声明的档位，不再为所有模型强加 `off: none` 与 `minimal: low`。GPT-6.2 Sol / GPT-6.1 Sol 不支持 `none`，因此之前选择“关闭”推理会导致请求失败。已有会话若保存了“关闭”档位，请重新选择 low、medium、high、xhigh 或 max；同步模型后再新建会话。
- 同时修复在线 `model/list` 与本地模型缓存两条路径；缺少档位信息时保留 DSH 内置目录的推理能力，不猜测 `off`。

## 0.1.7 本地补丁（2026-10-23）

### 修复

- 模型注册不再使用写死的 8 模型清单，改为动态读取 Codex 的 `models_cache.json`，
  跟随当前登录账号的客户端模型目录（本机现已包含 `gpt-6.1-sol`）。
- 仅注册 `visibility: list` 且支持 API 的模型；`gpt-reserve`、`codex-auto-review`
  等隐藏内部模型不会进入模型选择器。
- 推理档位只写入 `llm-pi-ai` 允许的键（`off`/`minimal`/`low`/`medium`/`high`/`xhigh`/`max`）；
  客户端新增但 schema 未定义的档位（如 `ultra`）会被丢弃，避免整条 provider 配置被判为非法。
- 模型目录不可读时回退到内置兼容目录。
- 同步结果新增 `catalogSource`，标明本次清单来自 `models_cache.json` 还是回退目录。

## 0.1.7（2026-10-12）

### 平台支持

- 新增 Windows 支持：从 PATH、OpenAI Codex 官方安装目录与 npm 命令垫片定位 CLI。
- Windows 上支持直接启动 `codex.exe`，并通过 shell 兼容 `.cmd` / `.bat` 垫片。
- Windows 写回 `auth.json` 时保留用户目录 ACL，不再调用仅适用于 POSIX 权限位的 `chmod(0600)`。
- 将 `@deepseek-ai/dsh-tools` peer 范围扩展至已验证兼容的 0.2.x 版本线。

## 0.1.6（2026-09-28）

### 变更

- 将插件版本由 `0.1.5` 更新至 `0.1.6`。
- 新增中文本地更新说明，并将其纳入 npm 发布包。
- 明确声明当前版本仅支持 Linux，并通过 npm 的 `os` 字段限制支持平台。
- 在中英文 README 中补充平台兼容性提示。

### 平台支持

> **本版本插件只支持 Linux。Windows 版本需要针对 Codex CLI 路径、凭证目录以及进程调用方式进行额外适配，目前暂不支持。**
