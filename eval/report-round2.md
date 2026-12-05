# 评测报告（第二轮）：补充查询 + 证据覆盖扩大的检索改进

**核心问题**：保留原查询、补一条「方法名 + 数据集名 + baseline」的复现条件查询，并把自动证据查询范围从 B 前 5 扩到前 8 之后，T3/T4/T5 能否把符合条件的论文送进候选池前 10 和前三？

**日期**：2026-11-30　**版本**：v19（本地，含两处改动，未部署）　**脚本**：`scripts/eval-compare.mjs`　**原始数据**：`eval/data/task-T3/T4/T5/V1/V2.json`（第一轮存档在 `eval/data/round1/`）

## 一、本轮两处改动

| # | 改动 | 位置 | 动机 |
|---|---|---|---|
| 1 | **补充查询**：保留原查询，追加一条从用户输入提取的「方法名 + 数据集名 + baseline」查询；两路结果按 S2 paperId / DOI / arXiv ID / 规范化标题去重后**按名次轮询交错合并**（orig[0], sup[0], orig[1], sup[1]…），relevanceScore 按合并后名次重排 | `scripts/eval-compare.mjs`（评测层） | 第一轮发现 T3/T4/T5 候选池本身不含符合条件的论文（「证据的价值上限被召回质量锁死」） |
| 2 | **证据查询范围 5 → 8**：`findBatch` 从排序 B 前 5 篇扩到前 8 篇 | `src/views/Results.jsx`、`src/components/EvidenceFinder.jsx`（产品层）+ 评测脚本同步 | 补充查询把 NewsReX 带到合并第 2-6 名，但排在 B 第 6+，前 5 的证据范围永远轮不到它 |

注意两处改动是否为硬筛选：补充查询只增加候选，**没有任何硬过滤**——原查询结果全部保留，用户明确要求的条件仍只通过 passCriteria 在标注层判定。

**方法细节**：
- 补充查询构造（从 userQuery 提取方法名+数据集名，加 baseline）：
  - T3 `matrix factorization recommendation MovieLens` + `matrix factorization MovieLens baseline`
  - T4 `news recommendation MIND` + `neural news recommendation MIND baseline`（用户原话示例）
  - T5 `sequential recommendation Amazon-book` + `sequential recommendation Amazon-book baseline`
  - V1 `click-through rate prediction Criteo` + `click-through rate prediction Criteo baseline`
  - V2 `knowledge graph recommendation Last.FM` + `knowledge-aware recommendation Last.FM baseline`
- 交错合并的原因：第一版实现用「原查询全部在前」的追加式合并，补充查询论文全部落在合并名次 21+，结构性进不了前 10，检验失去意义；改为轮询交错后两路头部候选都能进前 10。
- 证据节流 8s/篇（GitHub 未认证 10 次/分钟）；检索间隔 30s（S2 限流在本轮异常频繁）。

## 二、复测结果：用户判定规则逐条执行

规则：前 10 有至少一篇完全符合 → 看它进没进前三；进不了前三 → 调排序；前 10 仍找不到 → 继续查检索词和候选覆盖。

### T4 新闻推荐 MIND —— ✅ 完全走通（前 10 找到 → 证据范围扩大后进首推）

| 检查项 | 第一轮 | 第二轮 |
|---|---|---|
| 前 10 有无完全符合项 | 无 | **有：NewsReX（CIKM 2025，合并第 6 名/补充查询 supRank 3）** |
| 是否进前三 | — | 证据范围扩大后**成为排序 C 首推**（0.9125），B 仍无满足门槛候选 |

NewsReX 逐条核对（人工查 README）：
- 论文属于新闻推荐 ✓（开源多框架神经新闻推荐）
- 明确用 MIND 数据集 ✓（MIND-small 与 MIND-large，经 HuggingFace 下载）
- 官方或作者维护的 PyTorch 实现 + 训练命令 ✓（作者仓库 igor17400/NewsReX；PyTorch 后端 `uv sync --extra pytorch`，训练命令 `uv run python src/train.py experiment=mind/nrms framework=jax|pytorch`；指标 AUC/MRR/NDCG@5/NDCG@10）

**T4 三套排序前 3（第二轮）**：

| 套 | 前 3 | 首推判定 |
|---|---|---|
| A（API 原始） | MIND 数据集论文 / Multilinguality / MIND Your Language | 部分符合（数据集论文无训练代码） |
| B（原排序，无证据） | 同 A 构成 | 部分符合（门槛回退仍在） |
| C（证据排序） | **NewsReX** / MIND / Understanding… | **完全符合 ✓** |

