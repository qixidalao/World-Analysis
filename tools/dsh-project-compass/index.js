import { execFile } from 'node:child_process'
import { existsSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { basename, join, resolve } from 'node:path'

export const name = 'project-compass'
export const inject = ['tools', 'systemPrompt']

const MUTATING = /^(write|edit|pwsh|bash|apply_patch|multi_edit|notebook_edit)$/

const DEFAULT_GUIDE = [
  '## Project compass',
  'Before any write/edit/bash/pwsh that can change files, call `project_compass` with action=before and the paths you expect to touch.',
  'After the change, call it with action=after and the paths actually touched, then run `project_audit` if the project provides one.',
  'The project profile is `.dsh/project-compass.json`; it defines nodes, mirror rules, legacy identifiers, and the audit command. Do not assume another project’s brand or paths.',
  'A change is not complete until the walk-back checklist has no missing mirror and the project audit passes (or its absence is reported).',
].join('\n')

function profilePath(config, root) {
  return join(root, config.profileFile || '.dsh/project-compass.json')
}

async function loadProfile(config, root) {
  const p = profilePath(config, root)
  if (!existsSync(p)) return { name: basename(root), rules: [], legacy: [], auditScript: null }
  try {
    const data = JSON.parse(await readFile(p, 'utf8'))
    return {
      name: String(data.name || basename(root)),
      rules: Array.isArray(data.rules) ? data.rules : [],
      legacy: Array.isArray(data.legacy) ? data.legacy : [],
      auditScript: data.auditScript || null,
      mindmap: data.mindmap || null,
      auditShell: data.auditShell || null,
      extra: data.extra || [],
    }
  } catch (e) {
    return { name: basename(root), rules: [], legacy: [], auditScript: null, error: String(e.message || e) }
  }
}

function classify(profile, paths) {
  const hits = []
  for (const rule of profile.rules || []) {
    const re = new RegExp(rule.match || '$^')
    if ((paths || []).some(p => re.test(String(p).replace(/\\/g, '/')))) {
      hits.push(rule.node || rule.match)
    }
  }
  return [...new Set(hits)]
}

function shellFor(script) {
  const s = String(script).toLowerCase()
  if (s.endsWith('.ps1')) return { cmd: 'powershell.exe', args: ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File'] }
  if (s.endsWith('.sh')) return { cmd: 'sh', args: [] }
  if (s.endsWith('.js') || s.endsWith('.mjs')) return { cmd: process.execPath, args: [] }
  return { cmd: script, args: [] }
}

function runAudit(config, root, profile) {
  if (!profile.auditScript) return Promise.resolve('No auditScript configured in ' + profilePath(config, root))
  const script = resolve(root, profile.auditScript)
  if (!existsSync(script)) return Promise.resolve('Audit script not found: ' + script)
  const shell = shellFor(script)
  return new Promise(done => {
    execFile(
      shell.cmd,
      [...shell.args, script],
      { cwd: root, timeout: 30000, windowsHide: true, maxBuffer: 2 * 1024 * 1024, encoding: 'utf8' },
      (error, stdout, stderr) => {
        const text = [stdout, stderr].filter(Boolean).join('\n').trim()
        done(error ? (text || 'audit failed') + '\nexit=' + (error.code ?? '?') : (text || 'audit passed with no output'))
      },
    )
  })
}

function guide(profile, paths, after) {
  const nodes = classify(profile, paths)
  const lines = [
    'Project: ' + profile.name,
    (after ? 'walk back' : 'before edit') + ' — touched nodes: ' + (nodes.length ? nodes.join(', ') : 'not classified; pass paths'),
  ]
  if (profile.mindmap) lines.push('mindmap: ' + profile.mindmap)
  if (!after) {
    lines.push('check: which node owns this file, which consumers/crosspoints depend on it, which mirrors must change?')
    if (profile.legacy && profile.legacy.length) lines.push('preserve legacy identifiers: ' + profile.legacy.join(', '))
    lines.push('edit the smallest source of truth first; do not patch a mirror before the source.')
  } else {
    for (const rule of profile.rules || []) {
      if (nodes.includes(rule.node || rule.match)) {
        lines.push('node ' + (rule.node || rule.match) + ': ' + (Array.isArray(rule.mirrors) ? rule.mirrors.join(' / ') : (rule.mirrors || 'no mirror list')))
      }
    }
    if (profile.legacy && profile.legacy.length) lines.push('confirmed legacy identifiers stay unchanged: ' + profile.legacy.join(', '))
    lines.push('run project_audit; report every intentional exception explicitly.')
  }
  for (const x of profile.extra || []) lines.push('- ' + x)
  return lines.join('\n')
}

export function apply(ctx, config = {}) {
  ctx.systemPrompt.section({ name: 'project:compass', order: 950, text: DEFAULT_GUIDE })

  const compass = {
    name: 'project_compass',
    description: 'Get the project node/crosspoint guide before or after changing files. Reads .dsh/project-compass.json and returns the mirror checklist; no project-specific names are hardcoded.',
    parameters: {
      type: 'object',
      properties: {
        action: { type: 'string', enum: ['before', 'after'], description: 'before edit or after mutation' },
        paths: { type: 'array', items: { type: 'string' }, description: 'Expected or actually touched paths' },
        root: { type: 'string', description: 'Project root; defaults to projectRoot config or process cwd' },
      },
      required: ['action'],
      additionalProperties: false,
    },
    output: {
      schema: { type: 'string' },
      render: (_args, value) => [{ type: 'text', text: String(value) }],
    },
    async execute(args) {
      const root = resolve(args.root || config.projectRoot || process.cwd())
      const profile = await loadProfile(config, root)
      return guide(profile, args.paths || [], args.action === 'after')
    },
  }

  const auditTool = {
    name: 'project_audit',
    description: 'Run the audit command declared by the project profile (.dsh/project-compass.json), or report that none is configured.',
    parameters: {
      type: 'object',
      properties: {
        root: { type: 'string', description: 'Project root; defaults to projectRoot config or process cwd' },
      },
      additionalProperties: false,
    },
    output: {
      schema: { type: 'string' },
      render: (_args, value) => [{ type: 'text', text: String(value) }],
    },
    async execute(args) {
      const root = resolve(args.root || config.projectRoot || process.cwd())
      const profile = await loadProfile(config, root)
      return runAudit(config, root, profile)
    },
  }

  ctx.tools.register(compass)
  ctx.tools.register(auditTool)

  const checked = new Set()
  ctx.on('tools/result', (exec, result) => {
    if (exec.name === 'project_compass' && result && !result.isError && exec.agent) checked.add(exec.agent.id)
  })
  ctx.on('tools/pre-execute', async (exec, next) => {
    if (config.strictFirstCheck !== true || !MUTATING.test(exec.name) || !exec.agent) return next()
    if (checked.has(exec.agent.id)) return next()
    return {
      kind: 'deny',
      reason: 'Call project_compass with action=before and the target paths first. This workspace requires a node/crosspoint checkpoint before mutation.',
    }
  })
  ctx.on('tools/post-execute', async (exec, result, next) => {
    if (config.annotateMutatingResults === false || !MUTATING.test(exec.name) || !result || result.isError) return next()
    return {
      kind: 'accept',
      content: [...(result.content || []), { type: 'text', text: '\n\n[Project compass] Mutation accepted. Walk back via project_compass(action=after, paths=...) and run project_audit before declaring done.' }],
    }
  })
}
