<template>
  <StepCard
    step="02"
    title="Verbrauch"
    subtitle="Gemessen, wo möglich, sonst geschätzt (und so gekennzeichnet)"
  >
    <SegmentedControl
      v-model="project.consumption.source"
      :options="sources"
      class="mb-4"
    />

    <!-- Home Assistant -->
    <div v-if="project.consumption.source === 'ha'" class="space-y-3">
      <p
        v-if="!haAvailable"
        class="rounded-lg bg-surface-2 p-3 text-xs text-muted"
      >
        Home Assistant ist nicht verbunden. Das klappt automatisch, wenn PVTools
        als Home-Assistant-Add-on läuft. Bis dahin: CSV-Datei oder Jahreswert.
      </p>
      <template v-else>
        <p class="text-xs text-muted">
          Wähle die Energie-Sensoren (Langzeitstatistik). Der Hausverbrauch
          ergibt sich aus
          <span class="font-mono text-ink"
            >Netzbezug − Einspeisung + PV-Erzeugung + Entladung − Ladung</span
          >, oder du nimmst direkt einen Verbrauchssensor.
        </p>
        <div
          v-for="(sensor, index) in project.consumption.ha.sensors"
          :key="index"
          class="grid grid-cols-[1fr_auto_auto] items-center gap-2"
        >
          <select v-model="sensor.id" class="input font-sans text-xs">
            <option value="">– Sensor wählen –</option>
            <option v-for="s in statisticIds" :key="s.id" :value="s.id">
              {{ s.name }} ({{ s.id }}, {{ s.unit }})
            </option>
          </select>
          <select
            v-model="sensor.role"
            class="input w-44 font-sans text-xs"
            @change="sensor.sign = roleSign(sensor.role)"
          >
            <option v-for="r in ROLES" :key="r.value" :value="r.value">
              {{ r.sign > 0 ? '+' : '−' }} {{ r.label }}
            </option>
          </select>
          <button
            type="button"
            class="rounded-md p-1.5 text-muted hover:text-grid"
            title="Entfernen"
            @click="project.consumption.ha.sensors.splice(index, 1)"
          >
            <Trash2 class="h-4 w-4" />
          </button>
        </div>
        <div class="flex flex-wrap items-end gap-3">
          <button type="button" class="btn-ghost text-xs" @click="addSensor">
            <Plus class="h-3.5 w-3.5" /> Sensor
          </button>
          <NumberField
            v-model="project.consumption.ha.days"
            label="Zeitraum"
            unit="Tage"
            :min="7"
            :max="1098"
            :step="1"
            class="w-32"
            hint="Wie weit zurück die Statistik gelesen wird. Mindestens ein Jahr ist ideal, sonst werden Monate geschätzt."
          />
          <button
            type="button"
            class="btn-primary ml-auto text-xs"
            :disabled="busy"
            @click="loadHa"
          >
            <RefreshCw
              class="h-3.5 w-3.5"
              :class="busy ? 'animate-spin' : ''"
            />
            Daten aus Home Assistant laden
          </button>
        </div>
        <p v-if="statisticError" class="text-xs text-grid">
          {{ statisticError }}
        </p>
      </template>
    </div>

    <!-- CSV -->
    <div v-if="project.consumption.source === 'csv'" class="space-y-2">
      <p class="text-xs text-muted">
        Stundenwerte in Wh mit den Spalten
        <span class="font-mono">Datetime</span> und
        <span class="font-mono">Power</span>, wie im Rechner. Lücken werden
        geschätzt.
      </p>
      <input
        type="file"
        accept=".csv,text/csv,text/plain"
        class="block w-full text-xs file:mr-3 file:rounded-md file:border-0 file:bg-brand-soft file:px-3 file:py-1.5 file:text-brand"
        @change="loadCsv"
      />
    </div>

    <p
      v-if="message"
      class="mt-2 text-xs"
      :class="messageError ? 'text-grid' : 'text-brand'"
    >
      {{ message }}
    </p>

    <NumberField
      v-model="project.consumption.yearlyKwh"
      :label="
        project.consumption.source === 'yearly'
          ? 'Jahresverbrauch'
          : 'Jahresverbrauch (nur falls kaum Messwerte)'
      "
      unit="kWh"
      :min="0"
      :step="100"
      class="mt-4"
    />

    <!-- transparency -->
    <div class="mt-4 rounded-lg border border-line p-3">
      <div class="mb-2 flex items-baseline justify-between gap-2">
        <span class="label-mono">Datenbasis Verbrauch</span>
        <span class="num text-sm font-semibold"
          >{{ num(report.totalKwh, 0) }} kWh/Jahr</span
        >
      </div>
      <div class="mb-2 flex h-2 overflow-hidden rounded-full bg-surface-2">
        <div
          class="bg-brand"
          :style="{ width: Math.max(0, 100 - report.estimatedShare) + '%' }"
        />
        <div
          class="estimated"
          :style="{ width: report.estimatedShare + '%' }"
        />
      </div>
      <p class="num text-xs">
        <span class="text-brand"
          >■ gemessen
          {{ pct(Math.max(0, 100 - report.estimatedShare), 0) }}</span
        >
        ({{ num(report.measuredHours) }} h) ·
        <span class="text-pv"
          >■ geschätzt {{ pct(report.estimatedShare, 0) }}</span
        >
        ({{ num(report.estimatedHours) }} h)
      </p>
      <p class="mt-1 text-xs text-muted">{{ report.method }}</p>
      <p v-if="measured" class="mt-1 text-xs text-muted">
        Quelle:
        {{
          measured.source === 'ha'
            ? 'Home Assistant'
            : measured.fileName || 'CSV'
        }}, {{ formatDatetime(measured.first) }} bis
        {{ formatDatetime(measured.last) }}
        <template v-if="measured.incomplete">
          · {{ num(measured.incomplete) }} Stunden unvollständig (nicht alle
          Sensoren) → geschätzt
        </template>
        <template v-if="measured.negative">
          · {{ num(measured.negative) }} Stunden mit negativem Verbrauch
          (Sensoren passen nicht zusammen) → geschätzt
        </template>
        <template v-if="measured.sensors">
          · Formel: {{ measured.sensors.join(' ') }}
        </template>
      </p>
      <div class="mt-3 grid grid-cols-12 items-end gap-1" style="height: 64px">
        <div
          v-for="m in report.months"
          :key="m.month"
          class="flex h-full flex-col justify-end"
          :title="`${MONTHS[m.month - 1]}: ${num(m.measuredKwh)} kWh gemessen, ${num(m.estimatedKwh)} kWh geschätzt`"
        >
          <div
            class="estimated rounded-t-sm"
            :style="{ height: barHeight(m.estimatedKwh) }"
          />
          <div
            class="bg-brand"
            :class="m.estimatedKwh ? '' : 'rounded-t-sm'"
            :style="{ height: barHeight(m.measuredKwh) }"
          />
        </div>
      </div>
      <div
        class="mt-1 grid grid-cols-12 gap-1 text-center font-mono text-[10px] text-muted"
      >
        <span v-for="(name, i) in MONTHS" :key="i">{{ name[0] }}</span>
      </div>
    </div>
  </StepCard>
