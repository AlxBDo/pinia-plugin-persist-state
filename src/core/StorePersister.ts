import { toRaw } from "vue"
import Crypt from "../services/Crypt"
import Persister from "../services/Persister"
import { isEmpty, EnhancedStore, traceGroups } from "pinia-plugin-subscription/helpers"

import type { AnyObject, EnhancedStoreOptions } from "pinia-plugin-subscription/types"

import type { Store as PiniaStore, StateTree, SubscriptionCallbackMutation } from "pinia"
import type { PersistedCacheOptions, PersistedStoreOptions, PluginPersistedStoreOptions } from "../types/store"

type CachedState = {
    metadata: {
        cachedAt: number
        version?: number
    }
    state: StateTree
}

const notPersistedProperties: string[] = [
    '@context',
    'activeLink',
    'computed',
    'dep',
    'excludedKeys',
    'fn',
    'isEncrypted',
    'isLoading',
    'subs',
    'version'
]

const DEFAULT_DEBOUNCE_MS = 200

export default class StorePersister extends EnhancedStore {
    private _actionSeq = 0
    protected override _name: string = 'StorePersister'
    protected _crypt?: Crypt
    private _excludedKeys: Set<string>
    protected _persister?: Persister
    private _propertiesToEncrypt: Set<string>
    private _persistenceVersion = 0
    private _persistTimer?: ReturnType<typeof setTimeout>
    private _resolvePendingPersist?: () => void
    private _writeQueue: Promise<void> = Promise.resolve()
    private _watchedStore: Set<string>


    constructor(
        store: PiniaStore,
        options: PluginPersistedStoreOptions & EnhancedStoreOptions
    ) {
        super(store, options)
        const { crypt, persister, watchedStore } = options

        this._excludedKeys = this.initExcludedKeys()
        this.definePersister(persister)
        this._propertiesToEncrypt = new Set<string>(this.getPropertiesToEncrypt())
        this._watchedStore = watchedStore

        if (crypt) {
            this._crypt = crypt
            if (this.options) { this.options.isEncrypted = false }
        }

        this.augmentStore()

        this.trace('constructor', store.$id, () => ({ isWatched: this.toBeWatched() }))

        if (this.toBeWatched()) {
            this._watchedStore.add(this.store.$id)
            this.storeSubscribe = this.storeSubscription.bind(this)
        }
    }


    private augmentStore() {
        const { isEncrypted, persistedPropertiesToEncrypt, watchMutation } = this.options
        if (isEncrypted === undefined) { this.options.isEncrypted = false }
        if (persistedPropertiesToEncrypt === undefined) { this.options.persistedPropertiesToEncrypt = [] }
        if (watchMutation === undefined) { this.options.watchMutation = false }

        if (!this.stateHas('isLoading')) { this.addToState('isLoading', false) }

        // Augment Store
        this.store.persistState = async () => await this.persist()
        this.store.flushPersistedState = async () => await this.flushPersistedState()
        this.store.remember = async () => await this.remember()
        this.store.removePersistedState = this.removePersistedState.bind(this)
        this.store.watch = this.watch.bind(this)
        this.store.stopWatch = this.stopWatch.bind(this)
        this.store.hydrate = this.hydrate.bind(this)

        // using $onResetStore (pinia-plugin-state-snapshots hook) to reset parent stores when the store is reset
        if (typeof this.store.$onResetStore === 'function') {
            this.store.$onResetStore(() => { this.store.removePersistedState('reset') })
        }
    }

    private cancelScheduledPersist(): void {
        if (this._persistTimer) {
            clearTimeout(this._persistTimer)
            this._persistTimer = undefined
        }
        this._resolvePendingPersist?.()
        this._resolvePendingPersist = undefined
    }

    async cryptState(state: StateTree, decrypt: boolean = false): Promise<StateTree> {
        return await new Promise(async (resolve) => {
            const Crypt = this._crypt as Crypt
            const persistedPropertiesToEncrypt = this.getPropertiesToEncrypt()
            const isEncrypted = this.isEncrypted()

            this.trace('decrypt:state', this.store.$id, () => ({
                isEncrypted,
                groupId: traceGroups.onMutation(this.store.$id, ++this._actionSeq)
            }))

            if (this._propertiesToEncrypt.size > 0 && Crypt) {
                const encryptedState = {} as StateTree

                for (const property of persistedPropertiesToEncrypt) {
                    const value = this.getValue(state[property])

                    if (value) {
                        encryptedState[property] = decrypt
                            ? await this.decryptProperty(Crypt, value as string)
                            : await this.encryptProperty(Crypt, value)
                    }
                }

                if (!isEmpty(encryptedState)) {
                    state = { ...state, ...encryptedState }

                    if (this.options) {
                        this.options.isEncrypted = !decrypt
                    }
                }
            }

            resolve(state)
        })
    }

