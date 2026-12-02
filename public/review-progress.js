// Older deployments, saved sheets and scans without notes still return ordinary JSON.
export async function readScan(response, progress) {
  if (!response.headers.get('content-type')?.includes('application/x-ndjson')) return response.json();
  const reader = response.body.getReader(), decoder = new TextDecoder();
  let pending = '', sheet;
  function record(line) {
    if (!line.trim()) return;
    const event = JSON.parse(line);
    if (event.type === 'progress' && Array.isArray(event.agents)) progress(event.agents);
    if (event.type === 'sheet') sheet = event.sheet;
    if (event.type === 'error') throw new Error(event.message);
  }
  try {
    while (true) {
      const {done, value} = await reader.read();
      if (done) break;
      pending += decoder.decode(value, {stream:true});
      const lines = pending.split('\n');
      pending = lines.pop();
      for (const line of lines) record(line);
    }
    record(pending + decoder.decode());
  } finally { reader.releaseLock(); }
  if (!Array.isArray(sheet?.pages)) throw new Error('The connection closed before the sheet arrived. Try the scan again.');
  return sheet;
}

// The hosted scan first emits a timeline once both viewport measurements have returned.
export function scanMilestone(agents) {
  const reviewer = agents.find(step => step.agent === 'Evidence Reviewer');
  if (reviewer) return reviewer.status === 'running' ? 2 : 3;
  return agents.length && agents.every(step => step.status !== 'running') ? 2 : 1;
}

export function reviewProgress(agents) {
  const running = new Set(agents.filter(a => a.status==='running').map(a => a.agent));
  if (running.has('Evidence Reviewer')) return 'Reviewer · Checking each note against its sources…';
  if (running.has('Visual Identity Analyst') && running.has('Layout Analyst')) return 'Both analysts · Reading colors, type and layout…';
  if (running.has('Visual Identity Analyst')) return 'Color & type analyst · Picking measured samples…';
  if (running.has('Layout Analyst')) return 'Layout analyst · Looking for a layout detail…';
  return agents.length ? 'Preparing your sheet…' : 'Measurements ready…';
}

export const agentRoles = {
  'Visual Identity Analyst':'Color & type analyst',
  'Layout Analyst':'Layout analyst',
  'Evidence Reviewer':'Evidence reviewer',
  'Sheet Guide':'Sheet guide'
};

export function reviewSummary(decisions, saved) {
  if (!decisions.length) return (saved ? 'Saved run' : 'Live run')+' · No notes to review';
  const counts = verdict => decisions.filter(item => item.verdict === verdict).length;
  const parts = [saved ? 'Saved review' : 'Live review', counts('approved')+' approved'];
  for (const verdict of ['rejected','unreviewed']) if (counts(verdict)) parts.push(counts(verdict)+' '+verdict);
  return parts.join(' · ');
}

export function stepDescription(step, decisions) {
  const name = agentRoles[step.agent] || step.agent;
  if (step.status==='failed') return name+' · Could not finish';
  if (step.status!=='done' || !Array.isArray(decisions)) return name+' · '+step.status;
  const count = step.agent==='Evidence Reviewer' ? decisions.filter(c=>c.verdict!=='unreviewed').length :
    decisions.filter(c=>c.agent===step.agent).length;
  const amount = count+(count===1?' note':' notes');
  return name+' · '+(step.agent==='Evidence Reviewer' ? 'Checked '+amount : 'Sent '+amount+' for review');
}
