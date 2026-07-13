const farm = document.querySelector("#farm");
const params = new URLSearchParams(location.search);
const previewMode = params.get("preview") === "1";
const allowedStates = new Set(["idle", "water", "harvest"]);
const storageKey = "focus-farm-local-v1";
const stageNames = ["种子", "发芽", "幼苗", "开花", "成熟"];
const cropDefinitions = {
  tomato: { name: "小番茄", inventory: "tomato", yield: 3 },
  carrot: { name: "胡萝卜", inventory: "carrot", yield: 3 },
  sunflower: { name: "向日葵", inventory: "sunflower", yield: 4 },
};

let state = allowedStates.has(params.get("state")) ? params.get("state") : "idle";
let selectedPlot = "tomato";
let managerTab = "farm";
let localState = loadLocalState();
let seconds = previewMode ? 18 * 60 + 42 : localState.focus.remainingSeconds;
let paused = previewMode ? false : !localState.focus.running;
let saveTick = 0;

const timerText = document.querySelector("#timerText");
const cropText = document.querySelector("#cropText");
const pauseButton = document.querySelector("#pauseButton");
const pet = document.querySelector("#pet");
const eventAction = document.querySelector("#eventAction");
const eventText = document.querySelector("#eventText");
const harvestAction = document.querySelector("#harvestAction");
const manager = document.querySelector("#manager");
const manageButton = document.querySelector("#manageButton");
const closeManager = document.querySelector("#closeManager");
const visitButton = document.querySelector("#visitButton");
const harvestReadyButton = document.querySelector("#harvestReadyButton");
const reduceMotion = document.querySelector("#reduceMotion");
const exitButton = document.querySelector("#exitButton");
const focusPreset = document.querySelector("#focusPreset");
const focusStartButton = document.querySelector("#focusStartButton");
const focusPauseButton = document.querySelector("#focusPauseButton");
const focusResetButton = document.querySelector("#focusResetButton");
const cityInput = document.querySelector("#cityInput");
const weatherSummary = document.querySelector("#weatherSummary");
const refreshWeatherButton = document.querySelector("#refreshWeatherButton");
const autoLaunch = document.querySelector("#autoLaunch");
const resetDataButton = document.querySelector("#resetDataButton");

function defaultLocalState() {
  const now = Date.now();
  return {
    version: 1,
    updatedAt: now,
    lastFarmAt: now,
    lastStealAt: now,
    plots: {
      tomato: { growth: 42, moisture: 68 },
      carrot: { growth: 72, moisture: 74 },
      sunflower: { growth: 100, moisture: 82 },
    },
    inventory: { tomato: 0, carrot: 0, sunflower: 0 },
    pet: { level: 1, xp: 0, farmActions: 0, steals: 0, harvests: 0 },
    focus: {
      durationMinutes: 25,
      remainingSeconds: 25 * 60,
      running: false,
      started: false,
      completed: 0,
    },
    settings: { city: "Shanghai", reduceMotion: false },
    weatherData: {
      type: "clear",
      label: "尚未更新",
      temperature: null,
      precipitation: null,
      windSpeed: null,
      updatedAt: 0,
      appliedDay: "",
    },
  };
}

function loadLocalState() {
  const fallback = defaultLocalState();
  if (previewMode) return fallback;
  try {
    const saved = JSON.parse(localStorage.getItem(storageKey));
    if (!saved || saved.version !== 1) return fallback;
    const merged = {
      ...fallback,
      ...saved,
      plots: { ...fallback.plots, ...saved.plots },
      inventory: { ...fallback.inventory, ...saved.inventory },
      pet: { ...fallback.pet, ...saved.pet },
      focus: { ...fallback.focus, ...saved.focus },
      settings: { ...fallback.settings, ...saved.settings },
      weatherData: { ...fallback.weatherData, ...saved.weatherData },
    };
    applyOfflineProgress(merged);
    localStorage.setItem(storageKey, JSON.stringify(merged));
    return merged;
  } catch {
    return fallback;
  }
}

