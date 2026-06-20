const express = require("express");
const router = express.Router();
const db = require("../db/connection");
const {
  calculateCost,
  calculateMaterials,
  calculateProcurement,
  recalculateBanquetCost,
} = require("../services/costCalculator");

const STATUS_FLOW = ["已预订", "菜单已定", "备料中", "已办席结算"];

router.get("/", (req, res) => {
  const { status, spec_id, month, page = 1, limit = 20 } = req.query;
  let where = [];
  let params = [];

  if (status) {
    where.push("b.status = ?");
    params.push(status);
  }
  if (spec_id) {
    where.push("b.spec_id = ?");
    params.push(spec_id);
  }
  if (month) {
    where.push("strftime('%Y-%m', b.banquet_date) = ?");
    params.push(month);
  }

  const whereStr = where.length ? "WHERE " + where.join(" AND ") : "";

  const total = db
    .prepare(
      `
    SELECT COUNT(*) as cnt FROM banquets b ${whereStr}
  `,
    )
    .get(...params).cnt;

  const offset = (page - 1) * limit;
  params.push(limit, offset);

  const banquets = db
    .prepare(
      `
    SELECT b.*, s.name as spec_name, s.base_cost as spec_base_cost,
      (SELECT COUNT(*) FROM tables t WHERE t.banquet_id = b.id) as tables_count,
      (SELECT COALESCE(SUM(t.guest_count), 0) FROM tables t WHERE t.banquet_id = b.id) as total_guests
    FROM banquets b
    JOIN specifications s ON b.spec_id = s.id
    ${whereStr}
    ORDER BY b.banquet_date DESC
    LIMIT ? OFFSET ?
  `,
    )
    .all(...params);

  res.json({
    success: true,
    data: banquets,
    pagination: {
      total,
      page: parseInt(page),
      limit: parseInt(limit),
      total_pages: Math.ceil(total / limit),
    },
  });
});

router.get("/:id", (req, res) => {
  const banquet = db
    .prepare(
      `
    SELECT b.*, s.name as spec_name, s.base_cost as spec_base_cost, s.description as spec_description,
      s.cold_count, s.hot_count, s.soup_count, s.staple_count, s.snack_count
    FROM banquets b
    JOIN specifications s ON b.spec_id = s.id
    WHERE b.id = ?
  `,
    )
    .get(req.params.id);

  if (!banquet)
    return res.status(404).json({ success: false, error: "宴席不存在" });

  banquet.menu = db
    .prepare(
      `
    SELECT bm.*, d.name as dish_name, d.category, d.unit, d.description as dish_desc,
      od.name as replaced_dish_name
    FROM banquet_menus bm
    JOIN dishes d ON bm.dish_id = d.id
    LEFT JOIN dishes od ON bm.replaced_dish_id = od.id
    WHERE bm.banquet_id = ?
    ORDER BY bm.serve_order
  `,
    )
    .all(req.params.id);

  banquet.tables = db
    .prepare(
      `
    SELECT * FROM tables WHERE banquet_id = ? ORDER BY table_no
  `,
    )
    .all(req.params.id);

  banquet.tables_summary = {
    main_table: banquet.tables.find((t) => t.is_main) || null,
    by_group: banquet.tables.reduce((acc, t) => {
      const g = t.guest_group || "其他";
      if (!acc[g]) acc[g] = { count: 0, seats: 0, guests: 0 };
      acc[g].count++;
      acc[g].seats += t.seats;
      acc[g].guests += t.guest_count || 0;
      return acc;
    }, {}),
    total_seats: banquet.tables.reduce((s, t) => s + t.seats, 0),
    total_guests: banquet.tables.reduce((s, t) => s + (t.guest_count || 0), 0),
  };

  res.json({ success: true, data: banquet });
});

router.post("/preview", (req, res) => {
  const { spec_id, table_count, adjustments } = req.body;

  if (!spec_id || !table_count) {
    return res
      .status(400)
      .json({ success: false, error: "缺少席面规格或桌数" });
  }

  try {
    const result = calculateCost(spec_id, table_count, adjustments || []);
    res.json({ success: true, data: result });
  } catch (err) {
    res.status(400).json({ success: false, error: err.message });
  }
});

