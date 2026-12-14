/* global ACTION, output */

if (typeof output.maestroPerformance === 'undefined') {
  output.maestroPerformance = { runsMs: [], startedAt: null };
}

const benchmark = output.maestroPerformance;

if (ACTION === 'start') {
  if (typeof benchmark.startedAt === 'number') {
    throw new Error('El cronómetro del benchmark ya está activo.');
  }
  benchmark.startedAt = Date.now();
} else if (ACTION === 'record') {
  if (typeof benchmark.startedAt !== 'number') {
    throw new Error('No hay una medición activa para registrar.');
  }
  const elapsedMs = Date.now() - benchmark.startedAt;
  if (elapsedMs < 0) {
    throw new Error('El reloj del sistema retrocedió durante la medición.');
  }
  benchmark.runsMs.push(Number(elapsedMs.toFixed(1)));
  benchmark.startedAt = null;
} else if (ACTION === 'emit') {
  if (
    benchmark.runsMs.length !== 3 ||
    typeof benchmark.startedAt === 'number'
  ) {
    throw new Error(
      'El benchmark requiere exactamente tres mediciones completas.',
    );
  }
  const sortedRunsMs = benchmark.runsMs.slice().sort(function (left, right) {
    return left - right;
  });
  const result = {
    platform: 'android',
    taskCount: 100,
    runsMs: benchmark.runsMs,
    medianMs: sortedRunsMs[1],
    measurement:
      'tiempo desde launchApp de Maestro hasta que la tarjeta Perf 100 resulta visible',
    note: 'Baseline de tres relanzamientos del build actual; no es una comparación de código pre/post ni una afirmación de mejora.',
  };
  output.maestroPerformance.result = result;
  console.log('MAESTRO_PERFORMANCE_JSON:' + JSON.stringify(result));
} else {
  throw new Error('Acción de benchmark desconocida: ' + ACTION);
}
