import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { FreeboxClient } from "./freeboxClient.js";

function createJsonResponse(payload: unknown, status = 200, contentType = "application/json"): Response {
  return {
    status,
    headers: {
      get: (name: string) => (name.toLowerCase() === "content-type" ? contentType : null),
    },
    text: async () => JSON.stringify(payload),
  } as Response;
}

function createTextResponse(body: string, status = 200, contentType = "text/html"): Response {
  return {
    status,
    headers: {
      get: (name: string) => (name.toLowerCase() === "content-type" ? contentType : null),
    },
    text: async () => body,
  } as Response;
}

test("FreeboxClient authorizes, opens a session, and reuses it for authenticated calls", async () => {
  const tempDir = mkdtempSync(join(tmpdir(), "freebox-mcp-"));
  const tokenFile = join(tempDir, "token.json");
  process.env.FREEBOX_TOKEN_FILE = tokenFile;
  const originalFetch = globalThis.fetch;

  const fetchCalls: Array<{ url: string; init?: RequestInit }> = [];
  const responses = [
    { api_version: "8.0" },
    { success: true, result: { app_token: "app-token", track_id: 42 } },
    { success: true, result: { logged_in: false, challenge: "challenge-123" } },
    { success: true, result: { session_token: "session-abc", permissions: { settings: true } } },
    { success: true, result: { status: "up", ipv4: "1.2.3.4" } },
    { success: true, result: { uptime: 12345 } },
  ];

  globalThis.fetch = (async (url: string | URL | Request, init?: RequestInit) => {
    fetchCalls.push({ url: String(url), init });
    const payload = responses.shift();
    if (!payload) {
      throw new Error("Unexpected fetch call");
    }

    return createJsonResponse(payload);
  }) as typeof fetch;

  try {
    const client = new FreeboxClient({
      host: "mafreebox.freebox.fr",
      appId: "fr.freebox.mcp",
      appName: "Freebox MCP",
      appVersion: "1.1.2",
      deviceName: "Claude AI",
    });

    const authorization = await client.startAuthorization();
    assert.equal(authorization.trackId, 42);

    const connection = await client.getConnectionStatus();
    assert.deepEqual(connection, { status: "up", ipv4: "1.2.3.4" });

    const system = await client.getSystemInfo();
    assert.deepEqual(system, { uptime: 12345 });

    assert.equal(fetchCalls.length, 6);
    assert.match(fetchCalls[0].url, /\/api_version$/);
    assert.match(fetchCalls[2].url, /\/api\/v8\/login\/$/);
    assert.match(fetchCalls[3].url, /\/api\/v8\/login\/session\/$/);

    const authHeaderFirstCall = fetchCalls[4].init?.headers as Record<string, string>;
    const authHeaderSecondCall = fetchCalls[5].init?.headers as Record<string, string>;
    assert.equal(authHeaderFirstCall["X-Fbx-App-Auth"], "session-abc");
    assert.equal(authHeaderSecondCall["X-Fbx-App-Auth"], "session-abc");
  } finally {
    globalThis.fetch = originalFetch;
    delete process.env.FREEBOX_TOKEN_FILE;
    rmSync(tempDir, { recursive: true, force: true });
  }
});

test("FreeboxClient retries once when the session expires", async () => {
  const tempDir = mkdtempSync(join(tmpdir(), "freebox-mcp-"));
  const tokenFile = join(tempDir, "token.json");
  process.env.FREEBOX_TOKEN_FILE = tokenFile;
  const originalFetch = globalThis.fetch;

  const fetchCalls: Array<{ url: string; init?: RequestInit }> = [];
  const responses = [
    { api_version: "8.0" },
    { success: true, result: { app_token: "app-token", track_id: 42 } },
    { success: true, result: { logged_in: false, challenge: "challenge-1" } },
    { success: true, result: { session_token: "session-1", permissions: { settings: true } } },
    { success: false, error_code: "auth_required", msg: "Session expired" },
    { success: true, result: { logged_in: false, challenge: "challenge-2" } },
    { success: true, result: { session_token: "session-2", permissions: { settings: true } } },
    { success: true, result: { uptime: 67890 } },
  ];

  globalThis.fetch = (async (url: string | URL | Request, init?: RequestInit) => {
    fetchCalls.push({ url: String(url), init });
    const payload = responses.shift();
    if (!payload) {
      throw new Error("Unexpected fetch call");
    }

    return createJsonResponse(payload);
  }) as typeof fetch;

  try {
    const client = new FreeboxClient({
      host: "mafreebox.freebox.fr",
      appId: "fr.freebox.mcp",
      appName: "Freebox MCP",
      appVersion: "1.1.2",
      deviceName: "Claude AI",
    });

    await client.startAuthorization();
    const system = await client.getSystemInfo();

    assert.deepEqual(system, { uptime: 67890 });
    assert.equal(fetchCalls.length, 8);

    const firstSystemHeaders = fetchCalls[4].init?.headers as Record<string, string>;
    const retriedSystemHeaders = fetchCalls[7].init?.headers as Record<string, string>;
    assert.equal(firstSystemHeaders["X-Fbx-App-Auth"], "session-1");
    assert.equal(retriedSystemHeaders["X-Fbx-App-Auth"], "session-2");
  } finally {
    globalThis.fetch = originalFetch;
    delete process.env.FREEBOX_TOKEN_FILE;
    rmSync(tempDir, { recursive: true, force: true });
  }
});

test("FreeboxClient sends downloads/add as form-urlencoded", async () => {
  const tempDir = mkdtempSync(join(tmpdir(), "freebox-mcp-"));
  const tokenFile = join(tempDir, "token.json");
  process.env.FREEBOX_TOKEN_FILE = tokenFile;
  const originalFetch = globalThis.fetch;

  const fetchCalls: Array<{ url: string; init?: RequestInit }> = [];
  const responses = [
    { api_version: "8.0" },
    { success: true, result: { app_token: "app-token", track_id: 42 } },
    { success: true, result: { logged_in: false, challenge: "challenge-1" } },
    { success: true, result: { session_token: "session-1", permissions: { downloader: true } } },
    { success: true, result: { id: 99 } },
  ];

  globalThis.fetch = (async (url: string | URL | Request, init?: RequestInit) => {
    fetchCalls.push({ url: String(url), init });
    const payload = responses.shift();
    if (!payload) {
      throw new Error("Unexpected fetch call");
    }

    return createJsonResponse(payload);
  }) as typeof fetch;

  try {
    const client = new FreeboxClient({
      host: "mafreebox.freebox.fr",
      appId: "fr.freebox.mcp",
      appName: "Freebox MCP",
      appVersion: "1.1.2",
      deviceName: "Claude AI",
    });

    await client.startAuthorization();
    const result = await client.addDownload("magnet:?xt=urn:btih:test");

    assert.deepEqual(result, { id: 99 });
    const requestHeaders = fetchCalls[4].init?.headers as Record<string, string>;
    assert.equal(requestHeaders["Content-Type"], "application/x-www-form-urlencoded");
    assert.equal(fetchCalls[4].init?.body, "download_url=magnet%3A%3Fxt%3Durn%3Abtih%3Atest");
  } finally {
    globalThis.fetch = originalFetch;
    delete process.env.FREEBOX_TOKEN_FILE;
    rmSync(tempDir, { recursive: true, force: true });
  }
});

