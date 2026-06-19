const express = require("express");
const router = express.Router();
const db = require("../db/connection");
const { calculateSpecMaterialCost } = require("../services/costCalculator");

router.get("/by-spec", (req, res) => {
  const { start_month, end_month } = req.query;
  let where = [];
  let params = [];

  if (start_month) {
    where.push("strftime('%Y-%m', b.banquet_date) >= ?");
    params.push(start_month);
  }
  if (end_month) {
    where.push("strftime('%Y-%m', b.banquet_date) <= ?");
    params.push(end_month);
  }

  const whereStr = where.length ? "WHERE " + where.join(" AND ") : "";

  const stats = db
    .prepare(
      `
    SELECT
      s.id as spec_id,
      s.name as spec_name,
      s.base_cost,
      s.cold_count,
      s.hot_count,
      s.soup_count,
      s.staple_count,
      s.snack_count,
      COUNT(b.id) as total_banquets,
      COALESCE(SUM(CASE WHEN b.status = '已办席结算' THEN 1 ELSE 0 END), 0) as completed_banquets,
      COALESCE(SUM(b.table_count), 0) as total_tables,
      COALESCE(AVG(b.table_count), 0) as avg_tables,
      COALESCE(MIN(b.table_count), 0) as min_tables,
      COALESCE(MAX(b.table_count), 0) as max_tables,
      COALESCE(SUM(b.final_total_cost), 0) as total_revenue,
      COALESCE(AVG(b.final_total_cost / b.table_count), 0) as avg_cost_per_table
    FROM specifications s
    LEFT JOIN banquets b ON s.id = b.spec_id ${whereStr ? "AND " + whereStr.slice(6) : ""}
    GROUP BY s.id, s.name
    ORDER BY total_banquets DESC, s.base_cost ASC
  `,
    )
    .all(...params);

  for (const s of stats) {
    s.avg_cost_per_table = Math.round(s.avg_cost_per_table * 100) / 100;
    s.avg_tables = Math.round(s.avg_tables * 10) / 10;
    s.total_revenue = Math.round(s.total_revenue * 100) / 100;

    try {
      const materialCost = calculateSpecMaterialCost(s.spec_id);
      s.material_cost_per_table = materialCost.material_cost_per_table;
      s.material_cost_ratio = materialCost.material_cost_ratio;
    } catch (e) {
      s.material_cost_per_table = 0;
      s.material_cost_ratio = 0;
    }
  }

  const avgMaterialRatio =
    stats.length > 0
      ? Math.round(
          (stats.reduce((sum, s) => sum + s.material_cost_ratio, 0) /
            stats.length) *
            100,
        ) / 100
      : 0;

  res.json({
    success: true,
    data: stats,
    summary: {
      total_banquets: stats.reduce((s, x) => s + x.total_banquets, 0),
      total_tables: stats.reduce((s, x) => s + x.total_tables, 0),
      total_revenue:
        Math.round(stats.reduce((s, x) => s + x.total_revenue, 0) * 100) / 100,
      avg_material_cost_ratio: avgMaterialRatio,
      material_cost_ratios: stats.map((s) => ({
        spec_id: s.spec_id,
        spec_name: s.spec_name,
        material_cost_per_table: s.material_cost_per_table,
        material_cost_ratio: s.material_cost_ratio,
      })),
    },
  });
});