function applyOfflineProgress(value) {
  const elapsed = Math.min(4 * 60 * 60 * 1000, Math.max(0, Date.now() - Number(value.updatedAt || Date.now())));
  const cycles = Math.floor(elapsed / 30000);
  if (cycles) {
    Object.values(value.plots).forEach((plot) => {
      plot.growth = clamp(plot.growth + cycles * 2, 0, 100);
      plot.moisture = clamp(plot.moisture - cycles, 18, 100);
    });
    value.pet.farmActions += cycles;
    addPetXp(value, cycles);
  }

  if (value.focus.running) {
    const elapsedSeconds = Math.floor(elapsed / 1000);
    if (elapsedSeconds >= value.focus.remainingSeconds) {
      value.focus.running = false;
      value.focus.started = false;
      value.focus.completed += 1;
      value.focus.remainingSeconds = value.focus.durationMinutes * 60;
      rewardFocus(value);
    } else {
      value.focus.remainingSeconds -= elapsedSeconds;
    }
  }

  if (cycles || elapsed > 0) {
    value.updatedAt = Date.now();
    value.lastFarmAt = value.updatedAt;
    value.lastStealAt = value.updatedAt;
  }
}

function saveLocalState() {
  localState.updatedAt = Date.now();
  localState.focus.remainingSeconds = seconds;
  localState.focus.running = !paused && localState.focus.started;
  if (!previewMode) localStorage.setItem(storageKey, JSON.stringify(localState));
}

function stageFor(growth) {
  if (growth < 12) return 0;
  if (growth < 35) return 1;
  if (growth < 65) return 2;
  if (growth < 100) return 3;
  return 4;
}

function addPetXp(target, amount) {
  target.pet.xp += amount;
  while (target.pet.xp >= target.pet.level * 20) {
    target.pet.xp -= target.pet.level * 20;
    target.pet.level += 1;
  }
}

function renderFarm() {
  farm.dataset.weather = localState.weatherData.updatedAt ? localState.weatherData.type : "none";
  Object.entries(localState.plots).forEach(([key, value]) => {
    const plot = document.querySelector(`[data-plot="${key}"]`);
    const definition = cropDefinitions[key];
    const stage = stageFor(value.growth);
    plot.className = `plot plot--${key} stage-${stage}${value.moisture <= 25 ? " needs-water" : ""}`;
    plot.dataset.growth = String(value.growth);
    plot.setAttribute("aria-label", `${definition.name}，${stageNames[stage]}，成长 ${value.growth}%`);
  });
  renderSelectedPlot();
  renderManager();
}

function renderSelectedPlot(message) {
  if (message) {
    cropText.textContent = message;
    return;
  }
  const plot = localState.plots[selectedPlot];
  cropText.textContent = `${cropDefinitions[selectedPlot].name} · ${stageNames[stageFor(plot.growth)]}`;
}

function renderManager() {
  const petState = localState.pet;
  document.querySelector("#managerSummary").textContent = `自主耕作 ${petState.farmActions} 次，天气：${localState.weatherData.label}。`;
  document.querySelector("#petLevel").textContent = petState.level;
  document.querySelector("#petXp").textContent = `${petState.xp}/${petState.level * 20}`;
  document.querySelector("#harvestCount").textContent = petState.harvests;
  document.querySelector("#stealCount").textContent = petState.steals;
  document.querySelector("#tomatoCount").textContent = localState.inventory.tomato;
  document.querySelector("#carrotCount").textContent = localState.inventory.carrot;
  document.querySelector("#sunflowerCount").textContent = localState.inventory.sunflower;
  document.querySelector("#focusRemaining").textContent = formatTime(seconds);
  document.querySelector("#focusCompleted").textContent = localState.focus.completed;
  focusPreset.value = String(localState.focus.durationMinutes);
  focusPauseButton.textContent = paused ? "继续" : "暂停";
  cityInput.value = localState.settings.city;
  weatherSummary.textContent = weatherSummaryText();
  reduceMotion.checked = localState.settings.reduceMotion;
  farm.classList.toggle("reduce-motion", localState.settings.reduceMotion);
}

