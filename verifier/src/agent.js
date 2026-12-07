/*
 * verifier/src/agent.js: prepara el agente de Veramo del verifier.
 *
 * Veramo es la librería que usamos para todo lo de credenciales. Funciona con un "agente" al que se le
 * añaden plugins. El verifier solo necesita VERIFICAR, no firmar, así que no tiene claves ni DID propio
 * (a diferencia de issuer/src/agent.js y wallet/src/agent.js).
 *
 * Exporta agent, que usan:
 *   - index.js (POST /presentations): agent.verifyPresentation y agent.verifyCredential
 *   - statusList.js (comprobarRevocacion): agent.verifyCredential para la firma de la lista de revocación
 */
import { createAgent } from "@veramo/core";
import { DIDResolverPlugin } from "@veramo/did-resolver";
import { getDidKeyResolver } from "@veramo/did-provider-key";
import { Resolver } from "did-resolver";
import { CredentialPlugin } from "@veramo/credential-w3c";
import { CredentialProviderJWT } from "@veramo/credential-jwt";

// Agente Veramo de verificacion
export const agent = createAgent({
    plugins: [
        // DIDResolverPlugin: dado un DID (del issuer o de la wallet), obtiene su clave pública.
        // Con did:key la clave pública va dentro del propio DID, así que no hay que preguntar a ningún servidor
        new DIDResolverPlugin({
            resolver: new Resolver({
                ...getDidKeyResolver(),
            }),
        }),
        // CredentialPlugin: verificar credenciales y presentaciones; el proveedor JWT sabe comprobar firmas de JWT
        new CredentialPlugin([
            new CredentialProviderJWT(),
        ]),
    ],
});
