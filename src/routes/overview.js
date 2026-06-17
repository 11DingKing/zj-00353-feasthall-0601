const express = require('express');
const router = express.Router();
const db = require('../db/connection');

router.get('/', (req, res) => {
  const specifications = db.prepare(`
    SELECT s.*,
      (SELECT COUNT(*) FROM banquets b WHERE b.spec_id = s.id) as banquet_count
    FROM specifications s
    ORDER BY s.base_cost ASC
  `).all();

  const specDetails = [];
  for (const spec of specifications) {
    const menu = db.prepare(`
      SELECT sm.serve_order, d.id as dish_id, d.name, d.category, d.unit_price, d.unit, d.description
      FROM specification_menus sm
      JOIN dishes d ON sm.dish_id = d.id
      WHERE sm.spec_id = ?
      ORDER BY sm.serve_order
    `).all(spec.id);

    const byCategory = {};
    for (const m of menu) {
      if (!byCategory[m.category]) byCategory[m.category] = [];
      byCategory[m.category].push(m);
    }

    specDetails.push({
      ...spec,
      menu,
      menu_by_category: byCategory,
      category_counts: {
        cold: menu.filter(m => m.category === '凉菜').length,
        hot: menu.filter(m => m.category === '热菜').length,
        soup: menu.filter(m => m.category === '汤品').length,
        staple: menu.filter(m => m.category === '主食').length,
        snack: menu.filter(m => m.category === '点心').length,
        total: menu.length
      }
    });
  }

  const sampleBanquets = db.prepare(`
    SELECT b.id, b.host_name, b.groom_name, b.bride_name, b.table_count,
           b.banquet_date, b.status, b.final_total_cost, b.notes,
           s.name as spec_name, s.base_cost as spec_base_cost,
           s.cold_count, s.hot_count, s.soup_count
    FROM banquets b
    JOIN specifications s ON b.spec_id = s.id
    ORDER BY b.created_at DESC
    LIMIT 5
  `).all();

  for (const b of sampleBanquets) {
    b.menu = db.prepare(`
      SELECT bm.serve_order, bm.action, d.id as dish_id, d.name, d.category,
             bm.unit_price, od.name as replaced_name
      FROM banquet_menus bm
      JOIN dishes d ON bm.dish_id = d.id
      LEFT JOIN dishes od ON bm.replaced_dish_id = od.id
      WHERE bm.banquet_id = ?
      ORDER BY bm.serve_order
    `).all(b.id);

    b.tables = db.prepare(`
      SELECT table_no, is_main, guest_group, seats, guest_count, notes
      FROM tables
      WHERE banquet_id = ?
      ORDER BY table_no
    `).all(b.id);

    b.tables_by_group = b.tables.reduce((acc, t) => {
      const g = t.guest_group || '其他';
      if (!acc[g]) acc[g] = [];
      acc[g].push(t);
      return acc;
    }, {});

    b.cost_per_table = b.final_total_cost / b.table_count;
  }

  const dishCategories = db.prepare(`
    SELECT category, COUNT(*) as count, COALESCE(AVG(unit_price), 0) as avg_price
    FROM dishes
    GROUP BY category
    ORDER BY CASE category
      WHEN '凉菜' THEN 1
      WHEN '热菜' THEN 2
      WHEN '汤品' THEN 3
      WHEN '主食' THEN 4
      WHEN '点心' THEN 5
    END
  `).all();

  for (const c of dishCategories) {
    c.avg_price = Math.round(c.avg_price * 100) / 100;
  }

  res.json({
    success: true,
    data: {
      system_info: {
        name: '闽宁镇婚宴宴席编排系统',
        description: '九魁·十全·十三花 - 闽宁镇传统宴席规格管理服务',
        specs_supported: specifications.length,
        dishes_total: db.prepare('SELECT COUNT(*) as cnt FROM dishes').get().cnt,
        banquets_total: db.prepare('SELECT COUNT(*) as cnt FROM banquets').get().cnt
      },
      specifications: specDetails,
      sample_banquets: sampleBanquets,
      dish_categories: dishCategories,
      status_options: ['已预订', '菜单已定', '备料中', '已办席结算'],
      guest_groups: ['男方亲友', '女方亲友', '同事', '其他']
    }
  });
});

router.get('/example/:spec_name', (req, res) => {
  const specName = req.params.spec_name;
  const spec = db.prepare('SELECT * FROM specifications WHERE name = ?').get(specName);
  if (!spec) return res.status(404).json({ success: false, error: `规格「${specName}」不存在` });

  const menu = db.prepare(`
    SELECT sm.serve_order, d.id, d.name, d.category, d.unit_price, d.unit, d.description
    FROM specification_menus sm
    JOIN dishes d ON sm.dish_id = d.id
    WHERE sm.spec_id = ?
    ORDER BY sm.serve_order
  `).all(spec.id);

  const exampleTables = [];
  const tableCount = spec.name === '九魁' ? 8 : (spec.name === '十全' ? 12 : 18);
  const groups = ['男方亲友', '男方亲友', '男方亲友', '女方亲友', '女方亲友', '同事'];

  for (let i = 1; i <= tableCount; i++) {
    exampleTables.push({
      table_no: i,
      is_main: i === 1 ? 1 : 0,
      guest_group: i === 1 ? '男方亲友' : groups[(i - 2) % groups.length],
      seats: i === 1 ? 12 : 10,
      guest_count: i === 1 ? 12 : Math.floor(Math.random() * 4) + 7
    });
  }

  const example = {
    host_name: '(示例) 示例主家',
    groom_name: '新郎示例',
    bride_name: '新娘示例',
    spec_name: spec.name,
    banquet_date: '2026-示例日期',
    table_count: tableCount,
    status: '已预订',
    spec_info: {
      name: spec.name,
      description: spec.description,
      category_counts: {
        cold: spec.cold_count,
        hot: spec.hot_count,
        soup: spec.soup_count,
        staple: spec.staple_count,
        snack: spec.snack_count
      },
      base_cost_per_table: spec.base_cost,
      total_cost: spec.base_cost * tableCount
    },
    serving_order: menu.map(m => ({
      order: m.serve_order,
      dish: m.name,
      category: m.category,
      price: m.unit_price
    })),
    tables: exampleTables,
    tables_by_group: exampleTables.reduce((acc, t) => {
      const g = t.guest_group;
      if (!acc[g]) acc[g] = { count: 0, guests: 0, tables: [] };
      acc[g].count++;
      acc[g].guests += t.guest_count;
      acc[g].tables.push(t.table_no);
      return acc;
    }, {})
  };

  res.json({ success: true, data: example });
});

module.exports = router;
