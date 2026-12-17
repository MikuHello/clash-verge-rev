# Matt 工作分支

个人 Fork 的 `matt` 分支是 Matt 工作区。使用已安装的 Matt Skills，项目约定优先于技能模板。

## Agent skills

### Issue tracker

仅在个人 Fork `MikuHello/clash-verge-rev` 的 GitHub Issues 管理正式工作项。规格用父 Issue，实施工单用子 Issue，详见 `.matt/docs/agents/issue-tracker.md`。所有技能统一使用现有的 `.matt/scratch.local/` 存放本机建议、调研和草稿，不另建草稿区，不强制暂存草稿。仅将适合公开的内容写入正式资料。

### Triage labels

正式工作项使用五个默认分类，见 `.matt/docs/agents/triage-labels.md`。

### Domain docs

项目共用一份术语表和一组架构决策。探索代码前按 `.matt/docs/agents/domain.md` 查阅。

## 提交与上游贡献

- Matt 流程产生的资料、工作流配置和相关忽略规则独立提交，标题统一为 `matt: <摘要>`，例如 `matt: 更新工单分流规则`。仅同步到个人 Fork 的 `origin/matt`。
- 可交付的源码、测试及项目文档按项目惯例提交，如 `feat: ...`、`fix: ...`、`test: ...`。即使使用 Matt 技能开发，也按交付内容分类。按路径暂存，提交前检查 `git diff --cached`，禁止混入工作区资料。
- 保持 dev 干净。禁止将 matt 整体合并或压缩合并到 dev 或上游 PR 分支。从同步后的 dev 创建功能分支，逐个检查并按依赖顺序 cherry-pick 交付提交，跳过所有 `matt: ` 提交。
- 提交 PR 前对照目标分支检查完整差异和提交历史，例如 `git diff upstream/dev...HEAD` 与 `git log --oneline upstream/dev..HEAD`，确认不含 Matt 资料、个人忽略规则及无关改动。
