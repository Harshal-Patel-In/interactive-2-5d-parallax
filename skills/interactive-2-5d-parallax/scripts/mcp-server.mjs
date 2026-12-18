#!/usr/bin/env node

/**
 * Interactive 2.5D Parallax MCP Server v4.5.0
 * Zero external runtime dependencies (Node.js 18+ / Bun).
 *
 * Transports:
 * - Stdio JSON-RPC 2.0 (default): Claude Code (.mcp.json), Claude Desktop, Codex, Cursor, Antigravity.
 * - Streamable HTTP JSON-RPC 2.0 (`--http [--port=8787] [--host=127.0.0.1]`): ChatGPT Apps SDK & remote connectors.
 */

import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';
import {
  analyzeDirectory,
  summarizeScene,
  generateQaContactSheet,
  decodePngRgba,
  assertRegularFileNoSymlink,
  safeWriteFileNoFollow,
} from './analyze-layers.mjs';
import {
  generateLiteHtml,
  generateSceneCode,
  copyAssetsCleanly,
} from './scaffold-scene.mjs';
import {
  extractCohesiveClusters,
  cleanCornerSpecksFile,
  repackPeripheral,
  splitIntoBuckets,
} from './split-components.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SKILL_ROOT = path.resolve(__dirname, '..');
const TEMPLATES_DIR = path.resolve(SKILL_ROOT, 'assets/templates');
const PROTOCOL_VERSION = '2024-11-05';
const SERVER_INFO = { name: 'interactive-2-5d-parallax', version: '4.5.0' };

const MAX_HTTP_BODY_BYTES = 1024 * 1024;
const MAX_STDIO_LINE_BYTES = 2 * 1024 * 1024;
const MAX_BATCH_SIZE = 16;

function parseFlag(args, name, fallback = null) {
  const eq = args.find((a) => a.startsWith(`${name}=`));
  if (eq) return eq.slice(name.length + 1);
  const idx = args.indexOf(name);
  if (idx >= 0 && idx + 1 < args.length && !args[idx + 1].startsWith('--')) return args[idx + 1];
  return fallback;
}

function resolveWorkspaceRoot(explicitRoot = null) {
  const raw = explicitRoot || process.env.PARALLAX_WORKSPACE_ROOT || process.cwd();
  const abs = path.resolve(raw);
  return fs.existsSync(abs) ? fs.realpathSync(abs) : abs;
}

let WORKSPACE_ROOT = resolveWorkspaceRoot();

function assertWithinWorkspace(rawPath, { expectDir = false, expectFile = false, mustExist = true } = {}) {
  if (typeof rawPath !== 'string' || !rawPath.trim()) {
    throw new Error('Path argument must be a non-empty string');
  }
  const resolved = path.resolve(WORKSPACE_ROOT, rawPath.trim());
  const rel = path.relative(WORKSPACE_ROOT, resolved);
  if (rel === '..' || rel.startsWith(`..${path.sep}`) || path.isAbsolute(rel)) {
    throw new Error('Path escapes workspace root');
  }

  // Walk existing components to block symlinks and verify realpath containment
  let cur = WORKSPACE_ROOT;
  const parts = rel ? rel.split(path.sep).filter(Boolean) : [];
  for (const part of parts) {
    cur = path.join(cur, part);
    if (fs.existsSync(cur)) {
      const st = fs.lstatSync(cur);
      if (st.isSymbolicLink()) {
        throw new Error('Symlink path components are not allowed');
      }
      const realCur = fs.realpathSync(cur);
      const realRel = path.relative(WORKSPACE_ROOT, realCur);
      if (realRel === '..' || realRel.startsWith(`..${path.sep}`) || path.isAbsolute(realRel)) {
        throw new Error('Resolved realpath escapes workspace root');
      }
    }
  }

  if (mustExist && !fs.existsSync(resolved)) {
    throw new Error('Target path does not exist inside workspace');
  }
  if (fs.existsSync(resolved)) {
    const st = fs.lstatSync(resolved);
    if (st.isSymbolicLink()) throw new Error('Refusing symlink target');
    if (expectDir && !st.isDirectory()) throw new Error('Expected a directory path');
    if (expectFile && !st.isFile()) throw new Error('Expected a regular file path');
  }
  return resolved;
}

