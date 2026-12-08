import type { Coordinates } from '@/contracts/common';
import type { WashAdvice } from '@/contracts/weather';
import { configService } from '@/server/modules/system/config.service';
import { userService } from '@/server/modules/users/user.service';
import { washRecommendationService } from './wash-advisor';
import { weatherService } from './weather.service';

/** Gathers the inputs for the pure advisor. Shared by the API, the agent and scheduled alerts. */
export async function washAdviceFor(userId: string, given?: Partial<Coordinates>, now?: Date): Promise<WashAdvice> {
  const [user, config, at] = await Promise.all([userService.get(userId), configService.get(), weatherService.locate(userId, given)]);
  const { washWindow, rainThreshold } = user.preferences;
  return washRecommendationService.evaluate(await weatherService.forecast(at), config.wash, { ...washWindow, rainThreshold }, now);
}