test("FreeboxClient fails clearly on non-JSON responses", async () => {
  const tempDir = mkdtempSync(join(tmpdir(), "freebox-mcp-"));
  const tokenFile = join(tempDir, "token.json");
  process.env.FREEBOX_TOKEN_FILE = tokenFile;
  const originalFetch = globalThis.fetch;

  globalThis.fetch = (async () => createTextResponse("<html>proxy error</html>")) as typeof fetch;

  try {
    const client = new FreeboxClient({
      host: "mafreebox.freebox.fr",
      appId: "fr.freebox.mcp",
      appName: "Freebox MCP",
      appVersion: "1.1.2",
      deviceName: "Claude AI",
    });

    await assert.rejects(() => client.discover(), /Réponse non-JSON/);
  } finally {
    globalThis.fetch = originalFetch;
    delete process.env.FREEBOX_TOKEN_FILE;
    rmSync(tempDir, { recursive: true, force: true });
  }
});

test("FreeboxClient reports request timeouts clearly", async () => {
  const tempDir = mkdtempSync(join(tmpdir(), "freebox-mcp-"));
  const tokenFile = join(tempDir, "token.json");
  process.env.FREEBOX_TOKEN_FILE = tokenFile;
  process.env.FREEBOX_REQUEST_TIMEOUT = "50";
  const originalFetch = globalThis.fetch;

  globalThis.fetch = (async () => {
    const abortError = new Error("Aborted");
    abortError.name = "AbortError";
    throw abortError;
  }) as typeof fetch;

  try {
    const client = new FreeboxClient({
      host: "mafreebox.freebox.fr",
      appId: "fr.freebox.mcp",
      appName: "Freebox MCP",
      appVersion: "1.1.2",
      deviceName: "Claude AI",
    });

    await assert.rejects(() => client.discover(), /Délai dépassé après 50 ms/);
  } finally {
    globalThis.fetch = originalFetch;
    delete process.env.FREEBOX_TOKEN_FILE;
    delete process.env.FREEBOX_REQUEST_TIMEOUT;
    rmSync(tempDir, { recursive: true, force: true });
  }
});

test("FreeboxClient can reset local authorization state", async () => {
  const tempDir = mkdtempSync(join(tmpdir(), "freebox-mcp-"));
  const tokenFile = join(tempDir, "token.json");
  process.env.FREEBOX_TOKEN_FILE = tokenFile;
  const originalFetch = globalThis.fetch;

  const responses = [
    { api_version: "8.0" },
    { success: true, result: { app_token: "app-token", track_id: 42 } },
  ];

  globalThis.fetch = (async () => {
    const payload = responses.shift();
    if (!payload) {
      throw new Error("Unexpected fetch call");
    }

    return createJsonResponse(payload);
  }) as typeof fetch;

  try {
    const client = new FreeboxClient({
      host: "mafreebox.freebox.fr",
      appId: "fr.freebox.mcp",
      appName: "Freebox MCP",
      appVersion: "1.1.2",
      deviceName: "Claude AI",
    });

    await client.startAuthorization();
    assert.equal(client.isAuthorized(), true);

    const reset = await client.resetAuthorization();

    assert.equal(client.isAuthorized(), false);
    assert.deepEqual(client.getPermissions(), {});
    assert.equal(reset.tokenFilePath, tokenFile);
    await assert.rejects(() => client.getSystemInfo(), /Aucun app_token/);
  } finally {
    globalThis.fetch = originalFetch;
    delete process.env.FREEBOX_TOKEN_FILE;
    rmSync(tempDir, { recursive: true, force: true });
  }
});

test("FreeboxClient surfaces actionable insufficient_rights errors", async () => {
  const tempDir = mkdtempSync(join(tmpdir(), "freebox-mcp-"));
  const tokenFile = join(tempDir, "token.json");
  process.env.FREEBOX_TOKEN_FILE = tokenFile;
  const originalFetch = globalThis.fetch;

  const responses = [
    { api_version: "8.0" },
    { success: true, result: { app_token: "app-token", track_id: 42 } },
    { success: true, result: { logged_in: false, challenge: "challenge-1" } },
    { success: true, result: { session_token: "session-1", permissions: { settings: false } } },
    { success: false, error_code: "insufficient_rights", missing_right: "settings", msg: "Not enough rights" },
  ];

  globalThis.fetch = (async () => {
    const payload = responses.shift();
    if (!payload) {
      throw new Error("Unexpected fetch call");
    }

    return createJsonResponse(payload);
  }) as typeof fetch;

  try {
    const client = new FreeboxClient({
      host: "mafreebox.freebox.fr",
      appId: "fr.freebox.mcp",
      appName: "Freebox MCP",
      appVersion: "1.1.2",
      deviceName: "Claude AI",
    });

    await client.startAuthorization();

    await assert.rejects(
      () => client.setWifiEnabled(true),
      /Permission manquante : "Modification des réglages de la Freebox".*freebox_reset_authorization/
    );
  } finally {
    globalThis.fetch = originalFetch;
    delete process.env.FREEBOX_TOKEN_FILE;
    rmSync(tempDir, { recursive: true, force: true });
  }
});

test("FreeboxClient detects capabilities for a Pop model", async () => {
  const tempDir = mkdtempSync(join(tmpdir(), "freebox-mcp-"));
  const tokenFile = join(tempDir, "token.json");
  process.env.FREEBOX_TOKEN_FILE = tokenFile;
  const originalFetch = globalThis.fetch;

  globalThis.fetch = (async () =>
    createJsonResponse({
      api_version: "8.0",
      box_model_name: "Freebox Pop",
      box_flavor: "light",
    })) as typeof fetch;

  try {
    const client = new FreeboxClient({
      host: "mafreebox.freebox.fr",
      appId: "fr.freebox.mcp",
      appName: "Freebox MCP",
      appVersion: "1.1.2",
      deviceName: "Claude AI",
    });

    const capabilities = await client.getCapabilities();
    assert.equal(capabilities.model, "pop");
    assert.equal(capabilities.vmSupport, "none");
    assert.equal(capabilities.wifi7, true);
    assert.equal(client.supportsVm(capabilities), false);
  } finally {
    globalThis.fetch = originalFetch;
    delete process.env.FREEBOX_TOKEN_FILE;
    rmSync(tempDir, { recursive: true, force: true });
  }
});

test("FreeboxClient caches capabilities for repeated calls", async () => {
  const tempDir = mkdtempSync(join(tmpdir(), "freebox-mcp-"));
  const tokenFile = join(tempDir, "token.json");
  process.env.FREEBOX_TOKEN_FILE = tokenFile;
  const originalFetch = globalThis.fetch;
  let callCount = 0;

  globalThis.fetch = (async () => {
    callCount += 1;
    return createJsonResponse({
      api_version: "9.0",
      box_model_name: "Freebox v9",
      box_flavor: "full",
    });
  }) as typeof fetch;

  try {
    const client = new FreeboxClient({
      host: "mafreebox.freebox.fr",
      appId: "fr.freebox.mcp",
      appName: "Freebox MCP",
      appVersion: "1.1.2",
      deviceName: "Claude AI",
    });

    const first = await client.getCapabilities();
    const second = await client.getCapabilities();

    assert.equal(first.model, "ultra");
    assert.equal(second.model, "ultra");
    assert.equal(callCount, 1);
  } finally {
    globalThis.fetch = originalFetch;
    delete process.env.FREEBOX_TOKEN_FILE;
    rmSync(tempDir, { recursive: true, force: true });
  }
});

