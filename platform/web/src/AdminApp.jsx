import React, { useEffect, useMemo, useState } from 'react';
import {
  App as AntApp,
  Avatar,
  Badge,
  Breadcrumb,
  Button,
  Card,
  Col,
  Collapse,
  ConfigProvider,
  Descriptions,
  Divider,
  Dropdown,
  Empty,
  Form,
  Input,
  Layout,
  List,
  Menu,
  Progress,
  Row,
  Select,
  Space,
  Spin,
  Statistic,
  Table,
  Tabs,
  Tag,
  Typography,
  message,
} from 'antd';
import {
  ApiOutlined,
  AppstoreOutlined,
  ArrowRightOutlined,
  ClockCircleOutlined,
  DashboardOutlined,
  DeploymentUnitOutlined,
  LogoutOutlined,
  ReloadOutlined,
  SettingOutlined,
  TeamOutlined,
  WarningOutlined,
} from '@ant-design/icons';
import zhCN from 'antd/locale/zh_CN';
import { demoPlugins, demoProjects, demoRequirements, demoSnapshots } from './data.js';

const { Header, Sider, Content } = Layout;
const { Title, Text, Paragraph } = Typography;

const STATUS = {
  ok: { color: 'success', text: '正常' },
  warn: { color: 'warning', text: '需关注' },
  risk: { color: 'error', text: '有风险' },
  idle: { color: 'default', text: '待接入' },
};

const PROJECT_TYPE_LABELS = {
  mixed: '混合型',
  backend: '纯后端',
  frontend: '纯前端',
};

function projectTypeLabel(projectType, fallback) {
  return PROJECT_TYPE_LABELS[projectType] || fallback || '未设置';
}

function mapProject(item) {
  return {
    ...item,
    id: item.slug || item.id,
    owner: item.ownerName || item.owner || '未指定',
    latestVersion: item.latestVersion || null,
    lastSnapshotAt: item.lastSnapshotAt || null,
    requirementCount: item.requirementCount ?? 0,
    pluginCount: item.pluginCount ?? 0,
    enabledPluginCount: item.enabledPluginCount ?? 0,
    coverage: item.coverage ?? 0,
    risk: item.riskCount ?? item.risk ?? 0,
    stack: item.stack || [],
    projectType: item.projectType || null,
    tags: Array.isArray(item.tags) ? item.tags : [],
    enabledModules: Array.isArray(item.enabledModules) ? item.enabledModules : [],
    status: item.status || 'idle',
  };
}

async function request(path, options = {}) {
  const response = await fetch(path, { credentials: 'same-origin', ...options });
  if (response.status === 401) throw new Error('unauthorized');
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.message || data.error || `HTTP ${response.status}`);
  return data;
}

function projectStatus(project) {
  return STATUS[project.status] || STATUS.idle;
}

function syncLabel(project) {
  if (!project.latestVersion) return <Tag>待同步</Tag>;
  return <Tag color="green">已同步</Tag>;
}

