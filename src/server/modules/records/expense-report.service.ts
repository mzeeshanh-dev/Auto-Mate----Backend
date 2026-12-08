import { Types, type Model } from 'mongoose';
import type { ExpenseSummary } from '@/contracts/records';
import { userService } from '@/server/modules/users/user.service';
import { dateRange } from './owned-record.service';
import { ExpenseModel, Fuel, Maintenance, Wash } from './record.models';

interface SpendSource {
  model: Model<Record<string, unknown>>;
  amountField: string;
  /** Fixed category, or the document field that holds it. */
  category: string | { field: string };
}

/** Spending lives where it was recorded; reports combine the sources without copying data. */
const SOURCES: SpendSource[] = [
  { model: ExpenseModel, amountField: 'amount', category: { field: 'category' } },
  { model: Fuel, amountField: 'totalCost', category: 'fuel' },
  { model: Maintenance, amountField: 'cost', category: 'maintenance' },
  { model: Wash, amountField: 'cost', category: 'car_wash' },
];

interface Row { _id: { category: string; month: string; vehicleId: Types.ObjectId }; total: number }

export class ExpenseReportService {
  constructor(private readonly sources: SpendSource[] = SOURCES) {}

  async summary(userId: string, filter: { vehicleId?: string; from?: string; to?: string } = {}): Promise<ExpenseSummary> {
    const user = await userService.get(userId);
    const match = {
      userId: new Types.ObjectId(userId),
      ...(filter.vehicleId && { vehicleId: new Types.ObjectId(filter.vehicleId) }),
      ...dateRange('date', filter.from, filter.to),
    };
    const rows = (await Promise.all(this.sources.map((source) => source.model.aggregate<Row>([
      { $match: match },
      { $group: {
        _id: {
          category: typeof source.category === 'string' ? { $literal: source.category } : `$${source.category.field}`,
          month: { $dateToString: { format: '%Y-%m', date: '$date', timezone: user.timezone } },
          vehicleId: '$vehicleId',
        },
        total: { $sum: `$${source.amountField}` },
      } },
    ])))).flat();

    const summary: ExpenseSummary = { total: 0, currency: user.preferences.currency, byCategory: {}, byMonth: [], byVehicle: {} };
    const months: Record<string, number> = {};
    const add = (bucket: Record<string, number>, key: string, value: number) => { bucket[key] = Math.round(((bucket[key] ?? 0) + value) * 100) / 100; };
    for (const { _id, total } of rows) {
      if (!total) continue;
      summary.total = Math.round((summary.total + total) * 100) / 100;
      add(summary.byCategory, _id.category, total);
      add(summary.byVehicle, String(_id.vehicleId), total);
      add(months, _id.month, total);
    }
    summary.byMonth = Object.entries(months).sort(([a], [b]) => a.localeCompare(b)).map(([month, total]) => ({ month, total }));
    return summary;
  }
}

export const expenseReportService = new ExpenseReportService();
