USE arcvista;

INSERT INTO projects (id, slug, name, kind, owner_name, status, repo_url, stack) VALUES
  (1, 'cloudmall', 'CloudMall 云商城', '多项目组合', '陈默', 'ok', 'github.com/yonking305/cloud-mall', '["Java 8","Spring Boot 2.7","React 18","Kafka"]'),
  (2, 'turtle', '龟车雷达', '单体 + 小程序', '林岚', 'warn', NULL, '["Node 22","node:sqlite","微信小程序"]'),
  (3, 'scm', '供应链中台', '后端微服务', '苏晚', 'risk', NULL, '["Java 17","Spring Cloud","Oracle"]'),
  (4, 'cdp', '客户数据平台', '数据管道', '顾南', 'idle', NULL, '["Python 3.11","Flink","ClickHouse"]'),
  (5, 'marketing', '营销活动平台', '前后端组合', '唐宁', 'ok', NULL, '["React 19","Node 22","Redis"]'),
  (6, 'member', '会员中心', '后端服务', '周野', 'idle', NULL, '["Java 17","Spring Boot","MySQL"]');

INSERT INTO snapshots (id, project_id, version, commit_sha, file_path, health, endpoint_count, module_count, risk_count, coverage, created_at) VALUES
  (18, 1, '#18', '8f2c1de', '.arcvista/snapshots/2026-11-25T06-32.json', 82, 84, 31, 1, 86, '2026-11-25 14:32:00'),
  (17, 1, '#17', '1de6103', '.arcvista/snapshots/2026-11-24T01-12.json', 84, 81, 30, 1, 84, '2026-11-24 09:12:00'),
  (16, 1, '#16', '067fb0d', '.arcvista/snapshots/2026-11-23T10-40.json', 79, 78, 30, 2, 81, '2026-11-23 18:40:00'),
  (6, 2, '#06', NULL, '.arcvista/snapshots/2026-11-25T00-14.json', 71, 6, 6, 0, 48, '2026-11-25 08:14:00'),
  (5, 2, '#05', NULL, '.arcvista/snapshots/2026-11-22T09-30.json', 68, 5, 6, 0, 45, '2026-11-22 17:30:00'),
  (4, 2, '#04', NULL, '.arcvista/snapshots/2026-11-20T01-05.json', 66, 5, 5, 1, 41, '2026-11-20 09:05:00');

UPDATE projects SET latest_snapshot_id = 18 WHERE id = 1;
UPDATE projects SET latest_snapshot_id = 6 WHERE id = 2;

