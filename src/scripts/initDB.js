const db = require('../db/connection');

function createTables() {
  db.exec(`
    CREATE TABLE IF NOT EXISTS dishes (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL UNIQUE,
      category TEXT NOT NULL CHECK(category IN ('凉菜', '热菜', '汤品', '主食', '点心')),
      unit_price REAL NOT NULL DEFAULT 0,
      unit TEXT NOT NULL DEFAULT '份',
      description TEXT,
      created_at TEXT DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS specifications (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL UNIQUE,
      cold_count INTEGER NOT NULL DEFAULT 0,
      hot_count INTEGER NOT NULL DEFAULT 0,
      soup_count INTEGER NOT NULL DEFAULT 0,
      staple_count INTEGER NOT NULL DEFAULT 0,
      snack_count INTEGER NOT NULL DEFAULT 0,
      base_cost REAL NOT NULL DEFAULT 0,
      description TEXT,
      created_at TEXT DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS specification_menus (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      spec_id INTEGER NOT NULL,
      dish_id INTEGER NOT NULL,
      serve_order INTEGER NOT NULL,
      FOREIGN KEY (spec_id) REFERENCES specifications(id) ON DELETE CASCADE,
      FOREIGN KEY (dish_id) REFERENCES dishes(id),
      UNIQUE(spec_id, dish_id)
    );

    CREATE TABLE IF NOT EXISTS banquets (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      host_name TEXT NOT NULL,
      groom_name TEXT,
      bride_name TEXT,
      spec_id INTEGER NOT NULL,
      table_count INTEGER NOT NULL DEFAULT 0,
      banquet_date TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT '已预订' CHECK(status IN ('已预订', '菜单已定', '备料中', '已办席结算')),
      base_total_cost REAL NOT NULL DEFAULT 0,
      menu_adjustment REAL NOT NULL DEFAULT 0,
      final_total_cost REAL NOT NULL DEFAULT 0,
      notes TEXT,
      created_at TEXT DEFAULT CURRENT_TIMESTAMP,
      updated_at TEXT DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (spec_id) REFERENCES specifications(id)
    );

    CREATE TABLE IF NOT EXISTS banquet_menus (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      banquet_id INTEGER NOT NULL,
      dish_id INTEGER NOT NULL,
      action TEXT NOT NULL DEFAULT '保留' CHECK(action IN ('保留', '替换', '新增', '删除')),
      replaced_dish_id INTEGER,
      unit_price REAL NOT NULL DEFAULT 0,
      serve_order INTEGER,
      notes TEXT,
      FOREIGN KEY (banquet_id) REFERENCES banquets(id) ON DELETE CASCADE,
      FOREIGN KEY (dish_id) REFERENCES dishes(id),
      FOREIGN KEY (replaced_dish_id) REFERENCES dishes(id)
    );

    CREATE TABLE IF NOT EXISTS tables (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      banquet_id INTEGER NOT NULL,
      table_no INTEGER NOT NULL,
      is_main INTEGER NOT NULL DEFAULT 0,
      guest_group TEXT CHECK(guest_group IN ('男方亲友', '女方亲友', '同事', '其他')),
      seats INTEGER NOT NULL DEFAULT 10,
      guest_count INTEGER DEFAULT 0,
      notes TEXT,
      FOREIGN KEY (banquet_id) REFERENCES banquets(id) ON DELETE CASCADE,
      UNIQUE(banquet_id, table_no)
    );
  `);
}

