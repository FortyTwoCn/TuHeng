# 几何编辑器架构

[返回文档目录](README.md)

五种编辑器的浏览器依赖方向为 `geometry-editor → geometry-core → contracts`。几何内核使用 TypeScript 数据与契约。题目、草稿和正式提交由 domain 用例校验，评分链路沿用统一队列、Provider 与教师复核。

## 包内目录

| 包                    | 目录                                                                             | 职责                                                               |
| --------------------- | -------------------------------------------------------------------------------- | ------------------------------------------------------------------ |
| `geometry-core/src`   | `cad/session/`                                                                   | 命令注册、取点、数值推导、状态推进、预览和提交                     |
| `geometry-core/src`   | `cad/`、`primitives/`、`snapping/`                                               | 图元、尺寸与剖面，参数曲线与边界求交，捕捉索引、候选排序与复合约束 |
| `geometry-core/src`   | `audit/`、`reconstruction/`、`animation/`                                        | 投影审查、空间点线面与组合体重建、动画文件与步序求值               |
| `geometry-core/src`   | `document/`、`dxf/`、`reference/`                                                | 文档事务与历史、DXF 编解码、参考图元复制                           |
| `geometry-editor/src` | `viewport/`、`commands/`、`inspector/`                                           | 指针及键盘输入、命令派发、对象摘要与分类型表单                     |
| `geometry-editor/src` | `workspace/`、`document/`、`files/`                                              | 顶栏与状态栏、左右工具轨、宿主文档同步、导入导出                   |
| `geometry-editor/src` | `modules/animation/`、`modules/audit/`、`modules/reference/`、`modules/solid3d/` | 讲解、审核、参考图纸与 Worker 预览                                 |
| `geometry-editor/src` | `styles/`                                                                        | 工作区、对象卡、功能模块和尺寸适配。亮暗调色板定义在 `theme.css`   |

两包的 `index.ts` 提供稳定公共入口。绘图参数、单位、图层权限与实体引用由核心校验，浏览器组件保存正在编辑的草稿与显示状态。

## 统一展开图

VHW 和三视图使用一个 SVG 逻辑图纸、一个毫米比例和一个镜头。图纸 U 向右、T 向上；第一角法左视图在右。`sheet.ts` 集中负责局部坐标与图纸坐标双向变换；`Viewport` 通过实际 SVG CTM 将图纸坐标转换为 CSS 像素。

VH 两面投影复用正投影拓扑、同一比例和镜头。基础轴集合仅含 X，V/H 通过 X-O 展开线分区。DXF 读写走 `dxf/dxf-import.ts`、`dxf/dxf-export.ts`。向图纸写入已转换图元时使用既有文档契约和编辑权限。

A=(30,20,40) 的纸面位置为 V=(-30,40)、H=(-30,-20)、W=(20,40)。学生实际输入独立保存，新作图按落笔位置自动识别归属。多步操作锁定第一步框架，跨轴拖动保留对象的 viewId。“完整展开图”适应整张纸。历史 `kind: 'line'` 保留几何与 `SHEET` 裁剪规则，并以只读对象提供参考捕捉。

正等轴测与斜二等轴仍使用原局部投影参数，分别保留三轴角度/比例和深度角度/缩短系数。各模式共用选择、拖拽、拟合、历史和导出。

## 换面轴

`projection-systems.ts` 保存轴、父投影系、保留/替换/新增投影框架、旧轴正向、展开侧和参考线。普通轴两点定位，平行/垂直轴选择参考线后定位通过点，再点击展开侧并确认。名称自动避免冲突，可编辑；有下级轴或对象依赖的轴禁止直接删除。

新位置的分析遵循 q=a+dot(p-a,t)t，p_new=q+d*n，其中 d 是被替换投影相对旧轴正向的带符号距离。创建轴只增加框架，不生成答案点。支持连续换面，运行时拒绝依赖环。旧 plane 保留读取，迁移后标记 legacyReadOnly；VHW/三视图主入口不再展示三维法向量表单。

## 交互与事务

