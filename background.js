
const DEFAULTS = {
  domain: "example.com",
  targetScene: "",
  defaultScene: "",
  host: "127.0.0.1",
  port: 4455,
  password: ""
};

let settings = { ...DEFAULTS };
let socket = null;
let identified = false;
let reconnectTimer = null;
let trackedWindowId = null;
let lastScene = null;
let requestCounter = 0;
let pendingRequests = new Map();
let connectionPromise = null;
let keepAliveTimer = null;

const api = typeof browser === "undefined" ? chrome : browser;
const isManifestV3 = api.runtime.getManifest().manifest_version === 3;

function status(message) {
  api.runtime.sendMessage({
    type: "connectionStatus",
    message
  }).catch(() => {});
}

async function hash(value) {
  const result = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(value)
  );

  const bytes = new Uint8Array(result);
  let binary = "";
  bytes.forEach(b => binary += String.fromCharCode(b));
  return btoa(binary);
}

async function authenticate(auth) {
  const secret = await hash(settings.password + auth.salt);
  return hash(secret + auth.challenge);
}

function rejectPending(error) {
  for (const [id, pending] of pendingRequests) {
    clearTimeout(pending.timer);
    pending.reject(error);
  }
  pendingRequests.clear();
}

function request(type, data = {}) {
  return new Promise((resolve, reject) => {
    if (!identified || socket?.readyState !== WebSocket.OPEN) {
      reject(new Error("OBS is not connected."));
      return;
    }

    const requestId = String(++requestCounter);

    const timer = setTimeout(() => {
      pendingRequests.delete(requestId);
      reject(new Error("OBS request timed out."));
    }, 5000);

    pendingRequests.set(requestId, {
      resolve,
      reject,
      timer,
      type
    });

    socket.send(JSON.stringify({
      op: 6,
      d: {
        requestType: type,
        requestId,
        ...(Object.keys(data).length ? { requestData: data } : {})
      }
    }));
  });
}

function stopKeepAlive() {
  clearInterval(keepAliveTimer);
  keepAliveTimer = null;
}

function startKeepAlive() {
  if (!isManifestV3) return;

  stopKeepAlive();
  keepAliveTimer = setInterval(() => {
    request("GetVersion").catch(() => {});
  }, 20_000);
}

function connect() {
  clearTimeout(reconnectTimer);
  stopKeepAlive();

  if (socket) {
    socket.onclose = null;
    socket.close();
  }

  identified = false;

  return new Promise((resolve, reject) => {
    let settled = false;

    const finish = (error) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      error ? reject(error) : resolve(true);
    };

    const timer = setTimeout(() => {
      finish(new Error("Connection to OBS timed out."));
    }, 5000);

    try {
      socket = new WebSocket(
        `ws://${settings.host}:${settings.port}`
      );
    } catch (error) {
      finish(error);
      return;
    }

    socket.onopen = () => status("WebSocket connected. Authenticating...");

    socket.onmessage = async event => {
      const message = JSON.parse(event.data);

      if (message.op === 0) {
        try {
          const auth = message.d.authentication;
          const authentication = auth
            ? await authenticate(auth)
            : undefined;

          socket.send(JSON.stringify({
            op: 1,
            d: {
              rpcVersion: 1,
              ...(authentication ? { authentication } : {})
            }
          }));
        } catch (error) {
          finish(new Error("Authentication calculation failed."));
        }
      }

      if (message.op === 2) {
        identified = true;
        startKeepAlive();
        status("Connected and authenticated with OBS.");
        finish();
        updateScene();
      }

      if (message.op === 7) {
        const response = message.d;
        const pending = pendingRequests.get(response.requestId);

        if (!pending) return;

        clearTimeout(pending.timer);
        pendingRequests.delete(response.requestId);

        if (!response.requestStatus?.result) {
          pending.reject(new Error(
            response.requestStatus?.comment ||
            "OBS rejected the request."
          ));
        } else {
          pending.resolve(response.responseData || {});
        }
      }
    };

    socket.onerror = () => {
      finish(new Error(
        "WebSocket error. Check OBS server and port."
      ));
    };

    socket.onclose = event => {
      identified = false;
      stopKeepAlive();
      rejectPending(new Error("OBS connection closed."));

      finish(new Error(
        event.code === 4009
          ? "OBS authentication failed. Check your password."
          : `OBS disconnected (code ${event.code}).`
      ));

      status("Disconnected from OBS. Reconnecting...");

      reconnectTimer = setTimeout(connect, 3000);
    };
  });
}

async function ensureConnected() {
  if (identified && socket?.readyState === WebSocket.OPEN) {
    return true;
  }

  if (!connectionPromise) {
    startConnection();
  }

  return connectionPromise;
}

