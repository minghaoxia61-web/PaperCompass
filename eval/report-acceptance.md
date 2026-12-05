# 第三轮验收报告：三个验收点全链路

**日期**：2026-12-01　**版本**：v20（本地已验证，待部署）　**前置**：第二轮检索改进（[report-round2.md](report-round2.md)）

三个验收点均按用户定义执行，全部通过浏览器端到端验证。

## 验收点 1：从首页输入真实需求 ✅

输入「找一篇能在 MIND-small 上用 PyTorch 训练的新闻推荐基线」：

- **LLM 自动生成两条不同查询**：主查询 `news recommendation baseline PyTorch MIND-small` ＋ 补充查询 `news recommendation MIND-small baseline`，各 20 篇候选。
- **结果页可见实际发出的两条查询**：双查询状态胶囊显示各自检索词与返回篇数（主查询/补充查询分别标绿/橙）。
- **限流降级**：补充查询失败（S2 `rate_limited`）时不阻塞——返回主查询结果并显示「补充查询未成功，本次仅展示主查询结果（双查询合并去重未生效）」。
- 实现：server `/api/papers/search-multi`（轮询交错合并，S2 paperId/DOI/arXiv/规范化标题去重，`mergeS2Searches` 纯函数有单测）+ parse 输出新字段 `supplementalQuery`。

## 验收点 2：从结果页核对实验条件 ✅

**正例 NewsReX**（证据缓存命中，综合匹配 88.8 分、排名第 1）：

- 三段带标签引用分列：`数据集：「We report comprehensive experiments on the MIND-small benchmark…」`、`训练命令：「uv run python src/train.py experiment=mind/nrms framework=jax」`、`指标：「AUC — … NDCG@5 …」`
- 绑定行：`目标数据集「MIND-small」：证据支持 ✓（运行说明中包含该数据集）`

**反例 LISRec**（官方仓库 NEUIR/LISRec，README 数据集为 Amazon Product 2014 与 Yelp 2020）：

- 绑定行：`目标数据集「Amazon-Book」：待核验 · 证据中的数据集不含它，这些命令不能直接证明能在此数据集上训练`
- 仓库出现其他 Amazon 数据子集时，Amazon-Book 仍显示待核验，不误判 ✓。
- 实现：parse 输出新字段 `dataset`（LLM 优先、规则白名单回退）；改检索词重搜时同步刷新 `task.dataset`（`extractDataset` 导出复用）。

## 验收点 3：把运行结果存进复现记录 ✅

**实跑规模（如实写）**：NewsReX 官方 smoke 配置（合成数据，非 MIND-small），NRMS / PyTorch 后端 / CPU，3 epoch 配置、epoch 2 早停，**训练→验证→测试→checkpoint（model.safetensors）→预测文件全链路 33.5s**。验证到「官方框架在本地可运行」，未到 MIND-small 精度复现。

| 项 | 值 |
|---|---|
| 代码版本 | commit `6f10b83`（igor17400/NewsReX） |
| 环境 | Windows 11 / Python 3.12.10 / torch 2.15.0+cpu / pip venv |
| 命令 | `python src/train.py experiment=smoke/nrms framework=pytorch` |
| 指标（test） | AUC=0.5000 MRR=0.4600 NDCG@5=0.5919 NDCG@10=0.5919（合成数据，无精度意义，只证链路） |
| 产品记录 | 复现记录表单六字段已填并保存（「复现记录（1）」，卡片按钮变「编辑复现记录」） |

**Windows 复现障碍 5 处（作品帖素材）**：
1. `uv.lock` 仅支持 darwin-arm64 / linux-x86_64，Windows 无锁 → 改 pip venv 路线；
2. `pyproject.toml` 的 `[tool.uv] environments` 未含 Windows，且 jax 系依赖（无 Windows wheel）需加平台标记；
3. `configs/experiment/smoke/nrms.yaml` 缺 `/encoder: glove` 组（hydra.run.dir 插值 `${encoder.slug}` 失败）；
4. `configs/dataset/synthetic.yaml` 缺 `validation_split_strategy`，且 synthetic 数据提供器缺 pytorch runner 契约要求的 `histories_news_ids`（int 索引）、候选 id 需为 int（字符串 id 在 train dataloader 崩溃）；
5. safetensors 拒绝共享张量（NRMS user_encoder 复用 news_encoder 权重）→ 保存前 `clone()` 解除共享。

## 本轮产品改动（v20）

| # | 改动 | 文件 |
|---|---|---|
| 1 | 双查询检索端点 + 交错合并去重（纯函数可测） | `server/index.mjs` |
| 2 | parse 输出 `supplementalQuery` / `dataset` 字段（LLM + 规则双路） | `server/index.mjs`、`src/lib/llmParse.js`、`src/lib/agents.js` |
| 3 | 前端双查询发起、状态胶囊、限流降级提示 | `src/lib/online.js`、`src/views/Home.jsx`、`src/views/Results.jsx`、`src/lib/store.jsx` |
| 4 | 证据字段分列标签（数据集/训练命令/指标/算力）+ 目标数据集绑定核对行 | `src/components/PaperCard.jsx` |
| 5 | 证据缓存持久化（重启保留，TTL 30min）+ GitHub 搜索全局限速 6.5s + 批量查证节流 8s/篇 | `server/index.mjs`、`src/components/EvidenceFinder.jsx` |
| 6 | 证据查询范围 5→8（第二轮改动，随本版部署） | `src/views/Results.jsx` |

回归：`verify-round3.mjs` 全过、`verify-phase3.mjs` 13/13、`vite build` 通过。

## 遗留与建议

1. **部署**：v20 未部署；线上验收点 1-3 需部署后复验（部署环境需重新预热证据缓存——首次批量查证较慢，之后缓存命中即时返回）。
2. **MIND-small 真实数据训练**是下一步（复现记录 notes 已写明）：HuggingFace 下载 + 预处理，GPU 或长时 CPU。
3. GitHub 未认证配额仍是批量查证的天花板：8 篇 × 1-3 次搜索在限速下约 1-2 分钟；正式使用建议配置 `GITHUB_TOKEN`。
