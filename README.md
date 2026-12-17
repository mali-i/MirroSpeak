# 🎙️ MirroSpeak

**MirroSpeak** 是一款专为**即兴演讲练习**、**思维整理**与**视频日志**设计的桌面应用程序。它结合了视频录制与实时语音转写功能，帮助你面对镜头（Mirror）自信表达（Speak），记录每一个灵感瞬间。

## ✨ 核心特性

- **📹 沉浸式录制**：简洁的录制界面，让你专注于面对镜头的自我表达与叙述。
- **📝 演讲大纲 (Outline)**：录制时可参考侧边大纲，辅助思维梳理，不再忘词。
- **🖼️ 视频回廊 (Gallery)**：内置视频管理库，轻松回顾与播放历史录像。
- **🔒 本地优先**：所有视频与文本数据存储在本地，充分保护你的隐私。

## 🛠️ 技术栈

本项目基于 modern Web 技术栈构建：

- **Core**: [Electron](https://www.electronjs.org/)
- **Frontend**: [Vue 3](https://vuejs.org/) + [Vite](https://vitejs.dev/)
- **Styling**: [Tailwind CSS](https://tailwindcss.com/)
- **Data**: [Electron Store](https://github.com/sindresorhus/electron-store)

## 🚀 快速开始

### 安装依赖

```bash
npm install
```

### 启动开发环境

```bash
npm run start
```

### 打包构建

```bash
npm run make
```

### macOS 分发构建

```bash
npm run package:app
npm run package:app:mas
npm run make:dmg
npm run make:mas
npm run upload
```

- `package:app` / `package:app:mas` 只生成已签名的 `.app` 中间产物。
- `upload` 会通过 `xcrun altool` 自动查找 `out/mas/make/` 下的 `.pkg` 并上传到 App Store Connect。
- 如果 Apple ID 绑定了多个 provider，可额外设置环境变量 `APPLE_PROVIDER_PUBLIC_ID`。
- `npm run make:dmg` 先签名并公证应用，再签名并公证本次生成的 DMG。命令会等待 Apple 返回结果，附加公证票据并验证 DMG 签名和票据。仅在命令成功退出后分发 `out/dmg/make/` 下的新版文件。
- 官网构建需要本机钥匙串中的 Developer ID Application 证书和私钥，以及环境变量或本地 `.env` 中的 `APPLE_CERTIFICATE_IDENTITY`、`APPLE_ID`、`APPLE_APP_SPECIFIC_PASSWORD`、`APPLE_TEAM_ID`。
- `mas pkg` 输出目录：`out/mas/make/`
- 对应的中间 `.app` 打包目录分别位于：`out/dmg/`、`out/mas/`
- 使用 `Apple Distribution` 签名的 MAS `.app` 不能作为本地双击运行的测试对象；这类产物需要通过 App Store / TestFlight 重签与分发后再验证启动。
- 如果需要在本机直接测试 MAS 签名行为，应改用 `Apple Development` 证书配合开发用 provisioning profile 重新签名。

## AI 视频正文（Qwen-Omni BYOK）

使用阿里云百炼模型整理视频中的口述，保留原语言、人称、叙述顺序和细节。支持的模型直接理解视频画面与音轨。默认模型 `qwen3.8-omni-flash`，设置中通过下拉列表选择模型，不再手填模型 ID；可选 Qwen3.8-Omni-Flash、Qwen3.5-Omni-Plus 和 Qwen3.5-Omni-Flash。模型的音画能力由明确配置决定，不根据名称猜测；旧配置中不在列表的模型需重新选择后保存。采用阿里云文档中的 OpenAI SDK / Chat Completions 协议，流式输出文本；不会自动重试收费请求。

1. 在设置 → AI 服务点击「连接通义千问」，或从正文生成或问答入口打开向导。点击「前往百炼申请 API Key」进入百炼控制台（默认北京地域），选择目标地域，创建并立即复制密钥。粘贴密钥和同一工作空间的完整 OpenAI 兼容地址（通常以 `/compatible-mode/v1` 结尾），点击「验证并保存」。仅检查认证和模型目录，不上传视频，不验证额度。验证失败保留原配置。
2. 在 Gallery 打开已录制的视频，同意本次提交后生成正文。费用计入自己的阿里云账户。
3. Base64 编码后小于 10 MB（原文件最多 7,499,997 字节）时直接提交。超限时 macOS 使用 AVFoundation 生成保留时长的 H.264/AAC 临时副本，可能损失画面和声音细节。读取后即清理，不改动原片。时长过长、格式不支持或压缩后仍超限时请改用链接。开发和打包时由 Forge 使用 Xcode 命令行工具编译 Swift 辅助程序，用户无需安装 FFmpeg。
4. 为保留大视频原始质量，可在视频页填写同一视频的 HTTPS 公网链接（例如 OSS 签名链接）。模型直接读取原始视频的画面与音轨；用户需确保与本地文件一致、链接有效期足够。应用不会上传到或删除对象存储文件。链接不作为配置或视频元数据保存。
5. 应用不设置统一的视频时长上限，本地原视频最大 2 GB。模型自身的时长、大小、输入 token 等限制仍适用。公网视频与本地 Base64 限制不同，请以官方文档为准。

模型只返回字符串字段 `originalSubtitle`。每个视频保留一份可编辑的正文。只有通过校验的新正文才会覆盖原文。可重新解析的异常响应暂存在本机，恢复时无需再次调用模型。

本地数据保存在应用用户目录的 `video-notes.json`。仅打开视频不会新增持久记录。有正文、批注、对话或待恢复内容时，应用按视频指纹关联记录。正文和批注保存在 `videos`，对话保存在 `videoChats`，通过视频 ID 关联。

基础连接测试仅查询模型目录，不证明额度、视频或音轨理解可用。Key 在 Electron 主进程中使用系统安全存储加密；改用本服务后，旧服务商配置和 Key 不会用于新的请求。请求使用 Electron 系统代理网络通道，禁止自动跟随 HTTP 重定向并隐藏服务商原始错误正文中的敏感信息。

校验、上传、等待、接收输出和保存展示阶段状态；上传显示当前阶段实际进度，不虚构模型分析百分比。可取消任务，取消后等待本地资源清理。

官方参考：[Qwen-Omni](https://help.aliyun.com/zh/model-studio/qwen-omni)。

### 视频时间点批注

在视频回顾页的播放器下方点击「添加批注」，自动暂停并记录当前时间；可修改时间、填写文字，并添加多个 HTTP / HTTPS 来源链接。文字和链接可以分别使用。批注按视频时间排序，点击时间点暂停定位，引用通过系统浏览器打开。支持原地编辑、删除及 10 秒内撤销删除。


批注列表默认折叠，可点击标题手动展开。播放经过批注时间点时，对应批注自动显示 5 秒；同一时间的多条批注会一起显示，拖动进度不会触发沿途批注。
