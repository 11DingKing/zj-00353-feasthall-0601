# 闽宁镇婚宴编排系统 — 数据关联与费用计算链路

## 一、数据表总览

系统共 7 张表，定义于 [initDB.js](file:///Users/huangding/Documents/SOLOCODE%203/0617/mbp/zj-00353-feasthall-5/src/scripts/initDB.js#L3-L93)。

| 表名 | 作用 | 核心字段 |
|------|------|----------|
| `dishes` | 菜品库 | id, name, category, unit_price, unit |
| `specifications` | 席面规格 | id, name, cold/hot/soup/staple/snack_count, base_cost |
| `specification_menus` | 标准菜单（规格↔菜品） | spec_id, dish_id, serve_order |
| `banquets` | 宴席订单 | spec_id, table_count, base_total_cost, menu_adjustment, final_total_cost |
| `banquet_menus` | 宴席菜单（订单级快照+调整记录） | banquet_id, dish_id, action, replaced_dish_id, unit_price, serve_order |
| `tables` | 桌次 | banquet_id, table_no, is_main, guest_group, seats, guest_count |
| `dish_ingredients` | 菜品食材 | dish_id, name, category, quantity, unit, unit_cost |

---

## 二、数据关联图

```
┌─────────────────────────────────────────────────────────────────────────┐
│                          数据关联全景图                                  │
├─────────────────────────────────────────────────────────────────────────┤
│                                                                         │
│   ┌──────────────┐         ┌─────────────────────┐                      │
│   │    dishes     │◄────────│ specification_menus │────────►             │
│   │  (菜品库)     │  dish_id │  (标准菜单)          │  spec_id            │
│   │              │         │  serve_order        │                      │
│   │ · id         │         └─────────────────────┘         │            │
│   │ · name       │                   ▲                     │            │
│   │ · category   │                   │                     ▼            │
│   │ · unit_price │         ┌─────────────────────┐  ┌──────────────────┐│
│   │ · unit       │         │   specifications    │  │                  ││
│   └──────┬───────┘         │   (席面规格)         │  │   specifications ││
│          │                 │                     │  │                  ││
│          │                 │ · id                │  │ · id             ││
│          │                 │ · name              │  │ · name           ││
│          │                 │ · cold_count        │  │ · base_cost      ││
│          │                 │ · hot_count         │  │                  ││
│          │                 │ · soup_count        │  └──────────────────┘│
│          │                 │ · staple_count      │         │            │
│          │                 │ · snack_count       │         │ spec_id    │
│          │                 │ · base_cost ────────┼─────────┤            │
│          │                 └─────────────────────┘         │            │
│          │                                                 ▼            │
│          │               ┌──────────────────────────────────────────┐  │
│          │               │              banquets (宴席订单)           │  │
│          │               │                                          │  │
│          │               │ · id                                     │  │
│          ├───────────────┤ · spec_id ──────► specifications.id      │  │
│          │               │ · table_count ──► 桌数（费用乘数）        │  │
│          │               │ · base_total_cost  (规格基础总价)        │  │
│          │               │ · menu_adjustment  (菜单调整差价)        │  │
│          │               │ · final_total_cost (最终总价)            │  │
│          │               │ · status            (已预订/菜单已定/    │  │
│          │               │                     备料中/已办席结算)   │  │
│          │               └───────┬──────────────────┬───────────────┘  │
│          │                       │                  │                  │
│          │              banquet_id│         banquet_id│                │
│          │                       ▼                  ▼                  │
│          │           ┌──────────────────┐  ┌──────────────────┐       │
│          ├───────────│  banquet_menus   │  │     tables       │       │
│          │  dish_id  │  (宴席菜单)       │  │   (桌次)         │       │
│          ├──────────►│                  │  │                  │       │
│          │ replaced_ │ · action         │  │ · table_no       │       │
│          │ dish_id   │   (保留/替换/    │  │ · is_main        │       │
│          │           │    新增/删除)    │  │ · guest_group    │       │
│          │           │ · unit_price     │  │ · seats          │       │
│          │           │ · serve_order    │  │ · guest_count    │       │
│          │           │ · replaced_dish_id│  │                  │       │
│          │           └──────────────────┘  └──────────────────┘       │
│          │                                                            │
│          │           ┌──────────────────┐                             │
│          └──────────►│ dish_ingredients │                             │
│             dish_id  │  (菜品食材)       │                             │
│                      │                  │                             │
│                      │ · name           │                             │
│                      │ · category       │                             │
│                      │   (荤菜/蔬菜/   │                             │
│                      │    干货/酒水)    │                             │
│                      │ · quantity       │                             │
│                      │ · unit_cost      │                             │
│                      └──────────────────┘                             │
└─────────────────────────────────────────────────────────────────────────┘
```

### 关联关系解读

1. **dishes ↔ specifications**（多对多，通过 `specification_menus` 关联）
   - 一个规格包含多道菜品（按 `serve_order` 排序）
   - 一道菜品可被多个规格引用
   - `specifications.base_cost` = 该规格标准菜单中所有菜品 `unit_price` 之和

2. **specifications → banquets**（一对多）
   - 一个规格可被多个宴席订单使用
   - 宴席通过 `spec_id` 锁定规格，创建时快照其 `base_cost`

3. **banquets ↔ dishes**（多对多，通过 `banquet_menus` 关联）
   - 创建宴席时，标准菜单完整复制到 `banquet_menus`（action='保留'）
   - 主家替换/新增/删除菜品后，`banquet_menus` 记录调整动作和对应单价
   - `banquet_menus.unit_price` 是菜品价格的快照，不随后续菜品库变更

4. **banquets → tables**（一对多）
   - 每个宴席有多桌，主桌 `is_main=1` 最多一桌
   - `banquets.table_count` 与实际 `tables` 记录数保持同步

5. **dishes → dish_ingredients**（一对多）
   - 每道菜品对应多条食材记录
   - 食材成本 = `quantity × unit_cost`

---

## 三、费用计算链路

### 3.1 规格基础单价（base_cost）的计算

发生在创建或更新规格时，代码位于 [specifications.js](file:///Users/huangding/Documents/SOLOCODE%203/0617/mbp/zj-00353-feasthall-5/src/routes/specifications.js#L64-L129) 和 [initDB.js](file:///Users/huangding/Documents/SOLOCODE%203/0617/mbp/zj-00353-feasthall-5/src/scripts/initDB.js#L242-L271)。

```
base_cost = Σ(标准菜单中每道菜的 unit_price)
```

步骤：
1. 先 INSERT 规格，`base_cost` 暂填 0
2. 逐个插入 `specification_menus` 关联记录
3. 累加每道菜的 `dishes.unit_price`
4. UPDATE 规格的 `base_cost` 为累加值

---

### 3.2 宴席费用计算（创建订单/预览时）

核心函数：[calculateCost()](file:///Users/huangding/Documents/SOLOCODE%203/0617/mbp/zj-00353-feasthall-5/src/services/costCalculator.js#L16-L123)

```
输入: spec_id, table_count, adjustments[]

                    ┌──────────────────────────────────────┐
                    │         取出规格标准菜单               │
                    │  spec.base_cost                       │
                    │  specMenu[] (from specification_menus) │
                    └──────────────┬───────────────────────┘
                                   │
                                   ▼
                    ┌──────────────────────────────────────┐
                    │         处理调整 (adjustments)         │
                    │                                       │
                    │  删除: menuAdjPerTable -= 原菜单价     │
                    │  替换: menuAdjPerTable -= 原菜单价     │
                    │        menuAdjPerTable += 新菜单价     │
                    │  新增: menuAdjPerTable += 新菜单价     │
                    │                                       │
                    │  同时构建 finalMenu[]:                 │
                    │    · 保留的菜 → action='保留'          │
                    │    · 替换的菜 → action='替换'          │
                    │    · 新增的菜 → action='新增'          │
                    └──────────────┬───────────────────────┘
                                   │
                                   ▼
                    ┌──────────────────────────────────────┐
                    │         算出单桌费用                   │
                    │                                       │
                    │  costPerTable = Σ(finalMenu.unit_price)│
                    └──────────────┬───────────────────────┘
                                   │
                                   ▼
              ┌────────────────────┼───────────────────────┐
              │                    │                       │
              ▼                    ▼                       ▼
   base_total_cost      menu_adjustment          final_total_cost
   = spec.base_cost     = (costPerTable           = costPerTable
     × table_count        - spec.base_cost)         × table_count
                          × table_count
```

**三个费用字段的含义**：

| 字段 | 公式 | 含义 |
|------|------|------|
| `base_total_cost` | `spec.base_cost × table_count` | 如果完全按标准菜单、不做任何调整，应该花多少钱 |
| `menu_adjustment` | `(costPerTable - spec.base_cost) × table_count` | 因为替换/增删菜品，总价多出（或少了）多少钱 |
| `final_total_cost` | `costPerTable × table_count` | 实际应付的最终总价 |

**等式关系**：`final_total_cost = base_total_cost + menu_adjustment`

---

### 3.3 已有宴席的费用重算

核心函数：[recalculateBanquetCost()](file:///Users/huangding/Documents/SOLOCODE%203/0617/mbp/zj-00353-feasthall-5/src/services/costCalculator.js#L405-L448)

当宴席已创建，后续改了桌数或调了菜单，不需要重新走 `calculateCost`，而是直接从 `banquet_menus` 快照重算：

```
从 banquet_menus 取出所有菜品记录
    │
    ▼
costPerTable = Σ(banquet_menus.unit_price)    ← 所有行的单价之和
    │
    ▼
base_total_cost  = spec.base_cost × banquet.table_count
menu_adjustment  = (costPerTable - spec.base_cost) × banquet.table_count
final_total_cost = costPerTable × banquet.table_count
    │
    ▼
UPDATE banquets SET base_total_cost, menu_adjustment, final_total_cost
```

与 `calculateCost` 的区别：`recalculateBanquetCost` 不需要再处理调整逻辑，因为 `banquet_menus` 已经是调整后的快照，直接对它的 `unit_price` 求和即可。

---

### 3.4 备料用量计算

核心函数：[calculateMaterials()](file:///Users/huangding/Documents/SOLOCODE%203/0617/mbp/zj-00353-feasthall-5/src/services/costCalculator.js#L125-L223)

```
从 banquet_menus 取出所有菜品
    │
    │  对每道菜:
    │    total_quantity = 1 × table_count     (每桌1份)
    │    subtotal = unit_price × table_count  (该菜总价)
    │    material_cost_per_table = Σ(该菜食材.quantity × 食材.unit_cost)
    │    total_material_cost = material_cost_per_table × table_count
    │
    ▼
按菜品分类(凉菜/热菜/汤品/主食/点心)汇总
    │
    ▼
输出:
  · estimated_total_cost      = Σ(各菜 subtotal)        ← 菜品售价总估计
  · estimated_material_cost   = Σ(各菜 total_material)   ← 食材成本总估计
  · material_cost_ratio       = material_cost / total_cost × 100  ← 食材成本占比(%)
```

---

### 3.5 采购清单计算

核心函数：[calculateProcurement()](file:///Users/huangding/Documents/SOLOCODE%203/0617/mbp/zj-00353-feasthall-5/src/services/costCalculator.js#L225-L367)

```
从 banquet_menus 取出所有菜品
    │
    │  对每道菜 → 查出 dish_ingredients
    │    按食材名+单位 为 key 聚合:
    │      quantity_per_table += 该食材在这道菜里的 quantity
    │      used_in_dishes.push(菜名)
    │
    ▼
聚合完成后，乘以桌数:
    │  total_quantity = quantity_per_table × table_count
    │  total_cost = unit_cost × total_quantity
    │
    ▼
按食材分类(荤菜/蔬菜/干货/酒水)分组输出
    │  每类汇总 total_cost
    │  计算 cost_ratio (各类占总采购成本比例)
```

---

## 四、费用计算流向图

```
┌─────────────────────────────────────────────────────────────────────────────┐
│                         费用计算流向图                                       │
├─────────────────────────────────────────────────────────────────────────────┤
│                                                                             │
│   【触发入口 1】 创建宴席订单  POST /banquets                                │
│   【触发入口 2】 预览费用      POST /banquets/preview                        │
│                                                                             │
│        spec_id + table_count + adjustments[]                                │
│                    │                                                        │
│                    ▼                                                        │
│         ┌──────────────────────┐                                            │
│         │   calculateCost()    │                                            │
│         │                      │                                            │
│         │  1. 取规格 base_cost │                                            │
│         │  2. 取标准菜单       │                                            │
│         │  3. 处理调整         │                                            │
│         │  4. 构建最终菜单     │                                            │
│         │  5. 算三笔费用       │                                            │
│         └──────────┬───────────┘                                            │
│                    │                                                        │
│         ┌──────────┴───────────┐                                            │
│         │                      │                                            │
│         ▼                      ▼                                            │
│   写入 banquets 表       写入 banquet_menus 表                               │
│   (三笔费用字段)         (最终菜单快照，含 action 和 unit_price)              │
│                                                                             │
│                                                                             │
│   【触发入口 3】 调整菜单  POST /banquets/:id/menu/adjust                    │
│                                                                             │
│        dish_id + action(新增/删除/替换) + replaced_dish_id                   │
│                    │                                                        │
│                    ▼                                                        │
│         ┌──────────────────────┐                                            │
│         │  修改 banquet_menus  │  ← 直接增删改 banquet_menus 记录            │
│         └──────────┬───────────┘                                            │
│                    │                                                        │
│                    ▼                                                        │
│         ┌──────────────────────────┐                                        │
│         │ recalculateBanquetCost() │                                        │
│         │                          │                                        │
│         │ costPerTable             │                                        │
│         │   = Σ(banquet_menus.     │                                        │
│         │      unit_price)         │                                        │
│         │                          │                                        │
│         │ base_total_cost          │                                        │
│         │   = spec.base_cost       │                                        │
│         │     × table_count        │                                        │
│         │                          │                                        │
│         │ menu_adjustment          │                                        │
│         │   = (costPerTable        │                                        │
│         │      - base_cost)        │                                        │
│         │     × table_count        │                                        │
│         │                          │                                        │
│         │ final_total_cost         │                                        │
│         │   = costPerTable         │                                        │
│         │     × table_count        │                                        │
│         └──────────┬───────────────┘                                        │
│                    │                                                        │
│                    ▼                                                        │
│         UPDATE banquets SET 三笔费用                                        │
│                                                                             │
│                                                                             │
│   【触发入口 4】 改桌数  PUT /banquets/:id/table-count                       │
│                                                                             │
│        新 table_count                                                       │
│            │                                                                │
│            ▼                                                                │
│   ┌─────────────────────────┐                                               │
│   │  Step 1: 调整 tables 记录 │                                              │
│   │  · 增桌 → INSERT tables  │  (默认10座/其他组)                            │
│   │  · 减桌 → DELETE tables  │  (从末尾非主桌开始删)                         │
│   └────────────┬────────────┘                                               │
│                │                                                            │
│                ▼                                                            │
│   ┌─────────────────────────┐                                               │
│   │  Step 2: 同步 table_count│                                              │
│   │  UPDATE banquets         │  ← 以实际 tables 记录数为准                   │
│   │  SET table_count = ?     │                                              │
│   └────────────┬────────────┘                                               │
│                │                                                            │
│                ▼                                                            │
│   ┌──────────────────────────────┐                                          │
│   │  Step 3: recalculateBanquet  │  ← 费用随桌数联动重算                     │
│   │          Cost()              │     (菜单不变，乘数变了)                   │
│   └────────────┬─────────────────┘                                          │
│                │                                                            │
│                ├────────────────────────┐                                    │
│                ▼                        ▼                                    │
│   ┌──────────────────┐    ┌──────────────────────┐                           │
│   │ calculateMaterials│    │ calculateProcurement │                           │
│   │                  │    │                      │                           │
│   │ 菜品用量×桌数    │    │ 食材用量×桌数        │                           │
│   │ 食材成本×桌数    │    │ 食材采购成本×桌数    │                           │
│   └──────────────────┘    └──────────────────────┘                           │
│                                                                             │
│                                                                             │
│   【触发入口 5】 单桌增删  POST/DELETE /banquets/:id/tables                  │
│                                                                             │
│        增/删一桌                                                             │
│            │                                                                │
│            ▼                                                                │
│   ┌─────────────────────────┐                                               │
│   │  修改 tables 记录        │                                               │
│   │  重新 COUNT → table_count│  ← 自动同步到 banquets                        │
│   └────────────┬────────────┘                                               │
│                │                                                            │
│                ▼                                                            │
│   recalculateBanquetCost()  ← 同入口4的 Step 3                              │
│                                                                             │
│                                                                             │
│   ═══════════════════════════════════════════════                             │
│   查询型入口（只读计算，不写入）                                              │
│   ═══════════════════════════════════════════════                             │
│                                                                             │
│   GET /banquets/:id/materials   → calculateMaterials()                      │
│     · 每道菜: 数量=桌数, 单价×桌数=小计                                     │
│     · 每道菜: material_cost_per_table × 桌数 = 食材成本                      │
│     · 按菜品类别(凉/热/汤/主/点)汇总                                        │
│                                                                             │
│   GET /banquets/:id/procurement → calculateProcurement()                    │
│     · 遍历所有菜 → 展开食材                                                 │
│     · 同名同单位食材聚合: quantity_per_table 累加                            │
│     · × 桌数 = total_quantity                                               │
│     · × unit_cost = total_cost                                              │
│     · 按食材类别(荤/蔬/干/酒)分组                                           │
│                                                                             │
│   GET /stats/by-spec → calculateSpecMaterialCost()                          │
│     · 规格 base_cost vs 食材成本 → 成本占比                                 │
│                                                                             │
└─────────────────────────────────────────────────────────────────────────────┘
```

---

## 五、联动触发机制详解

### 5.1 改桌数的完整联动链

入口：`PUT /banquets/:id/table-count`，代码位于 [banquets.js](file:///Users/huangding/Documents/SOLOCODE%203/0617/mbp/zj-00353-feasthall-5/src/routes/banquets.js#L268-L378)。

```
请求: { table_count: 新值 }
  │
  ├─ 1. 计算差值 diff = 新值 - 旧值
  │
  ├─ 2. 调整 tables 记录
  │     ├─ diff > 0: 批量 INSERT 新桌 (guest_group='其他', seats=10)
  │     └─ diff < 0: 从末尾非主桌开始 DELETE（主桌受保护不可删）
  │
  ├─ 3. 以实际 tables 记录数更新 banquets.table_count
  │
  ├─ 4. recalculateBanquetCost()
  │     ├─ 从 banquet_menus 读快照 → Σ(unit_price) = costPerTable
  │     ├─ base_total_cost  = spec.base_cost × table_count
  │     ├─ menu_adjustment  = (costPerTable - spec.base_cost) × table_count
  │     ├─ final_total_cost = costPerTable × table_count
  │     └─ UPDATE banquets 写回三笔费用
  │
  ├─ 5. calculateMaterials()  → 按桌数重算备料清单
  │     每道菜 total_quantity = table_count
  │     每道菜 total_material_cost = material_cost_per_table × table_count
  │
  └─ 6. calculateProcurement() → 按桌数重算采购清单
        每种食材 total_quantity = quantity_per_table × table_count
```

**关键要点**：桌数是费用的乘数。改桌数不影响 `banquet_menus` 的内容（菜单不变），只影响乘以桌数后的结果。

### 5.2 菜单调整的联动链

入口：`POST /banquets/:id/menu/adjust`，代码位于 [banquets.js](file:///Users/huangding/Documents/SOLOCODE%203/0617/mbp/zj-00353-feasthall-5/src/routes/banquets.js#L562-L653)。

```
请求: { dish_id, action, replaced_dish_id }
  │
  ├─ action='新增'
  │   INSERT banquet_menus (action='新增', unit_price=菜品现价, serve_order=MAX+1)
  │
  ├─ action='删除'
  │   DELETE banquet_menus WHERE banquet_id=? AND dish_id=?
  │
  ├─ action='替换'
  │   UPDATE banquet_menus
  │   SET dish_id=新菜, action='替换', replaced_dish_id=原菜,
  │       unit_price=新菜现价
  │
  └─ 所有操作完成后 → recalculateBanquetCost()
     (从更新后的 banquet_menus 重新算三笔费用)
```

**关键要点**：菜单调整直接改 `banquet_menus` 快照，然后重算费用。不回改 `specification_menus`（标准菜单不受影响）。

### 5.3 单桌增删的联动链

入口：`POST /banquets/:banquet_id/tables` 和 `DELETE /banquets/:banquet_id/tables/:table_no`，代码位于 [tables.js](file:///Users/huangding/Documents/SOLOCODE%203/0617/mbp/zj-00353-feasthall-5/src/routes/tables.js#L47-L221)。

```
增桌 / 删桌
  │
  ├─ INSERT 或 DELETE tables 记录
  │
  ├─ SELECT COUNT(*) FROM tables WHERE banquet_id=?
  │   → UPDATE banquets SET table_count = 实际桌数
  │
  └─ recalculateBanquetCost()  ← 与改桌数入口殊途同归
```

**关键要点**：单桌增删与批量改桌数走的是同一条费用重算路径，区别只是桌数变化量（1 vs 任意值）。

---

## 六、费用字段速查

### 创建时的三笔费用（来自 calculateCost）

```
costPerTable = 最终菜单所有菜品的 unit_price 之和

base_total_cost  = spec.base_cost × table_count
                   ↑ 规格原价        ↑ 桌数
                   (不含调整)

menu_adjustment  = (costPerTable - spec.base_cost) × table_count
                   ↑ 调整后单桌价 - 规格原价          ↑ 桌数
                   (可为负数)

final_total_cost = costPerTable × table_count
                   ↑ 调整后单桌价   ↑ 桌数

关系: final_total_cost = base_total_cost + menu_adjustment
```

### 重算时的三笔费用（来自 recalculateBanquetCost）

```
costPerTable = Σ(banquet_menus.unit_price)
               ↑ 直接从快照求和，无需再处理调整逻辑

后续公式与创建时完全一致。
```

---

## 七、核心函数索引

| 函数 | 文件 | 作用 |
|------|------|------|
| `calculateCost()` | [costCalculator.js#L16](file:///Users/huangding/Documents/SOLOCODE%203/0617/mbp/zj-00353-feasthall-5/src/services/costCalculator.js#L16-L123) | 创建/预览时算费用，处理调整 |
| `recalculateBanquetCost()` | [costCalculator.js#L405](file:///Users/huangding/Documents/SOLOCODE%203/0617/mbp/zj-00353-feasthall-5/src/services/costCalculator.js#L405-L448) | 已有订单的费用重算 |
| `calculateMaterials()` | [costCalculator.js#L125](file:///Users/huangding/Documents/SOLOCODE%203/0617/mbp/zj-00353-feasthall-5/src/services/costCalculator.js#L125-L223) | 备料用量清单（按菜品类别汇总） |
| `calculateProcurement()` | [costCalculator.js#L225](file:///Users/huangding/Documents/SOLOCODE%203/0617/mbp/zj-00353-feasthall-5/src/services/costCalculator.js#L225-L367) | 采购清单（按食材类别汇总） |
| `calculateSpecMaterialCost()` | [costCalculator.js#L369](file:///Users/huangding/Documents/SOLOCODE%203/0617/mbp/zj-00353-feasthall-5/src/services/costCalculator.js#L369-L403) | 规格食材成本占比 |
| `calculateDishMaterialCost()` | [costCalculator.js#L11](file:///Users/huangding/Documents/SOLOCODE%203/0617/mbp/zj-00353-feasthall-5/src/services/costCalculator.js#L11-L14) | 单菜食材成本 |

---

## 八、用数字走一遍：以"王志远家十全12桌"为例

种子数据来自 [initDB.js](file:///Users/huangding/Documents/SOLOCODE%203/0617/mbp/zj-00353-feasthall-5/src/scripts/initDB.js#L301-L336)。

**规格**：十全（3凉5热1汤1主食）
- 标准菜单：蒜泥白肉(32) + 口水鸡(38) + 凉拌三丝(15) + 红烧肘子(98) + 清蒸鲈鱼(88) + 水煮牛肉(58) + 糖醋里脊(42) + 麻婆豆腐(22) + 冬瓜排骨汤(48) + 手工馒头(15)
- base_cost = 32+38+15+98+88+58+42+22+48+15 = **458 元/桌**

**调整**：
1. 替换：麻婆豆腐(22) → 干煸四季豆(26) → 单桌差价 +4
2. 新增：豆沙包(16) → 单桌差价 +16

**计算**：
- costPerTable = 458 + 4 + 16 = **478 元/桌**
- base_total_cost = 458 × 12 = **5496 元**
- menu_adjustment = (478 - 458) × 12 = 20 × 12 = **240 元**
- final_total_cost = 478 × 12 = **5736 元**
- 验证：5496 + 240 = 5736 ✓
