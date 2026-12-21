# L1-REVIEW-016 SPEC-002 实现收口复审

## 1. 评审信息

| 项目 | 内容 |
| --- | --- |
| 评审编号 | L1-REVIEW-016 |
| 评审对象 | L1_PLATFORM 的 SPEC-002 实现收口，重点复核 L1-REVIEW-015 唯一剩余的 P1-04 |
| 规格基线 | [L1-SPEC-002-集团与租户组.md](file:///c:/Users/Administrator/Documents/L1_PLATFORM/docs/specs/L1-SPEC-002-集团与租户组.md) v0.2 |
| 需求基线 | [L1-REQ-002-集团与租户组.md](file:///c:/Users/Administrator/Documents/L1_PLATFORM/docs/requirements/L1-REQ-002-集团与租户组.md) v0.6 |
| 前轮评审 | [L1-REVIEW-015-SPEC-002-实现复审.md](file:///c:/Users/Administrator/Documents/L1_PLATFORM/docs/reviews/L1-REVIEW-015-SPEC-002-实现复审.md)：不通过，仅剩 P1-04 部分闭环 |
| 修复方交付声明 | 仅修改 [GroupDetailView.spec.ts](file:///c:/Users/Administrator/Documents/L1_PLATFORM/client/tests/GroupDetailView.spec.ts)，新增“列表行、详情、停用确认与清单 total 在归属增删同轮刷新后保持一致”用例 |
| 评审日期 | 2026-12-20 |
| 评审方式 | 静态、只读收口复审；未执行测试、type-check、build、浏览器操作或 Git 命令，未修改实现与测试 |
| 执行结果口径 | 修复方报告的前端 `npm test` 104/104、type-check、build 及构建产物无 `.map` 均**未经本次评审独立运行验证** |
| 前轮问题处理 | 其余 8 项 P1 与 2 项 P2 沿用 L1-REVIEW-015 的已闭环结论，本轮不重开；P1-04 本轮判定为已闭环 |
| 新发现问题 | P0=0、P1=0、P2=0 |
| **明确结论** | **通过** |

本轮未使用 Git，因此不能独立证明完整变更集只包含修复方声明的一个测试文件。下述“未发现回归”仅针对本次实际读取并引用的实现区段，不扩大为对全部历史变更过程的证明。

## 2. P1-04 验收依据

1. [L1-SPEC-002 §11.5:L775-L776](file:///c:/Users/Administrator/Documents/L1_PLATFORM/docs/specs/L1-SPEC-002-集团与租户组.md#L775-L776) 要求归属调整后同步刷新集团详情和清单，并要求集团列表行数量、集团详情 `tenantCount`、停用确认弹窗数量三者相等。
2. [L1-SPEC-002 §12.4 AC-24:L868-L870](file:///c:/Users/Administrator/Documents/L1_PLATFORM/docs/specs/L1-SPEC-002-集团与租户组.md#L868-L870) 进一步明确三者必须在归属增删后的同一次刷新内同步更新并仍相等，且 `tenantCount>0` 时停用确认仍可点击。
3. [L1-REQ-002 AC-24:L623-L629](file:///c:/Users/Administrator/Documents/L1_PLATFORM/docs/requirements/L1-REQ-002-集团与租户组.md#L623-L629) 要求停用确认可见当前所属租户数量，该数量等于集团详情及集团列表展示数量。

## 3. P1-04 闭环证据

**判定：已闭环（静态核验）。** 新增用例不是把同一个常量分别写入三个 mock，也不是只验证独立接口返回值；它挂载真实列表与详情组件，在共享状态变更后触发两个视图的刷新，再点击真实列表停用按钮，并对渲染值、确认框实参与清单分页 `total` 作同轮断言。

| 核验点 | 文件与行号证据 | 判定说明 |
| --- | --- | --- |
| 共享可变数据源 | [GroupDetailView.spec.ts:L442-L463](file:///c:/Users/Administrator/Documents/L1_PLATFORM/client/tests/GroupDetailView.spec.ts#L442-L463) | `memberIds` 初始为 `['20','21']`；`fetchGroups` 的列表行 `tenantCount`、`fetchGroup` 的详情 `tenantCount`、`fetchGroupTenants` 的清单项目及 `total` 全部由同一数组及其 `length` 派生，不存在三处独立硬编码相同数量。 |
| 真实挂载列表与详情 | [GroupDetailView.spec.ts:L467-L497](file:///c:/Users/Administrator/Documents/L1_PLATFORM/client/tests/GroupDetailView.spec.ts#L467-L497) | 分别创建路由并挂载 `GroupListView`、`GroupDetailView`，随后等待异步加载完成；不是只调用 mock 或构造普通对象比较。 |
| 列表刷新是真实业务路径 | [GroupDetailView.spec.ts:L499-L506](file:///c:/Users/Administrator/Documents/L1_PLATFORM/client/tests/GroupDetailView.spec.ts#L499-L506)、[GroupListView.vue:L170-L187](file:///c:/Users/Administrator/Documents/L1_PLATFORM/client/src/views/GroupListView.vue#L170-L187)、[GroupListView.vue:L456-L458](file:///c:/Users/Administrator/Documents/L1_PLATFORM/client/src/views/GroupListView.vue#L456-L458) | 每轮增量/减量后的 `refresh=true` 分支点击 `search-button`；该按钮绑定 `handleSearch`，经 `updateQuery` 调用 `loadGroups`，最终更新列表 `items`。 |
| 详情与清单刷新是真实业务路径 | [GroupDetailView.spec.ts:L499-L506](file:///c:/Users/Administrator/Documents/L1_PLATFORM/client/tests/GroupDetailView.spec.ts#L499-L506)、[GroupDetailView.vue:L209-L213](file:///c:/Users/Administrator/Documents/L1_PLATFORM/client/src/views/GroupDetailView.vue#L209-L213)、[GroupDetailView.vue:L501-L511](file:///c:/Users/Administrator/Documents/L1_PLATFORM/client/src/views/GroupDetailView.vue#L501-L511) | 同一 `Promise.all` 内对 `tenant-status-filter` 执行 `setValue('all')`；控件的 `change` 绑定 `handleStatusChange`，调用 `loadContent` 同步重取详情和清单。测试桩显式转发 `change`，见 [GroupDetailView.spec.ts:L86-L100](file:///c:/Users/Administrator/Documents/L1_PLATFORM/client/tests/GroupDetailView.spec.ts#L86-L100)。 |
| 实际点击列表停用按钮并读取确认框 | [GroupDetailView.spec.ts:L465-L465](file:///c:/Users/Administrator/Documents/L1_PLATFORM/client/tests/GroupDetailView.spec.ts#L465-L465)、[GroupDetailView.spec.ts:L508-L520](file:///c:/Users/Administrator/Documents/L1_PLATFORM/client/tests/GroupDetailView.spec.ts#L508-L520) | 每轮点击 `[data-testid="status-10"]`，等待后读取 `ElMessageBox.confirm` 最后一次调用参数，并用正则提取实际确认文案中的数量；按钮真实绑定 `handleStatusToggle`，见 [GroupListView.vue:L543-L552](file:///c:/Users/Administrator/Documents/L1_PLATFORM/client/src/views/GroupListView.vue#L543-L552)。确认框 mock 拒绝以模拟取消，避免真正停用。 |
| 同轮断言三方一致及清单 total | [GroupDetailView.spec.ts:L511-L522](file:///c:/Users/Administrator/Documents/L1_PLATFORM/client/tests/GroupDetailView.spec.ts#L511-L522) | `expected` 只从当前 `memberIds.length` 生成一次；对象断言同时比较列表行渲染文本、详情渲染文本和确认框提取值，随后断言详情分页组件 `total === memberIds.length`。若任一视图未刷新或确认框沿用旧值，断言即失败。 |
| 覆盖归属 2 → 3 → 1 | [GroupDetailView.spec.ts:L525-L532](file:///c:/Users/Administrator/Documents/L1_PLATFORM/client/tests/GroupDetailView.spec.ts#L525-L532) | 首次验证 2；`push('22')` 后以 `refresh=true` 验证 3；`splice(0,2)` 后剩 `['22']`，再次刷新并验证 1。最终断言确认框共调用 3 次且 `setGroupStatus` 未调用，覆盖增、减两轮同步而非只测初始状态。 |

该用例具备有效判别点：共享数据已变化时，列表行、详情、清单 `total` 或停用确认中的任何旧值都会与新的 `expected` 不一致，不能通过“多处恰好写同一常量”形成假通过。L1-REVIEW-015 所缺的组合场景及增删后同轮刷新证据已经补齐。

## 4. 直接相关实现回归核验

| 核验范围 | 当前静态证据 | 本轮结论 |
| --- | --- | --- |
| 集团列表停用前权威预读与确认 | [GroupListView.vue:L345-L379](file:///c:/Users/Administrator/Documents/L1_PLATFORM/client/src/views/GroupListView.vue#L345-L379) 仍在确认前调用 `fetchGroup`、以最新详情替换列表行，并使用 `authoritativeGroup.tenantCount` 构造确认内容；状态提交后仍重新加载列表。 | 与前轮已审行为一致，未发现回归。 |
| 集团列表 4093 回读 | [GroupListView.vue:L391-L411](file:///c:/Users/Administrator/Documents/L1_PLATFORM/client/src/views/GroupListView.vue#L391-L411) 仍保留冲突后的最新详情回读及错误处理。 | 未发现回归。 |
| 集团详情停用前权威预读、提交与刷新 | [GroupDetailView.vue:L307-L341](file:///c:/Users/Administrator/Documents/L1_PLATFORM/client/src/views/GroupDetailView.vue#L307-L341) 仍通过 `readLatestGroup` 获取最新详情，以最新 `tenantCount` 确认，并在状态提交后调用 `loadContent`。 | 未发现回归。 |
| 集团详情 4093 回读与重试边界 | [GroupDetailView.vue:L353-L374](file:///c:/Users/Administrator/Documents/L1_PLATFORM/client/src/views/GroupDetailView.vue#L353-L374) 仍保留最新详情回读和冲突处理。 | 未发现回归。 |

新增用例区段未引入硬编码密钥、`console.log`、`debugger`、业务接口契约变更或跨层调用。本轮未发现新的 P0/P1/P2 问题。由于未执行 Git，本结论不声称已独立核验工作区全部文件差异。

## 5. AC-24 最终状态与问题清单

- **AC-24：已闭环（静态核验）。** L1-REVIEW-015 已确认其余页面状态、错误分支及 4093 相关证据；本轮补齐最后一项“列表行 = 集团详情 = 停用确认框，并在归属增删同轮刷新后保持一致”的组合测试，同时额外约束清单 `total` 同步。
- **前轮 P1-04：已闭环。** 其余 8 项 P1 与 2 项 P2 保持已闭环，不重开。
- **本轮新增问题清单：无。** P0=0、P1=0、P2=0。
- **执行证据保留事项：** 104/104、type-check、build 与无 `.map` 仅为修复方交付声明，本次 reviewer 未独立运行，不将其写成实测通过。

## 6. 明确结论

**通过。**

理由：L1-REVIEW-015 唯一未完全闭环的 P1-04 已有共享可变数据源、真实双视图刷新、真实列表停用点击、三方数量与清单 `total` 同轮断言，以及归属 2 → 3 → 1 的增删覆盖；直接相关实现区段未发现回归，本轮无新增阻断或必须修复问题。本结论是静态评审结论，不替代上述未由 reviewer 独立执行的测试与构建验证。
