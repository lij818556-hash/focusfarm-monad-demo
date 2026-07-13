import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { chromium } = require("playwright");
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const previewPath = path.join(root, "desktop-farm", "desktop-preview.html");
const farmPath = path.join(root, "desktop-farm", "index.html");
const outputDir = path.join(root, "artifacts", "screenshots");
const regressionDir = path.join(outputDir, "regression");
fs.mkdirSync(regressionDir, { recursive: true });

const browserCandidates = [
  process.env.CHROME_PATH,
  "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
  "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe",
].filter(Boolean);
const browserExecutable = browserCandidates.find((candidate) => fs.existsSync(candidate));

const targets = [
  { state: "idle", file: "idle-desktop.png", width: 1920, height: 1080, scale: 1 },
  { state: "water", file: "water-event.png", width: 1920, height: 1080, scale: 1 },
  { state: "harvest", file: "harvest-onchain.png", width: 1920, height: 1080, scale: 1 },
  { state: "idle", file: "idle-1920x1080-125.png", width: 1920, height: 1080, scale: 1.25, regression: true },
  { state: "idle", file: "idle-2560x1440-150.png", width: 2560, height: 1440, scale: 1.5, regression: true },
];

function check(condition, message, failures) {
  if (!condition) failures.push(message);
}

const browser = await chromium.launch({ headless: true, executablePath: browserExecutable });
const report = { generatedAt: new Date().toISOString(), ok: true, targets: [] };

for (const target of targets) {
  const context = await browser.newContext({
    viewport: { width: target.width, height: target.height },
    deviceScaleFactor: target.scale,
  });
  const page = await context.newPage();
  const url = new URL(pathToFileURL(previewPath));
  url.searchParams.set("state", target.state);
  await page.goto(url.href);
  await page.waitForSelector("#farmFrame");
  const frameHandle = await page.$("#farmFrame");
  const frame = await frameHandle.contentFrame();
  await frame.waitForFunction(() => Boolean(window.farmVisualApi));
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(250);

  const metrics = await frame.evaluate(() => window.farmVisualApi.getMetrics());
  const iframeBox = await page.locator("#farmFrame").boundingBox();
  const taskbarBox = await page.locator(".taskbar").boundingBox();
  const failures = [];
  const screenArea = target.width * target.height;
  const farmArea = iframeBox.width * iframeBox.height;
  const visibleRatio = 1 - farmArea / screenArea;
  const permanentPanelRatio = (metrics.status.width * metrics.status.height) / (metrics.farm.width * metrics.farm.height);

  check(iframeBox.width >= target.width * 0.85, "farmWidth < workAreaWidth x 0.85", failures);
  check(target.state !== "idle" || iframeBox.height <= 168, "idle farmHeight > 168px", failures);
  check(target.state === "idle" || iframeBox.height <= 260, "event farmHeight > 260px", failures);
  check(metrics.pet.height <= iframeBox.height * 0.4, "characterHeight > farmHeight x 0.4", failures);
  check(permanentPanelRatio <= 0.15, "permanentPanelArea > windowArea x 0.15", failures);
  check(visibleRatio >= 0.78, "desktopVisibleArea < screenArea x 0.78", failures);
  check(iframeBox.y + iframeBox.height <= taskbarBox.y + 0.5, "farm overlaps taskbar", failures);
  check(metrics.overflowX === 0 && metrics.overflowY === 0, "farm content overflows viewport", failures);
  check(metrics.bodyBackground === "rgba(0, 0, 0, 0)", "overlay body is not transparent", failures);
  if (target.state === "water") {
    check(metrics.bubble.width >= 220 && metrics.bubble.width <= 280, "water bubble width outside 220-280px", failures);
    check(metrics.bubble.width < metrics.plots.width * 0.5, "water bubble obscures too much farmland", failures);
  }

  const output = path.join(target.regression ? regressionDir : outputDir, target.file);
  await page.screenshot({ path: output });
  report.targets.push({ ...target, output, metrics, visibleRatio, permanentPanelRatio, failures });
  if (failures.length) report.ok = false;
  await context.close();
}

const localContext = await browser.newContext({ viewport: { width: 1728, height: 236 } });
const localPage = await localContext.newPage();
const localUrl = new URL(pathToFileURL(farmPath));
localUrl.searchParams.set("state", "idle");
await localPage.goto(localUrl.href);
await localPage.waitForFunction(() => Boolean(window.farmVisualApi));
await localPage.evaluate(() => localStorage.clear());
await localPage.reload();
await localPage.waitForFunction(() => Boolean(window.farmVisualApi));

const farmResult = await localPage.evaluate(() => window.farmVisualApi.debugAutoFarm());
const stealResult = await localPage.evaluate(() => window.farmVisualApi.debugSteal());
const harvestResult = await localPage.evaluate(() => window.farmVisualApi.debugHarvest("sunflower"));
const focusResult = await localPage.evaluate(() => window.farmVisualApi.debugCompleteFocus());
const weatherResult = await localPage.evaluate(() => window.farmVisualApi.debugApplyWeather("rain"));
const persistedBeforeReload = await localPage.evaluate(() => window.farmVisualApi.getLocalState());
await localPage.reload();
await localPage.waitForFunction(() => Boolean(window.farmVisualApi));
const persistedAfterReload = await localPage.evaluate(() => window.farmVisualApi.getLocalState());
const localFailures = [];

