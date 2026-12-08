<template>
  <section class="space-y-4">
    <!-- status -->
    <div v-if="ready" class="card p-5 text-sm text-muted">{{ ready }}</div>
    <div
      v-else-if="status === 'pvgis' || status === 'running'"
      class="card flex items-center gap-3 p-4 text-sm"
    >
      <Loader2 class="h-4 w-4 animate-spin text-brand" />
      <span v-if="status === 'pvgis'">Lade Erzeugungsdaten von PVGIS …</span>
      <span v-else>
        Rechne Szenarien … {{ progress.done }}/{{ progress.total || '?' }}
      </span>
    </div>
    <div
      v-if="status === 'error'"
      class="card border-grid/50 p-4 text-sm text-grid"
    >
      {{ error }}
      <button type="button" class="ml-2 underline" @click="evaluate">
        nochmal
      </button>
    </div>

    <template v-if="result && !ready">
      <!-- scenario vs. existing -->
      <div class="card p-4 sm:p-5">
        <h2 class="mb-1 font-display text-base font-semibold">
          {{ scenario ? 'Szenario gegenüber Bestand' : 'Bestand' }}
        </h2>
        <p class="mb-4 text-xs text-muted">
          <template v-if="scenario"> Aktiv: {{ activeNames || '–' }} </template>
          <template v-else>
            Noch keine Option aktiv. Schalte unten Optionen ein oder nimm einen
            Vorschlag aus „Bester nächster Schritt“.
          </template>
        </p>

        <div v-if="scenario" class="mb-4 grid grid-cols-2 gap-3 sm:grid-cols-5">
          <Kpi label="Investition" :value="eur(scenario.cost)" />
          <Kpi
            label="Mehrertrag 1. Jahr"
            :value="eur(scenario.firstYear)"
            :tone="tone(scenario.firstYear)"
          />
          <Kpi label="Amortisation" :value="years(scenario.payback)" />
          <Kpi
            label="Rendite"
            :value="irrText(scenario.irr)"
            :tone="tone(scenario.irr)"
          />
          <Kpi
            :label="`Gewinn ${scenario.years} J.`"
            :value="eur(scenario.totalGain)"
            :tone="tone(scenario.totalGain)"
          />
        </div>

        <div class="overflow-x-auto">
          <table class="w-full text-sm">
            <thead>
              <tr class="label-mono text-left">
                <th class="py-1 pr-3 font-normal"></th>
                <th class="py-1 pr-3 text-right font-normal">Bestand</th>
                <th v-if="scenario" class="py-1 pr-3 text-right font-normal">
                  Szenario
                </th>
                <th v-if="scenario" class="py-1 text-right font-normal">
                  Differenz
                </th>
              </tr>
            </thead>
            <tbody class="num whitespace-nowrap">
              <tr
                v-for="row in compareRows"
                :key="row.label"
                class="border-t border-line"
              >
                <td class="py-1.5 pr-3 font-sans text-muted">
                  {{ row.label }}
                </td>
                <td class="py-1.5 pr-3 text-right">
                  {{ row.format(row.get(base)) }}
                </td>
                <td v-if="scenario" class="py-1.5 pr-3 text-right">
                  {{ row.format(row.get(current)) }}
                </td>
                <td
                  v-if="scenario"
                  class="py-1.5 text-right"
                  :class="diffClass(row, row.get(current) - row.get(base))"
                >
                  {{ signed(row.get(current) - row.get(base), row.format) }}
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>

      <!-- best next step -->
      <div class="card p-4 sm:p-5">
        <div class="mb-3 flex flex-wrap items-center gap-3">
          <div class="flex-1">
            <h2 class="font-display text-base font-semibold">
              Bester nächster Schritt
            </h2>
            <p class="text-xs text-muted">
              Jede noch nicht aktive Option, zusätzlich zum
              {{ scenario ? 'aktuellen Szenario' : 'Bestand' }} gerechnet.
            </p>
          </div>
          <SegmentedControl
            v-model="sortBy"
            :options="sortOptions"
            class="!w-auto"
          />
        </div>
        <p v-if="!ranked.length" class="text-sm text-muted">
          Keine weiteren Optionen. Lege unten mögliche Anlagen oder
          Erweiterungen an.
        </p>
        <div v-else class="overflow-x-auto">
          <table class="w-full text-sm">
            <thead>
              <tr class="label-mono text-left">
                <th class="py-1 pr-2 font-normal">#</th>
                <th class="py-1 pr-3 font-normal">Option</th>
                <th class="py-1 pr-3 text-right font-normal">Kosten</th>
                <th class="py-1 pr-3 text-right font-normal">1. Jahr</th>
                <th class="py-1 pr-3 text-right font-normal">Amortisation</th>
                <th class="py-1 pr-3 text-right font-normal">Rendite</th>
                <th class="py-1 pr-3 text-right font-normal">
                  Gewinn {{ settings.years }} J.
                </th>
                <th class="py-1 font-normal"></th>
              </tr>
            </thead>
            <tbody class="num whitespace-nowrap">
              <tr
                v-for="(step, index) in ranked"
                :key="step.id"
                class="border-t border-line"
                :class="index === 0 ? 'bg-brand-soft/50' : ''"
              >
                <td class="py-2 pr-2 text-muted">{{ index + 1 }}</td>
                <td class="py-2 pr-3 font-sans whitespace-normal">
                  {{ step.name }}
                  <div class="text-xs text-muted">
                    {{
                      step.moreGeneration > 0.5
                        ? `+${num(step.moreGeneration)} kWh Erzeugung · `
                        : ''
                    }}−{{ num(step.lessGridImport) }} kWh Netzbezug
                  </div>
                </td>
                <td class="py-2 pr-3 text-right">{{ eur(step.cost) }}</td>
                <td
                  class="py-2 pr-3 text-right"
                  :class="toneClass(step.firstYear)"
                >
                  {{ eur(step.firstYear) }}
                </td>
                <td
                  class="py-2 pr-3 text-right"
                  :class="
                    best.payback === step.id ? 'font-bold text-brand' : ''
                  "
                >
                  {{ years(step.payback) }}
                </td>
                <td
                  class="py-2 pr-3 text-right"
                  :class="
                    best.irr === step.id
                      ? 'font-bold text-brand'
                      : toneClass(step.irr)
                  "
                >
                  {{ irrText(step.irr) }}
                </td>
                <td
                  class="py-2 pr-3 text-right"
                  :class="
                    best.totalGain === step.id
                      ? 'font-bold text-brand'
                      : toneClass(step.totalGain)
                  "
                >
                  {{ eur(step.totalGain) }}
                </td>
                <td class="py-2 text-right">
                  <button
                    type="button"
                    class="btn-ghost px-2 py-1 text-xs"
                    title="Ins Szenario übernehmen"
                    @click="activate(step.ids)"
                  >
                    <Plus class="h-3.5 w-3.5" />
                  </button>
                </td>
              </tr>
            </tbody>
          </table>
          <p class="mt-2 text-xs text-muted">
            Fett: bester Wert je Kennzahl. Amortisation = Jahre, bis der
            Mehrertrag die Kosten gedeckt hat. Rendite = interner Zinsfuß über
            {{ settings.years }} Jahre. Gewinn = Summe der Mehrerträge minus
            Kosten.
          </p>
        </div>
      </div>

      <!-- contributions -->
      <div v-if="result.contributions.length > 1" class="card p-4 sm:p-5">
        <h2 class="mb-1 font-display text-base font-semibold">
          Was jede aktive Option beiträgt
        </h2>
        <p class="mb-3 text-xs text-muted">
          Szenario mit gegenüber ohne diese Option. Die Summe kann vom Szenario
          abweichen, weil sich Optionen gegenseitig beeinflussen (z. B. teilen
          sich zwei Anlagen den Speicher).
        </p>
        <table class="w-full text-sm">
          <tbody class="num whitespace-nowrap">
            <tr
              v-for="step in result.contributions"
              :key="step.id"
              class="border-t border-line"
            >
              <td class="py-1.5 pr-3 font-sans">{{ step.name }}</td>
              <td class="py-1.5 pr-3 text-right">
                {{ eur(step.firstYear) }}/J.
              </td>
              <td class="py-1.5 pr-3 text-right">{{ years(step.payback) }}</td>
              <td class="py-1.5 text-right" :class="toneClass(step.totalGain)">
                {{ eur(step.totalGain) }}
              </td>
            </tr>
          </tbody>
        </table>
      </div>

      <!-- feed-in per system -->
      <div class="card p-4 sm:p-5">
        <h2 class="mb-3 font-display text-base font-semibold">
          Einspeisung je Anlage ({{ scenario ? 'Szenario' : 'Bestand' }})
        </h2>
        <table class="w-full text-sm">
          <thead>
            <tr class="label-mono text-left">
              <th class="py-1 pr-3 font-normal"></th>
              <th class="py-1 pr-3 text-right font-normal">Erzeugung AC</th>
              <th class="py-1 pr-3 text-right font-normal">Einspeisung</th>
              <th class="py-1 pr-3 text-right font-normal">ct/kWh</th>
              <th class="py-1 text-right font-normal">Vergütung 1. Jahr</th>
            </tr>
          </thead>
          <tbody class="num whitespace-nowrap">
            <tr
              v-for="unit in current.units"
              :key="unit.id"
              class="border-t border-line"
            >
              <td class="py-1.5 pr-3 font-sans">{{ unit.name }}</td>
              <td class="py-1.5 pr-3 text-right">{{ kwh(unit.generation) }}</td>
              <td class="py-1.5 pr-3 text-right">{{ kwh(unit.feedIn) }}</td>
              <td class="py-1.5 pr-3 text-right">
                {{ num(unit.tariff * 100, 2) }}
                <div v-if="unit.changeYear" class="text-xs text-muted">
                  ab {{ unit.changeYear }}: {{ num(unit.tariffAfter * 100, 2) }}
                </div>
              </td>
              <td class="py-1.5 text-right">{{ eur(unit.revenue) }}</td>
            </tr>
          </tbody>
        </table>
      </div>
    </template>
  </section>
