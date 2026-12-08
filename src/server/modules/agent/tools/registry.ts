import type { ToolSchema } from '@/server/modules/ai/groq.client';
import { appTools } from './app.tools';
import { expenseTools, maintenanceTools, reminderTools, washTools } from './record.tools';
import { placeTools, tripTools } from './service.tools';
import type { Tool } from './tool';
import { vehicleTools } from './vehicle.tools';
import { weatherTools } from './weather.tools';

/** Tools exist only if registered here in reviewed code; the admin panel can disable but never define them. */
export class ToolRegistry {
  private readonly tools = new Map<string, Tool>();

  constructor(tools: Tool[]) {
    for (const tool of tools) {
      if (this.tools.has(tool.name)) throw new Error(`Duplicate tool ${tool.name}`);
      this.tools.set(tool.name, tool);
    }
  }

  all(): Tool[] {
    return [...this.tools.values()];
  }

  get(name: string, disabled: string[] = []): Tool | undefined {
    return disabled.includes(name) ? undefined : this.tools.get(name);
  }

  schemas(disabled: string[] = []): ToolSchema[] {
    return this.all()
      .filter((t) => !disabled.includes(t.name))
      .map((t) => ({ type: 'function', function: { name: t.name, description: t.description, parameters: t.parameters } }));
  }
}

export const toolRegistry = new ToolRegistry([
  ...vehicleTools, ...weatherTools, ...maintenanceTools, ...expenseTools, ...washTools, ...placeTools, ...reminderTools, ...tripTools, ...appTools,
]);
