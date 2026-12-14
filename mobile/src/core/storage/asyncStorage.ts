// KeyValueStore on top of AsyncStorage: the outbox, the sequence counter and the preferences live here.
import AsyncStorage from '@react-native-async-storage/async-storage';
import type { KeyValueStore } from './keyValue';

export const asyncKeyValueStore: KeyValueStore = {
  async getMany(keys) {
    const pairs = await AsyncStorage.multiGet(keys);
    return Object.fromEntries(pairs.map(([k, v]) => [k, v ?? null]));
  },
  async setMany(entries) {
    await AsyncStorage.multiSet(Object.entries(entries));
  },
  async removeMany(keys) {
    await AsyncStorage.multiRemove(keys);
  },
};
