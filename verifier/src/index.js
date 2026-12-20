/*
 * verifier/src/index.js: servidor del VERIFIER, que hace de control de acceso al laboratorio.
 *
 * Es uno de los tres servicios de la práctica:
 *   - issuer   (puerto 3001): emite las credenciales de estudiante y publica la lista de revocación
 *   - wallet   (puerto 3003): guarda la credencial del estudiante y la presenta al verifier
 *   - verifier (este, puerto 3002): comprueba la credencial y concede o deniega el acceso
 *
 * Flujo: la wallet pide un challenge (POST /challenges), firma una presentación que lo incluye
 * y la envía (POST /presentations). El verifier hace todas las comprobaciones y responde
 * { accepted: true, student, ocultos } (solo los datos enseñados y cuántos se han ocultado) o { accepted: false, reason }.
 *
 * Endpoints que ofrece y quién los usa:
 *   GET  /health         → comprobar que el servicio está vivo (a mano, con curl)
 *   POST /challenges     → crea un challenge de un solo uso (lo llama la wallet antes de presentar)
 *   POST /presentations  → verifica una presentación y decide si da acceso (lo llama la wallet)
 */

// randomBytes genera los challenges aleatorios.
import { randomBytes } from "node:crypto";
import express from "express";
import cors from "cors";
import dotenv from "dotenv";
// Agente de Veramo (la librería de credenciales) preparado solo para verificar firmas (ver ./agent.js)
import { agent } from "./agent.js";
// Comprobación de la lista de revocación del issuer (ver ./statusList.js)
import { comprobarRevocacion } from "./statusList.js";
// Comprobación de los datos enseñados con divulgación selectiva (ver ./selectiveDisclosure.js)
import { comprobarDisclosures } from "./selectiveDisclosure.js";

// Carga las variables del fichero .env (PORT, ISSUER_URL) en process.env
dotenv.config();
const app = express();
// Permite peticiones desde otros orígenes.
app.use(cors());
// Permite leer cuerpos JSON de las peticiones.
app.use(express.json());

const port = process.env.PORT || 3002;
// URL del issuer (el Racó): de aquí se saca el DID de confianza
const issuerUrl = process.env.ISSUER_URL || "http://localhost:3001";

// DID del único issuer en el que confía el verifier: solo acepta credenciales firmadas por él.
// Empieza vacío y se rellena pidiéndolo a GET /did del issuer (ver obtenerIssuerDeConfianza)
let trustedIssuerDid = null;

/*
 * obtenerIssuerDeConfianza(): devuelve el DID del issuer de confianza.
 * La primera vez lo pide a GET /did del issuer y lo guarda; las siguientes devuelve el guardado.
 * Se llama al arrancar y en cada POST /presentations: así, si el issuer aún no estaba
 * levantado cuando arrancó el verifier, se vuelve a intentar al llegar la primera presentación.
 * Devuelve null si el issuer no responde.
 */
async function obtenerIssuerDeConfianza() {
    if (trustedIssuerDid) return trustedIssuerDid;

    try {
        const respuesta = await fetch(`${issuerUrl}/did`);
        if (!respuesta.ok) throw new Error(`HTTP ${respuesta.status}`);
        const { did } = await respuesta.json();
        trustedIssuerDid = did;
        console.log(`Issuer de confianza: ${did}`);
    } catch (err) {
        console.warn(`AVISO: no se ha podido obtener el DID del issuer en ${issuerUrl}/did (${err.message})`);
    }
    return trustedIssuerDid;
}

/*
 * Guarda temporalmente los challenges en memoria.
 * Al reiniciar el servidor, se borran;
 * Clave: el challenge. Valor: { expiresAt (cuándo caduca), used (si ya se ha usado) }.
 * Lo rellena POST /challenges y lo consulta POST /presentations.
 */
const challenges = new Map();

/*
 * extractNonceFromJwt(jwt): saca el challenge (en el JWT se llama "nonce") de la presentación.
 * Lo usa POST /presentations para comprobar el challenge ANTES de verificar firmas.
 * Un JWT son tres trozos separados por puntos: cabecera.contenido.firma; el contenido es JSON en base64url.
 * Aquí solo se lee, la firma se comprueba más tarde con Veramo.
 */
