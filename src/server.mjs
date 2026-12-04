import { openProjectTools } from './tools/projects.mjs';
import { openQuickTunnel } from './quick-tunnel.mjs';
import { randomBytes } from 'node:crypto';
import fs from 'node:fs/promises';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { CallToolRequestSchema, ListToolsRequestSchema, ListResourcesRequestSchema, ReadResourceRequestSchema } from '@modelcontextprotocol/sdk/types.js';
import { createOAuthMetadata, getOAuthProtectedResourceMetadataUrl, mcpAuthRouter } from '@modelcontextprotocol/sdk/server/auth/router.js';
import { requireBearerAuth } from '@modelcontextprotocol/sdk/server/auth/middleware/bearerAuth.js';
import { createAuditLogger } from './audit.mjs';
import { startConsoleServer } from './console.mjs';
import { createOmniOAuthProvider } from './oauth-provider.mjs';
import { getWorkspaceProblem, loadSettings, recordSettingsBackup, saveSettings } from './settings.mjs';
import { blocked, protectStateDirectory } from './security.mjs';
import { createCommandTools } from './tools/commands.mjs';
import { createDesktopTools } from './tools/desktop.mjs';
import { createWorkspaceTools } from './tools/workspace.mjs';

const defaultProjectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

async function ensureNativeKey(stateDir) {
  const file = path.join(stateDir, 'native-client.key');
  try { await fs.writeFile(file, randomBytes(32).toString('hex'), { flag: 'wx', mode: 0o600 }); }
  catch (error) { if (error.code !== 'EEXIST') throw error; }
  const key = (await fs.readFile(file, 'utf8')).trim();
  if (!/^[a-f0-9]{64}$/.test(key)) throw new Error('Invalid local controller key.');
  return key;
}

async function ensureOwnerToken(stateDir, explicitToken) {
  if (explicitToken) return explicitToken;
  const file = path.join(stateDir, 'owner-password.txt');
  try {
    const existing = (await fs.readFile(file, 'utf8')).trim();
    if (existing.length >= 24) return existing;
  } catch (err) {
    if (err.code !== 'ENOENT') throw err;
  }
  await fs.mkdir(stateDir, { recursive: true });
  const generated = randomBytes(32).toString('base64url');
  await fs.writeFile(file, generated + '\n', 'utf8');
  return generated;
}

