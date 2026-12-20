/*
 * issuer/src/index.js: servidor del ISSUER (el emisor), que hace de Racó de la FIB.
 *
 * Es uno de los tres servicios de la práctica:
 *   - issuer   (este, puerto 3001): emite las credenciales de estudiante y publica la lista de revocación
 *   - wallet   (puerto 3003): guarda la credencial del estudiante y la presenta al verifier
 *   - verifier (puerto 3002): control de acceso al laboratorio, comprueba la credencial
 *
 * Panel web del issuer (lista de credenciales y botón de revocar): http://localhost:3001 (public/index.html).
 *
 * Endpoints que ofrece y quién los usa:
 *   GET  /health                  → comprobar que el servicio está vivo (a mano, con curl)
 *   GET  /did                     → devuelve el DID (identificador público) del issuer
 *   POST /credentials             → login del estudiante y emisión de su credencial (lo llama la wallet)
 *   GET  /credentials             → lista de credenciales emitidas (para el panel de revocación)
 *   POST /credentials/:id/revoke  → revoca una credencial (para el panel de revocación)
 *   GET  /status/1                → lista de revocación firmada (la descarga el verifier)
 */
import path from "node:path";
import { fileURLToPath } from "node:url";
import express from "express";
import cors from "cors";
import dotenv from "dotenv";
// agent: agente de Veramo (la librería de credenciales), sabe firmar con la clave del issuer.
// issuerDid: el DID del issuer, del tipo "did:key:z6Mk...". Las dos cosas se preparan en ./agent.js
import { agent, issuerDid } from "./agent.js";
// Monta y firma la credencial de estudiante (ver ./routes/credentials.js)
import { createCredential } from "./routes/credentials.js";
// Funciones de la lista de revocación (ver ./routes/statusList.js)
import { createStatusEntry, createStatusListCredential, isRevoked, revoke } from "./routes/statusList.js";

// Carga las variables del fichero .env (PORT, ISSUER_URL) en process.env
dotenv.config();

const app = express();
// Deja que páginas de otros orígenes (otros puertos) llamen a este servidor desde el navegador
app.use(cors());
// Convierte el cuerpo JSON de las peticiones en un objeto, accesible en req.body
app.use(express.json());
// Sirve el panel del issuer (public/index.html). La ruta se calcula desde este fichero, no desde el cwd
app.use(express.static(path.join(path.dirname(fileURLToPath(import.meta.url)), "../public")));

const port = process.env.PORT || 3001;
// URL pública del issuer: va dentro de las credenciales para que el verifier sepa dónde descargar la lista
const issuerUrl = process.env.ISSUER_URL || `http://localhost:${port}`;

// Base de datos simulada del Racó (login de mentira para la demo).
// Clave: NIA del estudiante. Valor: contraseña y los datos que acabarán dentro de la credencial.
const STUDENTS = new Map([
    [
        "12345678",
        {
            password: "fib",
            nia: "12345678",
            name: "Marc Puig",
            degree: "Grau en Enginyeria Informàtica",
            speciality: "Sistemes d'Informació",
            course: 4,
        },
    ],
    [
        "87654321",
        {
            password: "fib",
            nia: "87654321",
            name: "Laura Soler",
            degree: "Grau en Enginyeria Informàtica",
            speciality: "Computació",
            course: 3,
        },
    ],
    // Los dos miembros del grupo, para hacer la demo con nuestros nombres
    [
        "11111111",
        {
            password: "gabriel",
            nia: "11111111",
            name: "Gabriel Calvo",
            degree: "Grau en Enginyeria Informàtica",
            speciality: "Tecnologies de la Informació",
            course: 4,
        },
    ],
    [
        "22222222",
        {
            password: "alexia",
            nia: "22222222",
            name: "Alèxia Perera",
            degree: "Grau en Enginyeria Informàtica",
            speciality: "Tecnologies de la Informació",
            course: 4,
        },
    ],
]);

/*
 * Registro en memoria de las credenciales emitidas (se pierde al reiniciar el issuer).
 * La posición en el array es también su posición en la lista de revocación:
 * la primera credencial emitida es la 0, la segunda la 1, etc.
 * Lo rellena POST /credentials y lo leen GET /credentials y POST /credentials/:id/revoke.
 */
const issuedCredentials = [];

// GET /health: responde que el issuer está funcionando y con qué DID
app.get("/health", (req, res) => {
    res.json({
        status: "ok",
        service: "issuer",
        did: issuerDid,
    });
});

// GET /did: devuelve el DID del issuer. Sirve para configurar el verifier, que solo acepta
// credenciales firmadas por este DID (el verifier lo pide aquí al arrancar)
app.get("/did", (req, res) => {
    res.json({ did: issuerDid });
});

