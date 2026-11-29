const issuerDid = await agent.didManagerCreate({
    provider: "did:key",
    kms: "local",
    alias: "fib-issuer",
});

console.log(issuerDid.did);