- `references.ts`：类型化目标、实际参考几何、selectable/snappable/referenceable/editable/deletable；渲染、命中、吸附和构造共享。基准射线、原点与偏移新轴不伪造成答案线。
- `interaction-controller.ts`、`marquee.ts`：点/端点/线身命中、重叠候选、Window/Crossing 精确几何；多选共享节点只移动一次。
- `commands.ts`（core）：构造、精确参数、方向调整与显式轴绑定的纯命令；浮层/详细属性使用同一参数描述。
- `Viewport.tsx` 渲染画布和浮层，`useViewportInteractions` 组装导航、选择、预览与命令。按下时锁定文档版本、命令前缀和 SVG 变换。`useViewportPointerSession` 管理捕获和双指导航，`useViewportSelection` 管理单选、框选和重叠候选。悬停由 `useViewportHover` 更新，夹点和取点分别交给 `useViewportEdits` 与 `useViewportCommandPointer`。
- 指针移动更新预览，松手按原作用域提交。外部换图、取消、意外丢失捕获和失焦会清理未提交手势。只有已被捕获的指针可以结束该指针的操作。
- `usePointerFrames.ts`：合并每帧的移动预览，组件卸载时清理待处理任务。笔迹原始采样由视口单独保留。
- `ViewportScene.tsx` 和 `ViewportDrawing.tsx`：按统一图纸坐标绘制实体、选择、吸附和测量提示。`ViewportProjection.tsx` 与 `ViewportFeedback.tsx` 负责投影面板与可点击反馈。
- `commands/drawing-session.ts`：分步绘图与笔迹应用；`OperationRecovery.tsx`：取消吸附、恢复原笔迹及恢复中断笔迹。
- `topology.ts`：合并点引用、别名和来源、单个对象端点解除连接。不同投影不合并；题干点可作为只读锚点。
- `dependencies.ts` / `reference-relations.ts`：显式交点、贴轴、通过点与有向平行/垂直绑定；拒绝循环或共享端点冲突。交互求解与只读分析分离，声明按实际几何校验。
- `pen.ts`：去重、等弧长采样、稳健圆拟合、残差/转角/闭合分类。直线/圆/圆弧优先，开放笔迹经过屏幕尺度平滑、稀疏插值与双向误差检查后可生成曲线；不再逐个采样点以固定转角拒绝整笔。可靠结果松手自动采用，不可靠结果保留原笔迹。

## 会话、预览和界面

文档存储正式几何。`WorkspaceSession.activity` 互斥表示 CAD 取点、教学构造、换面轴或选择、导航与电子笔。`useCadCommand` 通过同一 reducer 更新会话。`document/useDrawingDocument.ts` 负责宿主值回传、正式提交、题干保护及撤销历史。`sheet.drawingViewAt` 按图纸位置解析操作归属，视口在一次手势或多步命令期间锁定 `viewId`。外部换图会取消旧操作。宿主回传同一文档内容时保留历史。

`preview.ts` 局部更新拖动涉及的点和依赖。`useCadPrecision.ts` 保存数值草稿，计算可用于确认的精确落点。`cadStep` 与 `cadPreview` 共用几何计算。完整验证发生在正式提交时。每次操作对应一个历史项。`OperationRecovery` 可将当前历史项替换为未吸附或未拟合结果。

浏览器的 `commands/commands.ts` 为工具栏和对象卡提供统一注册表与可用性原因。`workspace/controls/` 将历史、文件、命令状态、绘图辅助和左右工具轨分开，共用 `WorkspaceAction`、`EditorPopover`、下拉和按钮组键盘导航。快捷键限定当前工作区，输入字段保留原生文本编辑。

`FloatingInspector` 组装对象摘要、常规图元属性、CAD 图元属性、投影轴和选集属性。`usePropertyDraft` 保存输入字符串，确认时经过核心 `applyProperties` 和正式文档事务。`useInspectorPosition` 用 `@floating-ui/dom` 更新 SVG 锚点，收起、切换和卸载时清理订阅。

`CommandParameters.tsx` 呈现文字、多边形设置和精确坐标表单。统一样式入口 `styles.css` 按主题、工作区、浮动面板、教学模块和响应式覆盖的顺序加载。SVG 直接继承语义变量，原生颜色输入和 Canvas 2D 读取解析后的主题色值。手机摘要保留在对象旁，详细属性抽屉占用内部网格空间。

## 版本和教学边界

CAD 入口 `cad/session/cad-registry.ts` 声明工具组、别名、参数、选集与步骤。`cad-session.ts` 推进设置、选集、取点和确认阶段，`cad-picking.ts` 只在真实取点时同步原始坐标与吸附候选。画布和数值输入都产生 `CadEvent`，`cadPreview` 与 `cadStep` 共用有效参数推导和 `cad-build.ts`。正式提交经文档事务与契约校验进入一次历史记录。

`snapping/snap-index.ts` 为每份文档与投影视图复用边界索引。`snap-objects.ts`、`snap-curves.ts` 和 `snap-projections.ts` 枚举候选点，`snap-ranking.ts` 按屏幕捕捉半径和图纸重合容差排序。上一候选的保留半径为 1.15 倍，排序只加 0.06。斜线方向由经过起点的有限边、28 CSS px 内的边或已采集边提供。邻近和已采集的未连接边采用 2.5° 进入角。

