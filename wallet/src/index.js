// wallet/src/index.js: guarda la credencial del estudiante y la presenta al verifier.
/*
 * Flujo completo (la wallet es el "holder" del modelo W3C):
 *  1. POST /credentials: la wallet hace login en el issuer (Racó) y le manda su DID.
 *     El issuer devuelve una VC firmada con su clave cuyo titular (credentialSubject.id) es ese DID.
 *  2. POST /presentations: la wallet pide un challenge al verifier, mete la VC dentro de una
 *     Verifiable Presentation (VP) que incluye el challenge y la firma con su propia clave.
 *  3. El verifier comprueba la firma del VP (lo ha firmado el titular), la de la VC (la ha emitido
 *     el Racó y no se ha tocado) y que el challenge sea suyo y no se haya usado.
 *
 * Es uno de los tres servicios de la práctica:
 *   - issuer   (puerto 3001): emite las credenciales de estudiante y publica la lista de revocación
 *   - wallet   (este, puerto 3003): guarda la credencial del estudiante y la presenta al verifier
 *   - verifier (puerto 3002): comprueba la credencial y concede o deniega el acceso
 *
 * Página web de la wallet: http://localhost:3003 (public/index.html).
 * Endpoints que ofrece (los usa esa página):
 *   GET  /health         → comprobar que el servicio está vivo
 *   GET  /did            → DID de la wallet
 *   POST /credentials    → login en el issuer y guardar la credencial (llama a POST /credentials del issuer)
 *   GET  /credentials    → ver la credencial guardada
 *   POST /presentations  → presentar la credencial (llama a POST /challenges y POST /presentations del verifier)
 */

import path from "node:path";
import { fileURLToPath } from "node:url";
import express from "express";
import cors from "cors";
import dotenv from "dotenv";
// agent: agente de Veramo de la wallet, sabe firmar con la clave de la wallet.
// holderDid: DID de la wallet; el issuer lo pone como titular de la credencial. Ver ./agent.js
import { agent, holderDid } from "./agent.js";
// createPresentation firma la presentación; tamperCredential y falsificarDisclosure estropean
// la credencial o un dato para la demo (./routes/presentations.js)
import { createPresentation, falsificarDisclosure, tamperCredential } from "./routes/presentations.js";

// Carga las variables del fichero .env (PORT, ISSUER_URL, VERIFIER_URL) en process.env
dotenv.config();

const app = express();
// Deja que páginas de otros orígenes (otros puertos) llamen a este servidor desde el navegador
app.use(cors());
// Convierte el cuerpo JSON de las peticiones en un objeto, accesible en req.body
app.use(express.json());
// Sirve la página de la wallet (public/index.html). La ruta se calcula desde este fichero, no desde el cwd
app.use(express.static(path.join(path.dirname(fileURLToPath(import.meta.url)), "../public")));

const port = process.env.PORT || 3003;
// Direcciones de los otros dos servicios
const issuerUrl = process.env.ISSUER_URL || "http://localhost:3001";
const verifierUrl = process.env.VERIFIER_URL || "http://localhost:3002";

/*
 * Estado de la wallet en memoria (una sola credencial, la del estudiante que usa la wallet).
 * Al reiniciar se pierde y hay que volver a pedirla al issuer.
 */
let credential = null; // { sdJwt, jwt, disclosures: [{ disclosure, claim, value }] }
let lastPresentation = null; // último VP enviado, para la demo de replay

// Decodifica el payload de un JWT para poder enseñarlo.
// Un JWT son tres trozos separados por puntos (cabecera.contenido.firma); el contenido es JSON en base64url.
// Lo usan GET y POST /credentials para devolver la credencial legible
function decodeJwt(jwt) {
    return JSON.parse(Buffer.from(jwt.split(".")[1], "base64url").toString("utf8"));
}

/*
 * Separa un SD-JWT (formato en el que el issuer entrega la credencial) en sus partes:
 *   <JWT de la credencial>~<disclosure 1>~<disclosure 2>~...~
 * Devuelve { sdJwt, jwt, disclosures }; cada disclosure se decodifica (JSON [salt, nombre, valor])
 * para saber qué dato contiene. Lo usa POST /credentials al recibir la credencial.
 */
function parseSdJwt(sdJwt) {
    const [jwt, ...partes] = sdJwt.split("~");
    const disclosures = partes.filter(Boolean).map((disclosure) => {
        const [, claim, value] = JSON.parse(Buffer.from(disclosure, "base64url").toString("utf8"));
        return { disclosure, claim, value };
    });
    return { sdJwt, jwt, disclosures };
}

// Lo que devuelven GET y POST /credentials: el SD-JWT, el contenido del JWT decodificado
// y los datos de las disclosures (la página los usa para pintar la tarjeta y los checkboxes)
function vistaCredencial() {
    return {
        sdJwt: credential.sdJwt,
        payload: decodeJwt(credential.jwt),
        disclosures: credential.disclosures,
    };
}

// Pide un challenge nuevo al verifier (POST /challenges del verifier).
// Lo usa POST /presentations antes de firmar cada presentación nueva
async function requestChallenge() {
    const res = await fetch(`${verifierUrl}/challenges`, { method: "POST" });
    if (!res.ok) throw new Error(`El verifier respondió ${res.status} al pedir challenge`);

    const { challenge } = await res.json();
    return challenge;
}