function formatTime(value) {
  if (!value) return '—';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : date.toLocaleString('zh-CN', { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' });
}

function scheduleTag(item) {
  const labels = { on_track: ['正常', 'green'], at_risk: ['有风险', 'orange'], blocked: ['阻塞', 'red'], overdue: ['已延期', 'red'], done: ['已完成', 'green'], unknown: ['待设置', 'default'] };
  const [label, color] = labels[item.scheduleStatus] || labels.unknown;
  return <Tag color={color}>{label}</Tag>;
}

function days(value) {
  if (value === null || value === undefined) return '—';
  if (value < 0) return `超 ${Math.abs(value)} 天`;
  return `${value} 天`;
}

const DAY_MS = 24 * 60 * 60 * 1000;
const WORKFLOW_TYPES = {
  native: { label: 'Native', color: 'blue' },
  classic: { label: 'Classic', color: 'purple' },
  openspec: { label: 'OpenSpec', color: 'cyan' },
  custom: { label: '自定义', color: 'default' },
};
const DEMO_WORKFLOWS = ['native', 'native', 'classic', 'openspec'];

function workflowType(value) {
  return WORKFLOW_TYPES[value] || (value ? { label: value, color: 'default' } : { label: '未知', color: 'default' });
}

function WorkflowTag({ value }) {
  const meta = workflowType(value);
  return <Tag color={meta.color}>{meta.label}</Tag>;
}

function formatDate(value) {
  if (!value) return '—';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '—';
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${date.getFullYear()}-${month}-${day}`;
}

function deliveryTag(item) {
  if (item.status === 'archived') return <Tag color="green">已结项</Tag>;
  if (item.blockedReason) return <Tag color="red">阻塞</Tag>;
  const target = item.targetAt ? new Date(item.targetAt) : null;
  if (target && !Number.isNaN(target.getTime()) && target.getTime() < Date.now()) return <Tag color="red">超期</Tag>;
  return <Tag color="blue">进行中</Tag>;
}

function expectedFinish(item) {
  if (item.targetAt) return formatDate(item.targetAt);
  if (item.estimatedFinishAt) {
    return (
      <Space size={4} wrap>
        <Tag color="gold" className="wf-estimate-tag">预计</Tag>
        <span>{formatDate(item.estimatedFinishAt)}</span>
      </Space>
    );
  }
  return '—';
}

const SHANGHAI_MONTH = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Shanghai',
  year: 'numeric',
  month: '2-digit',
});

function shanghaiMonthKey(value) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  return SHANGHAI_MONTH.format(date);
}

function shiftMonthKey(key, offset) {
  const [year, month] = key.split('-').map(Number);
  return SHANGHAI_MONTH.format(new Date(Date.UTC(year, month - 1 + offset, 1)));
}

function isoDaysAgo(value, hour = 10) {
  const date = new Date(Date.now() - value * DAY_MS);
  date.setHours(hour, 0, 0, 0);
  return date.toISOString();
}

function buildDemoChanges() {
  const changes = [];
  let index = 0;
  Object.entries(demoRequirements).forEach(([projectSlug, items]) => {
    const project = demoProjects.find((item) => item.slug === projectSlug);
    items.forEach((item) => {
      const archived = item.progress >= 100;
      const startedAgo = archived ? 70 + (index % 4) * 12 : 8 + (index % 5) * 4;
      const cycleDays = archived ? 14 + (index % 4) * 6 : null;
      changes.push({
        key: item.id,
        requirementId: item.id,
        title: item.title,
        summary: null,
        workflow: DEMO_WORKFLOWS[index % DEMO_WORKFLOWS.length],
        status: archived ? 'archived' : 'active',
        phase: item.stage,
        owner: item.owner,
        progress: item.progress,
        startedAt: isoDaysAgo(startedAgo),
        targetAt: archived ? null : (index === 2 ? isoDaysAgo(3) : isoDaysAgo(-(10 + (index % 3) * 6))),
        estimatedFinishAt: archived ? null : isoDaysAgo(-(4 + (index % 4) * 3)),
        completedAt: archived ? isoDaysAgo(Math.max(0, startedAgo - cycleDays)) : null,
        lastActivityAt: isoDaysAgo(index % 5),
        blockedReason: !archived && index === 1 ? '等待支付渠道联调' : null,
        acceptance: { total: 6, passed: Math.round((item.progress / 100) * 6) },
        capabilities: ['workflow'],
        progressSource: 'demo',
        project: { slug: projectSlug, name: project?.name || projectSlug },
        cycleDays,
      });
      index += 1;
    });
  });
  return changes;
}

function buildFallbackMetrics(changes) {
  const list = Array.isArray(changes) ? changes : [];
  if (!list.length) return null;
  const now = new Date();
  const current = shanghaiMonthKey(now);
  if (!current) return null;
  const monthly = [];
  for (let offset = 5; offset >= 0; offset -= 1) {
    const month = shiftMonthKey(current, -offset);
    monthly.push({
      month,
      label: `${Number(month.slice(5, 7))} 月`,
      started: 0,
      completed: 0,
    });
  }
  const byMonth = Object.fromEntries(monthly.map((item) => [item.month, item]));
  list.forEach((item) => {
    const started = shanghaiMonthKey(item.startedAt);
    if (started && byMonth[started]) byMonth[started].started += 1;
    const completed = shanghaiMonthKey(item.completedAt);
    if (completed && byMonth[completed]) byMonth[completed].completed += 1;
  });
  const active = list.filter((item) => item.status === 'active');
  const archived = list.filter((item) => item.status === 'archived');
  const cycles = archived.map((item) => item.cycleDays).filter((value) => typeof value === 'number' && value >= 0);
  const avgCycleDays = cycles.length ? Math.round((cycles.reduce((sum, value) => sum + value, 0) / cycles.length) * 10) / 10 : null;
  const sorted = [...cycles].sort((left, right) => left - right);
  const medianCycleDays = sorted.length
    ? (sorted.length % 2 === 1 ? sorted[(sorted.length - 1) / 2] : (sorted[sorted.length / 2 - 1] + sorted[sorted.length / 2]) / 2)
    : null;
  const currentEntry = byMonth[current] || { started: 0, completed: 0 };
  const previousEntry = monthly[monthly.length - 2] || { started: 0, completed: 0 };
  const previousStarted = previousEntry.started;
  const previousCompleted = previousEntry.completed;
  const percent = (value, base) => (base === 0 ? null : Math.round(((value - base) / base) * 1000) / 10);
  return {
    generatedAt: new Date().toISOString(),
    months: monthly.length,
    summary: {
      activeChanges: active.length,
      activeProjects: new Set(active.map((item) => item.project?.slug).filter(Boolean)).size,
      startedThisMonth: currentEntry.started,
      completedThisMonth: currentEntry.completed,
      netThisMonth: currentEntry.started - currentEntry.completed,
      previousMonth: { started: previousStarted, completed: previousCompleted },
      delta: {
        started: currentEntry.started - previousStarted,
        completed: currentEntry.completed - previousCompleted,
        startedPercent: percent(currentEntry.started, previousStarted),
        completedPercent: percent(currentEntry.completed, previousCompleted),
      },
      avgCycleDays,
      medianCycleDays,
      onTimeRate: null,
      blocked: active.filter((item) => Boolean(item.blockedReason)).length,
      overdue: active.filter((item) => item.targetAt && new Date(item.targetAt).getTime() < now.getTime()).length,
    },
    monthly,
    byWorkflow: [],
    byProject: [],
    byOwner: [],
    recentCompleted: archived
      .filter((item) => item.completedAt)
      .sort((left, right) => new Date(right.completedAt) - new Date(left.completedAt))
      .slice(0, 10),
    activeChanges: [...active]
      .sort((left, right) => new Date(right.lastActivityAt || right.startedAt) - new Date(left.lastActivityAt || left.startedAt))
      .slice(0, 50),
  };
}

function DeltaHint({ percent, delta }) {
  if (percent === null || percent === undefined) {
    if (delta === null || delta === undefined) return <span className="wf-delta">较上月 —</span>;
    return <span className="wf-delta">较上月 {delta > 0 ? '+' : ''}{delta}</span>;
  }
  return <span className={`wf-delta${percent > 0 ? ' is-up' : percent < 0 ? ' is-down' : ''}`}>较上月 {percent > 0 ? '+' : ''}{percent}%</span>;
}

function MetricItem({ label, value, unit, hint, tone }) {
  return (
    <div className={`wf-kpi${tone ? ` is-${tone}` : ''}`}>
      <div className="wf-kpi-label">{label}</div>
      <div className="wf-kpi-value">{value}{unit ? <small>{unit}</small> : null}</div>
      <div className="wf-kpi-hint">{hint || '\u00a0'}</div>
    </div>
  );
}

function MetricStrip({ metrics }) {
  const summary = metrics?.summary || null;
  const metric = (key, unit) => (summary && summary[key] !== null && summary[key] !== undefined
    ? { value: summary[key], unit }
    : { value: '—', unit: '' });
  const net = summary?.netThisMonth;
  const netTone = net === null || net === undefined ? '' : net < 0 ? 'risk' : net > 0 ? 'accent' : '';
  const blocked = summary?.blocked;
  const overdue = summary?.overdue;
  const riskCount = (blocked || 0) + (overdue || 0);
  const riskValue = blocked === null || blocked === undefined || overdue === null || overdue === undefined
    ? '—'
    : `${blocked} / ${overdue}`;
  const started = metric('startedThisMonth', '个');
  const completed = metric('completedThisMonth', '个');
  const average = summary?.avgCycleDays !== null && summary?.avgCycleDays !== undefined
    ? { value: summary.avgCycleDays, unit: '天' }
    : { value: '—', unit: '' };
  return (
    <div className="wf-kpis">
      <MetricItem label="本月启动" value={started.value} unit={started.unit} hint={<DeltaHint percent={summary?.delta?.startedPercent} delta={summary?.delta?.started} />} />
      <MetricItem label="本月结项" value={completed.value} unit={completed.unit} hint={<DeltaHint percent={summary?.delta?.completedPercent} delta={summary?.delta?.completed} />} />
      <MetricItem
        label="本月净增"
        value={net === null || net === undefined ? '—' : `${net > 0 ? '+' : ''}${net}`}
        unit={net === null || net === undefined ? '' : '个'}
        hint="启动减去结项"
        tone={netTone}
      />
      <MetricItem
        label="平均周期"
        value={average.value}
        unit={average.unit}
        hint={summary?.medianCycleDays !== null && summary?.medianCycleDays !== undefined ? `中位 ${summary.medianCycleDays} 天` : '暂无结项样本'}
      />
      <MetricItem
        label="阻塞 / 超期"
        value={riskValue}
        hint={summary ? (riskCount ? '需要跟进' : '暂无阻塞或超期') : '暂无工作流数据'}
        tone={riskCount ? 'risk' : ''}
      />
    </div>
  );
}

function MonthlyChart({ monthly }) {
  const data = Array.isArray(monthly) ? monthly : [];
  if (!data.length) return <div className="wf-panel"><div className="wf-empty">暂无月度数据</div></div>;
  const max = Math.max(1, ...data.flatMap((item) => [Number(item.started) || 0, Number(item.completed) || 0]));
  return (
    <div className="wf-panel wf-chart">
      <div className="wf-panel-head">
        <div className="wf-panel-title">近 {data.length} 个月启动 / 结项</div>
        <div className="wf-chart-legend">
          <span><i className="wf-dot wf-dot-start" />启动</span>
          <span><i className="wf-dot wf-dot-done" />结项</span>
        </div>
      </div>
      <div className="wf-chart-grid">
        {data.map((item, index) => {
          const started = Number(item.started) || 0;
          const completed = Number(item.completed) || 0;
          const current = index === data.length - 1;
          return (
            <div className="wf-chart-col" key={item.month || item.label || index}>
              <div className="wf-chart-bars">
                <div
                  className={`wf-chart-bar wf-bar-start${started ? '' : ' is-zero'}`}
                  style={{ height: `${started ? Math.max(6, (started / max) * 100) : 2}%` }}
                  title={`启动 ${started}`}
                >
                  {started > 0 && <span>{started}</span>}
                </div>
                <div
                  className={`wf-chart-bar wf-bar-done${completed ? '' : ' is-zero'}`}
                  style={{ height: `${completed ? Math.max(6, (completed / max) * 100) : 2}%` }}
                  title={`结项 ${completed}`}
                >
                  {completed > 0 && <span>{completed}</span>}
                </div>
              </div>
              <div className={`wf-chart-label${current ? ' is-current' : ''}`}>{item.label || item.month}</div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

function RecentCompletions({ items }) {
  const list = (Array.isArray(items) ? items : []).slice(0, 5);
  return (
    <div className="wf-panel">
      <div className="wf-panel-head">
        <div className="wf-panel-title">最近结项</div>
        <Text type="secondary" className="wf-panel-note">最多 5 条</Text>
      </div>
      {list.length ? (
        <div className="wf-list">
          {list.map((item) => (
            <div className="wf-list-row" key={`${item.project?.slug || 'unknown'}-${item.key}`}>
              <div className="wf-list-main">
                <div className="wf-list-title" title={item.title}>{item.title}</div>
                <div className="wf-list-sub">{item.project?.name || item.project?.slug || '—'} · {item.owner || '未指定'}</div>
              </div>
              <div className="wf-list-date">{formatDate(item.completedAt)}</div>
            </div>
          ))}
        </div>
      ) : <div className="wf-empty">暂无结项记录</div>}
    </div>
  );
}

function RiskList({ items }) {
  const now = Date.now();
  const list = (Array.isArray(items) ? items : [])
    .filter((item) => item.status === 'active' && (item.blockedReason || (item.targetAt && new Date(item.targetAt).getTime() < now)))
    .slice(0, 5);
  if (!list.length) return null;
  return (
    <div className="wf-panel wf-risk-panel">
      <div className="wf-panel-head">
        <div className="wf-panel-title">风险需求</div>
        <Text type="secondary" className="wf-panel-note">阻塞与超期</Text>
      </div>
      <div className="wf-list">
        {list.map((item) => (
          <div className="wf-list-row" key={`${item.project?.slug || 'unknown'}-${item.key}`}>
            <div className="wf-list-main">
              <div className="wf-list-title" title={item.title}>{item.title}</div>
              <div className="wf-list-sub">{item.project?.name || item.project?.slug || '—'} · {item.owner || '未指定'}{item.blockedReason ? ` · ${item.blockedReason}` : ''}</div>
            </div>
            <div className="wf-list-tags">
              {item.blockedReason ? <Tag color="red">阻塞</Tag> : null}
              {item.targetAt && new Date(item.targetAt).getTime() < now ? <Tag color="orange">超期</Tag> : null}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

/* 业务流程（process）只读：快照 payload.process 的结构见 docs/superpowers/specs/2026-12-08-arcvista-process-design.md */
const PROCESS_STAGES = [
  { key: 'trigger', label: '触发' },
  { key: 'validate', label: '校验' },
  { key: 'process', label: '领域处理' },
  { key: 'persist', label: '数据变更' },
  { key: 'notify', label: '通知' },
  { key: 'respond', label: '响应' },
];
const PROCESS_STAGE_LABELS = Object.fromEntries(PROCESS_STAGES.map((stage) => [stage.key, stage.label]));

const PROCESS_NODE_TYPES = {
  start: { label: '起点', color: 'green', fill: '#effaf3', stroke: '#12b76a', text: '#066647' },
  step: { label: '步骤', color: 'default', fill: '#ffffff', stroke: '#cbd5e1', text: '#1f2937' },
  decision: { label: '判断', color: 'gold', fill: '#fff9ec', stroke: '#f59e0b', text: '#92400e' },
  end: { label: '结束', color: 'purple', fill: '#eef2ff', stroke: '#6366f1', text: '#3730a3' },
  subflow: { label: '子流程', color: 'cyan', fill: '#f7f3ff', stroke: '#8b5cf6', text: '#5b21b6', dashed: true },
};

const PROCESS_FLOW_STATUS = {
  idle: { label: '未生成', color: 'default' },
  queued: { label: '排队中', color: 'blue' },
  running: { label: '生成中', color: 'processing' },
  ready: { label: '已就绪', color: 'green' },
  failed: { label: '生成失败', color: 'red' },
  interrupted: { label: '已中断', color: 'orange' },
};

const PROCESS_REQUIREMENT_KINDS = {
  rule: { label: '规则', color: 'blue' },
  expectation: { label: '期望', color: 'cyan' },
  question: { label: '待确认', color: 'orange' },
};

const PROCESS_EDGE_STYLES = {
  normal: { color: '#94a3b8' },
  failure: { color: '#d92d20' },
  async: { color: '#7c3aed' },
};

const PROCESS_NODE_WIDTH = 176;
const PROCESS_NODE_HEIGHT = 62;
const PROCESS_COL_GAP = 72;
const PROCESS_ROW_GAP = 30;
const PROCESS_PAD_X = 18;
const PROCESS_PAD_TOP = 64;
const PROCESS_PAD_BOTTOM = 20;

function processNodeType(value) {
  return PROCESS_NODE_TYPES[value] || PROCESS_NODE_TYPES.step;
}

function processFlowTag(status) {
  const meta = PROCESS_FLOW_STATUS[status] || { label: '未知', color: 'default' };
  return <Tag color={meta.color}>{meta.label}</Tag>;
}

function processBusinessStatus(business) {
  if (business?.flowStatus) return business.flowStatus;
  const nodes = business?.graph?.nodes;
  return Array.isArray(nodes) && nodes.length ? 'ready' : 'idle';
}

function processRequirementTotal(graph) {
  const nodes = Array.isArray(graph?.nodes) ? graph.nodes : [];
  return nodes.reduce((total, node) => total + (Array.isArray(node?.requirements) ? node.requirements.length : 0), 0);
}

function splitProcessTitle(value, perLine, maxLines) {
  const text = String(value || '').trim();
  if (!text) return ['未命名节点'];
  const chars = [...text];
  if (chars.length <= perLine) return [text];
  const lines = [];
  for (let index = 0; index < chars.length && lines.length < maxLines; index += perLine) {
    lines.push(chars.slice(index, index + perLine).join(''));
  }
  if (chars.length > perLine * maxLines) {
    lines[lines.length - 1] = `${chars.slice(perLine * (maxLines - 1), perLine * maxLines - 1).join('')}…`;
  }
  return lines;
}

function processStageColumns(graph) {
  const nodes = Array.isArray(graph?.nodes) ? graph.nodes : [];
  const buckets = new Map(PROCESS_STAGES.map((stage) => [stage.key, []]));
  const extras = [];
  nodes.forEach((node, index) => {
    if (!node || typeof node !== 'object') return;
    const stage = typeof node.stage === 'string' && node.stage ? node.stage : 'process';
    if (!buckets.has(stage)) {
      buckets.set(stage, []);
      extras.push(stage);
    }
    buckets.get(stage).push({ ...node, id: node.id || `node-${index}` });
  });
  return [...PROCESS_STAGES.map((stage) => stage.key), ...extras]
    .map((key) => ({ key, label: PROCESS_STAGE_LABELS[key] || key, nodes: buckets.get(key) || [] }));
}

function processEdgeGeometry(edge, source, target) {
  const kind = PROCESS_EDGE_STYLES[edge.kind] ? edge.kind : 'normal';
  const sourceX = source.x + source.w;
  const sourceY = source.y + source.h / 2;
  const forward = target.x > source.x + source.w * 0.5;
  let targetX;
  let targetY;
  let control1;
  let control2;
  if (forward) {
    targetX = target.x;
    targetY = target.y + target.h / 2;
    const bend = Math.max(32, (targetX - sourceX) * 0.45);
    control1 = [sourceX + bend, sourceY];
    control2 = [targetX - bend, targetY];
  } else {
    targetX = target.x + target.w;
    targetY = target.y + target.h / 2;
    control1 = [sourceX + 40, sourceY];
    control2 = [targetX + 40, targetY];
  }
  const rawLabel = typeof edge.label === 'string' ? edge.label.trim() : '';
  const label = [...rawLabel].length > 6 ? `${[...rawLabel].slice(0, 6).join('')}…` : rawLabel;
  return {
    id: edge.id || `${edge.from}-${edge.to}`,
    from: edge.from,
    to: edge.to,
    kind,
    color: PROCESS_EDGE_STYLES[kind].color,
    path: `M ${sourceX} ${sourceY} C ${control1[0]} ${control1[1]}, ${control2[0]} ${control2[1]}, ${targetX} ${targetY}`,
    label: label || null,
    labelX: (sourceX + 3 * control1[0] + 3 * control2[0] + targetX) / 8,
    labelY: (sourceY + 3 * control1[1] + 3 * control2[1] + targetY) / 8,
    labelWidth: label ? Math.min(96, [...label].length * 10 + 12) : 0,
  };
}

function processGraphLayout(graph) {
  const columns = processStageColumns(graph);
  const positions = new Map();
  const nodes = [];
  let maxRows = 1;
  columns.forEach((column, columnIndex) => {
    column.x = PROCESS_PAD_X + columnIndex * (PROCESS_NODE_WIDTH + PROCESS_COL_GAP);
    maxRows = Math.max(maxRows, column.nodes.length);
    column.nodes.forEach((node, rowIndex) => {
      const item = {
        id: node.id,
        node,
        x: column.x,
        y: PROCESS_PAD_TOP + rowIndex * (PROCESS_NODE_HEIGHT + PROCESS_ROW_GAP),
        w: PROCESS_NODE_WIDTH,
        h: PROCESS_NODE_HEIGHT,
      };
      positions.set(item.id, item);
      nodes.push(item);
    });
  });
  const edges = (Array.isArray(graph?.edges) ? graph.edges : [])
    .filter((edge) => edge && edge.from !== edge.to && positions.has(edge.from) && positions.has(edge.to))
    .map((edge) => processEdgeGeometry(edge, positions.get(edge.from), positions.get(edge.to)));
  return {
    width: PROCESS_PAD_X * 2 + columns.length * (PROCESS_NODE_WIDTH + PROCESS_COL_GAP) - PROCESS_COL_GAP,
    height: PROCESS_PAD_TOP + maxRows * (PROCESS_NODE_HEIGHT + PROCESS_ROW_GAP) - PROCESS_ROW_GAP + PROCESS_PAD_BOTTOM,
    columns,
    nodes,
    edges,
    positions,
  };
}

function ProcessNode({ item, selected, onSelect }) {
  const meta = processNodeType(item.node.type);
  const isDecision = item.node.type === 'decision';
  const pill = item.node.type === 'start' || item.node.type === 'end';
  const lines = splitProcessTitle(item.node.title, isDecision ? 8 : 11, 2);
  const centerX = item.x + item.w / 2;
  const centerY = item.y + item.h / 2;
  const shapeProps = {
    fill: meta.fill,
    stroke: selected ? '#1d4ed8' : meta.stroke,
    strokeWidth: selected ? 2.4 : 1.4,
    strokeDasharray: meta.dashed ? '5 4' : undefined,
  };
  return (
    <g onClick={() => onSelect(item.id)} style={{ cursor: 'pointer' }}>
      <title>{`${item.node.title || '未命名节点'}${item.node.detail ? `\n${item.node.detail}` : ''}`}</title>
      {selected ? (
        <rect
          x={item.x - 3}
          y={item.y - 3}
          width={item.w + 6}
          height={item.h + 6}
          rx={pill ? (item.h + 6) / 2 : 11}
          fill="none"
          stroke="#1d4ed8"
          strokeWidth={1}
          strokeDasharray="4 3"
          opacity={0.7}
        />
      ) : null}
      {isDecision ? (
        <polygon points={`${centerX},${item.y + 2} ${item.x + item.w - 4},${centerY} ${centerX},${item.y + item.h - 2} ${item.x + 4},${centerY}`} {...shapeProps} />
      ) : (
        <rect x={item.x} y={item.y} width={item.w} height={item.h} rx={pill ? item.h / 2 : 9} {...shapeProps} />
      )}
      {isDecision ? (
        <>
          <text x={centerX} y={centerY + (lines.length > 1 ? -2 : 4)} textAnchor="middle" fontSize="11" fontWeight="600" fill={meta.text}>{lines[0]}</text>
          {lines[1] ? <text x={centerX} y={centerY + 14} textAnchor="middle" fontSize="11" fontWeight="600" fill={meta.text}>{lines[1]}</text> : null}
        </>
      ) : pill ? (
        <>
          <text x={centerX} y={centerY + (lines.length > 1 ? -2 : 4)} textAnchor="middle" fontSize="12" fontWeight="600" fill={meta.text}>{lines[0]}</text>
          {lines[1] ? <text x={centerX} y={centerY + 14} textAnchor="middle" fontSize="12" fontWeight="600" fill={meta.text}>{lines[1]}</text> : null}
        </>
      ) : (
        <>
          <text x={item.x + 10} y={item.y + 15} fontSize="9" fontWeight="600" letterSpacing=".06em" fill={meta.stroke}>{meta.label}</text>
          <text x={item.x + 10} y={item.y + (lines.length > 1 ? 35 : 40)} fontSize="12" fontWeight="600" fill={meta.text}>{lines[0]}</text>
          {lines[1] ? <text x={item.x + 10} y={item.y + 49} fontSize="12" fontWeight="600" fill={meta.text}>{lines[1]}</text> : null}
        </>
      )}
    </g>
  );
}

function ProcessGraph({ layout, selectedId, onSelect }) {
  return (
    <div className="bp-canvas">
      <svg viewBox={`0 0 ${layout.width} ${layout.height}`} width={layout.width} height={layout.height} role="img" aria-label="业务流程图">
        <defs>
          {Object.entries(PROCESS_EDGE_STYLES).map(([kind, style]) => (
            <marker key={kind} id={`bp-arrow-${kind}`} viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
              <path d="M 0 0 L 10 5 L 0 10 z" fill={style.color} />
            </marker>
          ))}
        </defs>
        {layout.columns.map((column) => (
          <g key={column.key}>
            <rect x={column.x - 10} y={4} width={PROCESS_NODE_WIDTH + 20} height={layout.height - 12} rx={12} fill="#fbfcfe" stroke="#eef1f6" />
            <text x={column.x + PROCESS_NODE_WIDTH / 2} y={26} textAnchor="middle" fontSize="12" fontWeight="600" fill="#1d4ed8">{column.label}</text>
            <text x={column.x + PROCESS_NODE_WIDTH / 2} y={43} textAnchor="middle" fontSize="10" fill="#98a2b3">{column.nodes.length ? `${column.nodes.length} 个节点` : '—'}</text>
          </g>
        ))}
        {layout.edges.map((edge) => {
          const dimmed = Boolean(selectedId) && edge.from !== selectedId && edge.to !== selectedId;
          return (
            <g key={edge.id} opacity={dimmed ? 0.35 : 1}>
              <path
                d={edge.path}
                fill="none"
                stroke={edge.color}
                strokeWidth={edge.kind === 'normal' ? 1.4 : 1.7}
                strokeDasharray={edge.kind === 'async' ? '6 4' : undefined}
                markerEnd={`url(#bp-arrow-${edge.kind})`}
              />
              {edge.label ? (
                <g>
                  <rect x={edge.labelX - edge.labelWidth / 2} y={edge.labelY - 8} width={edge.labelWidth} height={16} rx={4} fill="#ffffff" />
                  <text x={edge.labelX} y={edge.labelY + 3.5} textAnchor="middle" fontSize="10" fill={edge.color}>{edge.label}</text>
                </g>
              ) : null}
            </g>
          );
        })}
        {layout.nodes.map((item) => (
          <ProcessNode key={item.id} item={item} selected={item.id === selectedId} onSelect={onSelect} />
        ))}
      </svg>
    </div>
  );
}