    static override customizeStore<Instance extends EnhancedStore>(store: PiniaStore, options: EnhancedStoreOptions): Instance | undefined {
        if (!options.storeOptions?.persist && options.storeOptions?.watchMutation) {
            options.storeOptions.persist = true
        }

        return super.customizeStore<Instance>(store, options)
    }

    private async decryptProperty<T>(crypt: Crypt, encryptedValue: string): Promise<T> {
        return crypt.decrypt<T>(encryptedValue)
    }

    private definePersister(pluginPersister: Persister) {
        const options = this.getPersistedStoreOptions()
        if (!options.storage || options.storage === options.storageOptions?.storage) {
            this._persister = pluginPersister
            return
        }

        const storageOptions = options.storageOptions
        this._persister = new Persister({
            name: storageOptions?.databaseName ?? options.storage,
            storage: options.storage,
            databaseName: storageOptions?.databaseName,
            objectStoreName: storageOptions?.objectStoreName,
            keyPath: 'storeName'
        })
    }

    private async encryptProperty(crypt: Crypt, value: unknown): Promise<string> {
        return crypt.encrypt(value)
    }

    private async flushPersistedState(): Promise<void> {
        this.cancelScheduledPersist()
        await this.persist()
    }

    private getPropertiesToEncrypt(): string[] {
        return (this.options?.persistedPropertiesToEncrypt ?? []) as string[]
    }

    private getPersistenceKey(): string {
        return this.getPersistedStoreOptions().persistenceKey ?? this.store.$id
    }

    private getCachedState(state: StateTree | CachedState | undefined): CachedState | undefined {
        return this.getCacheOptions() && state && 'state' in state && 'metadata' in state
            ? state as CachedState
            : undefined
    }

    private getCacheOptions(): PersistedCacheOptions | undefined {
        return this.getPersistedStoreOptions().cache
    }

    private getPersistedStoreOptions(): PersistedStoreOptions & Pick<PluginPersistedStoreOptions, 'storageOptions'> {
        return this.options as unknown as PersistedStoreOptions & Pick<PluginPersistedStoreOptions, 'storageOptions'>
    }

    private async getPersistedState(decrypt: boolean = true): Promise<StateTree | undefined> {
        const persistenceKey = this.getPersistenceKey()

        try {
            let persistedState = await (this._persister as Persister).getItem(persistenceKey) as StateTree | CachedState
            const cachedState = this.getCachedState(persistedState)

            if (cachedState) {
                if (await this.shouldIgnoreCachedState(cachedState, persistenceKey)) {
                    return undefined
                }
                persistedState = cachedState.state
            }

            if (decrypt && this.toBeCrypted() && persistedState) {
                await this._crypt?.init()
                this.trace('getPersistedState', this.store.$id, () => ({
                    groupId: traceGroups.onMutation(this.store.$id, ++this._actionSeq),
                    persistedState
                }))
                persistedState = await this.cryptState(persistedState as StateTree, true)
            }

            return persistedState as StateTree | undefined
        } catch (e) {
            this.traceError('getPersistedState', e, this.store.$id, () => ({
                groupId: traceGroups.onMutation(this.store.$id, ++this._actionSeq),
                persistenceKey
            }))
        }
    }

    private async getStateToPersist() {
        const excludedKeys = this._excludedKeys
        const state = this.state
        const hasPropertiesToEncrypt = this._propertiesToEncrypt.size > 0
        const crypt = this._crypt as Crypt

        if (hasPropertiesToEncrypt) {
            await crypt.init()
        }

        const newState = {} as StateTree

        for (const key of Object.keys(state)) {
            if (!this.hasDeniedFirstChar(key[0] as string) && !excludedKeys.has(key)) {

                const stateValue = state[key]

                if (!isEmpty(stateValue)) {
                    if (hasPropertiesToEncrypt && this._propertiesToEncrypt.has(key)) {
                        newState[key] = await this.encryptProperty(crypt, stateValue)
                    } else {
                        newState[key] = toRaw(stateValue)
                    }
                }
            }

        }

        return this.transformState(newState)
    }

    private getWatchMutation() {
        return this.options.watchMutation
    }

    private getDebounceMs(): number {
        return Math.max(0, (this.options.debounceMs ?? DEFAULT_DEBOUNCE_MS) as number)
    }

    protected static override hasRequiredKeys(options: AnyObject): boolean {
        return !!options?.persist || !!options?.watchMutation
    }

    override hydrate(): Promise<void> {
        if (typeof window === 'undefined' || !this.shouldRestoreOnHydrate()) {
            return Promise.resolve()
        }

        return this.remember()
    }

    private initExcludedKeys(): Set<string> {
        return new Set<string>([
            ...notPersistedProperties,
            ...(this.options.excludedKeys as string[] ?? [])
        ])
    }

    private isEncrypted() {
        return this.options.isEncrypted
    }

