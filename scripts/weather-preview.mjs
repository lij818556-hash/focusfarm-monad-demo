const WEATHER_TYPES = ["None", "Sunny", "Rainy", "HeavyRain", "Hot", "Cold", "Windy"];

const city = process.argv.slice(2).join(" ").trim() || "Shanghai";

const geoUrl = new URL("https://geocoding-api.open-meteo.com/v1/search");
geoUrl.searchParams.set("name", city);
geoUrl.searchParams.set("count", "1");
geoUrl.searchParams.set("language", "zh");
geoUrl.searchParams.set("format", "json");

const geo = await fetchJson(geoUrl);
if (!geo.results?.length) {
  throw new Error(`No city found for "${city}"`);
}

const place = geo.results[0];
const weatherUrl = new URL("https://api.open-meteo.com/v1/forecast");
weatherUrl.searchParams.set("latitude", place.latitude);
weatherUrl.searchParams.set("longitude", place.longitude);
weatherUrl.searchParams.set("current", "temperature_2m,precipitation,weather_code,wind_speed_10m");
weatherUrl.searchParams.set("daily", "sunrise,sunset");
weatherUrl.searchParams.set("timezone", "auto");

const weather = await fetchJson(weatherUrl);
const current = weather.current;
const mapped = mapWeather(
  Number(current.weather_code),
  Number(current.temperature_2m),
  Number(current.precipitation || 0),
  Number(current.wind_speed_10m || 0),
);

const args = {
  weatherType: mapped.type,
  weatherName: WEATHER_TYPES[mapped.type],
  temperature: Math.round(Number(current.temperature_2m) * 100),
  rainfall: Math.round(Number(current.precipitation || 0) * 10),
  windSpeed: Math.round(Number(current.wind_speed_10m || 0) * 100),
  source: trimUtf8(`Open-Meteo:${place.name || city}`, 64),
  advice: mapped.advice,
};

console.log(JSON.stringify({ city: place.name, country: place.country_code, applyWeatherArgs: args }, null, 2));

async function fetchJson(url) {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`Request failed: ${response.status}`);
  return response.json();
}

function mapWeather(wmoCode, temperature, precipitation, windSpeed) {
  if (temperature >= 32) return { type: 4, advice: "高温天气，优先喝水，不强制户外走动。" };
  if (temperature <= 2) return { type: 5, advice: "低温天气，适合室内伸展和短暂离屏。" };
  if (windSpeed >= 18 || wmoCode >= 95) return { type: 6, advice: "风大或天气较差，推荐室内休息。" };
  if (precipitation >= 4 || (wmoCode >= 61 && wmoCode <= 67)) return { type: 3, advice: "雨势较强，适合室内伸展。" };
  if (precipitation > 0 || (wmoCode >= 51 && wmoCode <= 57) || (wmoCode >= 80 && wmoCode <= 82)) {
    return { type: 2, advice: "雨天可以补水，也可以离开屏幕做室内活动。" };
  }
  return { type: 1, advice: "晴天适合去窗边远眺，条件允许时短暂走动。" };
}

function trimUtf8(value, maxBytes) {
  const encoder = new TextEncoder();
  let output = "";

  for (const char of value) {
    if (encoder.encode(output + char).length > maxBytes) break;
    output += char;
  }

  return output;
}