/*
 * POST /credentials: emite una credencial de estudiante.
 * Lo llama la wallet (wallet/src/index.js, en su propio POST /credentials) cuando el estudiante hace login.
 *
 * Recibe: { nia, password, holderDid }
 *   - nia y password: el login simulado del Racó
 *   - holderDid: el DID de la wallet; la credencial queda a su nombre y solo esa wallet podrá presentarla
 * Devuelve: la credencial firmada (en objeto) y en formato SD-JWT (JWT + disclosures, lo que guarda la wallet)
 */
app.post("/credentials", async (req, res) => {
    const { nia, password, holderDid } = req.body;

    // Faltan datos: error 400 (petición mal hecha)
    if (!nia || !password || !holderDid) {
        return res.status(400).json({
            error: "nia, password y holderDid son obligatorios",
        });
    }

    // Comprueba el login contra la base de datos simulada: error 401 si no coincide
    const student = STUDENTS.get(String(nia));
    if (!student || student.password !== password) {
        return res.status(401).json({
            error: "Credenciales del Racó incorrectas",
        });
    }

    try {
        // Cada credencial nueva ocupa la siguiente posición libre de la status list
        const index = issuedCredentials.length;
        // createStatusEntry prepara el trozo "credentialStatus" que dice dónde está la lista y en qué posición mirar;
        // createCredential lo mete en la credencial junto con los datos del estudiante y la firma con la clave del issuer
        // Los datos del estudiante quedan en disclosures aparte (divulgación selectiva, ver ./routes/selectiveDisclosure.js)
        const { vc, disclosures } = await createCredential(agent, issuerDid, holderDid, student, createStatusEntry(issuerUrl, index));

        // Apunta la credencial para poder revocarla después desde el panel
        issuedCredentials.push({
            id: index,
            nia: student.nia,
            name: student.name,
            holderDid,
            issuedAt: vc.issuanceDate,
        });

        // 201 = creado. Se envía en formato SD-JWT: el JWT firmado y detrás cada disclosure, separados por "~"
        //   <JWT de la credencial>~<disclosure 1>~<disclosure 2>~...~
        return res.status(201).json({
            credential: vc,
            sdJwt: `${vc.proof.jwt}~${disclosures.join("~")}~`,
        });
    } catch (err) {
        console.error("Error emitiendo credencial:", err);
        return res.status(500).json({
            error: "No se pudo firmar la credencial",
        });
    }
});

/*
 * GET /credentials: lista de credenciales emitidas, cada una con revoked: true/false.
 * La usa el panel de revocación del issuer (public/index.html).
 * isRevoked mira el bit de esa credencial en la lista de revocación.
 */
app.get("/credentials", (req, res) => {
    res.json(issuedCredentials.map((c) => ({ ...c, revoked: isRevoked(c.id) })));
});

/*
 * POST /credentials/:id/revoke: revoca la credencial número :id (paso 5 de la demo).
 * Lo usa el panel de revocación (public/index.html). No pide contraseña: es una limitación de la práctica.
 * Solo pone a 1 su bit en la lista; la credencial que tiene la wallet no cambia, pero
 * la próxima vez que el verifier descargue la lista (GET /status/1) verá que está revocada.
 */
app.post("/credentials/:id/revoke", (req, res) => {
    const credential = issuedCredentials[Number(req.params.id)];
    if (!credential) {
        return res.status(404).json({ error: "No existe ninguna credencial con ese id" });
    }

    revoke(credential.id);
    console.log(`Credencial ${credential.id} (${credential.name}) revocada`);
    res.json({ ...credential, revoked: true });
});

/*
 * GET /status/1: publica la lista de revocación (Bitstring Status List).
 * La descarga el verifier (verifier/src/statusList.js) cada vez que alguien presenta una credencial:
 * la URL la saca del campo statusListCredential que va dentro de la propia credencial.
 * La lista va firmada por el issuer para que el verifier pueda comprobar que nadie la ha cambiado.
 * Se vuelve a firmar en cada petición para que siempre incluya las últimas revocaciones.
 */
app.get("/status/1", async (req, res) => {
    try {
        const statusList = await createStatusListCredential(agent, issuerDid, issuerUrl);
        // Se envía solo el JWT (texto), que es lo que el verifier sabe verificar
        res.type("application/jwt").send(statusList.proof.jwt);
    } catch (err) {
        console.error("Error firmando la status list:", err);
        res.status(500).json({ error: "No se pudo firmar la status list" });
    }
});

// Arranca el servidor y se queda escuchando peticiones en el puerto indicado
app.listen(port, () => {
    console.log(`Issuer escuchando en http://localhost:${port}`);
});