function weatherSummaryText() {
  const weather = localState.weatherData;
  if (weather.temperature === null) return "尚未获取实时天气";
  return `${weather.label} · ${Math.round(weather.temperature)}°C · 风 ${Math.round(weather.windSpeed || 0)} km/h`;
}

function setManagerTab(name) {
  managerTab = ["farm", "focus", "settings"].includes(name) ? name : "farm";
  document.querySelectorAll("[data-manager-tab]").forEach((button) => {
    button.classList.toggle("active", button.dataset.managerTab === managerTab);
  });
  document.querySelectorAll("[data-manager-panel]").forEach((panel) => {
    panel.classList.toggle("active", panel.dataset.managerPanel === managerTab);
  });
}

function setState(next) {
  state = allowedStates.has(next) ? next : "idle";
  farm.dataset.state = state;
  farm.classList.remove("is-watering");
  window.desktopFarm?.setState(state);
}

function formatTime(value) {
  const safe = Math.max(0, Number(value) || 0);
  const minutes = Math.floor(safe / 60);
  const rest = safe % 60;
  return `${String(minutes).padStart(2, "0")}:${String(rest).padStart(2, "0")}`;
}

function updateTimer() {
  let label = "待开始";
  if (previewMode || (!paused && localState.focus.started)) label = "专注中";
  else if (localState.focus.started) label = "已暂停";
  timerText.textContent = `${label} ${formatTime(seconds)}`;
  pauseButton.textContent = paused ? "开始" : "暂停";
  if (manager.classList.contains("open")) renderManager();
}

function startFocus() {
  localState.focus.started = true;
  paused = false;
  saveLocalState();
  updateTimer();
}

function toggleFocus() {
  if (!localState.focus.started) startFocus();
  else {
    paused = !paused;
    saveLocalState();
    updateTimer();
  }
}

function resetFocus() {
  paused = true;
  localState.focus.started = false;
  seconds = localState.focus.durationMinutes * 60;
  saveLocalState();
  updateTimer();
}

function setFocusDuration(minutes) {
  const duration = [1, 25, 45, 60].includes(Number(minutes)) ? Number(minutes) : 25;
  localState.focus.durationMinutes = duration;
  resetFocus();
}

function rewardFocus(target) {
  Object.values(target.plots).forEach((plot) => {
    plot.growth = clamp(plot.growth + 6, 0, 100);
    plot.moisture = clamp(plot.moisture + 2, 0, 100);
  });
  addPetXp(target, 5);
}

function completeFocus() {
  localState.focus.completed += 1;
  localState.focus.started = false;
  localState.focus.running = false;
  paused = true;
  seconds = localState.focus.durationMinutes * 60;
  rewardFocus(localState);
  saveLocalState();
  renderFarm();
  updateTimer();
  renderSelectedPlot("专注完成，三块田一起成长了");
  window.desktopFarm?.notify("专注完成", "小兔已经照料完农场，起来休息一下吧。");
}

function runAutoFarm({ animate = true } = {}) {
  Object.values(localState.plots).forEach((plot) => {
    plot.growth = clamp(plot.growth + 4, 0, 100);
    plot.moisture = clamp(plot.moisture - 2, 0, 100);
  });
  localState.pet.farmActions += 1;
  localState.lastFarmAt = Date.now();
  addPetXp(localState, 2);
  saveLocalState();
  renderFarm();
  renderSelectedPlot("小兔刚刚巡视完三块田");
  if (animate) pulseClass("is-farming", 2000);
}

