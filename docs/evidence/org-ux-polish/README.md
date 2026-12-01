# 教学组织管理验收

## Milestone 17

- 人员筛选按当前学校、人员类型和搜索词计算数量。未分班统计使用启用的课程、开课和教学班关系。人员名单导出包含当前筛选结果的全部页。
- 批量操作每次最多 200 人。移班与转班使用单事务，重置生成同一凭据批次，启停保护当前账号和学校最后一位启用的管理员。
- Excel 向导可一键确认已有教师匹配，保存映射后自动复检。异常清单保留 Excel 原列并附错误列、错误原因，修正后可重新上传。
- 教师与管理员可查看本班近期作业并预选班级受众。学生班级主页按发布快照显示个人作业进度和获准查看的公告。
- 站点审计和教师工作台共享中文动作及业务摘要。站点审计支持类别、关键词和翻页。

### 全量回归

2026-12-02 在独立工作树执行，基线为 Milestone 16 的 `1b5694e`。集成测试与生产浏览器测试分别使用隔离数据库、队列和私有 S3 桶。浏览器连接 Next.js 生产服务和配套 Worker。

| 命令 | 结果 |
| --- | --- |
| `npm run typecheck` | 通过 |
| `npm run lint -- --max-warnings=0` | 通过，0 错误、0 警告 |
| `npm test` | 52 个文件，571 项通过 |
| `npm run test:integration` | 14 个文件，87 项通过 |
| `npm run build` | 生产构建通过 |
| `npm run test:e2e` | 235 项通过，含 3 项 M17 用例及 M16 回归 |

### 验收截图

截图使用隔离测试夹具。凭据截图仅展示交付选项。

| 场景 | 截图 |
| --- | --- |
| 人员状态筛选、当前页选择与批量栏 | [人员批量管理](m17-people-batch.png) |
| 班级入口、已提交人数与待复核数 | [教师班级详情](m17-teacher-class.png) |
| 二次验密后的合并交付批次 | [批量凭据交付](m17-batch-credential.png) |
| 学生手机端的授课教师、公告和作业进度 | [学生班级主页](m17-student-class-mobile.png) |
| 复检异常行与单元格错因 | [导入异常预览](m17-import-errors.png) |
| 按账号类别和学号搜索中文事件 | [操作审计](m17-audit.png) |

[M17 单元测试](../../../tests/unit/organization-m17.test.ts) · [M17 集成测试](../../../tests/integration/organization-m17.test.ts) · [M17 浏览器用例](../../../tests/e2e/organization-m17.spec.ts)

## Milestone 16 验证记录

在独立工作树中运行生产构建、数据库迁移和测试。浏览器连接 Next.js 生产服务及配套 Worker。

| 验证命令 | 结果 |
| --- | --- |
| `npm run typecheck` | 通过 |
| `npm run lint -- --max-warnings=0` | 0 错误，0 警告 |
| `npm test` | 51 个文件，566 项通过 |
| `npm run test:integration` | 13 个文件，79 项通过 |
| `npm run build` | 生产构建通过 |
| Playwright 生产 E2E | 61 项通过 |

### Playwright 生产验收

```sh
npm run test:e2e -- org-ux-polish.spec.ts organization-layout.spec.ts school-teaching.spec.ts ui-management.spec.ts identity-ai.spec.ts profile-notifications.spec.ts workflow.spec.ts cad-interaction.spec.ts geometry.spec.ts geometry-milestone2.spec.ts geometry-pen.spec.ts
```

| 用例文件 | 通过项数 |
| --- | ---: |
| [org-ux-polish.spec.ts](../../../tests/e2e/org-ux-polish.spec.ts) | 3 |
| [organization-layout.spec.ts](../../../tests/e2e/organization-layout.spec.ts) | 5 |
| [school-teaching.spec.ts](../../../tests/e2e/school-teaching.spec.ts) | 4 |
| [ui-management.spec.ts](../../../tests/e2e/ui-management.spec.ts) | 9 |
| [identity-ai.spec.ts](../../../tests/e2e/identity-ai.spec.ts) | 5 |
| [cad-interaction.spec.ts](../../../tests/e2e/cad-interaction.spec.ts) | 7 |
| [geometry-milestone2.spec.ts](../../../tests/e2e/geometry-milestone2.spec.ts) | 3 |
| [geometry-pen.spec.ts](../../../tests/e2e/geometry-pen.spec.ts) | 12 |
| [geometry.spec.ts](../../../tests/e2e/geometry.spec.ts) | 6 |
| [profile-notifications.spec.ts](../../../tests/e2e/profile-notifications.spec.ts) | 3 |
| [workflow.spec.ts](../../../tests/e2e/workflow.spec.ts) | 4 |

[M16 单元测试](../../../tests/unit/org-ux-polish.test.ts) · [M16 集成测试](../../../tests/integration/org-ux-polish.test.ts) · [名单导入来源回归](../../../tests/integration/roster.test.ts)

### 界面截图

- [学校快速切换](school-switcher.png)
- [本校学生多选入班](class-multiselect.png)
- [粘贴预览及同批建号](class-paste.png)
- [遮盖账号和密码的交付卡](credential-cards.png)
- [凭据批次的来源与创建人](credential-batch.png)
- [手机端学生转班](student-transfer-mobile.png)
- [逐位管理联合教师](co-teaching.png)
