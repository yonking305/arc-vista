import { scanDocumentWorkflow, signatureCount } from '../document.js';

export const GENERIC_ROOTS = ['.comet/changes', 'docs/comet/changes', 'openspec/changes', 'docs/openspec/changes'];

const CUSTOM_ARTIFACTS = [
  { file: 'brief.md', key: 'brief', label: '需求简报' },
  { file: 'proposal.md', key: 'proposal', label: '变更提案' },
  { file: 'tasks.md', key: 'tasks', label: '任务清单' },
  { file: 'spec.md', key: 'spec', label: '规格' },
  { file: 'verification.md', key: 'verification', label: '验收报告' },
];

async function claimsCustom(projectRoot, changeDir) {
  return (await signatureCount(projectRoot, changeDir)) >= 2;
}

export async function scanGeneric(root, options = {}) {
  return scanDocumentWorkflow(root, options, {
    workflow: 'custom',
    workflowLabel: '自定义',
    roots: GENERIC_ROOTS,
    artifacts: CUSTOM_ARTIFACTS,
    includeBrief: true,
    claim: claimsCustom,
  });
}