`snap-constraints.ts` 求取满足实际方向、射线和边界的复合交点。`snap-grid.ts` 沿已命中的水平或竖直导线量化自由坐标。跨视图追踪基点通过图纸变换进入当前视图。`snap-intersections.ts` 将虚拟延长交点限制在 8 CSS px 捕捉半径、4° 最小夹角及每条延伸最多 300 CSS px 和 96 mm 内。视口以 `SnapMarker` 绘制候选形状，光标提示的文字由同一候选提供。

基础构造位于 `cad/cad-primitives.ts`，曲线求交与裁剪使用 `primitives/boundary-intersections.ts` 和 `cad/cad-cut.ts`，倒角与圆角使用 `cad/cad-corners.ts`。剖面从 `cad/cad-faces.ts` 的半边分面取得带原始边界参数的闭环，再由 `cad/hatch.ts` 绘制。出题、独立作图、作答和复核共用编辑器与文档模型。

新建文档和编辑事务使用 v3。普通读取和序列化保留历史快照。契约包含投影变换、几何引用、派生轴及工程标注，详见 [Schema](GEOMETRY_EDITOR_SCHEMA.md)。

`geometry-line-style.ts` 统一解析三类业务角色与历史图层。`drafting-styles.ts` 提供默认颜色、线型映射及角色校验。CAD 命令、电子笔、DXF 和对象属性共用这些规则。顶栏与属性卡通过同一个 `LineStyleFields` 提交外观和重分类。角色改变时事务为跨层的新线保留独立控制点，受冻结层及现有引用仍按契约检查。平行和垂直作图命令只生成有限线段。

`combineAnswer` 逐项保护数据库冻结题干、基准视图、已有轴、图层、原点和投影配置，同时依据 `sheet.allowAuxiliaryViews` 允许新增学生轴和其派生视图。不能通过新增轴、伪造所有权或修改基准变换绕过校验。新增字段位于已有 JSONB 文档及字符串版本列，不需要数据库 DDL；历史正式作答不回填或重算。

## 分步作图与三维预览

- `contracts/src/construction-animation.ts` 提供动画 Zod 校验、跨实体引用校验和独立 Schema。几何 3.0 契约复用这套动画定义。保存动画走现有文档历史，删除正式几何时同步整理失效引用。
- 核心 `animation/construction-animation.ts` 校验外部动画，`construction-defaults.ts` 生成默认过程，`construction-state.ts` 按步号求值图元、临时线和定位点。跳步与重播从同一份动画重新求值。
- `ViewportDrawing` 在同一个 SVG 中绘制纸面、主次网格和投影轴。`ViewportEntities` 为 `EntityShape` 附加动画角色、描边时序和联动高亮。`ConstructionOverlays` 负责临时投影线和定位点。评分用例提取只含几何的题干及答案快照。
- `projection-coordinates.ts` 按视图映射轴与正负号统一 V、H、W 的投影坐标。`audit/drawing-audit.ts` 收集视图，调用 `audit-view.ts` 检查线型和轮廓、`audit-alignment.ts` 校验长宽高，再交给 `audit-report.ts` 汇总。实体图检查外部轮廓、投影范围、对应特征与线型，画法几何按同名点检查长对正、宽相等和高平齐，并在二维画布标出不吻合的投影点。
- `reconstruction/spatial-projections.ts` 优先按名称和撇号配对。未标注端点使用显式投影组、跨面辅助线和唯一 X 对齐。X、Z 取自 V 投影，Y 取自 H 投影。`reconstruction/spatial-reconstruction.ts` 与 `reconstruction/spatial-faces.ts` 还原有限空间线段、闭合共面多边形、由相交解线张成的面片、直角标记与投影射线。场景中保留二维落点和图元 ID。
- `audit/drawing-contours.ts` 对实线和虚线计算交点，在半边图中取得最小区域及所属边。圆、圆弧及其他曲线沿用自适应采样。点画线、双点画线、历史导引及 AI 纠错线按其用途排除在实体边界之外。
- `reconstruction/solid-cell-partition.ts` 用平行及倾斜的投影扫掠面裁剪候选凸单元，按每个视图的外部空区和相应视图虚线切点约束的孔道去除单元。`reconstruction/solid-cell-visibility.ts` 以成对射线比较实线处的最近表面变化和虚线处被遮挡的材料进出变化，并检查空白位置的可见表面连续性。`reconstruction/solid-cell-topology.ts` 同时约束棱边投影和棱边周围的占用连续性。`reconstruction/solid-cell-solver.ts` 运行有上限的约束传播和回溯，优先保留缺乏挖空证据的材料。
- `reconstruction/solid-cell-boundary.ts` 移除相邻实体单元的共用面。`reconstruction/solid-mesh.ts` 焊接接缝、三角化并验证有向棱和顶点流形，再计算法线与体积。简单轮廓及显式贯通内环可使用 `reconstruction/solid-panels.ts` 的正交交集路径。上限包括 16,000 个空间分区、11,000 个候选单元、30,000 个网格顶点和 50,000 个三角面。圆柱与圆角的网格精度取决于曲线离散误差。复杂两视图的内部槽深和厚度可能有多解。
- `reconstruction/solid-reconstruction.ts` 提供联合场景返回值 `SOLID` / `DESCRIPTIVE_GEOMETRY`，同时保留实体调用入口 `reconstructSolid3D`。`modules/solid3d/solid-worker.ts` 在浏览器 Worker 执行重建，仅显示匹配当前几何版本的结果。图纸变化、关闭工作区或重试后，旧任务解绑监听并终止。`SolidPreviewModule` 共享镜头和联动状态，`solid-canvas.ts` 和 `spatial-canvas.ts` 分别绘制网格和空间点线面。场景只用于预览，图纸沿用 v3 数据契约。

