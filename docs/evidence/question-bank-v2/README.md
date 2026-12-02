# 题库工作台验收

2026-12-02，在隔离 PostgreSQL、Redis 和私有 S3 测试存储上运行 Next.js 生产构建、Worker 和 Playwright。页面经过实际登录、上传、题库 API、评分用例和教师发布流程。题库模型由仅在自动化测试中启动的本地 HTTP 服务提供。

| 场景 | 页面证据 | 验收内容 |
| --- | --- | --- |
| 三级题库与作业选题 | [学校题库筛选](library-school.png) · [跨题库选题](assignment-picker.png) | 本人私有、本校和共有范围，按题型、章节、知识点和关键词筛选，查看他人题目、复制和跨教师布置作业 |
| 手动选择题 | [教师终审成稿](choice-review.png) · [学生多选作答](choice-answer.png) | 创建章节和知识点，上传转 SVG，生成并修改讲解，返回核对后确认版本，保存并恢复学生草稿 |
| 手动填空题与复核 | [逐空作答](fill-answer.png) · [教师逐项比对](fill-comparison.png) · [开放后的正式成绩](released-result.png) | 多空、等价答案、逐项建议与人工复核，标准答案和讲解须满足教师发布和开放条件 |
| 作图题 | [独立轴测作答](independent-answer.png) · [作图终审](drawing-review.png) · [三维模型与步骤播放](solid-animation.png) | 原题续画锁定底图，独立模式并排参照题图；步骤文字可编辑，支持三维视角切换与不适用图形的提示 |
| 拍照 AI 录入 | [双图上传](photo-upload.png) · [失败步骤重试](photo-retry.png) · [客观题流水线](photo-objective-pipeline.png) · [作图题流水线](photo-drawing-pipeline.png) | 两张图片分别保留。分支依次完成识别、SVG 或 CAD 提取、讲解或动画。重试保留已完成阶段 |
| AI 中心 | [任务绑定](ai-task-bindings.png) | 在 AI 中心分别绑定五个模型，通过供应商收到的模型 ID 和后台调用快照交叉核验 |

## 整站回归

| 命令 | 结果 |
| --- | --- |
| `npm run typecheck` | 通过 |
| `npm run lint` | 通过，0 警告 |
| `npm test` | 54 个文件，607 项通过 |
| `npm run test:integration` | 17 个文件，98 项通过 |
| `npm run build` | Next.js 生产构建通过 |
| `npm run test:e2e` | 生产构建下 241 项通过，含上述 5 个题库专项，用时约 8 分 30 秒 |

## 复现

使用[测试环境说明](../../TESTING.md)准备隔离数据、测试账号和 SMTP 证书。将 `TEST_AI_BASE_URL` 指向空闲的本机回环地址，例如 `http://127.0.0.1:34123/v1`，把对应的精确主机与端口加入测试 Web 的 `TUHENG_OUTBOUND_ALLOWLIST`。Playwright 专项自行启动和关闭协议服务。

在同一隔离配置下执行 `npm run build` 并启动生产 Web 和 Worker。设置 `TEST_PRODUCTION_BUILD=1`，运行 `npm run test:e2e`。仅复现本专项时运行 `npm run test:e2e -- question-bank-v2.spec.ts`。设置 `CAPTURE_QUESTION_BANK=1` 会更新本目录的截图。
