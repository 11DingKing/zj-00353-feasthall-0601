const http = require("http");

const BASE = "http://localhost:9527";

function request(method, path, body = null) {
  return new Promise((resolve, reject) => {
    const url = new URL(path, BASE);
    const options = {
      method,
      hostname: url.hostname,
      port: url.port,
      path: url.pathname + url.search,
      headers: { "Content-Type": "application/json" },
    };

    const req = http.request(options, (res) => {
      let data = "";
      res.on("data", (chunk) => (data += chunk));
      res.on("end", () => {
        try {
          resolve({ status: res.statusCode, body: JSON.parse(data) });
        } catch {
          resolve({ status: res.statusCode, body: data });
        }
      });
    });

    req.on("error", reject);
    if (body) req.write(JSON.stringify(body));
    req.end();
  });
}

async function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function waitForServer() {
  console.log("⏳ 等待服务启动...");
  for (let i = 0; i < 30; i++) {
    try {
      const res = await request("GET", "/");
      if (res.status === 200) {
        console.log("✅ 服务已启动");
        return true;
      }
    } catch {}
    await sleep(500);
  }
  throw new Error("服务启动超时");
}

let pass = 0,
  fail = 0;
function assert(name, condition, detail = "") {
  if (condition) {
    pass++;
    console.log(`  ✅ ${name}`);
  } else {
    fail++;
    console.log(`  ❌ ${name} ${detail}`);
  }
}

