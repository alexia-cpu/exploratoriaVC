# exploratoriaVC

Práctica 4 (exploratoria) de Aplicaciones Distribuidas, FIB-UPC, curso 2026-27.
Gabriel Calvo Catalán y Alèxia Perera Núñez.

Tema: **Verifiable Credentials (VC)**, el estándar del W3C para credenciales digitales firmadas que se pueden comprobar sin preguntar al emisor.

## Qué hace

Simula el carnet de estudiante digital de la FIB y su uso para entrar al laboratorio. Hay tres servicios independientes que se comunican por HTTP, uno para cada rol del modelo W3C:

| Servicio | Rol W3C | Qué simula | Puerto |
|---|---|---|---|
| `issuer` | Emisor | El Racó de la FIB: emite la credencial de estudiante firmada y puede revocarla | 3001 |
| `verifier` | Verificador | El control de acceso al laboratorio: comprueba la credencial y concede o deniega la entrada | 3002 |
| `wallet` | Titular (holder) | La wallet del estudiante: guarda la credencial y la presenta firmada con su propia clave | 3003 |

## Tecnologías

- **Node.js 22** (JavaScript, módulos ESM) y **Express 5** para los servidores HTTP
- **Veramo 7** para crear y verificar credenciales y presentaciones
- **`did:key` con claves Ed25519**: identificadores descentralizados de cada servicio
- **VC y VP en formato JWT** (firma EdDSA), modelo de datos VC 1.1
- **Bitstring Status List** para la revocación
- Páginas web en HTML, CSS y JavaScript, sin frameworks

## Estructura del repositorio

```
exploratoriaVC/
├── issuer/                      Emisor (Racó de la FIB), puerto 3001
│   ├── public/index.html        Panel web: credenciales emitidas, botón de revocar y bits de la lista de revocación
│   ├── src/index.js             Servidor Express y endpoints; "base de datos" de estudiantes de prueba
│   ├── src/agent.js             Agente de Veramo que firma con la clave del issuer
│   ├── src/identity.js          Guarda y recupera la identidad (DID y clave) en data/issuer-identity.json
│   ├── src/routes/credentials.js  Construye y firma la FIBStudentCredential (caduca en 1 año)
│   ├── src/routes/statusList.js   Lista de revocación (Bitstring Status List) y su credencial firmada
│   └── .env                     PORT, ISSUER_URL
│
├── verifier/                    Verificador (control de acceso al laboratorio), puerto 3002
│   ├── src/index.js             Servidor Express: emite challenges y verifica presentaciones
│   ├── src/statusList.js        Descarga la lista de revocación del issuer, la verifica y mira el bit
│   ├── src/agent.js             Agente de Veramo que solo verifica (no tiene claves)
│   └── .env                     PORT, ISSUER_URL (de ahí saca el DID de confianza con GET /did)
│
├── wallet/                      Wallet del estudiante (holder), puerto 3003
│   ├── public/index.html        Página web: login en el Racó, tarjeta de la credencial y botones de presentación
│   ├── src/index.js             Servidor Express: pide la credencial al issuer y la presenta al verifier
│   ├── src/agent.js             Agente de Veramo que firma con la clave de la wallet
│   ├── src/identity.js          Identidad de la wallet en data/wallet-identity.json
│   ├── src/routes/presentations.js  Crea la presentación (VP) firmada y la versión manipulada para la demo
│   └── .env                     PORT, ISSUER_URL, VERIFIER_URL
│
├── docker-compose.yml           Pendiente
└── README.md
```

Cada servicio tiene su propio `package.json`. La carpeta `data/` de cada servicio se crea sola al arrancar y no se sube al repositorio (contiene la clave privada).

## Endpoints

**issuer (3001)**

