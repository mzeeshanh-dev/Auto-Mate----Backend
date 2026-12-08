import type { Coordinates } from '@/contracts/common';
import type { Forecast, WeatherAlert } from '@/contracts/weather';
import { badRequest, tooMany, unavailable } from '@/server/core/errors';
import { logger } from '@/server/core/logger';
import { defineModel, mixed } from '@/server/core/model';
import { rateLimiter } from '@/server/core/rate-limit';
import { ProviderUsage } from '@/server/modules/providers/credential.model';
import { ProviderPool } from '@/server/modules/providers/provider-pool';
import { ProviderError } from '@/server/modules/providers/provider.errors';
import { configService, type ConfigService } from '@/server/modules/system/config.service';
import { userService } from '@/server/modules/users/user.service';
import { OpenMeteoClient } from './open-meteo.client';

interface CacheDoc { key: string; forecast: Forecast; fetchedAt: Date; expiresAt: Date }
export const ForecastCache = defineModel<CacheDoc>(
  'WeatherForecastCache',
  { key: { type: String, required: true, unique: true }, forecast: mixed, fetchedAt: Date, expiresAt: Date },
  [[{ expiresAt: 1 }, { expireAfterSeconds: 0 }]],
);

export class WeatherService {
  private readonly inFlight = new Map<string, Promise<Forecast>>();

  constructor(
    private readonly client = new OpenMeteoClient(),
    private readonly pool = new ProviderPool('openmeteo'),
    private readonly config: ConfigService = configService,
  ) {}

  /** Explicit coordinates win; otherwise the user's saved location. Never an assumed city. */
  async locate(userId: string, given?: Partial<Coordinates>): Promise<Coordinates> {
    if (given?.latitude !== undefined && given.longitude !== undefined) return { latitude: given.latitude, longitude: given.longitude };
    const saved = (await userService.get(userId)).preferences.location;
    if (saved) return { latitude: saved.latitude, longitude: saved.longitude };
    throw badRequest('No location yet. Share your current location or save a home location in settings.');
  }

  async forecast(at: Coordinates): Promise<Forecast> {
    const settings = (await this.config.get()).weather;
    // About 1 km precision: nearby users share one cached forecast.
    const point = { latitude: Number(at.latitude.toFixed(2)), longitude: Number(at.longitude.toFixed(2)) };
    const key = `${point.latitude},${point.longitude}`;
    const cached = await ForecastCache.findOne({ key }).lean<CacheDoc>();
    if (cached && Date.now() - cached.fetchedAt.getTime() < settings.cacheMinutes * 60_000) return cached.forecast;

    let pending = this.inFlight.get(key);
    if (!pending) {
      pending = this.refresh(key, point).finally(() => this.inFlight.delete(key));
      this.inFlight.set(key, pending);
    }
    try {
      return await pending;
    } catch (error) {
      if (!cached) throw error;
      logger.warn('serving stale forecast', { key });
      return { ...cached.forecast, stale: true };
    }
  }

  alerts(forecast: Forecast): WeatherAlert[] {
    return forecast.daily.slice(0, 3).flatMap((day) => {
      const alerts: WeatherAlert[] = [];
      const push = (type: WeatherAlert['type'], message: string) => alerts.push({ type, date: day.date, message });
      if (day.weatherCode >= 95) push('thunderstorm', `Thunderstorm forecast on ${day.date}`);
      if (day.precipitation >= 20) push('heavy_rain', `Heavy rain (${day.precipitation} mm) forecast on ${day.date}`);
      if (day.windSpeed >= 50) push('strong_wind', `Strong wind up to ${day.windSpeed} km/h on ${day.date}`);
      if (day.max >= 43) push('extreme_heat', `Extreme heat up to ${day.max}°C on ${day.date}`);
      return alerts;
    });
  }

  async geocode(name: string) {
    return this.client.geocode(name, (await this.config.get()).weather.timeoutMs);
  }

  private async refresh(key: string, at: Coordinates): Promise<Forecast> {
    const settings = (await this.config.get()).weather;
    const forecast = await this.fetchFromProvider(at);
    const fetchedAt = new Date();
    await ForecastCache.updateOne(
      { key },
      { forecast, fetchedAt, expiresAt: new Date(fetchedAt.getTime() + settings.staleMaxHours * 3_600_000) },
      { upsert: true },
    );
    return forecast;
  }

  /** Customer credentials are pooled when configured; the public endpoint is a single, never-rotated fallback. */
  private async fetchFromProvider(at: Coordinates): Promise<Forecast> {
    const settings = (await this.config.get()).weather;
    if (await this.pool.hasCredentials()) {
      return this.pool.execute(async (lease) => ({ value: await this.client.forecast(at, settings.timeoutMs, { endpoint: lease.endpoint, apiKey: lease.secret }) }));
    }
    if (!settings.publicEndpointEnabled) throw unavailable('WEATHER_DISABLED', 'Weather service is disabled by the administrator');
    const { count, resetAt } = await rateLimiter.increment('openmeteo:public', 86_400);
    if (count > settings.publicDailyLimit) throw tooMany('Daily weather allowance reached', { resetAt });
    const started = Date.now();
    const log = (ok: boolean, status: number) => ProviderUsage.create({ credentialId: 'public', kind: 'openmeteo', ok, status, latencyMs: Date.now() - started, tokens: 0 });
    try {
      const forecast = await this.client.forecast(at, settings.timeoutMs);
      await log(true, 200);
      return forecast;
    } catch (error) {
      if (!(error instanceof ProviderError)) throw error;
      await log(false, error.status);
      throw unavailable('WEATHER_UNAVAILABLE', 'The weather service is unavailable right now');
    }
  }
}

export const weatherService = new WeatherService();