function extractNonceFromJwt(jwt) {
    const parts = jwt.split(".");
    if (parts.length !== 3) return null;

    const payload = JSON.parse(Buffer.from(parts[1], "base64url").toString("utf8"));
    return payload.nonce ?? null;
}

// Endpoint para comprobar que el verifier está funcionando.
app.get("/health", (req, res) => {
    res.json({
        status: "ok",
        service: "verifier",
        trustedIssuerDid: trustedIssuerDid || null,
    });
});

/*
 * POST /challenges: crea un challenge aleatorio para que la wallet lo incluya al firmar una presentación.
 * Lo llama la wallet (wallet/src/index.js) justo antes de crear cada presentación.
 * Sirve para que una presentación antigua no se pueda reenviar (ataque de replay, paso 4 de la demo):
 * cada challenge solo vale una vez y durante 5 minutos.
 */
app.post("/challenges", (req, res) => {
    // 32 bytes aleatorios en hexadecimal: imposible de adivinar
    const challenge = randomBytes(32).toString("hex");
    // Caduca en cinco minutos.
    const expiresAt = Date.now() + 5 * 60 * 1000;

    // Guarda el challenge para poder comprobarlo después.
    challenges.set(challenge, { expiresAt, used: false });
    // Devuelve el challenge a la wallet.
    res.json({ challenge, expiresAt });
});

/*
 * POST /presentations: recibe la presentación de la wallet y decide si da acceso al laboratorio.
 * Lo llama la wallet (wallet/src/index.js, en su propio POST /presentations).
 *
 * Recibe: { presentation: "<presentación en formato JWT>" }
 * La presentación (VP) es un JWT firmado por la wallet que lleva dentro la credencial (VC) firmada por el issuer
 * y las disclosures de los datos que el estudiante ha decidido enseñar (divulgación selectiva).
 *
 * Comprobaciones, en orden (la primera que falla deniega el acceso con su motivo):
 *   1. Challenge: existe, no ha caducado y no se ha usado antes
 *   2. Firma de la presentación (la hizo la wallet)
 *   3. Firma de la credencial (la hizo el issuer; falla si alguien la ha manipulado, paso 3 de la demo)
 *   4. El issuer es el de confianza
 *   5. Es una credencial de estudiante de la FIB
 *   6. La credencial es de quien la presenta
 *   7. No ha caducado
 *   8. No está revocada (paso 5 de la demo)
 *   9. Los datos enseñados (disclosures) los firmó el issuer
 */
