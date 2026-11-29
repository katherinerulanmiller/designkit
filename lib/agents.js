// The Clubkit agent pipeline.
//   1. Designer (larger model) drafts the brand kit.
//   2. Code checks: format, kept colors and fonts, measured contrast, fact warnings.
//   3. Critic (smaller, cheaper model) reviews the draft against the brief.
//   4. If the Critic finds high or medium issues, the Designer revises once.
//   5. The Critic re-checks the revision, so the final verdict matches what is shown.
// Every model call is recorded (what was sent, what came back) for the assignment log.
import { getClient, describeError, parseJsonText } from './hopscotch.js';
import { KIT_SCHEMA, CRITIC_SCHEMA, POSTS_SCHEMA, validateKit, validateCritique, validatePosts } from './kit-schema.js';
import { buildKitMessages, buildCriticMessages, buildRevisionMessages, buildArtDirectorMessages, fixedSummaryText } from './prompts.js';
import { contrastReport } from './color.js';

export class StepError extends Error {
  constructor(info) { super(info.message); Object.assign(this, info); }
}

const formatFor = (mode, name, schema) => (mode === 'json_schema'
  ? { type: 'json_schema', json_schema: { name, strict: true, schema } }
  : mode === 'json_object' ? { type: 'json_object' } : undefined);

// One model call. Returns parsed JSON plus a log entry. Throws StepError with a plain message.
export async function callModel({ agent, model, mode, messages, schemaName, schema, maxTokens, steps }) {
  const request = { model, max_tokens: maxTokens, messages };
  const rf = formatFor(mode, schemaName, schema);
  if (rf) request.response_format = rf;
  const step = {
    agent, model, startedAt: new Date().toISOString(),
    sent: { endpoint: 'POST /v1/chat/completions', max_tokens: maxTokens, response_format: rf ? rf.type : 'none', messages },
  };
  steps.push(step);
  const started = Date.now();
  let completion;
  try {
    completion = await getClient().chat.completions.create(request);
  } catch (err) {
    const e = describeError(err);
    step.elapsedMs = Date.now() - started;
    step.received = { ok: false, error: { code: e.code, upstreamStatus: e.upstreamStatus, upstreamMessage: e.upstreamMessage, requestId: e.requestId } };
    throw new StepError({ ...e, agent });
  }
  const choice = completion.choices?.[0];
  step.elapsedMs = Date.now() - started;
  step.received = {
    model: completion.model, finish_reason: choice?.finish_reason, usage: completion.usage ?? null,
    requestId: completion._request_id || null, responseId: completion.id || null, content: choice?.message?.content ?? null,
  };
  if (choice?.finish_reason === 'length') {
    step.received.ok = false;
    throw new StepError({ code: 'INVALID_OUTPUT', httpStatus: 502, agent, message: `The ${agent} response was cut off before it finished.`, hint: 'Try again.', requestId: step.received.requestId });
  }
  try {
    const data = parseJsonText(choice?.message?.content);
    step.received.ok = true;
    return { data, step };
  } catch {
    step.received.ok = false;
    throw new StepError({ code: 'INVALID_OUTPUT', httpStatus: 502, agent, message: `The ${agent} did not return valid JSON.`, hint: 'Try again.', requestId: step.received.requestId });
  }
}

async function design(brief, cfg, steps, messages, agent) {
  const { data, step } = await callModel({
    agent, model: cfg.designer.model, mode: cfg.designer.structuredMode, messages,
    schemaName: 'brand_kit', schema: KIT_SCHEMA, maxTokens: 4000, steps,
  });
  const { errors, warnings } = validateKit(data, brief);
  step.validation = { errors, warnings };
  return { kit: data, errors, warnings, step };
}

async function critique(brief, kit, cfg, steps, agent, codeFlags = []) {
  const measured = contrastReport(kit);
  const { data, step } = await callModel({
    agent, model: cfg.critic.model, mode: cfg.critic.structuredMode,
    messages: buildCriticMessages(brief, kit, measured, fixedSummaryText(brief), cfg.critic.structuredMode, codeFlags),
    schemaName: 'kit_review', schema: CRITIC_SCHEMA, maxTokens: 1500, steps,
  });
  const problems = validateCritique(data);
  step.validation = { errors: problems };
  if (problems.length) throw new StepError({ code: 'INVALID_OUTPUT', httpStatus: 502, agent, message: 'The Critic’s review did not match the review format.', details: problems.join(' | ') });
  // Keep the verdict consistent with the issues, whatever the model said.
  const needsFix = data.issues.some((i) => i.severity !== 'low');
  return { ...data, verdict: needsFix ? 'revise' : 'pass', measured };
}

