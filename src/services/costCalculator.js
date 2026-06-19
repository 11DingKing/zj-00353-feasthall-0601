const db = require("../db/connection");

const INGREDIENT_CATEGORIES = ["荤菜", "蔬菜", "干货", "酒水"];

function getDishIngredients(dishId) {
  return db
    .prepare("SELECT * FROM dish_ingredients WHERE dish_id = ?")
    .all(dishId);
}

function calculateDishMaterialCost(dishId) {
  const ingredients = getDishIngredients(dishId);
  return ingredients.reduce((sum, i) => sum + i.quantity * i.unit_cost, 0);
}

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
    const dishMaterialCost = calculateDishMaterialCost(item.dish_id);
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
      material_cost_per_table: Math.round(dishMaterialCost * 100) / 100,
      total_material_cost: Math.round(dishMaterialCost * quantity * 100) / 100,
      subtotal,
    };
    byCategory[item.category].push(mat);
    allMaterials.push(mat);
  }

  const categorySummary = {};
  let grandTotal = 0;
  let grandMaterialTotal = 0;

  for (const [cat, items] of Object.entries(byCategory)) {
    const catTotal = items.reduce((sum, i) => sum + i.subtotal, 0);
    const catMaterialTotal = items.reduce(
      (sum, i) => sum + i.total_material_cost,
      0,
    );
    grandTotal += catTotal;
    grandMaterialTotal += catMaterialTotal;
    categorySummary[cat] = {
      count: items.length,
      total_cost: catTotal,
      total_material_cost: Math.round(catMaterialTotal * 100) / 100,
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
      estimated_material_cost: Math.round(grandMaterialTotal * 100) / 100,
      material_cost_ratio:
        grandTotal > 0
          ? Math.round((grandMaterialTotal / grandTotal) * 10000) / 100
          : 0,
    },
    by_category: categorySummary,
    flat_list: allMaterials.sort((a, b) => a.serve_order - b.serve_order),
  };
}

function calculateProcurement(banquetId) {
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
    SELECT bm.dish_id, d.name as dish_name, d.category as dish_category, bm.serve_order
    FROM banquet_menus bm
    JOIN dishes d ON bm.dish_id = d.id
    WHERE bm.banquet_id = ?
    ORDER BY bm.serve_order
  `,
    )
    .all(banquetId);

  const ingredientMap = new Map();
  const ingredientByDish = [];

  for (const dish of menuItems) {
    const ingredients = getDishIngredients(dish.dish_id);
    const dishIngredientList = [];

    for (const ing of ingredients) {
      const key = `${ing.name}_${ing.unit}`;
      if (!ingredientMap.has(key)) {
        ingredientMap.set(key, {
          name: ing.name,
          category: ing.category,
          unit: ing.unit,
          quantity_per_table: 0,
          unit_cost: ing.unit_cost,
          total_quantity: 0,
          total_cost: 0,
          used_in_dishes: [],
        });
      }
      const entry = ingredientMap.get(key);
      entry.quantity_per_table += ing.quantity;
      entry.used_in_dishes.push(dish.dish_name);

      dishIngredientList.push({
        ingredient_id: ing.id,
        name: ing.name,
        category: ing.category,
        quantity: ing.quantity,
        unit: ing.unit,
        unit_cost: ing.unit_cost,
        subtotal_per_table:
          Math.round(ing.quantity * ing.unit_cost * 100) / 100,
      });
    }

    ingredientByDish.push({
      dish_id: dish.dish_id,
      dish_name: dish.dish_name,
      dish_category: dish.dish_category,
      serve_order: dish.serve_order,
      ingredients: dishIngredientList,
    });
  }

  for (const entry of ingredientMap.values()) {
    entry.total_quantity =
      Math.round(entry.quantity_per_table * banquet.table_count * 1000) / 1000;
    entry.total_cost =
      Math.round(entry.unit_cost * entry.total_quantity * 100) / 100;
    entry.quantity_per_table =
      Math.round(entry.quantity_per_table * 1000) / 1000;
  }

  const byIngredientCategory = {};
  for (const cat of INGREDIENT_CATEGORIES) {
    byIngredientCategory[cat] = [];
  }
  for (const entry of ingredientMap.values()) {
    if (!byIngredientCategory[entry.category]) {
      byIngredientCategory[entry.category] = [];
    }
    byIngredientCategory[entry.category].push(entry);
  }
  for (const cat of Object.keys(byIngredientCategory)) {
    byIngredientCategory[cat].sort((a, b) => b.total_cost - a.total_cost);
  }

  const categorySummary = {};
  let grandTotal = 0;
  for (const cat of Object.keys(byIngredientCategory)) {
    const items = byIngredientCategory[cat];
    if (items.length === 0) {
      delete byIngredientCategory[cat];
      continue;
    }
    const catTotal = items.reduce((sum, i) => sum + i.total_cost, 0);
    grandTotal += catTotal;
    categorySummary[cat] = {
      item_count: items.length,
      total_cost: Math.round(catTotal * 100) / 100,
      cost_ratio: 0,
    };
  }
  for (const cat of Object.keys(categorySummary)) {
    categorySummary[cat].cost_ratio =
      grandTotal > 0
        ? Math.round((categorySummary[cat].total_cost / grandTotal) * 10000) /
          100
        : 0;
  }

  const flatIngredients = Array.from(ingredientMap.values()).sort(
    (a, b) => b.total_cost - a.total_cost,
  );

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
    procurement_summary: {
      ingredient_total_kinds: ingredientMap.size,
      total_estimated_cost: Math.round(grandTotal * 100) / 100,
      categories: categorySummary,
    },
    ingredients_by_category: byIngredientCategory,
    ingredients_flat: flatIngredients,
    dishes_with_ingredients: ingredientByDish,
  };
}

function calculateSpecMaterialCost(specId) {
  const spec = db
    .prepare("SELECT * FROM specifications WHERE id = ?")
    .get(specId);
  if (!spec) throw new Error("席面规格不存在");

  const specMenu = db
    .prepare(
      `
    SELECT sm.dish_id
    FROM specification_menus sm
    WHERE sm.spec_id = ?
  `,
    )
    .all(specId);

  let totalMaterialCost = 0;
  for (const item of specMenu) {
    totalMaterialCost += calculateDishMaterialCost(item.dish_id);
  }

  totalMaterialCost = Math.round(totalMaterialCost * 100) / 100;
  const materialCostRatio =
    spec.base_cost > 0
      ? Math.round((totalMaterialCost / spec.base_cost) * 10000) / 100
      : 0;

  return {
    spec_id: specId,
    spec_name: spec.name,
    base_cost_per_table: spec.base_cost,
    material_cost_per_table: totalMaterialCost,
    material_cost_ratio: materialCostRatio,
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
  calculateProcurement,
  calculateSpecMaterialCost,
  calculateDishMaterialCost,
  recalculateBanquetCost,
  INGREDIENT_CATEGORIES,
};
