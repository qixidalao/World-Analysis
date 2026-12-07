/* Device/host shell execution. Disabled by default; enabled with ROU_MCP_ALLOW_TERM=1.
 * Host execution additionally requires ROU_MCP_ALLOW_HOST_TERM=1. */
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { RouError, clampInt, nowIso, truncate } from './util.mjs';

const OUTPUT_LIMIT = 256 * 1024;

function collector() {
  let text = '';
  let truncated = false;
  return {
    push(chunk) {
      if (text.length >= OUTPUT_LIMIT) {
        truncated = true;
        return;
      }
      const s = chunk.toString('utf8');
      const room = OUTPUT_LIMIT - text.length;
      if (s.length > room) {
        text += s.slice(0, room);
        truncated = true;
      } else {
        text += s;
      }
    },
    get value() {
      return { text, truncated };
    },
  };
}

export class TermManager {
  constructor({ adb, allow = false, allowHost = false } = {}) {
    this.adb = adb;
    this.allow = allow;
    this.allowHost = allowHost;
    this.jobs = new Map();
  }

  enabled(target = 'device') {
    if (!this.allow) return false;
    if (target === 'host') return this.allowHost;
    return true;
  }

  guard(target = 'device') {
    if (!this.allow) {
      throw new RouError(
        'E_TERM_DISABLED',
        'term/exec is disabled; restart the adapter with ROU_MCP_ALLOW_TERM=1 to enable it',
        { status: 403 }
      );
    }
    if (!['device', 'host'].includes(target)) {
      throw new RouError('E_BAD_REQUEST', 'target must be "device" or "host"', { status: 400 });
    }
    if (target === 'host' && !this.allowHost) {
      throw new RouError(
        'E_TERM_DISABLED',
        'host execution is disabled; restart with ROU_MCP_ALLOW_HOST_TERM=1 to enable it',
        { status: 403 }
      );
    }
  }

  async command(target, cmd) {
    if (target === 'device') {
      const serial = await this.adb.resolveSerial();
      return {
        file: this.adb.adbPath,
        args: ['-s', serial, 'shell', cmd],
        label: `adb shell ${cmd}`,
      };
    }
    if (process.platform === 'win32') {
      return {
        file: process.env.ROU_MCP_HOST_SHELL || 'powershell.exe',
        args: ['-NoProfile', '-NonInteractive', '-Command', cmd],
        label: cmd,
      };
    }
    return { file: process.env.ROU_MCP_HOST_SHELL || '/bin/sh', args: ['-lc', cmd], label: cmd };
  }