// ---------- Art Director: post templates for a finished kit ----------
// Returns { posts, warnings, note }. Never throws: post design is optional, the kit stays usable.
export async function runArtDirector(brief, kit, cfg, steps, timeline, onStage = () => {}) {
  const t = { agent: 'Art Director', label: 'Designing your post templates', status: 'running', startedAt: Date.now() };
  timeline.push(t); onStage(timeline);
  const finish = (status, note) => { t.status = status; t.ms = Date.now() - t.startedAt; if (note) t.note = note; onStage(timeline); };
  try {
    const { data, step } = await callModel({
      agent: 'Art Director', model: cfg.designer.model, mode: cfg.designer.structuredMode,
      messages: buildArtDirectorMessages(brief, kit, contrastReport(kit), cfg.designer.structuredMode),
      schemaName: 'post_templates', schema: POSTS_SCHEMA, maxTokens: 3000, steps,
    });
    const { errors, warnings } = validatePosts(data, kit, brief);
    step.validation = { errors, warnings };
    if (errors.length) { finish('failed'); return { posts: null, warnings: [], note: `The post designs didn't pass the format checks (${errors[0]}). Try Redesign posts.` }; }
    finish('done', `${data.templates.length} templates`);
    return { posts: data.templates, warnings, note: null };
  } catch (err) {
    finish('failed');
    return { posts: null, warnings: [], note: `The Art Director couldn't finish (${err.message}). Try Redesign posts.` };
  }
}

// onStage(timeline) lets the caller show progress. Returns { kit, warnings, review, posts, steps, timeline }.
export async function runPipeline(brief, cfg, onStage = () => {}) {
  const { recheck, ...out } = await runKitPipeline(brief, cfg, onStage);
  const [art] = await Promise.all([
    runArtDirector(brief, out.kit, cfg, out.steps, out.timeline, onStage),
    recheck,
  ]);
  return { ...out, posts: art.posts, postWarnings: art.warnings, postNote: art.note };
}

async function runKitPipeline(brief, cfg, onStage) {
  const steps = [];
  const timeline = [];
  const mark = (agent, label) => { const t = { agent, label, status: 'running', startedAt: Date.now() }; timeline.push(t); onStage(timeline); return t; };
  const done = (t, status = 'done', note) => { t.status = status; t.ms = Date.now() - t.startedAt; if (note) t.note = note; onStage(timeline); };

  // 1. Designer drafts
  let t = mark('Designer', 'Drafting your brand kit');
  let draft;
  try {
    draft = await design(brief, cfg, steps, buildKitMessages(brief, cfg.designer.structuredMode), 'Designer');
  } catch (err) { done(t, 'failed'); err.steps = steps; err.timeline = timeline; throw err; }
  if (draft.errors.length) {
    done(t, 'failed');
    throw Object.assign(new StepError({ code: 'INVALID_OUTPUT', httpStatus: 502, agent: 'Designer', message: 'The draft did not match the brand-kit format, so it was not shown.', hint: 'Try again.', details: draft.errors.join(' | ') }), { steps, timeline });
  }
  done(t);

  const review = { criticModel: cfg.critic?.model || null, first: null, final: null, revised: false, notes: [] };
  if (!cfg.critic) {
    review.notes.push(cfg.criticReason || 'The Critic is not set up, so this kit was not reviewed.');
    return { kit: draft.kit, warnings: draft.warnings, review, steps, timeline };
  }

  // 2–3. Critic reviews the draft
  t = mark('Critic', 'Reviewing the draft against your brief');
  try {
    review.first = await critique(brief, draft.kit, cfg, steps, 'Critic', draft.warnings.filter((w) => w.startsWith('Check this detail')));
    done(t, 'done', review.first.verdict === 'pass' ? 'No changes needed' : `${review.first.issues.filter((i) => i.severity !== 'low').length} issue(s) to fix`);
  } catch (err) {
    done(t, 'failed');
    review.notes.push(`The Critic could not finish its review (${err.message}). Showing the unreviewed draft.`);
    return { kit: draft.kit, warnings: draft.warnings, review, steps, timeline };
  }
  if (review.first.verdict === 'pass') {
    review.final = review.first;
    return { kit: draft.kit, warnings: draft.warnings, review, steps, timeline };
  }

  // 4. Designer revises once
  t = mark('Designer', 'Revising based on the review');
  const toFix = review.first.issues.filter((i) => i.severity !== 'low');
  let revision;
  try {
    revision = await design(brief, cfg, steps, buildRevisionMessages(brief, draft.kit, toFix, cfg.designer.structuredMode), 'Designer (revision)');
  } catch (err) {
    done(t, 'failed');
    review.notes.push(`The revision failed (${err.message}). Showing the first draft and its review.`);
    review.final = review.first;
    return { kit: draft.kit, warnings: draft.warnings, review, steps, timeline };
  }
  if (revision.errors.length) {
    done(t, 'failed');
    review.notes.push('The revision did not pass the format checks, so the first draft is shown with its review.');
    review.final = review.first;
    return { kit: draft.kit, warnings: draft.warnings, review, steps, timeline };
  }
  review.revised = true;
  done(t);

  // The revised kit has passed validation. This review records a verdict and cannot
  // change the kit, so the Art Director can use the same revision at the same time.
  const recheckStage = mark('Critic', 'Re-checking the revision');
  const recheck = critique(brief, revision.kit, cfg, steps, 'Critic (re-check)',
    revision.warnings.filter((w) => w.startsWith('Check this detail')))
    .then((result) => {
      review.final = result;
      done(recheckStage, 'done', result.verdict === 'pass' ? 'Looks good' : `${result.issues.filter((i) => i.severity !== 'low').length} issue(s) remain`);
    })
    .catch((err) => {
      done(recheckStage, 'failed');
      review.notes.push(`The re-check could not finish (${err.message}). The revision is shown but was not re-reviewed.`);
    });
  return { kit: revision.kit, warnings: revision.warnings, review, steps, timeline, recheck };
}
