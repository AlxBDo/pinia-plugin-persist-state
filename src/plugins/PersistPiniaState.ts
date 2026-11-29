import { nextTick } from "vue";
import StorePersister from "../core/StorePersister";
import { StoreSubscriber } from "pinia-plugin-subscription/helpers";
import { pluginName } from "../utils/constantes";

import type { PiniaPluginContext } from "pinia";


class PeristPiniaState extends StoreSubscriber<StorePersister> {
    protected _name: string = pluginName
    constructor() {
        super(
            StorePersister.customizeStore.bind(StorePersister)
        )

        this.execution = {
            environment: 'client',
            hydration: 'immediate',
        }

        this.hydrationScheduler = (run) => {
            nextTick(() => run())
        }
    }

    override hydrate(_context: PiniaPluginContext) {
        if (typeof window === 'undefined') {
            return
        }

        this.hydrationScheduler?.(() => {
            const hydration = this.getStoreInstance(_context['store'])?.hydrate?.()
            if (hydration && typeof (hydration as Promise<void>).catch === 'function') {
                ; (hydration as Promise<void>).catch((e: unknown) => console.error('PersistPiniaState hydration error', e))
            }
        })
    }
}

export default new PeristPiniaState();