const express = require("express");
const router = express.Router();
const db = require("../db/connection");

router.get("/", (req, res) => {
  const { category, keyword, page = 1, limit = 50 } = req.query;
  let where = [];
  let params = [];

  if (category) {
    where.push("category = ?");
    params.push(category);
  }
  if (keyword) {
    where.push("(name LIKE ? OR description LIKE ?)");
    params.push(`%${keyword}%`, `%${keyword}%`);
  }

  const whereStr = where.length ? "WHERE " + where.join(" AND ") : "";

  const total = db
    .prepare(`SELECT COUNT(*) as cnt FROM dishes ${whereStr}`)
    .get(...params).cnt;
  const offset = (page - 1) * limit;
  params.push(limit, offset);

  const dishes = db
    .prepare(
      `
    SELECT * FROM dishes
    ${whereStr}
    ORDER BY category, id
    LIMIT ? OFFSET ?
  `,
    )
    .all(...params);

  res.json({
    success: true,
    data: dishes,
    pagination: {
      total,
      page: parseInt(page),
      limit: parseInt(limit),
      total_pages: Math.ceil(total / limit),
    },
  });
});

router.get("/:id", (req, res) => {
  const dish = db
    .prepare("SELECT * FROM dishes WHERE id = ?")
    .get(req.params.id);
  if (!dish)
    return res.status(404).json({ success: false, error: "菜品不存在" });
  res.json({ success: true, data: dish });
});

router.post("/", (req, res) => {
  const { name, category, unit_price, unit, description } = req.body;

  if (!name || !category) {
    return res.status(400).json({ success: false, error: "缺少菜名或分类" });
  }

  const validCategories = ["凉菜", "热菜", "汤品", "主食", "点心"];
  if (!validCategories.includes(category)) {
    return res
      .status(400)
      .json({
        success: false,
        error: `分类必须是：${validCategories.join("、")}`,
      });
  }

  try {
    const result = db
      .prepare(
        `
      INSERT INTO dishes (name, category, unit_price, unit, description)
      VALUES (?, ?, ?, ?, ?)
    `,
      )
      .run(name, category, unit_price || 0, unit || "份", description || "");

    res.status(201).json({
      success: true,
      data: { id: result.lastInsertRowid, name },
    });
  } catch (err) {
    if (err.message.includes("UNIQUE")) {
      res.status(400).json({ success: false, error: "菜名已存在" });
    } else {
      res.status(400).json({ success: false, error: err.message });
    }
  }
});

router.put("/:id", (req, res) => {
  const dish = db
    .prepare("SELECT * FROM dishes WHERE id = ?")
    .get(req.params.id);
  if (!dish)
    return res.status(404).json({ success: false, error: "菜品不存在" });

  const { name, category, unit_price, unit, description } = req.body;

  if (
    category &&
    !["凉菜", "热菜", "汤品", "主食", "点心"].includes(category)
  ) {
    return res.status(400).json({ success: false, error: "分类不合法" });
  }

  try {
    db.prepare(
      `
      UPDATE dishes
      SET name = COALESCE(?, name),
          category = COALESCE(?, category),
          unit_price = COALESCE(?, unit_price),
          unit = COALESCE(?, unit),
          description = COALESCE(?, description)
      WHERE id = ?
    `,
    ).run(name, category, unit_price, unit, description, req.params.id);

    res.json({ success: true, message: "菜品信息已更新" });
  } catch (err) {
    res.status(400).json({ success: false, error: err.message });
  }
});

router.delete("/:id", (req, res) => {
  const dish = db
    .prepare("SELECT * FROM dishes WHERE id = ?")
    .get(req.params.id);
  if (!dish)
    return res.status(404).json({ success: false, error: "菜品不存在" });

  const usedInSpec = db
    .prepare(
      "SELECT COUNT(*) as cnt FROM specification_menus WHERE dish_id = ?",
    )
    .get(req.params.id).cnt;
  const usedInBanquet = db
    .prepare("SELECT COUNT(*) as cnt FROM banquet_menus WHERE dish_id = ?")
    .get(req.params.id).cnt;

  if (usedInSpec > 0 || usedInBanquet > 0) {
    return res.status(400).json({
      success: false,
      error: `该菜品已被使用（规格菜单${usedInSpec}次，宴席菜单${usedInBanquet}次），无法删除`,
    });
  }

  db.prepare("DELETE FROM dishes WHERE id = ?").run(req.params.id);
  res.json({ success: true, message: "菜品已删除" });
});

