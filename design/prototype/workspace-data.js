/* ArcVista v2 · workspace fixtures (CloudMall / 龟车雷达) */
(function () {
  const DATA = window.DATA;

  DATA.workspaces.cloudmall = {
    systemId: "cloudmall",
    snapshot: {
      id: "#18",
      at: "今天 14:32",
      commit: "8f2c1de",
      files: 14,
      duration: "48s",
      model: "deepseek-flash",
      previous: "#17"
    },
    snapshots: [
      { id: "#18", at: "今天 14:32", file: "2026-11-25T06-32.json", commit: "8f2c1de", files: 14, duration: "48s", model: "deepseek-flash", health: 82, endpoints: 84, modules: 31, risks: 1, coverage: 86 },
      { id: "#17", at: "昨天 09:12", file: "2026-11-24T01-12.json", commit: "1de6103", files: 13, duration: "51s", model: "deepseek-flash", health: 84, endpoints: 81, modules: 30, risks: 1, coverage: 84 },
      { id: "#16", at: "11 月 23 日 18:40", file: "2026-11-23T10-40.json", commit: "067fb0d", files: 13, duration: "46s", model: "deepseek-flash", health: 79, endpoints: 78, modules: 30, risks: 2, coverage: 81 }
    ],
    profile: {
      kind: "多项目组合",
      confidence: 97,
      summary:
        "模型识别出 3 个可分析单元：7 个后端服务、4 个前端应用与 1 个 Taro 小程序。后端以 Spring Cloud 网关为唯一入口，前端共享同一份 API 契约；docs/comet 下已有 8 份 SDD 规范。",
      signals: ["pom.xml × 7", "package.json × 5", "docker-compose.yml", "docs/comet × 8", "JPA × 6"],
      units: [
        { id: "backend", label: "后端服务", count: 7, tech: "Java 8 · Spring Boot 2.7", board: "服务分层 / 接口契约 / Java 规范", metrics: [["模块", "31"], ["端点", "84"], ["平均复杂度", "中"]] },
        { id: "frontend", label: "前端应用", count: 4, tech: "React 18 · Vite 5", board: "页面结构 / 状态边界 / React 规范", metrics: [["页面", "46"], ["组件", "128"], ["包体", "412 KB"]] },
        { id: "mini", label: "小程序", count: 1, tech: "Taro 3 · 微信", board: "分包 / 页面 / 小程序规范", metrics: [["页面", "12"], ["组件", "34"], ["包体", "1.8 MB"]] }
      ]
    },
    map: {
      clients: [
        { id: "admin", name: "管理后台", tech: "React 18", files: 46 },
        { id: "shop", name: "商城前台", tech: "React 18", files: 32 },
        { id: "mini", name: "小程序", tech: "Taro 3", files: 18 },
        { id: "app", name: "移动端", tech: "Expo", files: 21 }
      ],
      gateway: { id: "gateway", name: "API 网关", tech: "Spring Cloud Gateway", files: 18, desc: "路由、JWT 验签、身份头注入、CORS、登出黑名单。" },
      services: [
        { id: "user", name: "用户服务", tech: "mall-user-service", role: "支撑域", files: 36, apis: 11, coverage: 76 },
        { id: "product", name: "商品服务", tech: "mall-product-service", role: "核心域", files: 44, apis: 16, coverage: 71 },
        { id: "order", name: "订单服务", tech: "mall-order-service", role: "核心域", files: 42, apis: 14, coverage: 68 },
        { id: "finance", name: "支付服务", tech: "mall-finance-service", role: "核心域", files: 38, apis: 12, coverage: 73 },
        { id: "logistics", name: "物流服务", tech: "mall-logistics-service", role: "支撑域", files: 40, apis: 13, coverage: 65 },
        { id: "analytics", name: "分析服务", tech: "mall-analytics-service", role: "通用域", files: 28, apis: 6, coverage: 58 }
      ],
      data: [
        { id: "mysql", name: "MySQL 8", tech: "6 个独立 schema" },
        { id: "redis", name: "Redis 7", tech: "会话 / 缓存 / 黑名单" },
        { id: "kafka", name: "Kafka", tech: "9 个事件主题" }
      ],
      stats: { clients: 4, gateway: 1, services: 6, data: 3, deps: 39, contracts: 84 }
    },
    health: {
      score: 82,
      verdict: "结构清晰，边界存在 2 处渗漏",
      dims: [
        { name: "边界清晰度", score: 86, note: "6 个限界上下文，2 处越界" },
        { name: "依赖一致性", score: 72, note: "3 条同步链 > 3 跳" },
        { name: "可观测性", score: 54, note: "追踪覆盖 4/7 服务" },
        { name: "文档覆盖", score: 61, note: "8 份 SDD，4 份接口文档" }
      ]
    },
    ddd: {
      level: "部分落地",
      score: 62,
      contexts: 6,
      aggregates: 18,
      events: 9,
      issues: [
        { title: "订单与支付边界模糊", detail: "支付回调直接改写订单状态字段，绕过订单状态机。" },
        { title: "库存规则泄漏到订单服务", detail: "OrderAppService 内嵌扣减分支，物流域未形成唯一入口。" },
        { title: "analytics 缺少防腐层", detail: "直接消费业务表变更，事件契约未与领域解耦。" }
      ]
    },
    guards: [
      { status: "pass", title: "分层反向依赖", detail: "web → application → domain → infrastructure 无反向引用", evidence: "0 处" },
      { status: "warn", title: "跨库直连", detail: "order-service 直接读取 product 库的 SKU 表", evidence: "2 处" },
      { status: "warn", title: "同步调用链深度", detail: "下单链路 order → product → logistics 超过 3 跳", evidence: "4 条" },
      { status: "fail", title: "领域事件幂等", detail: "payment.succeeded 消费者未实现幂等键", evidence: "1 处" },
      { status: "pass", title: "网关鉴权覆盖", detail: "全部外部端点经过 JWT 验签", evidence: "100%" },
      { status: "warn", title: "契约与实现一致", detail: "3 个端点未在接口契约中登记", evidence: "92%" }
    ],
    drift: {
      from: "#17",
      at: "昨天 09:12",
      items: [
        { kind: "add", text: "新增 3 个端点", detail: "/api/orders/{id}/timeout、/api/payments/{id}/reconcile、/api/admin/metrics" },
        { kind: "add", text: "新增 2 处跨库直连", detail: "order → cloudmall_product.sku" },
        { kind: "remove", text: "消除 1 条循环依赖", detail: "finance ↔ order 改为事件解耦" },
        { kind: "add", text: "新增模块 1 个", detail: "mall-analytics-service / trend" }
      ]
    },
    services: {
      gateway: {
        name: "mall-gateway", label: "API 网关", role: "入口", owner: "chen", files: 18, loc: 1240, apis: 0, coverage: 64,
        desc: "所有外部请求的唯一入口，负责路由、验签与身份上下文注入。",
        deps: ["user", "product", "order", "finance", "logistics", "analytics"],
        findings: ["CORS 允许来源仍包含通配符", "登出黑名单 TTL 与 JWT 有效期一致"],
        internal: {
          web: [{ n: "JwtAuthFilter", t: "Filter" }, { n: "RouteConfig", t: "Config" }, { n: "CorsConfig", t: "Config" }],
          app: [{ n: "AuthService", t: "Service" }, { n: "RouteResolver", t: "Service" }],
          domain: [{ n: "TokenPolicy", t: "Policy" }, { n: "Blacklist", t: "Entity" }],
          infra: [{ n: "RedisTokenStore", t: "Adapter" }, { n: "UserClient", t: "Feign" }]
        }
      },
      user: {
        name: "mall-user-service", label: "用户服务", role: "支撑域", owner: "lin", files: 36, loc: 4180, apis: 11, coverage: 76,
        desc: "注册登录、资料、地址簿与后台用户管理；持有用户与地址两份数据。",
        deps: [],
        findings: ["地址快照通过内部接口提供给订单服务"],
        internal: {
          web: [{ n: "AuthController", t: "REST" }, { n: "UserController", t: "REST" }, { n: "AddressController", t: "REST" }],
          app: [{ n: "AuthAppService", t: "Service" }, { n: "UserAppService", t: "Service" }, { n: "AddressAppService", t: "Service" }],
          domain: [{ n: "User", t: "Aggregate" }, { n: "Address", t: "Entity" }, { n: "Credential", t: "VO" }],
          infra: [{ n: "UserRepository", t: "JPA" }, { n: "AddressRepository", t: "JPA" }, { n: "PasswordHasher", t: "Adapter" }]
        }
      },
      product: {
        name: "mall-product-service", label: "商品服务", role: "核心域", owner: "lin", files: 44, loc: 5260, apis: 16, coverage: 71,
        desc: "分类、商品、SKU 与管理端维护；为订单与前台提供商品快照。",
        deps: [],
        findings: ["搜索索引与数据库双写，缺少补偿任务"],
        internal: {
          web: [{ n: "ProductController", t: "REST" }, { n: "CategoryController", t: "REST" }, { n: "AdminProductController", t: "REST" }],
          app: [{ n: "ProductQueryService", t: "Service" }, { n: "ProductAdminService", t: "Service" }],
          domain: [{ n: "Product", t: "Aggregate" }, { n: "Sku", t: "Entity" }, { n: "Category", t: "Entity" }],
          infra: [{ n: "ProductRepository", t: "JPA" }, { n: "SearchIndexClient", t: "Adapter" }]
        }
      },
      order: {
        name: "mall-order-service", label: "订单服务", role: "核心域", owner: "chen", files: 42, loc: 6120, apis: 14, coverage: 68,
        desc: "下单编排、订单状态机、取消与发货入口；跨服务调用的汇聚点。",
        deps: ["product", "finance", "logistics", "user"],
        findings: ["状态机外存在 3 处直接更新 status 字段", "库存扣减逻辑内嵌在应用服务"],
        internal: {
          web: [{ n: "OrderController", t: "REST" }, { n: "CartController", t: "REST" }, { n: "OrderAdminController", t: "REST" }],
          app: [{ n: "OrderAppService", t: "Service" }, { n: "CartAppService", t: "Service" }, { n: "OrderQueryService", t: "Service" }],
          domain: [{ n: "Order", t: "Aggregate" }, { n: "OrderItem", t: "Entity" }, { n: "OrderStateMachine", t: "Domain" }, { n: "PriceCalculator", t: "Domain" }],
          infra: [{ n: "OrderRepository", t: "JPA" }, { n: "ProductClient", t: "Feign" }, { n: "InventoryClient", t: "Feign" }, { n: "OrderEventPublisher", t: "MQ" }]
        }
      },
      finance: {
        name: "mall-finance-service", label: "支付服务", role: "核心域", owner: "chen", files: 38, loc: 4890, apis: 12, coverage: 73,
        desc: "支付单、模拟支付回调、钱包流水、退款与财务概览。",
        deps: ["order"],
        findings: ["支付完成事件由回调线程直接发出，未走 outbox"],
        internal: {
          web: [{ n: "PaymentController", t: "REST" }, { n: "WalletController", t: "REST" }, { n: "AdminFinanceController", t: "REST" }],
          app: [{ n: "PaymentAppService", t: "Service" }, { n: "WalletAppService", t: "Service" }, { n: "ReconcileService", t: "Service" }],
          domain: [{ n: "Payment", t: "Aggregate" }, { n: "Wallet", t: "Aggregate" }, { n: "Transaction", t: "Entity" }, { n: "Refund", t: "Entity" }],
          infra: [{ n: "PaymentRepository", t: "JPA" }, { n: "WalletRepository", t: "JPA" }, { n: "GatewayClient", t: "Adapter" }]
        }
      },
      logistics: {
        name: "mall-logistics-service", label: "物流服务", role: "支撑域", owner: "su", files: 40, loc: 4520, apis: 13, coverage: 65,
        desc: "仓库、库存锁定/扣减、发货单与物流轨迹。",
        deps: ["order"],
        findings: ["库存锁定与订单事务跨服务，缺少补偿记录"],
        internal: {
          web: [{ n: "InventoryController", t: "REST" }, { n: "ShipmentController", t: "REST" }, { n: "WarehouseController", t: "REST" }],
          app: [{ n: "InventoryAppService", t: "Service" }, { n: "ShipmentAppService", t: "Service" }],
          domain: [{ n: "Inventory", t: "Aggregate" }, { n: "StockLock", t: "Entity" }, { n: "Shipment", t: "Aggregate" }, { n: "Warehouse", t: "Entity" }],
          infra: [{ n: "InventoryRepository", t: "JPA" }, { n: "ShipmentRepository", t: "JPA" }, { n: "LogisticsEventPublisher", t: "MQ" }]
        }
      },
      analytics: {
        name: "mall-analytics-service", label: "分析服务", role: "通用域", owner: "gu", files: 28, loc: 2740, apis: 6, coverage: 58,
        desc: "消费 Kafka 业务事件，产出 GMV、趋势、品类与漏斗指标。",
        deps: [],
        findings: ["消费者直接映射业务表字段，无防腐层"],
        internal: {
          web: [{ n: "AnalyticsController", t: "REST" }],
          app: [{ n: "MetricQueryService", t: "Service" }, { n: "GmvCalculator", t: "Service" }],
          domain: [{ n: "Metric", t: "Entity" }, { n: "Dimension", t: "VO" }, { n: "EventEnvelope", t: "VO" }],
          infra: [{ n: "KafkaConsumer", t: "MQ" }, { n: "MetricRepository", t: "JPA" }]
        }
      }
    },
    modules: {
      rows: [
        { name: "mall-gateway", unit: "后端", type: "网关", files: 18, loc: 1240, deps: 6, coverage: 64, risk: "低", desc: "路由 / 验签 / 身份注入" },
        { name: "mall-user-service", unit: "后端", type: "服务", files: 36, loc: 4180, deps: 1, coverage: 76, risk: "低", desc: "账号 / 资料 / 地址" },
        { name: "mall-product-service", unit: "后端", type: "服务", files: 44, loc: 5260, deps: 0, coverage: 71, risk: "中", desc: "分类 / 商品 / SKU" },
        { name: "mall-order-service", unit: "后端", type: "服务", files: 42, loc: 6120, deps: 4, coverage: 68, risk: "高", desc: "下单 / 状态机 / 取消" },
        { name: "mall-finance-service", unit: "后端", type: "服务", files: 38, loc: 4890, deps: 1, coverage: 73, risk: "中", desc: "支付 / 钱包 / 对账" },
        { name: "mall-logistics-service", unit: "后端", type: "服务", files: 40, loc: 4520, deps: 1, coverage: 65, risk: "中", desc: "库存 / 发货 / 轨迹" },
        { name: "mall-analytics-service", unit: "后端", type: "服务", files: 28, loc: 2740, deps: 0, coverage: 58, risk: "低", desc: "事件 / 指标 / 漏斗" },
        { name: "mall-common", unit: "后端", type: "公共库", files: 31, loc: 3260, deps: 0, coverage: 81, risk: "低", desc: "core / web / mq" },
        { name: "apps/shop", unit: "前端", type: "React", files: 32, loc: 5840, deps: 3, coverage: 62, risk: "低", desc: "商城前台" },
        { name: "apps/admin", unit: "前端", type: "React", files: 46, loc: 8120, deps: 4, coverage: 58, risk: "中", desc: "运营管理后台" },
        { name: "apps/miniapp", unit: "小程序", type: "Taro", files: 18, loc: 2940, deps: 2, coverage: 44, risk: "低", desc: "微信小程序" },
        { name: "apps/app", unit: "前端", type: "Expo", files: 21, loc: 3180, deps: 2, coverage: 51, risk: "低", desc: "React Native" }
      ]
    },
    endpoints: [
      { m: "POST", path: "/api/auth/login", svc: "user", auth: "公开", state: "稳定", p95: "26ms", contract: "v1.2" },
      { m: "POST", path: "/api/auth/register", svc: "user", auth: "公开", state: "稳定", p95: "31ms", contract: "v1.2" },
      { m: "GET", path: "/api/users/me/addresses", svc: "user", auth: "登录", state: "稳定", p95: "12ms", contract: "v1.1" },
      { m: "GET", path: "/api/products", svc: "product", auth: "公开", state: "稳定", p95: "38ms", contract: "v1.4" },
      { m: "GET", path: "/api/products/{id}", svc: "product", auth: "公开", state: "变更", p95: "24ms", contract: "v1.5" },
      { m: "GET", path: "/api/admin/products", svc: "product", auth: "ADMIN", state: "稳定", p95: "46ms", contract: "v1.3" },
      { m: "POST", path: "/api/orders", svc: "order", auth: "登录", state: "稳定", p95: "112ms", contract: "v2.0" },
      { m: "GET", path: "/api/orders/{id}", svc: "order", auth: "登录", state: "稳定", p95: "22ms", contract: "v2.0" },
      { m: "POST", path: "/api/orders/{id}/cancel", svc: "order", auth: "登录", state: "稳定", p95: "68ms", contract: "v1.6" },
      { m: "POST", path: "/api/orders/{id}/timeout", svc: "order", auth: "内部", state: "新增", p95: "54ms", contract: "未登记" },
      { m: "POST", path: "/api/payments", svc: "finance", auth: "登录", state: "稳定", p95: "88ms", contract: "v1.3" },
      { m: "POST", path: "/api/payments/callback", svc: "finance", auth: "签名", state: "变更", p95: "36ms", contract: "v1.4" },
      { m: "GET", path: "/api/logistics/{orderNo}", svc: "logistics", auth: "登录", state: "稳定", p95: "19ms", contract: "v1.2" },
      { m: "GET", path: "/api/analytics/gmv", svc: "analytics", auth: "ADMIN", state: "稳定", p95: "142ms", contract: "v1.1" }
    ],
    conventions: {
      default: "java",
      languages: [
        { id: "java", label: "Java", sub: "7 个服务", score: 74, rules: 21 },
        { id: "react", label: "React", sub: "4 个前端", score: 81, rules: 17 }
      ],
      sets: {
        java: {
          score: 74,
          pass: 15,
          warn: 4,
          fail: 2,
          note: "Spring 分层、事务边界与 JPA 出参是主要扣分项。",
          rules: [
            { status: "pass", title: "分层依赖方向", category: "架构", detail: "web → application → domain → infrastructure，未发现反向引用。", evidence: "7 个服务 · 0 处", advice: "保持现有依赖规则，可在 CI 中加入 ArchUnit 门禁。" },
            { status: "warn", title: "按领域分包", category: "结构", detail: "4/7 服务已按领域分包，order / finance / analytics 仍按技术层组织。", evidence: "mall-order-service/.../controller/OrderController.java", advice: "先拆分 order：把 cart、checkout 各自收敛为领域包，再迁移。" },
            { status: "pass", title: "统一异常与错误码", category: "约定", detail: "业务异常继承 common-web 的 BizException，错误码集中登记。", evidence: "mall-common-web · 42 个错误码", advice: "无需处理。" },
            { status: "fail", title: "事务边界", category: "数据", detail: "2 个控制器直接开启事务，事务范围包含远程调用。", evidence: "OrderAdminController.java:74 · PaymentController.java:112", advice: "把 @Transactional 收敛到应用服务；远程调用移出事务。" },
            { status: "fail", title: "实体不出接口", category: "契约", detail: "3 处 JPA 实体直接作为响应体，字段变更会直接破坏前端契约。", evidence: "ProductController.java:58 · OrderController.java:96 · UserController.java:44", advice: "新增 DTO 映射层；先在 product 与 user 两个服务试点。" },
            { status: "warn", title: "Feign 超时与降级", category: "稳定性", detail: "超时统一为 2s，但库存与支付客户端未配置降级。", evidence: "InventoryClient.java:18 · PaymentGatewayClient.java:22", advice: "为两侧调用增加 fallback 与熔断指标。" },
            { status: "warn", title: "日志脱敏", category: "合规", detail: "1 处登录日志打印明文手机号。", evidence: "AuthAppService.java:67", advice: "接入 common-web 的日志脱敏注解。" },
            { status: "pass", title: "接口版本与契约", category: "契约", detail: "81/84 个端点已登记到 docs/01-接口契约.md。", evidence: "3 个端点缺失", advice: "补齐 /api/orders/{id}/timeout 等 3 个端点。" }
          ]
        },
        react: {
          score: 81,
          pass: 12,
          warn: 3,
          fail: 2,
          note: "组件共置与请求层表现良好；Hooks 依赖与可访问性需要补课。",
          rules: [
            { status: "pass", title: "组件与样式共置", category: "结构", detail: "页面级组件与样式、测试同目录，跨页复用进入 packages/shared。", evidence: "apps/shop/src/pages · 46 个页面", advice: "无需处理。" },
            { status: "warn", title: "状态边界", category: "数据流", detail: "3 处跨页状态被放进全局 store，实际只有单页使用。", evidence: "apps/admin/src/stores/cart.ts:12", advice: "把单页状态收回页面级，全局只保留会话与权限。" },
            { status: "pass", title: "路由懒加载", category: "性能", detail: "46 个页面全部通过 React.lazy 拆分，首屏包体 412 KB。", evidence: "apps/shop/src/router.tsx", advice: "维持现状，关注 admin 的图表依赖。" },
            { status: "pass", title: "请求层统一", category: "契约", detail: "统一 request 封装，错误码与登录态处理集中在 shared/api。", evidence: "packages/shared/src/api", advice: "无需处理。" },
            { status: "fail", title: "Hooks 依赖完整", category: "正确性", detail: "2 处 useEffect 缺少依赖，存在陈旧闭包。", evidence: "apps/admin/src/pages/Orders.tsx:88 · apps/shop/src/pages/Home.tsx:54", advice: "补齐依赖或改用事件驱动；开启 eslint-plugin-react-hooks。" },
            { status: "warn", title: "可访问性", category: "体验", detail: "12 个图标按钮缺少 aria-label，键盘焦点不可见。", evidence: "apps/admin/src/components/Toolbar.tsx", advice: "为图标按钮补 aria-label，统一 focus-visible 样式。" },
            { status: "pass", title: "设计令牌", category: "样式", detail: "颜色、间距、圆角均来自 shared/tokens.css。", evidence: "packages/shared/src/styles/tokens.css", advice: "无需处理。" }
          ]
        }
      }
    },
    wiki: {
      categories: ["全部", "领域", "流程", "决策"],
      articles: [
        {
          id: "order-lifecycle",
          cat: "领域",
          title: "订单域 · 从下单到履约的生命周期",
          excerpt: "订单状态机、库存锁定与支付回调如何共同决定一单的终态。",
          read: "8 分钟",
          refs: 23,
          updated: "今天 09:12",
          sections: [
            { h: "一单从哪里开始", ps: ["下单入口在 mall-order-service 的 OrderController，创建订单前会依次完成商品快照、价格计算与库存锁定。商品与库存都通过 Feign 同步调用，因此下单链路的可用性取决于两个下游服务。", "订单落库后写入 order.created 事件，分析服务与物流服务分别消费。订单本身不等待事件处理完成，返回给前端的响应只代表订单已创建。"] },
            { h: "状态机", ps: ["订单状态由 OrderStateMachine 统一推进，合法迁移共 7 条。支付成功、发货、签收分别由支付服务、物流服务与定时任务触发。"], ul: ["CREATED → PAID：支付回调成功", "CREATED → CLOSED：30 分钟未支付", "PAID → SHIPPED：物流服务创建发货单", "SHIPPED → COMPLETED：签收事件", "PAID → REFUNDING：售后退款"], code: { lang: "java", lines: ["public Order transit(Order order, OrderEvent event) {", "  var next = machine.next(order.state(), event);", "  order.changeState(next);", "  events.publish(new OrderStateChanged(order.id(), next));", "  return order;", "}"] } },
            { h: "边界与已知渗漏", ps: ["支付回调目前会直接改写订单的 pay_status 字段，绕过状态机；这是一次典型的跨域写入，已经列入架构守护的漂移清单。"], callout: "订单是状态的唯一所有者。支付服务可以声明「已支付」，但不应该直接改订单表。" },
            { h: "代码入口", ps: [], ul: ["mall-order-service · OrderAppService#create", "mall-order-service · OrderStateMachine", "mall-finance-service · PaymentCallbackController", "mall-logistics-service · InventoryAppService#lock"] }
          ]
        },
        {
          id: "payment-idempotency",
          cat: "流程",
          title: "支付回调与幂等设计",
          excerpt: "为什么回调必须幂等，以及当前实现还差哪一步。",
          read: "5 分钟",
          refs: 14,
          updated: "11 月 22 日",
          sections: [
            { h: "回调链路的三个动作", ps: ["第三方支付回调进入 /api/payments/callback，验签后更新支付单、写钱包流水、向订单服务发事件。三步必须在同一幂等键下执行。"] },
            { h: "幂等键", ps: ["当前以支付单号作为幂等键，但事件消费端没有保存已处理标记，重复投递会导致订单状态被重复推进。"], code: { lang: "sql", lines: ["CREATE TABLE payment_callback_log (", "  callback_id VARCHAR(64) PRIMARY KEY,", "  payment_id  VARCHAR(64) NOT NULL,", "  processed_at DATETIME NOT NULL", ");"] } },
            { h: "对账日结", ps: ["每日 02:00 由 ReconcileService 拉取渠道账单，与支付单逐笔比对，差异进入差错池。目前差错池只有人工处理入口。"] }
          ]
        },
        {
          id: "inventory-lock",
          cat: "领域",
          title: "库存锁定与释放策略",
          excerpt: "锁定发生在下单时，释放依赖超时任务与支付失败回调。",
          read: "4 分钟",
          refs: 9,
          updated: "11 月 19 日",
          sections: [
            { h: "锁定时机", ps: ["库存锁定由订单服务在下单事务内调用物流服务的内部接口完成。锁定记录写入 stock_lock 表，带订单号与过期时间。"] },
            { h: "释放补偿", ps: ["支付失败与订单超时都会触发释放。超时任务每 5 分钟扫描一次过期锁定，失败重试 3 次后进入人工队列。"] },
            { h: "超卖防护", ps: ["扣减使用乐观锁版本号，热点 SKU 在秒杀场景下会出现大量重试。分析服务已记录该风险，但尚未进入本次迭代。"] }
          ]
        },
        {
          id: "gateway-auth",
          cat: "决策",
          title: "网关鉴权与用户上下文透传",
          excerpt: "JWT 验签、身份头注入与登出黑名单的完整链路。",
          read: "6 分钟",
          refs: 18,
          updated: "11 月 15 日",
          sections: [
            { h: "验签", ps: ["所有外部请求在 mall-gateway 的 JwtAuthFilter 中校验 HS256 签名，通过后注入 X-User-Id 与 X-User-Roles 请求头，下游服务不再重复验签。"] },
            { h: "上下文", ps: ["下游通过 common-web 的 UserContext 读取身份，避免业务代码直接依赖 Servlet API。"], ul: ["网关是唯一验签点", "内部接口不经过网关，使用服务间白名单", "登出 token 进入 Redis 黑名单"] },
            { h: "已知问题", ps: ["CORS 配置仍允许通配符来源，生产环境应收敛到具体域名。该问题在安全守护插件中归为中等风险。"] }
          ]
        }
      ]
    },
    workflow: {
      installed: true,
      name: "Comet",
      version: "0.4.2",
      location: "docs/comet/",
      detectedAt: "今天 14:32 · 随快照识别",
      stats: { specs: 8, verified: 5, active: 2, draft: 1 },
      specs: [
        { name: "platform-foundation", title: "基础平台与公共模块", stage: "已验收", progress: 100, owner: "chen", updated: "11 月 02 日", req: null },
        { name: "identity-access", title: "身份与访问", stage: "已验收", progress: 100, owner: "chen", updated: "11 月 08 日", req: "REQ-2404" },
        { name: "product-catalog", title: "商品目录与搜索", stage: "实施中", progress: 72, owner: "lin", updated: "今天 10:02", req: "REQ-2407" },
        { name: "order-checkout", title: "下单与结算", stage: "实施中", progress: 64, owner: "chen", updated: "今天 11:20", req: "REQ-2411" },
        { name: "payment-finance", title: "支付与财务", stage: "已验收", progress: 100, owner: "chen", updated: "11 月 15 日", req: "REQ-2409" },
        { name: "logistics-warehouse", title: "库存与仓配", stage: "草稿", progress: 22, owner: "lin", updated: "11 月 19 日", req: null },
        { name: "analytics-insights", title: "指标与洞察", stage: "已验收", progress: 100, owner: "gu", updated: "11 月 12 日", req: "REQ-2412" },
        { name: "client-experiences", title: "多端体验", stage: "已验收", progress: 100, owner: "tang", updated: "11 月 18 日", req: null }
      ],
      artifacts: [
        "docs/comet/comet-state.yaml",
        "docs/comet/specs/order-checkout/spec.md",
        "docs/comet/specs/order-checkout/plan.md",
        "docs/comet/specs/order-checkout/tasks.md",
        "docs/comet/specs/payment-finance/brief.md",
        "docs/comet/archive/2026-10-21-cloud-mall-demo/verification.md"
      ]
    },
    capabilities: [
      { plugin: "arch-guard", state: "on", note: "全景画像 + 服务下钻" },
      { plugin: "wiki", state: "on", note: "4 篇业务条目" },
      { plugin: "api-contract", state: "on", note: "84 个端点已登记" },
      { plugin: "lang-java", state: "on", note: "21 条规范 · 74 分" },
      { plugin: "lang-react", state: "on", note: "17 条规范 · 81 分" },
      { plugin: "comet", state: "on", note: "8 份 SDD 产物" },
      { plugin: "gitnexus", state: "missing", note: "下钻到方法级调用链需要它" },
      { plugin: "security", state: "missing", note: "认证 / 注入 / 敏感信息未审计" },
      { plugin: "observe", state: "missing", note: "仅 4/7 服务有追踪" }
    ]
  };

  DATA.workspaces.turtle = {
    systemId: "turtle",
    snapshot: {
      id: "#06",
      at: "今天 08:14",
      commit: "—",
      files: 11,
      duration: "26s",
      model: "deepseek-flash",
      previous: "#05"
    },
    snapshots: [
      { id: "#06", at: "今天 08:14", file: "2026-11-25T00-14.json", commit: "—", files: 11, duration: "26s", model: "deepseek-flash", health: 71, endpoints: 6, modules: 6, risks: 0, coverage: 48 },
      { id: "#05", at: "11 月 22 日 17:30", file: "2026-11-22T09-30.json", commit: "—", files: 11, duration: "24s", model: "deepseek-flash", health: 68, endpoints: 5, modules: 6, risks: 0, coverage: 45 },
      { id: "#04", at: "11 月 20 日 09:05", file: "2026-11-20T01-05.json", commit: "—", files: 10, duration: "23s", model: "deepseek-flash", health: 66, endpoints: 5, modules: 5, risks: 1, coverage: 41 }
    ],
    profile: {
      kind: "单体 + 小程序",
      confidence: 94,
      summary:
        "一个零依赖 Node 服务、一个原生管理台与一个微信小程序。统计口径与上报去重是系统的核心业务规则，目前集中在 server/index.js，尚未拆分为独立模块。",
      signals: ["package.json × 2", "node:http", "node:sqlite", "miniapp/app.json", "tests × 4"],
      units: [
        { id: "backend", label: "Node 服务", count: 1, tech: "Node 22 · node:sqlite", board: "单体分层 / Node 规范", metrics: [["模块", "5"], ["端点", "6"], ["平均复杂度", "低"]] },
        { id: "frontend", label: "管理台", count: 1, tech: "原生 ES Modules", board: "页面结构 / 可访问性", metrics: [["页面", "4"], ["组件", "9"], ["包体", "84 KB"]] },
        { id: "mini", label: "小程序", count: 1, tech: "微信原生", board: "分包 / 页面 / 小程序规范", metrics: [["页面", "6"], ["组件", "11"], ["包体", "620 KB"]] }
      ]
    },
    map: {
      clients: [
        { id: "mini", name: "微信小程序", tech: "原生", files: 14 },
        { id: "admin", name: "管理台", tech: "ES Modules", files: 9 }
      ],
      gateway: { id: "api", name: "node:http API", tech: "Node 22 · 零依赖", files: 5, desc: "单进程 API，内置静态资源、限流与 SQLite 访问。" },
      services: [
        { id: "report", name: "上报处理", tech: "server/report.js", role: "核心", files: 6, apis: 3, coverage: 42 },
        { id: "stats", name: "聚合统计", tech: "server/stats.js", role: "支撑", files: 4, apis: 2, coverage: 51 }
      ],
      data: [{ id: "sqlite", name: "SQLite", tech: "node:sqlite · 1 个文件" }],
      stats: { clients: 2, gateway: 1, services: 2, data: 1, deps: 7, contracts: 6 }
    },
    health: {
      score: 71,
      verdict: "够用且克制，但业务规则开始堆积",
      dims: [
        { name: "边界清晰度", score: 78, note: "单体分层简单，无跨层引用" },
        { name: "依赖一致性", score: 74, note: "0 个第三方运行时依赖" },
        { name: "可观测性", score: 42, note: "只有结构化日志，无指标" },
        { name: "文档覆盖", score: 58, note: "统计口径散落在注释里" }
      ]
    },
    ddd: {
      level: "不适用（单体）",
      score: null,
      contexts: 0,
      aggregates: 3,
      events: 0,
      issues: [
        { title: "业务规则集中在入口文件", detail: "统计口径与去重逻辑写在 server/index.js，测试难以覆盖。" },
        { title: "缺少明确的限界上下文", detail: "对当前规模不是问题；若继续增长，建议先拆 report / stats。" }
      ]
    },
    guards: [
      { status: "pass", title: "运行时依赖", detail: "只使用 node:http 与 node:sqlite，无第三方依赖", evidence: "0 个" },
      { status: "pass", title: "SQL 参数化", detail: "全部查询使用命名参数，无字符串拼接", evidence: "100%" },
      { status: "warn", title: "输入校验", detail: "上报接口只校验了坐标范围，缺少频率限制", evidence: "server/report.js:46" },
      { status: "fail", title: "错误处理", detail: "未捕获异常会直接结束进程，缺少统一错误边界", evidence: "server/index.js:112" }
    ],
    drift: {
      from: "#05",
      at: "11 月 22 日",
      items: [
        { kind: "add", text: "新增 1 个端点", detail: "/api/stats/hotspots" },
        { kind: "remove", text: "移除 1 个未使用依赖", detail: "node-fetch（已由内置 fetch 替代）" },
        { kind: "add", text: "新增 2 条业务规则", detail: "上报去重窗口 / 热区阈值" }
      ]
    },
    services: {
      api: {
        name: "server/index.js", label: "HTTP API", role: "入口", owner: "lin", files: 5, loc: 860, apis: 6, coverage: 39,
        desc: "单进程 HTTP 服务：路由、静态资源、限流与错误处理。",
        deps: ["report", "stats"],
        findings: ["错误边界缺失", "限流按 IP 写死在内存"],
        internal: {
          web: [{ n: "router.js", t: "Router" }, { n: "static.js", t: "Static" }],
          app: [{ n: "handlers/report.js", t: "Handler" }, { n: "handlers/stats.js", t: "Handler" }],
          domain: [{ n: "report.js", t: "Core" }, { n: "stats.js", t: "Core" }],
          infra: [{ n: "db.js", t: "SQLite" }, { n: "logger.js", t: "Log" }]
        }
      },
      report: {
        name: "server/report.js", label: "上报处理", role: "核心", owner: "lin", files: 6, loc: 480, apis: 3, coverage: 42,
        desc: "接收众包上报、去重、落库并触发聚合。",
        deps: ["stats"],
        findings: ["去重窗口依赖内存 Set，重启后丢失"],
        internal: {
          web: [{ n: "POST /api/reports", t: "REST" }],
          app: [{ n: "validateReport", t: "Rule" }, { n: "dedupe", t: "Rule" }, { n: "enqueueAggregate", t: "Job" }],
          domain: [{ n: "Report", t: "Entity" }, { n: "Segment", t: "VO" }],
          infra: [{ n: "insertReport", t: "SQL" }, { n: "memorySet", t: "Cache" }]
        }
      },
      stats: {
        name: "server/stats.js", label: "聚合统计", role: "支撑", owner: "lin", files: 4, loc: 390, apis: 2, coverage: 51,
        desc: "按路段与时间窗聚合上报，输出热区与慢速占比。",
        deps: [],
        findings: ["统计口径只写在注释里，没有文档"],
        internal: {
          web: [{ n: "GET /api/stats", t: "REST" }],
          app: [{ n: "aggregate", t: "Service" }, { n: "hotspots", t: "Service" }],
          domain: [{ n: "SegmentStat", t: "Entity" }, { n: "TimeWindow", t: "VO" }],
          infra: [{ n: "groupBySql", t: "SQL" }]
        }
      }
    },
    modules: {
      rows: [
        { name: "server/index.js", unit: "后端", type: "入口", files: 5, loc: 860, deps: 2, coverage: 39, risk: "中", desc: "HTTP / 限流 / 错误边界" },
        { name: "server/report.js", unit: "后端", type: "核心", files: 6, loc: 480, deps: 1, coverage: 42, risk: "高", desc: "上报 / 去重 / 落库" },
        { name: "server/stats.js", unit: "后端", type: "核心", files: 4, loc: 390, deps: 0, coverage: 51, risk: "中", desc: "聚合 / 热区" },
        { name: "public", unit: "管理台", type: "原生", files: 9, loc: 1120, deps: 0, coverage: 18, risk: "低", desc: "看板 / 列表" },
        { name: "miniapp", unit: "小程序", type: "原生", files: 14, loc: 1640, deps: 1, coverage: 12, risk: "低", desc: "上报 / 地图" },
        { name: "tests", unit: "后端", type: "测试", files: 4, loc: 520, deps: 0, coverage: 0, risk: "低", desc: "node:test" }
      ]
    },
    endpoints: [
      { m: "POST", path: "/api/reports", svc: "report", auth: "微信", state: "稳定", p95: "34ms", contract: "—" },
      { m: "GET", path: "/api/reports/mine", svc: "report", auth: "微信", state: "稳定", p95: "18ms", contract: "—" },
      { m: "GET", path: "/api/stats", svc: "stats", auth: "公开", state: "变更", p95: "62ms", contract: "—" },
      { m: "GET", path: "/api/stats/hotspots", svc: "stats", auth: "公开", state: "新增", p95: "85ms", contract: "—" },
      { m: "GET", path: "/api/health", svc: "api", auth: "公开", state: "稳定", p95: "3ms", contract: "—" },
      { m: "POST", path: "/api/seed", svc: "api", auth: "本机", state: "稳定", p95: "210ms", contract: "—" }
    ],
    conventions: {
      default: "node",
      languages: [{ id: "node", label: "Node", sub: "1 个服务", score: 68, rules: 14 }],
      sets: {
        node: {
          score: 68,
          pass: 9,
          warn: 3,
          fail: 2,
          note: "零依赖与 SQL 参数化是亮点；错误边界和测试覆盖需要补。",
          rules: [
            { status: "pass", title: "零运行时依赖", category: "架构", detail: "全部能力由 Node 内置模块提供，升级路径可控。", evidence: "package.json · dependencies = {}", advice: "维持；新增能力优先使用内置模块。" },
            { status: "pass", title: "ESM 模块", category: "结构", detail: "统一使用 import / export，无 CommonJS 混用。", evidence: "server/*.js", advice: "无需处理。" },
            { status: "pass", title: "SQL 参数化", category: "安全", detail: "所有 SQLite 查询使用命名参数。", evidence: "server/db.js · 18 处", advice: "无需处理。" },
            { status: "warn", title: "输入校验", category: "健壮性", detail: "上报频率与坐标精度只做了部分校验。", evidence: "server/report.js:46", advice: "增加按设备与 IP 的频率限制，校验字段长度。" },
            { status: "fail", title: "统一错误边界", category: "稳定性", detail: "未捕获异步异常会结束进程。", evidence: "server/index.js:112", advice: "在请求入口包 try/catch，并注册 process 级兜底。" },
            { status: "fail", title: "测试覆盖核心规则", category: "质量", detail: "去重与统计口径没有单元测试。", evidence: "tests/ · 4 个文件", advice: "先覆盖 report.dedupe 与 stats.aggregate 两个纯函数。" }
          ]
        }
      }
    },
    wiki: {
      categories: ["全部", "领域", "流程"],
      articles: [
        {
          id: "slow-report",
          cat: "领域",
          title: "慢速占道 · 统计口径与聚合",
          excerpt: "什么叫一次有效上报，热区如何计算，为什么只做聚合。",
          read: "4 分钟",
          refs: 7,
          updated: "今天 08:14",
          sections: [
            { h: "有效上报", ps: ["一次上报包含坐标、路段、速度与时间戳。速度低于 15km/h 且停留超过 90 秒才计为一次慢速事件，同一设备 10 分钟内重复上报会被去重。"] },
            { h: "聚合口径", ps: ["按路段与 30 分钟窗口聚合，输出上报数、慢速占比与热区等级。热区等级使用相对阈值，避免绝对数量受城市规模影响。"] },
            { h: "合规边界", ps: ["系统只保留聚合结果，不存储可回溯到个人的轨迹。原始上报在聚合完成后 24 小时删除。"] }
          ]
        },
        {
          id: "dedupe",
          cat: "流程",
          title: "众包上报的去重与防抖",
          excerpt: "内存 Set 的取舍，以及重启后会发生什么。",
          read: "3 分钟",
          refs: 4,
          updated: "11 月 22 日",
          sections: [
            { h: "当前实现", ps: ["去重使用进程内 Map，键为设备号 + 路段 + 10 分钟窗口。实现简单，但重启后窗口丢失，可能出现少量重复计数。"] },
            { h: "改进方向", ps: ["把窗口键落到 SQLite 的 dedupe 表，或接受重复计数并用聚合口径消化。以当前规模，第二种更划算。"] }
          ]
        }
      ]
    },
    workflow: {
      installed: false,
      name: "Comet",
      version: "0.4.2",
      location: "—",
      detectedAt: "今天 08:14",
      scan: { checked: ["docs/comet/", ".comet/", ".spec-kit/", "comet.config.*"], hits: [] },
      stats: { specs: 0, verified: 0, active: 0, draft: 0 },
      specs: [],
      artifacts: []
    },
    capabilities: [
      { plugin: "arch-guard", state: "on", note: "全景画像 + 模块下钻" },
      { plugin: "wiki", state: "on", note: "2 篇业务条目" },
      { plugin: "api-contract", state: "on", note: "6 个端点，手工登记" },
      { plugin: "lang-node", state: "on", note: "14 条规范 · 68 分" },
      { plugin: "comet", state: "missing", note: "没有工作流产物，需求进度靠手工" },
      { plugin: "gitnexus", state: "missing", note: "无法做方法级影响面" },
      { plugin: "security", state: "missing", note: "上报接口未做安全审计" },
      { plugin: "observe", state: "missing", note: "无指标与追踪" }
    ]
  };
})();
