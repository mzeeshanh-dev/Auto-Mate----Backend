import type { SchemaDefinition } from 'mongoose';
import { EXPENSE_CATEGORIES, MAINTENANCE_CATEGORIES, REMINDER_STATUSES, REMINDER_TYPES } from '@/contracts/enums';
import { defineModel, ref } from '@/server/core/model';

function recordModel(name: string, dateField: string, definition: SchemaDefinition) {
  return defineModel<Record<string, unknown>>(name, { userId: ref('User'), vehicleId: ref('UserVehicle'), ...definition }, [
    [{ userId: 1, vehicleId: 1, [dateField]: -1 }],
    [{ userId: 1, [dateField]: -1 }],
  ]);
}

export const Maintenance = recordModel('MaintenanceRecord', 'date', {
  category: { type: String, enum: MAINTENANCE_CATEGORIES, required: true },
  customName: String, date: { type: Date, required: true }, odometer: Number, cost: Number, workshop: String, notes: String,
  nextDueDate: Date, nextDueOdometer: Number, receiptUrl: String,
});

export const Fuel = recordModel('FuelRecord', 'date', {
  date: { type: Date, required: true }, fuelType: String, quantity: Number, unitPrice: Number, totalCost: Number,
  odometer: Number, fullTank: Boolean, station: String, notes: String,
});

export const ExpenseModel = recordModel('Expense', 'date', {
  category: { type: String, enum: EXPENSE_CATEGORIES, required: true }, amount: Number, date: { type: Date, required: true }, title: String, notes: String,
});

export const Wash = recordModel('WashRecord', 'date', {
  date: { type: Date, required: true }, location: String, cost: Number, notes: String, nextWashDate: Date,
});

export const Reminders = defineModel<Record<string, unknown>>(
  'Reminder',
  {
    userId: ref('User'), vehicleId: ref('UserVehicle', false), type: { type: String, enum: REMINDER_TYPES },
    title: { type: String, required: true }, dueAt: { type: Date, required: true }, dueOdometer: Number, notes: String,
    status: { type: String, enum: REMINDER_STATUSES, default: 'pending' }, notifiedAt: Date, dedupeKey: String,
  },
  [
    [{ userId: 1, dueAt: 1 }],
    [{ status: 1, notifiedAt: 1, dueAt: 1 }],
    [{ dedupeKey: 1 }, { unique: true, partialFilterExpression: { dedupeKey: { $type: 'string' } } }],
  ],
);
