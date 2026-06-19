const express = require("express");
const router = express.Router();
const db = require("../db/connection");

router.get("/", (req, res) => {
  const specs = db
    .prepare(
      `
    SELECT s.*,
      (SELECT COUNT(*) FROM banquets b WHERE b.spec_id = s.id) as used_count
    FROM specifications s
    ORDER BY s.base_cost ASC
  `,
    )
    .all();

  for (const spec of specs) {
    spec.menu = db
      .prepare(
        `
      SELECT sm.dish_id, d.name, d.category, d.unit_price, sm.serve_order
      FROM specification_menus sm
      JOIN dishes d ON sm.dish_id = d.id
      WHERE sm.spec_id = ?
      ORDER BY sm.serve_order
    `,
      )
      .all(spec.id);

    spec.counts = {
      cold: spec.menu.filter((m) => m.category === "凉菜").length,
      hot: spec.menu.filter((m) => m.category === "热菜").length,
      soup: spec.menu.filter((m) => m.category === "汤品").length,
      staple: spec.menu.filter((m) => m.category === "主食").length,
      snack: spec.menu.filter((m) => m.category === "点心").length,
    };
  }

  res.json({ success: true, data: specs });
});

router.get("/:id", (req, res) => {
  const spec = db
    .prepare("SELECT * FROM specifications WHERE id = ?")
    .get(req.params.id);
  if (!spec)
    return res.status(404).json({ success: false, error: "席面规格不存在" });

  spec.menu = db
    .prepare(
      `
    SELECT sm.dish_id, d.name, d.category, d.unit_price, d.unit, d.description, sm.serve_order
    FROM specification_menus sm
    JOIN dishes d ON sm.dish_id = d.id
    WHERE sm.spec_id = ?
    ORDER BY sm.serve_order
  `,
    )
    .all(spec.id);

  res.json({ success: true, data: spec });
});

router.post("/", (req, res) => {
  const {
    name,
    cold_count,
    hot_count,
    soup_count,
    staple_count,
    snack_count,
    description,
    menu,
  } = req.body;

  if (!name || !menu || !Array.isArray(menu)) {
    return res.status(400).json({ success: false, error: "缺少必填参数" });
  }

  try {
    const insertSpec = db.prepare(`
      INSERT INTO specifications (name, cold_count, hot_count, soup_count, staple_count, snack_count, base_cost, description)
      VALUES (?, ?, ?, ?, ?, ?, 0, ?)
    `);

    const result = insertSpec.run(
      name,
      cold_count || 0,
      hot_count || 0,
      soup_count || 0,
      staple_count || 0,
      snack_count || 0,
      description || "",
    );

    const specId = result.lastInsertRowid;
    const insertMenuItem = db.prepare(`
      INSERT INTO specification_menus (spec_id, dish_id, serve_order)
      VALUES (?, ?, ?)
    `);

    let baseCost = 0;
    const insertMenuTx = db.transaction((menuItems) => {
      for (let i = 0; i < menuItems.length; i++) {
        const dishId = menuItems[i].dish_id || menuItems[i];
        const dish = db
          .prepare("SELECT unit_price FROM dishes WHERE id = ?")
          .get(dishId);
        if (dish) {
          insertMenuItem.run(specId, dishId, i + 1);
          baseCost += dish.unit_price;
        }
      }
    });
    insertMenuTx(menu);

    db.prepare("UPDATE specifications SET base_cost = ? WHERE id = ?").run(
      baseCost,
      specId,
    );

    res.status(201).json({
      success: true,
      data: { id: specId, name, base_cost: baseCost },
    });
  } catch (err) {
    res.status(400).json({ success: false, error: err.message });
  }
});

router.put("/:id", (req, res) => {
  const {
    name,
    cold_count,
    hot_count,
    soup_count,
    staple_count,
    snack_count,
    description,
    menu,
  } = req.body;

  const spec = db
    .prepare("SELECT * FROM specifications WHERE id = ?")
    .get(req.params.id);
  if (!spec)
    return res.status(404).json({ success: false, error: "席面规格不存在" });

  try {
    db.prepare(
      `
      UPDATE specifications
      SET name = COALESCE(?, name),
          cold_count = COALESCE(?, cold_count),
          hot_count = COALESCE(?, hot_count),
          soup_count = COALESCE(?, soup_count),
          staple_count = COALESCE(?, staple_count),
          snack_count = COALESCE(?, snack_count),
          description = COALESCE(?, description)
      WHERE id = ?
    `,
    ).run(
      name,
      cold_count,
      hot_count,
      soup_count,
      staple_count,
      snack_count,
      description,
      req.params.id,
    );

    if (menu && Array.isArray(menu)) {
      db.prepare("DELETE FROM specification_menus WHERE spec_id = ?").run(
        req.params.id,
      );

      const insertMenuItem = db.prepare(`
        INSERT INTO specification_menus (spec_id, dish_id, serve_order)
        VALUES (?, ?, ?)
      `);
      let baseCost = 0;

      const updateMenuTx = db.transaction((menuItems) => {
        for (let i = 0; i < menuItems.length; i++) {
          const dishId = menuItems[i].dish_id || menuItems[i];
          const dish = db
            .prepare("SELECT unit_price FROM dishes WHERE id = ?")
            .get(dishId);
          if (dish) {
            insertMenuItem.run(req.params.id, dishId, i + 1);
            baseCost += dish.unit_price;
          }
        }
      });
      updateMenuTx(menu);

      db.prepare("UPDATE specifications SET base_cost = ? WHERE id = ?").run(
        baseCost,
        req.params.id,
      );
    }

    res.json({ success: true, message: "更新成功" });
  } catch (err) {
    res.status(400).json({ success: false, error: err.message });
  }
});

