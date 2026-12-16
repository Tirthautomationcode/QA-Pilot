import { spawn } from 'node:child_process';
import { copyFile, mkdir, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { AiUnavailableError, estimateTokens, type AIProvider, type AiReply } from '../provider';

const isWindows = process.platform === 'win32';

interface Run {
  code: number | null;
  out: string;
  err: string;
}

/** Runs `claude` with the prompt on stdin (no shell quoting problems, no argument length limit). */
function runClaude(args: string[], stdin: string, cwd: string, signal: AbortSignal): Promise<Run> {
  return new Promise((resolve, reject) => {
    // claude is a .cmd shim on Windows, which Node only starts through a shell. All args are fixed tokens.
    const child = spawn('claude', args, { cwd, shell: isWindows, windowsHide: true, signal });
    let out = '';
    let err = '';
    child.stdout.on('data', (d: Buffer) => (out += d.toString('utf8')));
    child.stderr.on('data', (d: Buffer) => (err += d.toString('utf8')));
    child.on('error', reject);
    child.on('close', (code) => resolve({ code, out, err }));
    child.stdin.on('error', () => undefined);
    child.stdin.end(stdin);
  });
}

interface CliJson {
  result?: unknown;
  is_error?: boolean;
  usage?: { input_tokens?: number; output_tokens?: number };
}

/** Pulls the model's text out of `--output-format json`. */
export function parseCliOutput(out: string): { text: string; tokens: number } {
  const json = JSON.parse(out) as CliJson | CliJson[];
  const last = Array.isArray(json) ? json[json.length - 1] : json;
  if (!last || last.is_error || typeof last.result !== 'string')
    throw new Error(
      typeof last?.result === 'string' ? last.result : 'Claude CLI returned an error',
    );
  const u = last.usage;
  return { text: last.result, tokens: (u?.input_tokens ?? 0) + (u?.output_tokens ?? 0) };
}

/**
 * Uses the Claude Code login already on this machine. Only the Read tool is enabled, and only inside
 * a private temp folder that holds the screenshots for that one call.
 */
export function createClaudeCliProvider(): AIProvider {
  return {
    id: 'claude-cli',
    label: 'Claude (local Claude Code CLI)',
    async complete(req, signal): Promise<AiReply> {
      const root = await mkdtemp(path.join(tmpdir(), 'qa-pilot-ai-'));
      try {
        const images = path.join(root, 'images');
        await mkdir(images);
        const body = [req.system, '', req.prompt].join('\n');
        const args = [
          '-p',
          '--output-format',
          'json',
          '--tools',
          'Read',
          '--no-session-persistence',
          '--max-turns',
          '6',
        ];
        if (req.imagePaths?.length) args.push('--add-dir', `"${images}"`);
        const text = req.imagePaths?.length ? await stage(req.imagePaths, images, body) : body;
        const r = await runClaude(args, text, root, signal);
        if (r.code !== 0 && !r.out.trim())
          throw new AiUnavailableError(`Claude CLI failed: ${r.err.trim().slice(0, 200)}`);
        const parsed = parseCliOutput(r.out);
        return { text: parsed.text, tokens: parsed.tokens || estimateTokens(body, parsed.text) };
      } finally {
        await rm(root, { recursive: true, force: true }).catch(() => undefined);
      }
    },
  };
}

/** Copies screenshots into the private folder and points the prompt at the copies. */
async function stage(files: string[], dir: string, body: string): Promise<string> {
  const lines: string[] = [];
  for (const [i, f] of files.entries()) {
    const dest = path.join(dir, `S${i + 1}${path.extname(f) || '.png'}`);
    await copyFile(f, dest);
    lines.push(`S${i + 1}: ${dest}`);
  }
  return `${body}\n\nScreenshots (read each file with the Read tool):\n${lines.join('\n')}`;
}

/**
 * Startup check: the command exists and is logged in. Returns a reason when it is not usable.
 * One tiny call, because a logged-out CLI only fails when it actually talks to the API.
 */
export async function checkClaudeCli(): Promise<{ ok: true } | { ok: false; reason: string }> {
  const dir = await mkdtemp(path.join(tmpdir(), 'qa-pilot-ai-check-'));
  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(), 90_000);
  try {
    const r = await runClaude(
      [
        '-p',
        '--output-format',
        'json',
        '--tools',
        'Read',
        '--no-session-persistence',
        '--max-turns',
        '1',
      ],
      'Reply with the single word OK.',
      dir,
      ac.signal,
    );
    if (r.code !== 0 && !r.out.trim())
      return {
        ok: false,
        reason: `the claude command failed (${r.err.trim().slice(0, 120) || 'no output'})`,
      };
    parseCliOutput(r.out);
    return { ok: true };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    return {
      ok: false,
      reason: /ENOENT|not found|not recognized/i.test(msg)
        ? 'the claude command was not found'
        : /log ?in|auth/i.test(msg)
          ? 'Claude Code is not logged in'
          : `the claude check failed (${msg.slice(0, 120)})`,
    };
  } finally {
    clearTimeout(timer);
    await rm(dir, { recursive: true, force: true }).catch(() => undefined);
  }
}