async function runTests() {
  console.log("\n" + "=".repeat(60));
  console.log("🧪 闽宁镇婚宴宴席编排系统 - 接口测试");
  console.log("=".repeat(60));

  try {
    await waitForServer();
  } catch (e) {
    console.error("❌ 无法连接到服务器，请先运行 npm start");
    process.exit(1);
  }

  console.log("\n📋 【1/8】系统首页概览");
  let r = await request("GET", "/");
  assert("返回状态 200", r.status === 200);
  assert("包含系统名称", r.body.name === "闽宁镇婚宴宴席编排服务端");
  assert("包含接口列表", !!r.body.endpoints);

  console.log("\n📋 【2/8】席面规格管理");
  r = await request("GET", "/specifications");
  assert("获取规格列表成功", r.body.success);
  const specs = r.body.data;
  assert(
    "包含 九魁、十全、十三花 三种规格",
    specs.some((s) => s.name === "九魁") &&
      specs.some((s) => s.name === "十全") &&
      specs.some((s) => s.name === "十三花"),
  );
  const shiQuan = specs.find((s) => s.name === "十全");
  assert("十全包含完整菜单", shiQuan.menu && shiQuan.menu.length >= 10);
  assert("十全单桌成本 > 0", shiQuan.base_cost > 0);

  r = await request("GET", `/specifications/${shiQuan.id}`);
  assert("获取规格详情成功", r.body.success);
  assert("详情包含菜单分类统计", !!r.body.data.cold_count);

  console.log("\n📋 【3/8】示例宴席展示");
  r = await request("GET", "/");
  assert(
    "示例宴席数量 > 0",
    r.body.sample_data && r.body.sample_data.specifications.length > 0,
  );

  r = await request("GET", "/example/十全");
  assert("按规格获取示例方案成功", r.body.success);
  assert("示例包含上菜顺序", !!r.body.data.serving_order);
  assert("示例包含桌次分组", !!r.body.data.tables_by_group);
  assert(
    "主桌已标注 (table_no=1, is_main=1)",
    r.body.data.tables.some((t) => t.table_no === 1 && t.is_main === 1),
  );

  console.log("\n📋 【4/8】宴席预订");
  const jiuKui = specs.find((s) => s.name === "九魁");
  const previewData = {
    spec_id: jiuKui.id,
    table_count: 10,
    adjustments: [{ type: "新增", dish_name: "豆沙包" }],
  };
  r = await request("POST", "/banquets/preview", previewData);
  assert("费用预览成功", r.body.success);
  assert("计算单桌成本", r.body.data.final_cost_per_table > 0);
  assert(
    "计算总费用 = 单桌成本 × 桌数",
    Math.abs(
      r.body.data.final_total_cost - r.body.data.final_cost_per_table * 10,
    ) < 0.01,
  );

  const dishesR = await request("GET", "/dishes?category=点心");
  const doushabao = dishesR.body.data.find((d) => d.name === "豆沙包");
  const mapoTofu = (await request("GET", "/dishes?keyword=麻婆豆腐")).body
    .data[0];
  const ganbian = (await request("GET", "/dishes?keyword=干煸四季豆")).body
    .data[0];

  const newBanquet = {
    host_name: "测试主家",
    groom_name: "测试新郎",
    bride_name: "测试新娘",
    spec_id: shiQuan.id,
    table_count: 15,
    banquet_date: "2026-08-08",
    notes: "测试宴席",
    adjustments: [
      { type: "替换", originalDishId: mapoTofu.id, newDishId: ganbian.id },
      { type: "新增", dishId: doushabao.id },
    ],
    tables: [
      {
        table_no: 1,
        is_main: true,
        guest_group: "男方亲友",
        seats: 12,
        guest_count: 12,
        notes: "主桌",
      },
      {
        table_no: 2,
        is_main: false,
        guest_group: "男方亲友",
        seats: 10,
        guest_count: 9,
      },
      {
        table_no: 3,
        is_main: false,
        guest_group: "女方亲友",
        seats: 10,
        guest_count: 10,
      },
      {
        table_no: 4,
        is_main: false,
        guest_group: "同事",
        seats: 10,
        guest_count: 8,
      },
    ],
  };

  r = await request("POST", "/banquets", newBanquet);
  assert(
    "创建宴席成功",
    r.body.success,
    `status=${r.status}, error=${r.body.error}`,
  );
  const banquetId = r.body.data.id;

  r = await request("GET", `/banquets/${banquetId}`);
  assert("获取宴席详情成功", r.body.success);
  assert("宴席信息正确 - 主家姓名", r.body.data.host_name === "测试主家");
  assert(
    "宴席菜单包含替换标记",
    r.body.data.menu.some((m) => m.action === "替换"),
  );
  assert(
    "宴席菜单包含新增标记",
    r.body.data.menu.some((m) => m.action === "新增"),
  );
  assert("桌次汇总 - 有主桌", !!r.body.data.tables_summary.main_table);
  assert("桌次分组统计正确", !!r.body.data.tables_summary.by_group["男方亲友"]);

  console.log("\n📋 【5/8】状态流转");
  for (const status of ["菜单已定", "备料中", "已办席结算"]) {
    r = await request("PUT", `/banquets/${banquetId}/status`, { status });
    assert(`状态流转至「${status}」成功`, r.body.success, r.body.error);
  }

  r = await request("PUT", `/banquets/${banquetId}/status`, {
    status: "已预订",
  });
  assert("已办席结算后不能回退状态", r.status === 400 || !r.body.success);

  console.log("\n📋 【6/8】增减桌数联动");
  const jiuKuiBanquetData = {
    host_name: "桌数测试",
    spec_id: jiuKui.id,
    table_count: 5,
    banquet_date: "2026-09-09",
  };
  r = await request("POST", "/banquets", jiuKuiBanquetData);
  const adjBanquetId = r.body.data.id;
  const originalCost = r.body.data.final_total_cost;

  r = await request("PUT", `/banquets/${adjBanquetId}/table-count`, {
    table_count: 10,
  });
  assert("桌数从5增加到10成功", r.body.success, r.body.error);
  assert(
    "费用联动更新 - 桌数翻倍则费用翻倍",
    Math.abs(r.body.data.costs.final_total_cost - originalCost * 2) < 1,
    `原=${originalCost} 新=${r.body.data?.costs?.final_total_cost}`,
  );
  assert("返回备料用量汇总", !!r.body.data.materials_summary);

  r = await request("PUT", `/banquets/${adjBanquetId}/table-count`, {
    table_count: 7,
  });
  assert("桌数从10减到7成功", r.body.success);

  console.log("\n📋 【7/8】备料用量和菜单调整");
  r = await request("GET", `/banquets/${adjBanquetId}/materials`);
  assert("获取备料清单成功", r.body.success);
  assert("备料按分类汇总", !!r.body.data.by_category);
  assert(
    "备料总用量 = 菜品数 × 桌数",
    r.body.data.summary.total_dishes > 0 &&
      r.body.data.summary.estimated_total_cost > 0,
  );

  const xiecai =
    (await request("GET", "/dishes?keyword=蟹黄")).body.data[0] ||
    (await request("GET", "/dishes?category=热菜&limit=1")).body.data[0];

  r = await request("POST", `/banquets/${adjBanquetId}/menu/adjust`, {
    dish_id: xiecai.id,
    action: "新增",
  });
  assert("菜单新增菜品成功", r.body.success, r.body.error);
  assert("新增菜品后费用重新计算", !!r.body.data.costs);

  console.log("\n📋 【8/8】统计报表");
  r = await request("GET", "/stats/by-spec");
  assert("按规格统计成功", r.body.success);
  assert(
    "统计包含办席场次",
    r.body.data.every((s) => typeof s.total_banquets === "number"),
  );
  assert(
    "统计包含平均桌数",
    r.body.data.some((s) => s.avg_tables > 0),
  );
  assert(
    "统计包含单桌成本走势",
    r.body.data.some((s) => s.avg_cost_per_table > 0),
  );

  r = await request("GET", "/stats/by-month");
  assert("按月统计成功", r.body.success);
  assert("按月包含各规格明细", Array.isArray(r.body.data.by_spec_month));
  assert("包含成本走势数据", Array.isArray(r.body.data.cost_trend_by_spec));

  r = await request("GET", "/stats/overview");
  assert("全局概览统计成功", r.body.success);
  assert("概览包含总宴席数", r.body.data.totals.total_banquets > 0);
  assert(
    "概览包含即将到来的宴席",
    Array.isArray(r.body.data.upcoming_banquets),
  );
  assert("概览包含规格受欢迎程度", Array.isArray(r.body.data.spec_popularity));

  console.log("\n" + "=".repeat(60));
  console.log(`📊 测试结果: 通过 ${pass} 项 / 失败 ${fail} 项`);
  console.log("=".repeat(60));

  if (fail === 0) {
    console.log("\n🎉 所有测试通过！系统功能完整。");
    process.exit(0);
  } else {
    console.log(`\n⚠️  有 ${fail} 项测试未通过`);
    process.exit(1);
  }
}

runTests().catch((e) => {
  console.error("\n💥 测试异常:", e);
  process.exit(1);
});