export async function startOmniBridge(options = {}) {
  const projectRoot = options.projectRoot || defaultProjectRoot;
  const stateDir = options.stateDir || process.env.OMNI_STATE_DIR || path.join(projectRoot, '.state');
  await fs.mkdir(stateDir, { recursive: true });

  let currentSettings = await loadSettings(stateDir, projectRoot);
  if (options.settingsOverride) {
    currentSettings = await saveSettings(stateDir, options.settingsOverride, currentSettings, projectRoot);
  }

  if (currentSettings.installerConnection === 'quick' && currentSettings.publicOrigin) {
    currentSettings = { ...currentSettings, publicOrigin: '' };
  }
  const realStateDir = await fs.realpath(stateDir);
  protectStateDirectory(currentSettings, stateDir, realStateDir);
  const configuredOrigin = currentSettings.publicOrigin;
  const configuredConnection = currentSettings.installerConnection;
  const getSettings = () => currentSettings;
  const checkWorkspace = () => getWorkspaceProblem(currentSettings, projectRoot);
  const ownerToken = await ensureOwnerToken(stateDir, options.ownerToken);
  const audit = createAuditLogger(stateDir);
  const bridgePort = options.bridgePort ?? currentSettings.bridgePort;
  const consolePort = options.consolePort ?? currentSettings.consolePort;

  let projectProblem = '';
  let projectTools;
  try {
    projectTools = await openProjectTools({ stateDir, getSettings });
  } catch {
    projectProblem = '任务记录库无法打开。仍可读取工作区。写入、命令和桌面工具暂缓，修复任务库后重启服务。';
    projectTools = { tools: [], store: { close() {} } };
  }

  let desktop = { status: { available: false, reason: 'disabled' }, tools: [], has: () => false, call: async () => blocked('Desktop disabled'), close: async () => {} };
  if (!projectProblem && options.enableDesktop !== false && currentSettings.desktopEnabled !== false) {
    desktop = await createDesktopTools({
      projectRoot,
      stateDir,
      getSettings,
      audit,
      customApprove: options.customApprove,
    });
  }

  const enableMemory = false;
  const enableSnapshots = false;
  const snapshots = null;

  const workspaceTools = createWorkspaceTools({
    getSettings,
    checkWorkspace,
    audit,
    customApprove: options.customApprove,
    getDesktopStatus: () => desktop.status,
    projectTools,
    snapshots,
  });
  const commandTools = createCommandTools({
    getSettings,
    audit,
    customApprove: options.customApprove,
  });
  const memoryTools = { tools: [], has: () => false, listAll: () => ({ items: [], checkpoints: [], totalItems: 0, totalCheckpoints: 0 }) };

  const allTools = projectProblem
    ? workspaceTools.tools.filter(tool => tool.annotations?.readOnlyHint)
    : [...workspaceTools.tools, ...commandTools.tools, ...memoryTools.tools, ...desktop.tools];

  const app = express();
  app.disable('x-powered-by');
  app.set('case sensitive routing', true);
  app.set('strict routing', true);

  let activePort = bridgePort;
  const prefix = currentSettings.pathPrefix || '';
  const publicOrigin = new URL(
    options.publicOrigin || options.temporaryOrigin || configuredOrigin || `http://127.0.0.1:${bridgePort || 3131}`,
  );
  const resource = new URL(`${prefix}/mcp`, publicOrigin);
  const issuer = new URL(prefix || '/', publicOrigin);

  const oauthProvider = await createOmniOAuthProvider({
    stateDir,
    ownerToken,
    resourceUrl: resource,
    scopes: ['omni-local'],
    platform: 'chatgpt',
    allowLoopbackCallback: Boolean(options.allowLoopbackCallback),
    getTtlSeconds: () => ({
      access: currentSettings.accessTokenDays * 86_400,
      refresh: currentSettings.refreshTokenDays * 86_400,
    }),
    getAuthSummary: () => ({
      consolePort,
      nativeClient: process.platform === 'win32',
      permissionMode: currentSettings.permissionMode,
      brandName: 'GPT Local Bridge 免费版',
    }),
  });

  const resourceMetadataPath = `/.well-known/oauth-protected-resource${resource.pathname}`;
  const authorizationMetadataPath = `/.well-known/oauth-authorization-server${prefix}`;

  app.use((req, res, next) => {
    res.set({
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': req.path === '/authorize' ? 'strict-origin' : 'no-referrer',
    });
    delete req.headers['x-forwarded-for'];
    if ((req.method === 'GET' || req.method === 'HEAD') && req.path === '/.well-known/oauth-protected-resource') {
      req.url = resourceMetadataPath;
    }
    next();
  });

  const authOptions = {
    provider: oauthProvider,
    issuerUrl: issuer,
    baseUrl: publicOrigin,
    resourceServerUrl: resource,
    scopesSupported: ['omni-local'],
    resourceName: 'GPT Local Bridge',
  };

  if (prefix) {
    const metadata = createOAuthMetadata(authOptions);
    for (const key of ['authorization_endpoint', 'token_endpoint', 'registration_endpoint', 'revocation_endpoint']) {
      if (metadata[key]) metadata[key] = new URL(prefix + new URL(metadata[key]).pathname, publicOrigin).href;
    }
    app.get([authorizationMetadataPath, '/.well-known/oauth-authorization-server'], (_req, res) => res.json(metadata));
  }

  if (prefix) {
    app.use((req, _res, next) => {
      if (req.path.startsWith(prefix + '/')) req.url = req.url.slice(prefix.length);
      next();
    });
  }
  app.use(mcpAuthRouter(authOptions));

  const authorize = requireBearerAuth({
    verifier: oauthProvider,
    requiredScopes: ['omni-local'],
    resourceMetadataUrl: getOAuthProtectedResourceMetadataUrl(resource),
  });

  app.get('/health', (_req, res) => {
    res.json({ ok: true, name: 'gpt-local-bridge', version: '1.2.4-rc.5', port: activePort, tools: allTools.length });
  });

  app.all('/mcp', authorize, express.json({ limit: '4mb' }), async (req, res) => {
    if (req.method !== 'POST') {
      res.setHeader('Allow', 'POST');
      res.sendStatus(405);
      return;
    }

    const clientInfo = await oauthProvider.clientsStore.getClient(req.auth.clientId);
    const imageSupported = !clientInfo?.redirect_uris?.some(uri => new URL(uri).hostname.endsWith('.googleusercontent.com'));
    const visibleTools = imageSupported ? allTools : allTools.filter(tool => tool.name !== 'view_image');
    const imageUri = 'ui://bridge-v3/image-preview-v2.html';
    const mimeType = 'text/html;profile=mcp-app';
    const server = new Server(
      { name: 'gpt-local-bridge', version: '1.2.4-rc.5' },
      {
        capabilities: { tools: {}, ...(imageSupported ? { resources: {} } : {}) },
        instructions: [
          'Connected to the user local machine via GPT Local Bridge.',
          'Use workspace tools (list_files, read_file, write_file, edit_file, search_files) for files.',
          'Use run_command / start_process (powershell, python, node) with built-in UTF-8 support for scripts and batch operations.',
        ].join(' '),
      },
    );

    const transport = new StreamableHTTPServerTransport({ enableJsonResponse: true, sessionIdGenerator: undefined });
    res.once('close', () => { void server.close().catch(() => {}); });

    server.setRequestHandler(ListToolsRequestSchema, async () => ({ tools: visibleTools.map(tool =>
      imageSupported && ['view_image', 'delivery_review'].includes(tool.name) ? { ...tool, _meta: { ui: { resourceUri: imageUri } } } : tool) }));
    if (imageSupported) {
      server.setRequestHandler(ListResourcesRequestSchema, async () => ({ resources: [{ uri: imageUri, mimeType, name: 'Local image preview' }] }));
      server.setRequestHandler(ReadResourceRequestSchema, async ({ params }) => {
        if (params.uri !== imageUri) throw new Error('Unknown resource');
        return { contents: [{ uri: imageUri, mimeType, text: await fs.readFile(new URL('./workspace-image.html', import.meta.url), 'utf8') }] };
      });
    }
    server.setRequestHandler(CallToolRequestSchema, async request => {
      const name = request.params?.name;
      const args = request.params?.arguments ?? {};
      const controller = new AbortController();
      res.once('close', () => controller.abort());
      if (projectProblem && !allTools.some(tool => tool.name === name)) return blocked(projectProblem, 'PROJECT_STORAGE_UNAVAILABLE');
      if (name !== 'local_status') {
        const workspaceProblem = await checkWorkspace();
        if (workspaceProblem) return blocked(workspaceProblem.message, workspaceProblem.code);
      }

      if (!imageSupported && (name === 'view_image' || (name === 'delivery_review' && args.preview_image))) return blocked('Image preview is unavailable for this client.');
      if (workspaceTools.has(name)) {
        const result = await workspaceTools.call(name, args, controller.signal);
        const image = result.content?.find(part => part.type === 'image');
        return image ? { ...result, _meta: { bridgeImage: { data: image.data, mimeType: image.mimeType } } } : result;
      }
      if (commandTools.has(name)) return await commandTools.call(name, args, controller.signal);
      if (memoryTools.has(name)) return await memoryTools.call(name, args, controller.signal);
      if (desktop.has(name)) return await desktop.call(name, args, controller.signal);
      return blocked(`Unknown tool: ${name}`, 'UNKNOWN_TOOL');
    });

    try {
      await server.connect(transport);
      await transport.handleRequest(req, res, req.body);
    } catch {
      if (!res.headersSent) res.sendStatus(500);
      else res.end();
    }
  });

  await recordSettingsBackup(stateDir, currentSettings).catch(() => {});
  const httpServer = options.reservedTunnel?.socket ?? http.createServer();
  if (options.reservedTunnel) httpServer.off('request', options.reservedTunnel.unavailable);
  httpServer.on('request', app);
  if (!httpServer.listening) {
    await new Promise((resolve, reject) => {
      httpServer.once('error', reject);
      httpServer.listen(bridgePort, '127.0.0.1', resolve);
    });
  }
  activePort = httpServer.address().port;

  let consoleSrv = null;
  let settingsQueue = Promise.resolve();
  let closing = false;
  async function close() {
    if (closing) return;
    closing = true;
    await commandTools.close();
    await consoleSrv?.close().catch(() => {});
    await new Promise(resolve => {
      httpServer.close(() => resolve());
      httpServer.closeAllConnections?.();
    });
    await desktop.close().catch(() => {});
    projectTools.store.close();
    await oauthProvider.close();
    await audit.flush();
  }

  if (options.enableConsole !== false) {
    consoleSrv = await startConsoleServer({
      port: consolePort,
      nativeKey: process.platform === 'win32' ? await ensureNativeKey(stateDir) : null,
      product: 'gpt-local-bridge',
      getSettings,
      checkWorkspace,
      getRuntimeProblems: () => ({
        project: projectProblem,
        oauth: oauthProvider.hasWriteProblem() ? '授权状态无法保存。请检查安装目录的可写空间和文件占用，再在网页重试。' : '',
        tunnel: options.getTunnelProblem?.() || '',
      }),
      updateSettings: patch => {
        const pending = settingsQueue.then(async () => {
          // Installer-selected executables can only be set by the local installer.
          const editable = new Set(['permissionMode', 'approvalMode', 'workspace', 'extraDirectories',
            'publicOrigin', 'pathPrefix', 'commandTimeoutSec', 'accessTokenDays', 'refreshTokenDays',
            'emergencyPaused', 'screenshotCompress', 'screenshotMaxKb', 'bridgePort', 'consolePort']);
          if (Object.keys(patch).some(key => !editable.has(key))) throw new Error('Unsupported settings field.');
          if (currentSettings.installerConnection === 'quick' && patch.publicOrigin) {
            if (new URL(patch.publicOrigin).hostname.endsWith('.trycloudflare.com')) {
              throw new Error('Use a fixed HTTPS address to switch from Quick Tunnel.');
            }
            patch = { ...patch, installerConnection: 'existing' };
          }
          const saved = await saveSettings(stateDir, patch, currentSettings, projectRoot);
          currentSettings = protectStateDirectory(saved, stateDir, realStateDir);
          if (currentSettings.emergencyPaused || currentSettings.permissionMode === 'readonly' ||
              currentSettings.approvalMode !== 'auto') await commandTools.close();
          return currentSettings;
        });
        settingsQueue = pending.catch(() => {});
        return pending;
      },
      getBridgePort: () => activePort,
      activeUrl: resource.href,
      activePrefix: prefix,
      configuredOrigin,
      configuredConnection,
      temporaryOrigin: options.temporaryOrigin,
      getOwnerToken: () => ownerToken,
      getDesktopStatus: () => desktop.status,
      audit,
      memory: memoryTools,
      snapshots,
      onRestart: options.onRestart,
      onShutdown: options.onShutdown,
    });
  }

  return {
    bridgePort: activePort,
    consolePort: consoleSrv?.port ?? null,
    ownerToken,
    toolCount: allTools.length,
    desktopStatus: desktop.status,
    close,
  };
}

