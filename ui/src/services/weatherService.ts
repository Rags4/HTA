import { backendFetch } from "./pilot";
/**
 * Weather client (`GET /v1/weather`, backed by Open-Meteo).
 *
 * The backend caches per rounded coordinate, so repeated page views do not hit
 * the upstream service. When the request fails the caller shows an explicit
 * unavailable state — no temperature is ever guessed.
 */

import { integrationConfig } from "@/services/apiClient";

export interface WeatherCurrent {
  time: string | null;
  temperature_c: number | null;
  apparent_c: number | null;
  humidity_pct: number | null;
  wind_kmh: number | null;
  is_day: boolean;
  weather_code: number | null;
  condition: string;
  icon: string;
}

export interface WeatherHour {
  time: string | null;
  temperature_c: number | null;
  precipitation_probability: number | null;
  weather_code: number | null;
  condition: string;
  icon: string;
}

export interface WeatherSnapshot {
  lat: number;
  lng: number;
  timezone: string | null;
  observed_at: string | null;
  current: WeatherCurrent;
  hourly: WeatherHour[];
  attribution: string;
  source: string;
  cached: boolean;
}

export function weatherConfigured(): boolean {
  return Boolean(integrationConfig.apiBaseUrl);
}

export async function fetchWeather(
  lat: number,
  lng: number,
  hours = 8,
): Promise<WeatherSnapshot> {
  if (!integrationConfig.apiBaseUrl) {
    throw new Error("No backend configured (VITE_HTA_API_URL).");
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 12_000);
  try {
    const params = new URLSearchParams({
      lat: lat.toFixed(4),
      lng: lng.toFixed(4),
      hours: String(hours),
    });
    const response = await backendFetch(`${integrationConfig.apiBaseUrl}/v1/weather?${params}`, {
      headers: { Accept: "application/json" },
      signal: controller.signal,
    });
    if (!response.ok) {
      throw new Error(`weather API returned HTTP ${response.status}`);
    }
    return (await response.json()) as WeatherSnapshot;
  } finally {
    clearTimeout(timer);
  }
}
