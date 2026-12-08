import type { Coordinates } from '@/contracts/common';
import type { PlaceType } from '@/contracts/enums';
import type { TripInput, TripReport } from '@/contracts/places';
import type { Forecast, GeoPlace } from '@/contracts/weather';
import { badRequest } from '@/server/core/errors';
import { fuelService, maintenanceService } from '@/server/modules/records/record.services';
import { vehicleService } from '@/server/modules/vehicles/vehicle.service';
import { describeCode } from '@/server/modules/weather/open-meteo.client';
import { weatherService } from '@/server/modules/weather/weather.service';
import { distanceKm } from './places.providers';
import { placesService } from './places.service';

const midpoint = (a: Coordinates, b: Coordinates): Coordinates => ({ latitude: (a.latitude + b.latitude) / 2, longitude: (a.longitude + b.longitude) / 2 });
export const ROUTE_LIMITATION = 'No road-route provider is configured: weather is sampled at the start, the straight-line midpoint and the destination, and distance is a straight line.';

export class TripService {
  async routeWeather(originName: string, destinationName: string, date?: string) {
    const [origin, destination] = await Promise.all([this.resolve(originName), this.resolve(destinationName)]);
    const points = [origin, midpoint(origin, destination), destination];
    const forecasts = await Promise.all(points.map((p) => weatherService.forecast(p)));
    const day = (date ?? new Date().toISOString()).slice(0, 10);
    const warnings: string[] = [];
    const [from, via, to] = forecasts.map((f, i) => this.describeDay(f, day, ['start', 'midpoint', 'destination'][i]!, warnings));
    return { origin, destination, directDistanceKm: distanceKm(origin, destination), date: day, weather: { date: day, origin: from!, midpoint: via!, destination: to!, warnings } };
  }

  async evaluate(userId: string, input: TripInput): Promise<TripReport> {
    const vehicle = await vehicleService.resolve(userId, input.vehicleId);
    const [route, due, efficiency] = await Promise.all([
      this.routeWeather(input.origin, input.destination, input.departureDate),
      maintenanceService.due(userId, vehicle.id),
      fuelService.efficiency(userId, vehicle.id),
    ]);
    const maintenance = due.map((d) => `${(d.customName || d.category).replace(/_/g, ' ')} is ${d.state}`);
    return {
      origin: `${route.origin.name}, ${route.origin.country}`, destination: `${route.destination.name}, ${route.destination.country}`,
      directDistanceKm: route.directDistanceKm, vehicle: vehicle.label, weather: route.weather, maintenance,
      inspectionNotes: vehicle.inspectionNotes || 'No inspection notes recorded',
      fuel: efficiency.available ? `Recorded average ${efficiency.kmPerUnit} km per unit; the current tank level is not known.` : `Fuel efficiency unknown: ${efficiency.reason}.`,
      checklist: ['Check tyre pressure and tread', 'Check engine oil and coolant levels', 'Test lights, horn and brakes', 'Carry vehicle documents', 'Refuel before leaving',
        ...(route.weather.warnings.length ? ['Check wipers and plan for bad weather'] : []), ...(maintenance.length ? ['Deal with the due maintenance items'] : [])],
      limitations: [ROUTE_LIMITATION, 'This is based on saved records and forecasts only. It does not certify that the vehicle is safe or roadworthy.'],
    };
  }

  async servicesAlongRoute(originName: string, destinationName: string, type: PlaceType) {
    const [origin, destination] = await Promise.all([this.resolve(originName), this.resolve(destinationName)]);
    const middle = await placesService.search(type, midpoint(origin, destination), 20_000);
    const end = await placesService.search(type, destination, 10_000);
    return { midpoint: middle.items.slice(0, 5), destination: end.items.slice(0, 5), attribution: end.attribution, limitation: ROUTE_LIMITATION };
  }

  private async resolve(name: string): Promise<GeoPlace> {
    const [match] = await weatherService.geocode(name);
    if (!match) throw badRequest(`Could not find a place called "${name}"`);
    return match;
  }

  private describeDay(forecast: Forecast, date: string, label: string, warnings: string[]): string {
    const day = forecast.daily.find((d) => d.date === date);
    if (!day) {
      warnings.push(`No forecast for ${date} at the ${label} (only 7 days ahead are available)`);
      return 'Not available';
    }
    if (day.rainProbability >= 55) warnings.push(`Rain likely at the ${label} (${day.rainProbability}%)`);
    if (day.windSpeed >= 45) warnings.push(`Strong wind at the ${label}`);
    return `${describeCode(day.weatherCode)}, ${day.min}–${day.max}°C, rain ${day.rainProbability}%`;
  }
}

export const tripService = new TripService();