对比第一轮：A 首推 MIND 部分符合、B/C 首推 Multilinguality 不符合，前 3 全是数据集类论文。

### T5 序列推荐 Amazon-Book —— ⚠️ 部分改善（找到一篇，但只算部分符合）

| 检查项 | 第一轮 | 第二轮 |
|---|---|---|
| 前 10 有无完全符合项 | 无 | **无完全符合；最佳为 LISRec（部分符合，KDD 2026，合并第 2 名/补充查询 supRank 1）** |
| 是否进前三 | — | 证据后**成为排序 C 首推** |

LISRec 核对：序列推荐 ✓、官方仓库 ✓（NEUIR/LISRec，完整 9 步复现指南 `bash scripts/train_mrec.sh`）；但数据集为 **Amazon Product 2014（Beauty/Sports/Toys）+ Yelp 2020，不是 Amazon-Book ✗**，README 未写 NDCG@10 ✗ → 条件 2/4，部分符合。

对比第一轮：前三全部主题不符（HIN/跨域/类型预测），首推不符合。本轮首推从「主题不符」变为「部分符合、有官方可复现入口」，但**没有完全符合条件的论文**——检索层还能继续改（如把数据集名换成更精确的 `Amazon-book NDCG` 变体），排序层没有问题（LISRec 已是唯一带证据候选，正常排到首位）。

### T3 经典矩阵分解 MovieLens —— ❌ 无改善（按规则继续查检索词和候选覆盖，已查到根因）

| 检查项 | 第一轮 | 第二轮 |
|---|---|---|
| 前 10 有无完全符合项 | 无 | 仍无（补充查询新增 19 篇候选，仍全是边缘论文） |

按规则继续追查，做了两组实验：

1. **换检索词**（`SVD matrix factorization MovieLens`、`probabilistic matrix factorization MovieLens`、`collaborative filtering MovieLens implementation baseline`）：S2 相关性排序仍返回 0 引证新论文或课程报告，经典论文不进前 20。
2. **候选池加深**（SEARCH_LIMIT=20→50，临时实例 8788）：经典论文确实被捞进来——「Matrix factorization for recommendation with explicit and implicit feedback」（2018，89 引）在第 24 名、「Regularizing MF with User and Item Embeddings」（2018，74 引）第 26 名、「MF With Rating Completion: Enhanced SVD」（2017，83 引）第 45 名。**但对这 4 篇经典候选逐一查证据：全部无官方仓库**。

**T3 根因结论**：不是检索词的问题，而是**经典 MF 论文普遍没有官方代码仓库**。用户条件③「仓库文档给出训练命令」在「经典 MF」这个主题上基本无解——有仓库的是第三方实现（Surprise、LibRec 一类），而系统按设计不把第三方仓库当官方入口（宁可漏报不误报）。这条要在作品帖里如实写：这是条件组合本身的现实约束，不是系统 bug。

## 三、验收题（未参与调参）

两道新题与 T1–T5 数据集不重叠（V1 = CTR 预测/Criteo，V2 = 知识图谱推荐/Last.FM），补充查询构造规则相同，用于检验改动是否泛化。首次运行两题补充查询均撞 S2 限流，等待 4 分钟后重跑成功（补充查询分别新增 18/19 篇候选，去重后合并 38 篇）。

| 任务 | 前 10 有完全符合项 | 前三/首推 | 证据 |
|---|---|---|---|
| V1 CTR/Criteo | 无（DQ-MCTR、HE-DeepFM 等均无仓库） | B/C 均无满足门槛候选，回退 | 前 8 篇全部「待核验」 |
| V2 KG 推荐/Last.FM | 无 | 同上 | 前 8 篇全部「待核验」 |

**验收结论：改动无回归（合并与扩证据范围没有劣化排序），但 V1/V2 没有复现 T4 式改善。** 两题候选池与 T3 同病：S2 相关性排序返回大量边缘会议论文，且这些论文普遍无官方仓库。说明本轮改动的有效性是**主题依赖**的——在「有被良好索引的开源框架论文」的主题上（T4 NewsReX）有效，在「候选池本身贫瘠」的主题上（T3、V1、V2）改善不了。T4 的改善不是调参过拟合，但也不能外推为普遍提升。

## 四、完整演示：T4 NewsReX 全链路