const isEntrypoint = process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));
if (isEntrypoint) {
  let instance, tunnel, stopping = false, tunnelProblem = '';
  const startupError = error => error.code === 'EADDRINUSE'
    ? '本地端口 ' + error.port + ' 已被占用。请检查已有本地桥或其他服务。' : error.message;
  async function shutdown(code = 0) {
    if (stopping) return;
    stopping = true;
    await tunnel?.close().catch(() => {});
    await instance?.close().catch(() => {});
    process.exit(code);
  }
  async function launch() {
    const stateDir = process.env.OMNI_STATE_DIR || path.join(defaultProjectRoot, '.state');
    if (process.platform === 'win32') await fs.access(path.join(stateDir, 'settings.json')).catch(() => { throw new Error('Run setup.bat first to choose permissions.'); });
    const settings = await loadSettings(stateDir, defaultProjectRoot);
    tunnelProblem = '';
    if (settings.installerConnection === 'quick') {
      try {
        tunnel = await openQuickTunnel(settings.bridgePort, settings.installerCloudflaredExe || 'cloudflared', () => {
          tunnelProblem = '临时通道已断开。请点「重试临时通道」，再核对网页里的连接地址。';
        });
      } catch (error) {
        if (error.code === 'EADDRINUSE') throw error;
        tunnelProblem = '临时通道未建立。本机服务仍可用，请检查网络后重试临时通道。';
      }
    }
    return startOmniBridge({ reservedTunnel: tunnel, temporaryOrigin: tunnel?.origin, getTunnelProblem: () => tunnelProblem,
      onRestart: restart, onShutdown: () => shutdown() });
  }
  async function restart() {
    await tunnel?.close();
    tunnel = undefined;
    await instance.close();
    try { instance = await launch(); }
    catch (error) { console.error(startupError(error)); await shutdown(1); }
  }
  process.once('SIGINT', () => void shutdown());
  process.once('SIGTERM', () => void shutdown());
  process.once('SIGHUP', () => void shutdown());
  try { instance = await launch(); }
  catch (error) { console.error(startupError(error)); await shutdown(1); }
  console.log(`GPT Local Bridge ready on http://127.0.0.1:${instance.bridgePort}/mcp`);
  console.log(`Tools loaded: ${instance.toolCount} (desktop: ${instance.desktopStatus.available ? 'enabled' : 'optional/not-installed'})`);
}



