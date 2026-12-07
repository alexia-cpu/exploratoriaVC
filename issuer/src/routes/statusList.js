/*
 * issuer/src/routes/statusList.js: lista de revocación con Bitstring Status List (estándar del W3C).
 *
 * Idea: el issuer tiene una tira muy larga de bits (ceros y unos). Cada credencial emitida tiene
 * asignada una posición en esa tira. Si el bit de esa posición vale 0, la credencial es válida;
 * si vale 1, está revocada. El issuer publica la tira entera, firmada, y el verifier la descarga
 * y mira el bit que le toca. Así el issuer no se entera de cuándo ni dónde se usa cada credencial.
 *
 * Todas las funciones de este fichero se usan desde issuer/src/index.js:
 *   revoke                      → POST /credentials/:id/revoke
 *   isRevoked                   → GET /credentials
 *   createStatusEntry           → POST /credentials (al emitir cada credencial)
 *   createStatusListCredential  → GET /status/1
 *   statusListUrl               → solo dentro de este fichero
 */
// gzip para comprimir la lista: casi todo son ceros, así que ocupa muy poco
import { gzipSync } from "node:zlib";

// Tamaño mínimo que pide la especificación (16 KB = 131072 posiciones), para que no se pueda
// deducir a quién pertenece cada bit por el tamaño de la lista
const LIST_SIZE = 131072;

// Bits de la lista en memoria: al reiniciar el issuer se pierden (igual que las credenciales emitidas).
// Es un array de bytes y cada byte guarda 8 posiciones, por eso se divide entre 8
const bits = new Uint8Array(LIST_SIZE / 8);

/*
 * revoke(index): pone a 1 el bit de la posición index, es decir, revoca esa credencial.
 * La posición 0 es el bit más a la izquierda (el de más peso) del primer byte, como dice la especificación.
 * Ejemplo: index 10 → byte 1 (10 / 8), bit 2 dentro del byte (10 % 8); 0x80 >> 2 = 00100000
 */
export function revoke(index) {
    bits[Math.floor(index / 8)] |= 0x80 >> (index % 8);
}

// isRevoked(index): devuelve true si el bit de esa posición está a 1 (misma cuenta que en revoke)
export function isRevoked(index) {
    return (bits[Math.floor(index / 8)] & (0x80 >> (index % 8))) !== 0;
}

// statusListUrl(issuerUrl): URL pública de la lista, por ejemplo http://localhost:3001/status/1
// (es la ruta GET /status/1 de index.js). La credencial se la indica al verifier para que sepa dónde descargarla
export function statusListUrl(issuerUrl) {
    return `${issuerUrl}/status/1`;
}

/*
 * createStatusEntry(issuerUrl, index): crea el campo credentialStatus que se mete dentro de cada credencial.
 * Lo llama POST /credentials de index.js y el resultado se pasa a createCredential (./credentials.js).
 * Le dice al verifier: "para saber si estoy revocada, descarga statusListCredential y mira la posición statusListIndex".
 * Como va dentro de la credencial firmada, nadie puede cambiarlo sin romper la firma.
 */
export function createStatusEntry(issuerUrl, index) {
    const listUrl = statusListUrl(issuerUrl);
    return {
        id: `${listUrl}#${index}`,
        type: "BitstringStatusListEntry",
        statusPurpose: "revocation",
        statusListIndex: String(index),
        statusListCredential: listUrl,
    };
}

/*
 * createStatusListCredential(agent, issuerDid, issuerUrl): publica la lista como una credencial firmada por el propio issuer,
 * para que el verifier pueda comprobar que nadie la ha cambiado por el camino.
 * Lo llama GET /status/1 de index.js, y lo que devuelve lo descarga y comprueba verifier/src/statusList.js.
 * encodedList = "u" (prefijo que indica base64url) + los bits comprimidos con GZIP.
 * Devuelve la credencial firmada; el JWT está en .proof.jwt.
 */
export function createStatusListCredential(agent, issuerDid, issuerUrl) {
    const listUrl = statusListUrl(issuerUrl);
    return agent.createVerifiableCredential({
        credential: {
            "@context": ["https://www.w3.org/2018/credentials/v1"],
            // id = URL de la lista: el verifier comprueba que coincide con la que indicaba la credencial
            id: listUrl,
            type: ["VerifiableCredential", "BitstringStatusListCredential"],
            issuer: { id: issuerDid },
            issuanceDate: new Date().toISOString(),
            credentialSubject: {
                id: `${listUrl}#list`,
                type: "BitstringStatusList",
                statusPurpose: "revocation",
                encodedList: "u" + gzipSync(bits).toString("base64url"),
            },
        },
        // Firma en formato JWT con la clave del issuer, igual que las credenciales de estudiante
        proofFormat: "jwt",
    });
}