function seedDishes() {
  const dishes = [
    ['凉拌猪耳', '凉菜', 28, '份', '麻辣香脆'],
    ['蒜泥白肉', '凉菜', 32, '份', '肥而不腻'],
    ['口水鸡', '凉菜', 38, '份', '麻辣鲜香'],
    ['凉拌木耳', '凉菜', 18, '份', '清爽可口'],
    ['皮蛋豆腐', '凉菜', 16, '份', '嫩滑开胃'],
    ['盐水鸭', '凉菜', 42, '份', '咸鲜酥嫩'],
    ['凉拌三丝', '凉菜', 15, '份', '清脆爽口'],
    ['酱牛肉', '凉菜', 48, '份', '酱香浓郁'],
    ['凉拌海蜇', '凉菜', 35, '份', '脆嫩爽口'],
    ['夫妻肺片', '凉菜', 40, '份', '麻辣入味'],

    ['红烧肉', '热菜', 68, '份', '肥而不腻入口即化'],
    ['清蒸鲈鱼', '热菜', 88, '条', '鲜嫩清香'],
    ['红烧肘子', '热菜', 98, '份', '软烂醇香'],
    ['宫保鸡丁', '热菜', 38, '份', '酸甜微辣'],
    ['鱼香肉丝', '热菜', 36, '份', '咸甜酸辣'],
    ['水煮牛肉', '热菜', 58, '份', '麻辣鲜嫩'],
    ['糖醋里脊', '热菜', 42, '份', '外酥里嫩'],
    ['麻婆豆腐', '热菜', 22, '份', '麻辣鲜香烫'],
    ['回锅肉', '热菜', 45, '份', '川味经典'],
    ['蒜蓉西兰花', '热菜', 28, '份', '清淡健康'],
    ['腰果虾仁', '热菜', 68, '份', '鲜嫩爽口'],
    ['红烧排骨', '热菜', 72, '份', '酱香浓郁'],
    ['香菇滑鸡', '热菜', 48, '份', '嫩滑鲜香'],
    ['干煸四季豆', '热菜', 26, '份', '干香入味'],
    ['清蒸大闸蟹', '热菜', 128, '份', '蟹肥膏满'],
    ['铁板牛柳', '热菜', 65, '份', '嫩滑多汁'],
    ['油焖大虾', '热菜', 98, '份', '鲜香浓郁'],
    ['蒜香排骨', '热菜', 68, '份', '外酥里嫩'],

    ['酸辣汤', '汤品', 22, '份', '酸辣开胃'],
    ['紫菜蛋花汤', '汤品', 12, '份', '清淡鲜美'],
    ['番茄牛腩汤', '汤品', 58, '份', '浓郁醇厚'],
    ['冬瓜排骨汤', '汤品', 48, '份', '清润滋补'],
    ['银耳莲子羹', '汤品', 28, '份', '甜而不腻'],
    ['花旗参乌鸡汤', '汤品', 88, '份', '滋补养生'],
    ['西湖牛肉羹', '汤品', 35, '份', '鲜美顺滑'],

    ['扬州炒饭', '主食', 25, '份', '粒粒分明'],
    ['手工馒头', '主食', 15, '份', '松软香甜'],
    ['葱油拌面', '主食', 18, '份', '香浓入味'],
    ['三鲜水饺', '主食', 28, '份', '皮薄馅大'],

    ['红糖糍粑', '点心', 22, '份', '甜糯可口'],
    ['黄金春卷', '点心', 20, '份', '酥脆鲜香'],
    ['南瓜饼', '点心', 18, '份', '软糯香甜'],
    ['豆沙包', '点心', 16, '份', '松软甜润']
  ];

  const stmt = db.prepare(`
    INSERT OR IGNORE INTO dishes (name, category, unit_price, unit, description)
    VALUES (?, ?, ?, ?, ?)
  `);

  const tx = db.transaction((items) => {
    for (const item of items) {
      stmt.run(...item);
    }
  });
  tx(dishes);
}

function seedSpecifications() {
  const specs = [
    {
      name: '九魁',
      cold: 2, hot: 5, soup: 1, staple: 1, snack: 0,
      description: '九道菜宴席，经济实惠，适合小型婚宴',
      menu: ['凉拌猪耳', '凉拌木耳', '红烧肉', '清蒸鲈鱼', '宫保鸡丁', '鱼香肉丝', '蒜蓉西兰花', '番茄牛腩汤', '扬州炒饭']
    },
    {
      name: '十全',
      cold: 3, hot: 5, soup: 1, staple: 1, snack: 0,
      description: '十道菜宴席，十全十美，标准婚宴规格',
      menu: ['蒜泥白肉', '口水鸡', '凉拌三丝', '红烧肘子', '清蒸鲈鱼', '水煮牛肉', '糖醋里脊', '麻婆豆腐', '冬瓜排骨汤', '手工馒头']
    },
    {
      name: '十三花',
      cold: 4, hot: 6, soup: 1, staple: 1, snack: 1,
      description: '十三道菜宴席，丰盛体面，豪华婚宴首选',
      menu: ['酱牛肉', '口水鸡', '凉拌海蜇', '夫妻肺片', '红烧肘子', '清蒸大闸蟹', '油焖大虾', '红烧排骨', '腰果虾仁', '铁板牛柳', '花旗参乌鸡汤', '三鲜水饺', '红糖糍粑']
    }
  ];

  const findDish = db.prepare('SELECT id, unit_price FROM dishes WHERE name = ?');
  const insertSpec = db.prepare(`
    INSERT OR IGNORE INTO specifications (name, cold_count, hot_count, soup_count, staple_count, snack_count, base_cost, description)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `);
  const insertMenuItem = db.prepare(`
    INSERT OR IGNORE INTO specification_menus (spec_id, dish_id, serve_order)
    VALUES (?, ?, ?)
  `);
  const getSpecId = db.prepare('SELECT id FROM specifications WHERE name = ?');

  const tx = db.transaction((specList) => {
    for (const spec of specList) {
      insertSpec.run(spec.name, spec.cold, spec.hot, spec.soup, spec.staple, spec.snack, 0, spec.description);
      const specId = getSpecId.get(spec.name).id;

      let baseCost = 0;
      spec.menu.forEach((dishName, idx) => {
        const dish = findDish.get(dishName);
        if (dish) {
          insertMenuItem.run(specId, dish.id, idx + 1);
          baseCost += dish.unit_price;
        }
      });

      db.prepare('UPDATE specifications SET base_cost = ? WHERE id = ?').run(baseCost, specId);
    }
  });
  tx(specs);
}

