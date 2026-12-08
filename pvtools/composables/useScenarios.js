import { computed, reactive, ref, toRaw, watch } from 'vue'

import { analyzeConsumptionCsv } from '../functions/consumptionImport.js'
import {
  generateDayTimeOrder,
  normalizeHourlyRadiation,
  shiftUtcToGermanTime,
} from '../functions/energyFlow.js'
import {
  completeConsumption,
  measuredFromCsv,
  measuredFromHomeAssistant,
} from '../functions/scenarios/consumption.js'
import { buildHourlyCsv } from '../functions/scenarios/hourlyExport.js'
import {
  allOrientations,
  orientationKey,
  normalizeProject,
} from '../functions/scenarios/model.js'
import { buildPvgisUrl, geocode, relayRequest } from '../lib/api.js'

/**
 * State of the scenario planner. The project is stored on the server when
 * the backend offers it (Home Assistant add-on), otherwise in the browser.
 */
const STORAGE_KEY = 'pvtoolsScenarioProject'
const api = (path) => __API_BASE_URL__ + path

const project = reactive(normalizeProject(null))
const storage = ref('browser') // 'server' | 'browser'
const loaded = ref(false)
const haAvailable = ref(false)
const status = ref('idle') // idle | pvgis | running | done | error
const progress = ref({ done: 0, total: 0 })
const error = ref('')
const result = ref(null)
const generationCache = new Map()

const replaceProject = (value) => {
  const next = normalizeProject(value)
  for (const key of Object.keys(project)) delete project[key]
  Object.assign(project, next)
}

const fetchJson = async (path, options) => {
  const response = await fetch(api(path), options)
  if (!response.ok) {
    const data = await response.json().catch(() => null)
    throw new Error(data?.message || `Fehler ${response.status}`)
  }
  return response.json()
}

async function load() {
  if (loaded.value) return
  let stored = null
  try {
    stored = await fetchJson('/scenarios')
    storage.value = 'server'
  } catch {
    storage.value = 'browser'
  }
  if (!stored) {
    try {
      stored = JSON.parse(localStorage.getItem(STORAGE_KEY))
    } catch {
      stored = null
    }
  }
  replaceProject(stored)
  try {
    haAvailable.value = (await fetchJson('/ha/status')).available === true
  } catch {
    haAvailable.value = false
  }
  loaded.value = true
}

let saveTimer
const save = () => {
  clearTimeout(saveTimer)
  saveTimer = setTimeout(() => {
    const data = JSON.stringify(toRaw(project))
    try {
      localStorage.setItem(STORAGE_KEY, data)
    } catch {
      // full storage: the server copy (if any) still works
    }
    if (storage.value === 'server') {
      fetch(api('/scenarios'), {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: data,
      }).catch(() => {})
    }
  }, 500)
}

/* ---------- consumption ---------- */

const dayTimes = computed(() => generateDayTimeOrder(project.weatherYear))

/** stored measured values: { 'MMDD:HH': Wh } */
const measuredMap = computed(() => {
  const values = project.consumption.measured?.values
  if (project.consumption.source === 'yearly' || !values) return null
  return new Map(Object.entries(values))
})

const consumptionData = computed(() =>
  completeConsumption({
    dayTimes: dayTimes.value,
    measured: measuredMap.value,
    yearlyKwh: project.consumption.yearlyKwh,
  }),
)

const storeMeasured = (
  source,
  { measured, incomplete, negative, first, last },
  extra = {},
) => {
  project.consumption.source = source
  project.consumption.measured = {
    source,
    first,
    last,
    incomplete,
    negative,
    loadedAt: new Date().toISOString(),
    ...extra,
    values: Object.fromEntries(
      [...measured].map(([key, wh]) => [key, Math.round(wh * 10) / 10]),
    ),
  }
}

function importCsv(text, fileName) {
  const analysis = analyzeConsumptionCsv(text)
  if (analysis.errors?.length) throw new Error(analysis.errors.join(' '))
  storeMeasured('csv', measuredFromCsv(analysis), { fileName })
  return analysis
}

