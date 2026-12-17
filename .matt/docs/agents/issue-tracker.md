# GitHub Issues

唯一工单库为个人 Fork [MikuHello/clash-verge-rev](https://github.com/MikuHello/clash-verge-rev/issues)。裸编号均指该库。每次使用 gh issue、gh label 等命令显式传入 `-R MikuHello/clash-verge-rev`，API 路径明确指定该仓库。不得依赖 Fork 的默认远程选择。不要向 upstream 发布工作项。PR 不参与分流。

## 本机草稿

建议、调研和讨论稿统一放在仓库根目录下的 `.matt/scratch.local/`，不提交、不分流。只有用户明确要求发布规格或拆票时才整理成公开工作项。保留原稿，移除私密信息、本地路径和凭据。正式内容应独立可读。

## 规格与工单

- to-spec 将需求写为一张 `[Spec] <标题>` 父 Issue，按技能模板记录背景、用户故事、范围及验收标准，添加 `ready-for-agent`。
- to-tickets 先查找已有规格，避免重复发布。每张实施票创建为 `[Task] <标题>`，使用 `--parent <规格编号>` 关联。直接从讨论拆票且没有规格时，可创建独立工单。
- 按依赖顺序建票，用 `--blocked-by <前置票编号>` 记录阻塞。只在原生关联不可用时用正文中的 `Part of #N` 或 `Blocked by: #N` 作为后备。所有前置票关闭后才可实施。
- 读取工作项时查看正文、评论、标签和关联。讨论追加在对应 Issue 下。分流按同目录的 triage-labels.md 执行。拆票时保留父 Issue，交付前核对验收标准。
- GitHub 为正式工作项的唯一记录，不生成本地票据副本。写入失败时核对远程结果，避免重复创建。

## Wayfinder

用标记为 `wayfinder:map` 的 Issue 保存地图，子 Issue 按类型标记 `wayfinder:research`、`wayfinder:prototype`、`wayfinder:grilling` 或 `wayfinder:task`。首次使用时按需创建对应标签。按地图顺序选择首张仍开放、无人认领且无未解决阻塞的子票。先指派给当前开发者，完成后评论答案、关闭子票，再把摘要和链接补入地图的 `## Decisions so far`。
