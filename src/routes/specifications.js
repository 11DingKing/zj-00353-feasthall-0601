const express = require('express');
const router = express.Router();
const db = require('../db/connection');

router.get('/', (req, res) => {
  const specs = db.prepare(`
    SELECT s.*,
      (SELECT COUNT(*) FROM banquets b WHERE b.spec_id = s.id) as used_count
    FROM specifications s
    ORDER BY s.base_cost ASC
  `).all();

  for (const spec of specs) {
    spec.menu = db.prepare(`
      SELECT sm.dish_id, d.name, d.category, d.unit_price, sm.serve_order
      FROM specification_menus sm
      JOIN dishes d ON sm.dish_id = d.id
      WHERE sm.spec_id = ?
      ORDER BY sm.serve_order
    `).all(spec.id);

    spec.counts = {
      cold: spec.menu.filter(m => m.category === '凉菜').length,
      hot: spec.menu.filter(m => m.category === '热菜').length,
      soup: spec.menu.filter(m => m.category === '汤品').length,
      staple: spec.menu.filter(m => m.category === '主食').length,
      snack: spec.menu.filter(m => m.category === '点心').length
    };
  }

  res.json({ success: true, data: specs });
});

router.get('/:id', (req, res) => {
  const spec = db.prepare('SELECT * FROM specifications WHERE id = ?').get(req.params.id);
  if (!spec) return res.status(404).json({ success: false, error: '席面规格不存在' });

  spec.menu = db.prepare(`
    SELECT sm.dish_id, d.name, d.category, d.unit_price, d.unit, d.description, sm.serve_order
    FROM specification_menus sm
    JOIN dishes d ON sm.dish_id = d.id
    WHERE sm.spec_id = ?
    ORDER BY sm.serve_order
  `).all(spec.id);

  res.json({ success: true, data: spec });
});

router.post('/', (req, res) => {
  const { name, cold_count, hot_count, soup_count, staple_count, snack_count, description, menu } = req.body;

  if (!name || !menu || !Array.isArray(menu)) {
    return res.status(400).json({ success: false, error: '缺少必填参数' });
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
      description || ''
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
        const dish = db.prepare('SELECT unit_price FROM dishes WHERE id = ?').get(dishId);
        if (dish) {
          insertMenuItem.run(specId, dishId, i + 1);
          baseCost += dish.unit_price;
        }
      }
    });
    insertMenuTx(menu);

    db.prepare('UPDATE specifications SET base_cost = ? WHERE id = ?').run(baseCost, specId);

    res.status(201).json({
      success: true,
      data: { id: specId, name, base_cost: baseCost }
    });
  } catch (err) {
    res.status(400).json({ success: false, error: err.message });
  }
});

router.put('/:id', (req, res) => {
  const { name, cold_count, hot_count, soup_count, staple_count, snack_count, description, menu } = req.body;

  const spec = db.prepare('SELECT * FROM specifications WHERE id = ?').get(req.params.id);
  if (!spec) return res.status(404).json({ success: false, error: '席面规格不存在' });

  try {
    db.prepare(`
      UPDATE specifications
      SET name = COALESCE(?, name),
          cold_count = COALESCE(?, cold_count),
          hot_count = COALESCE(?, hot_count),
          soup_count = COALESCE(?, soup_count),
          staple_count = COALESCE(?, staple_count),
          snack_count = COALESCE(?, snack_count),
          description = COALESCE(?, description)
      WHERE id = ?
    `).run(name, cold_count, hot_count, soup_count, staple_count, snack_count, description, req.params.id);

    if (menu && Array.isArray(menu)) {
      db.prepare('DELETE FROM specification_menus WHERE spec_id = ?').run(req.params.id);

      const insertMenuItem = db.prepare(`
        INSERT INTO specification_menus (spec_id, dish_id, serve_order)
        VALUES (?, ?, ?)
      `);
      let baseCost = 0;

      const updateMenuTx = db.transaction((menuItems) => {
        for (let i = 0; i < menuItems.length; i++) {
          const dishId = menuItems[i].dish_id || menuItems[i];
          const dish = db.prepare('SELECT unit_price FROM dishes WHERE id = ?').get(dishId);
          if (dish) {
            insertMenuItem.run(req.params.id, dishId, i + 1);
            baseCost += dish.unit_price;
          }
        }
      });
      updateMenuTx(menu);

      db.prepare('UPDATE specifications SET base_cost = ? WHERE id = ?').run(baseCost, req.params.id);
    }

    res.json({ success: true, message: '更新成功' });
  } catch (err) {
    res.status(400).json({ success: false, error: err.message });
  }
});

router.delete('/:id', (req, res) => {
  const spec = db.prepare('SELECT * FROM specifications WHERE id = ?').get(req.params.id);
  if (!spec) return res.status(404).json({ success: false, error: '席面规格不存在' });

  const usedCount = db.prepare('SELECT COUNT(*) as cnt FROM banquets WHERE spec_id = ?').get(req.params.id).cnt;
  if (usedCount > 0) {
    return res.status(400).json({ success: false, error: `该规格已被 ${usedCount} 个宴席使用，无法删除` });
  }

  db.prepare('DELETE FROM specifications WHERE id = ?').run(req.params.id);
  res.json({ success: true, message: '删除成功' });
});

module.exports = router;
