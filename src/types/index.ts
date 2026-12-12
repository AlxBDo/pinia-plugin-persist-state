import type { StoreSubscriberInterface } from "pinia-plugin-subscription/types";
import type { PersistStatePluginOptions, PersistedStore, PersistedStoreOptions } from "./store";

export type {
    PersistedCacheOptions,
    PersistedStore,
    PersistedStoreOptions,
    PersistedStateTransformer,
    PersistStatePluginOptions,
    PersistStorage,
    PluginPersistedStoreOptions,
} from "./store";

export declare const PLUGIN_NAME: string

export declare const PeristPiniaState: StoreSubscriberInterface

export declare function createPersistStatePlugin(options: PersistStatePluginOptions): StoreSubscriberInterface
export declare function createPersistStatePlugin(storageOrDatabaseName?: string, cryptKey?: string): StoreSubscriberInterface

export declare function createPluginMock(dbName: string, cryptKey?: string): StoreSubscriberInterface

declare module "pinia" {
    export interface PiniaCustomProperties extends PersistedStore {
    }
}

declare module "pinia-plugin-subscription/types" {
    export interface StoreOptionsExtensions extends PersistedStoreOptions {
    }
}