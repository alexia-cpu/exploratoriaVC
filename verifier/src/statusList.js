/*
 * verifier/src/statusList.js: comprueba si una credencial está revocada mirando la lista de revocación
 * (Bitstring Status List) que publica el issuer.
 *
 * Hace falta hacerlo a mano porque Veramo (la librería de credenciales) no sabe leer este tipo de lista.
 * La única función, comprobarRevocacion, la llama POST /presentations de verifier/src/index.js,
 * como última comprobación antes de dar acceso.
 *
 * Funcionamiento de la lista (lo explica también issuer/src/routes/statusList.js, que es quien la crea):
 * una tira de bits en la que cada credencial tiene una posición; 0 = válida, 1 = revocada.
 */
// gunzip para descomprimir la lista, que el issuer envía comprimida con gzip
import { gunzipSync } from "node:zlib";

/*
 * comprobarRevocacion(agent, vc, trustedIssuerDid)
 *   - agent: agente de Veramo del verifier (./agent.js), se usa para verificar la firma de la lista
 *   - vc: la credencial del estudiante, ya verificada (firma correcta e issuer de confianza)
 *   - trustedIssuerDid: DID del único issuer en el que confía el verifier
 *
 * Devuelve null si la credencial no está revocada, o el código del motivo si hay que denegar el acceso
 * (index.js lo devuelve tal cual a la wallet como "reason").
 * Solo se llama después de verificar la firma de la VC y que el issuer es de confianza,
 * así que la URL de la lista viene de una credencial firmada por el issuer.
 */
export async function comprobarRevocacion(agent, vc, trustedIssuerDid) {
    // 1. La credencial tiene que traer el campo credentialStatus que le puso el issuer al emitirla
    //    (lo crea createStatusEntry en issuer/src/routes/statusList.js)
    const status = vc.credentialStatus;
    if (!status || status.type !== "BitstringStatusListEntry" || status.statusPurpose !== "revocation") {
        return "sin_estado_revocacion";
    }

    // Posición de esta credencial en la lista (viene como texto, se pasa a número)
    const index = Number(status.statusListIndex);
    if (!Number.isInteger(index) || index < 0) {
        return "lista_estado_invalida";
    }

    // 2. Descarga la lista del issuer (GET /status/1 en issuer/src/index.js). Es una credencial en formato JWT.
    //    Si el issuer no responde en 3 segundos, se deniega el acceso: sin lista no se puede saber si está revocada
    let listJwt;
    try {
        const response = await fetch(status.statusListCredential, { signal: AbortSignal.timeout(3000) });
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        listJwt = await response.text();
    } catch (err) {
        console.warn(`No se ha podido descargar la status list (${err.message})`);
        return "lista_estado_no_disponible";
    }

    // 3. Comprueba la firma de la lista: si alguien la cambiara por el camino, podría "desrevocar" credenciales.
    //    credentialStatus: false porque la lista no tiene a su vez otra lista de revocación que mirar
    let result;
    try {
        result = await agent.verifyCredential({ credential: listJwt, policies: { credentialStatus: false } });
    } catch {
        return "lista_estado_firma_invalida";
    }
    if (!result.verified) {
        return "lista_estado_firma_invalida";
    }

    // 4. La lista tiene que ser del mismo issuer de confianza y ser la que indica la credencial
    //    (si no, un issuer cualquiera podría publicar una lista con todo a 0)
    const list = result.verifiableCredential;
    // El issuer puede venir como texto ("did:key:...") o como objeto ({ id: "did:key:..." })
    const listIssuer = typeof list.issuer === "string" ? list.issuer : list.issuer?.id;
    const types = Array.isArray(list.type) ? list.type : [list.type];
    const subject = list.credentialSubject;
    if (
        listIssuer !== trustedIssuerDid ||
        !types.includes("BitstringStatusListCredential") ||
        list.id !== status.statusListCredential ||
        subject?.statusPurpose !== "revocation" ||
        typeof subject?.encodedList !== "string" ||
        !subject.encodedList.startsWith("u")
    ) {
        return "lista_estado_invalida";
    }

    // 5. Recupera los bits: encodedList = "u" (prefijo de base64url) + los bits comprimidos con GZIP.
    //    Se quita la "u", se decodifica el base64url y se descomprime
    let bits;
    try {
        bits = gunzipSync(Buffer.from(subject.encodedList.slice(1), "base64url"));
    } catch {
        return "lista_estado_invalida";
    }
    // La posición tiene que caber dentro de la lista (cada byte son 8 posiciones)
    if (index >= bits.length * 8) {
        return "lista_estado_invalida";
    }

    // 6. Mira el bit de esta credencial. La posición 0 es el bit de más peso del primer byte
    //    (misma cuenta que isRevoked en issuer/src/routes/statusList.js)
    const revocada = (bits[Math.floor(index / 8)] & (0x80 >> (index % 8))) !== 0;
    return revocada ? "credencial_revocada" : null;
}