const haStatisticIds = () => fetchJson('/ha/statistic-ids')

async function loadHomeAssistant() {
  const sensors = project.consumption.ha.sensors.filter((s) => s.id)
  if (!sensors.length) throw new Error('Bitte mindestens einen Sensor wählen.')
  const response = await fetchJson('/ha/statistics', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      ids: [...new Set(sensors.map((s) => s.id))],
      days: project.consumption.ha.days,
    }),
  })
  const combined = measuredFromHomeAssistant(
    sensors.map((s) => ({ id: s.id, sign: s.sign })),
    response.data,
  )
  storeMeasured('ha', combined, {
    sensors: sensors.map((s) => `${s.sign > 0 ? '+' : '−'} ${s.id}`),
    requested: { start: response.start, end: response.end },
  })
  return combined
}

/* ---------- PV generation from PVGIS (1 kWp per orientation) ---------- */

const generationKey = (o) =>
  [
    project.location.lat,
    project.location.lon,
    project.weatherYear,
    project.settings.systemLossPercent,
    o.key,
  ].join('|')

/** which roofs use this orientation, for error messages */
const roofsWith = (o) =>
  [...project.systems, ...project.extensions]
    .flatMap((item) =>
      item.roofs
        .filter((roof) => orientationKey(roof) === o.key)
        .map((roof) => `${item.name}${roof.name ? ' / ' + roof.name : ''}`),
    )
    .join(', ')

/** readable error of a PVGIS request, with the reason PVGIS gives */
const pvgisErrorText = (e, o) => {
  const status = e.response?.status
  const reason =
    e.response?.data?.message || e.response?.data?.error || e.message || ''
  const what = `Neigung ${o.angle}°, Azimut ${o.aspect}° (${roofsWith(o)}), Standort ${project.location.lat}/${project.location.lon}, Wetterjahr ${project.weatherYear}, Verluste ${project.settings.systemLossPercent} %`
  if (status === 429)
    return 'PVGIS: zu viele Anfragen. Bitte eine Minute warten und erneut versuchen.'
  if (status >= 500 || !status)
    return `PVGIS ist nicht erreichbar (${status || 'keine Verbindung'}). ${reason}`
  return `PVGIS lehnt die Anfrage ab (${status}): ${reason}. Betroffen: ${what}.`
}

async function fetchGeneration() {
  const missing = allOrientations(project).filter(
    (o) => !generationCache.has(generationKey(o)),
  )
  await Promise.all(
    missing.map(async (o) => {
      let data
      try {
        data = await relayRequest(
          buildPvgisUrl({
            lat: project.location.lat,
            lon: project.location.lon,
            loss: project.settings.systemLossPercent,
            year: project.weatherYear,
            angle: o.angle,
            aspect: o.aspect,
            peakpower: 1,
          }),
        )
      } catch (e) {
        throw new Error(pvgisErrorText(e, o))
      }
      const hourly = shiftUtcToGermanTime(
        normalizeHourlyRadiation(data.outputs.hourly),
        project.weatherYear,
      )
      generationCache.set(
        generationKey(o),
        Float64Array.from(dayTimes.value, (key) => hourly[key]?.P ?? 0),
      )
    }),
  )
  return Object.fromEntries(
    allOrientations(project).map((o) => [
      o.key,
      generationCache.get(generationKey(o)),
    ]),
  )
}

/* ---------- evaluation ---------- */

let worker = null
let runId = 0

const ready = computed(() => {
  if (
    !Number.isFinite(project.location.lat) ||
    !Number.isFinite(project.location.lon)
  )
    return 'Bitte zuerst den Standort festlegen.'
  if (!project.systems.length)
    return 'Lege eine Bestandsanlage oder eine mögliche Anlage an.'
  return ''
})