| Método | Ruta | Para qué |
|---|---|---|
| GET | `/` | Panel web del issuer |
| GET | `/did` | DID del issuer |
| POST | `/credentials` | Login `{nia, password, holderDid}` y emisión de la credencial (lo llama la wallet) |
| GET | `/credentials` | Credenciales emitidas con su estado de revocación (lo usa el panel) |
| POST | `/credentials/:id/revoke` | Revoca una credencial (lo usa el panel) |
| GET | `/status/1` | Lista de revocación firmada en JWT (la descarga el verifier) |

**verifier (3002)**

| Método | Ruta | Para qué |
|---|---|---|
| POST | `/challenges` | Genera un challenge (nonce) de un solo uso que caduca en 5 minutos |
| POST | `/presentations` | Verifica una presentación `{presentation}` y responde `{accepted, student}` o `{accepted: false, reason}` |

**wallet (3003)**

| Método | Ruta | Para qué |
|---|---|---|
| GET | `/` | Página web de la wallet |
| GET | `/did` | DID de la wallet |
| POST | `/credentials` | Hace login `{nia, password}` en el issuer y guarda la credencial |
| GET | `/credentials` | Credencial guardada (JWT y contenido decodificado) |
| POST | `/presentations` | Presenta la credencial al verifier: `{mode: "normal" \| "manipulada" \| "replay"}` |

Todos tienen además `GET /health` para comprobar que están vivos.

## Cómo arrancarlo

Hace falta Node.js 22. Cada servicio va en una terminal y el issuer tiene que ir el primero:

```bash
# Terminal 1: issuer
cd issuer && npm install && npm run dev

# Terminal 2: verifier (pide el DID de confianza a GET /did del issuer)
cd verifier && npm install && npm run dev

# Terminal 3: wallet
cd wallet && npm install && npm run dev
```

Después se abren en el navegador, mejor una al lado de la otra:

- **Wallet del estudiante**: http://localhost:3003
- **Panel del issuer**: http://localhost:3001

Usuarios de prueba del Racó (están en el `Map` `STUDENTS` de `issuer/src/index.js`):

| Estudiante | NIA (usuario) | Contraseña |
|---|---|---|
| Gabriel Calvo | `11111111` | `gabriel` |
| Alèxia Perera | `22222222` | `alexia` |
| Marc Puig | `12345678` | `fib` |
| Laura Soler | `87654321` | `fib` |

## Cómo funciona: el flujo de la aplicación

### Visión general

```mermaid
sequenceDiagram
    participant W as Wallet (3003)
    participant I as Issuer / Racó (3001)
    participant V as Verifier / Laboratorio (3002)

    W->>I: POST /credentials {nia, password, holderDid}
    I-->>W: VC firmada por el issuer (JWT)
    W->>V: POST /challenges
    V-->>W: challenge (nonce de un solo uso)
    Note over W: Mete la VC y el challenge en una VP<br/>y la firma con su clave
    W->>V: POST /presentations {VP}
    V->>I: GET /status/1
    I-->>V: Lista de revocación firmada
    V-->>W: Acceso concedido o denegado (con motivo)
```

### Paso a paso navegando por las páginas

**1. Pedir la credencial** (página de la wallet)

El estudiante entra en http://localhost:3003 e inicia sesión con su NIA y su contraseña del Racó. La wallet envía esos datos al issuer junto con su propio DID. El issuer comprueba el login y firma con su clave una `FIBStudentCredential` con los datos del estudiante (nombre, NIA, grado, especialidad y curso). Como titular pone el DID de la wallet, y en `credentialStatus` añade una posición en la lista de revocación.

La wallet guarda la credencial y la enseña como una tarjeta de estudiante. Debajo se puede desplegar el **JWT**, con la cabecera, el contenido y la firma en colores distintos, y también el contenido decodificado.