router.get("/by-month", (req, res) => {
  const { year } = req.query;
  const monthFilter = year
    ? `AND strftime('%Y', b.banquet_date) = '${year}'`
    : "";

  const stats = db
    .prepare(
      `
    SELECT
      strftime('%Y-%m', b.banquet_date) as month,
      COUNT(b.id) as total_banquets,
      COALESCE(SUM(CASE WHEN b.status = '已办席结算' THEN 1 ELSE 0 END), 0) as completed_banquets,
      COALESCE(SUM(b.table_count), 0) as total_tables,
      COALESCE(AVG(b.table_count), 0) as avg_tables,
      COALESCE(SUM(b.final_total_cost), 0) as total_revenue,
      COALESCE(AVG(b.final_total_cost / b.table_count), 0) as avg_cost_per_table
    FROM banquets b
    WHERE b.banquet_date IS NOT NULL ${monthFilter}
    GROUP BY month
    ORDER BY month DESC
  `,
    )
    .all();

  for (const s of stats) {
    s.avg_cost_per_table = Math.round(s.avg_cost_per_table * 100) / 100;
    s.avg_tables = Math.round(s.avg_tables * 10) / 10;
    s.total_revenue = Math.round(s.total_revenue * 100) / 100;
  }

  const bySpecAndMonth = db
    .prepare(
      `
    SELECT
      strftime('%Y-%m', b.banquet_date) as month,
      s.name as spec_name,
      COUNT(b.id) as count,
      COALESCE(SUM(b.table_count), 0) as tables,
      COALESCE(SUM(b.final_total_cost), 0) as revenue
    FROM banquets b
    JOIN specifications s ON b.spec_id = s.id
    WHERE b.banquet_date IS NOT NULL ${monthFilter}
    GROUP BY month, s.id, s.name
    ORDER BY month DESC, count DESC
  `,
    )
    .all();

  const costTrend = db
    .prepare(
      `
    SELECT
      strftime('%Y-%m', b.banquet_date) as month,
      s.name as spec_name,
      COALESCE(AVG(b.final_total_cost / b.table_count), 0) as avg_cost
    FROM banquets b
    JOIN specifications s ON b.spec_id = s.id
    WHERE b.banquet_date IS NOT NULL AND b.status = '已办席结算' ${monthFilter}
    GROUP BY month, s.id, s.name
    ORDER BY month ASC
  `,
    )
    .all();

  res.json({
    success: true,
    data: {
      monthly_summary: stats,
      by_spec_month: bySpecAndMonth,
      cost_trend_by_spec: costTrend,
    },
  });
});

router.get("/overview", (req, res) => {
  const total = db
    .prepare(
      `
    SELECT
      COUNT(*) as total_banquets,
      COALESCE(SUM(table_count), 0) as total_tables,
      COALESCE(SUM(final_total_cost), 0) as total_revenue
    FROM banquets
  `,
    )
    .get();

  const byStatus = db
    .prepare(
      `
    SELECT status, COUNT(*) as count, COALESCE(SUM(table_count), 0) as tables
    FROM banquets
    GROUP BY status
    ORDER BY status
  `,
    )
    .all();

  const upcoming = db
    .prepare(
      `
    SELECT b.id, b.host_name, b.groom_name, b.bride_name, b.banquet_date,
           b.table_count, b.status, s.name as spec_name, b.final_total_cost
    FROM banquets b
    JOIN specifications s ON b.spec_id = s.id
    WHERE b.banquet_date >= date('now')
    ORDER BY b.banquet_date ASC
    LIMIT 5
  `,
    )
    .all();

  const recent = db
    .prepare(
      `
    SELECT b.id, b.host_name, b.groom_name, b.bride_name, b.banquet_date,
           b.table_count, b.status, s.name as spec_name, b.final_total_cost
    FROM banquets b
    JOIN specifications s ON b.spec_id = s.id
    ORDER BY b.updated_at DESC
    LIMIT 5
  `,
    )
    .all();

  const specCounts = db
    .prepare(
      `
    SELECT s.name, COUNT(b.id) as count
    FROM specifications s
    LEFT JOIN banquets b ON s.id = b.spec_id
    GROUP BY s.id, s.name
    ORDER BY count DESC
  `,
    )
    .all();

  res.json({
    success: true,
    data: {
      totals: {
        total_banquets: total.total_banquets,
        total_tables: total.total_tables,
        total_revenue: Math.round(total.total_revenue * 100) / 100,
      },
      by_status: byStatus,
      upcoming_banquets: upcoming,
      recent_banquets: recent,
      spec_popularity: specCounts,
    },
  });
});

module.exports = router;