const INGREDIENT_CATEGORIES = ["荤菜", "蔬菜", "干货", "酒水"];

router.get("/:id/ingredients", (req, res) => {
  const dish = db
    .prepare("SELECT * FROM dishes WHERE id = ?")
    .get(req.params.id);
  if (!dish)
    return res.status(404).json({ success: false, error: "菜品不存在" });

  const ingredients = db
    .prepare(
      `
    SELECT * FROM dish_ingredients WHERE dish_id = ? ORDER BY category, id
  `,
    )
    .all(req.params.id);

  const byCategory = {};
  for (const ing of ingredients) {
    if (!byCategory[ing.category]) byCategory[ing.category] = [];
    byCategory[ing.category].push(ing);
  }

  const totalCost = ingredients.reduce(
    (sum, i) => sum + i.quantity * i.unit_cost,
    0,
  );

  res.json({
    success: true,
    data: {
      dish_id: dish.id,
      dish_name: dish.name,
      ingredients,
      by_category: byCategory,
      total_material_cost: Math.round(totalCost * 100) / 100,
    },
  });
});

router.post("/:id/ingredients", (req, res) => {
  const dish = db
    .prepare("SELECT * FROM dishes WHERE id = ?")
    .get(req.params.id);
  if (!dish)
    return res.status(404).json({ success: false, error: "菜品不存在" });

  const { name, category, quantity, unit, unit_cost } = req.body;

  if (!name || !category) {
    return res
      .status(400)
      .json({ success: false, error: "缺少食材名称或分类" });
  }
  if (!INGREDIENT_CATEGORIES.includes(category)) {
    return res
      .status(400)
      .json({
        success: false,
        error: `食材分类必须是：${INGREDIENT_CATEGORIES.join("、")}`,
      });
  }

  try {
    const result = db
      .prepare(
        `
      INSERT INTO dish_ingredients (dish_id, name, category, quantity, unit, unit_cost)
      VALUES (?, ?, ?, ?, ?, ?)
    `,
      )
      .run(
        req.params.id,
        name,
        category,
        quantity || 0,
        unit || "克",
        unit_cost || 0,
      );

    res.status(201).json({
      success: true,
      data: {
        id: result.lastInsertRowid,
        dish_id: parseInt(req.params.id),
        name,
        category,
        quantity: quantity || 0,
        unit: unit || "克",
        unit_cost: unit_cost || 0,
      },
    });
  } catch (err) {
    res.status(400).json({ success: false, error: err.message });
  }
});

router.put("/:id/ingredients/:ingredient_id", (req, res) => {
  const ingredient = db
    .prepare("SELECT * FROM dish_ingredients WHERE id = ? AND dish_id = ?")
    .get(req.params.ingredient_id, req.params.id);
  if (!ingredient)
    return res.status(404).json({ success: false, error: "食材不存在" });

  const { name, category, quantity, unit, unit_cost } = req.body;

  if (category && !INGREDIENT_CATEGORIES.includes(category)) {
    return res
      .status(400)
      .json({
        success: false,
        error: `食材分类必须是：${INGREDIENT_CATEGORIES.join("、")}`,
      });
  }

  try {
    db.prepare(
      `
      UPDATE dish_ingredients
      SET name = COALESCE(?, name),
          category = COALESCE(?, category),
          quantity = COALESCE(?, quantity),
          unit = COALESCE(?, unit),
          unit_cost = COALESCE(?, unit_cost)
      WHERE id = ? AND dish_id = ?
    `,
    ).run(
      name,
      category,
      quantity,
      unit,
      unit_cost,
      req.params.ingredient_id,
      req.params.id,
    );

    res.json({ success: true, message: "食材已更新" });
  } catch (err) {
    res.status(400).json({ success: false, error: err.message });
  }
});

router.delete("/:id/ingredients/:ingredient_id", (req, res) => {
  const ingredient = db
    .prepare("SELECT * FROM dish_ingredients WHERE id = ? AND dish_id = ?")
    .get(req.params.ingredient_id, req.params.id);
  if (!ingredient)
    return res.status(404).json({ success: false, error: "食材不存在" });

  db.prepare("DELETE FROM dish_ingredients WHERE id = ? AND dish_id = ?").run(
    req.params.ingredient_id,
    req.params.id,
  );

  res.json({ success: true, message: "食材已删除" });
});

module.exports = router;