router.post("/", (req, res) => {
  const {
    host_name,
    groom_name,
    bride_name,
    spec_id,
    table_count,
    banquet_date,
    status,
    notes,
    adjustments,
    tables,
  } = req.body;

  if (!host_name || !spec_id || !table_count || !banquet_date) {
    return res.status(400).json({
      success: false,
      error: "缺少必填参数：主家姓名、席面规格、桌数、宴席日期",
    });
  }

  try {
    const costCalc = calculateCost(spec_id, table_count, adjustments || []);

    const insertBanquet = db.prepare(`
      INSERT INTO banquets (host_name, groom_name, bride_name, spec_id, table_count, banquet_date, status, base_total_cost, menu_adjustment, final_total_cost, notes)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    const result = insertBanquet.run(
      host_name,
      groom_name || null,
      bride_name || null,
      spec_id,
      table_count,
      banquet_date,
      status || "已预订",
      costCalc.base_total_cost,
      costCalc.menu_adjustment,
      costCalc.final_total_cost,
      notes || null,
    );

    const banquetId = result.lastInsertRowid;

    const insertMenu = db.prepare(`
      INSERT INTO banquet_menus (banquet_id, dish_id, action, replaced_dish_id, unit_price, serve_order, notes)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `);

    const menuTx = db.transaction((items) => {
      for (const item of items) {
        insertMenu.run(
          banquetId,
          item.dish_id,
          item.action,
          item.replaced_dish_id || null,
          item.unit_price,
          item.serve_order,
          item.action === "替换" && item.replaced_dish_name
            ? `原菜：${item.replaced_dish_name}`
            : null,
        );
      }
    });
    menuTx(costCalc.menu);

    if (tables && Array.isArray(tables)) {
      const insertTable = db.prepare(`
        INSERT INTO tables (banquet_id, table_no, is_main, guest_group, seats, guest_count, notes)
        VALUES (?, ?, ?, ?, ?, ?, ?)
      `);
      const tableTx = db.transaction((tbls) => {
        for (const t of tbls) {
          insertTable.run(
            banquetId,
            t.table_no,
            t.is_main ? 1 : 0,
            t.guest_group || null,
            t.seats || 10,
            t.guest_count || 0,
            t.notes || null,
          );
        }
      });
      tableTx(tables);
    }

    res.status(201).json({
      success: true,
      data: {
        id: banquetId,
        ...costCalc,
      },
    });
  } catch (err) {
    res.status(400).json({ success: false, error: err.message });
  }
});

router.put("/:id", (req, res) => {
  const banquet = db
    .prepare("SELECT * FROM banquets WHERE id = ?")
    .get(req.params.id);
  if (!banquet)
    return res.status(404).json({ success: false, error: "宴席不存在" });

  const { host_name, groom_name, bride_name, banquet_date, notes } = req.body;

  db.prepare(
    `
    UPDATE banquets
    SET host_name = COALESCE(?, host_name),
        groom_name = COALESCE(?, groom_name),
        bride_name = COALESCE(?, bride_name),
        banquet_date = COALESCE(?, banquet_date),
        notes = COALESCE(?, notes),
        updated_at = CURRENT_TIMESTAMP
    WHERE id = ?
  `,
  ).run(host_name, groom_name, bride_name, banquet_date, notes, req.params.id);

  res.json({ success: true, message: "宴席信息已更新" });
});

router.put("/:id/table-count", (req, res) => {
  const banquet = db
    .prepare("SELECT * FROM banquets WHERE id = ?")
    .get(req.params.id);
  if (!banquet)
    return res.status(404).json({ success: false, error: "宴席不存在" });

  const { table_count } = req.body;
  if (!table_count || table_count < 1) {
    return res.status(400).json({ success: false, error: "请输入有效的桌数" });
  }

  if (banquet.status === "已办席结算") {
    return res
      .status(400)
      .json({ success: false, error: "宴席已结算，无法修改桌数" });
  }

  try {
    const oldCount = banquet.table_count;
    const targetCount = table_count;
    const diff = targetCount - oldCount;

    const currentTables = db
      .prepare("SELECT * FROM tables WHERE banquet_id = ? ORDER BY table_no")
      .all(req.params.id);
    const mainTable = currentTables.find((t) => t.is_main);
    const nonMainTables = currentTables.filter((t) => !t.is_main);
    const lastTableNo = currentTables.length
      ? Math.max(...currentTables.map((t) => t.table_no))
      : 0;

    if (diff < 0) {
      const needRemove = Math.abs(diff);
      const removableTables = nonMainTables
        .slice()
        .sort((a, b) => b.table_no - a.table_no);

      if (removableTables.length < needRemove) {
        return res.status(400).json({
          success: false,
          error: `可删除的非主桌只有 ${removableTables.length} 桌，无法减少 ${needRemove} 桌（主桌不能删除）`,
        });
      }

      const tablesToRemove = removableTables.slice(0, needRemove);
      const removeIds = tablesToRemove.map((t) => t.id).join(",");
      if (removeIds) {
        db.prepare(`DELETE FROM tables WHERE id IN (${removeIds})`).run();
      }
    } else if (diff > 0) {
      const insertTable = db.prepare(`
        INSERT INTO tables (banquet_id, table_no, is_main, guest_group, seats, guest_count)
        VALUES (?, ?, 0, '其他', 10, 0)
      `);
      for (let i = 1; i <= diff; i++) {
        insertTable.run(req.params.id, lastTableNo + i);
      }
    }

    const finalTables = db
      .prepare("SELECT * FROM tables WHERE banquet_id = ? ORDER BY table_no")
      .all(req.params.id);
    const actualCount = finalTables.length;

    db.prepare(
      `
      UPDATE banquets
      SET table_count = ?, updated_at = CURRENT_TIMESTAMP
      WHERE id = ?
    `,
    ).run(actualCount, req.params.id);

    const costs = recalculateBanquetCost(req.params.id);
    const materials = calculateMaterials(req.params.id);
    const procurement = calculateProcurement(req.params.id);

    const tablesSummary = {
      total: finalTables.length,
      main_table: finalTables.find((t) => t.is_main) || null,
      by_group: finalTables.reduce((acc, t) => {
        const g = t.guest_group || "其他";
        if (!acc[g]) acc[g] = { count: 0, seats: 0, guests: 0, table_nos: [] };
        acc[g].count++;
        acc[g].seats += t.seats;
        acc[g].guests += t.guest_count || 0;
        acc[g].table_nos.push(t.table_no);
        return acc;
      }, {}),
      total_seats: finalTables.reduce((s, t) => s + t.seats, 0),
      total_guests: finalTables.reduce((s, t) => s + (t.guest_count || 0), 0),
    };

    res.json({
      success: true,
      message: `桌数已从 ${oldCount} 调整为 ${actualCount}`,
      data: {
        old_table_count: oldCount,
        new_table_count: actualCount,
        table_difference: actualCount - oldCount,
        tables: finalTables,
        tables_summary: tablesSummary,
        costs,
        materials_summary: materials.summary,
        procurement_summary: procurement.procurement_summary,
      },
    });
  } catch (err) {
    res.status(400).json({ success: false, error: err.message });
  }
});

router.put("/:id/status", (req, res) => {
  const banquet = db
    .prepare("SELECT * FROM banquets WHERE id = ?")
    .get(req.params.id);
  if (!banquet)
    return res.status(404).json({ success: false, error: "宴席不存在" });

  const { status } = req.body;
  if (!STATUS_FLOW.includes(status)) {
    return res
      .status(400)
      .json({ success: false, error: `状态必须是：${STATUS_FLOW.join("、")}` });
  }

  const currentIdx = STATUS_FLOW.indexOf(banquet.status);
  const targetIdx = STATUS_FLOW.indexOf(status);

  if (status !== banquet.status && targetIdx < currentIdx) {
    return res.status(400).json({
      success: false,
      error: `不能从「${banquet.status}」回退到「${status}」`,
    });
  }

  db.prepare(
    `
    UPDATE banquets SET status = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?
  `,
  ).run(status, req.params.id);

  res.json({
    success: true,
    message: `状态已更新为「${status}」`,
    data: {
      old_status: banquet.status,
      new_status: status,
    },
  });
});

router.get("/:id/materials", (req, res) => {
  try {
    const materials = calculateMaterials(req.params.id);
    res.json({ success: true, data: materials });
  } catch (err) {
    res.status(400).json({ success: false, error: err.message });
  }
});

router.get("/:id/procurement", (req, res) => {
  try {
    const procurement = calculateProcurement(req.params.id);
    res.json({ success: true, data: procurement });
  } catch (err) {
    res.status(400).json({ success: false, error: err.message });
  }
});

router.get("/:id/serving-flow", (req, res) => {
  const banquet = db
    .prepare(
      `
    SELECT b.*, s.name as spec_name, s.description as spec_description,
      s.cold_count, s.hot_count, s.soup_count, s.staple_count, s.snack_count
    FROM banquets b
    JOIN specifications s ON b.spec_id = s.id
    WHERE b.id = ?
  `,
    )
    .get(req.params.id);
  if (!banquet)
    return res.status(404).json({ success: false, error: "宴席不存在" });

  const menuItems = db
    .prepare(
      `
    SELECT bm.*, d.name as dish_name, d.category, d.unit, d.description as dish_desc,
      od.name as replaced_dish_name
    FROM banquet_menus bm
    JOIN dishes d ON bm.dish_id = d.id
    LEFT JOIN dishes od ON bm.replaced_dish_id = od.id
    WHERE bm.banquet_id = ?
    ORDER BY
      CASE d.category
        WHEN '凉菜' THEN 1
        WHEN '热菜' THEN 2
        WHEN '汤品' THEN 3
        WHEN '主食' THEN 4
        WHEN '点心' THEN 5
        ELSE 6
      END,
      bm.serve_order
  `,
    )
    .all(req.params.id);

  const stages = [
    {
      key: "cold",
      name: "凉菜",
      category: "凉菜",
      description: "开席先上，开胃爽口",
    },
    {
      key: "hot",
      name: "热菜",
      category: "热菜",
      description: "按序上菜，宴席主菜",
    },
    {
      key: "soup",
      name: "汤品",
      category: "汤品",
      description: "压轴上场，滋润收尾",
    },
    { key: "staple", name: "主食", category: "主食", description: "饱腹主食" },
    { key: "snack", name: "点心", category: "点心", description: "餐后甜点" },
  ];

  const servingStages = [];
  for (const stage of stages) {
    const dishes = menuItems.filter((m) => m.category === stage.category);
    if (dishes.length > 0) {
      servingStages.push({
        stage: stage.key,
        stage_name: stage.name,
        description: stage.description,
        dish_count: dishes.length,
        dishes: dishes.map((d, idx) => ({
          order_in_stage: idx + 1,
          serve_order: d.serve_order,
          dish_id: d.dish_id,
          dish_name: d.dish_name,
          category: d.category,
          action: d.action,
          replaced_dish_name: d.replaced_dish_name,
          unit_price: d.unit_price,
          notes: d.notes,
        })),
      });
    }
  }

  const totalDishes = menuItems.length;

  res.json({
    success: true,
    data: {
      banquet_id: banquet.id,
      banquet_info: {
        host_name: banquet.host_name,
        groom_name: banquet.groom_name,
        bride_name: banquet.bride_name,
        banquet_date: banquet.banquet_date,
        spec_name: banquet.spec_name,
        table_count: banquet.table_count,
        status: banquet.status,
        notes: banquet.notes,
      },
      serving_summary: {
        total_dishes: totalDishes,
        cold_count: menuItems.filter((m) => m.category === "凉菜").length,
        hot_count: menuItems.filter((m) => m.category === "热菜").length,
        soup_count: menuItems.filter((m) => m.category === "汤品").length,
        staple_count: menuItems.filter((m) => m.category === "主食").length,
        snack_count: menuItems.filter((m) => m.category === "点心").length,
        stages_count: servingStages.length,
        serving_principle: "凉菜先上、热菜按序、汤品压轴、主食点心收尾",
      },
      serving_stages: servingStages,
      full_sequence: menuItems.map((m, idx) => ({
        sequence: idx + 1,
        serve_order: m.serve_order,
        dish_name: m.dish_name,
        category: m.category,
        stage_name:
          stages.find((s) => s.category === m.category)?.name || "其他",
      })),
    },
  });
});

router.post("/:id/menu/adjust", (req, res) => {
  const banquet = db
    .prepare("SELECT * FROM banquets WHERE id = ?")
    .get(req.params.id);
  if (!banquet)
    return res.status(404).json({ success: false, error: "宴席不存在" });

  if (banquet.status === "已办席结算") {
    return res
      .status(400)
      .json({ success: false, error: "宴席已结算，无法调整菜单" });
  }

  const { dish_id, action, replaced_dish_id } = req.body;
  if (!dish_id || !action) {
    return res
      .status(400)
      .json({ success: false, error: "缺少菜品ID或操作类型" });
  }

  if (!["保留", "替换", "新增", "删除"].includes(action)) {
    return res.status(400).json({
      success: false,
      error: "操作类型必须是：保留、替换、新增、删除",
    });
  }

  const dish = db.prepare("SELECT * FROM dishes WHERE id = ?").get(dish_id);
  if (!dish)
    return res.status(404).json({ success: false, error: "菜品不存在" });

  try {
    if (action === "新增") {
      const maxOrder = db
        .prepare(
          "SELECT COALESCE(MAX(serve_order), 0) as max FROM banquet_menus WHERE banquet_id = ?",
        )
        .get(req.params.id).max;
      db.prepare(
        `
        INSERT INTO banquet_menus (banquet_id, dish_id, action, unit_price, serve_order)
        VALUES (?, ?, '新增', ?, ?)
      `,
      ).run(req.params.id, dish_id, dish.unit_price, maxOrder + 1);
    } else if (action === "删除") {
      const existing = db
        .prepare(
          `
        SELECT * FROM banquet_menus WHERE banquet_id = ? AND dish_id = ?
      `,
        )
        .get(req.params.id, dish_id);
      if (existing) {
        db.prepare("DELETE FROM banquet_menus WHERE id = ?").run(existing.id);
      }
    } else if (action === "替换") {
      if (!replaced_dish_id) {
        return res
          .status(400)
          .json({ success: false, error: "替换操作需要指定被替换菜品ID" });
      }
      const orig = db
        .prepare(
          "SELECT * FROM banquet_menus WHERE banquet_id = ? AND dish_id = ?",
        )
        .get(req.params.id, replaced_dish_id);
      if (orig) {
        db.prepare(
          `
          UPDATE banquet_menus
          SET dish_id = ?, action = '替换', replaced_dish_id = ?, unit_price = ?, notes = ?
          WHERE id = ?
        `,
        ).run(dish_id, replaced_dish_id, dish.unit_price, `替换原菜`, orig.id);
      } else {
        return res
          .status(404)
          .json({ success: false, error: "被替换的菜品不在菜单中" });
      }
    }

    const costs = recalculateBanquetCost(req.params.id);

    res.json({
      success: true,
      message: "菜单调整成功",
      data: { costs },
    });
  } catch (err) {
    res.status(400).json({ success: false, error: err.message });
  }
});

router.delete("/:id", (req, res) => {
  const banquet = db
    .prepare("SELECT * FROM banquets WHERE id = ?")
    .get(req.params.id);
  if (!banquet)
    return res.status(404).json({ success: false, error: "宴席不存在" });

  if (banquet.status !== "已预订") {
    return res
      .status(400)
      .json({ success: false, error: `只有「已预订」状态的宴席可以删除` });
  }

  db.prepare("DELETE FROM banquets WHERE id = ?").run(req.params.id);
  res.json({ success: true, message: "宴席已删除" });
});

module.exports = router;
