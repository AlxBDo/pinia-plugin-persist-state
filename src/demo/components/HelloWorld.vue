<script setup lang="ts">
import { ref } from 'vue'
import { storeToRefs } from 'pinia'
import { useTestStore } from '../stores/test'
import { useSessionStorageStore } from '../stores/sessionStorage'
import { useContactStore } from '../stores/contact'

const testStore = useTestStore()
const sessionStorageStore = useSessionStorageStore()
const contactStore = useContactStore('my-contact-store')
const { email, firstname, lastname } = storeToRefs(contactStore)

contactStore.setData({
  email: 'test@example.com',
  firstname: 'John',
  lastname: 'Doe',
  id: '123',
  '@id': '/contacts/123'
})

console.log('Contact Store', contactStore, contactStore.contact)

setTimeout(() => {
  contactStore.email = 'updated@example.com'
  console.log('Updating contact store email...', contactStore.email)
  testStore.myString = 'Updated string'
  testStore.myStringEncrypted = 'Updated sensitive data'
  console.log('Test Store after updates', testStore)
}, 2000)

if (typeof testStore.remember === 'function') {
  testStore.remember().then(() => {
    if (testStore.myString !== 'My new string') {
      testStore.myString = 'My new string'
    }
  })
}

if (typeof sessionStorageStore.remember === 'function') {
  sessionStorageStore.remember().then(() => {
    if (!sessionStorageStore.myString) {
      sessionStorageStore.myString = 'My string'
      sessionStorageStore.myStringEncrypted = 'Sensitive Data'
    }
  })
}

setTimeout(() => {
  sessionStorageStore.myString = "setTimeout changed string"
}, 3000)

setTimeout(() => {
  sessionStorageStore.$reset()
  console.log('Session Storage Store after reset', sessionStorageStore)
}, 5000)
</script>

<template>
  <h1>pinia-plugin-persist-state</h1>

  <div class="card">
    <div>
      <p>useContactStore</p>
      <pre>
email: {{ email }}
firstname: {{ firstname }}
lastname: {{ lastname }}
      </pre>
    </div>

    <div>
      <p>useSessionStorageStore</p>
      <pre v-if="sessionStorageStore.myString">
myString: {{ sessionStorageStore.myString }}
myStringEncrypted: {{ sessionStorageStore.myStringEncrypted }}
      </pre>
      <p v-else>Store is reset</p>
    </div>
  </div>

</template>

<style scoped>
.card {
  text-align: left;
}

.read-the-docs {
  color: #888;
}
</style>
