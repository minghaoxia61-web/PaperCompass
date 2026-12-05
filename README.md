# 文献台 · PaperCompass

文献台是一个面向学生和科研新人的论文检索与复现工作台。输入研究问题后，可以检索论文、核对实验条件与出处，把值得继续研究的论文收录到课题，并记录自己的复现实验。

**[在线体验](https://37mfvlpo5s1kbckfruv.traesite.cn/)**

## 快速体验

1. 输入一个具体问题，例如「找在 MovieLens-1M 上用双向 Transformer 做序列推荐的论文」，查看候选及其检索来源。
2. 打开论文详情，核对数据集、指标和运行配置，再把论文收录到课题。也可以用 DOI、arXiv 链接或完整标题补录已知论文。
3. 如果想直接看完整案例，首页的「打开复现案例」会载入 NewsReX 的已保存快照。「打开实跑对照」可以查看 LightGCN 在 Gowalla 上的本地运行记录与论文报告值。

## 主要功能

| 环节 | 可以做什么 |
| --- | --- |
| 检索与推荐 | 将研究问题拆成主题查询和条件查询，从 Semantic Scholar 与 OpenAlex 获取候选，去重后合并排序。可按各路原始名次浏览。 |
| 证据核对 | 查看论文实验设置、仓库资料或运行配置的出处。题名或摘要里的提及会保留为待核对线索。 |
| 课题管理 | 跨多次检索收录论文，保存收藏、阅读笔记和复现记录，支持 JSON 备份与恢复。 |
| 实验对照 | 登记实验行或预览导入 Markdown 表格，逐项对照数据划分、评测口径和指标。导入本地日志后，可以查看自己的结果与论文报告值及训练设置的差异。 |
| 导出 | 批量导出 RIS 或 BibTeX，复制 LaTeX 引用命令，并下载 Markdown 实验对照或复现报告。 |

课题与读写进度保存在当前浏览器。需要在另一台设备继续时，可在「我的课题」中导出备份，再从文件恢复。

## 本地运行

需要 **Node.js 20.19+** 和 npm。

```bash
git clone https://github.com/minghaoxia61-web/PaperCompass.git
cd PaperCompass
npm ci
npm run dev
```

打开 [localhost:5173](http://localhost:5173)。开发模式同时启动前端和本地 API，API 默认使用端口 8787。

### 可选配置

需要配置时，将 `.env.example` 复制为 `.env`。构建和内置案例无需密钥。

| 环境变量 | 用途 |
| --- | --- |
| `LLM_API_BASE`、`LLM_API_KEY`、`LLM_MODEL` | 接入兼容 OpenAI Chat Completions 的接口，进行结构化需求解析。未配置或解析失败时使用规则解析。 |
| `S2_API_KEY` | 配置 Semantic Scholar 的 API 密钥。 |
| `OPENALEX_API_KEY` | 配置 OpenAlex 的 API 密钥。 |

未配置检索密钥时使用数据源公开额度。联网检索的结果与响应时间受数据源覆盖和限流影响。

### 生产构建

```bash
npm run build
npm run server
```

生产服务同时提供 `dist/` 中的前端和 API。默认地址为 [localhost:8787](http://localhost:8787)，可设置 `PORT`，并通过 `/api/health` 检查服务状态及发布版本。

## 实验与验证

- [LightGCN × Gowalla 实跑报告](eval/report-lightgcn-gowalla.md)记录了公开数据固定划分上的 12 轮 CPU 训练，包含论文表 3、运行日志和训练设置差异。结果用于验证短程训练与评测流程。
- [六题检索对照](eval/report-search-plan.md)记录了双来源查询的命中、耗时和失败情况。[排名融合对照](eval/report-rank-fusion.md)使用同一批候选比较两种合并方式。
- [正文证据回归](eval/report-holdout.md#正文查证上线前回归)汇总了能定位到正文的案例及保留待核对的反例。

```bash
npm run verify
npm run verify:phase3
node scripts/verify-search-recovery.mjs
node scripts/verify-experiments.mjs
node scripts/verify-project-backup.mjs
```

## 代码结构

- `src/` 布局、需求解析与排序、文献库和实验记录
- `server/` 论文检索、精确查找和证据查证
- `scripts/` 回归检查、检索评测和复现实验
- `eval/` 演示课题、原始日志和实验报告