// ─── Phase 4 Tests ──────────────────────────────────────────────────────

test("DHCP static leases: get, add, update, delete", async () => {
  const tempDir = mkdtempSync(join(tmpdir(), "freebox-mcp-"));
  const tokenFile = join(tempDir, "token.json");
  process.env.FREEBOX_TOKEN_FILE = tokenFile;
  const originalFetch = globalThis.fetch;

  const responses = [
    { api_version: "8.0" },
    { success: true, result: { app_token: "token-1", track_id: 1 } },
    { success: true, result: { logged_in: false, challenge: "ch1" } },
    { success: true, result: { session_token: "sess1", permissions: { settings: true } } },
    // getDhcpStaticLeases
    { success: true, result: [{ id: "lease-1", mac: "AA:BB:CC:DD:EE:FF", ip: "192.168.1.50" }] },
    // addDhcpStaticLease
    { success: true, result: { id: "lease-2" } },
    // updateDhcpStaticLease
    { success: true, result: { id: "lease-1" } },
    // deleteDhcpStaticLease
    { success: true, result: {} },
  ];

  globalThis.fetch = (async () => {
    const payload = responses.shift();
    if (!payload) throw new Error("Unexpected fetch call");
    return createJsonResponse(payload);
  }) as typeof fetch;

  try {
    const client = new FreeboxClient({
      host: "mafreebox.freebox.fr",
      appId: "fr.freebox.mcp",
      appName: "Freebox MCP",
      appVersion: "1.3.0",
      deviceName: "Claude AI",
    });

    await client.startAuthorization();

    const leases = await client.getDhcpStaticLeases();
    assert.ok(Array.isArray(leases));
    assert.equal(leases[0].ip, "192.168.1.50");

    const added = await client.addDhcpStaticLease({ mac: "AA:BB:CC:DD:EE:11", ip: "192.168.1.60" });
    assert.ok(added);

    const updated = await client.updateDhcpStaticLease("lease-1", { ip: "192.168.1.51" });
    assert.ok(updated);

    const deleted = await client.deleteDhcpStaticLease("lease-1");
    assert.ok(deleted);
  } finally {
    globalThis.fetch = originalFetch;
    delete process.env.FREEBOX_TOKEN_FILE;
    rmSync(tempDir, { recursive: true, force: true });
  }
});

test("WiFi guest networks: get, add, update, delete", async () => {
  const tempDir = mkdtempSync(join(tmpdir(), "freebox-mcp-"));
  const tokenFile = join(tempDir, "token.json");
  process.env.FREEBOX_TOKEN_FILE = tokenFile;
  const originalFetch = globalThis.fetch;

  const responses = [
    { api_version: "8.0" },
    { success: true, result: { app_token: "token-2", track_id: 2 } },
    { success: true, result: { logged_in: false, challenge: "ch2" } },
    { success: true, result: { session_token: "sess2", permissions: { settings: true } } },
    // getWifiGuestNetworks
    { success: true, result: { guest: [{ id: "guest-1", ssid: "Guest WiFi" }] } },
    // addWifiGuestNetwork
    { success: true, result: { id: "guest-2" } },
    // updateWifiGuestNetwork
    { success: true, result: { id: "guest-1" } },
    // deleteWifiGuestNetwork
    { success: true, result: {} },
  ];

  globalThis.fetch = (async () => {
    const payload = responses.shift();
    if (!payload) throw new Error("Unexpected fetch call");
    return createJsonResponse(payload);
  }) as typeof fetch;

  try {
    const client = new FreeboxClient({
      host: "mafreebox.freebox.fr",
      appId: "fr.freebox.mcp",
      appName: "Freebox MCP",
      appVersion: "1.3.0",
      deviceName: "Claude AI",
    });

    await client.startAuthorization();

    const networks = await client.getWifiGuestNetworks();
    assert.ok(networks);

    const added = await client.addWifiGuestNetwork({ ssid: "Guest2" });
    assert.ok(added);

    const updated = await client.updateWifiGuestNetwork("guest-1", { ssid: "Guest WiFi Updated" });
    assert.ok(updated);

    const deleted = await client.deleteWifiGuestNetwork("guest-1");
    assert.ok(deleted);
  } finally {
    globalThis.fetch = originalFetch;
    delete process.env.FREEBOX_TOKEN_FILE;
    rmSync(tempDir, { recursive: true, force: true });
  }
});

test("WiFi advanced: access points, stations, planning", async () => {
  const tempDir = mkdtempSync(join(tmpdir(), "freebox-mcp-"));
  const tokenFile = join(tempDir, "token.json");
  process.env.FREEBOX_TOKEN_FILE = tokenFile;
  const originalFetch = globalThis.fetch;

  const responses = [
    { api_version: "8.0" },
    { success: true, result: { app_token: "token-3", track_id: 3 } },
    { success: true, result: { logged_in: false, challenge: "ch3" } },
    { success: true, result: { session_token: "sess3", permissions: { settings: true } } },
    // getWifiAccessPoints
    { success: true, result: [{ id: "ap-1", band: "2.4", ssid: "MainWiFi" }] },
    // getWifiStations
    { success: true, result: [{ mac: "AA:BB:CC:DD:EE:00", signal: -50, band: "2.4" }] },
    // getWifiPlanning
    { success: true, result: { enabled: true } },
  ];

  globalThis.fetch = (async () => {
    const payload = responses.shift();
    if (!payload) throw new Error("Unexpected fetch call");
    return createJsonResponse(payload);
  }) as typeof fetch;

  try {
    const client = new FreeboxClient({
      host: "mafreebox.freebox.fr",
      appId: "fr.freebox.mcp",
      appName: "Freebox MCP",
      appVersion: "1.3.0",
      deviceName: "Claude AI",
    });

    await client.startAuthorization();

    const aps = await client.getWifiAccessPoints();
    assert.ok(Array.isArray(aps));

    const stations = await client.getWifiStations();
    assert.ok(Array.isArray(stations));

    const planning = await client.getWifiPlanning();
    assert.ok(planning);
  } finally {
    globalThis.fetch = originalFetch;
    delete process.env.FREEBOX_TOKEN_FILE;
    rmSync(tempDir, { recursive: true, force: true });
  }
});

