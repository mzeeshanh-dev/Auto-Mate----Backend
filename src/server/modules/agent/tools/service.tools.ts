import { z } from 'zod';
import { PLACE_TYPES, type PlaceType } from '@/contracts/enums';
import { tripInput } from '@/contracts/places';
import { placesService } from '@/server/modules/places/places.service';
import { tripService } from '@/server/modules/places/trip.service';
import { weatherService } from '@/server/modules/weather/weather.service';
import { dateArg, vehicleIdArg } from './shared';
import { toolGroup } from './tool';

const places = toolGroup('places');
const trips = toolGroup('trips');

const nearby = (name: string, label: string, type: PlaceType) =>
  places({
    name, description: `Find ${label} near the user. Report only returned businesses and facts.`,
    input: z.object({ radiusMetres: z.number().int().min(500).max(20_000).optional() }),
    run: async (c, a) => {
      const result = await placesService.search(type, await weatherService.locate(c.userId, c.location), a.radiusMetres ?? 5000);
      return { ...result, items: result.items.slice(0, 8) };
    },
  });

export const placeTools = [
  nearby('search_nearby_car_washes', 'car and motorcycle washes', 'car_wash'),
  nearby('search_nearby_mechanics', 'mechanics and repair workshops', 'mechanic'),
  nearby('search_nearby_petrol_stations', 'petrol stations', 'petrol_station'),
  nearby('search_nearby_tyre_shops', 'tyre shops', 'tyre_shop'),
  places({ name: 'get_service_details', description: 'Details of one place returned by a nearby search.', input: z.object({ placeId: z.string() }), run: (_c, a) => placesService.details(a.placeId) }),
];

const journey = z.object({ origin: z.string(), destination: z.string(), departureDate: dateArg.optional() });

export const tripTools = [
  trips({
    name: 'evaluate_trip_readiness', description: 'Check weather, due maintenance and records before a journey between two cities.',
    input: journey.extend({ vehicleId: vehicleIdArg }),
    run: (c, a) => tripService.evaluate(c.userId, tripInput.parse({ ...a, vehicleId: a.vehicleId || c.vehicleId })),
  }),
  trips({ name: 'get_route_weather', description: 'Weather at the start, midpoint and destination of a journey.', input: journey, run: (_c, a) => tripService.routeWeather(a.origin, a.destination, a.departureDate) }),
  trips({
    name: 'get_nearby_services_along_route', description: 'Services near the middle and end of a journey.',
    input: z.object({ origin: z.string(), destination: z.string(), type: z.enum(PLACE_TYPES) }),
    run: (_c, a) => tripService.servicesAlongRoute(a.origin, a.destination, a.type),
  }),
];