function startConnection() {
  const attempt = connect();
  const trackedAttempt = attempt.finally(() => {
    if (connectionPromise === trackedAttempt) {
      connectionPromise = null;
    }
  });
  connectionPromise = trackedAttempt;
  return trackedAttempt;
}

function matchesDomain(url) {
  let page;
  try {
    page = new URL(url);
  } catch {
    return false;
  }

  const hostname = page.hostname.toLowerCase();
  return String(settings.domain || "").split(/\r?\n/).some(value => {
    const filter = value.trim().toLowerCase().replace(/^https?:\/\//, "");
    if (!filter) return false;

    const pathStart = filter.indexOf("/");
    const domain = (pathStart === -1 ? filter : filter.slice(0, pathStart))
      .replace(/^\*\./, "")
      .replace(/^\./, "")
      .replace(/\.$/, "");

    if (!domain || (hostname !== domain && !hostname.endsWith("." + domain))) {
      return false;
    }

    const filterPath = pathStart === -1
      ? ""
      : filter.slice(pathStart).split(/[?#]/, 1)[0].replace(/\/+$/, "");
    if (!filterPath || filterPath === "/") return true;

    if (filterPath.includes("*")) {
      const pathRegex = filterPath
        .split("*")
        .map(part => part.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"))
        .join(".*");
      return new RegExp(`^${pathRegex}(?:$|/)`).test(page.pathname);
    }

    return page.pathname === filterPath ||
      page.pathname.startsWith(filterPath + "/");
  });
}

async function updateScene() {
  if (trackedWindowId === null) {
    status("Waiting for an active Firefox window.");
    return;
  }

  const tabs = await api.tabs.query({
    active: true,
    windowId: trackedWindowId
  });

  const tab = tabs[0];
  if (!tab?.url) {
    status("Could not read the active tab URL.");
    return;
  }

  const domainMatches = matchesDomain(tab.url);
  const scene = domainMatches
    ? settings.targetScene
    : settings.defaultScene;

  let hostname = "unknown host";
  try {
    hostname = new URL(tab.url).hostname;
  } catch {}

  status(`Tab ${hostname} ${domainMatches ? "matches" : "does not match"} the configured site filters; ${scene ? `selected scene: ${scene}.` : "no scene is configured for this case."}`);

  if (!scene || scene === lastScene) return;

  try {
    await ensureConnected();

    await request("SetCurrentProgramScene", {
      sceneName: scene
    });

    lastScene = scene;
    status("Active OBS scene: " + scene);
  } catch (error) {
    status(error.message);
  }
}

async function initialize() {
  settings = {
    ...DEFAULTS,
    ...(await api.storage.local.get(DEFAULTS))
  };

  try {
    const win = await api.windows.getLastFocused();
    if (win.id !== undefined) trackedWindowId = win.id;
  } catch {}

  if (isManifestV3 && api.alarms) {
    api.alarms.create("obs-scene-switcher-reconnect", {
      periodInMinutes: 0.5
    });
  }

  try {
    await ensureConnected();
  } catch (error) {
    status(error.message);
  }

  updateScene();
}

api.windows.onFocusChanged.addListener(id => {
  if (id === api.windows.WINDOW_ID_NONE) return;
  trackedWindowId = id;
  updateScene();
});

api.tabs.onActivated.addListener(info => {
  trackedWindowId = info.windowId;
  updateScene();
});

api.tabs.onUpdated.addListener((id, change, tab) => {
  if (
    tab.windowId === trackedWindowId &&
    tab.active &&
    (change.url || change.status === "complete")
  ) {
    updateScene();
  }
});

if (isManifestV3 && api.alarms) {
  api.alarms.onAlarm.addListener(alarm => {
    if (alarm.name !== "obs-scene-switcher-reconnect") return;
    ensureConnected().then(updateScene).catch(error => status(error.message));
  });
}

api.runtime.onMessage.addListener(async message => {
  if (message.type === "saveSettings") {
    await api.storage.local.set(message.settings);

    settings = {
      ...DEFAULTS,
      ...message.settings
    };

    lastScene = null;

    try {
      await startConnection();
      await updateScene();
      return { success: true };
    } catch (error) {
      return { success: false, error: error.message };
    }
  }

  if (message.type === "testConnection") {
    try {
      if (message.settings) {
        settings = {
          ...DEFAULTS,
          ...message.settings
        };
      }

      await startConnection();
      return { success: identified };
    } catch (error) {
      return { success: false, error: error.message };
    }
  }

  if (message.type === "refreshScenes") {
    try {
      await ensureConnected();

      const result = await request("GetSceneList");

      api.runtime.sendMessage({
        type: "scenes",
        scenes: result.scenes || []
      }).catch(() => {});

      return { success: true };
    } catch (error) {
      return { success: false, error: error.message };
    }
  }
});

initialize();