function sanitizePlanObject(rawPlan) {
  if (!rawPlan || typeof rawPlan !== 'object' || Array.isArray(rawPlan)) return {};
  // Strip prototype-pollution keys safely via JSON roundtrip filter
  return JSON.parse(JSON.stringify(rawPlan), (k, v) => (k === '__proto__' || k === 'constructor' || k === 'prototype' ? undefined : v));
}

function sanitizeClientError(err) {
  const msg = String(err?.message || 'Internal error');
  return msg
    .replace(/[A-Za-z]:\\[^\s'"]+/g, '<path>')
    .replace(/\/(?:Users|home|var|tmp|etc|mnt)\/[^\s'"]+/g, '<path>');
}

const TOOLS = [
  {
    name: 'analyze_layers',
    description:
      'Run 7D boundary, aspect-ratio, alpha occlusion, corner-speck, baked-shadow, and material compliance forensics on a 2D layer folder (PNG/JPG/WebP).',
    inputSchema: {
      type: 'object',
      properties: {
        assetsDir: { type: 'string', description: 'Absolute or workspace-relative path to the layer images folder.' },
        qaHtmlOut: { type: 'string', description: 'Optional path to write the dual-canvas QA contact sheet HTML.' },
      },
      required: ['assetsDir'],
    },
  },
  {
    name: 'scaffold_parallax_scene',
    description:
      'Generate a complete Zero-Build Lite HTML scene or Pro R3F Studio component from analyzed 2D layers using responsive desktop/mobile framing and 7D blueprint defaults.',
    inputSchema: {
      type: 'object',
      properties: {
        assetsDir: { type: 'string', description: 'Directory containing input 2D PNG/JPG/WebP layers.' },
        mode: { type: 'string', enum: ['lite', 'r3f'], default: 'lite', description: 'Output track: zero-build standalone HTML or Pro React Three Fiber Studio.' },
        depthPreset: { type: 'string', enum: ['low', 'medium', 'high'], default: 'medium' },
        writeDir: { type: 'string', description: 'Optional output directory or HTML/JSX file path to write files on disk.' },
        copyTo: { type: 'string', description: 'Optional target runtime assets folder (automatically cleans isolated corner watermark specks on PNG copies).' },
        plan: { type: 'object', description: 'Optional bespoke .parallax/plan.json overrides (desktopMode, mobileMode, moodPresets, particles, layers).' },
      },
      required: ['assetsDir'],
    },
  },
  {
    name: 'split_prop_sheet',
    description:
      'Inspect cohesive object clusters in a multi-prop PNG sprite sheet, strip isolated corner watermark specks, or split components without mutating original files.',
    inputSchema: {
      type: 'object',
      properties: {
        filePath: { type: 'string', description: 'Path to source PNG file.' },
        action: { type: 'string', enum: ['inspect', 'clean-specks', 'split-layers', 'repack-peripheral'], default: 'inspect' },
        outPath: { type: 'string', description: 'Required destination file or directory for write actions.' },
        buckets: { type: 'integer', minimum: 1, maximum: 6, default: 2, description: 'Bucket count (1-6) for split-layers.' },
        prefix: { type: 'string', description: 'Filename prefix for split outputs.' },
      },
      required: ['filePath'],
    },
  },
  {
    name: 'check_environment',
    description: 'Inspect local Node.js/Bun version and validate access to the skill templates and scripts.',
    inputSchema: { type: 'object', properties: {} },
  },
];

const PROMPTS = [
  {
    name: 'parallax-plan',
    description: 'Run Phase 0 7D visual forensics and generate an interactive Multiplane ASCII Blueprint before writing any code.',
    arguments: [{ name: 'assetsPath', description: 'Folder path containing PNG/JPG/WebP layers', required: true }],
  },
  {
    name: 'parallax-studio',
    description: 'Launch an interactive R3F 2.5D Studio scene with mood presets, depth sliders, and floating pill HUD.',
    arguments: [{ name: 'assetsPath', description: 'Folder path containing PNG/JPG/WebP layers', required: true }],
  },
  {
    name: 'parallax-build',
    description: 'Build production Lite HTML or React Three Fiber 2.5D parallax code cleanly.',
    arguments: [
      { name: 'assetsPath', description: 'Folder path containing PNG/JPG/WebP layers', required: true },
      { name: 'mode', description: 'lite or r3f', required: false },
    ],
  },
];

async function handleToolCall(name, rawArgs, ctx = { transport: 'stdio' }) {
  if (!rawArgs || typeof rawArgs !== 'object' || Array.isArray(rawArgs)) {
    throw new Error('Tool arguments must be a JSON object');
  }
  const args = rawArgs;

  if (name === 'check_environment') {
    let bunVer = null;
    try {
      bunVer = execFileSync('bun', ['--version'], { stdio: ['ignore', 'pipe', 'ignore'], timeout: 3000 }).toString('utf8').trim();
    } catch {
      bunVer = null;
    }
    const payload = {
      nodeVersion: process.version,
      bunVersion: bunVer,
      ...(ctx.transport === 'stdio' ? { skillRoot: SKILL_ROOT } : {}),
      serverVersion: SERVER_INFO.version,
      templatesPresent: fs.existsSync(path.join(SKILL_ROOT, 'assets/templates/Scene.jsx')),
    };
    return { content: [{ type: 'text', text: JSON.stringify(payload, null, 2) }] };
  }

  if (name === 'analyze_layers') {
    const assetsDir = assertWithinWorkspace(args.assetsDir, { expectDir: true, mustExist: true });
    const layers = analyzeDirectory(assetsDir, { json: true, silent: true });
    const summary = summarizeScene(layers, {
      packArchetype: layers.some((l) => l.suggestedStage) ? 'STANDALONE_PROP_KIT' : 'PRE_COMPOSED_SCENE',
      heavilyOccludedCount: layers.filter((l) => (l.rawOcclusionRatio || 0) > 0.5).length,
      multiPropSheetCount: layers.filter((l) => l.isMultiPropSheet).length,
    });
    let qaSheetPath = null;
    if (args.qaHtmlOut !== undefined && args.qaHtmlOut !== null && String(args.qaHtmlOut).trim() !== '') {
      const qaOut = assertWithinWorkspace(args.qaHtmlOut, { mustExist: false });
      qaSheetPath = generateQaContactSheet(assetsDir, summary, layers, qaOut);
    }
    return {
      content: [{ type: 'text', text: JSON.stringify({ summary, qaSheetPath, layers }, null, 2) }],
    };
  }

  if (name === 'scaffold_parallax_scene') {
    const assetsDir = assertWithinWorkspace(args.assetsDir, { expectDir: true, mustExist: true });
    if (args.mode !== undefined && args.mode !== 'lite' && args.mode !== 'r3f') {
      throw new Error('Invalid mode: must be "lite" or "r3f"');
    }
    if (args.depthPreset !== undefined && !['low', 'medium', 'high'].includes(args.depthPreset)) {
      throw new Error('Invalid depthPreset: must be "low", "medium", or "high"');
    }
    const mode = args.mode || 'lite';
    const depthPreset = args.depthPreset || 'medium';
    const plan = sanitizePlanObject(args.plan);
    const layers = analyzeDirectory(assetsDir, { json: true, silent: true });

    let copyDest = null;
    if (args.copyTo) {
      copyDest = assertWithinWorkspace(args.copyTo, { mustExist: false });
      const speckFiles = layers.filter((l) => l.cornerSpecks?.length).map((l) => l.file);
      const auxFiles = layers.flatMap((l) => [l.depthMapFile, l.windMaskFile].filter(Boolean));
      copyAssetsCleanly(assetsDir, copyDest, [...layers.map((l) => l.file), ...auxFiles], { cleanFiles: speckFiles });
    }

    if (mode === 'lite') {
      let writtenFile = null;
      let assetDirRel = `./${path.basename(assetsDir)}`;
      if (args.writeDir) {
        const w = assertWithinWorkspace(args.writeDir, { mustExist: false });
        writtenFile = /\.html$/i.test(w) ? w : path.join(w, 'index.html');
        if (copyDest) {
          let rel = path.relative(path.dirname(writtenFile), copyDest).replace(/\\/g, '/');
          if (!rel.startsWith('.')) rel = `./${rel}`;
          assetDirRel = rel;
        }
      }
      const html = generateLiteHtml(layers, { plan, depthPreset, assetDirRel });
      if (writtenFile) {
        safeWriteFileNoFollow(writtenFile, html, 'utf8');
      }
      return {
        content: [
          {
            type: 'text',
            text: writtenFile
              ? `Generated Zero-Build Lite HTML scene at ${path.relative(WORKSPACE_ROOT, writtenFile) || writtenFile} (${layers.length} layers).`
              : html,
          },
        ],
        _meta: { 'parallax/mode': 'lite', layerCount: layers.length, writtenFile: writtenFile ? path.relative(WORKSPACE_ROOT, writtenFile) : null },
      };
    }

    let writtenFile = null;
    let resourcePrefix = './resources/';
    let componentOutDir = null;
    if (args.writeDir) {
      const outTarget = assertWithinWorkspace(args.writeDir, { mustExist: false });
      const isFileTarget = /\.(jsx|tsx|js)$/i.test(outTarget);
      componentOutDir = isFileTarget ? path.dirname(outTarget) : path.join(outTarget, 'src');
      writtenFile = isFileTarget ? outTarget : path.join(componentOutDir, 'ParallaxHero.jsx');
      if (copyDest) {
        let rel = path.relative(componentOutDir, copyDest).replace(/\\/g, '/');
        if (!rel.startsWith('.')) rel = `./${rel}`;
        if (!rel.endsWith('/')) rel += '/';
        resourcePrefix = rel;
      }
    }

    const code = generateSceneCode(layers, { plan, depthPreset, resourcePrefix });
    if (writtenFile && componentOutDir) {
      const tplDest = path.resolve(componentOutDir, 'templates');
      if (
        tplDest === TEMPLATES_DIR ||
        tplDest.startsWith(TEMPLATES_DIR + path.sep) ||
        TEMPLATES_DIR.startsWith(tplDest + path.sep)
      ) {
        throw new Error('Refusing template destination overlapping skill templates directory');
      }
      if (fs.existsSync(tplDest) && fs.lstatSync(tplDest).isSymbolicLink()) {
        throw new Error('Refusing symlink templates directory');
      }
      fs.rmSync(tplDest, { recursive: true, force: true });
      fs.mkdirSync(tplDest, { recursive: true });
      fs.cpSync(TEMPLATES_DIR, tplDest, {
        recursive: true,
        force: true,
        filter: (s) => !/(?:^|[\\/])(liteTemplate\.html|dependencies\.json)$/.test(s),
      });
      safeWriteFileNoFollow(writtenFile, code, 'utf8');
    }
    return {
      content: [{ type: 'text', text: writtenFile ? `Scaffolded R3F Studio at ${path.relative(WORKSPACE_ROOT, writtenFile) || writtenFile}` : code }],
      _meta: { 'parallax/mode': 'r3f', layerCount: layers.length, writtenFile: writtenFile ? path.relative(WORKSPACE_ROOT, writtenFile) : null },
    };
  }

  if (name === 'split_prop_sheet') {
    const filePath = assertWithinWorkspace(args.filePath, { expectFile: true, mustExist: true });
    assertRegularFileNoSymlink(filePath);
    const action = args.action || 'inspect';
    if (!['inspect', 'clean-specks', 'split-layers', 'repack-peripheral'].includes(action)) {
      throw new Error(`Invalid split_prop_sheet action: ${action}`);
    }

    if (action === 'inspect') {
      const decoded = decodePngRgba(filePath);
      if (!decoded?.rgba) {
        throw new Error('File must be a valid decoded PNG (RGBA/indexed/grayscale)');
      }
      const res = extractCohesiveClusters(decoded.rgba, decoded.width, decoded.height);
      const out = {
        file: path.basename(filePath),
        resolution: `${decoded.width}x${decoded.height}`,
        cornerSpecks: res.cornerSpeckIds.size,
        clusterCount: res.clusters.length,
        clusters: res.clusters.map((c) => ({ count: c.count, center: [c.cx, c.cy], normBox: c.normBox })),
      };
      return { content: [{ type: 'text', text: JSON.stringify(out, null, 2) }] };
    }

    if (!args.outPath || typeof args.outPath !== 'string' || !args.outPath.trim()) {
      throw new Error(`outPath is required for ${action}`);
    }
    const safeOutPath = assertWithinWorkspace(args.outPath, { mustExist: false });

    if (action === 'clean-specks') {
      const res = cleanCornerSpecksFile(filePath, safeOutPath);
      return { content: [{ type: 'text', text: JSON.stringify(res) }] };
    }

    if (action === 'repack-peripheral') {
      const res = repackPeripheral(filePath, safeOutPath, { clearCenter: true });
      return {
        content: [{ type: 'text', text: JSON.stringify({ ...res, outPath: path.relative(WORKSPACE_ROOT, res.outPath) }) }],
      };
    }

    const bucketsRaw = args.buckets !== undefined ? Number(args.buckets) : 2;
    if (!Number.isInteger(bucketsRaw) || bucketsRaw < 1 || bucketsRaw > 6) {
      throw new Error('buckets must be an integer between 1 and 6');
    }
    const outs = splitIntoBuckets(filePath, safeOutPath, {
      buckets: bucketsRaw,
      prefix: args.prefix ? path.basename(String(args.prefix)) : null,
    });
    return {
      content: [
        {
          type: 'text',
          text: JSON.stringify(outs.map((o) => ({ ...o, file: path.relative(WORKSPACE_ROOT, o.file) }))),
        },
      ],
    };
  }

  throw new Error(`Unknown tool: ${name}`);
}

export async function handleRpcMessage(msg, ctx = { transport: 'stdio' }) {
  if (!msg || typeof msg !== 'object' || Array.isArray(msg)) {
    return { jsonrpc: '2.0', id: null, error: { code: -32600, message: 'Invalid Request' } };
  }
  const { id, method, params } = msg;

  // True JSON-RPC 2.0 notifications omit id
  if (id === undefined) {
    return null;
  }
  if (id === null || (typeof id !== 'string' && typeof id !== 'number')) {
    return { jsonrpc: '2.0', id: null, error: { code: -32600, message: 'Invalid Request' } };
  }

  try {
    if (method === 'initialize') {
      return {
        jsonrpc: '2.0',
        id,
        result: {
          protocolVersion: params?.protocolVersion || PROTOCOL_VERSION,
          capabilities: { tools: {}, resources: {}, prompts: {} },
          serverInfo: SERVER_INFO,
          instructions:
            'Use analyze_layers first on a 2D layer directory, inspect visually, and follow interactive 2.5D planning before scaffold_parallax_scene.',
        },
      };
    }
    if (method === 'ping') {
      return { jsonrpc: '2.0', id, result: {} };
    }
    if (method === 'tools/list') {
      return { jsonrpc: '2.0', id, result: { tools: TOOLS } };
    }
    if (method === 'tools/call') {
      try {
        const result = await handleToolCall(params?.name, params?.arguments || {}, ctx);
        return { jsonrpc: '2.0', id, result };
      } catch (err) {
        const msgText = ctx.transport === 'http' ? sanitizeClientError(err) : err.message;
        return {
          jsonrpc: '2.0',
          id,
          result: {
            isError: true,
            content: [{ type: 'text', text: `Error executing ${params?.name}: ${msgText}` }],
          },
        };
      }
    }
    if (method === 'resources/list') {
      return {
        jsonrpc: '2.0',
        id,
        result: {
          resources: [
            { uri: 'parallax://skill/SKILL.md', name: 'Interactive 2.5D Parallax Skill Instructions', mimeType: 'text/markdown' },
            { uri: 'parallax://guides/architecture', name: 'Reference Guides Index', mimeType: 'text/plain' },
          ],
        },
      };
    }
    if (method === 'resources/read') {
      const uri = params?.uri;
      if (uri === 'parallax://skill/SKILL.md') {
        return {
          jsonrpc: '2.0',
          id,
          result: {
            contents: [{ uri, mimeType: 'text/markdown', text: fs.readFileSync(path.join(SKILL_ROOT, 'SKILL.md'), 'utf8') }],
          },
        };
      }
      if (uri === 'parallax://guides/architecture') {
        const refs = fs.readdirSync(path.join(SKILL_ROOT, 'references')).filter((f) => f.endsWith('.md'));
        return {
          jsonrpc: '2.0',
          id,
          result: {
            contents: [{ uri, mimeType: 'text/plain', text: `Reference Guides:\n${refs.map((r) => `- references/${r}`).join('\n')}` }],
          },
        };
      }
      return { jsonrpc: '2.0', id, error: { code: -32602, message: `Resource not found: ${uri}` } };
    }
    if (method === 'prompts/list') {
      return { jsonrpc: '2.0', id, result: { prompts: PROMPTS } };
    }
    if (method === 'prompts/get') {
      const found = PROMPTS.find((p) => p.name === params?.name);
      if (!found) return { jsonrpc: '2.0', id, error: { code: -32602, message: `Prompt not found: ${params?.name}` } };
      const rawAssetsPath = params?.arguments?.assetsPath;
      if (typeof rawAssetsPath !== 'string' || !rawAssetsPath.trim() || /[\r\n\x00-\x1f]/.test(rawAssetsPath)) {
        return { jsonrpc: '2.0', id, error: { code: -32602, message: 'Invalid or missing required argument: assetsPath' } };
      }
      const modeArg = params?.arguments?.mode ? ` (mode=${JSON.stringify(String(params.arguments.mode))})` : '';
      const skillText = fs.readFileSync(path.join(SKILL_ROOT, 'SKILL.md'), 'utf8');
      return {
        jsonrpc: '2.0',
        id,
        result: {
          description: found.description,
          messages: [
            {
              role: 'user',
              content: {
                type: 'text',
                text: `Execute /${found.name}${modeArg} for assets path ${JSON.stringify(rawAssetsPath.trim())}. Follow SKILL.md strictly:\n\n${skillText}`,
              },
            },
          ],
        },
      };
    }

    return { jsonrpc: '2.0', id, error: { code: -32601, message: `Method not found: ${method}` } };
  } catch (err) {
    return {
      jsonrpc: '2.0',
      id,
      error: { code: -32603, message: ctx.transport === 'http' ? sanitizeClientError(err) : err.message },
    };
  }
}

function startStdio() {
  let buf = '';
  let chain = Promise.resolve();
  process.stdin.setEncoding('utf8');
  process.stdin.on('data', (chunk) => {
    buf += chunk;
    if (buf.length > MAX_STDIO_LINE_BYTES) {
      buf = '';
      process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id: null, error: { code: -32600, message: 'Input line exceeds buffer limit' } }) + '\n');
      return;
    }
    let nl;
    while ((nl = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, nl).trim();
      buf = buf.slice(nl + 1);
      if (!line) continue;
      chain = chain.then(async () => {
        try {
          const msg = JSON.parse(line);
          const resp = await handleRpcMessage(msg, { transport: 'stdio' });
          if (resp) process.stdout.write(JSON.stringify(resp) + '\n');
        } catch (err) {
          process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id: null, error: { code: -32700, message: err.message } }) + '\n');
        }
      });
    }
  });
}