    private async persist(): Promise<void> {
        const persistenceVersion = ++this._persistenceVersion
        const state = await this.getStateToPersist()

        if (!isEmpty(state)) {
            const cache = this.getCacheOptions()
            const stateToPersist: StateTree | CachedState = cache
                ? { state, metadata: { cachedAt: Date.now(), version: cache.version } }
                : state
            const write = this._writeQueue.then(async () => {
                if (persistenceVersion !== this._persistenceVersion) {
                    return
                }

                try {
                    await (this._persister as Persister).setItem(this.getPersistenceKey(), stateToPersist)
                    this.trace('persist:state', this.store.$id, () => ({
                        groupId: traceGroups.onMutation(this.store.$id, ++this._actionSeq),
                        persistedState: state
                    }))
                } catch (error) {
                    this.traceError('persister:error', error, this.store.$id, () => ({
                        groupId: traceGroups.onMutation(this.store.$id, ++this._actionSeq)
                    }))
                }
            })

            this._writeQueue = write.catch(() => undefined)
            await write
        }
    }

    private async remember(): Promise<void> {
        this.state.isLoading = true

        try {
            let persistedState = await this.getPersistedState()

            if (persistedState && !isEmpty(persistedState)) {
                this.store.$patch(persistedState)
            }

            this.trace('remember', this.store.$id, () => ({
                groupId: traceGroups.onMutation(this.store.$id, ++this._actionSeq)
            }))
        } catch (error) {
            this.traceError('remember', error, this.store.$id, () => ({
                groupId: traceGroups.onMutation(this.store.$id, ++this._actionSeq)
            }))
        } finally {
            this.state.isLoading = false
        }
    }

    private async removePersistedState(source?: string): Promise<void> {
        this.cancelScheduledPersist()
        ++this._persistenceVersion

        const removal = this._writeQueue.then(async () => {
            await (this._persister as Persister).removeItem(this.getPersistenceKey())
            let traceLabel = ''
            if (source === 'reset') {
                traceLabel = 'reset:'
            }
            this.trace(`${traceLabel}persisted:state:removed`, this.store.$id, () => ({
                groupId: source === 'reset' ? traceGroups.reset(this.store.$id, ++this._actionSeq) : undefined
            }))
        })

        this._writeQueue = removal.catch(() => undefined)
        await removal
    }

    private schedulePersist(mutation: SubscriptionCallbackMutation<StateTree>): Promise<void> {
        this.cancelScheduledPersist()

        return new Promise<void>((resolve) => {
            this._resolvePendingPersist = resolve
            this._persistTimer = setTimeout(async () => {
                this._persistTimer = undefined
                this._resolvePendingPersist = undefined
                try {
                    await this.persist()
                    this.store.mutationCallback?.(this.state, mutation)
                } catch (error: unknown) {
                    this.traceError('persist', error, this.store.$id, () => ({
                        groupId: traceGroups.onMutation(this.store.$id, ++this._actionSeq)
                    }))
                } finally {
                    resolve()
                }
            }, this.getDebounceMs())
        })
    }

    private async shouldIgnoreCachedState(cachedState: CachedState, persistenceKey: string): Promise<boolean> {
        const cache = this.getCacheOptions() as PersistedCacheOptions
        const expired = cache.maxAge !== undefined && cachedState.metadata.cachedAt + cache.maxAge < Date.now()
        const versionMismatch = cache.version !== undefined && cache.version !== cachedState.metadata.version
        const action = expired ? cache.onExpired : versionMismatch ? cache.onVersionMismatch : undefined

        if (!action || action === 'restore') {
            return false
        }
        if (action === 'remove') {
            await (this._persister as Persister).removeItem(persistenceKey)
        }
        return true
    }

    private shouldRestoreOnHydrate(): boolean {
        return this.options.restoreOnHydrate === true
    }

    private stopWatch() {
        if (this.options?.watchMutation) {
            // if the base Store has writable options, update it, otherwise update local options
            if (this.options) {
                this.options.watchMutation = false
            }
            this._watchedStore.delete(this.store.$id)
        }
    }

    private async storeSubscription(mutation: SubscriptionCallbackMutation<StateTree>): Promise<void> {
        if (mutation.type !== 'patch object' && this.getWatchMutation()) {
            await this.schedulePersist(mutation)
        }
    }

    private toBeCrypted(): boolean {
        return !!(this._crypt && this.getPropertiesToEncrypt())
    }

    private toBeWatched(): boolean {
        return !this._watchedStore.has(this.store.$id)
    }

    private transformState(state: StateTree): StateTree {
        return this.getPersistedStoreOptions().transformState?.(state) ?? state
    }

    private watch(): void {
        if (this.toBeWatched()) {
            if (this.options) {
                this.options.watchMutation = true
            }
            this.storeSubscribe = this.storeSubscription.bind(this)
        }
    }
}