test("Download stats and details: stats, config, trackers, peers, files", async () => {
  const tempDir = mkdtempSync(join(tmpdir(), "freebox-mcp-"));
  const tokenFile = join(tempDir, "token.json");
  process.env.FREEBOX_TOKEN_FILE = tokenFile;
  const originalFetch = globalThis.fetch;

  const responses = [
    { api_version: "8.0" },
    { success: true, result: { app_token: "token-4", track_id: 4 } },
    { success: true, result: { logged_in: false, challenge: "ch4" } },
    { success: true, result: { session_token: "sess4", permissions: { downloads: true } } },
    // getDownloadStats
    { success: true, result: { bytes_done: 1000000, nb_torrents: 2 } },
    // getDownloadsConfig
    { success: true, result: { path: "/Disque dur/Telecharges" } },
    // getDownloadTrackers
    { success: true, result: [{ url: "http://tracker.example.com" }] },
    // getDownloadPeers
    { success: true, result: [{ ip: "1.2.3.4", country: "FR" }] },
    // getDownloadFiles
    { success: true, result: [{ id: 1, name: "file.txt", size: 1024 }] },
  ];

  globalThis.fetch = (async () => {
    const payload = responses.shift();
    if (!payload) throw new Error("Unexpected fetch call");
    return createJsonResponse(payload);
  }) as typeof fetch;

  try {
    const client = new FreeboxClient({
      host: "mafreebox.freebox.fr",
      appId: "fr.freebox.mcp",
      appName: "Freebox MCP",
      appVersion: "1.3.0",
      deviceName: "Claude AI",
    });

    await client.startAuthorization();

    const stats = await client.getDownloadStats();
    assert.ok(stats);

    const config = await client.getDownloadsConfig();
    assert.ok(config);

    const trackers = await client.getDownloadTrackers(1);
    assert.ok(Array.isArray(trackers));

    const peers = await client.getDownloadPeers(1);
    assert.ok(Array.isArray(peers));

    const files = await client.getDownloadFiles(1);
    assert.ok(Array.isArray(files));
  } finally {
    globalThis.fetch = originalFetch;
    delete process.env.FREEBOX_TOKEN_FILE;
    rmSync(tempDir, { recursive: true, force: true });
  }
});

// ─── Phase 8 Tests ──────────────────────────────────────────────────────

test("TV channels and bouquets", async () => {
  const tempDir = mkdtempSync(join(tmpdir(), "freebox-mcp-"));
  const tokenFile = join(tempDir, "token.json");
  process.env.FREEBOX_TOKEN_FILE = tokenFile;
  const originalFetch = globalThis.fetch;

  const responses = [
    { api_version: "8.0" },
    { success: true, result: { app_token: "token-8a", track_id: 30 } },
    { success: true, result: { logged_in: false, challenge: "ch8a" } },
    { success: true, result: { session_token: "sess8a", permissions: { pvr: true } } },
    { success: true, result: { "uuid-1": { name: "TF1", number: 1 } } },
    { success: true, result: [{ id: "bouquet-1", name: "TNT" }] },
  ];

  globalThis.fetch = (async () => {
    const payload = responses.shift();
    if (!payload) throw new Error("Unexpected fetch call");
    return createJsonResponse(payload);
  }) as typeof fetch;

  try {
    const client = new FreeboxClient({
      host: "mafreebox.freebox.fr",
      appId: "fr.freebox.mcp",
      appName: "Freebox MCP",
      appVersion: "1.4.0",
      deviceName: "Claude AI",
    });

    await client.startAuthorization();

    const channels = await client.listTvChannels();
    assert.ok(channels);

    const bouquets = await client.listTvBouquets();
    assert.ok(Array.isArray(bouquets));
  } finally {
    globalThis.fetch = originalFetch;
    delete process.env.FREEBOX_TOKEN_FILE;
    rmSync(tempDir, { recursive: true, force: true });
  }
});

test("PVR: config, programmed and finished recordings", async () => {
  const tempDir = mkdtempSync(join(tmpdir(), "freebox-mcp-"));
  const tokenFile = join(tempDir, "token.json");
  process.env.FREEBOX_TOKEN_FILE = tokenFile;
  const originalFetch = globalThis.fetch;

  const responses = [
    { api_version: "8.0" },
    { success: true, result: { app_token: "token-8b", track_id: 31 } },
    { success: true, result: { logged_in: false, challenge: "ch8b" } },
    { success: true, result: { session_token: "sess8b", permissions: { pvr: true } } },
    { success: true, result: { path: "/Disque dur/Enregistrements" } },
    { success: true, result: [{ id: 1, name: "Journal 20h" }] },
    { success: true, result: [{ id: 2, name: "Match de foot" }] },
  ];

  globalThis.fetch = (async () => {
    const payload = responses.shift();
    if (!payload) throw new Error("Unexpected fetch call");
    return createJsonResponse(payload);
  }) as typeof fetch;

  try {
    const client = new FreeboxClient({
      host: "mafreebox.freebox.fr",
      appId: "fr.freebox.mcp",
      appName: "Freebox MCP",
      appVersion: "1.4.0",
      deviceName: "Claude AI",
    });

    await client.startAuthorization();

    const config = await client.getPvrConfig();
    assert.ok(config);

    const programmed = await client.listPvrRecordings();
    assert.ok(Array.isArray(programmed));

    const finished = await client.listPvrFinishedRecordings();
    assert.ok(Array.isArray(finished));
  } finally {
    globalThis.fetch = originalFetch;
    delete process.env.FREEBOX_TOKEN_FILE;
    rmSync(tempDir, { recursive: true, force: true });
  }
});

test("Contacts CRUD: get, create, update, delete", async () => {
  const tempDir = mkdtempSync(join(tmpdir(), "freebox-mcp-"));
  const tokenFile = join(tempDir, "token.json");
  process.env.FREEBOX_TOKEN_FILE = tokenFile;
  const originalFetch = globalThis.fetch;

  const responses = [
    { api_version: "8.0" },
    { success: true, result: { app_token: "token-8c", track_id: 32 } },
    { success: true, result: { logged_in: false, challenge: "ch8c" } },
    { success: true, result: { session_token: "sess8c", permissions: { contacts: true } } },
    { success: true, result: { id: 1, display_name: "Alice" } },
    { success: true, result: { id: 2, display_name: "Bob" } },
    { success: true, result: { id: 2, display_name: "Bob Martin" } },
    { success: true, result: {} },
  ];

  globalThis.fetch = (async () => {
    const payload = responses.shift();
    if (!payload) throw new Error("Unexpected fetch call");
    return createJsonResponse(payload);
  }) as typeof fetch;

  try {
    const client = new FreeboxClient({
      host: "mafreebox.freebox.fr",
      appId: "fr.freebox.mcp",
      appName: "Freebox MCP",
      appVersion: "1.4.0",
      deviceName: "Claude AI",
    });

    await client.startAuthorization();

    const contact = await client.getContact(1);
    assert.ok(contact);

    const created = await client.createContact({ display_name: "Bob" });
    assert.ok(created);

    const updated = await client.updateContact(2, { display_name: "Bob Martin" });
    assert.ok(updated);

    const deleted = await client.deleteContact(2);
    assert.ok(deleted !== undefined);
  } finally {
    globalThis.fetch = originalFetch;
    delete process.env.FREEBOX_TOKEN_FILE;
    rmSync(tempDir, { recursive: true, force: true });
  }
});

