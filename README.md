# LinguaReader

> 离线优先的语言学习 EPUB 阅读器 —— 边读原著，边学单词。

LinguaReader 是一款面向外语学习者的 EPUB 阅读应用。它不只是读书：点按任意单词或短语，就可以在句子语境中直接获得翻译与释义，并自动收录进你的生词本。所有数据保存在设备本地，释义可由端侧大模型离线生成，无需联网。

## 核心功能

- **书架管理**：通过系统文件选择器导入 `.epub` 文件，在应用私有目录中保存副本并显示封面、书名、作者与阅读进度。
- **沉浸式阅读**：基于 EPUB 渲染内核的阅读器，支持目录跳转章节、字号调节（14–30px，偏好自动保存）、阅读位置（CFI 与页码进度）的自动记忆与续读。
- **点词即译**：轻点阅读正文中的英文单词，即可识别缩略词、所有格与连字符形式，并提取单词所在句及其上下文（同一段落内的相邻句作为兜底语境）。
- **短语查询**：从点击的单词生成当前句内最长 5 个 token 的短语候选，支持多语言与连字符表达，精确定位并高亮原书中的短语。
- **语境化释义**：AI 根据完整句子上下文给出词性、释义与“上下文信息是否充足”的判断，而非生硬的词典直译。
- **生词本**：释义按「书 + 句子 + 词组」分别保存，同一单词在不同句子中的含义互不干扰；支持搜索、浏览与删除，并记录遇见过几次。
- **可离线运行**：端侧推理基于本地私有目录中的 GGUF 模型，下载后彻底断网也能查词。

## AI 释义引擎

释义支持两种后端，可在 **设置** 页自由切换：

| 模式 | 说明 |
| --- | --- |
| `AUTO`（自动） | 优先请求 DeepSeek（`deepseek-flash`），遇到 API/网络/超时/响应错误时自动回退到端侧模型 |
| `LOCAL_ONLY`（仅本地） | 只使用设备上的 Qwen 模型，绝不发送任何网络请求 |
| `API_ONLY`（仅 API） | 只请求 DeepSeek，适用于连通性测试 |

- **端侧模型**：`Qwen3.5-2B`（Q4_K_M 量化版 GGUF），约 1.2 GB，通过 `llama.rn` 在设备 CPU 上运行；下载过程校验文件大小与 SHA-256，保证模型完整性。
- **隐私优先**：DeepSeek 为可选开启，首次启用时会明确提示「选中的文本及其上下文将发送至 DeepSeek」；API Key 使用 `expo-secure-store` 加密保存，绝不写入源码或环境变量。
- **先本地、后云端**：不配置任何云端服务时，应用默认保持完全离线。

## 技术栈

| 分类 | 选型 |
| --- | --- |
| 框架 | Expo SDK 58 · React Native 0.88 · TypeScript |
| 路由 | Expo Router（文件式路由） |
| EPUB 渲染 | `@epubjs-react-native/core` + `expo-file-system` 适配器 |
| 数据持久化 | `expo-sqlite`（书籍、阅读位置、释义缓存、设置） |
| 端侧 AI | `llama.rn` + Qwen3.5-2B GGUF（CPU 推理） |
| 云端 AI | DeepSeek 开放平台 API（可选） |
| 状态管理 | Zustand |
| 其他 | React Native WebView · expo-document-picker · expo-secure-store |

## 快速开始

```bash
npm install
npm start
```

> **注意**：`llama.rn` 包含原生代码，Expo Go 无法加载本地模型模块。要在真机/模拟器上体验离线查词，请构建并使用 Development Build：

```bash
npm run android      # 需要 Android Studio / Android SDK
# 或使用 EAS 云构建
eas build --profile development --platform android
```

进入开发版后，在 **设置 → 本地模型** 中即可下载并加载 GGUF 模型。首次打开书籍后，点按正文单词即可查询释义。

## 项目结构

```
app/                  # Expo Router 页面（书架 / 生词本 / 设置 / 阅读器）
src/ai/               # AI 配置、DeepSeek / 本地模型提供者、释义解析
src/data/             # SQLite 表结构与仓储层
src/features/library/ # EPUB 导入、校验、书架状态
src/features/lookup/  # 点词、句子上下文与短语候选生成
src/features/local-llm/ # 模型目录、下载与 sha-256 校验、推理服务
src/features/reader/  # WebView 点按脚本、进度持久化、短语高亮
```

## 测试与检查

```bash
npm test                 # 单元测试（导入校验、上下文提取、释义解析等）
npm run typecheck        # TypeScript 类型检查
npm run lint             # ESLint（expo lint）
```

## 隐私说明

- 所有阅读数据（书籍、进度、生词本）仅保存在设备本地；API Key 仅存于系统安全存储。
- 端侧模型推理完全离线，不上传任何文本。
- DeepSeek 为可选服务：用户需主动开启，且应用会预先告知发送内容范围；可随时在设置中关闭。

## 路线图

当前进度与后续计划见 [TODO.md](./TODO.md)，架构与验收记录见 [docs/DEVELOPMENT.md](./docs/DEVELOPMENT.md)。

## License

[MIT](./LICENSE)