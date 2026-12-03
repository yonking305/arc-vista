import { hasStateFile, scanDocumentWorkflow } from '../document.js';

export const CLASSIC_ROOTS = ['docs/openspec/changes', 'openspec/changes'];

const CLASSIC_ARTIFACTS = [
  { file: 'proposal.md', key: 'proposal', label: '变更提案' },
  { file: 'design.md', key: 'design', label: '技术设计' },
  { file: 'tasks.md', key: 'tasks', label: '任务清单' },
  { file: 'spec.md', key: 'spec', label: '规格' },
  { file: 'verification.md', key: 'verification', label: '验收报告' },
];

export async function scanClassic(root, options = {}) {
  return scanDocumentWorkflow(root, options, {
    workflow: 'classic',
    workflowLabel: 'Classic',
    roots: CLASSIC_ROOTS,
    artifacts: CLASSIC_ARTIFACTS,
    includeBrief: false,
    claim: hasStateFile,
  });
}
