export const VEHICLE_TYPES = ['car', 'motorcycle', 'other'] as const;
export const FUEL_TYPES = ['petrol', 'diesel', 'cng', 'hybrid', 'electric', 'other'] as const;
export const MAINTENANCE_CATEGORIES = [
  'oil_change', 'engine_service', 'brake_inspection', 'brake_pads', 'tyre_replacement',
  'tyre_rotation', 'battery', 'air_filter', 'coolant', 'custom',
] as const;
export const EXPENSE_CATEGORIES = [
  'fuel', 'maintenance', 'car_wash', 'repairs', 'tyres', 'insurance', 'registration', 'parking', 'other',
] as const;
export const REMINDER_TYPES = ['maintenance', 'document', 'wash', 'custom'] as const;
export const REMINDER_STATUSES = ['pending', 'completed', 'cancelled'] as const;
export const LANGUAGES = ['english', 'urdu', 'roman_urdu', 'mixed'] as const;
export const ROLES = ['user', 'admin', 'super_admin'] as const;
export const PROVIDER_KINDS = ['groq', 'openmeteo', 'azure_speech'] as const;
export const PLACE_TYPES = ['car_wash', 'mechanic', 'petrol_station', 'tyre_shop'] as const;
export const WASH_VERDICTS = [
  'GOOD_TO_WASH', 'WASH_SOON', 'WAIT_FOR_BETTER_WEATHER', 'POSTPONE', 'INSUFFICIENT_FORECAST_DATA',
] as const;

export type VehicleType = (typeof VEHICLE_TYPES)[number];
export type Language = (typeof LANGUAGES)[number];
export type Role = (typeof ROLES)[number];
export type ProviderKind = (typeof PROVIDER_KINDS)[number];
export type PlaceType = (typeof PLACE_TYPES)[number];
export type WashVerdict = (typeof WASH_VERDICTS)[number];
