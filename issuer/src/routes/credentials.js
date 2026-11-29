export function createCredential(agent, issuerDid, holderDid, datos) {
    return agent.createVerifiableCredential({
        credential: {
            "@context": [
                "https://www.w3.org/2018/credentials/v1",
            ],
            type: ["VerifiableCredential", "FIBStudentCredential"],
            issuer: issuerDid,
            issuanceDate: new Date().toISOString(),
            expirationDate: new Date(
                Date.now() + 365 * 24 * 60 * 60 * 1000
            ).toISOString(),
            credentialSubject: {
                id: holderDid,
                nia: datos.nia,
                name: datos.name,
                degree: datos.degree,
                speciality: datos.speciality,
                course: datos.course,
            },
        },
        proofFormat: "jwt",
    });
}