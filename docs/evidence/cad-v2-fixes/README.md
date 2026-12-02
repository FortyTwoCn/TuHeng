# CAD 里程碑 13–15 和 18 验收

## 里程碑 18 · 表面投影子区间

在 7-24 图纸中点选 `y = 32` 的耳板前表面，V 视图的 `v-ramp-3` 只高亮 `x ∈ [10, 22]`，底部虚线 `v-slot-2` 只高亮 `x ∈ [22, 68]`。下表是生产浏览器截图中图线中心像素的 RGB 值。[选面截图](18-surface-span-no-overshoot.png)

| V 视图局部坐标 | 深色画布，选面后 | 浅色画布，选面后 |
| --- | --- | --- |
| (16, 63)、(45, 10) | `#70E1D4`，主题高亮色 | `#086B67`，主题高亮色 |
| (30, 63) | `#86B3F4`，与选面前相同 | `#2F68AC`，与选面前相同 |
| (73, 10) | `#8DBBFF`，与选面前相同 | `#245FA7`，与选面前相同 |

鼠标沿同一图元从 (16, 63) 移到 (30, 63) 时，右侧耳板前表面退出高亮，外侧台阶面进入高亮。对比图保留两次悬停的准星和坐标读数。[悬停对比图](18-hover-split-segment.png) · [浏览器用例](../../../tests/e2e/geometry-milestone18.spec.ts) · [投影单测](../../../tests/unit/surface-linked-spans.test.ts)

## 里程碑 13–15

回归使用 Windows、Node.js 24.22.1、Chromium 156.0.8078.4 和 Next.js 生产构建。浏览器通过实际鼠标、键盘或模拟触摸执行命令，并核对保存的坐标、节点引用、选区、捕捉反馈及三维像素。PostgreSQL、Redis、S3、Web 和 Worker 均使用本次隔离实例。

| 条目 | 核对内容 | 实测证据 |
| --- | --- | --- |
| 1 | 同时开启网格与追踪。指针越过半格时，横向和竖直标记跳至下一刻度，导出的线段端点精确落在 10 mm 网格上。 | [横向](15-grid-horizontal.png) · [竖直](15-grid-vertical.png) |
| 2 | 原始 9-28 DXF 由正式导入对话框读取 79 个对象。计算 Worker 还原 46 × 24 × 26 mm 实体。 | [实体与来源图纸](13-dxf-solid.png) · [测试输入](../../../tests/fixtures/cad/9-28.dxf) |
| 3 | 手绘三面无名线段还原为两个空间点，并显示六条投影射线。 | [空间重建](13-unnamed-projections.png) |
| 4-1 | WebGL 和 Canvas 2D 同时覆盖共面三角的显示与物理表面着色。 | [WebGL](14-webgl-surface.png) · [Canvas 2D](14-canvas2d-surface.png) |
| 4-2 | 深度遮挡和半透明视图按真实表面区分前后层，内部三角接缝得到抑制。 | [半透明](14-translucent.png) |
| 4-3 | 耳板孔口和内部孔壁随相机转动正确遮挡，像素采样覆盖孔口附近。 | [孔道](14-bore.png) |
| 5 | 二维悬停对应到三维物理表面，三维拾取回投到相关视图的轮廓。 | [二维悬停](14-sheet-hover.png) · [双向命中用例](../../../tests/e2e/geometry-milestone14.spec.ts) |
| 6 | 拖动夹点合并同面端点 ID，撤销恢复间隙，重做后闭合轮廓参与实体重建。 | [合点后实体](13-joined-contour.png) |
| 7 | 核对工具轨与命令入口。历史无限线保持几何、样式和可捕捉性，属性卡显示只读。 | [历史图纸](15-legacy-line-readonly.png) |
| 7-1 | 宿主约束可用业务角色。顶栏和属性卡切换相同五种线型，纠错线以品红显示并通过 DXF 往返校验。学生伪造纠错层写入收到 403。 | [业务线属性卡](15-business-line-inspector.png) · [教学保存用例](../../../tests/e2e/geometry.spec.ts) |
| 8 | 三次落笔建换面轴，在 V1 使用局部正交，二维和三维点选互相定位。平行、垂直建轴用实际参考线和偏置。 | [建轴](14-axis-preview.png) · [正交取点](14-axis-snap.png) · [空间联动](14-auxiliary-linked.png) |
| 9 | 远处斜线经悬停采集后参与方向捕捉。近处精确点及复合交点优先，延长线交点受屏幕半径、夹角及延伸距离约束。 | [平行](15-snap-parallel.png) · [垂直](15-snap-perpendicular.png) · [相切](15-snap-tangent.png) · [内核用例](../../../tests/unit/cad-milestone15.test.ts) |

历史样本目录中的 30 份图纸覆盖 1.0、2.0、2.1、2.2 和 3.0。逐份读入及重新导出均与原 JSON 深度比对一致。三阶段浏览器用例位于 [里程碑 13](../../../tests/e2e/geometry-milestone13.spec.ts)、[里程碑 14](../../../tests/e2e/geometry-milestone14.spec.ts) 和 [里程碑 15](../../../tests/e2e/geometry-milestone15.spec.ts)。设置 `CAD_M15_EVIDENCE` 可重取 13 和 15 的截图。

## 整站回归

2026-12-01 在隔离环境执行以下命令，六项均以退出码 0 结束。

| 命令 | 结果 |
| --- | --- |
| `npm run typecheck` | 通过 |
| `npm run lint` | 通过，零警告 |
| `npm test` | 50 个文件，562 项通过 |
| `npm run test:integration` | 12 个文件，73 项通过 |
| `npm run build` | Next.js 生产构建通过 |
| `npm run test:e2e` | 229 项通过，耗时 7.7 分钟，包含三阶段共 12 项浏览器用例 |