async function evaluate() {
  if (ready.value) {
    result.value = null
    status.value = 'idle'
    return
  }
  const id = ++runId
  error.value = ''
  try {
    status.value = 'pvgis'
    const generation = await fetchGeneration()
    if (id !== runId) return
    status.value = 'running'
    progress.value = { done: 0, total: 0 }
    worker?.terminate()
    worker = new Worker(
      new URL('../functions/scenarios/scenarios.worker.js', import.meta.url),
      { type: 'module' },
    )
    const current = worker
    const data = await new Promise((resolve, reject) => {
      current.onmessage = ({ data }) => {
        if (data.progress) progress.value = data.progress
        else if (data.error) reject(new Error(data.error))
        else resolve(data.result)
      }
      current.onerror = (event) =>
        reject(new Error(event.message || 'Berechnung fehlgeschlagen'))
      current.postMessage({
        project: JSON.parse(JSON.stringify(project)),
        generation,
        consumption: consumptionData.value.values,
        dayTimes: dayTimes.value,
      })
    })
    current.terminate()
    if (id !== runId) return
    result.value = data
    status.value = 'done'
  } catch (e) {
    if (id !== runId) return
    status.value = 'error'
    error.value = e.message || String(e)
  }
}

let evaluateTimer
const scheduleEvaluate = () => {
  clearTimeout(evaluateTimer)
  evaluateTimer = setTimeout(evaluate, 700)
}

watch(
  project,
  () => {
    if (!loaded.value) return
    save()
    scheduleEvaluate()
  },
  { deep: true },
)
watch(loaded, (value) => value && scheduleEvaluate())

/* ---------- import / export ---------- */

function exportProject() {
  const blob = new Blob([JSON.stringify(toRaw(project), null, 2)], {
    type: 'application/json',
  })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = `pvtools-szenarien-${new Date().toISOString().slice(0, 10)}.json`
  a.click()
  URL.revokeObjectURL(url)
}

/** hourly consumption (measured/estimated) and PV per system as CSV file */
/** simulates the current scenario hour by hour in a separate worker */
const simulateHourly = (generation) =>
  new Promise((resolve, reject) => {
    const hourlyWorker = new Worker(
      new URL('../functions/scenarios/scenarios.worker.js', import.meta.url),
      { type: 'module' },
    )
    hourlyWorker.onmessage = ({ data }) => {
      hourlyWorker.terminate()
      data.error ? reject(new Error(data.error)) : resolve(data.result)
    }
    hourlyWorker.onerror = (event) => {
      hourlyWorker.terminate()
      reject(new Error(event.message || 'Berechnung fehlgeschlagen'))
    }
    hourlyWorker.postMessage({
      mode: 'hourly',
      project: JSON.parse(JSON.stringify(project)),
      generation,
      consumption: consumptionData.value.values,
      dayTimes: dayTimes.value,
    })
  })

async function exportHourly() {
  let generation = null
  let simulated = null
  if (!ready.value) {
    generation = await fetchGeneration()
    simulated = await simulateHourly(generation)
  }
  const csv = buildHourlyCsv({
    simulated,
    project,
    dayTimes: dayTimes.value,
    consumption: consumptionData.value.values,
    estimated: consumptionData.value.estimated,
    generation,
  })
  const blob = new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = `pvtools-stundenwerte-${project.weatherYear}.csv`
  a.click()
  URL.revokeObjectURL(url)
}

function importProject(text) {
  const data = JSON.parse(text)
  if (!data || !Array.isArray(data.systems))
    throw new Error('Das ist keine PVTools-Szenario-Datei.')
  replaceProject(data)
}

async function findLocation(query) {
  const found = await geocode(query)
  if (!found) throw new Error('Adresse nicht gefunden.')
  project.location = {
    lat: Number(found.lat),
    lon: Number(found.lon),
    name: found.shortName,
  }
}

export function useScenarios() {
  load()
  return {
    project,
    storage,
    haAvailable,
    status,
    progress,
    error,
    result,
    ready,
    consumptionReport: computed(() => consumptionData.value.report),
    importCsv,
    haStatisticIds,
    loadHomeAssistant,
    exportProject,
    exportHourly,
    importProject,
    findLocation,
    evaluate,
  }
}