app.post("/presentations", async (req, res) => {
    const { presentation } = req.body;

    if (!presentation || typeof presentation !== "string") {
        return res.status(400).json({
            accepted: false,
            reason: "presentacion_requerida",
        });
    }

    // 1. Comprobaciones del challenge
    let challenge;
    try {
        challenge = extractNonceFromJwt(presentation);
    } catch {
        return res.status(400).json({
            accepted: false,
            reason: "jwt_malformado",
        });
    }

    if (!challenge) {
        return res.status(401).json({
            accepted: false,
            reason: "challenge_ausente",
        });
    }

    // Tiene que ser un challenge que haya dado este verifier con POST /challenges
    const stored = challenges.get(challenge);
    if (!stored) {
        return res.status(401).json({
            accepted: false,
            reason: "challenge_desconocido",
        });
    }

    if (Date.now() > stored.expiresAt) {
        challenges.delete(challenge);
        return res.status(401).json({
            accepted: false,
            reason: "challenge_caducado",
        });
    }

    // Si ya se usó, es una presentación reenviada (replay)
    if (stored.used) {
        return res.status(401).json({
            accepted: false,
            reason: "challenge_ya_usado",
        });
    }

    // Marca el challenge como consumido antes de verificar para evitar reenvíos
    stored.used = true;

    // DID del issuer de confianza (si aún no se tenía, se pide ahora al issuer)
    const trustedIssuerDid = await obtenerIssuerDeConfianza();

    try {
        // 2. Firma de la presentación: Veramo comprueba que la firmó la clave del holder (la wallet)
        //    y que el challenge firmado es el esperado.
        //    Veramo no sabe comprobar Bitstring Status List: la revocación se mira a mano más abajo
        const result = await agent.verifyPresentation({
            presentation,
            challenge,
            policies: { credentialStatus: false },
        });

        if (!result.verified || !result.verifiablePresentation) {
            return res.status(401).json({
                accepted: false,
                reason: "firma_o_presentacion_invalida",
                detail: result.error?.message,
            });
        }

        // Veramo devuelve el resultado de did-jwt-vc: el VP normalizado va un nivel más dentro
        const vp = result.verifiablePresentation.verifiablePresentation;
        // La credencial de estudiante que va dentro de la presentación
        const vc = vp?.verifiableCredential?.[0];

        if (!vc) {
            return res.status(401).json({
                accepted: false,
                reason: "sin_credencial",
            });
        }

        // 3. verifyPresentation solo comprueba la firma del VP: la firma del issuer en la VC hay que verificarla aparte.
        //    La caducidad se desactiva aquí para comprobarla a mano en el paso 7, con su propio motivo
        //    (si no, Veramo la rechazaría con un error genérico y saldría como firma_credencial_invalida)
        const vcResult = await agent.verifyCredential({
            credential: vc.proof?.jwt ?? vc,
            policies: { credentialStatus: false, expirationDate: false },
        });
        if (!vcResult.verified) {
            return res.status(401).json({
                accepted: false,
                reason: "firma_credencial_invalida",
                detail: vcResult.error?.message,
            });
        }

        // 4. Una firma correcta no basta: tiene que ser del issuer de confianza (cualquiera puede crear un DID y firmar)
        const vcIssuer = typeof vc.issuer === "string" ? vc.issuer : vc.issuer?.id;
        if (!trustedIssuerDid || vcIssuer !== trustedIssuerDid) {
            return res.status(401).json({
                accepted: false,
                reason: "issuer_no_confiable",
            });
        }

        // 5. Tiene que ser una credencial de estudiante de la FIB
        const types = Array.isArray(vc.type) ? vc.type : [vc.type];
        if (!types.includes("FIBStudentCredential")) {
            return res.status(401).json({
                accepted: false,
                reason: "tipo_credencial_invalido",
            });
        }

        // 6. El titular de la credencial tiene que ser quien firmó la presentación
        //    (así no sirve presentar la credencial robada de otro)
        if (vc.credentialSubject?.id !== vp.holder) {
            return res.status(401).json({
                accepted: false,
                reason: "holder_no_coincide",
            });
        }

        // 7. Caducidad: la fecha de expirationDate (el "exp" del JWT, firmado por el issuer) no puede haber pasado
        if (vc.expirationDate && new Date(vc.expirationDate).getTime() < Date.now()) {
            return res.status(401).json({
                accepted: false,
                reason: "credencial_caducada",
                detail: `Caducó el ${vc.expirationDate}`,
            });
        }

        // 8. Descarga la status list del issuer y mira el bit de esta credencial (ver ./statusList.js)
        const motivoRevocacion = await comprobarRevocacion(agent, vc, trustedIssuerDid);
        if (motivoRevocacion) {
            return res.status(401).json({
                accepted: false,
                reason: motivoRevocacion,
            });
        }

        // 9. Divulgación selectiva: cada dato enseñado tiene que corresponder a un hash firmado por el issuer
        //    (ver ./selectiveDisclosure.js). Los datos que la wallet no ha enseñado, el verifier no los ve
        const { datos, motivo } = comprobarDisclosures(vc, vp.disclosures);
        if (motivo) {
            return res.status(401).json({
                accepted: false,
                reason: motivo,
            });
        }

        // Todo correcto: acceso concedido, con el DID del titular y solo los datos que ha enseñado
        return res.json({
            accepted: true,
            student: { id: vc.credentialSubject.id, ...datos },
            // Cuántos datos de la credencial se han quedado sin enseñar
            ocultos: vc.credentialSubject._sd.length - Object.keys(datos).length,
        });
    } catch (err) {
        console.error("Error verificando presentación:", err);
        return res.status(401).json({
            accepted: false,
            reason: "error_verificacion",
            detail: err.message,
        });
    }
});

// Inicia el servidor del verifier.
app.listen(port, () => {
    console.log(`Verifier escuchando en http://localhost:${port}`);
    // Pide ya el DID del issuer para tenerlo listo (si falla, se reintenta con la primera presentación)
    obtenerIssuerDeConfianza();
});