test("WiFi WPS: sessions, start, stop", async () => {
  const tempDir = mkdtempSync(join(tmpdir(), "freebox-mcp-"));
  const tokenFile = join(tempDir, "token.json");
  process.env.FREEBOX_TOKEN_FILE = tokenFile;
  const originalFetch = globalThis.fetch;

  const responses = [
    { api_version: "8.0" },
    { success: true, result: { app_token: "token-8d", track_id: 33 } },
    { success: true, result: { logged_in: false, challenge: "ch8d" } },
    { success: true, result: { session_token: "sess8d", permissions: { settings: true } } },
    { success: true, result: [] },
    { success: true, result: {} },
    { success: true, result: {} },
  ];

  globalThis.fetch = (async () => {
    const payload = responses.shift();
    if (!payload) throw new Error("Unexpected fetch call");
    return createJsonResponse(payload);
  }) as typeof fetch;

  try {
    const client = new FreeboxClient({
      host: "mafreebox.freebox.fr",
      appId: "fr.freebox.mcp",
      appName: "Freebox MCP",
      appVersion: "1.4.0",
      deviceName: "Claude AI",
    });

    await client.startAuthorization();

    const sessions = await client.getWifiWpsSessions();
    assert.ok(Array.isArray(sessions));

    const started = await client.startWifiWps();
    assert.ok(started !== undefined);

    const stopped = await client.stopWifiWps();
    assert.ok(stopped !== undefined);
  } finally {
    globalThis.fetch = originalFetch;
    delete process.env.FREEBOX_TOKEN_FILE;
    rmSync(tempDir, { recursive: true, force: true });
  }
});

// ─── Phase 7 Tests ──────────────────────────────────────────────────────

test("VPN server: list, start, stop, users, connections", async () => {
  const tempDir = mkdtempSync(join(tmpdir(), "freebox-mcp-"));
  const tokenFile = join(tempDir, "token.json");
  process.env.FREEBOX_TOKEN_FILE = tokenFile;
  const originalFetch = globalThis.fetch;

  const responses = [
    { api_version: "8.0" },
    { success: true, result: { app_token: "token-7a", track_id: 20 } },
    { success: true, result: { logged_in: false, challenge: "ch7a" } },
    { success: true, result: { session_token: "sess7a", permissions: { settings: true } } },
    { success: true, result: [{ id: "openvpn", type: "openvpn", active: false }] },
    { success: true, result: { id: "openvpn", active: true } },
    { success: true, result: { id: "openvpn", active: false } },
    { success: true, result: [{ login: "user1" }] },
    { success: true, result: [] },
  ];

  globalThis.fetch = (async () => {
    const payload = responses.shift();
    if (!payload) throw new Error("Unexpected fetch call");
    return createJsonResponse(payload);
  }) as typeof fetch;

  try {
    const client = new FreeboxClient({
      host: "mafreebox.freebox.fr",
      appId: "fr.freebox.mcp",
      appName: "Freebox MCP",
      appVersion: "1.4.0",
      deviceName: "Claude AI",
    });

    await client.startAuthorization();

    const servers = await client.listVpnServers();
    assert.ok(Array.isArray(servers));

    const started = await client.setVpnServerActive("openvpn", true);
    assert.ok(started);

    const stopped = await client.setVpnServerActive("openvpn", false);
    assert.ok(stopped);

    const users = await client.listVpnServerUsers("openvpn");
    assert.ok(Array.isArray(users));

    const conns = await client.getVpnConnections();
    assert.ok(Array.isArray(conns));
  } finally {
    globalThis.fetch = originalFetch;
    delete process.env.FREEBOX_TOKEN_FILE;
    rmSync(tempDir, { recursive: true, force: true });
  }
});

test("VPN client: list and connection status", async () => {
  const tempDir = mkdtempSync(join(tmpdir(), "freebox-mcp-"));
  const tokenFile = join(tempDir, "token.json");
  process.env.FREEBOX_TOKEN_FILE = tokenFile;
  const originalFetch = globalThis.fetch;

  const responses = [
    { api_version: "8.0" },
    { success: true, result: { app_token: "token-7b", track_id: 21 } },
    { success: true, result: { logged_in: false, challenge: "ch7b" } },
    { success: true, result: { session_token: "sess7b", permissions: { settings: true } } },
    { success: true, result: [{ id: "client1", type: "wireguard" }] },
    { success: true, result: { state: "up", local_address: "10.0.0.2" } },
  ];

  globalThis.fetch = (async () => {
    const payload = responses.shift();
    if (!payload) throw new Error("Unexpected fetch call");
    return createJsonResponse(payload);
  }) as typeof fetch;

  try {
    const client = new FreeboxClient({
      host: "mafreebox.freebox.fr",
      appId: "fr.freebox.mcp",
      appName: "Freebox MCP",
      appVersion: "1.4.0",
      deviceName: "Claude AI",
    });

    await client.startAuthorization();

    const clients = await client.listVpnClients();
    assert.ok(Array.isArray(clients));

    const status = await client.getVpnClientStatus("client1");
    assert.ok(status);
  } finally {
    globalThis.fetch = originalFetch;
    delete process.env.FREEBOX_TOKEN_FILE;
    rmSync(tempDir, { recursive: true, force: true });
  }
});

test("Parental profiles: list, get, update", async () => {
  const tempDir = mkdtempSync(join(tmpdir(), "freebox-mcp-"));
  const tokenFile = join(tempDir, "token.json");
  process.env.FREEBOX_TOKEN_FILE = tokenFile;
  const originalFetch = globalThis.fetch;

  const responses = [
    { api_version: "8.0" },
    { success: true, result: { app_token: "token-7c", track_id: 22 } },
    { success: true, result: { logged_in: false, challenge: "ch7c" } },
    { success: true, result: { session_token: "sess7c", permissions: { parental: true } } },
    { success: true, result: [{ id: "profile1", name: "Enfant" }] },
    { success: true, result: { id: "profile1", name: "Enfant", enabled: true } },
    { success: true, result: { id: "profile1", enabled: false } },
  ];

  globalThis.fetch = (async () => {
    const payload = responses.shift();
    if (!payload) throw new Error("Unexpected fetch call");
    return createJsonResponse(payload);
  }) as typeof fetch;

  try {
    const client = new FreeboxClient({
      host: "mafreebox.freebox.fr",
      appId: "fr.freebox.mcp",
      appName: "Freebox MCP",
      appVersion: "1.4.0",
      deviceName: "Claude AI",
    });

    await client.startAuthorization();

    const profiles = await client.listParentalProfiles();
    assert.ok(Array.isArray(profiles));

    const profile = await client.getParentalProfile("profile1");
    assert.ok(profile);

    const updated = await client.updateParentalProfile("profile1", { enabled: false });
    assert.ok(updated);
  } finally {
    globalThis.fetch = originalFetch;
    delete process.env.FREEBOX_TOKEN_FILE;
    rmSync(tempDir, { recursive: true, force: true });
  }
});

