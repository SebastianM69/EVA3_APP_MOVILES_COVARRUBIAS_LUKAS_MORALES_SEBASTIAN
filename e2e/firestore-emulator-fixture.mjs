const AUTH_EMULATOR = 'http://127.0.0.1:9099';
const FIRESTORE_EMULATOR = 'http://127.0.0.1:8080';
const PROJECT_ID = 'demo-eva2-rules';
const REQUEST_TIMEOUT_MS = 10_000;

const ALLOWED_TASK_FIELDS = [
  'ownerUid',
  'syncId',
  'title',
  'description',
  'completed',
  'source',
  'externalId',
  'createdAt',
  'updatedAt',
  'deletedAt',
].sort();

async function jsonRequest(url, options, label) {
  const response = await fetch(url, {
    ...options,
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });
  const payload = await response.json().catch(() => null);
  if (!response.ok) {
    const status = payload?.error?.status ?? payload?.error?.message;
    throw new Error(
      `${label} rechazado (HTTP ${response.status}${status ? `: ${status}` : ''}).`,
    );
  }
  return payload ?? {};
}

async function uidFromIdToken(idToken) {
  const response = await jsonRequest(
    `${AUTH_EMULATOR}/identitytoolkit.googleapis.com/v1/accounts:lookup?key=fake-api-key`,
    {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ idToken }),
    },
    'Auth Emulator lookup',
  );
  const uid = response.users?.[0]?.localId;
  if (typeof uid !== 'string' || uid.length === 0) {
    throw new Error('Auth Emulator lookup no devolvió un UID.');
  }
  return uid;
}

function taskDocumentUrl(uid) {
  return `${FIRESTORE_EMULATOR}/v1/projects/${PROJECT_ID}/databases/(default)/documents/users/${encodeURIComponent(uid)}/tasks`;
}

function nullableField(fields, name) {
  const value = fields[name];
  if (!value) throw new Error(`Documento Firestore sin campo ${name}.`);
  return Object.hasOwn(value, 'nullValue') ? null : value;
}

function stringField(fields, name) {
  const value = fields[name]?.stringValue;
  if (typeof value !== 'string') {
    throw new Error(`Documento Firestore tiene ${name} con tipo inválido.`);
  }
  return value;
}

function nullableStringField(fields, name) {
  const value = nullableField(fields, name);
  if (value === null) return null;
  if (typeof value.stringValue !== 'string') {
    throw new Error(`Documento Firestore tiene ${name} con tipo inválido.`);
  }
  return value.stringValue;
}

function booleanField(fields, name) {
  const value = fields[name]?.booleanValue;
  if (typeof value !== 'boolean') {
    throw new Error(`Documento Firestore tiene ${name} con tipo inválido.`);
  }
  return value;
}

function taskRow(document, uid) {
  const fields = document.fields ?? {};
  const actualFields = Object.keys(fields).sort();
  if (
    actualFields.length !== ALLOWED_TASK_FIELDS.length ||
    actualFields.some((field, index) => field !== ALLOWED_TASK_FIELDS[index])
  ) {
    const extraFields = actualFields.filter(
      (field) => !ALLOWED_TASK_FIELDS.includes(field),
    );
    const missingFields = ALLOWED_TASK_FIELDS.filter(
      (field) => !actualFields.includes(field),
    );
    throw new Error(
      `Contrato Firestore de privacidad inválido (extra=${extraFields.join(',') || 'ninguno'}; faltan=${missingFields.join(',') || 'ninguno'}).`,
    );
  }

  const id = document.name?.split('/').at(-1);
  const ownerUid = stringField(fields, 'ownerUid');
  const syncId = stringField(fields, 'syncId');
  if (
    !id ||
    id !== syncId ||
    ownerUid !== uid ||
    !/^[0-9a-f]{32}$/.test(syncId)
  ) {
    throw new Error('Identidad del documento Firestore no cumple el contrato.');
  }

  const deletedAt = nullableField(fields, 'deletedAt');
  return {
    title: stringField(fields, 'title'),
    completed: booleanField(fields, 'completed'),
    source: nullableStringField(fields, 'source'),
    deleted: deletedAt !== null,
  };
}