// Envía un VP al verifier (POST /presentations del verifier) y devuelve su respuesta tal cual:
// { accepted: true, student } o { accepted: false, reason }. Lo usa POST /presentations
async function sendPresentation(presentation) {
    const res = await fetch(`${verifierUrl}/presentations`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ presentation }),
    });
    return res.json();
}

// GET /health: responde que la wallet está funcionando, con su DID y si ya tiene credencial
app.get("/health", (req, res) => {
    res.json({
        status: "ok",
        service: "wallet",
        did: holderDid,
        hasCredential: credential !== null,
    });
});

// GET /did: devuelve el DID de la wallet
app.get("/did", (req, res) => {
    res.json({ did: holderDid });
});

/*
 * POST /credentials: pide la credencial al issuer haciendo login en el Racó (simulado). Paso 1 de la demo.
 * Recibe: { nia, password }. Reenvía esos datos al issuer junto con el DID de la wallet,
 * guarda la credencial que devuelve y la responde en JWT y decodificada (para enseñar el JWT).
 */
app.post("/credentials", async (req, res) => {
    const { nia, password } = req.body;

    if (!nia || !password) {
        return res.status(400).json({ error: "nia y password son obligatorios" });
    }

    try {
        // Llama a POST /credentials del issuer (issuer/src/index.js)
        const issuerRes = await fetch(`${issuerUrl}/credentials`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ nia, password, holderDid }),
        });
        const body = await issuerRes.json();

        // Si el issuer da error (por ejemplo, login incorrecto), se devuelve el mismo error
        if (!issuerRes.ok) {
            return res.status(issuerRes.status).json(body);
        }

        credential = parseSdJwt(body.sdJwt);
        // Se olvida el VP anterior para que el replay no reenvíe uno con la credencial vieja
        lastPresentation = null;

        return res.status(201).json(vistaCredencial());
    } catch (err) {
        // 502: el fallo es del otro servicio (el issuer no responde)
        console.error("Error pidiendo la credencial:", err);
        return res.status(502).json({ error: "No se pudo contactar con el issuer" });
    }
});

// GET /credentials: enseña la credencial guardada (SD-JWT, contenido decodificado y disclosures)
app.get("/credentials", (req, res) => {
    if (!credential) {
        return res.status(404).json({ error: "La wallet no tiene ninguna credencial" });
    }

    res.json(vistaCredencial());
});

/*
 * POST /presentations: presenta la credencial al verifier. Modos para la demo:
 *  - normal: challenge nuevo + VP firmado con la credencial original (paso 2: acceso concedido)
 *  - manipulada: challenge nuevo + VP firmado, pero con la credencial modificada (paso 3: falla la firma del issuer)
 *  - replay: reenvía el último VP tal cual (con su challenge ya usado) (paso 4: falla el challenge)
 *  - divulgacion_falsa: challenge nuevo + VP firmado, pero con el curso cambiado a 5 en su disclosure
 *    (falla porque el hash de esa disclosure no está entre los que firmó el issuer)
 * Recibe: { mode, revelar }. revelar es la lista de datos que se enseñan al verifier, p. ej. ["name", "degree"]
 * (divulgación selectiva); si no se envía, se enseñan todos. Devuelve el VP enviado y la respuesta del verifier.
 */
app.post("/presentations", async (req, res) => {
    const mode = req.body?.mode || "normal";
    const revelar = req.body?.revelar;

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
        } else if (mode === "normal" || mode === "manipulada" || mode === "divulgacion_falsa") {
            // Cada presentación necesita un challenge nuevo: el verifier solo acepta cada uno una vez
            const challenge = await requestChallenge();
            // En modo manipulada se cambia un dato de la credencial sin volver a firmarla
            const vcJwt = mode === "manipulada" ? tamperCredential(credential.jwt) : credential.jwt;

            // Divulgación selectiva: solo las disclosures de los datos elegidos
            let elegidas = credential.disclosures.filter((d) => !Array.isArray(revelar) || revelar.includes(d.claim));
            if (mode === "divulgacion_falsa") {
                // Se envía siempre el curso, pero con el valor cambiado a 5
                elegidas = credential.disclosures.filter((d) => d.claim === "course" || elegidas.includes(d));
            }
            const disclosures = elegidas.map((d) =>
                mode === "divulgacion_falsa" && d.claim === "course" ? falsificarDisclosure(d.disclosure, 5) : d.disclosure
            );

            // Mete la credencial, los datos elegidos y el challenge en una presentación firmada con la clave de la wallet
            presentation = await createPresentation(agent, holderDid, vcJwt, challenge, disclosures);
            // Se guarda para poder reenviarla después en modo replay
            lastPresentation = presentation;
        } else {
            return res.status(400).json({ error: "mode debe ser normal, manipulada, replay o divulgacion_falsa" });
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

// Arranca el servidor y se queda escuchando peticiones en el puerto indicado
app.listen(port, () => {
    console.log(`Wallet escuchando en http://localhost:${port}`);
});