function ProcessGraphLegend() {
  return (
    <div className="bp-legend">
      {Object.entries(PROCESS_NODE_TYPES).map(([key, meta]) => (
        <span key={key}><i className={`bp-mark is-${key}`} />{meta.label}</span>
      ))}
      <span><i className="bp-line" />正常</span>
      <span><i className="bp-line is-failure" />失败</span>
      <span><i className="bp-line is-async" />异步</span>
      <span className="bp-legend-hint">画布较宽时可横向滚动查看</span>
    </div>
  );
}

function ProcessPanel({ process }) {
  const [businessId, setBusinessId] = useState(null);
  const [nodeId, setNodeId] = useState(null);
  const businesses = Array.isArray(process?.businesses) ? process.businesses.filter((item) => item && typeof item === 'object') : [];
  const business = businesses.find((item) => item.id === businessId) || businesses[0] || null;
  const graph = business?.graph || null;
  const layout = useMemo(() => processGraphLayout(graph), [graph]);
  const selected = nodeId ? layout.positions.get(nodeId) || null : null;
  const totalNodes = businesses.reduce((total, item) => total + (item.nodeCount ?? (Array.isArray(item.graph?.nodes) ? item.graph.nodes.length : 0)), 0);
  const totalRequirements = businesses.reduce((total, item) => total + (item.requirementCount ?? processRequirementTotal(item.graph)), 0);
  const readyBusinesses = businesses.filter((item) => processBusinessStatus(item) === 'ready').length;

  if (!businesses.length) {
    return (
      <Card>
        <Empty
          image={Empty.PRESENTED_IMAGE_SIMPLE}
          description={(
            <Space direction="vertical" size={2}>
              <Text strong>该项目还没有识别业务流程</Text>
              <Text type="secondary" className="bp-empty-note">在 ArcVista 插件端「业务流程」中识别业务域并同步快照后，这里会显示只读流程图。</Text>
            </Space>
          )}
        />
      </Card>
    );
  }

  const businessStatus = processBusinessStatus(business);
  const domainPaths = Array.isArray(business.domainPaths) ? business.domainPaths.filter(Boolean) : [];
  const nodeMeta = selected ? processNodeType(selected.node.type) : null;
  const stageLabel = selected ? (PROCESS_STAGE_LABELS[selected.node.stage] || selected.node.stage || '未分组') : '';
  const evidence = selected && Array.isArray(selected.node.evidence) ? selected.node.evidence.filter(Boolean) : [];
  const requirements = selected && Array.isArray(selected.node.requirements) ? selected.node.requirements.filter(Boolean) : [];

  return (
    <div className="detail-stack">
      <Row gutter={[16, 16]}>
        {[
          ['业务', process?.businessCount ?? businesses.length, ''],
          ['已生成流程图', readyBusinesses, ''],
          ['候选业务', process?.candidateCount ?? 0, ''],
          ['需求条目', totalRequirements, ''],
        ].map(([label, value, kind]) => (
          <Col key={label} xs={12} md={8} xl={6}>
            <Card size="small"><Statistic title={label} value={value} valueStyle={kind === 'risk' ? { color: '#cf1322' } : undefined} /></Card>
          </Col>
        ))}
      </Row>
      <div className="bp-shell">
        <Card size="small" className="bp-list-card" title="业务列表" extra={<Text type="secondary" className="bp-list-note">{businesses.length} 个 · 共 {totalNodes} 节点</Text>}>
          <div className="bp-list">
            {businesses.map((item) => {
              const active = business?.id === item.id;
              const status = processBusinessStatus(item);
              const nodeCount = item.nodeCount ?? (Array.isArray(item.graph?.nodes) ? item.graph.nodes.length : 0);
              const requirementCount = item.requirementCount ?? processRequirementTotal(item.graph);
              return (
                <button
                  key={item.id || item.name}
                  type="button"
                  className={`bp-biz${active ? ' is-active' : ''}`}
                  onClick={() => { setBusinessId(item.id); setNodeId(null); }}
                >
                  <span className="bp-biz-head">
                    <span className="bp-biz-name" title={item.name || item.id}>{item.name || item.id || '未命名业务'}</span>
                    {processFlowTag(status)}
                  </span>
                  <span className="bp-biz-summary">{item.summary || '暂无业务说明'}</span>
                  <span className="bp-biz-meta">
                    <span>{nodeCount} 节点</span>
                    <span>{requirementCount} 需求</span>
                    {item.revision !== null && item.revision !== undefined ? <span>修订 {item.revision}</span> : null}
                  </span>
                  {Array.isArray(item.domainPaths) && item.domainPaths[0] ? <span className="bp-biz-path" title={item.domainPaths.join('\n')}>{item.domainPaths[0]}</span> : null}
                </button>
              );
            })}
          </div>
        </Card>
        <div className="bp-main">
          <Card
            size="small"
            title={<Space size={8} wrap><Text strong>{business.name || business.id || '未命名业务'}</Text>{processFlowTag(businessStatus)}{business.source ? <Tag>{business.source === 'manual' ? '手动创建' : business.source === 'model' ? '模型识别' : business.source}</Tag> : null}</Space>}
            extra={<Text type="secondary" className="bp-list-note">更新于 {formatTime(business.updatedAt)}</Text>}
          >
            <Paragraph type="secondary" className="bp-desc">{business.summary || '暂无业务说明'}</Paragraph>
            {domainPaths.length ? (
              <div className="bp-tags">
                {domainPaths.map((path) => <Tag key={path} className="bp-path-tag" title={path}>{path}</Tag>)}
              </div>
            ) : null}
            {layout.nodes.length ? (
              <>
                <ProcessGraph layout={layout} selectedId={selected?.id || null} onSelect={setNodeId} />
                <ProcessGraphLegend />
              </>
            ) : (
              <Empty
                image={Empty.PRESENTED_IMAGE_SIMPLE}
                description={<Space direction="vertical" size={2}><Text type="secondary">该业务还没有生成流程图</Text><Text type="secondary" className="bp-empty-note">在 ArcVista 插件端生成流程图后，重新同步快照即可在这里查看。</Text></Space>}
              />
            )}
          </Card>
          <Card
            size="small"
            title="节点详情"
            extra={selected ? <Text type="secondary" className="bp-list-note">{stageLabel}</Text> : <Text type="secondary" className="bp-list-note">只读</Text>}
          >
            {selected ? (
              <div>
                <div className="bp-detail-head">
                  <Text strong className="bp-detail-title">{selected.node.title || '未命名节点'}</Text>
                  <Tag color={nodeMeta.color}>{nodeMeta.label}</Tag>
                  <Tag color="blue">{stageLabel}</Tag>
                </div>
                <Paragraph type="secondary" className="bp-desc">{selected.node.detail || '暂无节点说明'}</Paragraph>
                <div className="bp-detail-meta">
                  <span>所属目录：{selected.node.owner ? <Text code>{selected.node.owner}</Text> : '—'}</span>
                  <span>节点：{selected.node.id}</span>
                  <span>阶段：{stageLabel}</span>
                </div>
                <div className="bp-subhead">证据（{evidence.length}）</div>
                {evidence.length ? (
                  <div className="bp-evidence">
                    {evidence.map((item, index) => (
                      <div className="bp-evidence-row" key={`${item.path || 'evidence'}-${index}`}>
                        <span className="bp-evidence-path">{item.path || '—'}</span>
                        <span>{item.label || ''}</span>
                      </div>
                    ))}
                  </div>
                ) : <div className="bp-empty-hint">没有关联证据</div>}
                <div className="bp-subhead">需求条目（{requirements.length}）</div>
                {requirements.length ? (
                  <div>
                    {requirements.map((item, index) => {
                      const kind = PROCESS_REQUIREMENT_KINDS[item.kind] || { label: '需求', color: 'default' };
                      return (
                        <div className="bp-req" key={item.id || `requirement-${index}`}>
                          <Tag color={kind.color}>{kind.label}</Tag>
                          <span className="bp-req-text">{item.text || '—'}</span>
                        </div>
                      );
                    })}
                  </div>
                ) : <div className="bp-empty-hint">没有需求条目</div>}
              </div>
            ) : (
              <>
                <div className="bp-empty-hint">点击流程图中的节点，查看详情、所属目录、证据与需求条目。</div>
                <Descriptions column={2} size="small">
                  <Descriptions.Item label="业务说明">{business.summary || '—'}</Descriptions.Item>
                  <Descriptions.Item label="来源">{business.source === 'manual' ? '手动创建' : business.source === 'model' ? '模型识别' : '—'}</Descriptions.Item>
                  <Descriptions.Item label="领域目录">{domainPaths.length ? domainPaths.join('、') : '—'}</Descriptions.Item>
                  <Descriptions.Item label="修订">{business.revision ?? '—'}</Descriptions.Item>
                  <Descriptions.Item label="更新时间">{formatTime(business.updatedAt)}</Descriptions.Item>
                  <Descriptions.Item label="识别时间">{formatTime(process?.identifiedAt)}</Descriptions.Item>
                </Descriptions>
              </>
            )}
          </Card>
        </div>
      </div>
    </div>
  );
}

