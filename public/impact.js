const DAY_SECONDS = 86400
const WEEK_SECONDS = 604800
const CSV_UNIT = 512
const JUMP_DAYS = [7, 30, 365]

const UNLOCK_MILESTONES = [
  { days: 7, label: '7 dní (společný podpis)' },
  { days: 30, label: '30 dní (vlastník sám)' },
  { days: 365, label: '365 dní (kontakt sám)' },
]

const TEXTS = {
  activation: 'Sejf se automaticky aktivuje. Začne běžet lhůta pro výběr.',
  reminder: 'Bude potřeba potvrdit aktivitu.',
  unknown: 'Sejf je teď nedostupný, dopad posunu času nejde ověřit.',
}

function isInteger(value) {
  return typeof value === 'number' && Number.isSafeInteger(value)
}

function relativeDelay(days) {
  return Math.ceil((days * DAY_SECONDS) / CSV_UNIT) * CSV_UNIT
}

function resolveTarget(state, focusId, action, day) {
  if (!state || typeof state !== 'object' || Array.isArray(state)) {
    throw new Error('Neplatný stav časovače.')
  }
  if (!isInteger(state.time)) {
    throw new Error('Neplatný čas stavu.')
  }
  if (!Array.isArray(state.vaults)) {
    throw new Error('Chybí seznam sejfů.')
  }

  const focus = state.vaults.find((vault) => vault && typeof vault === 'object' && vault.id === focusId)
  if (!focus) {
    throw new Error('Výchozí sejf nebyl nalezen.')
  }

  let target
  if (action === 'miss') {
    if (!isInteger(focus.due)) {
      throw new Error('Cíl posunu času není platný.')
    }
    target = focus.due
  } else if (action === 'expire') {
    if (!isInteger(focus.due)) {
      throw new Error('Cíl posunu času není platný.')
    }
    target = focus.due + WEEK_SECONDS
  } else if (action === 'jump') {
    if (!JUMP_DAYS.includes(day)) {
      throw new Error('Posun lze jen o 7, 30 nebo 365 dní.')
    }
    if (!isInteger(focus.base)) {
      throw new Error('Cíl posunu času není platný.')
    }
    target = focus.base + relativeDelay(day)
  } else {
    throw new Error('Neznámá akce posunu času.')
  }

  if (!isInteger(target) || target <= state.time) {
    throw new Error('Cíl posunu času není platný.')
  }

  return target
}

function unlockText(opened) {
  if (opened.length === 1) {
    return `Otevře se výběr po lhůtě ${opened[0].label}.`
  }
  const oldest = opened[0]
  const latest = opened[opened.length - 1]
  return `Otevřou se další možnosti výběru. Nejkratší lhůta je ${oldest.label}, nejdelší ${latest.label}.`
}

export function previewImpact(state, focusId, action, day) {
  const target = resolveTarget(state, focusId, action, day)
  const now = state.time
  const rows = []

  for (const vault of state.vaults) {
    if (!vault || typeof vault !== 'object' || vault.id === focusId) continue

    const name = typeof vault.name === 'string' ? vault.name : 'Sejf'

    if (vault.unavailable === true) {
      rows.push({
        id: vault.id,
        name,
        kind: 'unknown',
        text: TEXTS.unknown,
      })
      continue
    }

    if (vault.stage === 'locked') {
      if (!isInteger(vault.due)) continue

      const reminderAt = vault.due
      const autoAt = reminderAt + WEEK_SECONDS
      const autoCrossed = isInteger(autoAt) && now < autoAt && autoAt <= target
      const reminderCrossed = now < reminderAt && reminderAt <= target

      if (autoCrossed) {
        rows.push({
          id: vault.id,
          name,
          kind: 'activation',
          text:
            TEXTS.activation +
            (target >= autoAt + relativeDelay(30)
              ? ' Vlastník už bude moct vybírat sám.'
              : target >= autoAt + relativeDelay(7)
                ? ' Výběr se otevře pro oba společně.'
                : ''),
        })
      } else if (reminderCrossed) {
        rows.push({
          id: vault.id,
          name,
          kind: 'reminder',
          text: TEXTS.reminder,
        })
      }
      continue
    }

    if (vault.stage === 'active') {
      if (!isInteger(vault.base)) continue

      const opened = UNLOCK_MILESTONES.filter((milestone) => {
        const at = vault.base + relativeDelay(milestone.days)
        return isInteger(at) && now < at && at <= target
      })
      if (opened.length === 0) continue

      rows.push({
        id: vault.id,
        name,
        kind: 'unlock',
        text: unlockText(opened),
      })
    }
  }

  return { target, rows }
}
