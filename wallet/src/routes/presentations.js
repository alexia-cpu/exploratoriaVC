/*
 * wallet/src/routes/presentations.js: funciones para presentar la credencial al verifier.
 * Las dos las usa POST /presentations de wallet/src/index.js.
 */

// Crea una Verifiable Presentation (JWT) con la credencial del holder y el challenge del verifier
/*
 * Por qué hace falta la VP y no basta con mandar la VC:
 *  - La VC es un JWT que cualquiera que lo copie podría reenviar. Al firmar la VP con la clave del
 *    holder, el verifier comprueba que quien presenta es el titular de la credencial.
 *  - El challenge (va en el campo "nonce" del JWT) lo genera el verifier y solo vale una vez,
 *    así que una VP capturada no se puede reutilizar más tarde (ataque de replay).
 *
 * createPresentation(agent, holderDid, credentialJwt, challenge)
 *   - agent: agente de Veramo de la wallet (../agent.js), firma con la clave de la wallet
 *   - holderDid: DID de la wallet, va como "holder" (el verifier comprueba que coincide con el titular de la VC)
 *   - credentialJwt: la credencial que dio el issuer (o la versión manipulada, en la demo)
 *   - challenge: el que acaba de dar el verifier con POST /challenges
 *   - disclosures: las disclosures de los datos que el estudiante quiere enseñar (divulgación selectiva)
 * Devuelve el JWT de la presentación, que es lo que se envía a POST /presentations del verifier.
 *
 * Las disclosures van dentro de la VP, así que también quedan cubiertas por la firma de la wallet y por el
 * challenge: nadie puede quitar ni añadir datos a una presentación ajena. (En SD-JWT estándar esto lo hace
 * un JWT aparte, el "Key Binding JWT"; aquí la propia VP cumple esa función.)
 */
export async function createPresentation(agent, holderDid, credentialJwt, challenge, disclosures) {
    const vp = await agent.createVerifiablePresentation({
        presentation: {
            "@context": ["https://www.w3.org/2018/credentials/v1"],
            type: ["VerifiablePresentation"],
            holder: holderDid,
            // La credencial va dentro tal cual, con la firma original del issuer (sin datos en claro, solo hashes)
            verifiableCredential: [credentialJwt],
            // Solo los datos que se quieren enseñar
            disclosures,
        },
        proofFormat: "jwt",
        challenge,
    });

    return vp.proof.jwt;
}

/*
 * Para la demo: cambia un dato de la credencial (el curso) sin volver a firmarla.
 * Se mantienen la cabecera y la firma originales del issuer, así que la firma deja de cuadrar.
 * Simula a un estudiante que intenta subirse de curso: el verifier responde firma_credencial_invalida.
 *
 * tamperCredential(credentialJwt): recibe el JWT de la credencial y devuelve el JWT manipulado.
 */
export function tamperCredential(credentialJwt) {
    // Un JWT son tres trozos separados por puntos: cabecera.contenido.firma
    const [header, payload, signature] = credentialJwt.split(".");

    // Decodifica el contenido (JSON en base64url) y cambia el curso
    // (el curso va oculto en una disclosure; aquí se añade en claro dentro de la parte firmada)
    const data = JSON.parse(Buffer.from(payload, "base64url").toString("utf8"));
    data.vc.credentialSubject.course = 5;

    // Vuelve a montar el JWT con el contenido nuevo pero la firma vieja
    const newPayload = Buffer.from(JSON.stringify(data)).toString("base64url");
    return `${header}.${newPayload}.${signature}`;
}

/*
 * Para la demo: falsifica una disclosure, cambiando su valor pero dejando el mismo salt.
 * La credencial firmada no se toca, pero el hash de la disclosure falsa ya no está en la lista _sd
 * que firmó el issuer: el verifier responde divulgacion_invalida.
 *
 * falsificarDisclosure(disclosure, valor): devuelve la disclosure con el valor cambiado.
 */
export function falsificarDisclosure(disclosure, valor) {
    const [salt, nombre] = JSON.parse(Buffer.from(disclosure, "base64url").toString("utf8"));
    return Buffer.from(JSON.stringify([salt, nombre, valor])).toString("base64url");
}