</template>

<script setup>
import { computed, ref, watch } from 'vue'
import { Plus, RefreshCw, Trash2 } from 'lucide-vue-next'

import { formatDatetime } from '../../functions/consumptionImport.js'
import { useScenarios } from '../../composables/useScenarios.js'
import { num, pct } from '../../lib/format.js'
import NumberField from '../ui/NumberField.vue'
import SegmentedControl from '../ui/SegmentedControl.vue'
import StepCard from '../ui/StepCard.vue'

const {
  project,
  haAvailable,
  consumptionReport: report,
  importCsv,
  haStatisticIds,
  loadHomeAssistant,
} = useScenarios()

const MONTHS = [
  'Jan',
  'Feb',
  'Mär',
  'Apr',
  'Mai',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Okt',
  'Nov',
  'Dez',
]
const ROLES = [
  { value: 'import', label: 'Netzbezug', sign: 1 },
  { value: 'export', label: 'Einspeisung', sign: -1 },
  { value: 'pv', label: 'PV-Erzeugung', sign: 1 },
  { value: 'discharge', label: 'Speicher-Entladung', sign: 1 },
  { value: 'charge', label: 'Speicher-Ladung', sign: -1 },
  { value: 'consumption', label: 'Verbrauch direkt', sign: 1 },
]
const roleSign = (role) => ROLES.find((r) => r.value === role)?.sign ?? 1

const sources = [
  { value: 'yearly', label: 'Jahreswert' },
  { value: 'csv', label: 'CSV-Datei' },
  { value: 'ha', label: 'Home Assistant' },
]

const measured = computed(() =>
  project.consumption.source !== 'yearly' &&
  project.consumption.measured?.source === project.consumption.source
    ? project.consumption.measured
    : null,
)

const maxMonth = computed(() =>
  Math.max(
    1,
    ...report.value.months.map((m) => m.measuredKwh + m.estimatedKwh),
  ),
)
const barHeight = (value) => `${(value / maxMonth.value) * 100}%`

const message = ref('')
const messageError = ref(false)
const busy = ref(false)
const statisticIds = ref([])
const statisticError = ref('')

const show = (text, isError = false) => {
  message.value = text
  messageError.value = isError
}

watch(
  () => [project.consumption.source, haAvailable.value],
  async ([source, available]) => {
    if (source !== 'ha' || !available || statisticIds.value.length) return
    try {
      statisticIds.value = await haStatisticIds()
      statisticError.value = ''
    } catch (e) {
      statisticError.value = e.message
    }
  },
  { immediate: true },
)

const addSensor = () =>
  project.consumption.ha.sensors.push({ id: '', role: 'import', sign: 1 })

const loadHa = async () => {
  busy.value = true
  try {
    const result = await loadHomeAssistant()
    show(`${num(result.measured.size)} Stunden aus Home Assistant übernommen.`)
  } catch (e) {
    show(e.message, true)
  } finally {
    busy.value = false
  }
}

const loadCsv = async (event) => {
  const file = event.target.files?.[0]
  if (!file) return
  try {
    const analysis = importCsv(await file.text(), file.name)
    show(
      `${num(analysis.stats.records)} Stundenwerte übernommen${analysis.warnings?.length ? ' · ' + analysis.warnings.join(' ') : ''}`,
    )
  } catch (e) {
    show(e.message, true)
  }
  event.target.value = ''
}
</script>

<style scoped>
.estimated {
  background: repeating-linear-gradient(
    -45deg,
    #f5a524,
    #f5a524 3px,
    color-mix(in srgb, #f5a524 45%, transparent) 3px,
    color-mix(in srgb, #f5a524 45%, transparent) 6px
  );
}
</style>
