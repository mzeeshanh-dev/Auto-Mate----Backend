import type { FuelEfficiency } from '@/contracts/records';

export interface Fill { odometer: number; quantity: number; totalCost: number; fullTank: boolean }

/**
 * Full-to-full method: fuel added between two full tanks (partial fills included) is exactly what
 * the distance between them consumed. Anything else cannot be measured, so nothing is reported.
 */
export function calculateEfficiency(fills: Fill[]): FuelEfficiency {
  const ordered = [...fills].sort((a, b) => a.odometer - b.odometer);
  let anchor: number | undefined;
  let fuel = 0, cost = 0, distance = 0, fuelUsed = 0, spent = 0, segments = 0;
  for (const fill of ordered) {
    if (anchor !== undefined) {
      fuel += fill.quantity;
      cost += fill.totalCost;
    }
    if (!fill.fullTank) continue;
    if (anchor !== undefined && fill.odometer > anchor) {
      distance += fill.odometer - anchor;
      fuelUsed += fuel;
      spent += cost;
      segments += 1;
    }
    anchor = fill.odometer;
    fuel = 0;
    cost = 0;
  }
  if (!segments || !fuelUsed) {
    return { available: false, reason: 'At least two full-tank fills with increasing odometer readings are needed' };
  }
  const round = (n: number) => Math.round(n * 100) / 100;
  return { available: true, kmPerUnit: round(distance / fuelUsed), costPerKm: round(spent / distance), distance, fuelUsed: round(fuelUsed), segments };
}