function seedBanquets() {
  const getSpec = db.prepare('SELECT id, base_cost FROM specifications WHERE name = ?');
  const getDish = db.prepare('SELECT id, name, unit_price FROM dishes WHERE name = ?');
  const getSpecMenu = db.prepare(`
    SELECT sm.dish_id, d.name, d.unit_price, sm.serve_order
    FROM specification_menus sm
    JOIN dishes d ON sm.dish_id = d.id
    WHERE sm.spec_id = ?
    ORDER BY sm.serve_order
  `);
  const insertBanquet = db.prepare(`
    INSERT INTO banquets (host_name, groom_name, bride_name, spec_id, table_count, banquet_date, status, base_total_cost, menu_adjustment, final_total_cost, notes)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  const insertBanquetMenu = db.prepare(`
    INSERT INTO banquet_menus (banquet_id, dish_id, action, replaced_dish_id, unit_price, serve_order, notes)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `);
  const insertTable = db.prepare(`
    INSERT INTO tables (banquet_id, table_no, is_main, guest_group, seats, guest_count, notes)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `);

  const sampleBanquets = [
    {
      host_name: '王志远',
      groom_name: '王磊',
      bride_name: '李娜',
      spec_name: '十全',
      table_count: 12,
      banquet_date: '2026-06-28',
      status: '菜单已定',
      notes: '闽宁镇王家办喜事，十全十美好兆头',
      tables: [
        { no: 1, is_main: 1, group: '男方亲友', seats: 10, guests: 10, notes: '主桌 - 双方长辈' },
        { no: 2, is_main: 0, group: '男方亲友', seats: 10, guests: 9 },
        { no: 3, is_main: 0, group: '男方亲友', seats: 10, guests: 8 },
        { no: 4, is_main: 0, group: '女方亲友', seats: 10, guests: 10 },
        { no: 5, is_main: 0, group: '女方亲友', seats: 10, guests: 10 },
        { no: 6, is_main: 0, group: '女方亲友', seats: 10, guests: 7 },
        { no: 7, is_main: 0, group: '同事', seats: 10, guests: 10 },
        { no: 8, is_main: 0, group: '同事', seats: 10, guests: 8 },
        { no: 9, is_main: 0, group: '同事', seats: 10, guests: 6 },
        { no: 10, is_main: 0, group: '男方亲友', seats: 10, guests: 9 },
        { no: 11, is_main: 0, group: '女方亲友', seats: 10, guests: 8 },
        { no: 12, is_main: 0, group: '其他', seats: 10, guests: 5 }
      ],
      adjustments: [
        { type: '替换', original: '麻婆豆腐', new: '干煸四季豆' },
        { type: '新增', dish: '豆沙包' }
      ]
    },
    {
      host_name: '张建国',
      groom_name: '张伟',
      bride_name: '陈静',
      spec_name: '十三花',
      table_count: 20,
      banquet_date: '2026-07-15',
      status: '备料中',
      notes: '镇东张家大办，十三花款待宾客',
      tables: [
        { no: 1, is_main: 1, group: '男方亲友', seats: 12, guests: 12, notes: '主桌 - 高堂贵宾' },
        { no: 2, is_main: 0, group: '男方亲友', seats: 10, guests: 10 },
        { no: 3, is_main: 0, group: '男方亲友', seats: 10, guests: 10 },
        { no: 4, is_main: 0, group: '男方亲友', seats: 10, guests: 9 },
        { no: 5, is_main: 0, group: '男方亲友', seats: 10, guests: 10 },
        { no: 6, is_main: 0, group: '女方亲友', seats: 10, guests: 10 },
        { no: 7, is_main: 0, group: '女方亲友', seats: 10, guests: 10 },
        { no: 8, is_main: 0, group: '女方亲友', seats: 10, guests: 9 },
        { no: 9, is_main: 0, group: '女方亲友', seats: 10, guests: 8 },
        { no: 10, is_main: 0, group: '同事', seats: 10, guests: 10 },
        { no: 11, is_main: 0, group: '同事', seats: 10, guests: 10 },
        { no: 12, is_main: 0, group: '同事', seats: 10, guests: 10 },
        { no: 13, is_main: 0, group: '同事', seats: 10, guests: 8 },
        { no: 14, is_main: 0, group: '男方亲友', seats: 10, guests: 10 },
        { no: 15, is_main: 0, group: '男方亲友', seats: 10, guests: 9 },
        { no: 16, is_main: 0, group: '女方亲友', seats: 10, guests: 10 },
        { no: 17, is_main: 0, group: '女方亲友', seats: 10, guests: 7 },
        { no: 18, is_main: 0, group: '同事', seats: 10, guests: 6 },
        { no: 19, is_main: 0, group: '其他', seats: 10, guests: 5 },
        { no: 20, is_main: 0, group: '其他', seats: 10, guests: 4 }
      ],
      adjustments: []
    },
    {
      host_name: '刘德宝',
      groom_name: '刘强',
      bride_name: '赵敏',
      spec_name: '九魁',
      table_count: 6,
      banquet_date: '2026-06-20',
      status: '已预订',
      notes: '刘家简办，九魁够用不铺张',
      tables: [
        { no: 1, is_main: 1, group: '男方亲友', seats: 10, guests: 10, notes: '主桌' },
        { no: 2, is_main: 0, group: '男方亲友', seats: 10, guests: 8 },
        { no: 3, is_main: 0, group: '女方亲友', seats: 10, guests: 10 },
        { no: 4, is_main: 0, group: '女方亲友', seats: 10, guests: 7 },
        { no: 5, is_main: 0, group: '同事', seats: 10, guests: 9 },
        { no: 6, is_main: 0, group: '同事', seats: 10, guests: 6 }
      ],
      adjustments: [
        { type: '新增', dish: '黄金春卷' }
      ]
    }
  ];

  const tx = db.transaction((banquets) => {
    for (const b of banquets) {
      const spec = getSpec.get(b.spec_name);
      if (!spec) continue;

      const specMenu = getSpecMenu.all(spec.id);
      let menuAdj = 0;
      const removedDishes = new Set();
      const replacedMap = new Map();

      for (const adj of b.adjustments || []) {
        if (adj.type === '删除' || adj.type === '替换') {
          removedDishes.add(adj.original);
          const origDish = getDish.get(adj.original);
          if (origDish) menuAdj -= origDish.unit_price;
        }
        if (adj.type === '替换' || adj.type === '新增') {
          const newDish = getDish.get(adj.new || adj.dish);
          if (newDish) menuAdj += newDish.unit_price;
          if (adj.type === '替换' && adj.original) {
            replacedMap.set(adj.original, newDish);
          }
        }
      }

      const baseTotal = spec.base_cost * b.table_count;
      const finalTotal = baseTotal + menuAdj * b.table_count;

      const info = insertBanquet.run(
        b.host_name, b.groom_name, b.bride_name, spec.id, b.table_count,
        b.banquet_date, b.status, baseTotal, menuAdj * b.table_count, finalTotal, b.notes
      );
      const banquetId = info.lastInsertRowid;

      let maxOrder = specMenu.length;
      for (const item of specMenu) {
        if (removedDishes.has(item.name)) {
          const replacement = replacedMap.get(item.name);
          if (replacement) {
            insertBanquetMenu.run(banquetId, replacement.id, '替换', item.dish_id, replacement.unit_price, item.serve_order, `替换${item.name}`);
          }
          continue;
        }
        insertBanquetMenu.run(banquetId, item.dish_id, '保留', null, item.unit_price, item.serve_order, null);
      }

      for (const adj of b.adjustments || []) {
        if (adj.type === '新增') {
          const dish = getDish.get(adj.dish);
          if (dish) {
            maxOrder++;
            insertBanquetMenu.run(banquetId, dish.id, '新增', null, dish.unit_price, maxOrder, '额外加菜');
          }
        }
      }

      for (const t of b.tables) {
        insertTable.run(banquetId, t.no, t.is_main, t.group, t.seats, t.guests, t.notes);
      }
    }
  });
  tx(sampleBanquets);
}

function initDB() {
  createTables();
  seedDishes();
  seedSpecifications();
  seedBanquets();
  console.log('✅ 数据库初始化完成！');
  console.log('📋 已创建: 菜品库、席面规格（九魁/十全/十三花）、示例宴席');
}

if (require.main === module) {
  initDB();
}

module.exports = { createTables, seedDishes, seedSpecifications, seedBanquets, initDB };
