import { z } from 'zod';
import { coordinates, objectId } from './common';
import type { WashVerdict } from './enums';

export const weatherQuery = z.object({
  latitude: coordinates.shape.latitude.optional(),
  longitude: coordinates.shape.longitude.optional(),
  hours: z.coerce.number().int().min(1).max(48).default(24),
  vehicleId: objectId.optional(),
});
export const geocodeQuery = z.object({ name: z.string().trim().min(2).max(80) });

export interface HourPoint { time: string; temperature: number; humidity: number; rainProbability: number; precipitation: number; windSpeed: number; weatherCode: number }
export interface DayPoint { date: string; min: number; max: number; rainProbability: number; precipitation: number; windSpeed: number; weatherCode: number }
export interface Forecast {
  latitude: number; longitude: number; timezone: string; fetchedAt: string; stale: boolean; attribution: string;
  current: HourPoint & { condition: string };
  hourly: HourPoint[];
  daily: DayPoint[];
}
export interface WeatherAlert { type: 'heavy_rain' | 'thunderstorm' | 'strong_wind' | 'extreme_heat'; date: string; message: string }
export interface WashWindow { start: string; end: string; dryHoursAfter: number }
export interface WashAdvice {
  verdict: WashVerdict; summary: string; reasons: string[];
  factors: { maxRainProbability24h: number; maxRainProbability48h: number; precipitation48hMm: number; maxWindKmh24h: number };
  dryHours: number; window: WashWindow | null; nextWindow: WashWindow | null; evaluatedAt: string; stale: boolean;
}
export interface GeoPlace { name: string; country: string; admin: string; latitude: number; longitude: number }
