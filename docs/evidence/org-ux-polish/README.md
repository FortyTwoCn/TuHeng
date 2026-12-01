# Milestone 16 验证记录

在独立工作树中运行生产构建、数据库迁移和测试。浏览器连接 Next.js 生产服务及配套 Worker。

| 验证命令 | 结果 |
| --- | --- |
| `npm run typecheck` | 通过 |
| `npm run lint -- --max-warnings=0` | 0 错误，0 警告 |
| `npm test` | 51 个文件，566 项通过 |
| `npm run test:integration` | 13 个文件，79 项通过 |
| `npm run build` | 生产构建通过 |
| Playwright 生产 E2E | 61 项通过 |

## Playwright 生产验收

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

## 界面截图

- [学校快速切换](school-switcher.png)
- [本校学生多选入班](class-multiselect.png)
- [粘贴预览及同批建号](class-paste.png)
- [遮盖账号和密码的交付卡](credential-cards.png)
- [凭据批次的来源与创建人](credential-batch.png)
- [手机端学生转班](student-transfer-mobile.png)
- [逐位管理联合教师](co-teaching.png)