function runSteal({ animate = true } = {}) {
  const keys = Object.keys(cropDefinitions);
  const key = keys[localState.pet.steals % keys.length];
  localState.inventory[cropDefinitions[key].inventory] += 1;
  localState.pet.steals += 1;
  localState.lastStealAt = Date.now();
  addPetXp(localState, 3);
  saveLocalState();
  renderFarm();
  renderSelectedPlot(`小兔从邻居田带回 1 份${cropDefinitions[key].name}`);
  if (animate) pulseClass("is-stealing", 1300);
}

function harvestPlot(key) {
  const plot = localState.plots[key];
  if (stageFor(plot.growth) !== 4) return false;
  const definition = cropDefinitions[key];
  localState.inventory[definition.inventory] += definition.yield;
  plot.growth = 8;
  plot.moisture = 62;
  localState.pet.harvests += 1;
  addPetXp(localState, 8);
  saveLocalState();
  renderFarm();
  renderSelectedPlot(`收获 ${definition.yield} 份${definition.name}`);
  return true;
}

function harvestAllReady() {
  const harvested = Object.keys(localState.plots).filter((key) => harvestPlot(key)).length;
  if (!harvested) renderSelectedPlot("还没有成熟作物，再等一会儿");
  else renderSelectedPlot(`已收获 ${harvested} 块成熟田地`);
}

function applyWeather(kind, { reward = true } = {}) {
  const effects = {
    clear: { growth: 3, moisture: -4 },
    cloudy: { growth: 1, moisture: 0 },
    rain: { growth: 2, moisture: 18 },
    hot: { growth: 1, moisture: -12 },
    wind: { growth: 0, moisture: -3 },
  };
  if (reward) {
    const effect = effects[kind] || effects.clear;
    Object.values(localState.plots).forEach((plot) => {
      plot.growth = clamp(plot.growth + effect.growth, 0, 100);
      plot.moisture = clamp(plot.moisture + effect.moisture, 0, 100);
    });
    addPetXp(localState, 1);
  }
  localState.weatherData.type = kind;
  saveLocalState();
  renderFarm();
}

function weatherLabel(kind) {
  return { clear: "晴天", cloudy: "阴天", rain: "雨天", hot: "高温", wind: "大风" }[kind] || "晴天";
}

function weatherTypeFor(current) {
  const code = Number(current.weather_code || 0);
  const temperature = Number(current.temperature_2m || 0);
  const precipitation = Number(current.precipitation || 0);
  const windSpeed = Number(current.wind_speed_10m || 0);
  if (temperature >= 32) return "hot";
  if (precipitation > 0.1 || (code >= 51 && code <= 67) || (code >= 80 && code <= 82) || code >= 95) return "rain";
  if (windSpeed >= 30) return "wind";
  if (code >= 1) return "cloudy";
  return "clear";
}

async function fetchJson(url, timeout = 8000) {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), timeout);
  try {
    const response = await fetch(url, { signal: controller.signal });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    return await response.json();
  } finally {
    window.clearTimeout(timer);
  }
}