test("DMZ and firewall: get/set DMZ, NAT rules, UPnP redirections", async () => {
  const tempDir = mkdtempSync(join(tmpdir(), "freebox-mcp-"));
  const tokenFile = join(tempDir, "token.json");
  process.env.FREEBOX_TOKEN_FILE = tokenFile;
  const originalFetch = globalThis.fetch;

  const responses = [
    { api_version: "8.0" },
    { success: true, result: { app_token: "token-7d", track_id: 23 } },
    { success: true, result: { logged_in: false, challenge: "ch7d" } },
    { success: true, result: { session_token: "sess7d", permissions: { settings: true } } },
    { success: true, result: { enabled: false, ip: "" } },
    { success: true, result: { enabled: true, ip: "192.168.1.100" } },
    { success: true, result: [{ id: 1, action: "accept" }] },
    { success: true, result: [{ src_port: 8080, dst_ip: "192.168.1.50" }] },
  ];

  globalThis.fetch = (async () => {
    const payload = responses.shift();
    if (!payload) throw new Error("Unexpected fetch call");
    return createJsonResponse(payload);
  }) as typeof fetch;

  try {
    const client = new FreeboxClient({
      host: "mafreebox.freebox.fr",
      appId: "fr.freebox.mcp",
      appName: "Freebox MCP",
      appVersion: "1.4.0",
      deviceName: "Claude AI",
    });

    await client.startAuthorization();

    const dmz = await client.getDmzConfig();
    assert.ok(dmz);

    const dmzSet = await client.setDmzConfig({ enabled: true, ip: "192.168.1.100" });
    assert.ok(dmzSet);

    const nat = await client.listNatRules();
    assert.ok(Array.isArray(nat));

    const upnp = await client.listUpnpRedirections();
    assert.ok(Array.isArray(upnp));
  } finally {
    globalThis.fetch = originalFetch;
    delete process.env.FREEBOX_TOKEN_FILE;
    rmSync(tempDir, { recursive: true, force: true });
  }
});

// ─── Phase 6 Tests ──────────────────────────────────────────────────────

test("FTP config: get and update", async () => {
  const tempDir = mkdtempSync(join(tmpdir(), "freebox-mcp-"));
  const tokenFile = join(tempDir, "token.json");
  process.env.FREEBOX_TOKEN_FILE = tokenFile;
  const originalFetch = globalThis.fetch;

  const responses = [
    { api_version: "8.0" },
    { success: true, result: { app_token: "token-6a", track_id: 10 } },
    { success: true, result: { logged_in: false, challenge: "ch6a" } },
    { success: true, result: { session_token: "sess6a", permissions: { settings: true } } },
    { success: true, result: { enabled: true, allow_anonymous: false, port_ctrl: 21 } },
    { success: true, result: { enabled: false } },
  ];

  globalThis.fetch = (async () => {
    const payload = responses.shift();
    if (!payload) throw new Error("Unexpected fetch call");
    return createJsonResponse(payload);
  }) as typeof fetch;

  try {
    const client = new FreeboxClient({
      host: "mafreebox.freebox.fr",
      appId: "fr.freebox.mcp",
      appName: "Freebox MCP",
      appVersion: "1.4.0",
      deviceName: "Claude AI",
    });

    await client.startAuthorization();

    const config = await client.getFtpConfig();
    assert.ok(config);
    assert.equal((config as { enabled: boolean }).enabled, true);

    const updated = await client.setFtpConfig({ enabled: false });
    assert.ok(updated);
  } finally {
    globalThis.fetch = originalFetch;
    delete process.env.FREEBOX_TOKEN_FILE;
    rmSync(tempDir, { recursive: true, force: true });
  }
});

test("Switch: status and port stats", async () => {
  const tempDir = mkdtempSync(join(tmpdir(), "freebox-mcp-"));
  const tokenFile = join(tempDir, "token.json");
  process.env.FREEBOX_TOKEN_FILE = tokenFile;
  const originalFetch = globalThis.fetch;

  const responses = [
    { api_version: "8.0" },
    { success: true, result: { app_token: "token-6b", track_id: 11 } },
    { success: true, result: { logged_in: false, challenge: "ch6b" } },
    { success: true, result: { session_token: "sess6b", permissions: { settings: true } } },
    { success: true, result: [{ id: 1, link: true, speed: "1000fd" }, { id: 2, link: false }] },
    { success: true, result: { rx_good_octets: 123456, tx_octets: 789012 } },
  ];

  globalThis.fetch = (async () => {
    const payload = responses.shift();
    if (!payload) throw new Error("Unexpected fetch call");
    return createJsonResponse(payload);
  }) as typeof fetch;

  try {
    const client = new FreeboxClient({
      host: "mafreebox.freebox.fr",
      appId: "fr.freebox.mcp",
      appName: "Freebox MCP",
      appVersion: "1.4.0",
      deviceName: "Claude AI",
    });

    await client.startAuthorization();

    const status = await client.getSwitchStatus();
    assert.ok(Array.isArray(status));

    const stats = await client.getSwitchPortStats(1);
    assert.ok(stats);
  } finally {
    globalThis.fetch = originalFetch;
    delete process.env.FREEBOX_TOKEN_FILE;
    rmSync(tempDir, { recursive: true, force: true });
  }
});

test("LCD config: get and update", async () => {
  const tempDir = mkdtempSync(join(tmpdir(), "freebox-mcp-"));
  const tokenFile = join(tempDir, "token.json");
  process.env.FREEBOX_TOKEN_FILE = tokenFile;
  const originalFetch = globalThis.fetch;

  const responses = [
    { api_version: "8.0" },
    { success: true, result: { app_token: "token-6c", track_id: 12 } },
    { success: true, result: { logged_in: false, challenge: "ch6c" } },
    { success: true, result: { session_token: "sess6c", permissions: { settings: true } } },
    { success: true, result: { brightness: 50, orientation: 0 } },
    { success: true, result: { brightness: 80 } },
  ];

  globalThis.fetch = (async () => {
    const payload = responses.shift();
    if (!payload) throw new Error("Unexpected fetch call");
    return createJsonResponse(payload);
  }) as typeof fetch;

  try {
    const client = new FreeboxClient({
      host: "mafreebox.freebox.fr",
      appId: "fr.freebox.mcp",
      appName: "Freebox MCP",
      appVersion: "1.4.0",
      deviceName: "Claude AI",
    });

    await client.startAuthorization();

    const config = await client.getLcdConfig();
    assert.ok(config);

    const updated = await client.setLcdConfig({ brightness: 80 });
    assert.ok(updated);
  } finally {
    globalThis.fetch = originalFetch;
    delete process.env.FREEBOX_TOKEN_FILE;
    rmSync(tempDir, { recursive: true, force: true });
  }
});

test("Share links: list, create, get, delete", async () => {
  const tempDir = mkdtempSync(join(tmpdir(), "freebox-mcp-"));
  const tokenFile = join(tempDir, "token.json");
  process.env.FREEBOX_TOKEN_FILE = tokenFile;
  const originalFetch = globalThis.fetch;

  const responses = [
    { api_version: "8.0" },
    { success: true, result: { app_token: "token-6d", track_id: 13 } },
    { success: true, result: { logged_in: false, challenge: "ch6d" } },
    { success: true, result: { session_token: "sess6d", permissions: { explorer: true } } },
    { success: true, result: [{ token: "abc123", path: "/Disque dur/Photos" }] },
    { success: true, result: { token: "def456", path: "/Disque dur/Films", expire: 0 } },
    { success: true, result: { token: "def456", path: "/Disque dur/Films" } },
    { success: true, result: {} },
  ];

  globalThis.fetch = (async () => {
    const payload = responses.shift();
    if (!payload) throw new Error("Unexpected fetch call");
    return createJsonResponse(payload);
  }) as typeof fetch;

  try {
    const client = new FreeboxClient({
      host: "mafreebox.freebox.fr",
      appId: "fr.freebox.mcp",
      appName: "Freebox MCP",
      appVersion: "1.4.0",
      deviceName: "Claude AI",
    });

    await client.startAuthorization();

    const links = await client.listShareLinks();
    assert.ok(Array.isArray(links));

    const created = await client.createShareLink({ path: "/Disque dur/Films" });
    assert.ok(created);

    const link = await client.getShareLink("def456");
    assert.ok(link);

    const deleted = await client.deleteShareLink("def456");
    assert.ok(deleted !== undefined);
  } finally {
    globalThis.fetch = originalFetch;
    delete process.env.FREEBOX_TOKEN_FILE;
    rmSync(tempDir, { recursive: true, force: true });
  }
});