router.delete("/:id", (req, res) => {
  const spec = db
    .prepare("SELECT * FROM specifications WHERE id = ?")
    .get(req.params.id);
  if (!spec)
    return res.status(404).json({ success: false, error: "席面规格不存在" });

  const usedCount = db
    .prepare("SELECT COUNT(*) as cnt FROM banquets WHERE spec_id = ?")
    .get(req.params.id).cnt;
  if (usedCount > 0) {
    return res
      .status(400)
      .json({
        success: false,
        error: `该规格已被 ${usedCount} 个宴席使用，无法删除`,
      });
  }

  db.prepare("DELETE FROM specifications WHERE id = ?").run(req.params.id);
  res.json({ success: true, message: "删除成功" });
});

router.get("/:id/serving-order", (req, res) => {
  const spec = db
    .prepare("SELECT * FROM specifications WHERE id = ?")
    .get(req.params.id);
  if (!spec)
    return res.status(404).json({ success: false, error: "席面规格不存在" });

  const menu = db
    .prepare(
      `
    SELECT sm.dish_id, d.name, d.category, d.unit_price, d.unit, d.description, sm.serve_order
    FROM specification_menus sm
    JOIN dishes d ON sm.dish_id = d.id
    WHERE sm.spec_id = ?
    ORDER BY
      CASE d.category
        WHEN '凉菜' THEN 1
        WHEN '热菜' THEN 2
        WHEN '汤品' THEN 3
        WHEN '主食' THEN 4
        WHEN '点心' THEN 5
        ELSE 6
      END,
      sm.serve_order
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
      description: "宴席主菜，按序上桌",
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

  const servingOrder = [];
  let globalOrder = 0;
  for (const stage of stages) {
    const dishes = menu.filter((m) => m.category === stage.category);
    if (dishes.length > 0) {
      const stageDishes = dishes.map((d, idx) => {
        globalOrder++;
        return {
          global_order: globalOrder,
          order_in_stage: idx + 1,
          serve_order: d.serve_order,
          dish_id: d.dish_id,
          dish_name: d.name,
          category: d.category,
          unit_price: d.unit_price,
        };
      });
      servingOrder.push({
        stage: stage.key,
        stage_name: stage.name,
        description: stage.description,
        dish_count: dishes.length,
        dishes: stageDishes,
      });
    }
  }

  res.json({
    success: true,
    data: {
      spec_id: spec.id,
      spec_name: spec.name,
      serving_principle: "凉菜先上、热菜按序、汤品压轴、主食点心收尾",
      total_dishes: menu.length,
      serving_stages: servingOrder,
      flat_sequence: menu.map((d) => ({
        serve_order: d.serve_order,
        dish_name: d.name,
        category: d.category,
      })),
    },
  });
});

router.put("/:id/serving-order", (req, res) => {
  const spec = db
    .prepare("SELECT * FROM specifications WHERE id = ?")
    .get(req.params.id);
  if (!spec)
    return res.status(404).json({ success: false, error: "席面规格不存在" });

  const { orders } = req.body;
  if (!orders || !Array.isArray(orders)) {
    return res
      .status(400)
      .json({ success: false, error: "请提供上菜顺序数组" });
  }

  try {
    const updateStmt = db.prepare(`
      UPDATE specification_menus SET serve_order = ? WHERE spec_id = ? AND dish_id = ?
    `);

    const tx = db.transaction((orderList) => {
      for (const item of orderList) {
        if (item.dish_id && item.serve_order !== undefined) {
          updateStmt.run(item.serve_order, req.params.id, item.dish_id);
        }
      }
    });
    tx(orders);

    const updatedMenu = db
      .prepare(
        `
      SELECT sm.dish_id, d.name, d.category, sm.serve_order
      FROM specification_menus sm
      JOIN dishes d ON sm.dish_id = d.id
      WHERE sm.spec_id = ?
      ORDER BY sm.serve_order
    `,
      )
      .all(req.params.id);

    res.json({
      success: true,
      message: "上菜顺序已更新",
      data: updatedMenu,
    });
  } catch (err) {
    res.status(400).json({ success: false, error: err.message });
  }
});

module.exports = router;
