import { writeSnapshot } from './artifacts.js';

export async function mergeModuleResults({ root, project, scan, version, results, partial = false }) {
  const moduleAgents = Object.fromEntries(Object.entries(results).map(([id, result]) => [id, {
    status: result.status,
    summary: result.summary,
    facts: result.facts,
    factsHash: result.factsHash,
    findings: result.findings,
    evidence: result.evidence,
    error: result.error || null,
  }]));
  const mergedScan = {
    ...scan,
    summary: results.overview?.summary || scan.summary,
    counts: {
      ...scan.counts,
      endpoints: results.endpoints?.facts?.endpoints?.length ?? scan.counts.endpoints,
    },
  };
  const written = await writeSnapshot({ root, project, scan: mergedScan, version, moduleAgents, partial });
  return { snapshot: written.snapshot, file: written.file };
}