</template>

<script setup>
import { computed, h, ref } from 'vue'
import { Loader2, Plus } from 'lucide-vue-next'

import { useScenarios } from '../../composables/useScenarios.js'
import { RANKINGS } from '../../functions/scenarios/economics.js'
import { eur, kwh, num, pct, years } from '../../lib/format.js'
import SegmentedControl from '../ui/SegmentedControl.vue'

const { project, result, status, progress, error, ready, evaluate } =
  useScenarios()

const settings = computed(() => project.settings)
const base = computed(() => result.value.base)
const current = computed(() => result.value.current)
const scenario = computed(() => result.value.scenario)

const activeNames = computed(() =>
  [...project.systems, ...project.extensions]
    .filter((item) => result.value.activeIds.includes(item.id))
    .map((item) => item.name)
    .join(', '),
)

const price = computed(() => (Number(settings.value.gridPriceCt) || 0) / 100)
const compareRows = computed(() => [
  {
    label: 'PV-Erzeugung (AC)',
    get: (r) => r.generationAc,
    format: (v) => kwh(v),
    better: 1,
  },
  {
    label: 'Eigenverbrauch',
    get: (r) => r.selfUsed,
    format: (v) => kwh(v),
    better: 1,
  },
  {
    label: 'davon aus Speicher',
    get: (r) => r.selfUsedBattery,
    format: (v) => kwh(v),
    better: 1,
  },
  {
    label: 'Netzbezug',
    get: (r) => r.gridImport,
    format: (v) => kwh(v),
    better: -1,
  },
  {
    label: 'Einspeisung',
    get: (r) => r.feedIn,
    format: (v) => kwh(v),
    better: 1,
  },
  {
    label: 'Abgeregelt (WR + Einspeisegrenze)',
    get: (r) => r.clipped + r.curtailed,
    format: (v) => kwh(v),
    better: -1,
  },
  {
    label: 'Autarkie',
    get: (r) => r.selfSufficiency,
    format: (v) => pct(v),
    better: 1,
  },
  {
    label: 'Eigenverbrauchsquote',
    get: (r) => r.selfUseRate,
    format: (v) => pct(v),
    better: 0,
  },
  {
    label: 'Stromkosten 1. Jahr',
    get: (r) => r.gridImport * price.value,
    format: (v) => eur(v),
    better: -1,
  },
  {
    label: 'Einspeisevergütung 1. Jahr',
    get: (r) => r.feedInRevenue,
    format: (v) => eur(v),
    better: 1,
  },
  {
    label: 'Netto 1. Jahr (Kosten − Vergütung)',
    get: (r) => r.gridImport * price.value - r.feedInRevenue,
    format: (v) => eur(v),
    better: -1,
  },
])

