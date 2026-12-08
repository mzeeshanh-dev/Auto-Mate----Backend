import { z } from 'zod';
import type { ClientAction } from '@/contracts/assistant';
import type { Coordinates } from '@/contracts/common';

export interface ToolContext {
  /** Taken from the verified session. Tool arguments can never choose the user. */
  userId: string;
  vehicleId?: string;
  location?: Coordinates;
  timezone: string;
  actions: ClientAction[];
}

/** `destructive` tools only run after the user confirms in the app. */
export type ToolEffect = 'read' | 'write' | 'destructive';

export interface Tool {
  name: string;
  description: string;
  group: string;
  effect: ToolEffect;
  input: z.ZodType;
  parameters: object;
  run(context: ToolContext, args: unknown): Promise<unknown>;
  confirmation(args: unknown): string;
}

interface Definition<S extends z.ZodType> {
  name: string;
  description: string;
  effect?: ToolEffect;
  input: S;
  run: (context: ToolContext, args: z.infer<S>) => Promise<unknown>;
  confirmation?: (args: z.infer<S>) => string;
}

/** The Zod schema is the single source for both the model's JSON Schema and runtime validation. */
export function toolGroup(group: string) {
  return <S extends z.ZodType>(d: Definition<S>): Tool => {
    const parameters = z.toJSONSchema(d.input, { io: 'input', unrepresentable: 'any' }) as Record<string, unknown>;
    delete parameters.$schema;
    return {
      name: d.name, description: d.description, group, effect: d.effect ?? 'read', input: d.input, parameters,
      run: (context, args) => d.run(context, args as z.infer<S>),
      confirmation: (args) => d.confirmation?.(args as z.infer<S>) ?? `Run ${d.name.replace(/_/g, ' ')}?`,
    };
  };
}