function Login({ onLogin }) {
  const [form] = Form.useForm();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const submit = async (values) => {
    setLoading(true);
    setError('');
    try {
      const data = await request('/api/auth/login', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(values),
      });
      onLogin(data.user);
    } catch (failure) {
      setError(failure.message === 'invalid_credentials' ? '用户名或密码不正确' : String(failure.message || failure));
    } finally {
      setLoading(false);
    }
  };
  return (
    <div className="login-shell">
      <div className="login-aside">
        <div className="login-logo"><span><DeploymentUnitOutlined /></span>ArcVista</div>
        <div className="login-aside-copy">
          <div className="login-kicker">SYSTEM DELIVERY CONSOLE</div>
          <h1>系统接入与<br /><em>交付状态</em>，一屏掌握。</h1>
          <p>面向管理者的 ArcVista 控制台：查看哪些系统已经接入、同步是否新鲜，以及正在进行的 SDD 工作流。</p>
          <div className="login-points">
            <div><i>01</i><span>系统接入与插件状态</span></div>
            <div><i>02</i><span>SDD 需求与负责人</span></div>
            <div><i>03</i><span>进度、风险与交付节奏</span></div>
          </div>
        </div>
        <div className="login-aside-foot">ArcVista · 观界</div>
      </div>
      <div className="login-main">
        <Card className="login-card" bordered={false}>
          <div className="login-card-kicker">ADMIN CONSOLE</div>
          <Title level={2}>登录管理端</Title>
          <Paragraph type="secondary">使用管理员账号查看组织内的系统接入与交付情况。</Paragraph>
          <Form form={form} layout="vertical" initialValues={{ username: 'admin' }} onFinish={submit} requiredMark={false}>
            <Form.Item name="username" label="用户名" rules={[{ required: true, message: '请输入用户名' }]}>
              <Input size="large" autoComplete="username" />
            </Form.Item>
            <Form.Item name="password" label="密码" rules={[{ required: true, message: '请输入密码' }]}>
              <Input.Password size="large" autoComplete="current-password" autoFocus />
            </Form.Item>
            {error && <div className="login-error"><WarningOutlined />{error}</div>}
            <Button type="primary" htmlType="submit" size="large" block loading={loading}>登录</Button>
          </Form>
          <Text type="secondary" className="login-hint">账号由服务端 ADMIN_USER / ADMIN_PASSWORD 配置</Text>
        </Card>
      </div>
    </div>
  );
}

