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

function Dashboard({ projects, requirements, onOpen, onNavigate }) {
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
    const matches = `${project.name} ${project.owner} ${project.kind}`.toLowerCase().includes(query.toLowerCase());
    return matches && (status === 'all' || project.status === status);
  });
  const columns = [
    { title: '系统', dataIndex: 'name', render: (value, project) => <><Text strong>{value}</Text><div className="table-sub">{project.kind}</div></> },
    { title: '负责人', dataIndex: 'owner', width: 100 },
    { title: '技术栈', dataIndex: 'stack', render: (stack) => stack.slice(0, 3).map((tech) => <Tag key={tech}>{tech}</Tag>) },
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

function SddPage({ requirements, projects, loading }) {
  const projectBySlug = Object.fromEntries(projects.map((project) => [project.slug, project]));
  const columns = [
    { title: '系统', dataIndex: 'projectName', render: (value, item) => <Button type="link" className="link-reset">{value || projectBySlug[item.projectSlug]?.name || item.projectSlug}</Button> },
    { title: '需求', dataIndex: 'title', render: (value) => <Text strong>{value}</Text> },
    { title: '负责人', dataIndex: 'ownerName', width: 100, render: (value) => value || '未指定' },
    { title: '阶段', dataIndex: 'stage', width: 100, render: (value) => <Tag color="blue">{value}</Tag> },
    { title: '进度', dataIndex: 'progress', width: 170, render: (value) => <Progress percent={value || 0} size="small" strokeColor="#1d4ed8" /> },
    { title: '已开发', dataIndex: 'elapsedDays', width: 90, render: days },
    { title: '剩余', dataIndex: 'remainingDays', width: 95, render: days },
    { title: '交付状态', key: 'delivery', width: 100, render: (_, item) => scheduleTag(item) },
    { title: '最近更新', dataIndex: 'updatedAt', width: 145, render: formatTime },
  ];
  return (
    <div className="page-stack">
      <div className="page-heading"><div><div className="page-kicker">SDD · DELIVERY WORKFLOW</div><Title level={2}>SDD 工作流</Title><Paragraph type="secondary">跨系统的需求、负责人、阶段、进度和交付健康度。已开发 / 剩余天数按工作流开始与目标日期计算。</Paragraph></div></div>
      <Card>
        <Table loading={loading} rowKey="id" dataSource={requirements} columns={columns} pagination={{ pageSize: 10, showSizeChanger: false }} />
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
  const payload = snapshot?.payload || null;
  const current = snapshots.find((item) => item.version === version);
  const modules = payload?.modules || [];
  const endpoints = payload?.endpoints || [];
  const risks = payload?.risks || [];
  const conventions = payload?.conventions;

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

  const workflowTab = <Card>
    {payload?.comet?.detected ? <Descriptions column={2}><Descriptions.Item label="工作流">Comet / SDD</Descriptions.Item><Descriptions.Item label="规范数量">{payload.comet.specs}</Descriptions.Item><Descriptions.Item label="产物目录">{payload.comet.location || '—'}</Descriptions.Item><Descriptions.Item label="需求映射">由插件端维护</Descriptions.Item></Descriptions> : <Empty description="这个项目还没有工作流产物" />}
  </Card>;

  return (
    <div className="page-stack">
      <Button type="link" onClick={onBack} className="back-button">← 返回项目列表</Button>
      <Card>
        <div className="detail-head">
          <div>
            <Space size={6} wrap><Tag color="blue">{project.kind}</Tag>{project.stack.slice(0, 4).map((tech) => <Tag key={tech}>{tech}</Tag>)}</Space>
            <Title level={2} style={{ margin: '12px 0 4px' }}>{project.name}</Title>
            <Text type="secondary">{project.owner} · {syncLabel(project)} · 最近同步 {formatTime(project.lastSnapshotAt)}</Text>
          </div>
          <Space>
            <Select value={version} onChange={setVersion} style={{ width: 180 }} placeholder="选择快照" options={snapshots.map((item) => ({ value: item.version, label: `${item.version} · ${formatTime(item.createdAt)}` }))} />
            <Button icon={<ReloadOutlined />} onClick={() => window.location.reload()}>刷新</Button>
          </Space>
        </div>
      </Card>
      {loading ? <Card><Spin /></Card> : <Tabs items={[
        { key: 'overview', label: '概览', children: overview },
        { key: 'modules', label: '系统画像', children: modulesTab },
        { key: 'endpoints', label: '接口清单', children: endpointsTab },
        { key: 'conventions', label: '规范', children: conventionsTab },
        { key: 'wiki', label: '业务 Wiki', children: wikiTab },
        { key: 'workflow', label: '工作流', children: workflowTab },
      ]} />}
    </div>
  );
}

function Shell({ user, onLogout }) {
  const { message: toast } = AntApp.useApp();
  const [projects, setProjects] = useState(demoProjects.map(mapProject));
  const [requirements, setRequirements] = useState([]);
  const [requirementsLoading, setRequirementsLoading] = useState(true);
  const [page, setPage] = useState('overview');
  const [selected, setSelected] = useState(null);
  useEffect(() => {
    request('/api/projects').then((data) => setProjects((data.items || []).map(mapProject))).catch(() => setProjects(demoProjects.map(mapProject)));
    request('/api/requirements').then((data) => setRequirements(data.items || [])).catch(() => {
      const fallback = Object.entries(demoRequirements).flatMap(([projectSlug, items]) => items.map((item) => ({ ...item, projectSlug, projectName: demoProjects.find((project) => project.slug === projectSlug)?.name })));
      setRequirements(fallback);
    }).finally(() => setRequirementsLoading(false));
  }, []);
  const openProject = (project) => { setSelected(project); setPage('detail'); };
  const menuItems = [
    { key: 'overview', icon: <DashboardOutlined />, label: '总览' },
    { key: 'projects', icon: <AppstoreOutlined />, label: '项目接入' },
    { key: 'sdd', icon: <DeploymentUnitOutlined />, label: 'SDD 工作流' },
    { key: 'plugins', icon: <ApiOutlined />, label: '插件管理' },
    { key: 'settings', icon: <SettingOutlined />, label: '设置' },
  ];
  const currentPage = page === 'detail' ? 'projects' : page;
  const titles = { overview: '总览', projects: '项目接入', sdd: 'SDD 工作流', plugins: '插件管理', settings: '设置', detail: selected?.name || '项目详情' };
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
          {page === 'overview' && <Dashboard projects={projects} requirements={requirements} onOpen={openProject} onNavigate={setPage} />}
          {page === 'projects' && <ProjectsPage projects={projects} onOpen={openProject} />}
          {page === 'sdd' && <SddPage requirements={requirements} projects={projects} loading={requirementsLoading} />}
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
