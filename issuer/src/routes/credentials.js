export function createCredential(agent, issuerDid, holderDid, datos, credentialStatus) {
    const credential = {
        "@context": [
            "https://www.w3.org/2018/credentials/v1",
        ],
        type: ["VerifiableCredential", "FIBStudentCredential"],
        issuer: { id: issuerDid },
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
    };

    if (credentialStatus) {
        credential.credentialStatus = credentialStatus;
    }

    return agent.createVerifiableCredential({
        credential,
        proofFormat: "jwt",
    });
}