function Dashboard({ projects, requirements, metrics, changes = [], demo = false, onOpen, onNavigate }) {
  const synced = projects.filter((project) => project.latestVersion).length;
  const risks = projects.filter((project) => project.risk > 0 || project.status === 'risk').length;
  const riskRequirements = requirements.filter((item) => ['at_risk', 'overdue', 'blocked'].includes(item.scheduleStatus)).length;
  const activeRequirements = requirements.filter((item) => item.progress < 100).length;
  const columns = [
    {
      title: '系统',
      dataIndex: 'name',
      key: 'name',
      render: (_, project) => (
        <Space direction="vertical" size={0}>
          <Text strong>{project.name}</Text>
          <Text type="secondary" className="table-sub">{project.kind}</Text>
        </Space>
      ),
    },
    { title: '负责人', dataIndex: 'owner', key: 'owner', width: 110 },
    { title: '接入状态', key: 'sync', width: 100, render: (_, project) => syncLabel(project) },
    { title: '能力', key: 'plugins', width: 105, render: (_, project) => project.pluginCount ? <Tag color="blue">{project.enabledPluginCount}/{project.pluginCount}</Tag> : <Tag>未配置</Tag> },
    { title: '最近同步', dataIndex: 'lastSnapshotAt', key: 'lastSnapshotAt', width: 140, render: formatTime },
    { title: '在途需求', dataIndex: 'requirementCount', key: 'requirementCount', width: 90 },
    {
      title: '覆盖率',
      dataIndex: 'coverage',
      key: 'coverage',
      width: 150,
      render: (value) => <Progress percent={value} size="small" strokeColor="#1d4ed8" />,
    },
    {
      title: '风险',
      key: 'risk',
      width: 90,
      render: (_, project) => project.risk ? <Tag color="red">{project.risk} 项</Tag> : <Tag color="green">无</Tag>,
    },
    {
      title: '状态',
      key: 'status',
      width: 95,
      render: (_, project) => <Tag color={projectStatus(project).color}>{projectStatus(project).text}</Tag>,
    },
    {
      title: '',
      key: 'action',
      width: 60,
      render: (_, project) => <Button type="link" onClick={() => onOpen(project)}>查看</Button>,
    },
  ];
  return (
    <div className="page-stack">
      <div className="page-heading">
        <div>
          <div className="page-kicker">OVERVIEW · 组织交付总览</div>
          <Title level={2}>系统接入与交付概况</Title>
          <Paragraph type="secondary">查看已接入系统、最近同步和当前交付风险。技术详情在项目页继续下钻。</Paragraph>
        </div>
        <Space>
          <Button icon={<ReloadOutlined />} onClick={() => window.location.reload()}>刷新</Button>
          <Button type="primary" onClick={() => onNavigate('projects')}>查看全部项目</Button>
        </Space>
      </div>
      <Row gutter={[16, 16]}>
        <Col xs={24} sm={12} xl={6}><Card><Statistic title="已接入系统" value={projects.length} suffix="个" prefix={<AppstoreOutlined />} /></Card></Col>
        <Col xs={24} sm={12} xl={6}><Card><Statistic title="已同步系统" value={synced} suffix="个" prefix={<ApiOutlined />} /></Card></Col>
        <Col xs={24} sm={12} xl={6}><Card><Statistic title="进行中需求" value={activeRequirements} suffix="个" prefix={<DeploymentUnitOutlined />} /></Card></Col>
        <Col xs={24} sm={12} xl={6}><Card><Statistic title="风险需求" value={riskRequirements} suffix="个" valueStyle={{ color: riskRequirements ? '#cf1322' : undefined }} prefix={<WarningOutlined />} /></Card></Col>
      </Row>
      {riskRequirements > 0 && (
        <Card className="attention-card">
          <Space><WarningOutlined style={{ color: '#d46b08' }} /><Text strong>{riskRequirements} 个需求需要关注</Text><Text type="secondary">建议检查目标日期、负责人和阻塞原因。</Text></Space>
        </Card>
      )}
      <Card
        className="wf-card"
        title={<Space size={8}>SDD 交付节奏<Tag color="blue">近 6 个月</Tag>{demo ? <Tag color="orange">演示数据</Tag> : null}</Space>}
        extra={<Button type="link" onClick={() => onNavigate('sdd')}>进入 SDD 交付页 <ArrowRightOutlined /></Button>}
      >
        <MetricStrip metrics={metrics} />
        <div className="wf-overview">
          <MonthlyChart monthly={metrics?.monthly} />
          <RecentCompletions items={metrics?.recentCompleted} />
        </div>
        <RiskList items={metrics?.activeChanges?.length ? metrics.activeChanges : changes} />
      </Card>
      <Card title="项目接入矩阵" extra={<Text type="secondary">最近同步优先</Text>}>
        <Table rowKey="id" size="middle" pagination={false} dataSource={projects} columns={columns} scroll={{ x: 1100 }} />
      </Card>
    </div>
  );
}

function ProjectsPage({ projects, onOpen }) {
  const [query, setQuery] = useState('');
  const [status, setStatus] = useState('all');
  const filtered = projects.filter((project) => {
    const text = `${project.name} ${project.owner} ${project.kind} ${projectTypeLabel(project.projectType, '')} ${(project.tags || []).join(' ')}`.toLowerCase();
    return text.includes(query.toLowerCase()) && (status === 'all' || project.status === status);
  });
  const columns = [
    { title: '系统', dataIndex: 'name', render: (value, project) => <><Text strong>{value}</Text><div className="table-sub">{project.kind}</div></> },
    { title: '类型', key: 'projectType', width: 90, render: (_, project) => <Tag color="blue">{projectTypeLabel(project.projectType, project.kind)}</Tag> },
    { title: '负责人', dataIndex: 'owner', width: 100 },
    { title: '技术栈', key: 'stack', render: (_, project) => (project.tags?.length ? project.tags : project.stack).slice(0, 3).map((tech) => <Tag key={tech}>{tech}</Tag>) },
    { title: '接入状态', key: 'sync', width: 100, render: (_, project) => syncLabel(project) },
    { title: '能力', key: 'plugins', width: 105, render: (_, project) => project.pluginCount ? <Tag color="blue">{project.enabledPluginCount}/{project.pluginCount}</Tag> : <Tag>未配置</Tag> },
    { title: '最近同步', dataIndex: 'lastSnapshotAt', width: 140, render: formatTime },
    { title: '需求', dataIndex: 'requirementCount', width: 70 },
    { title: '状态', key: 'status', width: 90, render: (_, project) => <Tag color={projectStatus(project).color}>{projectStatus(project).text}</Tag> },
    { title: '', key: 'action', width: 60, render: (_, project) => <Button type="link" onClick={() => onOpen(project)}>查看</Button> },
  ];
  return (
    <div className="page-stack">
      <div className="page-heading"><div><div className="page-kicker">PROJECTS · 系统接入</div><Title level={2}>项目接入</Title><Paragraph type="secondary">所有已注册到 ArcVista 的系统及其同步状态。</Paragraph></div></div>
      <Card>
        <div className="table-toolbar">
          <Input.Search allowClear placeholder="搜索系统、负责人或类型" onSearch={setQuery} onChange={(event) => setQuery(event.target.value)} style={{ width: 320 }} />
          <Select value={status} onChange={setStatus} style={{ width: 140 }} options={[{ value: 'all', label: '全部状态' }, ...Object.entries(STATUS).map(([value, item]) => ({ value, label: item.text }))]} />
        </div>
        <Table rowKey="id" dataSource={filtered} columns={columns} pagination={{ pageSize: 10, showSizeChanger: false }} scroll={{ x: 900 }} />
      </Card>
    </div>
  );
}

