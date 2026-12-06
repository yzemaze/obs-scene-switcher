
const fields = [
  "domain",
  "host",
  "port",
  "password",
  "targetScene",
  "defaultScene"
];

const api = typeof browser === "undefined" ? chrome : browser;
const $ = id => document.getElementById(id);
const status = message => $("status").textContent = message;

async function load() {
  const settings = await api.storage.local.get({
    domain: "example.com",
    host: "localhost",
    port: 4455,
    password: "",
    targetScene: "",
    defaultScene: ""
  });

  fields.forEach(key => {
    $(key).value = settings[key] ?? "";
  });
}

function getSettings() {
  return Object.fromEntries(
    fields.map(key => [
      key,
      key === "password"
        ? $(key).value
        : key === "port"
          ? Number($(key).value)
          : $(key).value.trim()
    ])
  );
}

async function save() {
  const settings = getSettings();

  if (
    !settings.domain ||
    !settings.host ||
    !settings.port ||
    !settings.targetScene ||
    !settings.defaultScene
  ) {
    status("Please complete all settings.");
    return;
  }

  const result = await api.runtime.sendMessage({
    type: "saveSettings",
    settings
  });

  status(result.success
    ? "Settings saved and connected to OBS."
    : "Settings saved, but connection failed: " + result.error);
}

async function refreshScenes() {
  status("Connecting to OBS...");

  try {
    await api.runtime.sendMessage({
      type: "refreshScenes"
    });
  } catch (error) {
    status("Could not connect to OBS: " + error.message);
  }
}

api.runtime.onMessage.addListener(message => {
  if (message.type === "connectionStatus") {
    status(message.message);
    return;
  }

  if (message.type !== "scenes") return;

  const scenes = message.scenes || [];

  ["targetScene", "defaultScene"].forEach(id => {
    const select = $(id);
    const previous = select.value;

    select.innerHTML = "";

    scenes.forEach(scene => {
      const option = document.createElement("option");
      option.value = scene.sceneName;
      option.textContent = scene.sceneName;
      select.appendChild(option);
    });

    if (scenes.some(s => s.sceneName === previous)) {
      select.value = previous;
    }
  });

  status(`Loaded ${scenes.length} OBS scenes.`);
});

$("save").addEventListener("click", save);
$("refresh").addEventListener("click", refreshScenes);

$("test").addEventListener("click", async () => {
  status("Testing OBS connection...");

  try {
    const result = await api.runtime.sendMessage({
      type: "testConnection",
      settings: getSettings()
    });

    status(result.success
      ? "Connected and authenticated successfully!"
      : "Connection failed: " + result.error);
  } catch (error) {
    status("Error: " + error.message);
  }
});


load();