**结论先行：这次改善的主因是「多搜到了一篇合适论文」，辅因是「证据覆盖扩大把原有排序的盲区打开」。两者缺一不可。**

### 1. 补充查询找到的论文

- 原查询 `news recommendation MIND` 前 20 篇：NewsReX **不在其中**（第一轮前 10 也没有）。
- 补充查询 `neural news recommendation MIND baseline`：NewsReX 排**补充查询第 3**。
- 交错合并后 NewsReX 在合并名单第 6 名，进入前 10 存档。

### 2. 运行证据（/api/evidence/find 自动产出）

```
状态：已核对运行说明（relation=official，仓库 README 为来源）
仓库：https://github.com/igor17400/NewsReX
复现入口：数据集：MIND-small, Japanese｜命令：uv run python src/train.py experiment=mind/nrms framework=jax｜指标：AUC, MRR, NDCG@5, NDCG@10
原文引用（3 条）：
  [dataset]   "We report comprehensive experiments on the MIND-small benchmark with multiple seeds…"
  [trainCmd]  "uv run python src/train.py experiment=mind/nrms framework=jax"
  [evalMetric]"All models are evaluated on: AUC / MRR / NDCG@5 / NDCG@10"
```

字段级审计：数据集、命令、指标三段都有 README 原文直接支持（对比第一轮 BSPM 的「命令绑定错误数据集」问题，本例命令与 MIND-small 对应，无错绑）。人工复核补充：README 明确支持 PyTorch 后端（`uv sync --extra pytorch`、`framework=pytorch` 示例命令），满足用户「PyTorch 实现」的要求。

### 3. 如何创建复现记录（产品操作路径）

1. 结果页点「查找复现证据（前 8 篇）」→ NewsReX 卡片出现自动证据（查询状态、引用、来源链接）；
2. 在 NewsReX 论文卡上点「创建复现记录」→ 打开 ReplicationPanel 表单；
3. 登记：数据集 `MIND-small`、命令 `uv run python src/train.py experiment=mind/nrms framework=pytorch`（选 PyTorch 后端）、指标 `NDCG@10`，状态先选「已核对运行说明」，实跑后升级「已实跑」；
4. 人工记录优先于自动证据：若先建了人工记录，自动结果单独保存，排序以人工核验为准。

### 4. 新旧并排（作品帖用）

| | 第一轮 T4 | 第二轮 T4 |
|---|---|---|
| 首 推 | Multilinguality（0 引证期刊扩展版，无训练代码） | **NewsReX（官方开源框架，MIND-small，含训练命令与指标）** |
| 前三构成 | 3 篇全是数据集类论文 | NewsReX + MIND 数据集论文 + Understanding… |
| 完全符合数（前3） | 0 | **1** |
| 门槛回退 | 有（无满足门槛候选） | 消除 |

**归因拆解**（两个因素各自不可缺少）：
- **只做补充查询、不扩证据范围**：NewsReX 在合并第 2-6 名，但证据只查 B 前 5，查不到它的仓库 → 门槛回退依旧，首推不变。
- **只扩证据范围、不做补充查询**：B 前 8 里没有 NewsReX（第一轮候选池里根本没有这篇论文）→ 查证范围再大也查不到。
- 实际路径：补充查询把 NewsReX 带进候选池（supRank 3）→ 交错合并让它进入 B 前 8 → 证据范围扩大让系统查到它的官方仓库 → 「已核对运行说明」使它通过复现门槛 → 成为首推。

## 五、发现与后续

1. **「多搜到」与「排得准」在 T4 是串联关系**，不是二选一：检索层产出合格候选，证据层负责把它认出来，排序层（门槛+证据特征）负责把它送到首推。三环都通才有效。
2. **S2 限流是本轮最大的工程摩擦**：V1/V2 补充查询两次撞限流需等待重跑；正式产品若做双查询，需要查询缓存或认证 key。
3. **交错合并是必要设计**：追加式合并会让补充查询论文全部沉底（本轮已验证并放弃该实现）。
4. **T3 的教训**：候选池加深（limit=50）能把经典论文捞进池子，但「经典 MF + 官方仓库训练命令」这组用户条件在现实中近乎无解——经典论文普遍无官方代码。这类任务应该引导用户放宽口径（接受第三方实现）或改主题（接受现代 MF 变体）。
5. **证据范围 5→8 的成本**：每任务多 3 次 GitHub 查证（约 +24s 与 6 个配额）。可考虑「查到 2 篇已核对即停」的提前终止策略。