## 工作区与参考图纸

`modules/EditorWorkspaceShell` 编排主画布和可选模块。作图模式保留绘图工具，讲解模式打开 `AnimationNarrationModule`、`AnimationTimelineModule` 和 `SolidPreviewModule`。桌面可单独收起模块，窄屏使用工作区标签切换。格式审核可从任一模式打开。

`ReferenceDrawingModule` 使用相同的 `ViewportDrawing` 和独立的镜头与选集。JSON、DXF 与 ZIP 在浏览器中读取，文件输入复用主编辑器的解析与限制。主图纸和动画的异步导入校验读取时的图纸版本，参考图纸读取由自己的选择与生命周期管理。核心函数 `copyEntitiesFromReferenceDocument` 分配新 ID、重映射几何依赖，并把学生复制的对象放在作答或辅助图层。匹配视图保留局部坐标，其他视图按图纸毫米坐标平移至当前视图。跨投影体系的空间平面以其图纸轮廓转移。编辑器通过原有文档事务一次提交复制结果。

## 入口和公共组件

登录后访问 `/geometry` 独立作图，JSON 保存到本地；教学页面通过既有草稿/提交用例保存。未登录或会话失效会先登录，再回到编辑器。

`GeometryEditor` 支持 `value` / `onChange`、`defaultValue`、`role`、`readOnly`、`problemDocument` 和 `highlightedEntityIds`。宿主可通过 `workspaceMode` 指定初始模式，通过 `enabledModules` 配置可用模块，并传入 `referenceDocument` 与 `referenceTitle`。ref 提供 `getDocument`、`exportJSON`、`exportNarrative`、`undo`、`redo` 和 `fitToContent`。文件输入、预览和导出复用核心 `document/document-json.ts`。面向用户的 JSON 排版与评分证据分开。非法加载保留当前文档并反馈出错字段。SVG 导出默认覆盖整张展开图。

照片识别导入留待下一轮，届时仍通过同一 GeometryDocument 校验入口；当前不调用识别模型。已有图片作答保持兼容。

操作步骤见[交互指南](GEOMETRY_EDITOR_INTERACTION.md)，实际测试与硬件验证边界见[测试指南](TESTING.md)。

## 曲线复用与扩展边界

`curves.ts` 定义弦长三次 Hermite 插值、精确 SVG 路径和命中细分；pointIds 与既有点、拓扑、预览、复制、依赖、权限及导出共用。`snapping/curve-snapping.ts` 对已拟合的笔迹曲线执行交点定位，保留原始输入；`snapping/snapping.ts` 统一枚举实体、基准射线和换面轴的真实交点，没有第二套轴几何。

样条使用 `cad/session/cad-session.ts` 的统一命令会话，按点选顺序记录插值节点、原始坐标和吸附候选。点击「完成」后，`cad/cad-primitives.ts` 生成曲线和节点引用，并记录接受的交点定位关系。数值坐标输入、触屏点选和桌面点击共享此流程。视口预览和输入草稿只保存在会话中。自由笔迹继续由 `pen.ts` 拟合，原始采样支持恢复。

domain 根据冻结作答的文档版本与图层契约选取提示版本。新图层使用 `geometry-review/1.6.0`，历史 v3 保留 `1.5.0`。评分证据可保存纠错展示数据，实测关系及模型引用校验排除纠错图元。复核高亮由只读图纸渲染提供。集成测试覆盖草稿、冻结提交、任务证据和复核引用。正式成绩由教师确认。