const signed = (value, format) =>
  Math.abs(value) < 0.05
    ? '±0'
    : (value > 0 ? '+' : '−') + format(Math.abs(value))
const diffClass = (row, diff) =>
  Math.abs(diff) < 0.05 || !row.better
    ? 'text-muted'
    : diff * row.better > 0
      ? 'text-brand'
      : 'text-grid'

const tone = (v) =>
  v === null || v === undefined ? '' : v < 0 ? 'bad' : 'good'
const toneClass = (v) =>
  v !== null && v !== undefined && v < 0 ? 'text-grid' : ''
const irrText = (v) => (v === null || v === undefined ? '–' : pct(v, 1))

const sortBy = ref('totalGain')
const sortOptions = Object.entries(RANKINGS).map(([value, r]) => ({
  value,
  label: r.label,
}))
const ranked = computed(() =>
  [...(result.value?.candidates || [])].sort(RANKINGS[sortBy.value].compare),
)
const best = computed(() =>
  Object.fromEntries(
    Object.entries(RANKINGS).map(([key, r]) => {
      const top = [...ranked.value].sort(r.compare)[0]
      return [key, top && (key !== 'irr' || top.irr !== null) ? top.id : null]
    }),
  ),
)

const activate = (ids) => {
  for (const item of [...project.systems, ...project.extensions])
    if (ids.includes(item.id)) item.active = true
}

const Kpi = (props) =>
  h('div', { class: 'rounded-lg bg-surface-2 px-3 py-2' }, [
    h('div', { class: 'label-mono' }, props.label),
    h(
      'div',
      {
        class: [
          'num mt-0.5 text-base font-semibold',
          props.tone === 'bad'
            ? 'text-grid'
            : props.tone === 'good'
              ? 'text-brand'
              : '',
        ],
      },
      props.value,
    ),
  ])
Kpi.props = ['label', 'value', 'tone']
</script>