INSERT INTO requirements (id, project_id, title, stage, progress, owner_name, started_at, target_at, estimated_finish_at, blocked_reason, source, last_activity_at, updated_at) VALUES
  ('REQ-2411', 1, '订单超时关闭与库存回补', '开发', 65, '陈默', '2026-11-13 09:00:00', '2026-12-05 18:00:00', NULL, NULL, 'seed', '2026-11-25 11:20:00', '2026-11-25 11:20:00'),
  ('REQ-2409', 1, '支付对账日结与差错处理', '设计', 30, '陈默', '2026-11-01 09:00:00', '2026-11-30 18:00:00', NULL, NULL, 'seed', '2026-11-24 18:04:00', '2026-11-24 18:04:00'),
  ('REQ-2407', 1, '商品搜索同义词与纠错', '验收', 90, '林岚', '2026-11-10 09:00:00', '2026-11-28 18:00:00', NULL, NULL, 'seed', '2026-11-25 10:02:00', '2026-11-25 10:02:00'),
  ('REQ-2404', 1, '管理端权限细化到按钮', '上线', 100, '陈默', '2026-11-01 09:00:00', '2026-11-22 18:00:00', '2026-11-22 12:00:00', NULL, 'seed', '2026-11-22 12:00:00', '2026-11-22 12:00:00'),
  ('REQ-2413', 2, '众包事件去重与热区', '开发', 45, '林岚', '2026-11-01 09:00:00', '2026-11-20 18:00:00', NULL, NULL, 'seed', '2026-11-24 16:40:00', '2026-11-24 16:40:00'),
  ('REQ-2410', 2, '小程序地图热区下钻', '分析', 15, '林岚', '2026-11-01 09:00:00', '2026-12-01 18:00:00', NULL, NULL, 'seed', '2026-11-23 09:00:00', '2026-11-23 09:00:00'),
  ('REQ-2408', 3, '供应商准入与分级', '开发', 55, '苏晚', '2026-11-12 09:00:00', '2026-12-06 18:00:00', NULL, NULL, 'seed', '2026-11-25 09:14:00', '2026-11-25 09:14:00'),
  ('REQ-2406', 3, '多仓库存调拨可视化', '设计', 25, '苏晚', '2026-11-01 09:00:00', '2026-12-05 18:00:00', NULL, NULL, 'seed', '2026-11-20 10:00:00', '2026-11-20 10:00:00'),
  ('REQ-2402', 3, '对账中心规则引擎重构', '评审', 75, '苏晚', '2026-11-05 09:00:00', '2026-11-30 18:00:00', NULL, NULL, 'seed', '2026-11-25 08:50:00', '2026-11-25 08:50:00'),
  ('REQ-2412', 4, '标签计算链路降级方案', '上线', 100, '顾南', '2026-10-28 09:00:00', '2026-11-18 18:00:00', '2026-11-18 15:00:00', NULL, 'seed', '2026-11-18 15:00:00', '2026-11-18 15:00:00'),
  ('REQ-2405', 5, '双十一活动编排器', '开发', 40, '唐宁', '2026-11-19 09:00:00', '2026-12-08 18:00:00', NULL, NULL, 'seed', '2026-11-24 21:30:00', '2026-11-24 21:30:00'),
  ('REQ-2403', 6, '会员等级权益合并', '分析', 10, '周野', '2026-11-21 09:00:00', '2026-12-18 18:00:00', NULL, NULL, 'seed', '2026-11-21 11:00:00', '2026-11-21 11:00:00');

INSERT INTO plugin_catalog (id, name, version, category, description) VALUES
  ('arch-guard', '系统画像', '1.4.0', 'core', '系统画像、分层下钻、漂移检测'),
  ('api-contract', '接口清单', '1.1.0', 'core', '端点、鉴权与契约变更'),
  ('conventions', '规范', '1.0.0', 'core', '按语言提供规范与证据'),
  ('biz-wiki', '业务 Wiki', '1.2.1', 'core', '可追溯的业务知识条目'),
  ('workflow', '工作流', '0.4.2', 'workflow', '检测并映射 SDD 产物'),
  ('gitnexus', '代码图谱', '1.6.0', 'analysis', '方法级调用链与影响面'),
  ('security', '安全守护', '1.0.4', 'analysis', '认证、注入与敏感信息'),
  ('observe', '可观测性', '0.9.2', 'analysis', '日志、指标与追踪覆盖');

INSERT INTO project_plugins (project_id, plugin_id, version, state) VALUES
  (1, 'arch-guard', '1.4.0', 'enabled'),
  (1, 'api-contract', '1.1.0', 'enabled'),
  (1, 'conventions', '1.0.0', 'enabled'),
  (1, 'biz-wiki', '1.2.1', 'enabled'),
  (1, 'workflow', '0.4.2', 'enabled'),
  (1, 'gitnexus', NULL, 'missing'),
  (1, 'security', NULL, 'missing'),
  (1, 'observe', NULL, 'missing'),
  (2, 'arch-guard', '1.4.0', 'enabled'),
  (2, 'api-contract', '1.1.0', 'enabled'),
  (2, 'conventions', '1.0.0', 'enabled'),
  (2, 'biz-wiki', '1.2.1', 'enabled'),
  (2, 'workflow', NULL, 'missing'),
  (2, 'security', NULL, 'missing');