function SddPage({ changes = [], metrics, projects = [], loading, demo = false }) {
  const [projectSlug, setProjectSlug] = useState('all');
  const [workflowFilter, setWorkflowFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState('all');

  const workflowOptions = useMemo(() => {
    const set = new Set();
    (metrics?.byWorkflow || []).forEach((item) => { if (item.workflow) set.add(item.workflow); });
    changes.forEach((item) => { if (item.workflow) set.add(item.workflow); });
    return [...set].sort();
  }, [changes, metrics]);

  const filtered = useMemo(() => changes.filter((item) => {
    const projectMatch = projectSlug === 'all' || item.project?.slug === projectSlug;
    const workflowMatch = workflowFilter === 'all' || item.workflow === workflowFilter;
    const statusMatch = statusFilter === 'all' || item.status === statusFilter;
    return projectMatch && workflowMatch && statusMatch;
  }), [changes, projectSlug, workflowFilter, statusFilter]);

  const columns = [
    {
      title: '产品',
      key: 'project',
      width: 150,
      render: (_, item) => (
        <>
          <div className="wf-cell-title">{item.project?.name || item.project?.slug || '—'}</div>
          <div className="table-sub">{item.project?.slug || ''}</div>
        </>
      ),
    },
    {
      title: '需求',
      key: 'title',
      width: 250,
      render: (_, item) => (
        <>
          <div className="wf-cell-title">{item.title || item.name || '—'}</div>
          <div className="table-sub">{item.requirementId || item.key}</div>
        </>
      ),
    },
    { title: '工作流', dataIndex: 'workflow', width: 100, render: (value) => <WorkflowTag value={value} /> },
    { title: '负责人', dataIndex: 'owner', width: 90, render: (value) => value || '—' },
    { title: '启动', dataIndex: 'startedAt', width: 105, render: formatDate },
    { title: '预计结束', key: 'due', width: 150, render: (_, item) => expectedFinish(item) },
    {
      title: '进度',
      dataIndex: 'progress',
      width: 130,
      render: (value, item) => <Progress percent={item.status === 'archived' ? 100 : (value || 0)} size="small" strokeColor="#1d4ed8" />,
    },
    { title: '阶段', dataIndex: 'phase', width: 95, render: (value) => (value ? <Tag color="blue">{value}</Tag> : '—') },
    { title: '交付状态', key: 'delivery', width: 105, render: (_, item) => deliveryTag(item) },
    {
      title: '结项时间',
      dataIndex: 'completedAt',
      width: 120,
      render: (value, item) => (value ? (
        <>
          <div>{formatDate(value)}</div>
          {item.cycleDays !== null && item.cycleDays !== undefined ? <div className="table-sub">周期 {item.cycleDays} 天</div> : null}
        </>
      ) : '—'),
    },
  ];

  return (
    <div className="page-stack">
      <div className="page-heading">
        <div>
          <div className="page-kicker">SDD · DELIVERY WORKFLOW</div>
          <Title level={2}>SDD 交付</Title>
          <Paragraph type="secondary">跨产品的 SDD 工作流需求、阶段、进度和交付节奏。筛选后查看单条需求的预计结束与结项周期。</Paragraph>
        </div>
      </div>
      <Card
        className="wf-card"
        title={<Space size={8}>SDD 交付节奏{demo ? <Tag color="orange">演示数据</Tag> : null}</Space>}
        extra={<Text type="secondary">近 6 个月</Text>}
      >
        <MetricStrip metrics={metrics} />
        <MonthlyChart monthly={metrics?.monthly} />
      </Card>
      <Card>
        <div className="wf-filters">
          <Select
            value={projectSlug}
            onChange={setProjectSlug}
            style={{ width: 220 }}
            options={[{ value: 'all', label: '全部产品' }, ...projects.map((project) => ({ value: project.slug, label: project.name }))]}
          />
          <Select
            value={workflowFilter}
            onChange={setWorkflowFilter}
            style={{ width: 160 }}
            options={[{ value: 'all', label: '全部工作流' }, ...workflowOptions.map((value) => ({ value, label: workflowType(value).label }))]}
          />
          <Select
            value={statusFilter}
            onChange={setStatusFilter}
            style={{ width: 140 }}
            options={[{ value: 'all', label: '全部状态' }, { value: 'active', label: '进行中' }, { value: 'archived', label: '已结项' }]}
          />
          <Text type="secondary" className="wf-filter-count">{filtered.length} 条需求</Text>
        </div>
        <Table
          className="wf-table"
          loading={loading}
          rowKey={(item) => `${item.project?.slug || 'unknown'}:${item.key}`}
          dataSource={filtered}
          columns={columns}
          pagination={{ pageSize: 10, showSizeChanger: false }}
          scroll={{ x: 1320 }}
          locale={{ emptyText: '没有符合条件的工作流需求' }}
        />
      </Card>
    </div>
  );
}

function PluginsPage({ projects, onNotify }) {
  const [projectSlug, setProjectSlug] = useState(projects[0]?.slug);
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(false);
  const load = async (slug = projectSlug) => {
    if (!slug) return;
    setLoading(true);
    try {
      const data = await request(`/api/projects/${encodeURIComponent(slug)}/plugins`);
      setItems(data.items || []);
    } catch {
      setItems(demoPlugins.map((plugin) => ({ ...plugin, state: plugin.enabled ? 'enabled' : 'missing', installedVersion: plugin.enabled ? plugin.version : null, latestVersion: plugin.version })));
    } finally { setLoading(false); }
  };
  useEffect(() => { load(projectSlug); }, [projectSlug]);
  const change = async (plugin, state) => {
    try {
      await request(`/api/projects/${encodeURIComponent(projectSlug)}/plugins/${encodeURIComponent(plugin.id)}`, { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ state, version: state === 'enabled' ? plugin.latestVersion : undefined }) });
      await load();
      onNotify?.('插件状态已更新');
    } catch (failure) { onNotify?.(String(failure.message || failure), 'error'); }
  };
  const upgrade = async (plugin) => {
    try {
      await request(`/api/projects/${encodeURIComponent(projectSlug)}/plugins/${encodeURIComponent(plugin.id)}/upgrade`, { method: 'POST' });
      await load();
      onNotify?.('插件已升级');
    } catch (failure) { onNotify?.(String(failure.message || failure), 'error'); }
  };
  const columns = [
    { title: '能力', dataIndex: 'name', render: (value, item) => <><Text strong>{value}</Text><div className="table-sub">{item.description}</div></> },
    { title: '分类', dataIndex: 'category', width: 100 },
    { title: '状态', dataIndex: 'state', width: 100, render: (value) => <Tag color={value === 'enabled' ? 'green' : value === 'missing' ? 'default' : 'orange'}>{value === 'enabled' ? '已启用' : value === 'missing' ? '未安装' : '已停用'}</Tag> },
    { title: '已安装', dataIndex: 'installedVersion', width: 90, render: (value) => value ? `v${value}` : '—' },
    { title: '最新', dataIndex: 'latestVersion', width: 90, render: (value) => value ? `v${value}` : '—' },
    { title: '操作', key: 'action', width: 160, render: (_, item) => <Space>{item.state === 'enabled' ? <Button size="small" onClick={() => change(item, 'disabled')}>停用</Button> : <Button size="small" type="primary" onClick={() => change(item, 'enabled')}>启用</Button>}{item.installedVersion && item.latestVersion !== item.installedVersion && <Button size="small" onClick={() => upgrade(item)}>升级</Button>}</Space> },
  ];
  return (
    <div className="page-stack">
      <div className="page-heading"><div><div className="page-kicker">PLUGINS · CAPABILITIES</div><Title level={2}>插件与能力</Title><Paragraph type="secondary">按项目查看系统画像、接口、规范、Wiki 与工作流的接入状态。</Paragraph></div></div>
      <Card>
        <div className="table-toolbar"><Select value={projectSlug} onChange={setProjectSlug} style={{ width: 280 }} options={projects.map((project) => ({ value: project.slug, label: project.name }))} /></div>
        <Table loading={loading} rowKey="id" dataSource={items} columns={columns} pagination={false} />
      </Card>
    </div>
  );
}

function SettingsPage({ user, onLogout }) {
  return (
    <div className="page-stack">
      <div className="page-heading"><div><div className="page-kicker">SETTINGS · CONSOLE</div><Title level={2}>设置</Title><Paragraph type="secondary">管理端基础配置与当前登录账号。</Paragraph></div></div>
      <Card title="管理端账号">
        <Descriptions column={2}>
          <Descriptions.Item label="用户名">{user?.username || 'admin'}</Descriptions.Item>
          <Descriptions.Item label="角色">管理员</Descriptions.Item>
          <Descriptions.Item label="认证方式">HttpOnly 会话 Cookie</Descriptions.Item>
          <Descriptions.Item label="会话有效期">12 小时</Descriptions.Item>
        </Descriptions>
        <Button danger icon={<LogoutOutlined />} onClick={onLogout}>退出登录</Button>
      </Card>
      <Card title="平台信息">
        <Descriptions column={2}>
          <Descriptions.Item label="版本">1.0.0</Descriptions.Item>
          <Descriptions.Item label="源码策略">源码留在本机，平台只接收元数据</Descriptions.Item>
          <Descriptions.Item label="数据范围">项目 / 快照 / 需求 / 插件状态</Descriptions.Item>
          <Descriptions.Item label="登录账号">ADMIN_USER / ADMIN_PASSWORD</Descriptions.Item>
        </Descriptions>
      </Card>
    </div>
  );
}

