const db = require("../db/connection");

function calculateCost(specId, tableCount, adjustments = []) {
  const spec = db
    .prepare("SELECT * FROM specifications WHERE id = ?")
    .get(specId);
  if (!spec) throw new Error("席面规格不存在");

  const specMenu = db
    .prepare(
      `
    SELECT sm.dish_id, d.name, d.unit_price, d.category, sm.serve_order
    FROM specification_menus sm
    JOIN dishes d ON sm.dish_id = d.id
    WHERE sm.spec_id = ?
    ORDER BY sm.serve_order
  `,
    )
    .all(specId);

  let menuAdjPerTable = 0;
  const removedDishes = new Set();
  const replacedMap = new Map();
  const addedDishes = [];

  for (const adj of adjustments) {
    if (adj.type === "删除" || adj.type === "替换") {
      removedDishes.add(adj.originalDishId);
      const origDish = db
        .prepare("SELECT unit_price FROM dishes WHERE id = ?")
        .get(adj.originalDishId);
      if (origDish) menuAdjPerTable -= origDish.unit_price;
    }
    if (adj.type === "替换" || adj.type === "新增") {
      const newDish = db
        .prepare("SELECT * FROM dishes WHERE id = ?")
        .get(adj.newDishId || adj.dishId);
      if (newDish) {
        menuAdjPerTable += newDish.unit_price;
        if (adj.type === "替换") {
          replacedMap.set(adj.originalDishId, newDish);
        } else {
          addedDishes.push(newDish);
        }
      }
    }
  }

  const finalMenu = [];
  for (const item of specMenu) {
    if (removedDishes.has(item.dish_id)) {
      const replacement = replacedMap.get(item.dish_id);
      if (replacement) {
        finalMenu.push({
          dish_id: replacement.id,
          name: replacement.name,
          unit_price: replacement.unit_price,
          category: replacement.category,
          serve_order: item.serve_order,
          action: "替换",
          replaced_dish_id: item.dish_id,
          replaced_dish_name: item.name,
        });
      }
      continue;
    }
    finalMenu.push({
      dish_id: item.dish_id,
      name: item.name,
      unit_price: item.unit_price,
      category: item.category,
      serve_order: item.serve_order,
      action: "保留",
    });
  }

  let maxOrder = specMenu.length;
  for (const dish of addedDishes) {
    maxOrder++;
    finalMenu.push({
      dish_id: dish.id,
      name: dish.name,
      unit_price: dish.unit_price,
      category: dish.category,
      serve_order: maxOrder,
      action: "新增",
    });
  }

  const costPerTable = finalMenu.reduce(
    (sum, item) => sum + item.unit_price,
    0,
  );
  const baseTotal = spec.base_cost * tableCount;
  const menuAdjustment = (costPerTable - spec.base_cost) * tableCount;
  const finalTotal = costPerTable * tableCount;

  return {
    spec_id: specId,
    spec_name: spec.name,
    table_count: tableCount,
    spec_base_cost_per_table: spec.base_cost,
    menu_adjustment_per_table: costPerTable - spec.base_cost,
    final_cost_per_table: costPerTable,
    base_total_cost: baseTotal,
    menu_adjustment: menuAdjustment,
    final_total_cost: finalTotal,
    menu: finalMenu,
  };
}

function calculateMaterials(banquetId) {
  const banquet = db
    .prepare(
      `
    SELECT b.*, s.name as spec_name
    FROM banquets b
    JOIN specifications s ON b.spec_id = s.id
    WHERE b.id = ?
  `,
    )
    .get(banquetId);
  if (!banquet) throw new Error("宴席不存在");

  const menuItems = db
    .prepare(
      `
    SELECT bm.*, d.name, d.category, d.unit, d.description
    FROM banquet_menus bm
    JOIN dishes d ON bm.dish_id = d.id
    WHERE bm.banquet_id = ?
    ORDER BY bm.serve_order
  `,
    )
    .all(banquetId);

  const byCategory = {};
  const allMaterials = [];

  for (const item of menuItems) {
    if (!byCategory[item.category]) {
      byCategory[item.category] = [];
    }
    const quantity = banquet.table_count;
    const subtotal = item.unit_price * quantity;
    const mat = {
      dish_id: item.dish_id,
      name: item.name,
      category: item.category,
      unit: item.unit,
      serve_order: item.serve_order,
      action: item.action,
      quantity_per_table: 1,
      table_count: banquet.table_count,
      total_quantity: quantity,
      unit_price: item.unit_price,
      subtotal,
    };
    byCategory[item.category].push(mat);
    allMaterials.push(mat);
  }

  const categorySummary = {};
  let grandTotal = 0;

  for (const [cat, items] of Object.entries(byCategory)) {
    const catTotal = items.reduce((sum, i) => sum + i.subtotal, 0);
    grandTotal += catTotal;
    categorySummary[cat] = {
      count: items.length,
      total_cost: catTotal,
      items,
    };
  }

  return {
    banquet_id: banquetId,
    banquet_info: {
      host_name: banquet.host_name,
      groom_name: banquet.groom_name,
      bride_name: banquet.bride_name,
      banquet_date: banquet.banquet_date,
      spec_name: banquet.spec_name,
      table_count: banquet.table_count,
      status: banquet.status,
    },
    summary: {
      total_dishes: allMaterials.length,
      categories: Object.keys(byCategory),
      estimated_total_cost: grandTotal,
    },
    by_category: categorySummary,
    flat_list: allMaterials.sort((a, b) => a.serve_order - b.serve_order),
  };
}

function recalculateBanquetCost(banquetId) {
  const banquet = db
    .prepare("SELECT * FROM banquets WHERE id = ?")
    .get(banquetId);
  if (!banquet) throw new Error("宴席不存在");

  const menuItems = db
    .prepare(
      `
    SELECT bm.*
    FROM banquet_menus bm
    WHERE bm.banquet_id = ?
  `,
    )
    .all(banquetId);

  const spec = db
    .prepare("SELECT base_cost FROM specifications WHERE id = ?")
    .get(banquet.spec_id);

  const costPerTable = menuItems.reduce(
    (sum, item) => sum + item.unit_price,
    0,
  );
  const baseTotal = spec.base_cost * banquet.table_count;
  const menuAdj = (costPerTable - spec.base_cost) * banquet.table_count;
  const finalTotal = costPerTable * banquet.table_count;

  db.prepare(
    `
    UPDATE banquets
    SET base_total_cost = ?, menu_adjustment = ?, final_total_cost = ?, updated_at = CURRENT_TIMESTAMP
    WHERE id = ?
  `,
  ).run(baseTotal, menuAdj, finalTotal, banquetId);

  return {
    cost_per_table: costPerTable,
    base_total_cost: baseTotal,
    menu_adjustment: menuAdj,
    final_total_cost: finalTotal,
    table_count: banquet.table_count,
  };
}

module.exports = {
  calculateCost,
  calculateMaterials,
  recalculateBanquetCost,
};
