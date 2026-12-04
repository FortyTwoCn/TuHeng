# 题库作图与参考答案验收

## Milestone 23 作图区一致性与参考答案格式审查

2026-12-04。教师在生产版网页录题并布置作业，学生使用独立登录会话打开作业。Playwright 导出两端尚未落笔的图纸，逐字段比较文档，并比对可用绘图命令与题图面板。

| 场景 | 验收内容 | 页面证据 |
| --- | --- | --- |
| 接续原题 | 修改题干端点和网格后，教师参考答案与学生作业继承同一份最新题图。题干保持只读，落笔进入作答图层。已有答案在题图更新后保留图元 ID 与引用。 | [教师参考答案](m23-continue-teacher.png) · [学生作业](m23-continue-student.png) |
| 独立作图 | 两端均打开正等轴测空图，旁侧显示相同的题目图纸。切换斜二测、三视图及同类型的接续模式后，再次导出并核对标准空图。 | [教师参考答案](m23-independent-teacher.png) · [学生作业](m23-independent-student.png) |
| 格式审查与正式入库 | 开放线段触发两项错误。点击“定位”可见两个悬空端点。补绘闭合轮廓后，终审显示通过，确认操作产生正式题目版本。直接向题库接口提交有断口的答案返回 HTTP 422。 | [断口与定位标记](m23-audit-failed.png) · [修正后终审](m23-audit-passed.png) |
| 拍照转手动与草稿续编 | AI 重建的答案出现断口时，打开参考答案页并定位。教师重新打开草稿可以看到原断口，修正后可以入库。若答案含无效引用，保留成功重建的题图并打开标准空图供教师补绘。 | [拍照重建后人工修正](m23-photo-repair.png) |

专项复现使用生产构建和隔离测试服务，运行 `npm run test:e2e -- answer-editor-parity.spec.ts question-bank-v2.spec.ts`。设置 `CAPTURE_QUESTION_BANK=1` 可重新生成截图。[测试环境说明](../../TESTING.md)

### Milestone 23 整站回归

| 命令 | 结果 |
| --- | --- |
| `npm run typecheck` | 通过 |
| `npm run lint` | 通过，0 警告 |
| `npm test` | 56 个文件，631 项通过 |
| `npm run test:integration` | 18 个文件，103 项通过 |
| `npm run build` | Next.js 生产构建通过 |
| `npm run test:e2e` | 248 项通过，用时 8.6 分钟 |

## Milestone 22 题库提交与 CAD 参考答案验收

2026-12-02。使用隔离的 PostgreSQL、Redis、私有 S3 测试存储、Worker 和 Next.js 生产构建验收。Playwright 使用实际登录、上传、题库、复核和成绩发布接口。模型返回由自动化测试专用的本地 HTTP 服务控制，可复现绑定缺失、识别失败、答案模糊和分步重试。

| 场景 | 验收内容 | 页面证据 |
| --- | --- | --- |
| 上传与粘贴 | 文件选择及相机输入均隐藏，支持拖放和剪贴板 PNG/JPEG。浏览器用例检查原生控件布局并用 Ctrl+V 上传图片。 | [拍照上传](photo-upload.png) |
| 选择题与题干配图 | 删去中间选项后正确答案随字母重排。在题干下生成 SVG，教师可在后续版本重新打开私有原稿，学生按发布设置查看配图。终审可直接改标题、题干和讲解。 | [选择题终审](choice-review.png) · [学生作答](choice-answer.png) |
| 填空题与知识点 | 每空单行填写标准答案，高级区设置等价答案、大小写与容差。推荐章节可直接创建，也可随推荐知识点一并创建并勾选。 | [填空作答](fill-answer.png) · [逐项复核](fill-comparison.png) |
| 两份标准 CAD 图纸 | 正式作图题的题图、答案图均使用 `tuheng.geometry/3.0.0`。续画保留题干图层，独立作答可使用另一编辑器。终审优先用正交答案重建，独立轴测答案使用正交题图生成 3D，动画沿用答案图元。 | [独立作答](independent-answer.png) · [作图终审](drawing-review.png) · [播放步骤与模型](solid-animation.png) |
| 拍照识别与补全 | 自动处理或识别后暂停核对题型、编辑器与是否续画。每步可以重跑，整组可以重识别。选择、填空或 CAD 答案缺失时保留已识别内容，定位到手动补全项。 | [分步核对](photo-confirm-mode.png) · [重跑步骤](photo-retry.png) · [待人工补全](photo-missing-answer.png) · [客观题流程](photo-objective-pipeline.png) · [作图题流程](photo-drawing-pipeline.png) |
| 草稿与连续录题 | 未保存离开确认，刷新后可恢复或丢弃草稿，待确认版本从题库列表续编。提交下一题保留范围、题型和章节。 | [待确认版本](pending-draft.png) · [连续录题](continue-authoring.png) |
| 教师复核、学生开放和 AI 比对 | 开放后可在成绩页查看只读参考图、动画和 3D。集成测试核查发布前、发布后、撤回开放后的可见性，以及原草图下载权限。评分请求冻结题图、学生图和标准答案图，教师另行确认和发布正式成绩。 | [学生查看 CAD 参考答案](drawing-released.png) · [已发布成绩](released-result.png) |
| 三级题库与模型绑定 | 验证私有、学校和共有范围，跨教师选题布置作业；用后台调用快照核对五项 AI 任务绑定。 | [题库筛选](library-school.png) · [作业选题](assignment-picker.png) · [模型绑定](ai-task-bindings.png) |

### 整站回归

| 命令 | 结果 |
| --- | --- |
| `npm run typecheck` | 通过 |
| `npm run lint` | 通过，0 警告 |
| `npm test` | 55 个文件，612 项通过 |
| `npm run test:integration` | 17 个文件，102 项通过 |
| `npm run build` | Next.js 生产构建通过 |
| `npm run test:e2e` | 243 项通过，含 7 项题库专项，用时 9.2 分钟 |

### 复现

使用[测试环境说明](../../TESTING.md)准备隔离数据、测试账号和 SMTP 证书。将 `TEST_AI_BASE_URL` 指向空闲的本机回环地址，例如 `http://127.0.0.1:34123/v1`，把对应的精确主机与端口加入测试 Web 的 `TUHENG_OUTBOUND_ALLOWLIST`。Playwright 专项自行启动和关闭协议服务。

在同一隔离配置下执行 `npm run build` 并启动生产 Web 和 Worker。设置 `TEST_PRODUCTION_BUILD=1`，运行 `npm run test:e2e`。仅复现本专项时运行 `npm run test:e2e -- question-bank-v2.spec.ts`。设置 `CAPTURE_QUESTION_BANK=1` 会更新本目录的截图。
