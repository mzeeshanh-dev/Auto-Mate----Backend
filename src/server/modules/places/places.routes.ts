import { placesQuery, tripInput } from '@/contracts/places';
import { route, type AnyRoute } from '@/server/core/http';
import { weatherService } from '@/server/modules/weather/weather.service';
import { placesService } from './places.service';
import { tripService } from './trip.service';

const LIMIT = { max: 30, windowSeconds: 300 };

export const placesRoutes: AnyRoute[] = [
  route({
    method: 'GET', path: '/places', access: 'user', query: placesQuery, limit: LIMIT,
    handler: async ({ principal, query }) => placesService.search(query.type, await weatherService.locate(principal.userId, query), query.radius),
  }),
  route({ method: 'GET', path: '/places/:id', access: 'user', limit: LIMIT, handler: ({ params }) => placesService.details(params.id!) }),
  route({ method: 'POST', path: '/trips/evaluate', access: 'user', body: tripInput, limit: LIMIT, handler: ({ principal, body }) => tripService.evaluate(principal.userId, body) }),
];
