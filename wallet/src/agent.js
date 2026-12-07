/*
 * wallet/src/agent.js: prepara el agente de Veramo de la wallet y su identidad (DID + clave).
 *
 * Es igual que issuer/src/agent.js, pero con la identidad de la wallet (alias fib-wallet).
 * Veramo es la librería que usamos para todo lo de credenciales: crear claves, crear DIDs,
 * y firmar y verificar credenciales. Funciona con un "agente" al que se le añaden plugins.
 *
 * Exporta:
 *   agent      → lo usa index.js (pasándolo a createPresentation) para firmar las presentaciones
 *   holderDid  → el DID de la wallet: se envía al issuer al pedir la credencial (queda como titular)
 *                y va como "holder" en cada presentación
 *
 * Un DID (Decentralized Identifier) es un identificador público. Con did:key, el propio DID contiene
 * la clave pública, así que el verifier puede comprobar la firma de la wallet sin preguntar a nadie.
 */
import { createAgent } from "@veramo/core";
import { KeyManager, MemoryKeyStore, MemoryPrivateKeyStore } from "@veramo/key-manager";
import { KeyManagementSystem } from "@veramo/kms-local";
import { DIDManager, MemoryDIDStore } from "@veramo/did-manager";
import { KeyDIDProvider, getDidKeyResolver } from "@veramo/did-provider-key";
import { DIDResolverPlugin } from "@veramo/did-resolver";
import { Resolver } from "did-resolver";
// Guardar y leer la identidad del disco (ver ./identity.js)
import { loadWalletIdentity, saveWalletIdentity } from "./identity.js";
import { CredentialPlugin } from "@veramo/credential-w3c";
import { CredentialProviderJWT } from "@veramo/credential-jwt";

// Almacén en memoria de las claves privadas. Se declara aparte porque initHolderDid
// necesita leer de aquí la clave privada recién creada para guardarla en disco
const privateKeyStore = new MemoryPrivateKeyStore();
/*
* Creamos el agente de Veramo en memoria, restauramos el mismo did:key Ed25519 si ya existe en disco y lo
* exportamos junto con holderDid para que la wallet pueda firmar presentaciones:
*/
export const agent = createAgent({
    plugins: [
        // KeyManager: crea y guarda claves y firma con ellas (las privadas, en privateKeyStore)
        new KeyManager({
            store: new MemoryKeyStore(),
            kms: {
                local: new KeyManagementSystem(privateKeyStore),
            },
        }),
        // DIDManager: crea DIDs (aquí solo de tipo did:key) asociados a las claves del KeyManager
        new DIDManager({
            store: new MemoryDIDStore(),
            defaultProvider: "did:key",
            providers: {
                "did:key": new KeyDIDProvider({ defaultKms: "local" }),
            },
        }),
        // DIDResolverPlugin: dado un DID, obtiene su clave pública
        new DIDResolverPlugin({
            resolver: new Resolver({
                ...getDidKeyResolver(),
            }),
        }),
        // CredentialPlugin: crear credenciales y presentaciones; el proveedor JWT las firma como JWT
        new CredentialPlugin([
            new CredentialProviderJWT(),
        ]),
    ],
});

/*
 * initHolderDid(): obtiene el DID de la wallet al arrancar. Se llama una sola vez, al final de este fichero.
 *   - Si ya hay una identidad guardada en data/wallet-identity.json, la carga en el agente (mismo DID de siempre).
 *   - Si no, crea una nueva (clave Ed25519 + did:key) y la guarda en disco para la próxima vez.
 */
async function initHolderDid() {
    const saved = loadWalletIdentity();

    if (saved) {
        // Restaura en el agente el DID y su clave (pública y privada) tal como se guardaron
        await agent.didManagerImport({
            did: saved.did,
            provider: "did:key",
            alias: "fib-wallet",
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

    // Primera vez: crea un DID nuevo con una clave Ed25519 (algoritmo de firma EdDSA)
    const identifier = await agent.didManagerCreate({
        provider: "did:key",
        kms: "local",
        alias: "fib-wallet",
        options: { keyType: "Ed25519" },
    });

    // Veramo no devuelve la clave privada al crear el DID: se busca en el almacén de claves privadas
    const key = identifier.keys[0];
    const storedKeys = await privateKeyStore.listKeys({});
    const privateKey = storedKeys.find((k) => k.alias === key.kid) ?? storedKeys[0];

    // Guarda todo lo necesario para restaurarlo en el próximo arranque (rama "if (saved)" de arriba)
    saveWalletIdentity({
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

// Se ejecuta al importar este fichero: index.js no arranca hasta que el DID está listo
export const holderDid = await initHolderDid();
console.log("Holder DID:", holderDid);
