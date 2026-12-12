import { createApp } from 'vue'
import { createPinia } from 'pinia'
import { createPlugin } from 'pinia-plugin-subscription'
import { createTraceDevtools } from 'pinia-plugin-subscription-devtools'
import { ExtendsPiniaStore } from 'pinia-plugin-extending-store'
import { createPersistStatePlugin } from '../plugins/createPersistStatePlugin.ts'
import { StateSnapshotsSubscriber } from "pinia-plugin-state-snapshots"

import './style.css'
import App from './App.vue'

const app = createApp(App)
const pinia = createPinia()
const { registry } = createTraceDevtools()
StateSnapshotsSubscriber.overrideReset = true

pinia.use(createPlugin([
    ExtendsPiniaStore,
    createPersistStatePlugin('localStorage', 'hsuHuy_HJzoaizls@uz%jsuy-cdqgRDSH'),
    StateSnapshotsSubscriber
], { tracerHandler: registry.tracerHandler }))

app.use(pinia)

app.use(pinia).mount('#app')