// wallet/src/index.js: guarda la credencial del estudiante y la presenta al verifier.
/*
 * Flujo completo (la wallet es el "holder" del modelo W3C):
 *  1. POST /credentials: la wallet hace login en el issuer (Racó) y le manda su DID.
 *     El issuer devuelve una VC firmada con su clave cuyo titular (credentialSubject.id) es ese DID.
 *  2. POST /presentations: la wallet pide un challenge al verifier, mete la VC dentro de una
 *     Verifiable Presentation (VP) que incluye el challenge y la firma con su propia clave.
 *  3. El verifier comprueba la firma del VP (lo ha firmado el titular), la de la VC (la ha emitido
 *     el Racó y no se ha tocado) y que el challenge sea suyo y no se haya usado.
 */

import express from "express";
import cors from "cors";
import dotenv from "dotenv";
import { agent, holderDid } from "./agent.js";
import { createPresentation, tamperCredential } from "./routes/presentations.js";

dotenv.config();

const app = express();
app.use(cors());
app.use(express.json());

const port = process.env.PORT || 3003;
const issuerUrl = process.env.ISSUER_URL || "http://localhost:3001";
const verifierUrl = process.env.VERIFIER_URL || "http://localhost:3002";

/*
 * Estado de la wallet en memoria (una sola credencial, la del estudiante que usa la wallet).
 * Al reiniciar se pierde y hay que volver a pedirla al issuer.
 */
let credential = null; // { jwt, credential }
let lastPresentation = null; // último VP enviado, para la demo de replay

// Decodifica el payload de un JWT para poder enseñarlo
function decodeJwt(jwt) {
    return JSON.parse(Buffer.from(jwt.split(".")[1], "base64url").toString("utf8"));
}

// Pide un challenge nuevo al verifier
async function requestChallenge() {
    const res = await fetch(`${verifierUrl}/challenges`, { method: "POST" });
    if (!res.ok) throw new Error(`El verifier respondió ${res.status} al pedir challenge`);

    const { challenge } = await res.json();
    return challenge;
}

// Envía un VP al verifier y devuelve su respuesta tal cual
async function sendPresentation(presentation) {
    const res = await fetch(`${verifierUrl}/presentations`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ presentation }),
    });
    return res.json();
}

app.get("/health", (req, res) => {
    res.json({
        status: "ok",
        service: "wallet",
        did: holderDid,
        hasCredential: credential !== null,
    });
});

app.get("/did", (req, res) => {
    res.json({ did: holderDid });
});

// Pide la credencial al issuer haciendo login en el Racó (simulado)
app.post("/credentials", async (req, res) => {
    const { nia, password } = req.body;

    if (!nia || !password) {
        return res.status(400).json({ error: "nia y password son obligatorios" });
    }

    try {
        const issuerRes = await fetch(`${issuerUrl}/credentials`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ nia, password, holderDid }),
        });
        const body = await issuerRes.json();

        if (!issuerRes.ok) {
            return res.status(issuerRes.status).json(body);
        }

        credential = { jwt: body.jwt, credential: body.credential };
        // Se olvida el VP anterior para que el replay no reenvíe uno con la credencial vieja
        lastPresentation = null;

        return res.status(201).json({
            jwt: credential.jwt,
            payload: decodeJwt(credential.jwt),
        });
    } catch (err) {
        console.error("Error pidiendo la credencial:", err);
        return res.status(502).json({ error: "No se pudo contactar con el issuer" });
    }
});

// Enseña la credencial guardada (JWT y su contenido decodificado)
app.get("/credentials", (req, res) => {
    if (!credential) {
        return res.status(404).json({ error: "La wallet no tiene ninguna credencial" });
    }

    res.json({
        jwt: credential.jwt,
        payload: decodeJwt(credential.jwt),
    });
});

/*
 * Presenta la credencial al verifier. Modos para la demo:
 *  - normal: challenge nuevo + VP firmado con la credencial original
 *  - manipulada: challenge nuevo + VP firmado, pero con la credencial modificada
 *  - replay: reenvía el último VP tal cual (con su challenge ya usado)
 */
app.post("/presentations", async (req, res) => {
    const mode = req.body?.mode || "normal";

    if (!credential) {
        return res.status(400).json({ error: "Primero hay que pedir la credencial al issuer" });
    }

    try {
        let presentation;

        if (mode === "replay") {
            if (!lastPresentation) {
                return res.status(400).json({ error: "No hay ningún VP anterior para reenviar" });
            }
            presentation = lastPresentation;
        } else if (mode === "normal" || mode === "manipulada") {
            // Cada presentación necesita un challenge nuevo: el verifier solo acepta cada uno una vez
            const challenge = await requestChallenge();
            const vcJwt = mode === "manipulada" ? tamperCredential(credential.jwt) : credential.jwt;

            presentation = await createPresentation(agent, holderDid, vcJwt, challenge);
            lastPresentation = presentation;
        } else {
            return res.status(400).json({ error: "mode debe ser normal, manipulada o replay" });
        }

        const result = await sendPresentation(presentation);

        return res.json({
            mode,
            presentation,
            verifierResponse: result,
        });
    } catch (err) {
        console.error("Error presentando la credencial:", err);
        return res.status(502).json({ error: "No se pudo completar la presentación", detail: err.message });
    }
});

app.listen(port, () => {
    console.log(`Wallet escuchando en http://localhost:${port}`);
});