async function listRemoteTasks(idToken, uid) {
  const response = await fetch(`${taskDocumentUrl(uid)}?pageSize=1000`, {
    headers: { authorization: `Bearer ${idToken}` },
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });
  const payload = await response.json().catch(() => null);
  if (response.status === 404) return [];
  if (!response.ok) {
    const status = payload?.error?.status ?? payload?.error?.message;
    throw new Error(
      `Firestore Emulator list rechazado (HTTP ${response.status}${status ? `: ${status}` : ''}).`,
    );
  }
  if (payload?.nextPageToken) {
    throw new Error('Firestore Emulator devolvió una página incompleta.');
  }
  if (payload?.documents !== undefined && !Array.isArray(payload.documents)) {
    throw new Error(
      'Firestore Emulator devolvió una lista de documentos inválida.',
    );
  }
  return (payload?.documents ?? []).map((document) => taskRow(document, uid));
}

export async function seedPerformanceTasks(idToken) {
  const uid = await uidFromIdToken(idToken);
  const documentsPath = `projects/${PROJECT_ID}/databases/(default)/documents/users/${uid}/tasks`;
  const baseTime = Date.UTC(2026, 0, 1);
  const writes = Array.from({ length: 100 }, (_, index) => {
    const title = `Perf ${String(index + 1).padStart(3, '0')}`;
    const syncId = String(index + 1).padStart(32, '0');
    return {
      update: {
        name: `${documentsPath}/${syncId}`,
        fields: {
          ownerUid: { stringValue: uid },
          syncId: { stringValue: syncId },
          title: { stringValue: title },
          description: {
            stringValue: 'Tarea sintética sincronizada para medir carga local.',
          },
          completed: { booleanValue: false },
          source: { nullValue: null },
          externalId: { nullValue: null },
          createdAt: {
            timestampValue: new Date(baseTime + index * 1000).toISOString(),
          },
          deletedAt: { nullValue: null },
        },
      },
      updateTransforms: [
        { fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' },
      ],
    };
  });

  const result = await jsonRequest(
    `${FIRESTORE_EMULATOR}/v1/projects/${PROJECT_ID}/databases/(default)/documents:commit`,
    {
      method: 'POST',
      headers: {
        authorization: `Bearer ${idToken}`,
        'content-type': 'application/json',
      },
      body: JSON.stringify({ writes }),
    },
    'Firestore Emulator commit',
  );
  if (
    !Array.isArray(result.writeResults) ||
    result.writeResults.length !== 100
  ) {
    throw new Error(
      'Firestore Emulator no confirmó las 100 tareas de rendimiento.',
    );
  }
  return { seededCount: result.writeResults.length };
}

export async function assertRemoteTaskContract(idToken, expected = {}) {
  const uid = await uidFromIdToken(idToken);
  const tasks = await listRemoteTasks(idToken, uid);
  if (
    expected.expectedCount !== undefined &&
    tasks.length !== expected.expectedCount
  ) {
    throw new Error(
      `Conteo Firestore inesperado: ${tasks.length}; esperado ${expected.expectedCount}.`,
    );
  }

  const deletedCount = tasks.filter((task) => task.deleted).length;
  if (
    expected.expectedDeletedCount !== undefined &&
    deletedCount !== expected.expectedDeletedCount
  ) {
    throw new Error(
      `Tombstones Firestore inesperados: ${deletedCount}; esperado ${expected.expectedDeletedCount}.`,
    );
  }

  const importedCount = tasks.filter(
    (task) => task.source === 'jsonplaceholder',
  ).length;
  if (
    expected.expectedImportedCount !== undefined &&
    importedCount !== expected.expectedImportedCount
  ) {
    throw new Error(
      `Tareas importadas Firestore inesperadas: ${importedCount}; esperado ${expected.expectedImportedCount}.`,
    );
  }

  const byTitle = new Map(tasks.map((task) => [task.title, task]));
  for (const requirement of expected.expectedTasks ?? []) {
    const task = byTitle.get(requirement.title);
    if (!task) {
      throw new Error(
        `No se encontró la tarea remota esperada: ${requirement.title}.`,
      );
    }
    if (
      requirement.completed !== undefined &&
      task.completed !== requirement.completed
    ) {
      throw new Error(`Estado remoto inesperado para ${requirement.title}.`);
    }
    if (
      requirement.deleted !== undefined &&
      task.deleted !== requirement.deleted
    ) {
      throw new Error(
        `Estado de eliminación inesperado para ${requirement.title}.`,
      );
    }
  }

  return {
    documentCount: tasks.length,
    deletedCount,
    importedCount,
  };
}
