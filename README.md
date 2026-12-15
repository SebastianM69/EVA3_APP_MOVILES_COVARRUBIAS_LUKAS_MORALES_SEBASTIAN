# To-Do móvil — Evaluación sumativa U3

**Asignatura:** Desarrollo de Aplicaciones Móviles  
**Integrantes:** Lukas Covarrubias y Sebastian Morales  
**Repositorio EVA3:** [EVA3_APP_MOVILES_COVARRUBIAS_LUKAS_MORALES_SEBASTIAN](https://github.com/SebastianM69/EVA3_APP_MOVILES_COVARRUBIAS_LUKAS_MORALES_SEBASTIAN)  
**Base U2, solo referencia:** [EVA2_APLICACIONES_MOVILES_LUKAS_COVARRUBIAS_SEBASTIAN_MORALES](https://github.com/SebastianM69/EVA2_APLICACIONES_MOVILES_LUKAS_COVARRUBIAS_SEBASTIAN_MORALES)  
**Rama de entrega:** [`main`](https://github.com/SebastianM69/EVA3_APP_MOVILES_COVARRUBIAS_LUKAS_MORALES_SEBASTIAN/tree/main) · **Historial de validación focal:** [`u3-evaluacion`](https://github.com/SebastianM69/EVA3_APP_MOVILES_COVARRUBIAS_LUKAS_MORALES_SEBASTIAN/tree/u3-evaluacion)  
**Estado:** validación parcial. Ver resultados comprobados y límites; no se afirma una nota ni una matriz CI verde.

> El informe puntuable aparece primero. La guía técnica posterior no forma parte del límite de seis páginas del informe si se exporta por separado.

## Índice

1. [Informe U3](#informe-u3)
2. [Guía técnica completa](#guía-técnica-completa)
3. [Decisiones de diseño U3 y justificación](#decisiones-de-diseño-u3-y-justificación)
4. [Verificación y evidencia](#verificación-y-evidencia)
5. [Fuentes oficiales](#fuentes-oficiales)

# Informe U3

## Objetivo y alcance

Ampliar la aplicación To-Do de U2 con autenticación remota, sincronización remota y en tiempo real, importación controlada desde una API pública, cifrado local y pruebas automatizadas multiplataforma. Se conserva React Native + Expo según la decisión aprobada; no se migra a Ionic/Capacitor. La entrega será el repositorio GitHub completo con README, documentación, código, pruebas y resultados CI; no se crea ZIP/RAR.

El objetivo de trabajo es evidenciar el descriptor **Sobresaliente (90–100 %) y 100/100** de la rúbrica U3. La calificación depende del docente y no se garantiza. Los resultados se completarán solo con ejecuciones verificables.

## Trazabilidad de rúbrica

| Indicador U3                                    | Máximo | Evidencia verificada                                                                                                             | Brecha                                                                              |
| ----------------------------------------------- | -----: | -------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------- |
| Entornos complejos y varios sistemas            |     30 | Piloto Gate18 en Android API 36.1/37.0 e iOS; cámara, ubicación denegada y reconexión en Android 36.1.                           | Validación de escenarios adicionales en API 37.0 e iOS; revisión visual del equipo. |
| Depuración de problemas complejos y rendimiento |     40 | CRUD Android 36.1 aprobado tras aislar el diálogo de Gate21. Gate43 y Gate44 superaron el timeout de arranque de Gate39 con KVM. | Gate44 se bloqueó antes de instalar. No hay mediciones ni comparación de medianas.  |
| Automatización sofisticada y continua           |     30 | Quality y Rules Emulator, piloto multiplataforma y pruebas Maestro focales con JUnit y artefactos.                               | Matriz completa no aprobada; Auth iOS no llegó a Maestro en Gate41.                 |

## Arquitectura resumida

```mermaid
flowchart LR
  UI[React Native + Expo] --> Local[SQLite SQLCipher]
  Local --> Outbox[Outbox local]
  Outbox --> Firestore[Cloud Firestore]
  Firestore --> Snapshots[onSnapshot]
  Snapshots --> Local
  API[JSONPlaceholder] --> Import[Importación manual idempotente]
  Import --> Local
  Key[Clave aleatoria en SecureStore] --> Local
```

SQLite mantiene lectura y escritura offline. Una outbox reintenta cambios al reconectar. Firestore recibe solo campos de tarea autorizados; fotos, URI y coordenadas siguen en el dispositivo. Las reglas autorizan únicamente al propietario con correo verificado. La importación externa es manual y no envía datos personales.

## Decisiones principales

- Firebase Authentication email/password y Cloud Firestore; Firebase SDK `13.5.0` con AsyncStorage `2.2.0`; Firebase Auth Emulator y Firestore Emulator para pruebas.
- SQLCipher con clave aleatoria de 256 bits protegida por SecureStore; migración preserva la base legacy hasta validar la copia.
- Sincronización local-first con outbox, snapshots, tombstones y última escritura aceptada por servidor.
- JSONPlaceholder `GET /todos?_limit=10`; importación idempotente por origen e ID externo.
- Fotos y GPS permanecen locales; no se usa Firebase Storage.
- CI Maestro 2.13.0: Gate18 aprobó el piloto `login-link` en Android API 36.1/37.0 e iOS. Las pruebas focales y sus límites están en [Resultado U3](#resultado-u3).

La elección, necesidad, alternativa descartada, tradeoff, evidencia y fuente oficial de cada decisión están en [Decisiones de diseño U3 y justificación](#decisiones-de-diseño-u3-y-justificación).

## Resultado U3

**Cierre al 2026-12-14: `VALIDACIÓN PARCIAL`.** Los resultados de la tabla corresponden a los runs enlazados, no a la matriz automática de `main` ni a una calificación.

| Escenario                 | Android API 36.1                                                                                                                                                                                                                           | Android API 37.0                                                                                                                                                                            | iOS Simulator                                                                                                                                                                                            |
| ------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `login-link` (piloto)     | PASS                                                                                                                                                                                                                                       | PASS                                                                                                                                                                                        | PASS (Gate18, [run 49284751207](https://github.com/SebastianM69/EVA3_APP_MOVILES_COVARRUBIAS_LUKAS_MORALES_SEBASTIAN/actions/runs/49284751207))                                                          |
| `tasks-crud-import`       | PASS, JUnit 1/1; Firestore: 11 documentos, 10 importados y 1 eliminado. [Run 49377795297](https://github.com/SebastianM69/EVA3_APP_MOVILES_COVARRUBIAS_LUKAS_MORALES_SEBASTIAN/actions/runs/49377795297); EV-46.                           | PASS, JUnit 1/1; mismo contrato Firestore. [Gate42, run 49418627803](https://github.com/SebastianM69/EVA3_APP_MOVILES_COVARRUBIAS_LUKAS_MORALES_SEBASTIAN/actions/runs/49418627803); EV-54. | Pendiente                                                                                                                                                                                                |
| `auth`                    | PASS, 4/4 flujos: alta, verificación, solicitud de reset e inicio con clave restablecida. [Run 49379483456](https://github.com/SebastianM69/EVA3_APP_MOVILES_COVARRUBIAS_LUKAS_MORALES_SEBASTIAN/actions/runs/49379483456); EV-47.         | PASS, 4/4, [run 49409421536](https://github.com/SebastianM69/EVA3_APP_MOVILES_COVARRUBIAS_LUKAS_MORALES_SEBASTIAN/actions/runs/49409421536); EV-53.                                         | Bloqueado antes de Maestro: [`Boot iOS Simulator`, intento 2 de Gate41](https://github.com/SebastianM69/EVA3_APP_MOVILES_COVARRUBIAS_LUKAS_MORALES_SEBASTIAN/actions/runs/49409421536/job/152108327287). |
| Cámara: permiso concedido | PASS: abrió la previsualización y mostró `Tomar foto`. Imagen negra del AVD; no se tomó una foto. [Run 49381157338](https://github.com/SebastianM69/EVA3_APP_MOVILES_COVARRUBIAS_LUKAS_MORALES_SEBASTIAN/actions/runs/49381157338); EV-48. | No validado                                                                                                                                                                                 | No validado                                                                                                                                                                                              |
| Cámara: permiso denegado  | PASS: la tarea se guardó sin foto y se sincronizó. Mismo run de cámara; EV-49.                                                                                                                                                             | No validado                                                                                                                                                                                 | No validado                                                                                                                                                                                              |
| `location-denied`         | PASS, JUnit 1/1; tarea sin coordenadas. [Run 49384620895](https://github.com/SebastianM69/EVA3_APP_MOVILES_COVARRUBIAS_LUKAS_MORALES_SEBASTIAN/actions/runs/49384620895); EV-50.                                                           | Pendiente                                                                                                                                                                                   | Pendiente                                                                                                                                                                                                |
| `offline-sync`            | PASS, JUnit 1/1; error offline esperado y sync confirmado al reconectar. [Run 49407342309](https://github.com/SebastianM69/EVA3_APP_MOVILES_COVARRUBIAS_LUKAS_MORALES_SEBASTIAN/actions/runs/49407342309); EV-51/52.                       | Pendiente de validación Android 37                                                                                                                                                          | No aplica (Android-only)                                                                                                                                                                                 |
| `performance`             | BLOQUEADO: [Gate44, último intento](https://github.com/SebastianM69/EVA3_APP_MOVILES_COVARRUBIAS_LUKAS_MORALES_SEBASTIAN/actions/runs/49427687760) falló antes de la instalación. Sin mediciones.                                          | No aplica (solo API 36.1)                                                                                                                                                                   | No aplica (Android-only)                                                                                                                                                                                 |
| `location-allowed`        | Gate focal bloqueado en run `49396639719`; no aprobado.                                                                                                                                                                                    | No validado en gate focal.                                                                                                                                                                  | No aplica (Android-only)                                                                                                                                                                                 |

**Cobertura acreditada.** Android 36.1: siete escenarios funcionales con evidencia individual. Los dos casos de cámara tienen aserciones distintas y comparten un único run (`camera-permissions`, JUnit 1/1); no son siete ejecuciones independientes. Android 37.0: piloto, Auth y CRUD/import aprobados. iOS: solo el piloto histórico de Gate18 aprobado.

Los cinco runs focales posteriores al piloto en Android 36.1 usaron el mismo APK Release: origen `1a4b136a8806aa45777bc1ac4883014afaf53580`, input hash `d5ec7e95ecd4e71cab9fa50d4f561f7855d3f6cdc08626f23d72635622c403a3` y SHA-256 `4d4b8914b5e4d73ef9ad3d91ab150d0231ae8f3bba0cda17c5db2ff143085dc9`. Los flows de CRUD/Auth/cámara corresponden al commit `d11ecb7`; ubicación denegada, `3d9dc97`; offline-sync, `025c7c4`. Gate40 acredita guardado offline y sincronización al reconectar, no reapertura offline.

**Benchmark Android 36.1.** [Gate39](https://github.com/SebastianM69/EVA3_APP_MOVILES_COVARRUBIAS_LUKAS_MORALES_SEBASTIAN/actions/runs/49401460982) agotó el tiempo de arranque sin acceso a KVM. [Gate43](https://github.com/SebastianM69/EVA3_APP_MOVILES_COVARRUBIAS_LUKAS_MORALES_SEBASTIAN/actions/runs/49421418359) habilitó KVM y arrancó, pero `adb install` devolvió `Requested internal only, but not enough space`. Gate44 validó el APK nuevo, registró `84G` libres en el runner y configuró `4096M` para el AVD. Tras `sys.boot_completed=1`, `adb shell input keyevent 82` devolvió `Can't find service: input`. No se llegó a `df -h /data`, a la instalación ni a Maestro. Ningún gate obtuvo mediciones válidas; Gate44 fue el último intento diagnóstico.

**iOS.** Gate41 verificó el build pero falló al seleccionar el simulador. El selector JSON de `simctl` se publicó en `606e81d`; no acredita Auth iOS. El piloto Gate18 sí está aprobado.

EV-46 a EV-54 son capturas originales de CI en `docs/evidencias/capturas/`, con revisión visual del equipo pendiente. Los artefactos de GitHub retienen 14 días; las capturas del repositorio no dependen de esa retención.

### Historial de runs y diagnóstico del Gate21

**Gate21 — run `49334010598`, commit `f21cda5f142384dcfae62a0626e993709aeb0ef2`:** Quality PASS. Android API 36.1 y 37.0 compilaron e instalaron Release; el piloto `login-link` pasó en ambos. Ambos fallaron en `tasks-crud-import`, comando Maestro 26 (`Cambiar Maestro CRUD task a completada` no visible); JUnit registró 83.9 s y 80.5 s. Capturas y jerarquía muestran el diálogo nativo de Google Play Services “For a better experience, your device will need to use Location Accuracy”, que bloquea la pantalla del formulario. No es evidencia de un defecto SQLite/Firestore. El job iOS quedó `cancelled`; no es PASS. Artifacts: `16783610347` (Android 36.1) y `16780959955` (Android 37.0).

**Causa y alcance:** `expo-location@~58.0.24` deja `mayShowUserSettingsDialog=true` por defecto. El código de la app no se modifica; la suite resuelve solo el diálogo GMS confirmado y decide `No thanks` en flujos que no evalúan GPS y `Turn on` en el escenario Android de ubicación permitida.

**Cambios de estabilización:** cuentas Firebase sintéticas independientes por escenario; el vínculo legacy conserva dos tareas, estados y coordenadas, y comprueba aislamiento de otro usuario; verificación directa del contrato remoto Firestore; benchmark con 100 documentos del Emulator sincronizados a SQLCipher antes de relanzamientos offline; builds Android/iOS separados con manifiesto, SHA-256 y selección manual de plataforma/escenario/API/artefacto. No se ejecutó Appium ni se cambió código de negocio. Los runs listados arriba validan solo una parte de la suite Android; no acreditan todavía paridad Android 37/iOS ni el port completo.

**Verificación local de estos cambios:** ESLint, `node --check` de scripts, `bash -n` con normalización de CRLF y `npm run format:check -- --end-of-line auto` PASS. Smoke real de Auth/Firestore Emulator: fixture `100/100` documentos PASS. Windows no tiene ADB device conectado; Maestro CLI `2.13.0` emite `ulimit -n: invalid option` en esta shell y no se ejecutó UI Maestro local. En GitHub Actions, `format:check` de Gate21 fue PASS; la comprobación local sin `--end-of-line auto` refleja los CRLF del checkout Windows.

**Historial — Gate14 / piloto Maestro (run #14, `49190247099`, commit `31cdd0d`):** Quality y builds PASS; Android API36.1/37.0 fallaron tras el vínculo. El crash report confirma `Invalid accessibility role value: status` al montar `RCTText`; `src/app/index.tsx` tiene roles inválidos en `sync-status` y `task-import-status`. El launcher aparece en las capturas. iOS fue cancelado durante el build Xcode, sin E2E. Fix local: roles `text` + `accessibilityLiveRegion="polite"`. Los artifacts también contienen valores de entrada E2E en claro; se sanitizan antes de futuras subidas. No Appium; suite completa pendiente.

**Antecedente Appium (run `49164451831`, commit `c22df59`):** los APK compilaron, pero los flujos Appium fallaron y la causa no se confirmó con sus annotations genéricas. Gate18 autorizó portar la suite a Maestro; Appium queda sin ejecución durante esta migración.

**Gate15 histórico (run `49195933147`, commit `189f91073d`):** Quality PASS; Android API36.1 Release build y piloto login/vínculo/logout PASS (JUnit 1/1); Android API37 falló al resolver dependencias antes del emulador; iOS Release build PASS y WDIO falló ante el diálogo `Save Password?`. No acredita paridad de la suite. El estado vigente de CI está resumido en la tabla actual de esta sección.

**Gate 16 (run `49274104219`, baseline `708a5287a91a1e9ffea6f8d7817b4de7fa6159c0`):** Quality y Android API36.1/37.0 PASS; iOS Release build PASS. El piloto iOS completó login y entrada de contraseña; falló solo en `hideKeyboard`. `AutoFillPasswords` estaba desactivado y la captura no muestra el modal de AutoFill. Ver CHK-074.

**Gate 18 (run `49284751207`, commit `8251d2d`):** Quality, Android API36.1, Android API37.0 e iOS PASS. Validó el piloto login/vínculo/logout; no acreditó la suite completa. Appium/WDIO se conservaron sin ejecutar ni retirar. Ver CHK-076.

# Guía técnica completa

## 1. Base U2 y cambios U3

El baseline ya contiene React Native + Expo, Expo Router, autenticación local con hash y salt, SQLite, CRUD/filtros, cámara, GPS, Jest y React Native Testing Library. La migración U3 debe conservar esos flujos offline y las evidencias U2 versionadas en [`docs/evidencias/`](./docs/evidencias/). La rama inicial de U3 parte del commit `4f82bf7364077c792ef4ebbd7a1427aa11c71dc7`.

La ruta del repositorio local es una elección de instalación del equipo, no una dependencia del código. No guardar rutas absolutas, credenciales ni datos de máquina en archivos versionados.

## 2. Prerrequisitos

- Node.js `24.22.1` y npm 11. La versión `@wdio/* 10.2.0` exige Node `>=24.22.1 <25` o una alternativa de engine declarada por el paquete.
- Java 21 y Android Studio con SDK, platform-tools, emuladores e imágenes API 36.1 y 37.0.
- Xcode y iOS Simulator solo en macOS; Windows no ejecuta Xcode.
- Firebase CLI, Maestro CLI 2.13.0 (Java 17+), Android SDK/emuladores; iOS E2E requiere macOS. Appium/WDIO se conservan como fallback hasta demostrar paridad.
- Expo SDK 58. En el preflight del 2026-12-12: Node `24.19.0`, npm `11.17.0`, Java `21.0.12.1`; `adb` no estaba en `PATH`. El SDK contenía imágenes API 36.1/37.0, pero no había AVD configurado ni dispositivo conectado. Para la ejecución posterior en CI, ver [verificación y evidencia](#verificación-y-evidencia).
- Context7 MCP no estaba conectado durante la planificación; se consultaron páginas oficiales Expo, Firebase, Appium, WebdriverIO y GitHub. No se atribuye una consulta Context7.

## 3. Clonar e instalar

PowerShell, desde el Escritorio:

```powershell
Set-Location "$HOME\Desktop"
git clone --branch main https://github.com/SebastianM69/EVA3_APP_MOVILES_COVARRUBIAS_LUKAS_MORALES_SEBASTIAN.git EVA3_APP_MOVILES_COVARRUBIAS_MORALES
Set-Location .\EVA3_APP_MOVILES_COVARRUBIAS_MORALES
nvm install 24.22.1
nvm use 24.22.1
npm ci
npx expo install --check
```

Git Bash:

```bash
cd ~/Desktop
git clone --branch main https://github.com/SebastianM69/EVA3_APP_MOVILES_COVARRUBIAS_LUKAS_MORALES_SEBASTIAN.git EVA3_APP_MOVILES_COVARRUBIAS_MORALES
cd EVA3_APP_MOVILES_COVARRUBIAS_MORALES

nvm install 24.22.1
nvm use 24.22.1
npm ci
npx expo install --check
```

Las instrucciones se ejecutan desde la carpeta del proyecto. No se usa `--force`, `reset --hard` ni limpieza destructiva.

## 4. Configuración de Firebase

1. Crear un proyecto Firebase propio para la aplicación y registrar las apps Android/iOS con el identificador `com.sebastianm69.eva2todo`.
2. Habilitar el proveedor **Email/Password** y crear Firestore.
3. Aplicar `firestore.rules` mediante Firebase CLI después de revisar las reglas. Las pruebas locales usan el proyecto de demostración `demo-eva2-rules` y los emuladores; no necesitan credenciales productivas.
4. Crear `.env.local` desde `.env.example`.

PowerShell:

```powershell
Copy-Item .env.example .env.local
```

Git Bash:

```bash
cp .env.example .env.local
```

Variables cliente requeridas:

```dotenv
EXPO_PUBLIC_FIREBASE_API_KEY=
EXPO_PUBLIC_FIREBASE_AUTH_DOMAIN=
EXPO_PUBLIC_FIREBASE_PROJECT_ID=
EXPO_PUBLIC_FIREBASE_APP_ID=
EXPO_PUBLIC_USE_FIREBASE_EMULATORS=true
```

`.env.local` no se publica. No crear ni subir cuentas de servicio o claves privadas. La API key de cliente no es una credencial de servicio; limitar el proyecto con reglas, proveedores, dominios y controles de Firebase. La app solo debe conectar a emuladores cuando `EXPO_PUBLIC_USE_FIREBASE_EMULATORS=true`.

## 5. Scripts disponibles

| Script                                             | Uso                                                                                |
| -------------------------------------------------- | ---------------------------------------------------------------------------------- |
| `start`                                            | `expo start`                                                                       |
| `android`, `android:release`                       | Build/run Android                                                                  |
| `ios`, `ios:release`                               | Build/run iOS                                                                      |
| `firebase:emulators`                               | Auth + Firestore en `demo-eva2-rules`                                              |
| `test:security`                                    | Rules Unit Testing contra Firestore Emulator                                       |
| `audit:security`                                   | npm audit con umbral alto/crítico                                                  |
| `test:e2e:maestro:android`, `test:e2e:maestro:ios` | Suite Maestro seleccionable; requiere emulador/simulador y Auth/Firestore Emulator |
| `test:e2e:android`, `test:e2e:ios`                 | Suite WDIO/Appium heredada; sin ejecución durante la evaluación Maestro            |
| `test:performance:maestro:android`                 | 100 tareas sincronizadas a SQLCipher; tres relanzamientos offline, solo API 36.1   |
| `test:performance:android`                         | Benchmark WDIO heredado; sin ejecución durante la evaluación Maestro               |
| `typecheck`, `lint`, `format:check`, `test`        | Gates estáticos y Jest                                                             |

`test:e2e:maestro:android` y `test:e2e:maestro:ios` ejecutan los escenarios Maestro contra Auth/Firestore Emulator. WDIO/Appium se conserva como fallback, sin ejecución en esta migración. Cada flow produce JUnit, `commands.json`, capturas, jerarquía y logs saneados bajo `e2e/artifacts/maestro/<run>/<platform>/<scenario>/`. Nunca usar Firebase productivo en CI.

`MAESTRO_SCENARIO` acepta `all`, `login-link`, `tasks-crud-import`, `camera-permissions`, `location-denied`, `location-allowed`, `offline-sync`, `auth` y `performance`. Los escenarios `location-allowed`, `offline-sync` y `performance` son Android; `performance` se limita a API 36.1. El runner agrega fallos independientes y termina con código no cero si falla una aserción.

## 6. SQLCipher y conservación de datos

El config plugin `expo-sqlite` activa SQLCipher y requiere un binario nativo nuevo; Expo Go no valida este módulo configurado. Una clave aleatoria de 32 bytes se almacena como hexadecimal con SecureStore. Aplicar `PRAGMA key` en cada conexión SQLite nueva, antes de cualquier consulta; las transacciones exclusivas usan otra conexión y no heredan la configuración de la conexión original. No escribir la clave en logs. `@types/node@24` se usa solo para tipar el test de integración con `node:sqlite`; no forma parte del bundle móvil.

La migración legacy conserva IDs, correo, salt/hash, sesión, tareas, fotos locales y coordenadas. La base anterior se mantiene hasta comprobar conteos y valores; un error debe hacer rollback y dejarla intacta. No abrir una base vacía como fallback ante una clave incorrecta. La pérdida de la clave hace ilegible la base SQLCipher; no existe recuperación de la clave en claro.

Para generar y compilar Android:

```bash
npx expo prebuild --platform android
npm run android
npm run android:release
```

Los builds Release sirven para probar reapertura offline sin depender de Metro. No afirmar prueba iOS local en Windows.

## 7. Firebase Auth, vínculo legacy y sincronización

- Auth: registro/login email/password, verificación, reenvío de verificación y restablecimiento de clave.
- `src/firebase.ts` inicializa `Auth` con `initializeAuth` y `getReactNativePersistence(AsyncStorage)`; el acceso remoto se desactiva si faltan variables `EXPO_PUBLIC_FIREBASE_*`.
- El acceso legacy conserva modo offline. Vincular exige reautenticación local y correo normalizado idéntico al correo Firebase verificado; un fallo no modifica tareas. Borrar hash/salt solo tras confirmar en Firestore todas las tareas legacy.
- Cada tarea tiene `sync_id` aleatorio de 16 bytes. Crear/editar/completar/borrar y actualizar `sync_outbox` ocurren en una transacción SQLite. Las ediciones coalescen por ID; `queued_at` evita que un ACK viejo borre una mutación nueva. Un solo `flushOutbox` por UID corre concurrentemente.
- Al autenticarse con correo verificado, `onSnapshot` aplica solo cambios del servidor y no pisa filas con outbox pendiente. AppState activo, nuevas mutaciones y `Sincronizar ahora` drenan la cola.
- Ruta Firestore: `users/{uid}/tasks/{sync_id}`; delete es tombstone `deletedAt`, no borrado físico. Nunca enviar `foto_uri`, foto, latitud, longitud, clave, hash ni salt.
- `sync_state` distingue pending/synced/error; ACK exitoso elimina outbox y conserva tombstone. Hash/salt legacy se borran solo cuando todas las operaciones del UID tienen ACK remoto.
- Conflicto: última escritura aceptada por el servidor gana. No hay fusión de campos ni historial de versiones; una edición concurrente puede sobrescribir otra.
- `SyncStatus`: `idle`, `pending`, `syncing`, `synced`, `error`; el estado aparece en la lista de tareas.

## 8. Importación de API externa

La acción manual consulta `https://jsonplaceholder.typicode.com/todos?_limit=10` y acepta como máximo 10 registros. Validar `id` entero seguro positivo, `title` no vacío de hasta 100 caracteres y `completed` booleano; guardar título, estado, `source=jsonplaceholder` y `external_id`, con descripción local que identifica el ID de origen. El esquema v4 crea un índice único parcial por usuario/origen/ID; la importación completa y sus entradas outbox se confirman en una transacción. Repetirla no duplica ni sobrescribe tareas ya importadas. Timeout de 10 s, HTTP fallido o JSON inválido no llama al repositorio y no altera SQLite; muestra el mensaje definido por el plan. No enviar correo, UID ni otros datos personales a JSONPlaceholder.

## 9. Emuladores, pruebas y depuración

Firebase Emulator Suite:

```bash
npm run firebase:emulators
npm run test:security
npm run audit:security
```

`npm run test:security` ejecuta siete casos con el proyecto local `demo-eva2-rules` y Firestore Emulator; no consulta Firebase productivo. Las reglas permiten leer/escribir solo al UID autenticado y verificado, exigen contrato estricto y límites, preservan identidad/fecha inicial, prohíben campos privados y borrado físico, y conservan tombstones. `npm run audit:security` falla con vulnerabilidades altas o críticas. Audit actual: 50 moderadas/0 altas; con `--omit=dev`: 20 moderadas/0 altas. No se forzó downgrade de Expo/Jest/Firebase CLI incompatible con el stack.

Appium:

```bash
npx appium driver install uiautomator2@10.8.5
npx appium driver install xcuitest@13.9.8
npm run test:e2e:android
npm run test:e2e:ios
```

La suite CI usa Maestro 2.13.0; WDIO/Appium permanece como fallback no ejecutado. Android se valida en API 36.1 y 37.0; iOS usa Simulator con AutoFill desactivado solo en CI. Cada escenario funcional crea una cuenta sintética verificada y limpia el estado local al iniciar, excepto `login-link`, que instala y valida primero el fixture legacy. Se cubren ambas tareas legacy/estados, CRUD/filtros/importación idempotente, cámara concedida/denegada, ubicación denegada en ambas plataformas, ubicación permitida en Android, offline/sync Android y ciclo registro/verificación/reset. El flujo de ubicación permitido verifica coordenadas simuladas; Firestore solo acepta los campos de sync permitidos por reglas, sin foto ni GPS. Los escenarios Android-only se informan como no aplicables en iOS. Los resultados nuevos aún requieren gates remotos; no equivalen a PASS por definición.

Para depurar: correlacionar el primer comando fallido de JUnit/`commands.json` con captura, jerarquía y logs saneados. `test:performance:maestro:android` siembra 100 documentos en Firestore Emulator, espera su sincronización a SQLCipher y mide tres relanzamientos con modo avión; el flujo cronometrado no crea tareas ni solicita GPS. Es baseline del build actual, no una comparación pre/post ni una afirmación de mejora.

AVD CI objetivo: `U3_API36_1_Pixel2` y `U3_API37_0_Pixel2`. El workflow usa Android API 36.1/37.0 e iOS Simulator en runner macOS. En el preflight local actual, `adb devices -l` no mostró ningún dispositivo; la UI E2E requiere dispatch remoto.

## 10. CI y publicación

Workflow: `.github/workflows/u3-mobile-ci.yml`. Push y pull request a `main` ejecutan la matriz completa; `u3-evaluacion` usa `workflow_dispatch` para ejecutar gates focales sin lanzar un full gate en cada corrección.

- `quality` corre independiente de E2E.
- Los builds Release Android e iOS se generan una vez y producen manifiestos con commit, configuración, hash de insumos y SHA-256 del binario. Los tests rechazan un artefacto incompatible.
- Android ejecuta escenarios en API 36.1/37.0; iOS ejecuta los flujos compatibles.
- El benchmark Android se ejecuta después de E2E aprobado, con API 36.1.
- Un job final exige PASS de todos los jobs seleccionados.

`workflow_dispatch` selecciona plataforma, escenario, API Android (`all`, `36.1`, `37.0`), estrategia de build y `artifact_run_id` opcional. El hash excluye `e2e/`, por lo que un cambio YAML Maestro puede reutilizar binarios; se verifica manifiesto y SHA antes de instalar. La acción Android permanece fijada al SHA `a421e43855164a8197daf9d8d40fe71c6996bb0d`. El cierre exige dispatch final de matriz completa en el último commit y artifacts descargables; no iniciar Appium.

## Decisiones de diseño U3 y justificación

Cada decisión incluye elección, necesidad U3, alternativa, motivo, costo/riesgo, evidencia y fuente oficial. El estado actual de cada evidencia se indica bajo la decisión correspondiente.

### U3-D-01 — React Native + Expo

- **Elección/necesidad:** conservar el stack probado de U2 para implementar sync, cámara, GPS y automatización sin reescribir pantallas.
- **Alternativa descartada:** Ionic + Capacitor, mencionado en el enunciado.
- **Motivo:** continuidad con SQLite, Expo Router, pruebas y periféricos existentes; la aprobación del usuario prevalece para este proyecto.
- **Costo/riesgo:** desviación del enunciado y necesidad de justificarla; los módulos SQLCipher requieren build nativo.
- **Evidencia/fuente:** baseline U2 y builds pendientes; [Expo: Using Firebase](https://docs.expo.dev/guides/using-firebase/) y [desarrollo local Expo](https://docs.expo.dev/guides/local-app-development/).

### U3-D-02 — README e historial GitHub

- **Elección/necesidad:** README como informe de hasta seis páginas, guía técnica a continuación y repo completo en GitHub.
- **Alternativa descartada:** archivo `.rar`/`.zip` y documentación separada no versionada.
- **Motivo:** el usuario reemplazó el comprimido por el repositorio; una fuente versionada vincula código, pruebas y CI.
- **Costo/riesgo:** el README debe separar con claridad el informe puntuable de la guía extensa; repo público expone todo lo versionado.
- **Evidencia/fuente:** commit y workflow enlazados al cierre; [runners alojados por GitHub](https://docs.github.com/actions/reference/runners/github-hosted-runners).

### U3-D-03 — Firebase Authentication + Cloud Firestore

- **Elección/necesidad:** email/password, verificación/reset y reglas por UID para autenticación y sync remotos.
- **Alternativa descartada:** Auth0, que requiere integrar un backend adicional para el modelo Firestore solicitado.
- **Motivo:** Firebase ofrece SDK cliente, persistencia móvil y emuladores de reglas en el mismo flujo.
- **Costo/riesgo:** configuración de proyecto externo y dependencia del servicio; ninguna credencial de servicio se guarda en el cliente.
- **Evidencia/fuente:** test de Auth/vínculo local incluido; Auth/Rules Emulator pendiente y sin configuración Firebase del propietario. [Firebase Auth API](https://firebase.google.com/docs/reference/js/auth), [Firestore Rules](https://firebase.google.com/docs/firestore/security/rules-conditions) y [pruebas de Rules Emulator](https://firebase.google.com/docs/firestore/security/test-rules-emulator).

### U3-D-04 — SQLCipher y clave en SecureStore

- **Elección/necesidad:** cifrar la base local que contiene usuarios, tareas y outbox.
- **Alternativa descartada:** SQLite sin cifrar o cifrado de columnas implementado a mano.
- **Motivo:** SQLCipher cifra la base completa; SecureStore protege la clave sin guardar una base grande en un almacén clave-valor.
- **Costo/riesgo:** binarios nativos obligatorios, migración delicada y datos irrecuperables si se pierde la clave.
- **Evidencia/fuente:** suite Jest de fixture/rollback `5/5` PASS. Gate21 Android API36.1/37.0 compiló e instaló Release y migró/consultó el fixture legacy en `login-link`; la versión iOS de Gate21 fue cancelada. Build en dispositivo físico y comprobación directa de `cipher_version` siguen pendientes. [Expo SQLite SDK 58](https://docs.expo.dev/versions/v58.0.0/sdk/sqlite/) y [Expo SecureStore SDK 58](https://docs.expo.dev/versions/v58.0.0/sdk/securestore/).

### U3-D-05 — Vínculo explícito de cuentas legacy

- **Elección/necesidad:** reautenticar localmente y exigir correo normalizado coincidente con Firebase verificado antes de asociar el UID.
- **Alternativa descartada:** vincular automáticamente por correo o borrar credenciales locales al iniciar sesión remoto.
- **Motivo:** evita asociación accidental y conserva acceso local ante cualquier error.
- **Costo/riesgo:** requiere una pantalla/acción adicional y manejo de dos modos de sesión.
- **Evidencia/fuente:** tests de vínculo verificado/no verificado y clave local; Maestro UI y emulador pendientes. `firebase/auth` expone persistencia React Native; la declaración local en `src/types/firebase-auth.d.ts` compensa que Firebase SDK 13.5.0 publique el helper solo en su entrada RN. [Auth API: reload, verificación y persistencia](https://firebase.google.com/docs/reference/js/auth).

### U3-D-06 — SQLite local-first, outbox, snapshots y tombstones

- **Elección/necesidad:** CRUD offline y sincronización repetible con más de un dispositivo.
- **Alternativa descartada:** Firestore como única fuente online o reconciliación manual de cada campo.
- **Motivo:** outbox transaccional evita perder cambios locales; snapshots actualizan datos remotos y tombstones conservan borrados.
- **Costo/riesgo:** LWW puede perder una edición concurrente y los tombstones requieren retención; se documentará el comportamiento.
- **Evidencia/fuente:** Jest outbox/snapshot/payload/tombstone/ACK `PASS`; Firestore Emulator, dos dispositivos y reglas pendientes. [Firestore Rules](https://firebase.google.com/docs/firestore/security/rules-conditions) y [Firestore cifrado en servidor](https://cloud.google.com/firestore/docs/server-side-encryption).

### U3-D-07 — JSONPlaceholder, importación manual e idempotente

- **Elección/necesidad:** importar hasta diez tareas desde una API externa sin enviar PII ni gestionar claves.
- **Alternativa descartada:** API propia/privada con secretos, costo operativo y datos personales.
- **Motivo:** endpoint público de solo lectura y respuesta determinista para smoke test.
- **Costo/riesgo:** servicio de demostración sin SLA; timeout y errores no alteran SQLite.
- **Evidencia/fuente:** 5 suites/27 pruebas focales PASS; smoke GET público HTTP 200 con 10 registros válidos; ver CHK-055. Interacción visual Maestro queda pendiente; [JSONPlaceholder `/todos`](https://jsonplaceholder.typicode.com/todos?_limit=10).

### U3-D-08 — Fotos y GPS solo locales

- **Elección/necesidad:** reducir exposición de datos sensibles y mantener la privacidad de la ubicación/foto.
- **Alternativa descartada:** Firebase Storage o serializar URI/coordenadas en Firestore.
- **Motivo:** no son necesarios para sync de título, descripción y estado; Storage requiere configurar el plan Blaze.
- **Costo/riesgo:** fotos y coordenadas no aparecen en otros dispositivos; el usuario debe conservar el dispositivo original para esos adjuntos.
- **Evidencia/fuente:** Jest verifica que el payload no contiene foto/GPS; Rules Emulator 7/7 PASS. Firestore remoto no se configuró; [Firebase Storage billing](https://firebase.google.com/docs/storage/faqs-storage-changes-announced-sept-2024).

### U3-D-09 — GitHub Actions Android/iOS con Maestro

- **Estado:** Gate21 (`49334010598`) es antecedente. [Resultado U3](#resultado-u3) distingue los casos acreditados en Android 36.1/37.0, el piloto iOS y el benchmark sin mediciones. Se conserva CI automático en `main`; no se abren más gates diagnósticos.

- **Elección/necesidad:** probar API 36.1/37.0 e iOS Simulator con automatización continua, runners separados y artefactos.
- **Alternativa descartada:** verificación solo manual en Windows o una única versión Android.
- **Motivo:** Windows local no ejecuta Xcode; runners macOS y Android emulado cubren plataformas solicitadas. Action Android fija por SHA.
- **Costo/riesgo:** tiempo de build, servicios externos y mantenimiento de runners; iOS depende de la imagen macOS y del runtime disponible.
- **Evidencia/fuente:** Gate21 artifacts `16783610347` y `16780959955` confirman que el primer fallo en ambos Android fue el diálogo GMS, no un fallo de persistencia confirmado; `commands.json` señala la primera aserción fallida. El job iOS fue cancelado. Se consultó documentación oficial de [Expo Location SDK 58](https://docs.expo.dev/versions/latest/sdk/location/) (`mayShowUserSettingsDialog=true` por defecto), [Maestro conditions](https://docs.maestro.dev/maestro-flows/flow-control-and-logic/conditions), [Firestore Emulator REST](https://firebase.google.com/docs/emulator-suite/connect_firestore) y [Firestore `documents:commit`](https://docs.cloud.google.com/firestore/docs/reference/rest/v1/projects.databases.documents/commit). Context7 MCP no estaba conectado. No cambiar lógica GPS productiva ni versiones de dependencias.

### U3-D-10 — Identificadores y permisos nativos estables

- **Elección/necesidad:** ID `com.sebastianm69.eva2todo`, textos iOS de cámara/ubicación y `testID`/labels estables para automatización UI.
- **Alternativa descartada:** IDs anónimos por prebuild y selectores basados en coordenadas.
- **Motivo:** identidad consistente entre Firebase, binarios Android/iOS y E2E; selectores accesibles y estables.
- **Costo/riesgo:** cambiar el ID tras publicar requeriría una app nueva; textos de permisos deben describir el uso real.
- **Evidencia/fuente:** `app.json` fija IDs y permisos iOS; prebuild Android PASS; Maestro valida parcialmente esos selectores en los cuatro escenarios aprobados de Android 36.1. API37/iOS pendientes. [configuración Expo](https://docs.expo.dev/versions/v58.0.0/config/app/).

### U3-D-11 — Node y versiones de automatización fijadas

- **Estado:** WDIO/Appium son dependencias heredadas y no se ejecutan mientras se evalúa Maestro 2.13.0; ver U3-D-12.
- **Acciones CI:** `actions/checkout@v5`, `actions/setup-node@v5`, `actions/setup-java@v5`, `actions/cache@v5` y `actions/upload-artifact@v7` usan Node 24; `setup-node` conserva solo el cache npm explícito.

- **Elección/necesidad:** Node `24.22.1`, WebdriverIO `10.2.0` (`@wdio/local-runner` incluido), Appium `4.1.0`, UiAutomator2 `10.8.5`, XCUITest `13.9.8` y acción Android fijada por SHA.
- **Alternativa descartada:** usar versiones flotantes o la versión local inicial de Node `24.19.0`.
- **Motivo:** reproducibilidad; `@wdio/* 10.2.0` declara engine Node `>=24.22.1 <25`; los drivers fijados declaran compatibilidad Appium 4.
- **Costo/riesgo:** actualizar el Node local y mantener las versiones sincronizadas. La metadata verificada en npm confirma el requisito de engine; CI lo comprobará en ejecución.
- **Evidencia/fuente:** `npm ci`, `npx wdio --version` (`10.2.0`), `npx appium --version` (`4.1.0`), `npm run typecheck` y `npm run lint` PASS. Node local 24.19.0 produce `EBADENGINE`; CI usa `.nvmrc` 24.22.1. `@wdio/local-runner@10.2.0` se añadió tras el error del run7; `npm ci` y resolución ESM PASS. Appium aún no completó la suite. [WDIO CLI 10.2.0](https://www.npmjs.com/package/@wdio/cli/v/10.2.0), [Appium 4.1.0](https://www.npmjs.com/package/appium/v/4.1.0), [UiAutomator2 10.8.5](https://www.npmjs.com/package/appium-uiautomator2-driver/v/10.8.5) y [XCUITest 13.9.8](https://www.npmjs.com/package/appium-xcuitest-driver/v/13.9.8).

### U3-D-12 — Migración de automatización UI a Maestro

- **Elección/necesidad:** portar la suite E2E a Maestro CLI `2.13.0` para Android API 36.1/37.0 e iOS Simulator; no volver a ejecutar Appium.
- **Alternativa descartada:** seguir invirtiendo en depurar Appium después de repetidos fallos de CI.
- **Motivo:** Gate18 aprobó el piloto login/vínculo/logout; Gate21 aisló el diálogo GMS. Los [resultados acreditados](#resultado-u3) separan el piloto de la cobertura focal posterior y no demuestran paridad ni rendimiento medido.
- **Costo/riesgo:** la suite Maestro completa aún no tiene paridad; Appium/WDIO y sus configs se conservan hasta que los flujos migrados y el CI pasen. El gate18 cubre solo login/vínculo/logout.
- **Evidencia/fuente:** Gate21 (`49334010598`): Quality PASS; ambos Android fallaron ante el diálogo GMS e iOS se canceló. Los [resultados de cierre](#resultado-u3) enlazan los runs posteriores y documentan por separado los tres fallos de infraestructura del benchmark. Fuentes: [condiciones de Maestro](https://docs.maestro.dev/maestro-flows/flow-control-and-logic/conditions), [Expo Location SDK 58](https://docs.expo.dev/versions/v58.0.0/sdk/location/) y [Firestore Emulator REST](https://firebase.google.com/docs/emulator-suite/connect_firestore).

### U3-D-13 — Tráfico HTTP solo en builds con Firebase Emulator

- **Elección/necesidad:** `expo-build-properties` emite `android.usesCleartextTraffic=true` solo si `EXPO_PUBLIC_USE_FIREBASE_EMULATORS=true`; con `false`, el valor es `false`.
- **Alternativa descartada:** permitir tráfico claro en todos los builds o editar el manifest nativo a mano.
- **Motivo:** Firebase Auth Emulator usa HTTP y la dirección Android `10.0.2.2`; Android 9+ deniega HTTP por defecto. El flag limita la excepción al binario de prueba.
- **Costo/riesgo:** los builds de pruebas aceptan HTTP para cualquier dominio; no desplegar un binario compilado con la bandera activa. El fallo original no queda confirmado hasta que el login Maestro pase en CI.
- **Evidencia/fuente:** Expo config true/false, prebuild y tarea Gradle `:app:processReleaseMainManifest` PASS; el manifest combinado muestra `usesCleartextTraffic="true"` para el build de emulador. [Expo BuildProperties SDK 58](https://docs.expo.dev/versions/v58.0.0/sdk/build-properties/), [Android Network Security Configuration](https://developer.android.com/privacy-and-security/security-config) y [Firebase Auth Emulator](https://firebase.google.com/docs/emulator-suite/connect_auth).

### U3-D-14 — Runtimes Node 24 para acciones CI

- **Elección/necesidad:** usar checkout `v5`, setup-node `v5`, setup-java `v5`, cache `v5` y upload-artifact `v7`, todos con Node 24.
- **Alternativa descartada:** conservar las versiones `v4` y ejecutar sus acciones Node 20 forzadas a Node 24.
- **Motivo:** GitHub retiró Node 20 de los runners el 2026-09-23; actualizar elimina las advertencias de runtime y evita depender del modo de compatibilidad.
- **Costo/riesgo:** checkout/setup-node/cache `v5` requieren runner `2.327.1` o superior; los jobs usan runners alojados por GitHub. `setup-node` desactiva el cache automático por package manager para conservar el comportamiento explícito `cache: npm`.
- **Evidencia/fuente:** run #14 usó las acciones actualizadas y los pasos setup/cache/upload-artifact PASS; los fallos móviles son independientes del runtime de acciones. Manifests oficiales fijan `runs.using: node24`. [Retiro oficial Node 20](https://github.blog/changelog/2026-09-23-node-20-is-no-longer-available-in-github-actions), [checkout v5](https://github.com/actions/checkout/releases/tag/v5.0.0), [setup-node v5](https://github.com/actions/setup-node/releases/tag/v5.0.0), [cache v5](https://github.com/actions/cache/releases/tag/v5.0.0), [setup-java v5 manifest](https://raw.githubusercontent.com/actions/setup-java/v5/action.yml) y [upload-artifact v7 manifest](https://raw.githubusercontent.com/actions/upload-artifact/v7/action.yml).

### U3-D-15 — Sanitización de artifacts E2E

- **Elección/necesidad:** redactar valores de `Inputting text` y credenciales generadas antes de escribir logs/debug artifacts a `e2e/artifacts` y subirlos.
- **Alternativa descartada:** subir logs Maestro sin scrubber; run #14 mostró claves efímeras del Auth Emulator en texto claro.
- **Motivo:** evitar divulgar credenciales de prueba aunque solo sirvan contra el Emulator efímero.
- **Costo/riesgo:** el scrubber reemplaza textos de entrada en logs y JSON; screenshots aún pueden mostrar el correo de prueba. Los artifacts del run #14 ya subidos no se modifican por este cambio.
- **Evidencia/fuente:** `android-maestro-tail.log` de run #14 contenía texto de entrada sin redacción; no se repiten ni almacenan aquí los valores. Próximo CI debe confirmar que `Inputting text` queda como `[REDACTED]`.

### U3-D-16 — AutoFill desactivado solo en Simulator CI

- **Elección/necesidad:** desactivar `AutoFillPasswords` solo en el iOS Simulator CI; no cambiar los campos ni la conducta de la app o dispositivos reales.
- **Alternativa descartada:** desactivar AutoFill en la app o pulsar el diálogo por coordenadas.
- **Motivo:** el run #15 mostró el modal `Save Password?`; Gate16 confirmó `AutoFillPasswords=false` y la captura no mostró el modal. El único fallo restante fue `hideKeyboard`.
- **Costo/riesgo:** el E2E no valida AutoFill del sistema; producción no cambia. `idb` es una herramienta adicional del runner.
- **Evidencia/fuente:** runs `49195933147` y `49274104219`; [Maestro #3277](https://github.com/mobile-dev-inc/Maestro/issues/3277), [Apple Password AutoFill](https://developer.apple.com/documentation/security/password-autofill), [Meta idb Simulator settings](https://github.com/meta/idb/blob/main/FBSimulatorServices/Configuration/SimulatorSetting.swift) y [instalación idb](https://fbidb.io/idb/installation/).

### U3-D-17 — Cache Gradle y diagnósticos acotados

- **Elección/necesidad:** cachear módulos Gradle y el wrapper; guardar un tail redactado de `assembleRelease` y un extracto filtrado del log iOS, no el log bruto de 243.6 MB.
- **Alternativa descartada:** cambiar versiones Kotlin/Gradle o subir logs completos sin confirmar que la causa sea de configuración.
- **Motivo:** Gate15 falló en la resolución de artefactos de API37 antes del emulador, sin causa HTTP confirmada. Gate16 compiló ambas API y mostró deprecaciones Kotlin en Reanimated, Gesture Handler y `MainActivity`, además del resumen de Gradle 10. `--warning-mode=all` separa las advertencias de Gradle; no cambia las dependencias.
- **Costo/riesgo:** la caché fría no evita el primer acceso remoto. El resumen incluye fallos y deprecaciones seleccionados del log ya redactado; no reemplaza el artefacto de diagnóstico.
- **Evidencia/fuente:** runs `49195933147` y `49274104219`; [modos de advertencia de Gradle](https://docs.gradle.org/9.4.1/userguide/command_line_interface.html#sec:command_line_warnings), [cache Gradle](https://docs.gradle.org/current/userguide/dependency_caching.html) y [runners de GitHub](https://docs.github.com/actions/reference/runners/github-hosted-runners).

## Verificación y evidencia

- [EV-46 a EV-54](./docs/03-PLAN-PRUEBAS.md#evidencias-u3): capturas originales de Maestro CI en Android API 36.1 y 37.0, con metadatos, SHA-256 y run/artifact. Revisión visual del equipo pendiente.
- Reproducción del defecto Expo Go/Metro: comparar con builds Release Android/iOS que incluyen el bundle; el resultado solo se afirma después de abrir la aplicación sin Metro.
- Rendimiento: tres mediciones equivalentes con 100 tareas; registrar mediana, dispositivo, commit y perfil. Si p50 empeora más de 10 % o aparecen renders repetidos, perfilar, corregir causa raíz y repetir.
- Seguridad: `npm audit`, revisión de reglas, logs y secretos al inicio, después del sync y antes de publicar. Pentest solo en emuladores locales.
- Gates locales ya ejecutados: `npm ci`, Expo install check, typecheck, ESLint, Prettier, Jest `13` suites/`54`, Rules Emulator `7/7`, Android prebuild y `npm run audit:security` sin altas/críticas. Para CI, ver [Resultado U3](#resultado-u3).

## Fuentes oficiales

- [Expo: Using Firebase](https://docs.expo.dev/guides/using-firebase/)
- [Expo SQLite SDK 58 y SQLCipher](https://docs.expo.dev/versions/v58.0.0/sdk/sqlite/)
- [Expo Crypto SDK 58](https://docs.expo.dev/versions/v58.0.0/sdk/crypto/)
- [Expo SecureStore SDK 58](https://docs.expo.dev/versions/v58.0.0/sdk/securestore/)
- [Expo: desarrollo y builds Release](https://docs.expo.dev/guides/local-app-development/)
- [Firebase Authentication JavaScript API](https://firebase.google.com/docs/reference/js/auth)
- [Firestore Security Rules](https://firebase.google.com/docs/firestore/security/rules-conditions)
- [Pruebas de Rules con Emulator](https://firebase.google.com/docs/firestore/security/test-rules-emulator)
- [Firestore: cifrado de servidor](https://cloud.google.com/firestore/docs/server-side-encryption)
- [Firebase Storage: requisitos de plan](https://firebase.google.com/docs/storage/faqs-storage-changes-announced-sept-2024)
- [Appium UiAutomator2](https://appium.io/docs/en/latest/quickstart/uiauto2-driver/)
- [WebdriverIO Appium Service](https://webdriver.io/docs/appium-service/)
- [WebdriverIO Appium](https://webdriver.io/docs/appium/)
- [WebdriverIO CLI 10.2.0](https://www.npmjs.com/package/@wdio/cli/v/10.2.0)
- [Appium 4.1.0](https://www.npmjs.com/package/appium/v/4.1.0)
- [UiAutomator2 10.8.5](https://www.npmjs.com/package/appium-uiautomator2-driver/v/10.8.5)
- [XCUITest 13.9.8](https://www.npmjs.com/package/appium-xcuitest-driver/v/13.9.8)
- [Requisitos XCUITest](https://appium.github.io/appium-xcuitest-driver/latest/getting-started/system-requirements/)
- [GitHub-hosted runners](https://docs.github.com/actions/reference/runners/github-hosted-runners)
- [Android emulator runner: SHA fijado](https://github.com/ReactiveCircus/android-emulator-runner/tree/a421e43855164a8197daf9d8d40fe71c6996bb0d)
- [JSONPlaceholder](https://jsonplaceholder.typicode.com/todos?_limit=10)