test("AirMedia: config and receivers", async () => {
  const tempDir = mkdtempSync(join(tmpdir(), "freebox-mcp-"));
  const tokenFile = join(tempDir, "token.json");
  process.env.FREEBOX_TOKEN_FILE = tokenFile;
  const originalFetch = globalThis.fetch;

  const responses = [
    { api_version: "8.0" },
    { success: true, result: { app_token: "token-6e", track_id: 14 } },
    { success: true, result: { logged_in: false, challenge: "ch6e" } },
    { success: true, result: { session_token: "sess6e", permissions: { settings: true } } },
    { success: true, result: { enabled: true, password: "" } },
    { success: true, result: [{ name: "Freebox Player", type: "video" }] },
  ];

  globalThis.fetch = (async () => {
    const payload = responses.shift();
    if (!payload) throw new Error("Unexpected fetch call");
    return createJsonResponse(payload);
  }) as typeof fetch;

  try {
    const client = new FreeboxClient({
      host: "mafreebox.freebox.fr",
      appId: "fr.freebox.mcp",
      appName: "Freebox MCP",
      appVersion: "1.4.0",
      deviceName: "Claude AI",
    });

    await client.startAuthorization();

    const config = await client.getAirmediaConfig();
    assert.ok(config);

    const receivers = await client.getAirmediaReceivers();
    assert.ok(Array.isArray(receivers));
  } finally {
    globalThis.fetch = originalFetch;
    delete process.env.FREEBOX_TOKEN_FILE;
    rmSync(tempDir, { recursive: true, force: true });
  }
});

test("Download file priority: set priority for torrent file", async () => {
  const tempDir = mkdtempSync(join(tmpdir(), "freebox-mcp-"));
  const tokenFile = join(tempDir, "token.json");
  process.env.FREEBOX_TOKEN_FILE = tokenFile;
  const originalFetch = globalThis.fetch;

  const responses = [
    { api_version: "8.0" },
    { success: true, result: { app_token: "token-5", track_id: 5 } },
    { success: true, result: { logged_in: false, challenge: "ch5" } },
    { success: true, result: { session_token: "sess5", permissions: { downloads: true } } },
    // setDownloadFilePriority
    { success: true, result: { priority: "high" } },
  ];

  globalThis.fetch = (async () => {
    const payload = responses.shift();
    if (!payload) throw new Error("Unexpected fetch call");
    return createJsonResponse(payload);
  }) as typeof fetch;

  try {
    const client = new FreeboxClient({
      host: "mafreebox.freebox.fr",
      appId: "fr.freebox.mcp",
      appName: "Freebox MCP",
      appVersion: "1.3.0",
      deviceName: "Claude AI",
    });

    await client.startAuthorization();

    const result = await client.setDownloadFilePriority(1, 2, "high");
    assert.ok(result);
  } finally {
    globalThis.fetch = originalFetch;
    delete process.env.FREEBOX_TOKEN_FILE;
    rmSync(tempDir, { recursive: true, force: true });
  }
});

test("DHCP cleanup: dynamic leases, config update, WiFi BSS toggle", async () => {
  const tempDir = mkdtempSync(join(tmpdir(), "freebox-mcp-"));
  const tokenFile = join(tempDir, "token.json");
  process.env.FREEBOX_TOKEN_FILE = tokenFile;
  const originalFetch = globalThis.fetch;

  const responses = [
    { api_version: "8.0" },
    { success: true, result: { app_token: "token-c1", track_id: 20 } },
    { success: true, result: { logged_in: false, challenge: "chc1" } },
    { success: true, result: { session_token: "sessc1", permissions: { settings: true } } },
    { success: true, result: [{ mac: "AA:BB:CC:DD:EE:FF", ip: "192.168.1.50", hostname: "phone" }] },
    { success: true, result: { enabled: true, ip_range_start: "192.168.1.10" } },
    { success: true, result: { enabled: true } },
  ];

  globalThis.fetch = (async () => {
    const payload = responses.shift();
    if (!payload) throw new Error("Unexpected fetch call");
    return createJsonResponse(payload);
  }) as typeof fetch;

  try {
    const client = new FreeboxClient({
      host: "mafreebox.freebox.fr",
      appId: "fr.freebox.mcp",
      appName: "Freebox MCP",
      appVersion: "1.5.0",
      deviceName: "Claude AI",
    });

    await client.startAuthorization();

    const leases = await client.getDhcpDynamicLeases();
    assert.ok(Array.isArray(leases));

    const config = await client.updateDhcpConfig({ ip_range_start: "192.168.1.10" });
    assert.ok(config);

    const bss = await client.setWifiBss("wifibss1", true);
    assert.ok(bss);
  } finally {
    globalThis.fetch = originalFetch;
    delete process.env.FREEBOX_TOKEN_FILE;
    rmSync(tempDir, { recursive: true, force: true });
  }
});

test("File system: info, mkdir, rename, move, copy, delete, hash", async () => {
  const tempDir = mkdtempSync(join(tmpdir(), "freebox-mcp-"));
  const tokenFile = join(tempDir, "token.json");
  process.env.FREEBOX_TOKEN_FILE = tokenFile;
  const originalFetch = globalThis.fetch;

  const responses = [
    { api_version: "8.0" },
    { success: true, result: { app_token: "token-9a", track_id: 21 } },
    { success: true, result: { logged_in: false, challenge: "ch9a" } },
    { success: true, result: { session_token: "sess9a", permissions: { explorer: true } } },
    { success: true, result: { name: "photo.jpg", size: 1024, type: "file" } },
    { success: true, result: { path: "/Disque dur/NewDir" } },
    { success: true, result: { src: "/Disque dur/old.txt", dst: "new.txt" } },
    { success: true, result: { id: 1, type: "mv", state: "running" } },
    { success: true, result: { id: 2, type: "cp", state: "running" } },
    { success: true, result: { id: 3, type: "rm", state: "running" } },
    { success: true, result: { id: 4, type: "hash", state: "running" } },
  ];

  globalThis.fetch = (async () => {
    const payload = responses.shift();
    if (!payload) throw new Error("Unexpected fetch call");
    return createJsonResponse(payload);
  }) as typeof fetch;

  try {
    const client = new FreeboxClient({
      host: "mafreebox.freebox.fr",
      appId: "fr.freebox.mcp",
      appName: "Freebox MCP",
      appVersion: "1.5.0",
      deviceName: "Claude AI",
    });

    await client.startAuthorization();

    const info = await client.getFileInfo("/Disque dur/photo.jpg");
    assert.ok(info);
    assert.equal((info as { name: string }).name, "photo.jpg");

    const dir = await client.createDirectory("/Disque dur/", "NewDir");
    assert.ok(dir);

    const renamed = await client.renameFile("/Disque dur/old.txt", "new.txt");
    assert.ok(renamed);

    const moved = await client.moveFiles(["/Disque dur/file.txt"], "/Disque dur/Backup/");
    assert.ok(moved);

    const copied = await client.copyFiles(["/Disque dur/file.txt"], "/Disque dur/Backup/");
    assert.ok(copied);

    const deleted = await client.deleteFiles(["/Disque dur/old.txt"]);
    assert.ok(deleted);

    const hash = await client.hashFile("/Disque dur/photo.jpg", "sha256");
    assert.ok(hash);
  } finally {
    globalThis.fetch = originalFetch;
    delete process.env.FREEBOX_TOKEN_FILE;
    rmSync(tempDir, { recursive: true, force: true });
  }
});

