import { createAgent } from "@veramo/core";
import { DIDResolverPlugin } from "@veramo/did-resolver";
import { getDidKeyResolver } from "@veramo/did-provider-key";
import { Resolver } from "did-resolver";
import { CredentialPlugin } from "@veramo/credential-w3c";
import { CredentialProviderJWT } from "@veramo/credential-jwt";

// Agente Veramo de verificacion
export const agent = createAgent({
    plugins: [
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