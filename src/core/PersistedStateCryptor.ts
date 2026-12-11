import type { StateTree } from "pinia"
import Crypt from "../services/Crypt"

export default class PersistedStateCryptor {
    private _crypt?: Crypt
    private _propertiesToEncrypt: Set<string>
    private _getValue: (value: unknown) => unknown

    constructor(
        crypt: Crypt | undefined,
        propertiesToEncrypt: string[],
        getValue: (value: unknown) => unknown = value => value
    ) {
        this._crypt = crypt
        this._propertiesToEncrypt = new Set(propertiesToEncrypt)
        this._getValue = getValue
    }

    async cryptState(state: StateTree, decrypt: boolean = false): Promise<StateTree> {
        const crypt = this._crypt
        if (!crypt || !this.hasPropertiesToEncrypt()) {
            return state
        }

        await crypt.init()
        const transformedProperties = {} as StateTree

        for (const property of this._propertiesToEncrypt) {
            const value = this._getValue(state[property])

            if (value) {
                transformedProperties[property] = decrypt
                    ? await this.decryptProperty(crypt, value as string)
                    : await this.encryptProperty(value)
            }
        }

        return Object.keys(transformedProperties).length > 0
            ? { ...state, ...transformedProperties }
            : state
    }

    async encryptProperty(value: unknown): Promise<string> {
        return this.getCrypt().encrypt(value)
    }

    async initialize(): Promise<void> {
        if (this.hasPropertiesToEncrypt()) {
            await this.getCrypt().init()
        }
    }

    hasPropertiesToEncrypt(): boolean {
        return this._propertiesToEncrypt.size > 0
    }

    shouldEncryptProperty(property: string): boolean {
        return this._propertiesToEncrypt.has(property)
    }

    toBeCrypted(): boolean {
        return !!this._crypt && this.hasPropertiesToEncrypt()
    }

    private async decryptProperty<T>(crypt: Crypt, encryptedValue: string): Promise<T> {
        return crypt.decrypt<T>(encryptedValue)
    }

    private getCrypt(): Crypt {
        if (!this._crypt) {
            throw new Error("A Crypt instance is required to encrypt persisted state")
        }
        return this._crypt
    }
}