En el panel del issuer (http://localhost:3001), la credencial nueva aparece sola en la tabla, resaltada, y su casilla en la cuadrícula de la lista de revocación se pone en verde (bit 0).

**2. Entrar al laboratorio** (botón "Presentar credencial")

1. La wallet pide al verifier un **challenge** nuevo: un número aleatorio que solo vale una vez y caduca en 5 minutos.
2. Mete la credencial y el challenge en una **Verifiable Presentation (VP)** y la firma con la clave de la wallet. Así demuestra que quien la presenta es su titular.
3. El verifier hace estas comprobaciones, en orden:
   - el challenge existe, no ha caducado y no se ha usado antes (lo marca como usado)
   - la firma de la VP es válida
   - la firma de la VC es válida (nadie ha tocado la credencial)
   - el emisor es el Racó (el DID que da `GET /did` del issuer)
   - el tipo es `FIBStudentCredential`
   - el titular de la credencial es quien firma la VP
   - la credencial no ha caducado (`expirationDate`, un año desde que se emite)
   - la credencial no está revocada: descarga la lista del issuer, comprueba su firma y mira el bit de esa credencial

Si todo cuadra, la wallet muestra **Acceso concedido** en verde.

**3. Credencial manipulada** (botón "Presentar credencial manipulada")

La wallet cambia el curso de la credencial a 5 sin volver a firmarla (no puede, no tiene la clave del issuer). La VP está bien firmada por la wallet, pero la firma del issuer ya no cuadra con el contenido. Resultado: **Acceso denegado**, `firma_credencial_invalida`.

**4. Ataque de replay** (botón "Reenviar presentación anterior")

La wallet reenvía tal cual la última VP, como haría alguien que la hubiera interceptado. Las firmas son correctas, pero el challenge ya se usó. Resultado: **Acceso denegado**, `challenge_ya_usado`.

**5. Revocación** (panel del issuer + wallet)

En el panel del issuer se pulsa **Revocar** en la fila de la credencial y luego **¿Confirmar?**. El issuer pone a 1 el bit de esa credencial: la casilla pasa a roja y la fila a "Revocada". La credencial que tiene la wallet no cambia en absoluto, pero al volver a pulsar "Presentar credencial" el verifier descarga la lista actualizada y ve el bit a 1. Resultado: **Acceso denegado**, `credencial_revocada`.

### Motivos de rechazo del verifier

| Código | Significado |
|---|---|
| `challenge_ausente` / `challenge_desconocido` / `challenge_caducado` / `challenge_ya_usado` | Problemas con el challenge |
| `firma_o_presentacion_invalida` | La firma de la VP no es válida |
| `sin_credencial` | La VP no lleva ninguna credencial |
| `firma_credencial_invalida` | La credencial ha sido modificada |
| `issuer_no_confiable` | No la ha emitido el Racó |
| `tipo_credencial_invalido` | No es una `FIBStudentCredential` |
| `holder_no_coincide` | Quien presenta no es el titular |
| `credencial_caducada` | La credencial ha caducado |
| `sin_estado_revocacion` / `lista_estado_no_disponible` / `lista_estado_firma_invalida` / `lista_estado_invalida` | Problemas con la lista de revocación |
| `credencial_revocada` | La credencial está revocada |

## Limitaciones y pendiente

- El verifier se fía del DID que le devuelve `GET /did` del issuer, por HTTP y sin más comprobaciones. En un sistema real ese DID vendría de una configuración fija o de un registro de emisores de confianza.
- Todo el estado está en memoria: al reiniciar el issuer se pierden las credenciales emitidas y las revocaciones, y al reiniciar la wallet hay que volver a pedir la credencial. Las claves sí se guardan en `data/`.
- El login del Racó es simulado y el panel del issuer no tiene autenticación.
- Las posiciones de la lista de revocación son secuenciales; la especificación recomienda aleatorias por privacidad.
- Veramo no soporta Bitstring Status List, así que la revocación se comprueba a mano en `verifier/src/statusList.js`.
- Se usa el modelo de datos VC 1.1 en vez del 2.0.
- Pendiente: `docker-compose.yml`.
