# ADR-0006 · 模型、嵌入供应商与数据外发边界

状态：采纳   日期：2026-12-03   复审：2027-03-03

## 背景

物理设计未指明对话/嵌入/Rerank 供应商。「健康数据不出域」在物理设计中的可行范围是遥测与日志，而非模型调用——对话内容本身会发送给模型供应商。

## 选项

- 外部 API（快/强模型各一、嵌入 API）。
- 本地小模型：3.7 GB 主机只能考虑 ≤100 MB 的中文嵌入模型；对话模型不现实。
- 混合：对话走外部 API，`user_memories` 嵌入走本地模型以避免个人事实外发。

## 决定

混合方案（已采纳）；`model-router.ts` 的供应商注册点与 `VectorIndex` 的嵌入实现是两个替换点，具体供应商延后到 Phase 1 脚手架之后决定。

## 后果

历史影响评估：模型维度、成本上限和数据政策。原先将模型与维度写入 `knowledge.yaml` 的设想已由下方补记取代；Q4/Q6 的配置方式已记录，具体供应商及数据条款仍须在接入前确认。

## 补记（2026-12-08）· 页面动态配置与对话/嵌入解耦

所有者决定不再在 `.env` 或代码里硬编码模型与供应商，而是全部下沉到控制面工作台（`/console/agent?tab=models`）动态配置：

- **存储与热生效**：配置落 Agent 库 `agent_model_providers` 与 `agent_model_bindings`，修改后通过短 TTL 缓存 + `PG NOTIFY` 热更新生效，无需重启进程。
- **能力类型分离（`capabilities: 'chat' | 'decision' | 'embedding'`）与自由回退**：前后端按模型类型隔离并校验：
  - `chat` / `decision` 能力均支持 **`openai`**（含所有 OpenAI 兼容端点，如 DeepSeek / Qwen / OpenRouter / 本地 Ollama / vLLM）、**`anthropic`** 与 **`gemini`** 协议，经 `@earendil-works/pi-ai` 动态路由；
  - 用途槽位提供 `chat_primary`、`chat_fast`、**可选 `decision`**（护栏复核、引用支持核验与记忆判定；允许绑定 `decision` 或 `chat` 提供商，**未配置或解绑时自动回退 `chat_fast`**）以及 `embedding`。
  - `embedding` 槽位（`embedding_kb`、`embedding_memory`）支持 **`openai`** 兼容协议与 **`gemini`** 协议（Anthropic 官方不提供独立 Embedding API，页面显式说明），必须声明输出维度 `dimensions`，测试连通性时校验实测返回维度与声明一致。
- **密钥静态加密**：供应商 API Key 不以环境变量逐个配置；环境变量保留加密根密钥 `AGENT_SECRETS_KEY`（其他服务必需变量不受此约束），API Key 经 **AES-256-GCM** 加密落库，界面仅展示脱敏掩码（不回显明文）。
- **维度解耦向量表**：文本分块（`knowledge_chunks`）与向量（`knowledge_chunk_vectors`、`user_memory_vectors`，按 `(entity_id, profile_id, dims, embedding vector)` 存储）分离；切换嵌入模型或维度时异步后台重索引并原子切换激活配置，零停机且不丢原文。
