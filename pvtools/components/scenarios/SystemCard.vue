<template>
  <details
    class="card overflow-hidden"
    :class="isOption && !item.active ? 'opacity-80' : ''"
    :open="open"
  >
    <summary
      class="flex cursor-pointer list-none items-center gap-3 px-4 py-3 select-none"
    >
      <button
        v-if="isOption"
        type="button"
        role="switch"
        :aria-checked="item.active"
        :title="
          item.active
            ? 'Im Szenario (klicken zum Deaktivieren)'
            : 'Nicht im Szenario (klicken zum Aktivieren)'
        "
        class="relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition"
        :class="item.active ? 'bg-brand' : 'bg-line'"
        :disabled="blocked"
        @click.prevent.stop="item.active = !item.active"
      >
        <span
          class="inline-block h-5 w-5 rounded-full bg-white shadow transition"
          :class="item.active ? 'translate-x-5' : 'translate-x-0.5'"
        />
      </button>
      <component :is="icon" class="h-5 w-5 shrink-0" :class="iconClass" />
      <div class="min-w-0 flex-1">
        <div class="truncate text-sm font-semibold">
          {{ item.name || 'Ohne Name' }}
          <span v-if="targetName" class="font-normal text-muted">
            → {{ targetName }}
          </span>
        </div>
        <div class="num truncate text-xs text-muted">{{ summary }}</div>
        <div v-if="blocked" class="text-xs text-grid">
          Wirkt erst, wenn „{{ targetName }}“ aktiv ist.
        </div>
      </div>
      <span v-if="isOption" class="num text-sm font-semibold">
        {{ eur(item.cost) }}
      </span>
      <ChevronDown class="chevron h-4 w-4 shrink-0 text-muted transition" />
    </summary>

    <div class="space-y-4 border-t border-line px-4 py-4">
      <div class="grid gap-3 sm:grid-cols-2">
        <label class="block">
          <span class="mb-1 block text-xs font-medium text-muted">Name</span>
          <input v-model="item.name" class="input font-sans" type="text" />
        </label>
        <label v-if="kind === 'extension'" class="block">
          <span class="mb-1 block text-xs font-medium text-muted"
            >erweitert die Anlage</span
          >
          <select v-model="item.systemId" class="input font-sans">
            <option v-for="s in systems" :key="s.id" :value="s.id">
              {{ s.name }}{{ s.kind === 'option' ? ' (mögliche Anlage)' : '' }}
            </option>
          </select>
        </label>
      </div>

      <!-- roofs -->
      <div>
        <div class="mb-2 flex items-center justify-between">
          <span class="label-mono">{{
            kind === 'extension'
              ? 'Zusätzliche Module'
              : 'Dachflächen / Modulfelder'
          }}</span>
          <button
            type="button"
            class="text-xs text-brand hover:underline"
            @click="addRoof"
          >
            + Fläche
          </button>
        </div>
        <p v-if="!item.roofs.length" class="text-xs text-muted">
          Keine Module{{
            kind === 'extension' ? ' (z. B. reine Speicher-Erweiterung)' : ''
          }}.
        </p>
        <div
          v-for="(roof, index) in item.roofs"
          :key="roof.id"
          class="mb-2 grid grid-cols-[auto_1fr_auto] items-end gap-2 rounded-lg border border-line bg-surface-2 p-2"
        >
          <CompassBadge :aspect="roof.aspect" :size="40" class="mb-0.5" />
          <div class="grid grid-cols-2 gap-2">
            <label class="col-span-2 block">
              <span class="mb-1 block text-xs font-medium text-muted"
                >Bezeichnung</span
              >
              <input
                v-model="roof.name"
                class="input font-sans"
                type="text"
                :placeholder="azimuthName(roof.aspect) + '-Dach'"
              />
            </label>
            <NumberField
              v-model="roof.kwp"
              label="Leistung"
              unit="kWp"
              :min="0"
              step="0.01"
            />
            <NumberField
              v-model="roof.aspect"
              label="Azimut"
              unit="°"
              :min="-180"
              :max="180"
              :step="1"
              hint="0° = Süden, -90° = Osten, 90° = Westen, ±180° = Norden"
            />
            <NumberField
              v-model="roof.angle"
              label="Neigung"
              unit="°"
              :min="0"
              :max="90"
              :step="1"
              hint="0° = waagerecht, 90° = senkrecht (Fassade, Balkon)"
            />
          </div>
          <button
            type="button"
            class="mb-1 rounded-md p-1.5 text-muted hover:bg-surface hover:text-grid"
            title="Fläche entfernen"
            @click="item.roofs.splice(index, 1)"
          >
            <Trash2 class="h-4 w-4" />
          </button>
        </div>
      </div>

      <!-- technology -->
      <div class="grid grid-cols-2 gap-3">
        <NumberField
          v-model="item.inverterKw"
          :label="
            kind === 'extension'
              ? 'Wechselrichter danach'
              : 'Wechselrichter (AC)'
          "
          unit="kW"
          :min="0"
          step="0.1"
          :hint="
            kind === 'extension'
              ? 'Neue AC-Leistung des Wechselrichters nach der Erweiterung. 0 = bleibt wie bisher.'
              : 'Maximale AC-Leistung. Mehr Modulleistung wird abgeregelt. 0 = keine Grenze.'
          "
        />
        <NumberField
          v-if="kind !== 'extension'"
          v-model="item.feedInLimitKw"
          label="Max. Einspeisung"
          unit="kW"
          :min="0"
          step="0.1"
          hint="Begrenzung der Einspeisung dieser Anlage (z. B. 60-%-Regel, Nulleinspeisung = sehr kleiner Wert). 0 = keine Grenze."
        />
        <NumberField
          v-model="item.batteryKwh"
          :label="kind === 'extension' ? 'Speicher zusätzlich' : 'Speicher'"
          unit="kWh"
          :min="0"
          step="0.1"
          hint="Nutzbare Kapazität"
        />
        <NumberField
          v-model="item.batteryPowerKw"
          :label="
            kind === 'extension' ? 'Speicherleistung zus.' : 'Speicherleistung'
          "
          unit="kW"
          :min="0"
          step="0.1"
          hint="Maximale Lade- und Entladeleistung. 0 = keine Grenze."
        />
        <label v-if="kind !== 'extension'" class="col-span-2 block">
          <span
            class="mb-1 flex items-center gap-1 text-xs font-medium text-muted"
          >
            Speicher-Betrieb
          </span>
          <select v-model="item.batteryMode" class="input font-sans text-xs">
            <option value="shared">
              Zusammengeschlossen: lädt Überschuss aller Anlagen (regelt auf
              Netzzähler)
            </option>
            <option value="own">
              Eigener Speicher: lädt nur Überschuss dieser Anlage
            </option>
          </select>
        </label>
      </div>

      <div class="grid grid-cols-2 gap-3">
        <NumberField
          v-if="kind !== 'extension'"
          v-model="item.feedInTariffCt"
          label="Einspeisevergütung"
          unit="ct/kWh"
          :min="0"
          step="0.01"
        />
        <template v-if="kind !== 'extension'">
          <label class="block">
            <span
              class="mb-1 flex items-center gap-1 text-xs font-medium text-muted"
            >
              Vergütung ändert sich ab
            </span>
            <input
              class="input"
              type="number"
              step="1"
              min="2000"
              max="2100"
              placeholder="nie"
              :value="item.tariffChangeYear ?? ''"
              @input="
                item.tariffChangeYear =
                  $event.target.value === ''
                    ? null
                    : $event.target.valueAsNumber
              "
            />
          </label>
          <NumberField
            v-if="item.tariffChangeYear"
            v-model="item.tariffAfterCt"
            label="Vergütung danach"
            unit="ct/kWh"
            :min="0"
            step="0.01"
            hint="z. B. nach Ende der EEG-Vergütung (20 Jahre nach Inbetriebnahme): Marktwert Solar oder 0"
          />
        </template>
        <label v-else class="block">
          <span
            class="mb-1 flex items-center gap-1 text-xs font-medium text-muted"
          >
            Vergütung neue Module
          </span>
          <span class="relative block">
            <input
              class="input pr-16"
              type="number"
              step="0.01"
              min="0"
              placeholder="wie Anlage"
              :value="item.feedInTariffCt ?? ''"
              @input="
                item.feedInTariffCt =
                  $event.target.value === ''
                    ? null
                    : $event.target.valueAsNumber
              "
            />
            <span
              class="pointer-events-none absolute inset-y-0 right-3 flex items-center font-mono text-xs text-muted"
              >ct/kWh</span
            >
          </span>
        </label>
        <template v-if="isOption">
          <NumberField
            v-model="item.cost"
            label="Kosten (einmalig)"
            unit="€"
            :min="0"
            :step="1"
          />
          <NumberField
            v-model="item.yearlyCost"
            label="Laufende Kosten"
            unit="€/Jahr"
            :min="0"
            :step="1"
            hint="z. B. Versicherung, Wartung, Zählergebühr"
          />
        </template>
      </div>

      <div class="flex flex-wrap gap-2 pt-1">
        <button
          type="button"
          class="btn-ghost text-xs"
          @click="$emit('duplicate')"
        >
          <Copy class="h-3.5 w-3.5" /> Duplizieren
        </button>
        <button
          v-if="kind !== 'extension'"
          type="button"
          class="btn-ghost text-xs"
          @click="$emit('extend')"
        >
          <Plus class="h-3.5 w-3.5" /> Erweiterung anlegen
        </button>
        <button
          type="button"
          class="btn-ghost ml-auto text-xs hover:text-grid"
          @click="confirmRemove"
        >
          <Trash2 class="h-3.5 w-3.5" /> Löschen
        </button>
      </div>
    </div>
  </details>
