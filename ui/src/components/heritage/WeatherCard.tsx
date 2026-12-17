/**
 * Live weather for a heritage site (Open-Meteo via the HTA backend).
 *
 * Three honest states: loading, ready, unavailable. When the provider fails the
 * card says so and shows nothing else — a fabricated forecast would be worse
 * than an empty card.
 */

import { useEffect, useState } from "react";

import { fetchWeather, weatherConfigured, type WeatherSnapshot } from "@/services/weatherService";
import type { GeoPoint } from "@/types/heritage";

type State =
  | { kind: "off" }
  | { kind: "loading" }
  | { kind: "ready"; data: WeatherSnapshot }
  | { kind: "error" };

function hourLabel(iso: string | null): string {
  if (!iso || iso.length < 16) return "—";
  return iso.slice(11, 16);
}

export function WeatherCard({ point }: { point: GeoPoint }) {
  const [state, setState] = useState<State>(
    weatherConfigured() ? { kind: "loading" } : { kind: "off" },
  );

  useEffect(() => {
    if (!weatherConfigured()) return;
    let cancelled = false;
    setState({ kind: "loading" });
    void fetchWeather(point.lat, point.lng, 8)
      .then((data) => {
        if (!cancelled) setState({ kind: "ready", data });
      })
      .catch(() => {
        if (!cancelled) setState({ kind: "error" });
      });
    return () => {
      cancelled = true;
    };
  }, [point.lat, point.lng]);

  if (state.kind === "off") {
    return (
      <div className="surface p-5">
        <h2 className="text-[0.6875rem] font-semibold uppercase tracking-[0.14em] text-bronze">
          Weather now
        </h2>
        <p className="mt-2 text-[0.8125rem] leading-relaxed text-ink-soft">
          Live weather is not configured in this build. No forecast is shown rather than a guess.
        </p>
      </div>
    );
  }

  return (
    <div className="surface p-5">
      <div className="flex items-baseline justify-between gap-2">
        <h2 className="text-[0.6875rem] font-semibold uppercase tracking-[0.14em] text-bronze">
          Weather now
        </h2>
        <span className="text-[0.625rem] text-ink-soft">Open-Meteo</span>
      </div>

      {state.kind === "loading" && (
        <p className="mt-2 text-[0.8125rem] text-ink-soft">Fetching the forecast…</p>
      )}

      {state.kind === "error" && (
        <p className="mt-2 text-[0.8125rem] leading-relaxed text-ink-soft">
          Live weather is unavailable right now. Nothing is shown rather than an estimated
          forecast.
        </p>
      )}

      {state.kind === "ready" && (
        <>
          <div className="mt-2 flex flex-wrap items-end gap-x-3 gap-y-1">
            <span className="font-display text-[2rem] font-semibold leading-none text-ink">
              {state.data.current.temperature_c !== null
                ? `${Math.round(state.data.current.temperature_c)}°C`
                : "—"}
            </span>
            <span className="text-[0.875rem] font-medium text-ink">
              {state.data.current.condition}
            </span>
          </div>

          <p className="mt-1 text-[0.75rem] text-ink-soft">
            {state.data.current.apparent_c !== null
              ? `Feels like ${Math.round(state.data.current.apparent_c)}°C · `
              : ""}
            {state.data.current.humidity_pct !== null
              ? `humidity ${Math.round(state.data.current.humidity_pct)}% · `
              : ""}
            {state.data.current.wind_kmh !== null
              ? `wind ${Math.round(state.data.current.wind_kmh)} km/h`
              : ""}
          </p>

          {state.data.hourly.length > 0 && (
            <ul className="mt-3 grid grid-cols-4 gap-1.5">
              {state.data.hourly.slice(0, 8).map((hour) => (
                <li
                  key={hour.time ?? hourLabel(hour.time)}
                  className="rounded-lg border border-line/70 bg-parchment/40 px-1.5 py-1.5 text-center"
                  title={hour.condition}
                >
                  <span className="block text-[0.625rem] text-ink-soft">{hourLabel(hour.time)}</span>
                  <span className="block text-[0.75rem] font-semibold text-ink">
                    {hour.temperature_c !== null ? `${Math.round(hour.temperature_c)}°` : "—"}
                  </span>
                </li>
              ))}
            </ul>
          )}

          <p className="mt-2 text-[0.625rem] leading-relaxed text-ink-soft">
            {state.data.attribution}
            {state.data.timezone ? ` · ${state.data.timezone}` : ""}
            {state.data.cached ? " · cached" : ""}
          </p>
        </>
      )}
    </div>
  );
}
