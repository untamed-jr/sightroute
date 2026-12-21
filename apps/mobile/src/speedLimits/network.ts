import * as Network from 'expo-network';

import type { Connection } from './packManager';

/**
 * Wi-Fi or Ethernet counts as unmetered; cellular and anything unknown (a VPN, Bluetooth) as
 * metered, so "Wi-Fi only" never spends cellular data by mistake.
 */
export async function currentConnection(): Promise<Connection> {
  const state = await Network.getNetworkStateAsync();
  if (state.isConnected === false || state.type === Network.NetworkStateType.NONE) {
    return 'offline';
  }
  if (
    state.type === Network.NetworkStateType.WIFI ||
    state.type === Network.NetworkStateType.ETHERNET
  ) {
    return 'unmetered';
  }
  return 'metered';
}
