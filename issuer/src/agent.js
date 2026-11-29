import { createAgent } from "@veramo/core";
import { KeyManager, MemoryKeyStore, MemoryPrivateKeyStore } from "@veramo/key-manager";
import { KeyManagementSystem } from "@veramo/kms-local";
import { DIDManager, MemoryDIDStore } from "@veramo/did-manager";
import { KeyDIDProvider, getDidKeyResolver } from "@veramo/did-provider-key";
import { DIDResolverPlugin } from "@veramo/did-resolver";
import { Resolver } from "did-resolver";
import { loadIssuerIdentity, saveIssuerIdentity } from "./identity.js";
import { CredentialPlugin } from "@veramo/credential-w3c";
import { CredentialProviderJWT } from "@veramo/credential-jwt";

const privateKeyStore = new MemoryPrivateKeyStore();
/*
* Creamos el agente de Veramo en memoria, restauramos el mismo did:key Ed25519 si ya existe en disco y lo
* exportamos junto con issuerDid para que index.js y las rutas puedan firmar credenciales:
*/
export const agent = createAgent({
    plugins: [
        new KeyManager({
            store: new MemoryKeyStore(),
            kms: {
                local: new KeyManagementSystem(privateKeyStore),
            },
        }),
        new DIDManager({
            store: new MemoryDIDStore(),
            defaultProvider: "did:key",
            providers: {
                "did:key": new KeyDIDProvider({ defaultKms: "local" }),
            },
        }),
        new DIDResolverPlugin({
            resolver: new Resolver({
                ...getDidKeyResolver(),
            }),
        }),
        new CredentialPlugin([
            new CredentialProviderJWT(),
        ]),
    ],
});

async function initIssuerDid() {
    const saved = loadIssuerIdentity();

    if (saved) {
        await agent.didManagerImport({
            did: saved.did,
            provider: "did:key",
            alias: "fib-issuer",
            controllerKeyId: saved.controllerKeyId,
            keys: [
                {
                    kid: saved.key.kid,
                    kms: "local",
                    type: saved.key.type,
                    publicKeyHex: saved.key.publicKeyHex,
                    privateKeyHex: saved.privateKeyHex,
                },
            ],
        });
        return saved.did;
    }

    const identifier = await agent.didManagerCreate({
        provider: "did:key",
        kms: "local",
        alias: "fib-issuer",
        options: { keyType: "Ed25519" },
    });

    const key = identifier.keys[0];
    const storedKeys = await privateKeyStore.listKeys({});
    const privateKey = storedKeys.find((k) => k.alias === key.kid) ?? storedKeys[0];

    saveIssuerIdentity({
        did: identifier.did,
        controllerKeyId: identifier.controllerKeyId,
        key: {
            kid: key.kid,
            type: key.type,
            publicKeyHex: key.publicKeyHex,
        },
        privateKeyHex: privateKey.privateKeyHex,
    });

    return identifier.did;
}

export const issuerDid = await initIssuerDid();
console.log("Issuer DID:", issuerDid);