async function refreshWeather() {
  const city = cityInput.value.trim();
  if (city.length < 2) {
    weatherSummary.textContent = "请输入至少两个字符的城市名";
    return;
  }

  refreshWeatherButton.disabled = true;
  weatherSummary.textContent = "正在获取天气";
  try {
    const geoUrl = new URL("https://geocoding-api.open-meteo.com/v1/search");
    geoUrl.searchParams.set("name", city);
    geoUrl.searchParams.set("count", "1");
    geoUrl.searchParams.set("language", "zh");
    geoUrl.searchParams.set("format", "json");
    const geo = await fetchJson(geoUrl);
    const place = geo.results?.[0];
    if (!place) throw new Error("没有找到这个城市");

    const forecastUrl = new URL("https://api.open-meteo.com/v1/forecast");
    forecastUrl.searchParams.set("latitude", String(place.latitude));
    forecastUrl.searchParams.set("longitude", String(place.longitude));
    forecastUrl.searchParams.set("current", "temperature_2m,weather_code,precipitation,wind_speed_10m");
    forecastUrl.searchParams.set("timezone", "auto");
    const forecast = await fetchJson(forecastUrl);
    if (!forecast.current) throw new Error("天气数据暂不可用");

    const kind = weatherTypeFor(forecast.current);
    const today = localDay();
    const reward = localState.weatherData.appliedDay !== today;
    localState.settings.city = place.name || city;
    localState.weatherData = {
      type: kind,
      label: `${place.name || city} · ${weatherLabel(kind)}`,
      temperature: Number(forecast.current.temperature_2m),
      precipitation: Number(forecast.current.precipitation),
      windSpeed: Number(forecast.current.wind_speed_10m),
      updatedAt: Date.now(),
      appliedDay: reward ? today : localState.weatherData.appliedDay,
    };
    applyWeather(kind, { reward });
    cityInput.value = localState.settings.city;
    renderSelectedPlot(reward ? `${weatherLabel(kind)}首次影响了今天的农场` : `${weatherLabel(kind)}已更新，今日成长已结算`);
  } catch (error) {
    weatherSummary.textContent = error.name === "AbortError" ? "天气请求超时，请稍后重试" : `天气更新失败：${error.message}`;
  } finally {
    refreshWeatherButton.disabled = false;
    renderManager();
  }
}

