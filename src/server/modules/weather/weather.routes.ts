import { geocodeQuery, weatherQuery } from '@/contracts/weather';
import { route, type AnyRoute } from '@/server/core/http';
import { washAdviceFor } from './wash-advice.service';
import { weatherService } from './weather.service';

const LIMIT = { max: 60, windowSeconds: 300 };

export const weatherRoutes: AnyRoute[] = [
  route({
    method: 'GET', path: '/weather', access: 'user', query: weatherQuery, limit: LIMIT,
    handler: async ({ principal, query }) => {
      const forecast = await weatherService.forecast(await weatherService.locate(principal.userId, query));
      const upcoming = forecast.hourly.filter((h) => Date.parse(h.time) + 3_600_000 > Date.now());
      return { ...forecast, hourly: upcoming.slice(0, query.hours), alerts: weatherService.alerts(forecast) };
    },
  }),
  route({ method: 'GET', path: '/weather/locations', access: 'user', query: geocodeQuery, limit: LIMIT, handler: ({ query }) => weatherService.geocode(query.name) }),
  route({ method: 'GET', path: '/wash-advisor', access: 'user', query: weatherQuery, limit: LIMIT, handler: ({ principal, query }) => washAdviceFor(principal.userId, query) }),
];
