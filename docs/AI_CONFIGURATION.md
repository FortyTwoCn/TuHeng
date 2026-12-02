# AI、邮件与网站配置

[返回文档目录](README.md)

平台设置仅网站管理员可操作。学校管理员和教师使用已配置的服务；业务页面不读取供应商密钥。保存密钥、修改邮件和敏感任务命令要求近期密码验证，授权有效期为 10 分钟。

## AI 中心

入口：`/admin/models`。按“供应商 → 模型 → 任务绑定”配置，三者分别有版本。

1. **供应商**：设置 Base URL、协议、加密密钥、超时、总并发和日请求预算。支持 `OPENAI_CHAT_COMPLETIONS` 与 `ANTHROPIC_MESSAGES`。
2. **模型**：填写供应商实际模型 ID，明确文本、图像、结构化输出、温度与 token 参数能力。必要时覆盖协议、Base URL 或相对 endpoint；不能仅凭“兼容接口”推断图像和 JSON Schema 能力。
3. 在**任务绑定**中分别设置七项任务的模型、输出模式、参数及学校和个人日预算。作业与自测评分分别使用 `grading.assignment` 和 `grading.selftest`。
4. 保存、检查并启用所需记录。后台提供的模型测试会调用实际服务并可能计费；协议替身测试通过不能证明真实模型准确率。

供应商总并发及预算由 Redis 跨 Worker 共享。无合法配置、能力不符、密钥失效或预算受限时，任务显示相应状态，不生成替代分数。配置变更形成新版本，无需重启；旧运行仍使用创建时的快照。

### 题库辅助任务

教师在 `POST /api/questions/ai` 中用 `action` 选择步骤。图片参数使用统一上传接口返回的私有资源 ID。成功响应含 `invocationId`、`warnings` 和 `confirmed: false`，教师核对后通过既有建题接口保存正式版本。

| action | 任务绑定 | 输入 | 返回字段 |
| --- | --- | --- | --- |
| `photo-analyze` | `question.analyze` | `questionAssetId`、可选 `answerAssetId` | 题型、题干、候选答案、章节知识点和编辑器建议 |
| `image-to-svg` | `question.image_to_svg` | `questionAssetId` | `stemSvg` |
| `photo-geometry` | `question.extract_geometry` | 图片 ID、`editorType`、`continueOnProblem`、独立作答时的 `studentEditorType` | `geometryDocument`、`answerGeometryDocument` |
| `explain` | `question.explain` | 标题、题干、客观题型和 `objectivePayload` | `explanation` |
| `animation` | `question.animation` | 标题、题干、作图模式和两份图纸 | 带 `constructionAnimation` 的 `explanation` |

缺少参考答案时，拍照识别保留可读的选项和填空，把尚待教师补全的 `correctKeys` 或 `acceptedAnswers` 标为 `null`。

前三项要求模型支持图片。绑定缺失时接口返回 HTTP 409、`AI_BINDING_NOT_CONFIGURED` 和具体任务名称。每次重试使用该步骤当前生效的绑定并生成一条调用记录。

### 密钥与服务出口

主密钥通过 `TUHENG_SECRET_KEYS` / `TUHENG_SECRET_ACTIVE_KEY` 部署，数据库只保存加密 SecretRecord。接口和页面不返回已保存密钥明文。密钥初始化、轮换和备份见[运行指南](OPERATIONS.md)。

受控内部模型和 SMTP 服务使用精确 `host:port` 出口白名单。服务器仍验证目标地址和协议，不允许通过供应商地址绕过资源与网络限制。

运行时不再回退到 `AI_*` 环境配置。`npm run model:sync` 已停用，旧配置只可通过显式导入工具迁移，详见[旧身份与模型迁移](DATABASE.md#旧身份与模型迁移)。

## AI 任务管理

入口：`/admin/jobs`。列表支持筛选、分页、状态轮询和单条详情，默认响应仅含诊断所需元信息，不暴露原始作答、请求原文或完整模型响应。

| 操作                 | 行为                                                                                   |
| -------------------- | -------------------------------------------------------------------------------------- |
| 安全重试原配置       | 要求合法原快照及可用凭据，沿用原题目、作答与模型依据；排队或运行中的任务不可重复触发。 |
| 使用当前配置新建运行 | 重新验证当前配置并新建 run，保留父运行及审计；不覆盖历史建议和教师成绩。               |

两种操作都有近期身份验证与请求幂等校验。没有原快照的旧任务只能新建运行，不能补入当前配置后冒充原配置重试。请求结果未知时先刷新核对，不连续重复提交。

AI 只产出建议。评分契约、整数分、未知值与正式成绩保护见[评分架构](GRADING_ARCHITECTURE.md)。

## 邮件服务

入口：`/admin/settings/mail`（系统设置 → 邮件服务）。配置 SMTP 主机、端口、安全方式、认证、发件名称/地址、超时与发送限额。

以下是四个独立动作：

1. **保存新版本**：保存配置，密码留空时沿用明确选中来源版本的凭据。
2. **测试连接**：验证该已保存版本的连接、TLS 和认证。
3. **发送测试邮件**：验证 SMTP 接受邮件；不等同于收件箱已经送达。
4. **启用版本**：切换实际使用版本；与其他管理员并发操作冲突时返回明确反馈。

管理员首次改密后可以进入后台，通过用户中心选择绑定邮箱。学校管理员和教师仍须验证邮箱。验证码有效期 5 分钟、最多失败 5 次、重发间隔 60 秒，并受账号、网络和平台发送预算限制。

教学通知由 Worker 使用同一 SMTP 配置异步投递。配置 `NEXTAUTH_URL` 为站点公开 HTTPS 地址，用于邮件的工作空间链接。“教学邮件投递”显示等待、处理中、已提交至 SMTP、失败、跳过和不确定状态。收件规则见[通知指南](RESOURCES_NOTIFICATIONS.md#站内通知和邮件)。

连接失败、认证失败、证书问题和发送状态未知应分别排查；不能通过关闭 TLS 校验解决。没有真实 SMTP 的自动化测试只使用本地协议替身，不宣称外部邮件已送达。

## 网站信息

入口：`/admin/settings/site`（系统设置 → 网站信息）。备案号按单行纯文本保存，最多 120 字符，留空则隐藏。所有页面共用根布局页脚；保存页面刷新页脚，其他页面重新加载后读取当前值。

配置以 `SiteConfigurationVersion` 追加版本并审计，并发旧版本保存返回冲突且保留草稿。公开读取接口 `/api/settings/site` 仅返回备案信息及版本，不返回 SMTP、密钥或账号信息。数据库暂不可用时，页脚读取失败不会阻断登录页。
