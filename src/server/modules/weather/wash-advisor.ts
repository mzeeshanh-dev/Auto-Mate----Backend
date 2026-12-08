import type { WashVerdict } from '@/contracts/enums';
import type { SystemConfig } from '@/contracts/system';
import type { Forecast, HourPoint, WashAdvice, WashWindow } from '@/contracts/weather';

export interface WashPreferences { startHour: number; endHour: number; rainThreshold: number | null }
export type WashRules = SystemConfig['wash'];

const HOUR = 3_600_000;
const MIN_FORECAST_HOURS = 24;

/** Deterministic and explainable: the language model only reports this result, it never computes it. */
export class WashRecommendationService {
  evaluate(forecast: Forecast, rules: WashRules, prefs: WashPreferences, now = new Date()): WashAdvice {
    const hours = forecast.hourly.filter((h) => Date.parse(h.time) + HOUR > now.getTime());
    const rainLimit = prefs.rainThreshold ?? rules.rainProbabilityBad;
    const next24 = hours.slice(0, 24);
    const next48 = hours.slice(0, 48);
    const max = (list: HourPoint[], pick: (h: HourPoint) => number) => list.reduce((m, h) => Math.max(m, pick(h)), 0);
    const factors = {
      maxRainProbability24h: max(next24, (h) => h.rainProbability),
      maxRainProbability48h: max(next48, (h) => h.rainProbability),
      precipitation48hMm: Math.round(next48.reduce((sum, h) => sum + h.precipitation, 0) * 10) / 10,
      maxWindKmh24h: max(next24, (h) => h.windSpeed),
    };
    const base = { factors, evaluatedAt: now.toISOString(), stale: forecast.stale };

    if (hours.length < MIN_FORECAST_HOURS) {
      return { ...base, verdict: 'INSUFFICIENT_FORECAST_DATA', summary: 'There is not enough forecast data to judge.', reasons: [`Only ${hours.length} forecast hours are available; ${MIN_FORECAST_HOURS} are needed.`], dryHours: 0, window: null, nextWindow: null };
    }

    const isWet = (h: HourPoint) => h.rainProbability >= rainLimit || h.precipitation >= rules.precipitationMm;
    const dryRun = (from: number) => {
      let n = 0;
      while (from + n < hours.length && !isWet(hours[from + n]!)) n++;
      return n;
    };
    const localHour = (iso: string) => Number(new Intl.DateTimeFormat('en-GB', { hour: '2-digit', hourCycle: 'h23', timeZone: forecast.timezone }).format(new Date(iso)));
    const findWindow = (from: number): WashWindow | null => {
      for (let i = from; i < hours.length; i++) {
        const slot = hours.slice(i, i + rules.washDurationHours);
        const daytime = slot.every((h) => { const hour = localHour(h.time); return hour >= prefs.startHour && hour < prefs.endHour; });
        if (!daytime || slot.length < rules.washDurationHours || slot.some((h) => isWet(h) || h.windSpeed >= rules.windKmh)) continue;
        const after = dryRun(i + rules.washDurationHours);
        // A window truncated by the end of the forecast cannot prove the dry spell.
        if (after >= rules.dryHoursSoon) return { start: slot[0]!.time, end: new Date(Date.parse(slot.at(-1)!.time) + HOUR).toISOString(), dryHoursAfter: after };
      }
      return null;
    };

    const dryHours = dryRun(0);
    const window = findWindow(0);
    const windy = factors.maxWindKmh24h >= rules.windKmh;
    const reasons: string[] = [
      `Highest rain chance in the next 24 hours: ${factors.maxRainProbability24h}% (limit ${rainLimit}%).`,
      `Expected precipitation over 48 hours: ${factors.precipitation48hMm} mm.`,
      dryHours >= hours.length ? `No wet hour in the available ${hours.length}-hour forecast.` : `Dry for about ${dryHours} more hours.`,
    ];
    if (windy) reasons.push(`Wind reaches ${factors.maxWindKmh24h} km/h, which can blow dust onto a wet surface.`);

    const startsSoon = window && Date.parse(window.start) - now.getTime() <= 24 * HOUR;
    let verdict: WashVerdict;
    if (startsSoon && window.dryHoursAfter >= rules.dryHoursGood && factors.maxRainProbability24h <= rules.rainProbabilityGood && !windy) verdict = 'GOOD_TO_WASH';
    else if (startsSoon) verdict = 'WASH_SOON';
    else if (window) verdict = 'WAIT_FOR_BETTER_WEATHER';
    else verdict = 'POSTPONE';

    const summaries: Record<WashVerdict, string> = {
      GOOD_TO_WASH: 'Good conditions to wash: it should stay dry afterwards.',
      WASH_SOON: 'You can wash in the suggested window, but conditions change later.',
      WAIT_FOR_BETTER_WEATHER: 'Wait: a better window comes later.',
      POSTPONE: 'Postpone washing: no suitable dry window in the forecast.',
      INSUFFICIENT_FORECAST_DATA: 'There is not enough forecast data to judge.',
    };
    return {
      ...base, verdict, summary: summaries[verdict], reasons, dryHours,
      window: startsSoon ? window : null,
      nextWindow: startsSoon ? findWindow(hours.findIndex(isWet) >= 0 ? hours.findIndex(isWet) : hours.length) : window,
    };
  }
}

export const washRecommendationService = new WashRecommendationService();