function localDay() {
  const date = new Date();
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

function pulseClass(className, duration) {
  farm.classList.remove(className);
  void farm.offsetWidth;
  farm.classList.add(className);
  window.setTimeout(() => farm.classList.remove(className), duration);
}

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

setState(state);
setManagerTab("farm");
renderFarm();
updateTimer();

setInterval(() => {
  if (!paused && localState.focus.started && seconds > 0) {
    seconds -= 1;
    updateTimer();
    if (seconds === 0) completeFocus();
  }

  saveTick += 1;
  if (!previewMode && saveTick % 5 === 0) saveLocalState();

  const calmFarm = state === "idle" && !manager.classList.contains("open");
  if (!previewMode && calmFarm && Date.now() - localState.lastStealAt >= 90000) runSteal();
  else if (!previewMode && calmFarm && Date.now() - localState.lastFarmAt >= 30000) runAutoFarm();
}, 1000);

pauseButton.addEventListener("click", toggleFocus);

pet.addEventListener("click", () => {
  if (state === "idle") setState("water");
});

eventAction.addEventListener("click", () => {
  farm.classList.add("is-watering");
  eventText.textContent = "正在一起浇水";
  window.setTimeout(() => {
    const tomato = localState.plots.tomato;
    tomato.moisture = 100;
    tomato.growth = clamp(tomato.growth + 12, 0, 100);
    addPetXp(localState, 4);
    saveLocalState();
    renderFarm();
  }, 900);
  window.setTimeout(() => {
    eventText.textContent = "小番茄有点渴啦";
    setState("idle");
  }, 1800);
});

harvestAction.addEventListener("click", async () => {
  if (!window.desktopFarm?.openChainPage) {
    harvestAction.textContent = "链上入口不可用";
    return;
  }

  const originalText = harvestAction.textContent;

  harvestAction.disabled = true;
  harvestAction.textContent = "正在打开钱包页面…";

  try {
    await window.desktopFarm.openChainPage({
      action: "harvest",
      plotId: 0,
    });

    harvestAction.textContent = "已打开钱包页面";
  } catch (error) {
    console.error(error);
    harvestAction.textContent = "打开失败，请重试";
  } finally {
    setTimeout(() => {
      harvestAction.disabled = false;
      harvestAction.textContent = originalText;
    }, 2500);
  }
});

manageButton.addEventListener("click", async () => {
  renderManager();
  setManagerTab(managerTab);
  manager.classList.add("open");
  window.desktopFarm?.setState("manage");
  if (window.desktopFarm) autoLaunch.checked = await window.desktopFarm.getAutoLaunch();
});

closeManager.addEventListener("click", () => {
  manager.classList.remove("open");
  window.desktopFarm?.setState(state);
});

document.querySelectorAll("[data-manager-tab]").forEach((button) => {
  button.addEventListener("click", () => setManagerTab(button.dataset.managerTab));
});

visitButton.addEventListener("click", () => {
  manager.classList.remove("open");
  window.desktopFarm?.setState(state);
  runSteal();
});
harvestReadyButton.addEventListener("click", harvestAllReady);
focusPreset.addEventListener("change", () => setFocusDuration(focusPreset.value));
focusStartButton.addEventListener("click", startFocus);
focusPauseButton.addEventListener("click", toggleFocus);
focusResetButton.addEventListener("click", resetFocus);
refreshWeatherButton.addEventListener("click", refreshWeather);
reduceMotion.addEventListener("change", () => {
  localState.settings.reduceMotion = reduceMotion.checked;
  farm.classList.toggle("reduce-motion", reduceMotion.checked);
  saveLocalState();
});
autoLaunch.addEventListener("change", async () => {
  if (!window.desktopFarm) {
    autoLaunch.checked = false;
    return;
  }
  autoLaunch.disabled = true;
  autoLaunch.checked = await window.desktopFarm.setAutoLaunch(autoLaunch.checked);
  autoLaunch.disabled = false;
});
resetDataButton.addEventListener("click", () => {
  if (!window.confirm("确定重置本地农场、仓库和宠物成长吗？")) return;
  localStorage.removeItem(storageKey);
  location.reload();
});
exitButton.addEventListener("click", () => window.desktopFarm?.close());

document.querySelectorAll(".plot").forEach((plot) => {
  plot.addEventListener("click", () => {
    selectedPlot = plot.dataset.plot;
    if (!harvestPlot(selectedPlot)) renderSelectedPlot();
  });
});

if (window.desktopFarm) {
  window.addEventListener("mousemove", (event) => {
    const interactive = event.target.closest?.("[data-interactive], button, input, label, select");
    window.desktopFarm.setIgnoreMouse(!interactive);
  });
  window.addEventListener("mouseleave", () => window.desktopFarm.setIgnoreMouse(true));
}

window.addEventListener("beforeunload", saveLocalState);

window.farmVisualApi = {
  setState,
  setManagerTab,
  debugAutoFarm() {
    const before = structuredClone(localState);
    runAutoFarm({ animate: false });
    return { before, after: structuredClone(localState) };
  },
  debugSteal() {
    const before = structuredClone(localState);
    runSteal({ animate: false });
    return { before, after: structuredClone(localState) };
  },
  debugHarvest(key = "sunflower") {
    const before = structuredClone(localState);
    const harvested = harvestPlot(key);
    return { harvested, before, after: structuredClone(localState) };
  },
  debugCompleteFocus() {
    const before = structuredClone(localState);
    completeFocus();
    return { before, after: structuredClone(localState) };
  },
  debugApplyWeather(kind = "rain") {
    const before = structuredClone(localState);
    applyWeather(kind, { reward: true });
    return { before, after: structuredClone(localState) };
  },
  getLocalState() {
    return structuredClone(localState);
  },
  getMetrics() {
    const farmBox = farm.getBoundingClientRect();
    const petBox = pet.getBoundingClientRect();
    const statusBox = document.querySelector(".status").getBoundingClientRect();
    const bubbleBox = document.querySelector(".event-bubble").getBoundingClientRect();
    const plotsBox = document.querySelector(".plots").getBoundingClientRect();
    return {
      state,
      farm: { width: farmBox.width, height: farmBox.height },
      pet: { width: petBox.width, height: petBox.height },
      status: { width: statusBox.width, height: statusBox.height },
      bubble: { width: bubbleBox.width, height: bubbleBox.height },
      plots: { width: plotsBox.width, height: plotsBox.height },
      bodyBackground: getComputedStyle(document.body).backgroundColor,
      overflowX: document.documentElement.scrollWidth - document.documentElement.clientWidth,
      overflowY: document.documentElement.scrollHeight - document.documentElement.clientHeight,
    };
  },
};