function ProjectDetail({ project, onBack }) {
  const [detail, setDetail] = useState(null);
  const [snapshots, setSnapshots] = useState([]);
  const [version, setVersion] = useState(null);
  const [snapshot, setSnapshot] = useState(null);
  const [requirements, setRequirements] = useState([]);
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState('overview');
  const [workflowDetail, setWorkflowDetail] = useState(null);
  const [workflowLoading, setWorkflowLoading] = useState(false);
  const [workflowFailed, setWorkflowFailed] = useState(false);
  const [workflowRetry, setWorkflowRetry] = useState(0);
  useEffect(() => {
    let alive = true;
    setLoading(true);
    Promise.all([
      request(`/api/projects/${encodeURIComponent(project.slug)}`),
      request(`/api/projects/${encodeURIComponent(project.slug)}/snapshots`),
    ]).then(([projectDetail, snapshotList]) => {
      if (!alive) return;
      setDetail(projectDetail);
      setRequirements(projectDetail.requirements || []);
      const items = snapshotList.items || [];
      setSnapshots(items);
      setVersion(items[0]?.version || null);
    }).catch(() => {}).finally(() => { if (alive) setLoading(false); });
    return () => { alive = false; };
  }, [project.slug]);
  useEffect(() => {
    if (!version) { setSnapshot(null); return undefined; }
    let alive = true;
    request(`/api/projects/${encodeURIComponent(project.slug)}/snapshots/${encodeURIComponent(version)}`)
      .then((data) => { if (alive) setSnapshot(data); }).catch(() => { if (alive) setSnapshot(null); });
    return () => { alive = false; };
  }, [project.slug, version]);
  useEffect(() => {
    if (tab !== 'workflow') return undefined;
    let alive = true;
    setWorkflowLoading(true);
    setWorkflowFailed(false);
    request(`/api/projects/${encodeURIComponent(project.slug)}/workflow`)
      .then((data) => { if (alive) setWorkflowDetail(data); })
      .catch(() => { if (alive) { setWorkflowDetail(null); setWorkflowFailed(true); } })
      .finally(() => { if (alive) setWorkflowLoading(false); });
    return () => { alive = false; };
  }, [project.slug, tab, workflowRetry]);
  const payload = snapshot?.payload || null;
  const config = detail || project;
  const enabledModules = Array.isArray(config.enabledModules) && config.enabledModules.length ? config.enabledModules : null;
  const showModule = (id) => !enabledModules || enabledModules.includes(id);
  const typeLabel = projectTypeLabel(config.projectType, config.kind);
  const tags = config.tags?.length ? config.tags : (config.stack || []);
  const current = snapshots.find((item) => item.version === version);
  const modules = payload?.modules || [];
  const endpoints = payload?.endpoints || [];
  const risks = payload?.risks || [];
  const conventions = payload?.conventions;
  const businessProcess = payload?.process || null;

  const overview = (
    <div className="detail-stack">
      <Row gutter={[16, 16]}>
        {[
          ['健康度', current?.health ?? '—', ''],
          ['接口', payload ? endpoints.length : current?.endpointCount ?? '—', ''],
          ['模块', payload ? modules.length : current?.moduleCount ?? '—', ''],
          ['风险', risks.length || current?.riskCount || 0, 'risk'],
          ['能力覆盖', `${current?.coverage ?? 0}%`, ''],
        ].map(([label, value, kind]) => <Col key={label} xs={12} md={8} xl={4}><Card size="small"><Statistic title={label} value={value} valueStyle={kind === 'risk' ? { color: '#cf1322' } : undefined} /></Card></Col>)}
      </Row>
      <Card title="在途需求" extra={<Text type="secondary">{requirements.length} 个</Text>}>
        <Table rowKey="id" size="small" dataSource={requirements} pagination={false} locale={{ emptyText: '这个项目还没有同步需求' }} columns={[
          { title: '需求', dataIndex: 'title' },
          { title: '负责人', dataIndex: 'ownerName', width: 100 },
          { title: '阶段', dataIndex: 'stage', width: 90, render: (value) => <Tag color="blue">{value}</Tag> },
          { title: '进度', dataIndex: 'progress', width: 150, render: (value) => <Progress percent={value || 0} size="small" /> },
          { title: '已开发', dataIndex: 'elapsedDays', width: 85, render: days },
          { title: '剩余', dataIndex: 'remainingDays', width: 85, render: days },
          { title: '状态', dataIndex: 'scheduleStatus', width: 90, render: (_, item) => scheduleTag(item) },
        ]} />
      </Card>
      <Card title="系统风险">
        {risks.length ? <List dataSource={risks} renderItem={(item) => <List.Item><List.Item.Meta avatar={<WarningOutlined style={{ color: '#d46b08' }} />} title={item.title} description={item.detail} /></List.Item>} /> : <Empty description="没有发现架构风险" />}
      </Card>
    </div>
  );

  const modulesTab = <Card><Table rowKey={(item) => `${item.name}-${item.unit}`} size="small" dataSource={modules} pagination={false} columns={[
    { title: '模块', dataIndex: 'name', render: (value, item) => <><Text strong>{value}</Text><div className="table-sub">{item.type}</div></> },
    { title: '单元', dataIndex: 'unit', width: 160 },
    { title: '文件', dataIndex: 'files', width: 80 },
    { title: '覆盖', dataIndex: 'coverage', width: 90, render: (value) => `${value ?? 0}%` },
    { title: '风险', dataIndex: 'risk', width: 80, render: (value) => <Tag color={value === '高' ? 'red' : value === '中' ? 'orange' : 'green'}>{value || '低'}</Tag> },
  ]} locale={{ emptyText: '当前快照没有模块 payload' }} /></Card>;

  const endpointsTab = <Card><Table rowKey={(item) => `${item.method}-${item.path}`} size="small" dataSource={endpoints} pagination={{ pageSize: 12 }} columns={[
    { title: '方法', dataIndex: 'method', width: 80, render: (value) => <Tag color={value === 'GET' ? 'green' : value === 'DELETE' ? 'red' : 'blue'}>{value}</Tag> },
    { title: '路径', dataIndex: 'path', render: (value) => <Text code>{value}</Text> },
    { title: '服务', dataIndex: 'service', width: 180 },
    { title: '鉴权', dataIndex: 'auth', width: 100, render: (value) => value || '—' },
  ]} locale={{ emptyText: '当前快照没有接口 payload' }} /></Card>;

  const conventionsTab = <Card>
    {conventions?.languages?.length ? <Collapse items={conventions.languages.map((language) => {
      const set = conventions.sets?.[language.id];
      return { key: language.id, label: <Space><Text strong>{language.label}</Text><Tag color={set?.score >= 80 ? 'green' : set?.score >= 60 ? 'orange' : 'red'}>{set?.score ?? '—'} 分</Tag></Space>, children: <List size="small" dataSource={set?.rules || []} renderItem={(rule) => <List.Item><List.Item.Meta title={rule.title} description={rule.detail} /><Tag color={rule.status === 'pass' ? 'green' : rule.status === 'fail' ? 'red' : 'orange'}>{rule.status}</Tag></List.Item>} /> };
    })} /> : <Empty description="当前快照没有规范 payload" />}
  </Card>;

  const wikiTab = <Card>
    {payload?.wiki?.articles?.length ? <List itemLayout="vertical" dataSource={payload.wiki.articles} renderItem={(article) => <List.Item key={article.id} extra={<Tag>{article.category}</Tag>}><List.Item.Meta title={article.title} description={article.summary} /><Paragraph type="secondary" ellipsis={{ rows: 3, expandable: true, symbol: '展开' }}>{article.sections?.flatMap((section) => section.paragraphs || []).join(' ') || '暂无正文'}</Paragraph></List.Item>} /> : <Empty description="当前快照没有 Wiki payload" />}
  </Card>;

  const processTab = <ProcessPanel process={businessProcess} />;

  const workflowSummary = workflowDetail?.metrics?.summary;
  const workflowRows = workflowDetail?.changes || [];
  const hasWorkflowRisk = workflowSummary
    && workflowSummary.blocked !== null && workflowSummary.blocked !== undefined
    && workflowSummary.overdue !== null && workflowSummary.overdue !== undefined;
  const workflowRiskValue = hasWorkflowRisk ? `${workflowSummary.blocked} / ${workflowSummary.overdue}` : '—';
  const workflowRiskTone = hasWorkflowRisk && (workflowSummary.blocked > 0 || workflowSummary.overdue > 0) ? 'risk' : '';
  const retryWorkflow = () => {
    setWorkflowFailed(false);
    setWorkflowRetry((value) => value + 1);
  };

  const workflowTab = workflowLoading
    ? <Card><div className="wf-spin"><Spin /></div></Card>
    : workflowFailed
      ? (
        <Card>
          <div className="wf-error">
            <WarningOutlined className="wf-error-icon" />
            <div className="wf-error-main">
              <Text strong>工作流数据加载失败</Text>
              <div className="table-sub">请检查网络或平台接口状态后重试。</div>
            </div>
            <Button size="small" icon={<ReloadOutlined />} onClick={retryWorkflow}>重试</Button>
          </div>
        </Card>
      )
      : workflowDetail
        ? (
          <div className="detail-stack">
            <Row gutter={[16, 16]}>
              {[
                ['进行中需求', workflowSummary?.activeChanges ?? '—', ''],
                ['本月启动', workflowSummary?.startedThisMonth ?? '—', ''],
                ['本月结项', workflowSummary?.completedThisMonth ?? '—', ''],
                ['平均周期', workflowSummary?.avgCycleDays !== null && workflowSummary?.avgCycleDays !== undefined ? `${workflowSummary.avgCycleDays} 天` : '—', ''],
                ['阻塞 / 超期', workflowRiskValue, workflowRiskTone],
              ].map(([label, value, kind]) => (
                <Col key={label} xs={12} md={8} xl={4}>
                  <Card size="small"><Statistic title={label} value={value} valueStyle={kind === 'risk' ? { color: '#cf1322' } : undefined} /></Card>
                </Col>
              ))}
            </Row>
            <Card title="工作流需求" extra={<Text type="secondary">{workflowRows.length} 个</Text>}>
              <Table
                className="wf-table"
                size="small"
                rowKey={(item) => `${item.project?.slug || project.slug}:${item.key}`}
                dataSource={workflowRows}
                pagination={false}
                scroll={{ x: 1080 }}
                locale={{ emptyText: '这个项目还没有同步工作流需求' }}
                columns={[
                  {
                    title: '需求',
                    dataIndex: 'title',
                    render: (value, item) => (
                      <>
                        <div className="wf-cell-title">{value || item.name || '—'}</div>
                        <div className="table-sub">{item.requirementId || item.key}</div>
                      </>
                    ),
                  },
                  { title: '工作流', dataIndex: 'workflow', width: 100, render: (value) => <WorkflowTag value={value} /> },
                  { title: '阶段', dataIndex: 'phase', width: 100, render: (value) => (value ? <Tag color="blue">{value}</Tag> : '—') },
                  { title: '进度', dataIndex: 'progress', width: 150, render: (value, item) => <Progress percent={item.status === 'archived' ? 100 : (value || 0)} size="small" strokeColor="#1d4ed8" /> },
                  {
                    title: '验收',
                    key: 'acceptance',
                    width: 85,
                    render: (_, item) => {
                      const total = item.acceptance?.total ?? 0;
                      if (!total) return '—';
                      const passed = item.acceptance?.passed ?? 0;
                      return <Tag color={passed >= total ? 'green' : 'blue'}>{passed}/{total}</Tag>;
                    },
                  },
                  { title: '负责人', dataIndex: 'owner', width: 100, render: (value) => value || '—' },
                  {
                    title: '能力 / 关联规格',
                    dataIndex: 'capabilities',
                    width: 210,
                    render: (value) => {
                      const list = Array.isArray(value) ? value.filter((entry) => typeof entry === 'string' && entry) : [];
                      if (!list.length) return '—';
                      return (
                        <Space size={4} wrap>
                          {list.slice(0, 3).map((entry) => <Tag key={entry}>{entry}</Tag>)}
                          {list.length > 3 ? <Tag>+{list.length - 3}</Tag> : null}
                        </Space>
                      );
                    },
                  },
                  { title: '结项', dataIndex: 'completedAt', width: 110, render: formatDate },
                ]}
              />
              <Text type="secondary" className="wf-contract-note">
                产物名称在 ArcVista 项目工作流页查看（平台同步契约暂未包含产物明细，本页展示能力标识与验收进度）。
              </Text>
            </Card>
          </div>
        )
        : <Card><div className="wf-spin"><Spin /></div></Card>;

  const tabItems = [
    { key: 'overview', label: '概览', children: overview },
    ...(showModule('portrait') ? [{ key: 'modules', label: '系统画像', children: modulesTab }] : []),
    ...(showModule('endpoints') ? [{ key: 'endpoints', label: '接口清单', children: endpointsTab }] : []),
    ...(showModule('conventions') ? [{ key: 'conventions', label: '规范', children: conventionsTab }] : []),
    ...(showModule('wiki') ? [{ key: 'wiki', label: '业务 Wiki', children: wikiTab }] : []),
    ...(showModule('process') ? [{ key: 'process', label: '业务流程', children: processTab }] : []),
    ...(showModule('workflow') ? [{ key: 'workflow', label: '工作流', children: workflowTab }] : []),
  ];
  useEffect(() => {
    if (!tabItems.some((item) => item.key === tab)) setTab('overview');
  }, [detail?.enabledModules, tab]);

  return (
    <div className="page-stack">
      <Button type="link" onClick={onBack} className="back-button">← 返回项目列表</Button>
      <Card>
        <div className="detail-head">
          <div>
            <Space size={6} wrap><Tag color="blue">{typeLabel}</Tag>{tags.slice(0, 4).map((tech) => <Tag key={tech}>{tech}</Tag>)}</Space>
            <Title level={2} style={{ margin: '12px 0 4px' }}>{project.name}</Title>
            <Text type="secondary">{project.owner} · {syncLabel(project)} · 最近同步 {formatTime(project.lastSnapshotAt)}</Text>
          </div>
          <Space>
            <Select value={version} onChange={setVersion} style={{ width: 180 }} placeholder="选择快照" options={snapshots.map((item) => ({ value: item.version, label: `${item.version} · ${formatTime(item.createdAt)}` }))} />
            <Button icon={<ReloadOutlined />} onClick={() => window.location.reload()}>刷新</Button>
          </Space>
        </div>
      </Card>
      {loading ? <Card><Spin /></Card> : <Tabs activeKey={tab} onChange={setTab} items={tabItems} />}
    </div>
  );
}