  #spawn(target, cmd, onClose) {
    return this.command(target, cmd).then(({ file, args }) => {
      const stdout = collector();
      const stderr = collector();
      const child = spawn(file, args, { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
      child.stdout.on('data', (c) => stdout.push(c));
      child.stderr.on('data', (c) => stderr.push(c));
      const done = new Promise((resolve) => {
        let settled = false;
        const finish = (payload) => {
          if (settled) return;
          settled = true;
          resolve(payload);
        };
        child.on('error', (e) => {
          const hint = e && e.code === 'EPERM'
            ? ' (sandbox blocked piped stdio; run the adapter outside a stdio-restricted sandbox)'
            : '';
          finish({ error: e, message: `${e && e.message || e}${hint}`, stdout: stdout.value, stderr: stderr.value });
        });
        child.on('close', (code, signal) => {
          finish({ code, signal, stdout: stdout.value, stderr: stderr.value });
        });
        if (onClose) onClose(child);
      });
      return { child, done, file, label: `${file} ${args.join(' ')}` };
    });
  }

  async exec({ cmd, target = 'device', timeoutMs = 30000 } = {}) {
    this.guard(target);
    if (!cmd || typeof cmd !== 'string') {
      throw new RouError('E_BAD_REQUEST', 'cmd must be a non-empty string', { status: 400 });
    }
    const timeout = clampInt(timeoutMs, 1000, 120000, 30000);
    const startedAt = Date.now();
    const { child, done, label } = await this.#spawn(target, cmd);
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      try { child.kill(); } catch (e) { /* ignore */ }
    }, timeout);
    const result = await done;
    clearTimeout(timer);
    const durationMs = Date.now() - startedAt;
    if (result.error) {
      throw new RouError('E_TERM', `failed to start shell: ${result.message}`, { status: 502 });
    }
    if (timedOut) {
      throw new RouError('E_TIMEOUT', `command timed out after ${timeout}ms`, {
        status: 504,
        details: {
          target,
          cmd,
          stdout: truncate(result.stdout.text, 8000),
          stderr: truncate(result.stderr.text, 8000),
        },
      });
    }
    return {
      target,
      cmd,
      label,
      exitCode: result.code,
      signal: result.signal,
      stdout: result.stdout.text,
      stderr: result.stderr.text,
      stdoutTruncated: result.stdout.truncated,
      stderrTruncated: result.stderr.truncated,
      durationMs,
    };
  }

  async startJob({ cmd, target = 'device' } = {}) {
    this.guard(target);
    if (!cmd || typeof cmd !== 'string') {
      throw new RouError('E_BAD_REQUEST', 'cmd must be a non-empty string', { status: 400 });
    }
    const id = `job_${randomUUID().slice(0, 8)}`;
    const startedAt = Date.now();
    const job = {
      id,
      target,
      cmd,
      status: 'running',
      exitCode: null,
      signal: null,
      startedAt,
      startedAtIso: nowIso(),
      endedAt: null,
      durationMs: null,
      stdout: null,
      stderr: null,
      child: null,
    };
    this.jobs.set(id, job);
    const { child, done, label } = await this.#spawn(target, cmd);
    job.label = label;
    job.child = child;
    done.then((result) => {
      job.status = result.error ? 'error' : 'exited';
      job.exitCode = result.error ? null : result.code;
      job.signal = result.error ? null : result.signal;
      job.stdout = result.stdout;
      job.stderr = result.stderr;
      if (result.error) job.error = result.message;
      job.endedAt = Date.now();
      job.durationMs = job.endedAt - startedAt;
      job.child = null;
      /* keep at most 50 finished jobs in memory */
      const finished = [...this.jobs.values()].filter((j) => j.status !== 'running');
      if (finished.length > 50) {
        finished
          .sort((a, b) => (a.endedAt || 0) - (b.endedAt || 0))
          .slice(0, finished.length - 50)
          .forEach((j) => this.jobs.delete(j.id));
      }
    });
    return this.publicJob(job);
  }

  publicJob(job, { includeOutput = false } = {}) {
    const out = {
      id: job.id,
      target: job.target,
      cmd: job.cmd,
      status: job.status,
      exitCode: job.exitCode,
      signal: job.signal,
      startedAt: job.startedAtIso,
      endedAt: job.endedAt ? new Date(job.endedAt).toISOString() : null,
      durationMs: job.durationMs,
      running: job.status === 'running',
    };
    if (job.error) out.error = job.error;
    if (job.status !== 'running') {
      out.stdoutBytes = job.stdout ? job.stdout.text.length : 0;
      out.stderrBytes = job.stderr ? job.stderr.text.length : 0;
      out.stdoutTruncated = !!(job.stdout && job.stdout.truncated);
      out.stderrTruncated = !!(job.stderr && job.stderr.truncated);
      if (includeOutput) {
        out.stdout = job.stdout ? job.stdout.text : '';
        out.stderr = job.stderr ? job.stderr.text : '';
      } else {
        out.stdoutPreview = job.stdout ? job.stdout.text.slice(-300) : '';
      }
    }
    return out;
  }

  listJobs() {
    return [...this.jobs.values()]
      .sort((a, b) => b.startedAt - a.startedAt)
      .map((j) => this.publicJob(j));
  }

  getJob(id) {
    const job = this.jobs.get(id);
    if (!job) throw new RouError('E_NOT_FOUND', `job not found: ${id}`, { status: 404 });
    return this.publicJob(job, { includeOutput: true });
  }

  killJob(id) {
    const job = this.jobs.get(id);
    if (!job) throw new RouError('E_NOT_FOUND', `job not found: ${id}`, { status: 404 });
    if (job.child) {
      try { job.child.kill(); } catch (e) { /* ignore */ }
      job.status = 'killed';
      job.endedAt = Date.now();
      job.durationMs = job.endedAt - job.startedAt;
      job.child = null;
    }
    return this.publicJob(job);
  }

  closeAll() {
    for (const job of this.jobs.values()) {
      if (job.child) {
        try { job.child.kill(); } catch (e) { /* ignore */ }
      }
    }
  }
}
