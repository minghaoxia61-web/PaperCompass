# LightGCN 在 Gowalla 上的真实数据复现实验

使用作者仓库给出的 Gowalla 固定划分。脚本独立实现三层 LightGCN，使用对称度归一化、层均值、BPR 损失和 Adam。用全部测试用户评测，对每个用户从未在训练中交互的物品中取前 20。训练有 810,128 次交互，测试有 217,242 次交互，共 29,858 个用户与 40,981 个物品。

[论文第 4.1 节及表 3](https://arxiv.org/html/2002.02126#S4.T3) · [作者仓库及数据划分](https://github.com/kuandeng/LightGCN/tree/b067ec05f16a24e0e1efe63cd82385f0c469af20/Data/gowalla)

| 指标 | 本地第 12 轮 | 论文表 3 的三层 LightGCN | 本地减原文 |
| --- | ---: | ---: | ---: |
| Recall@20 | 0.09741672 | 0.1823 | -0.08488328 |
| NDCG@20 | 0.08459898 | 0.1555 | -0.07090102 |

两者采用相同的划分与全量排序口径。本地为单种子、12 轮和 16,384 的批大小。论文采用 1,024 的默认批大小，通常训练约 1,000 轮，并沿用 NGCF 的验证与早停策略。上表是相同评测口径下的描述性差距，训练设置还有差异，结论限于短程训练和评测流程已经跑通。

## 复算

将上述提交目录的 `train.txt` 和 `test.txt` 下载到同一文件夹。Windows CPU 环境使用 Python 3.12、PyTorch 2.15.0+cpu、NumPy 2.5.5 和 SciPy 1.18.1。

```text
python scripts/reproduce-lightgcn.py <Gowalla 数据目录> --epochs 12 --batch-size 16384 --threads 8 --seed 42
```

随机种子 42，学习率 0.001，嵌入维数 64，L2 系数 0.0001。12 轮训练及评测共用时 36.71 秒。原始运行输出包含数据文件的 SHA-256 和测试指标，可直接粘贴到文献台的「导入实验日志」。 [运行日志](data/lightgcn-gowalla-run.txt)

在文献台打开「我的课题」并选择「从文件恢复课题」，可直接查看已保存的本地测试记录与论文来源。 [可导入的课题备份](data/lightgcn-gowalla-project.json)
