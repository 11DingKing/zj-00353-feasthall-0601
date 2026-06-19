const express = require("express");
const cors = require("cors");
const path = require("path");
const fs = require("fs");
const { initDB, ensureTables } = require("./scripts/initDB");

const dbPath = path.join(__dirname, "..", "data", "feasthall.db");
if (!fs.existsSync(dbPath)) {
  console.log("📦 首次启动，正在初始化数据库...");
  initDB();
} else {
  console.log("✅ 数据库已存在");
}

const db = require("./db/connection");
const tableCount = db
  .prepare("SELECT name FROM sqlite_master WHERE type='table'")
  .all().length;
if (tableCount === 0) {
  console.log("📦 数据库为空，正在初始化...");
  initDB();
} else {
  ensureTables();
}

const app = express();
const PORT = process.env.PORT || 9527;

app.use(cors());
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

app.use((req, res, next) => {
  console.log(`[${new Date().toLocaleString()}] ${req.method} ${req.url}`);
  next();
});

app.get("/", (req, res) => {
  res.json({
    name: "闽宁镇婚宴宴席编排服务端",
    version: "1.0.0",
    description: "九魁·十全·十三花 - 宴席规格管理、订席、备料、统计一体化服务",
    endpoints: {
      overview: {
        "GET /": "系统首页概览（含示例宴席）",
        "GET /example/:spec_name": "按规格获取示例宴席方案",
      },
      specifications: {
        "GET /specifications": "席面规格列表",
        "GET /specifications/:id": "规格详情（含标准菜单）",
        "POST /specifications": "新增席面规格",
        "PUT /specifications/:id": "更新席面规格",
        "DELETE /specifications/:id": "删除席面规格",
      },
      dishes: {
        "GET /dishes": "菜品库列表",
        "GET /dishes/:id": "菜品详情",
        "POST /dishes": "新增菜品",
        "PUT /dishes/:id": "更新菜品",
        "DELETE /dishes/:id": "删除菜品",
        "GET /dishes/:id/ingredients": "查询菜品食材清单",
        "POST /dishes/:id/ingredients": "为菜品添加食材",
        "PUT /dishes/:id/ingredients/:ingredient_id": "更新菜品食材",
        "DELETE /dishes/:id/ingredients/:ingredient_id": "删除菜品食材",
      },
      specifications: {
        "GET /specifications": "席面规格列表",
        "GET /specifications/:id": "规格详情（含标准菜单）",
        "POST /specifications": "新增席面规格",
        "PUT /specifications/:id": "更新席面规格",
        "DELETE /specifications/:id": "删除席面规格",
        "GET /specifications/:id/serving-order":
          "获取规格上菜顺序（凉菜先上/热菜按序/汤品压轴）",
        "PUT /specifications/:id/serving-order": "调整规格上菜顺序",
      },
      banquets: {
        "GET /banquets": "宴席列表（支持按状态/规格/月份筛选）",
        "GET /banquets/:id": "宴席详情（含菜单、桌次）",
        "POST /banquets/preview": "预览订席费用和菜单",
        "POST /banquets": "创建新宴席",
        "PUT /banquets/:id": "更新宴席基本信息",
        "PUT /banquets/:id/table-count": "调整桌数（联动更新费用和备料）",
        "PUT /banquets/:id/status":
          "状态流转（已预订→菜单已定→备料中→已办席结算）",
        "GET /banquets/:id/materials": "备料用量清单（含食材成本）",
        "GET /banquets/:id/procurement":
          "食材采购清单（按荤菜/蔬菜/干货/酒水分类汇总，桌数联动）",
        "GET /banquets/:id/serving-flow": "当日上菜流程单（按阶段输出）",
        "POST /banquets/:id/menu/adjust": "调整菜单（替换/新增/删除菜品）",
        "DELETE /banquets/:id": "删除宴席",
      },
      tables: {
        "GET /banquets/:banquet_id/tables": "宴席桌次列表",
        "POST /banquets/:banquet_id/tables": "新增桌次",
        "PUT /banquets/:banquet_id/tables/:table_no": "更新桌次信息",
        "DELETE /banquets/:banquet_id/tables/:table_no": "删除桌次",
      },
      statistics: {
        "GET /stats/by-spec": "按席面规格统计（含各规格平均备料成本占比）",
        "GET /stats/by-month": "按月统计（含各规格成本走势）",
        "GET /stats/overview": "全局统计概览",
      },
    },
    sample_data: {
      specifications: ["九魁", "十全", "十三花"],
      status_flow: ["已预订", "菜单已定", "备料中", "已办席结算"],
      guest_groups: ["男方亲友", "女方亲友", "同事", "其他"],
      ingredient_categories: ["荤菜", "蔬菜", "干货", "酒水"],
      serving_principle: "凉菜先上 → 热菜按序 → 汤品压轴 → 主食点心收尾",
    },
  });
});

app.use("/", require("./routes/overview"));
app.use("/specifications", require("./routes/specifications"));
app.use("/dishes", require("./routes/dishes"));
app.use("/banquets", require("./routes/banquets"));
app.use("/banquets/:banquet_id/tables", require("./routes/tables"));
app.use("/stats", require("./routes/statistics"));

app.use((req, res) => {
  res.status(404).json({ success: false, error: "接口不存在", path: req.path });
});

app.use((err, req, res, next) => {
  console.error("❌ 服务器错误:", err);
  res
    .status(500)
    .json({ success: false, error: "服务器内部错误", message: err.message });
});

app.listen(PORT, () => {
  console.log("");
  console.log("🎉 闽宁镇婚宴宴席编排服务端启动成功！");
  console.log("");
  console.log(`📍 服务地址: http://localhost:${PORT}`);
  console.log("");
  console.log("📋 席面规格:");
  const specs = db
    .prepare(
      "SELECT name, base_cost, cold_count, hot_count, soup_count, staple_count, snack_count FROM specifications ORDER BY base_cost",
    )
    .all();
  for (const s of specs) {
    const total =
      s.cold_count +
      s.hot_count +
      s.soup_count +
      s.staple_count +
      s.snack_count;
    console.log(
      `   · ${s.name} (${total}道) - 单桌 ¥${s.base_cost.toFixed(2)}`,
    );
  }
  console.log("");
  console.log("📊 示例宴席:");
  const banquets = db
    .prepare(
      `
    SELECT b.host_name, s.name as spec, b.table_count, b.banquet_date, b.status
    FROM banquets b JOIN specifications s ON b.spec_id = s.id
    ORDER BY b.banquet_date
  `,
    )
    .all();
  for (const b of banquets) {
    console.log(
      `   · ${b.host_name}家 - ${b.spec} ${b.table_count}桌 | ${b.banquet_date} | ${b.status}`,
    );
  }
  console.log("");
  console.log(`💡 提示: 打开 http://localhost:${PORT} 查看完整接口文档`);
});
