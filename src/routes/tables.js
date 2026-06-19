const express = require("express");
const router = express.Router({ mergeParams: true });
const db = require("../db/connection");
const { recalculateBanquetCost } = require("../services/costCalculator");

router.get("/", (req, res) => {
  const { banquet_id } = req.params;

  const banquet = db
    .prepare(
      "SELECT id, host_name, table_count, status FROM banquets WHERE id = ?",
    )
    .get(banquet_id);
  if (!banquet)
    return res.status(404).json({ success: false, error: "宴席不存在" });

  const tables = db
    .prepare(
      `
    SELECT * FROM tables WHERE banquet_id = ? ORDER BY table_no
  `,
    )
    .all(banquet_id);

  const summary = {
    total: tables.length,
    main_table: tables.find((t) => t.is_main) || null,
    by_group: tables.reduce((acc, t) => {
      const g = t.guest_group || "其他";
      if (!acc[g]) acc[g] = { count: 0, seats: 0, guests: 0, table_nos: [] };
      acc[g].count++;
      acc[g].seats += t.seats;
      acc[g].guests += t.guest_count || 0;
      acc[g].table_nos.push(t.table_no);
      return acc;
    }, {}),
    total_seats: tables.reduce((s, t) => s + t.seats, 0),
    total_guests: tables.reduce((s, t) => s + (t.guest_count || 0), 0),
  };

  res.json({
    success: true,
    data: { tables, summary },
  });
});

router.post("/", (req, res) => {
  const { banquet_id } = req.params;
  const { table_no, is_main, guest_group, seats, guest_count, notes } =
    req.body;

  if (!table_no) {
    return res.status(400).json({ success: false, error: "请输入桌号" });
  }

  const banquet = db
    .prepare("SELECT * FROM banquets WHERE id = ?")
    .get(banquet_id);
  if (!banquet)
    return res.status(404).json({ success: false, error: "宴席不存在" });

  if (is_main) {
    const hasMain = db
      .prepare(
        "SELECT COUNT(*) as cnt FROM tables WHERE banquet_id = ? AND is_main = 1",
      )
      .get(banquet_id).cnt;
    if (hasMain > 0) {
      return res.status(400).json({ success: false, error: "主桌只能有一桌" });
    }
  }

  try {
    const result = db
      .prepare(
        `
      INSERT INTO tables (banquet_id, table_no, is_main, guest_group, seats, guest_count, notes)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `,
      )
      .run(
        banquet_id,
        table_no,
        is_main ? 1 : 0,
        guest_group || null,
        seats || 10,
        guest_count || 0,
        notes || null,
      );

    const tableCount = db
      .prepare("SELECT COUNT(*) as cnt FROM tables WHERE banquet_id = ?")
      .get(banquet_id).cnt;
    db.prepare(
      "UPDATE banquets SET table_count = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?",
    ).run(tableCount, banquet_id);

    const costs = recalculateBanquetCost(banquet_id);

    res.status(201).json({
      success: true,
      data: { id: result.lastInsertRowid, table_no, costs },
    });
  } catch (err) {
    if (err.message.includes("UNIQUE")) {
      res
        .status(400)
        .json({ success: false, error: `桌号 ${table_no} 已存在` });
    } else {
      res.status(400).json({ success: false, error: err.message });
    }
  }
});

router.put("/:table_no", (req, res) => {
  const { banquet_id, table_no } = req.params;
  const { is_main, guest_group, seats, guest_count, notes, new_table_no } =
    req.body;

  const table = db
    .prepare("SELECT * FROM tables WHERE banquet_id = ? AND table_no = ?")
    .get(banquet_id, table_no);
  if (!table)
    return res.status(404).json({ success: false, error: "该桌不存在" });

  if (is_main && !table.is_main) {
    const hasMain = db
      .prepare(
        "SELECT COUNT(*) as cnt FROM tables WHERE banquet_id = ? AND is_main = 1 AND table_no != ?",
      )
      .get(banquet_id, table_no).cnt;
    if (hasMain > 0) {
      return res.status(400).json({ success: false, error: "主桌只能有一桌" });
    }
  }

  if (
    guest_group &&
    !["男方亲友", "女方亲友", "同事", "其他"].includes(guest_group)
  ) {
    return res.status(400).json({
      success: false,
      error: "宾客分组必须是：男方亲友、女方亲友、同事、其他",
    });
  }

  try {
    db.prepare(
      `
      UPDATE tables
      SET table_no = COALESCE(?, table_no),
          is_main = COALESCE(?, is_main),
          guest_group = COALESCE(?, guest_group),
          seats = COALESCE(?, seats),
          guest_count = COALESCE(?, guest_count),
          notes = COALESCE(?, notes)
      WHERE banquet_id = ? AND table_no = ?
    `,
    ).run(
      new_table_no || table_no,
      is_main !== undefined ? (is_main ? 1 : 0) : undefined,
      guest_group,
      seats,
      guest_count,
      notes,
      banquet_id,
      table_no,
    );

    res.json({ success: true, message: "桌次信息已更新" });
  } catch (err) {
    if (err.message.includes("UNIQUE")) {
      res.status(400).json({ success: false, error: "新桌号已存在" });
    } else {
      res.status(400).json({ success: false, error: err.message });
    }
  }
});

router.delete("/:table_no", (req, res) => {
  const { banquet_id, table_no } = req.params;

  const table = db
    .prepare("SELECT * FROM tables WHERE banquet_id = ? AND table_no = ?")
    .get(banquet_id, table_no);
  if (!table)
    return res.status(404).json({ success: false, error: "该桌不存在" });

  if (table.is_main) {
    return res.status(400).json({ success: false, error: "主桌不能删除" });
  }

  const banquet = db
    .prepare("SELECT status FROM banquets WHERE id = ?")
    .get(banquet_id);
  if (banquet.status === "已办席结算") {
    return res
      .status(400)
      .json({ success: false, error: "宴席已结算，无法删除桌次" });
  }

  db.prepare("DELETE FROM tables WHERE banquet_id = ? AND table_no = ?").run(
    banquet_id,
    table_no,
  );

  const tableCount = db
    .prepare("SELECT COUNT(*) as cnt FROM tables WHERE banquet_id = ?")
    .get(banquet_id).cnt;
  db.prepare(
    "UPDATE banquets SET table_count = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?",
  ).run(tableCount, banquet_id);

  const costs = recalculateBanquetCost(banquet_id);

  res.json({
    success: true,
    message: `已删除 ${table_no} 号桌`,
    data: { costs },
  });
});

module.exports = router;
