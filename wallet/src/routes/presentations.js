// Crea una Verifiable Presentation (JWT) con la credencial del holder y el challenge del verifier
/*
 * Por qué hace falta la VP y no basta con mandar la VC:
 *  - La VC es un JWT que cualquiera que lo copie podría reenviar. Al firmar la VP con la clave del
 *    holder, el verifier comprueba que quien presenta es el titular de la credencial.
 *  - El challenge (va en el campo "nonce" del JWT) lo genera el verifier y solo vale una vez,
 *    así que una VP capturada no se puede reutilizar más tarde (ataque de replay).
 */
export async function createPresentation(agent, holderDid, credentialJwt, challenge) {
    const vp = await agent.createVerifiablePresentation({
        presentation: {
            "@context": ["https://www.w3.org/2018/credentials/v1"],
            type: ["VerifiablePresentation"],
            holder: holderDid,
            verifiableCredential: [credentialJwt],
        },
        proofFormat: "jwt",
        challenge,
    });

    return vp.proof.jwt;
}

/*
 * Para la demo: cambia un dato de la credencial (el curso) sin volver a firmarla.
 * Se mantienen la cabecera y la firma originales del issuer, así que la firma deja de cuadrar.
 */
export function tamperCredential(credentialJwt) {
    const [header, payload, signature] = credentialJwt.split(".");

    const data = JSON.parse(Buffer.from(payload, "base64url").toString("utf8"));
    data.vc.credentialSubject.course = 5;

    const newPayload = Buffer.from(JSON.stringify(data)).toString("base64url");
    return `${header}.${newPayload}.${signature}`;
}
