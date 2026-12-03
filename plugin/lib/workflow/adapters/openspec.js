import { hasOpenSpecDocs, hasStateFile, scanDocumentWorkflow } from '../document.js';

export const OPENSPEC_ROOTS = ['openspec/changes', 'docs/openspec/changes'];

const OPENSPEC_ARTIFACTS = [
  { file: 'proposal.md', key: 'proposal', label: '变更提案' },
  { file: 'design.md', key: 'design', label: '技术设计' },
  { file: 'tasks.md', key: 'tasks', label: '任务清单' },
  { file: 'spec.md', key: 'spec', label: '规格' },
  { file: 'verification.md', key: 'verification', label: '验收报告' },
];

async function claimsOpenSpec(projectRoot, changeDir) {
  if (await hasStateFile(projectRoot, changeDir)) return false;
  return hasOpenSpecDocs(projectRoot, changeDir);
}

export async function scanOpenSpec(root, options = {}) {
  return scanDocumentWorkflow(root, options, {
    workflow: 'openspec',
    workflowLabel: 'OpenSpec',
    roots: OPENSPEC_ROOTS,
    artifacts: OPENSPEC_ARTIFACTS,
    includeBrief: false,
    claim: claimsOpenSpec,
  });
}
