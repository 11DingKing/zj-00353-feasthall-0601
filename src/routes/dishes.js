const express = require('express');
const router = express.Router();
const db = require('../db/connection');

router.get('/', (req, res) => {
  const { category, keyword, page = 1, limit = 50 } = req.query;
  let where = [];
  let params = [];

  if (category) { where.push('category = ?'); params.push(category); }
  if (keyword) { where.push('(name LIKE ? OR description LIKE ?)'); params.push(`%${keyword}%`, `%${keyword}%`); }

  const whereStr = where.length ? 'WHERE ' + where.join(' AND ') : '';

  const total = db.prepare(`SELECT COUNT(*) as cnt FROM dishes ${whereStr}`).get(...params).cnt;
  const offset = (page - 1) * limit;
  params.push(limit, offset);

  const dishes = db.prepare(`
    SELECT * FROM dishes
    ${whereStr}
    ORDER BY category, id
    LIMIT ? OFFSET ?
  `).all(...params);

  res.json({
    success: true,
    data: dishes,
    pagination: {
      total,
      page: parseInt(page),
      limit: parseInt(limit),
      total_pages: Math.ceil(total / limit)
    }
  });
});

router.get('/:id', (req, res) => {
  const dish = db.prepare('SELECT * FROM dishes WHERE id = ?').get(req.params.id);
  if (!dish) return res.status(404).json({ success: false, error: '菜品不存在' });
  res.json({ success: true, data: dish });
});

router.post('/', (req, res) => {
  const { name, category, unit_price, unit, description } = req.body;

  if (!name || !category) {
    return res.status(400).json({ success: false, error: '缺少菜名或分类' });
  }

  const validCategories = ['凉菜', '热菜', '汤品', '主食', '点心'];
  if (!validCategories.includes(category)) {
    return res.status(400).json({ success: false, error: `分类必须是：${validCategories.join('、')}` });
  }

  try {
    const result = db.prepare(`
      INSERT INTO dishes (name, category, unit_price, unit, description)
      VALUES (?, ?, ?, ?, ?)
    `).run(name, category, unit_price || 0, unit || '份', description || '');

    res.status(201).json({
      success: true,
      data: { id: result.lastInsertRowid, name }
    });
  } catch (err) {
    if (err.message.includes('UNIQUE')) {
      res.status(400).json({ success: false, error: '菜名已存在' });
    } else {
      res.status(400).json({ success: false, error: err.message });
    }
  }
});

router.put('/:id', (req, res) => {
  const dish = db.prepare('SELECT * FROM dishes WHERE id = ?').get(req.params.id);
  if (!dish) return res.status(404).json({ success: false, error: '菜品不存在' });

  const { name, category, unit_price, unit, description } = req.body;

  if (category && !['凉菜', '热菜', '汤品', '主食', '点心'].includes(category)) {
    return res.status(400).json({ success: false, error: '分类不合法' });
  }

  try {
    db.prepare(`
      UPDATE dishes
      SET name = COALESCE(?, name),
          category = COALESCE(?, category),
          unit_price = COALESCE(?, unit_price),
          unit = COALESCE(?, unit),
          description = COALESCE(?, description)
      WHERE id = ?
    `).run(name, category, unit_price, unit, description, req.params.id);

    res.json({ success: true, message: '菜品信息已更新' });
  } catch (err) {
    res.status(400).json({ success: false, error: err.message });
  }
});

router.delete('/:id', (req, res) => {
  const dish = db.prepare('SELECT * FROM dishes WHERE id = ?').get(req.params.id);
  if (!dish) return res.status(404).json({ success: false, error: '菜品不存在' });

  const usedInSpec = db.prepare('SELECT COUNT(*) as cnt FROM specification_menus WHERE dish_id = ?').get(req.params.id).cnt;
  const usedInBanquet = db.prepare('SELECT COUNT(*) as cnt FROM banquet_menus WHERE dish_id = ?').get(req.params.id).cnt;

  if (usedInSpec > 0 || usedInBanquet > 0) {
    return res.status(400).json({
      success: false,
      error: `该菜品已被使用（规格菜单${usedInSpec}次，宴席菜单${usedInBanquet}次），无法删除`
    });
  }

  db.prepare('DELETE FROM dishes WHERE id = ?').run(req.params.id);
  res.json({ success: true, message: '菜品已删除' });
});

module.exports = router;