check(farmResult.after.pet.farmActions === farmResult.before.pet.farmActions + 1, "auto farm action was not counted", localFailures);
check(farmResult.after.plots.tomato.growth === farmResult.before.plots.tomato.growth + 4, "auto farm did not grow tomato", localFailures);
check(stealResult.after.pet.steals === stealResult.before.pet.steals + 1, "neighbor visit was not counted", localFailures);
check(
  Object.values(stealResult.after.inventory).reduce((sum, value) => sum + value, 0) ===
    Object.values(stealResult.before.inventory).reduce((sum, value) => sum + value, 0) + 1,
  "neighbor visit did not add local produce",
  localFailures,
);
check(harvestResult.harvested, "mature sunflower could not be harvested", localFailures);
check(harvestResult.after.inventory.sunflower === harvestResult.before.inventory.sunflower + 4, "harvest output was incorrect", localFailures);
check(harvestResult.after.plots.sunflower.growth === 8, "harvest did not reset the plot", localFailures);
check(focusResult.after.focus.completed === focusResult.before.focus.completed + 1, "completed focus was not counted", localFailures);
check(focusResult.after.plots.tomato.growth === focusResult.before.plots.tomato.growth + 6, "focus reward did not grow crops", localFailures);
check(weatherResult.after.plots.tomato.moisture === weatherResult.before.plots.tomato.moisture + 18, "rain did not increase moisture", localFailures);
check(
  JSON.stringify(persistedAfterReload.inventory) === JSON.stringify(persistedBeforeReload.inventory) &&
    persistedAfterReload.pet.farmActions === persistedBeforeReload.pet.farmActions &&
    persistedAfterReload.pet.steals === persistedBeforeReload.pet.steals &&
    persistedAfterReload.pet.harvests === persistedBeforeReload.pet.harvests,
  "local state did not survive reload",
  localFailures,
);

await localPage.click("#manageButton");
await localPage.waitForSelector("#manager.open");
await localPage.waitForTimeout(350);
const managerBox = await localPage.locator("#manager").boundingBox();
check(managerBox.width >= 340 && managerBox.width <= 400, "manager width outside 340-400px", localFailures);
check(managerBox.y >= 0 && managerBox.y + managerBox.height <= 236, "manager exceeds expanded farm height", localFailures);
check(managerBox.x >= 0 && managerBox.x + managerBox.width <= 1728, "manager remains outside expanded farm width", localFailures);
await localPage.screenshot({ path: path.join(outputDir, "manager-local-mvp.png") });

await localPage.click('[data-manager-tab="focus"]');
check(await localPage.locator('[data-manager-panel="focus"]').isVisible(), "focus manager tab did not open", localFailures);
await localPage.screenshot({ path: path.join(outputDir, "manager-focus.png") });

await localPage.route("https://geocoding-api.open-meteo.com/**", async (route) => {
  await route.fulfill({
    status: 200,
    contentType: "application/json",
    headers: { "access-control-allow-origin": "*" },
    body: JSON.stringify({ results: [{ name: "上海", latitude: 31.23, longitude: 121.47 }] }),
  });
});
await localPage.route("https://api.open-meteo.com/**", async (route) => {
  await route.fulfill({
    status: 200,
    contentType: "application/json",
    headers: { "access-control-allow-origin": "*" },
    body: JSON.stringify({ current: { temperature_2m: 29, weather_code: 61, precipitation: 2.4, wind_speed_10m: 12 } }),
  });
});
await localPage.click('[data-manager-tab="settings"]');
await localPage.fill("#cityInput", "Shanghai");
await localPage.click("#refreshWeatherButton");
await localPage.waitForFunction(() => window.farmVisualApi.getLocalState().weatherData.label.includes("上海"));
const weatherUiState = await localPage.evaluate(() => window.farmVisualApi.getLocalState());
check(weatherUiState.weatherData.type === "rain", "weather response was not mapped to rain", localFailures);
check(weatherUiState.settings.city === "上海", "weather city was not persisted", localFailures);
await localPage.screenshot({ path: path.join(outputDir, "manager-settings.png") });

report.localMvp = {
  ok: localFailures.length === 0,
  failures: localFailures,
  finalState: weatherUiState,
  manager: managerBox,
};
if (localFailures.length) report.ok = false;
await localContext.close();

await browser.close();
fs.writeFileSync(path.join(outputDir, "visual-test-report.json"), JSON.stringify(report, null, 2));

if (!report.ok) {
  console.error(JSON.stringify(report, null, 2));
  process.exit(1);
}

console.log(`Visual screenshots and assertions passed: ${outputDir}`);
