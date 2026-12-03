const TIME_ZONE = 'Asia/Shanghai';
const DAY_MS = 24 * 60 * 60 * 1000;
const MONTH_COUNT = 6;
const STANDARD_STATUSES = ['active', 'archived'];

const monthFormatter = new Intl.DateTimeFormat('en-CA', {
  timeZone: TIME_ZONE,
  year: 'numeric',
  month: '2-digit',
});

function toDate(value) {
  if (value == null || value === '') return null;
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

function monthKeyFor(value) {
  const date = toDate(value);
  return date ? monthFormatter.format(date) : null;
}

function shiftMonth(key, offset) {
  const [year, month] = key.split('-').map(Number);
  return monthFormatter.format(new Date(Date.UTC(year, month - 1 + offset, 1)));
}

function monthLabel(key) {
  return `${Number(key.slice(5, 7))} 月`;
}

function lastMonths(now, count) {
  const current = monthKeyFor(now);
  if (!current) return [];
  const keys = [];
  for (let offset = count - 1; offset >= 0; offset -= 1) keys.push(shiftMonth(current, -offset));
  return keys;
}

function roundTenth(value) {
  return Math.round(value * 10) / 10;
}

function groupCount(items, keyOf) {
  const counts = new Map();
  for (const item of items) {
    const key = keyOf(item);
    if (key == null) continue;
    counts.set(key, (counts.get(key) || 0) + 1);
  }
  return counts;
}

export function buildWorkflowMetrics(changes, now = new Date()) {
  const list = (Array.isArray(changes) ? changes : []).filter(Boolean);
  const at = toDate(now) || new Date();
  const current = monthKeyFor(at);
  const previous = current ? shiftMonth(current, -1) : null;
  const monthKeys = lastMonths(at, MONTH_COUNT);

  const startedByMonth = groupCount(list, (change) => monthKeyFor(change.createdAt));
  const completedByMonth = groupCount(list, (change) => monthKeyFor(change.completedAt));

  const startedThisMonth = current ? startedByMonth.get(current) || 0 : 0;
  const completedThisMonth = current ? completedByMonth.get(current) || 0 : 0;

  const months = monthKeys.map((month) => ({
    month,
    label: monthLabel(month),
    started: startedByMonth.get(month) || 0,
    completed: completedByMonth.get(month) || 0,
  }));

  const byWorkflow = [...new Set(list.map((change) => change.workflow).filter(Boolean))]
    .map((workflow) => {
      const scoped = list.filter((change) => change.workflow === workflow);
      return {
        workflow,
        active: scoped.filter((change) => change.status === 'active').length,
        archived: scoped.filter((change) => change.status === 'archived').length,
      };
    })
    .sort((left, right) => (right.active + right.archived) - (left.active + left.archived) || left.workflow.localeCompare(right.workflow));

  const phaseCounts = groupCount(list, (change) => change.phase || null);
  const byPhase = [...phaseCounts.entries()]
    .map(([phase, count]) => ({ phase, count }))
    .sort((left, right) => right.count - left.count || left.phase.localeCompare(right.phase));

  const cycles = list
    .filter((change) => change.status === 'archived')
    .map((change) => {
      const start = toDate(change.createdAt);
      const end = toDate(change.completedAt);
      return start && end ? (end.getTime() - start.getTime()) / DAY_MS : null;
    })
    .filter((value) => value != null && value >= 0);
  const avgCycleDays = cycles.length ? roundTenth(cycles.reduce((sum, value) => sum + value, 0) / cycles.length) : null;
  const sortedCycles = [...cycles].sort((left, right) => left - right);
  const medianCycleDays = sortedCycles.length
    ? roundTenth(sortedCycles.length % 2 === 1
      ? sortedCycles[(sortedCycles.length - 1) / 2]
      : (sortedCycles[sortedCycles.length / 2 - 1] + sortedCycles[sortedCycles.length / 2]) / 2)
    : null;

  const acceptanceTotals = list.reduce((totals, change) => {
    const acceptance = change.acceptance || {};
    totals.total += Number(acceptance.total) || 0;
    totals.passed += Number(acceptance.passed) || 0;
    return totals;
  }, { total: 0, passed: 0 });
  const acceptanceRate = acceptanceTotals.total > 0
    ? Math.round((acceptanceTotals.passed / acceptanceTotals.total) * 100)
    : null;

  const targeted = list
    .filter((change) => change.status === 'archived')
    .map((change) => ({ target: toDate(change.targetAt), completed: toDate(change.completedAt) }))
    .filter((entry) => entry.target && entry.completed);
  const onTimeRate = targeted.length
    ? Math.round((targeted.filter((entry) => entry.completed.getTime() <= entry.target.getTime()).length / targeted.length) * 100)
    : null;

  const blocked = list.filter((change) => change.status === 'active' && (
    (Array.isArray(change.blockers) && change.blockers.length > 0) || Boolean(change.blockedReason)
  )).length;
  const overdue = list.filter((change) => {
    if (change.status !== 'active') return false;
    const target = toDate(change.targetAt);
    return target ? target.getTime() < at.getTime() : false;
  }).length;

  const statusCounts = groupCount(list, (change) => (STANDARD_STATUSES.includes(change.status) ? change.status : null));

  return {
    active: statusCounts.get('active') || 0,
    archived: statusCounts.get('archived') || 0,
    startedThisMonth,
    completedThisMonth,
    netThisMonth: startedThisMonth - completedThisMonth,
    previousMonth: {
      started: previous ? startedByMonth.get(previous) || 0 : 0,
      completed: previous ? completedByMonth.get(previous) || 0 : 0,
    },
    delta: {
      started: startedThisMonth - (previous ? startedByMonth.get(previous) || 0 : 0),
      completed: completedThisMonth - (previous ? completedByMonth.get(previous) || 0 : 0),
    },
    acceptanceRate,
    blocked,
    overdue,
    avgCycleDays,
    medianCycleDays,
    onTimeRate,
    byWorkflow,
    byPhase,
    months,
  };
}
