import { z } from 'zod';
import { washAdviceFor } from '@/server/modules/weather/wash-advice.service';
import { weatherService } from '@/server/modules/weather/weather.service';
import { toolGroup, type ToolContext } from './tool';

const tool = toolGroup('weather');
const input = z.object({ place: z.string().optional().describe('City name. Omit to use the current or saved location.') });

async function point(c: ToolContext, place?: string) {
  if (!place) return weatherService.locate(c.userId, c.location);
  const [match] = await weatherService.geocode(place);
  return match ?? weatherService.locate(c.userId, c.location);
}
const forecast = async (c: ToolContext, place?: string) => weatherService.forecast(await point(c, place));

export const weatherTools = [
  tool({ name: 'get_current_weather', description: 'Weather right now.', input, run: async (c, a) => { const f = await forecast(c, a.place); return { current: f.current, timezone: f.timezone, stale: f.stale }; } }),
  tool({
    name: 'get_hourly_forecast', description: 'Hour-by-hour forecast for the next hours (default 12).',
    input: input.extend({ hours: z.number().int().min(1).max(48).optional() }),
    run: async (c, a) => {
      const f = await forecast(c, a.place);
      return { timezone: f.timezone, stale: f.stale, hourly: f.hourly.filter((h) => Date.parse(h.time) + 3_600_000 > Date.now()).slice(0, a.hours ?? 12) };
    },
  }),
  tool({ name: 'get_daily_forecast', description: 'Seven-day forecast with rain chance. Use for questions about tomorrow or this week.', input, run: async (c, a) => { const f = await forecast(c, a.place); return { daily: f.daily, stale: f.stale }; } }),
  tool({ name: 'get_weather_alerts', description: 'Heavy rain, storm, wind or heat warnings for the next three days.', input, run: async (c, a) => ({ alerts: weatherService.alerts(await forecast(c, a.place)) }) }),
  tool({ name: 'get_wash_recommendation', description: 'Whether the user should wash their vehicle now. Always use this instead of judging the weather yourself.', input, run: async (c, a) => washAdviceFor(c.userId, await point(c, a.place)) }),
  tool({
    name: 'get_best_washing_window', description: 'The next suitable dry time slot for washing.', input,
    run: async (c, a) => { const advice = await washAdviceFor(c.userId, await point(c, a.place)); return { window: advice.window ?? advice.nextWindow, verdict: advice.verdict }; },
  }),
];
