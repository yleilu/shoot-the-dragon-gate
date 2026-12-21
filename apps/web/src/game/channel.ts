import type { ChannelState } from '@/chain/types';

/**
 * True when a channel is offline. A missing channel (simulated mode, or no message yet) is not
 * offline, so its values are not old (demo.md *Status bar*, **Old values**).
 */
export const isOffline = (channel: ChannelState | null | undefined): boolean => channel !== null && channel !== undefined && !channel.live;