</template>

<script setup>
import { computed } from 'vue'
import {
  BatteryCharging,
  ChevronDown,
  Copy,
  Plus,
  Sun,
  SunMedium,
  Trash2,
} from 'lucide-vue-next'

import { azimuthName, eur, num } from '../../lib/format.js'
import CompassBadge from '../ui/CompassBadge.vue'
import NumberField from '../ui/NumberField.vue'
import { newRoof } from '../../functions/scenarios/model.js'

const props = defineProps({
  item: { type: Object, required: true },
  kind: { type: String, required: true }, // existing | option | extension
  systems: { type: Array, default: () => [] },
  open: { type: Boolean, default: false },
})
const emit = defineEmits(['remove', 'duplicate', 'extend'])

const isOption = computed(() => props.kind !== 'existing')
const target = computed(() =>
  props.kind === 'extension'
    ? props.systems.find((s) => s.id === props.item.systemId)
    : null,
)
const targetName = computed(() => target.value?.name || '')
const blocked = computed(
  () => target.value?.kind === 'option' && !target.value.active,
)

const icon = computed(() =>
  props.kind === 'extension'
    ? props.item.roofs.length
      ? SunMedium
      : BatteryCharging
    : Sun,
)
const iconClass = computed(() =>
  props.kind === 'existing' ? 'text-pv' : 'text-accent',
)

const kwp = computed(() =>
  props.item.roofs.reduce((sum, roof) => sum + (Number(roof.kwp) || 0), 0),
)
const summary = computed(() => {
  const parts = []
  if (kwp.value)
    parts.push(
      `${props.kind === 'extension' ? '+' : ''}${num(kwp.value, 2)} kWp`,
    )
  if (props.item.inverterKw > 0)
    parts.push(`WR ${num(props.item.inverterKw, 1)} kW`)
  if (props.item.batteryKwh > 0)
    parts.push(
      `${props.kind === 'extension' ? '+' : ''}${num(props.item.batteryKwh, 1)} kWh Speicher`,
    )
  if (props.kind !== 'extension')
    parts.push(`${num(props.item.feedInTariffCt, 2)} ct/kWh`)
  return parts.join(' · ') || 'noch leer'
})

const addRoof = () =>
  props.item.roofs.push(newRoof({ kwp: props.kind === 'extension' ? 2 : 5 }))

const confirmRemove = () => {
  if (confirm(`„${props.item.name}“ wirklich löschen?`)) emit('remove')
}
</script>

<style scoped>
details[open] .chevron {
  transform: rotate(180deg);
}
summary::-webkit-details-marker {
  display: none;
}
</style>
