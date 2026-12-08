import { groqGateway } from '@/server/modules/ai/ai.gateway';
import { campaignService, type CampaignService } from '@/server/modules/notifications/campaign.service';
import { notificationService, type NotificationService } from '@/server/modules/notifications/notification.service';
import { Reminders } from '@/server/modules/records/record.models';
import { userService } from '@/server/modules/users/user.service';
import { Users, type UserDoc } from '@/server/modules/users/user.model';
import { washAdviceFor } from '@/server/modules/weather/wash-advice.service';
import { weatherService } from '@/server/modules/weather/weather.service';
import { jobQueue, type JobQueue } from './job.queue';

const USERS_PER_TICK = 1000;
const DRAIN_BUDGET_MS = 40_000;

export function localClock(timeZone: string, now: Date): { date: string; hour: number } {
  return {
    date: new Intl.DateTimeFormat('en-CA', { timeZone }).format(now),
    hour: Number(new Intl.DateTimeFormat('en-GB', { timeZone, hour: '2-digit', hourCycle: 'h23' }).format(now)),
  };
}

interface DueReminder { _id: unknown; userId: unknown; vehicleId?: unknown; type: string; title: string; dueAt: Date }

/** Turns due work into uniquely keyed jobs, then processes the queue. Safe to call repeatedly. */
export class SchedulerService {
  constructor(
    private readonly queue: JobQueue = jobQueue,
    private readonly notifications: NotificationService = notificationService,
    private readonly campaigns: CampaignService = campaignService,
  ) {
    queue.register('reminder.notify', (p) => this.notifyReminder(String(p.reminderId)));
    queue.register('weather.alert', (p) => this.weatherAlert(String(p.userId), String(p.date)));
    queue.register('groq.models', async () => { await groqGateway.refreshModels(); });
  }

  async tick(now = new Date()) {
    await this.enqueueReminders(now);
    await this.enqueueWeatherAlerts(now);
    await this.campaigns.dispatchDue();
    if (await groqGateway.pool.hasCredentials()) await this.queue.enqueue('groq.models', `models:${now.toISOString().slice(0, 10)}`);
    return this.queue.drain(DRAIN_BUDGET_MS);
  }

  private async enqueueReminders(now: Date) {
    const due = await Reminders.find({ status: 'pending', notifiedAt: null, dueAt: { $lte: now } }).limit(500).lean<DueReminder[]>();
    for (const r of due) await this.queue.enqueue('reminder.notify', `reminder:${r._id}:${r.dueAt.getTime()}`, { reminderId: String(r._id) });
  }

  private async notifyReminder(reminderId: string) {
    const r = await Reminders.findOne({ _id: reminderId, status: 'pending', notifiedAt: null }).lean<DueReminder>();
    if (!r) return;
    const user = await userService.get(String(r.userId));
    const maintenance = r.type === 'maintenance';
    if (!maintenance || user.preferences.notifications.maintenance) {
      await this.notifications.notify(user.id, {
        channel: maintenance ? 'maintenance_reminders' : 'custom_reminders', title: 'Reminder', body: r.title,
        data: { screen: 'Reminders', reminderId }, dedupeKey: `reminder:${reminderId}:${r.dueAt.getTime()}`,
      });
    }
    await Reminders.updateOne({ _id: reminderId }, { notifiedAt: new Date() });
  }

  private async enqueueWeatherAlerts(now: Date) {
    const users = Users.find({
      status: 'active',
      'preferences.location': { $ne: null },
      $or: [{ 'preferences.notifications.washAlerts': true }, { 'preferences.notifications.dailySummary': true }, { 'preferences.notifications.weatherAlerts': true }],
    }).sort({ lastActiveAt: -1 }).limit(USERS_PER_TICK).lean<UserDoc[]>().cursor();
    for await (const user of users) {
      const { date, hour } = localClock(user.timezone, now);
      if (hour < user.preferences.notifications.alertHour) continue;
      await this.queue.enqueue('weather.alert', `weather:${user._id}:${date}`, { userId: String(user._id), date });
    }
  }

  private async weatherAlert(userId: string, date: string) {
    const user = await userService.get(userId);
    const { location, notifications: wants } = user.preferences;
    if (!location) return;
    const forecast = await weatherService.forecast(location);
    // A stale forecast must not trigger a proactive claim; the job retries later.
    if (forecast.stale) throw new Error('Forecast is stale');
    const tomorrow = forecast.daily.find((d) => d.date > date);
    const send = (key: string, title: string, body: string) =>
      this.notifications.notify(userId, { channel: 'weather_alerts', title, body, data: { screen: 'Weather' }, dedupeKey: `${key}:${userId}:${date}` });

    if (wants.weatherAlerts) {
      const alert = weatherService.alerts(forecast).find((a) => a.date >= date);
      if (alert) await send(`alert:${alert.type}`, 'Weather warning', alert.message);
      else if (tomorrow && tomorrow.rainProbability >= 60) await send('rain', 'Rain expected', `Rain chance ${tomorrow.rainProbability}% tomorrow.`);
    }
    if (wants.washAlerts) {
      const advice = await washAdviceFor(userId);
      if (advice.verdict === 'GOOD_TO_WASH') await send('wash', 'Good time to wash', advice.summary);
    }
    if (wants.dailySummary && tomorrow) await send('summary', 'Tomorrow’s weather', `${tomorrow.min}–${tomorrow.max}°C, rain chance ${tomorrow.rainProbability}%.`);
  }
}

export const schedulerService = new SchedulerService();
