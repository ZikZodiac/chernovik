import type { z } from 'zod';

export interface EventSubscriptionPort {
  on(channel: string, listener: (event: unknown, value: unknown) => void): void;
  removeListener(
    channel: string,
    listener: (event: unknown, value: unknown) => void,
  ): void;
}

export function subscribeValidatedEvent<Schema extends z.ZodType>(
  port: EventSubscriptionPort,
  channel: string,
  schema: Schema,
  listener: (value: z.infer<Schema>) => void,
): () => void {
  const handler = (_event: unknown, value: unknown): void => {
    const parsed = schema.safeParse(value);
    if (parsed.success) {
      listener(parsed.data);
    }
  };
  port.on(channel, handler);
  return () => port.removeListener(channel, handler);
}