test("Connection & network config: connection config, logs, IPv6, FTTH, LAN, notifications, port forwarding update", async () => {
  const tempDir = mkdtempSync(join(tmpdir(), "freebox-mcp-"));
  const tokenFile = join(tempDir, "token.json");
  process.env.FREEBOX_TOKEN_FILE = tokenFile;
  const originalFetch = globalThis.fetch;

  const responses = [
    { api_version: "8.0" },
    { success: true, result: { app_token: "token-10a", track_id: 22 } },
    { success: true, result: { logged_in: false, challenge: "ch10a" } },
    { success: true, result: { session_token: "sess10a", permissions: { settings: true } } },
    { success: true, result: { type: "ethernet", ping: true, remote_access: false } },
    { success: true, result: [{ date: 1700000000, type: "link_up" }] },
    { success: true, result: { ipv6_enabled: true, delegated_prefix: "2a01::" } },
    { success: true, result: { sfp_present: true, sfp_serial: "ABC123" } },
    { success: true, result: { ip: "192.168.1.254", name: "Freebox", mode: "router" } },
    { success: true, result: { ip: "192.168.1.254" } },
    { success: true, result: [{ id: 1, type: "update_available", msg: "Mise à jour disponible" }] },
    { success: true, result: { id: 1, enabled: true, lan_ip: "192.168.1.100" } },
  ];

  globalThis.fetch = (async () => {
    const payload = responses.shift();
    if (!payload) throw new Error("Unexpected fetch call");
    return createJsonResponse(payload);
  }) as typeof fetch;

  try {
    const client = new FreeboxClient({
      host: "mafreebox.freebox.fr",
      appId: "fr.freebox.mcp",
      appName: "Freebox MCP",
      appVersion: "1.5.0",
      deviceName: "Claude AI",
    });

    await client.startAuthorization();

    const connConfig = await client.getConnectionConfig();
    assert.ok(connConfig);

    const logs = await client.getConnectionLogs();
    assert.ok(Array.isArray(logs));

    const ipv6 = await client.getIpv6Config();
    assert.ok(ipv6);

    const ftth = await client.getFtthInfo();
    assert.ok(ftth);

    const lanConfig = await client.getLanConfig();
    assert.ok(lanConfig);
    assert.equal((lanConfig as { ip: string }).ip, "192.168.1.254");

    const lanUpdated = await client.setLanConfig({ ip: "192.168.1.254" });
    assert.ok(lanUpdated);

    const notifications = await client.getNotifications();
    assert.ok(Array.isArray(notifications));

    const portUpdated = await client.updatePortForwarding(1, { enabled: true, lan_ip: "192.168.1.100" });
    assert.ok(portUpdated);
  } finally {
    globalThis.fetch = originalFetch;
    delete process.env.FREEBOX_TOKEN_FILE;
    rmSync(tempDir, { recursive: true, force: true });
  }
});

test("WiFi advanced: MAC filter, temp disable, MLO config", async () => {
  const tempDir = mkdtempSync(join(tmpdir(), "freebox-mcp-"));
  const tokenFile = join(tempDir, "token.json");
  process.env.FREEBOX_TOKEN_FILE = tokenFile;
  const originalFetch = globalThis.fetch;

  const responses = [
    { api_version: "8.0" },
    { success: true, result: { app_token: "token-11a", track_id: 23 } },
    { success: true, result: { logged_in: false, challenge: "ch11a" } },
    { success: true, result: { session_token: "sess11a", permissions: { settings: true } } },
    { success: true, result: [{ mac: "AA:BB:CC:DD:EE:FF", comment: "allowed" }] },
    { success: true, result: { remaining: 0, active: false } },
    { success: true, result: { remaining: 3600, active: true } },
    { success: true, result: { enabled: true, links: [{ id: "mlo1" }] } },
  ];

  globalThis.fetch = (async () => {
    const payload = responses.shift();
    if (!payload) throw new Error("Unexpected fetch call");
    return createJsonResponse(payload);
  }) as typeof fetch;

  try {
    const client = new FreeboxClient({
      host: "mafreebox.freebox.fr",
      appId: "fr.freebox.mcp",
      appName: "Freebox MCP",
      appVersion: "1.5.0",
      deviceName: "Claude AI",
    });

    await client.startAuthorization();

    const macFilter = await client.getWifiMacFilter();
    assert.ok(Array.isArray(macFilter));

    const tempStatus = await client.getWifiTempDisableStatus();
    assert.ok(tempStatus);
    assert.equal((tempStatus as { active: boolean }).active, false);

    const tempDisable = await client.setWifiTempDisable(3600);
    assert.ok(tempDisable);

    const mlo = await client.getWifiMloConfig();
    assert.ok(mlo);
  } finally {
    globalThis.fetch = originalFetch;
    delete process.env.FREEBOX_TOKEN_FILE;
    rmSync(tempDir, { recursive: true, force: true });
  }
});

test("VM advanced: create, restart, delete, distros", async () => {
  const tempDir = mkdtempSync(join(tmpdir(), "freebox-mcp-"));
  const tokenFile = join(tempDir, "token.json");
  process.env.FREEBOX_TOKEN_FILE = tokenFile;
  const originalFetch = globalThis.fetch;

  const responses = [
    { api_version: "8.0" },
    { success: true, result: { app_token: "token-11b", track_id: 24 } },
    { success: true, result: { logged_in: false, challenge: "ch11b" } },
    { success: true, result: { session_token: "sess11b", permissions: { settings: true } } },
    { success: true, result: { id: 1, name: "test-vm", status: "stopped" } },
    { success: true },
    { success: true },
    { success: true, result: [{ name: "Debian 12", url: "https://example.com/debian12.qcow2" }] },
  ];

  globalThis.fetch = (async () => {
    const payload = responses.shift();
    if (!payload) throw new Error("Unexpected fetch call");
    return createJsonResponse(payload);
  }) as typeof fetch;

  try {
    const client = new FreeboxClient({
      host: "mafreebox.freebox.fr",
      appId: "fr.freebox.mcp",
      appName: "Freebox MCP",
      appVersion: "1.5.0",
      deviceName: "Claude AI",
    });

    await client.startAuthorization();

    const vm = await client.createVm({ name: "test-vm", vcpus: 2, memory: 1024 });
    assert.ok(vm);

    await client.restartVm(1);

    await client.deleteVm(1);

    const distros = await client.getVmDistros();
    assert.ok(Array.isArray(distros));
  } finally {
    globalThis.fetch = originalFetch;
    delete process.env.FREEBOX_TOKEN_FILE;
    rmSync(tempDir, { recursive: true, force: true });
  }
});
