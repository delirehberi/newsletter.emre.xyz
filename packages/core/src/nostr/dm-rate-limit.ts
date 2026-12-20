/**
 * Per-relay pacing for DM broadcasts. Relays throttle clients that burst many events, so deliveries
 * are spaced per relay while different relays proceed independently.
 */

export const DEFAULT_RELAY_MIN_INTERVAL_MS = 1_500;
/** Recipients per broadcast; bounds queue delay (recipients x relays x interval) and D1 writes. */
export const MAX_DM_RECIPIENTS_PER_BROADCAST = 500;

export interface DmDelivery {
  /** Stable id used to report the outcome (e.g. recipient row id). */
  id: string;
  relays: string[];
}

export interface PlannedDelivery {
  id: string;
  relay: string;
  /** Milliseconds after the start of the run at which to publish. */
  delayMs: number;
}

/**
 * Plans when each (delivery, relay) pair should be published so no relay receives more than one event per
 * `minIntervalMs`. Deterministic: deliveries keep their input order within each relay.
 */
export function planRelayDeliveries(
  deliveries: DmDelivery[],
  minIntervalMs: number = DEFAULT_RELAY_MIN_INTERVAL_MS
): PlannedDelivery[] {
  if (!Number.isFinite(minIntervalMs) || minIntervalMs < 0) {
    throw new Error('minIntervalMs must be a non-negative number');
  }
  const nextSlotByRelay = new Map<string, number>();
  const plan: PlannedDelivery[] = [];
  for (const delivery of deliveries) {
    for (const relay of new Set(delivery.relays)) {
      const delayMs = nextSlotByRelay.get(relay) ?? 0;
      nextSlotByRelay.set(relay, delayMs + minIntervalMs);
      plan.push({ id: delivery.id, relay, delayMs });
    }
  }
  return plan;
}

/** Whole milliseconds the caller should wait before sending `count` events to one relay. */
export function relayDrainTimeMs(count: number, minIntervalMs: number = DEFAULT_RELAY_MIN_INTERVAL_MS): number {
  return Math.max(0, count - 1) * minIntervalMs;
}