function Shell({ user, onLogout }) {
  const { message: toast } = AntApp.useApp();
  const [projects, setProjects] = useState(demoProjects.map(mapProject));
  const [requirements, setRequirements] = useState([]);
  const [workflow, setWorkflow] = useState({ metrics: null, changes: [], loading: true, demo: false });
  const [page, setPage] = useState('overview');
  const [selected, setSelected] = useState(null);
  useEffect(() => {
    request('/api/projects').then((data) => setProjects((data.items || []).map(mapProject))).catch(() => setProjects(demoProjects.map(mapProject)));
    request('/api/requirements').then((data) => setRequirements(data.items || [])).catch(() => {
      const fallback = Object.entries(demoRequirements).flatMap(([projectSlug, items]) => items.map((item) => ({ ...item, projectSlug, projectName: demoProjects.find((project) => project.slug === projectSlug)?.name })));
      setRequirements(fallback);
    });
  }, []);
  useEffect(() => {
    let alive = true;
    Promise.allSettled([
      request('/api/workflow/metrics?months=6'),
      request('/api/workflow/changes?status=all&limit=200'),
    ]).then(([metricsResult, changesResult]) => {
      if (!alive) return;
      const changes = changesResult.status === 'fulfilled'
        ? (changesResult.value.items || [])
        : buildDemoChanges();
      const metrics = metricsResult.status === 'fulfilled'
        ? metricsResult.value
        : buildFallbackMetrics(changes);
      const demo = metricsResult.status === 'rejected' || changesResult.status === 'rejected';
      setWorkflow({ metrics, changes, loading: false, demo });
    });
    return () => { alive = false; };
  }, []);
  const openProject = (project) => { setSelected(project); setPage('detail'); };
  const menuItems = [
    { key: 'overview', icon: <DashboardOutlined />, label: '总览' },
    { key: 'projects', icon: <AppstoreOutlined />, label: '项目接入' },
    { key: 'sdd', icon: <DeploymentUnitOutlined />, label: 'SDD 交付' },
    { key: 'plugins', icon: <ApiOutlined />, label: '插件管理' },
    { key: 'settings', icon: <SettingOutlined />, label: '设置' },
  ];
  const currentPage = page === 'detail' ? 'projects' : page;
  const titles = { overview: '总览', projects: '项目接入', sdd: 'SDD 交付', plugins: '插件管理', settings: '设置', detail: selected?.name || '项目详情' };
  return (
    <Layout className="admin-layout">
      <Sider width={220} className="admin-sider" theme="light">
        <div className="admin-brand"><span><DeploymentUnitOutlined /></span><div><b>ArcVista</b><small>观界 · 管理端</small></div></div>
        <Menu mode="inline" selectedKeys={[currentPage]} items={menuItems} onClick={({ key }) => { setPage(key); setSelected(null); }} />
        <div className="sider-foot">系统接入与交付管理</div>
      </Sider>
      <Layout>
        <Header className="admin-header">
          <Breadcrumb items={[{ title: 'ArcVista' }, { title: titles[page] }]} />
          <Space size={18}>
            <Text type="secondary" className="header-sync"><Badge status="processing" /> 数据同步正常</Text>
            <Dropdown menu={{ items: [{ key: 'logout', icon: <LogoutOutlined />, label: '退出登录', onClick: onLogout }] }}>
              <Space className="user-menu"><Avatar style={{ background: '#1d4ed8' }}>{(user?.username || 'admin').slice(0, 1).toUpperCase()}</Avatar><Text>{user?.username || 'admin'}</Text></Space>
            </Dropdown>
          </Space>
        </Header>
        <Content className="admin-content">
          {page === 'overview' && <Dashboard projects={projects} requirements={requirements} metrics={workflow.metrics} changes={workflow.changes} demo={workflow.demo} onOpen={openProject} onNavigate={setPage} />}
          {page === 'projects' && <ProjectsPage projects={projects} onOpen={openProject} />}
          {page === 'sdd' && <SddPage changes={workflow.changes} metrics={workflow.metrics} projects={projects} loading={workflow.loading} demo={workflow.demo} />}
          {page === 'plugins' && <PluginsPage projects={projects} onNotify={(msg, type) => type === 'error' ? toast.error(msg) : toast.success(msg)} />}
          {page === 'settings' && <SettingsPage user={user} onLogout={onLogout} />}
          {page === 'detail' && selected && <ProjectDetail project={selected} onBack={() => { setSelected(null); setPage('projects'); }} />}
        </Content>
      </Layout>
    </Layout>
  );
}

export default function AdminApp() {
  const [auth, setAuth] = useState({ state: 'loading', user: null });
  useEffect(() => {
    request('/api/auth/me').then((data) => setAuth({ state: 'authenticated', user: data.user })).catch(() => setAuth({ state: 'anonymous', user: null }));
  }, []);
  const logout = async () => { await request('/api/auth/logout', { method: 'POST' }).catch(() => {}); setAuth({ state: 'anonymous', user: null }); };
  return (
    <ConfigProvider locale={zhCN} theme={{ token: { colorPrimary: '#1d4ed8', borderRadius: 8, colorBgLayout: '#f4f6f9', fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif' }, components: { Layout: { headerBg: '#fff', siderBg: '#fff' }, Menu: { itemBorderRadius: 6 } } }}>
      <AntApp>
        {auth.state === 'loading' && <div className="app-loading"><Spin size="large" /></div>}
        {auth.state === 'anonymous' && <Login onLogin={(user) => setAuth({ state: 'authenticated', user })} />}
        {auth.state === 'authenticated' && <Shell user={auth.user} onLogout={logout} />}
      </AntApp>
    </ConfigProvider>
  );
}
