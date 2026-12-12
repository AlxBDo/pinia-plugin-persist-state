import { describe, expect, it } from 'vitest'
import Crypt from '../services/Crypt'
import PersistedStateCryptor from '../core/PersistedStateCryptor'

describe('PersistedStateCryptor', () => {
    it('encrypts and decrypts only configured properties', async () => {
        const cryptor = new PersistedStateCryptor(new Crypt('test-key'), ['secret'])
        const state = { secret: 'private value', visible: 'public value' }

        const encryptedState = await cryptor.cryptState(state)

        expect(encryptedState.secret).not.toBe(state.secret)
        expect(encryptedState.visible).toBe(state.visible)
        await expect(cryptor.cryptState(encryptedState, true)).resolves.toEqual(state)
    })

    it('does not crypt a state when no properties are configured', async () => {
        const state = { visible: 'public value' }
        const cryptor = new PersistedStateCryptor(new Crypt('test-key'), [])

        expect(cryptor.toBeCrypted()).toBe(false)
        await expect(cryptor.cryptState(state)).resolves.toBe(state)
    })
})