function isAllowedHostHeader(hostHeader, boundHost, port) {
  if (!hostHeader || typeof hostHeader !== 'string') return false;
  const h = hostHeader.trim().toLowerCase();
  const hostOnly = h.startsWith('[') ? h.slice(0, h.indexOf(']') + 1) : h.split(':')[0];
  const allowedHosts = new Set(['127.0.0.1', 'localhost', '[::1]', boundHost.toLowerCase()]);
  return allowedHosts.has(hostOnly);
}

function isAllowedOrigin(originHeader) {
  if (!originHeader || typeof originHeader !== 'string') return true; // non-browser callers send no Origin
  const extra = (process.env.PARALLAX_ALLOWED_ORIGINS || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  if (extra.includes(originHeader)) return true;
  try {
    const u = new URL(originHeader);
    return (u.protocol === 'http:' || u.protocol === 'https:') && ['127.0.0.1', 'localhost', '[::1]'].includes(u.hostname);
  } catch {
    return false;
  }
}

function timingSafeBearerMatch(authHeader, expectedToken) {
  if (typeof authHeader !== 'string' || !authHeader.startsWith('Bearer ')) return false;
  const supplied = authHeader.slice(7).trim();
  const a = Buffer.from(supplied, 'utf8');
  const b = Buffer.from(expectedToken, 'utf8');
  if (a.length !== b.length || a.length === 0) return false;
  return crypto.timingSafeEqual(a, b);
}

function startHttp(port, host, tokenArg = null) {
  const authToken = tokenArg || process.env.PARALLAX_MCP_TOKEN || crypto.randomBytes(24).toString('hex');
  const srv = http.createServer((req, res) => {
    if (!isAllowedHostHeader(req.headers.host, host, port)) {
      res.writeHead(403, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: 'Forbidden Host header' }));
      return;
    }

    const reqOrigin = req.headers.origin;
    if (reqOrigin) {
      if (!isAllowedOrigin(reqOrigin)) {
        res.writeHead(403, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: 'Forbidden Origin' }));
        return;
      }
      res.setHeader('Access-Control-Allow-Origin', reqOrigin);
      res.setHeader('Vary', 'Origin');
      res.setHeader('Access-Control-Allow-Methods', 'POST, GET, OPTIONS');
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, Mcp-Session-Id');
    }

    if (req.method === 'OPTIONS') {
      res.writeHead(204);
      res.end();
      return;
    }

    const urlPath = (req.url || '/').split('?')[0];
    if (req.method === 'GET' && (urlPath === '/health' || urlPath === '/')) {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: true, server: SERVER_INFO, endpoint: '/mcp' }));
      return;
    }

    if (!timingSafeBearerMatch(req.headers.authorization, authToken)) {
      res.writeHead(401, { 'Content-Type': 'application/json', 'WWW-Authenticate': 'Bearer' });
      res.end(JSON.stringify({ error: 'Unauthorized: Bearer token required' }));
      return;
    }

    if (req.method === 'POST' && urlPath === '/mcp') {
      const ct = String(req.headers['content-type'] || '').toLowerCase();
      if (!ct.startsWith('application/json')) {
        res.writeHead(415, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: 'Unsupported Media Type: application/json required' }));
        return;
      }

      const declaredLen = parseInt(req.headers['content-length'] || '', 10);
      if (Number.isFinite(declaredLen) && declaredLen > MAX_HTTP_BODY_BYTES) {
        res.writeHead(413, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: 'Payload Too Large' }));
        req.destroy();
        return;
      }

      let body = '';
      let bodyBytes = 0;
      let aborted = false;
      req.on('error', () => {
        aborted = true;
        if (!res.headersSent) {
          res.writeHead(400, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ error: 'Request stream error' }));
        }
      });
      req.on('data', (c) => {
        if (aborted) return;
        bodyBytes += Buffer.byteLength(c);
        if (bodyBytes > MAX_HTTP_BODY_BYTES) {
          aborted = true;
          res.writeHead(413, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ error: 'Payload Too Large' }));
          req.destroy();
          return;
        }
        body += c;
      });
      req.on('end', async () => {
        if (aborted) return;
        try {
          const payload = JSON.parse(body);
          if (Array.isArray(payload)) {
            if (payload.length === 0 || payload.length > MAX_BATCH_SIZE) {
              res.writeHead(400, { 'Content-Type': 'application/json' });
              res.end(JSON.stringify({ jsonrpc: '2.0', id: null, error: { code: -32600, message: `Invalid batch length (1..${MAX_BATCH_SIZE})` } }));
              return;
            }
            const results = (await Promise.all(payload.map((item) => handleRpcMessage(item, { transport: 'http' })))).filter(Boolean);
            const serialized = results.length ? JSON.stringify(results) : '';
            res.writeHead(results.length ? 200 : 202, { 'Content-Type': 'application/json' });
            res.end(serialized);
          } else {
            const result = await handleRpcMessage(payload, { transport: 'http' });
            if (!result) {
              res.writeHead(202);
              res.end();
            } else {
              const serialized = JSON.stringify(result);
              res.writeHead(200, { 'Content-Type': 'application/json' });
              res.end(serialized);
            }
          }
        } catch (err) {
          if (!res.headersSent) {
            res.writeHead(400, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ jsonrpc: '2.0', id: null, error: { code: -32700, message: sanitizeClientError(err) } }));
          }
        }
      });
      return;
    }
    res.writeHead(404, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ error: 'Not Found. Use POST /mcp or GET /health' }));
  });
  srv.requestTimeout = 15000;
  srv.headersTimeout = 10000;
  srv.listen(port, host, () => {
    process.stderr.write(`[2.5D Parallax MCP] HTTP endpoint listening on http://${host}:${port}/mcp\n`);
    process.stderr.write(`[2.5D Parallax MCP] Bearer auth enabled (${tokenArg || process.env.PARALLAX_MCP_TOKEN ? 'configured' : `ephemeral token: ${authToken}`})\n`);
  });
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url))) {
  const args = process.argv.slice(2);
  WORKSPACE_ROOT = resolveWorkspaceRoot(parseFlag(args, '--root', null));
  if (args.includes('--http')) {
    const port = parseInt(parseFlag(args, '--port', process.env.PORT || '8787'), 10) || 8787;
    const host = parseFlag(args, '--host', '127.0.0.1');
    const tokenArg = parseFlag(args, '--token', null);
    startHttp(port, host, tokenArg);
  } else {
    startStdio();
  }
}
