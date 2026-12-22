import type { ChannelState } from '@/chain/types';
import { formatClock } from '@/game/format';

/**
 * True when a channel is offline. A missing channel (simulated mode, or no message yet) is not
 * offline, so its values are not old (demo.md *Status bar*, **Old values**).
 */
export const isOffline = (channel: ChannelState | null | undefined): boolean => channel !== null && channel !== undefined && !channel.live;

/**
 * True when the values of a channel can be old: the channel is offline or paused (demo.md *Status
 * bar*, **Old values**). A missing channel is not muted.
 */
export const isMuted = (channel: ChannelState | null | undefined): boolean => isOffline(channel) || (channel?.paused ?? false);

/**
 * The text of a channel item (demo.md *Status bar*, **Table channel item** and **Console channel
 * item**). The offline text wins while the channel is closed. A paused channel shows the paused text.
 */
export const channelText = (name: string, live: string, { live: open, lastUpdate, paused }: ChannelState): string => {
  const last = lastUpdate === null ? 'no update yet' : `last update ${formatClock(lastUpdate)}`;

  if (!open) {
    return `⚠ ${name} offline · ${last}`;
  }

  return paused ? `${name} paused (tab idle) · ${last}` : live;
};
