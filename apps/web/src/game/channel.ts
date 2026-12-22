import type { ChannelState } from '@/chain/types';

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
