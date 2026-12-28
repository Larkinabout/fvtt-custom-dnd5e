import {
  Logger,
  checkEmpty,
  executeMacro,
  getFlag,
  isPrimaryHandler,
  registerMenu as c5eRegisterMenu,
  getSetting,
  registerSetting,
  resetDnd5eConfig,
  resetSetting } from "../utils.js";
import { MODULE } from "../constants.js";
import { ConfigForm } from "../forms/config-form.js";
import { ConfigEditForm } from "../forms/config-edit-form.js";
import { buildBloodied } from "./bloodied.js";
import { configs } from "./registry.js";

/* -------------------------------------------- */
/*  CONSTANTS                                   */
/* -------------------------------------------- */

export const constants = {
  ID: "conditions",
  MENU: {
    KEY: "conditions-menu",
    HINT: "CUSTOM_DND5E.menu.conditions.hint",
    ICON: "fas fa-skull",
    LABEL: "CUSTOM_DND5E.menu.conditions.label",
    NAME: "CUSTOM_DND5E.menu.conditions.name"
  },
  SETTING: {
    ENABLE: {
      KEY: "enable-conditions"
    },
    CONFIG: {
      KEY: "conditions"
    }
  },
  UUID: "Compendium.custom-dnd5e.custom-dnd5e-journals.JournalEntry.B48iqFBddUikMMer.JournalEntryPage.DOx3PrYi19dFzcA1"
};
export const configKey = "conditionTypes";

/**
 * Flag set on effects applied by a condition.
 * @type {string}
 */
const LINKED_EFFECT_FLAG = "linkedEffect";

/**
 * Updates linked effects one actor at a time.
 * @type {Semaphore}
 */
const linkedEffectQueue = new foundry.utils.Semaphore(1);

/* -------------------------------------------- */
/*  FORM CLASSES                                */
/* -------------------------------------------- */

/**
 * Per-condition edit form.
 * @extends ConfigEditForm
 */
class ConditionsEditForm extends ConfigEditForm {
  /**
   * @param {object} args
   */
  constructor(args) {
    super(args);
    this.config = configs.conditions;
  }

  /* -------------------------------------------- */

  static DEFAULT_OPTIONS = {
    id: `${MODULE.ID}-conditions-edit`,
    window: {
      title: "CUSTOM_DND5E.form.conditions.edit.title"
    }
  };

  /* -------------------------------------------- */

  /**
   * Default CSS class applied to field labels.
   * @type {string}
   */
  static LABEL_CLASS = "custom-dnd5e-edit-label-wide";

  /* -------------------------------------------- */

  /**
   * @type {object[]}
   */
  static FIELDS = [
    { legend: "CUSTOM_DND5E.details", fields: [
      { name: "name", type: "text", label: "CUSTOM_DND5E.name", localizeValue: true },
      { name: "img", type: "filePicker", label: "CUSTOM_DND5E.icon" },
      { name: "reference", type: "text", label: "CUSTOM_DND5E.reference",
        hint: "CUSTOM_DND5E.form.conditions.reference.hint" }
    ] },
    { legend: "CUSTOM_DND5E.levels", fields: [
      { name: "levels", type: "number", label: "CUSTOM_DND5E.form.conditions.numberOfLevels.label",
        hint: "CUSTOM_DND5E.form.conditions.numberOfLevels.hint" },
      { name: "reduction.rolls", type: "number", label: "CUSTOM_DND5E.rollsReduction",
        hint: "CUSTOM_DND5E.form.conditions.rollsReduction.hint",
        condition: ({ key }) => key === "exhaustion" },
      { name: "reduction.speed", type: "number", label: "CUSTOM_DND5E.speedReduction",
        hint: "CUSTOM_DND5E.form.conditions.speedReduction.hint",
        condition: ({ key }) => key === "exhaustion" }
    ] },
    { legend: "CUSTOM_DND5E.display", fields: [
      { name: "hud", type: "checkbox", label: "CUSTOM_DND5E.includeOnHud", default: true,
        hint: "CUSTOM_DND5E.form.conditions.hud.hint" },
      { name: "sheet", type: "checkbox", label: "CUSTOM_DND5E.includeOnSheet",
        hint: "CUSTOM_DND5E.form.conditions.sheet.hint" },
      { name: "overlay", type: "checkbox", label: "CUSTOM_DND5E.overlay",
        hint: "CUSTOM_DND5E.form.conditions.overlay.hint" }
    ] },
    { legend: "CUSTOM_DND5E.behaviour", fields: [
      { name: "pseudo", type: "checkbox", label: "CUSTOM_DND5E.pseudo",
        hint: "CUSTOM_DND5E.form.conditions.pseudo.hint" },
      { name: "neverBlockMovement", type: "checkbox", label: "CUSTOM_DND5E.neverBlocksMovement",
        hint: "CUSTOM_DND5E.form.conditions.neverBlockMovement.hint" },
      { name: "special", type: "text", label: "CUSTOM_DND5E.special",
        hint: "CUSTOM_DND5E.form.conditions.special.hint" },
      { name: "riders", type: "multiSelect", label: "CUSTOM_DND5E.riders", choices: "riders",
        hint: "CUSTOM_DND5E.form.conditions.riders.hint" },
      { name: "statuses", type: "multiSelect", label: "CUSTOM_DND5E.statuses", choices: "statuses",
        hint: "CUSTOM_DND5E.form.conditions.statuses.hint" },
      { name: "effectUuids", type: "documentTags", documentType: "ActiveEffect", label: "CUSTOM_DND5E.effects",
        placeholder: "CUSTOM_DND5E.dropHint.effect", hint: "CUSTOM_DND5E.form.conditions.effectUuids.hint" }
    ] },
    { legend: "CUSTOM_DND5E.macros", fields: [
      { name: "macroUuid", type: "macroDrop", label: "CUSTOM_DND5E.macroOnApply",
        hint: "CUSTOM_DND5E.form.conditions.macroUuid.hint" },
      { name: "macroDisabledUuid", type: "macroDrop", label: "CUSTOM_DND5E.macroOnRemove",
        hint: "CUSTOM_DND5E.form.conditions.macroDisabledUuid.hint" }
    ] }
  ];

  /* -------------------------------------------- */

  /**
   * Maximum number of per-level condition rows to render.
   * @type {number}
   */
  static MAX_LEVEL_ROWS = 20;

  /* -------------------------------------------- */

  /**
   * Get the select options for the form.
   * @returns {object} Select options
   */
  _getSelects() {
    const statusEffects = Object.fromEntries(
      CONFIG.statusEffects.map(statusEffect => [statusEffect.id, statusEffect.name])
    );
    return { riders: statusEffects, statuses: statusEffects };
  }

  /* -------------------------------------------- */

  /**
   * Handle form rendering. Renders a conditions multi-select per level inside the Levels
   * fieldset and re-renders the rows when the number of levels changes.
   * @param {object} context
   * @param {object} options
   */
  _onRender(context, options) {
    super._onRender(context, options);

    const levelsInput = this.element.querySelector('input[name$=".levels"]');
    const fieldset = levelsInput?.closest("fieldset");
    if ( !fieldset ) return;

    this.#renderLevelConditionRows(fieldset, levelsInput.value);
    levelsInput.addEventListener("change", () => this.#renderLevelConditionRows(fieldset, levelsInput.value));
  }

  /* -------------------------------------------- */

  /**
   * Render a conditions multi-select per level as direct children of the Levels fieldset,
   * preserving current selections for levels that remain.
   * @param {HTMLElement} fieldset
   * @param {number|string} levels
   */
  #renderLevelConditionRows(fieldset, levels) {
    levels = Math.min(Number(levels) || 0, this.constructor.MAX_LEVEL_ROWS);
    const stored = this._getItemsData()?.[this.key]?.conditions ?? {};
    const choices = this._getSelects()?.riders ?? {};
    const rowClass = "custom-dnd5e-level-condition";

    // Preserve the current selections before rebuilding the rows
    const current = {};
    fieldset.querySelectorAll(`.${rowClass} multi-select`).forEach(multiSelect => {
      const level = multiSelect.getAttribute("name")?.split(".").pop();
      if ( level ) current[level] = multiSelect.value;
    });
    fieldset.querySelectorAll(`.${rowClass}`).forEach(row => row.remove());

    for ( let level = 1; level <= levels; level++ ) {
      const selected = current[level] ?? stored[level] ?? [];
      const options = Object.entries(choices).map(([id, name]) =>
        `<option value="${id}"${selected.includes(id) ? " selected" : ""}>${game.i18n.localize(name)}</option>`
      ).join("");

      const group = document.createElement("div");
      group.classList.add("form-group", rowClass);
      group.innerHTML = `
        <label class="${this.constructor.LABEL_CLASS}">
            ${game.i18n.format("CUSTOM_DND5E.form.conditions.conditionsAtLevel", { level })}
        </label>
        <div class="form-fields">
            <multi-select name="${this.key}.conditions.${level}">${options}</multi-select>
        </div>`;
      fieldset.appendChild(group);
    }
  }

}

/* -------------------------------------------- */

/**
 * Conditions settings menu form.
 * @extends ConfigForm
 */
class ConditionsForm extends ConfigForm {
  /**
   * Constructor for ConditionsForm.
   */
  constructor() {
    super();
    this.editForm = ConditionsEditForm;
    this.label = "CUSTOM_DND5E.name";
    this.listTitle = "CUSTOM_DND5E.form.conditions.listTitle";
    this.includeConfig = false;
    this.requiresReload = false;
    this.config = configs.conditions;
  }

  /* -------------------------------------------- */

  static DEFAULT_OPTIONS = {
    id: `${MODULE.ID}-conditions-form`,
    window: {
      title: `CUSTOM_DND5E.form.${constants.ID}.title`
    }
  };

  /* -------------------------------------------- */

  async _prepareContext() {
    const context = await super._prepareContext();
    context.items = mergeConfig(context.items);
    return context;
  }
}

/* -------------------------------------------- */
/*  REGISTRATION                                */
/* -------------------------------------------- */

/**
 * Register settings and load templates.
 */
export function register() {
  registerSettings();

  Hooks.on("preCreateActiveEffect", applyOverlay);
  Hooks.on("createActiveEffect", executeConditionMacro);
  Hooks.on("deleteActiveEffect", executeConditionDisabledMacro);
  Hooks.on("createActiveEffect", onConditionChange);
  Hooks.on("updateActiveEffect", (effect, changes) => {
    if ( "disabled" in changes ) onConditionChange(effect);
  });
  Hooks.on("deleteActiveEffect", onConditionChange);
}

/* -------------------------------------------- */

/**
 * Apply overlay flag to active effects for conditions configured as overlays.
 * @param {ActiveEffect} effect
 */
function applyOverlay(effect) {
  if ( !getSetting(constants.SETTING.ENABLE.KEY) ) return;
  const statusId = [...(effect.statuses || [])][0];
  if ( !statusId ) return;
  const statusEffect = CONFIG.statusEffects.find(e => e.id === statusId);
  if ( statusEffect?.overlay ) {
    effect.updateSource({ "flags.core.overlay": true });
  }
}

/* -------------------------------------------- */

/**
 * Execute a macro when a condition with a configured macro is applied.
 * @param {ActiveEffect} effect
 * @param {object} options
 * @param {string} userId
 */
async function executeConditionMacro(effect, options, userId) {
  if ( !getSetting(constants.SETTING.ENABLE.KEY) ) return;
  if ( game.user.id !== userId ) return;

  const statusId = [...(effect.statuses || [])][0];
  if ( !statusId ) return;

  const conditionsData = getSetting(constants.SETTING.CONFIG.KEY);
  const conditionConfig = conditionsData?.[statusId];
  if ( !conditionConfig?.macroUuid ) return;

  const actor = effect.parent;
  executeMacro(conditionConfig.macroUuid, {
    actor,
    condition: statusId,
    conditionName: game.i18n.localize(conditionConfig.name),
    effect
  });
}

/* -------------------------------------------- */

/**
 * Execute a macro when a condition with a configured disabled macro is removed.
 * @param {ActiveEffect} effect
 * @param {object} options
 * @param {string} userId
 */
async function executeConditionDisabledMacro(effect, options, userId) {
  if ( !getSetting(constants.SETTING.ENABLE.KEY) ) return;
  if ( game.user.id !== userId ) return;

  const statusId = [...(effect.statuses || [])][0];
  if ( !statusId ) return;

  const conditionsData = getSetting(constants.SETTING.CONFIG.KEY);
  const conditionConfig = conditionsData?.[statusId];
  if ( !conditionConfig?.macroDisabledUuid ) return;

  const actor = effect.parent;
  executeMacro(conditionConfig.macroDisabledUuid, {
    actor,
    condition: statusId,
    conditionName: game.i18n.localize(conditionConfig.name),
    effect
  });
}

/* -------------------------------------------- */

/**
 * Queue an update of an actor's linked effects when an effect with a condition is added, toggled or removed.
 * @param {ActiveEffect} effect
 */
function onConditionChange(effect) {
  const actor = effect.parent;
  if ( actor?.documentName !== "Actor" || !isPrimaryHandler(actor) ) return;
  if ( !effect.statuses.size || getFlag(effect, LINKED_EFFECT_FLAG) ) return;
  linkedEffectQueue.add(updateLinkedEffects, actor);
}

/* -------------------------------------------- */

/**
 * Add the effects linked to an actor's current conditions and remove those no longer needed.
 * @param {Actor5e} actor
 */
async function updateLinkedEffects(actor) {
  const conditions = getSetting(constants.SETTING.ENABLE.KEY) ? getSetting(constants.SETTING.CONFIG.KEY) : {};
  const immunities = actor.system.traits?.ci?.value;

  const required = new Set();
  const linked = new Map();
  for ( const effect of actor.effects ) {
    const linkedUuid = getFlag(effect, LINKED_EFFECT_FLAG);
    if ( linkedUuid ) {
      linked.set(effect.id, linkedUuid);
      continue;
    }
    if ( !effect.active ) continue;
    for ( const statusId of effect.statuses ) {
      if ( immunities?.has(statusId) ) continue;
      for ( const uuid of conditions?.[statusId]?.effectUuids ?? [] ) required.add(uuid);
    }
  }

  const removeIds = Array.from(linked.keys()).filter(id => !required.has(linked.get(id)));
  if ( removeIds.length ) await actor.deleteEmbeddedDocuments("ActiveEffect", removeIds);

  const existing = new Set(linked.values());
  const effectsData = [];
  for ( const uuid of required ) {
    if ( existing.has(uuid) ) continue;
    const effect = await fromUuid(uuid);
    if ( !effect ) {
      Logger.error(`Effect not found: ${uuid}`, true);
      continue;
    }
    const data = effect.toObject();
    delete data.folder;
    delete data.start;
    foundry.utils.setProperty(data, `flags.${MODULE.ID}.${LINKED_EFFECT_FLAG}`, uuid);
    effectsData.push(data);
  }
  if ( effectsData.length ) await actor.createEmbeddedDocuments("ActiveEffect", effectsData);
}

/* -------------------------------------------- */

/**
 * Register the conditions menu in Foundry's settings UI.
 */
export function registerMenu() {
  c5eRegisterMenu(
    constants.MENU.KEY,
    {
      hint: game.i18n.localize(constants.MENU.HINT),
      label: game.i18n.localize(constants.MENU.LABEL),
      name: game.i18n.localize(constants.MENU.NAME),
      icon: constants.MENU.ICON,
      type: ConditionsForm,
      restricted: true,
      scope: "world"
    }
  );
}

/* -------------------------------------------- */

/**
 * Register settings.
 */
function registerSettings() {
  registerSetting(
    constants.SETTING.ENABLE.KEY,
    {
      scope: "world",
      config: false,
      requiresReload: true,
      type: Boolean,
      default: false
    }
  );

  registerSetting(
    constants.SETTING.CONFIG.KEY,
    {
      scope: "world",
      config: false,
      type: Object,
      default: getSettingDefault()
    }
  );
}

/* -------------------------------------------- */
/*  CONFIG                                      */
/* -------------------------------------------- */

/**
 * Get dnd5e config.
 * @param {string|null} key
 * @returns {object} Conditions and status effects
 */
export function getSettingDefault(key = null) {
  const data = buildData({
    key,
    conditionTypes: CONFIG.CUSTOM_DND5E.conditionTypes,
    statusEffects: CONFIG.CUSTOM_DND5E.coreStatusEffects
  });

  if ( !data ) return {};
  if ( key ) return data;

  Object.values(data).forEach(value => {
    value.name = game.i18n.localize(value?.name ?? value?.label);
  });

  const sortedData = Object.fromEntries(
    Object.entries(data).sort(([lId, lhs], [rId, rhs]) =>
      lhs.order || rhs.order
        ? (lhs.order ?? Infinity) - (rhs.order ?? Infinity)
        : lhs.name.localeCompare(rhs.name, game.i18n.lang)
    )
  );
  return sortedData;
}

/* -------------------------------------------- */

/**
 * Reset config and setting to their default values.
 */
export async function resetConfigSetting() {
  await resetDnd5eConfig(configKey);
  CONFIG.statusEffects = foundry.utils.deepClone(CONFIG.CUSTOM_DND5E.coreStatusEffects);
  Logger.debug("Config 'CONFIG.statusEffects' reset to default");
  await resetSetting(constants.SETTING.CONFIG.KEY);
}

/* -------------------------------------------- */

/**
 * Merge data with CONFIG and setting defaults to include conditions from other modules.
 * @param {object} data Setting data
 * @returns {object} Merged data
 */
export function mergeConfig(data) {
  const conditionTypes = foundry.utils.deepClone(CONFIG.DND5E.conditionTypes);
  Object.values(conditionTypes).forEach(v => { if ( !v.pseudo ) v.sheet = true; });
  data = foundry.utils.mergeObject(data, conditionTypes, { overwrite: false });
  CONFIG.statusEffects.forEach(e => {
    if ( data[e.id] ) foundry.utils.mergeObject(data[e.id], e, { overwrite: false });
  });
  data = foundry.utils.mergeObject(data, getSettingDefault(), { overwrite: false });
  return data;
}

/* -------------------------------------------- */

/**
 * Build setting data.
 * @param {object} config Config data
 * @returns {object} Setting data
 */
function buildData(config) {
  let data = foundry.utils.deepClone(
    (config.key)
      ? { [config.key]: config.conditionTypes[config.key] }
      : config.conditionTypes) ?? {};

  if ( !config.key && getSetting(configs.bloodied.SETTING.APPLY_BLOODIED.KEY) ) {
    const bloodied = buildBloodied();

    const conditionTypes = {};

    Object.entries(data).forEach(([key, value]) => {
      const conditionName = game.i18n.localize(value?.name ?? value?.label);
      if ( conditionName > bloodied.conditionType.name && !conditionTypes.bloodied ) {
        conditionTypes.bloodied = bloodied.conditionType;
        conditionTypes.bloodied.sheet = true;
      }
      conditionTypes[key] = value;
    });

    data = conditionTypes;
  }

  const setStatusEffect = (data, statusEffect) => {
    if ( data[statusEffect.id] ) {
      foundry.utils.mergeObject(data[statusEffect.id], statusEffect);
      if ( !data[statusEffect.id].pseudo ) data[statusEffect.id].sheet = true;
    } else {
      data[statusEffect.id] = statusEffect;
      data[statusEffect.id].img = statusEffect?.img ?? statusEffect?.icon;
      data[statusEffect.id].name = statusEffect?.name ?? statusEffect?.label;
    }
  };

  if ( config.key ) {
    const statusEffect = config.statusEffects.filter(statusEffect => statusEffect.id === config.key);

    if ( statusEffect.length ) {
      setStatusEffect(data, statusEffect[0]);
    }
  } else {
    config.statusEffects.forEach(statusEffect => {
      setStatusEffect(data, statusEffect);
    });
  }

  return (config.key) ? data[config.key] : data;
}

/* -------------------------------------------- */

/**
 * Set CONFIG.DND5E.conditionTypes and CONFIG.statusEffects.
 * @param {object} data
 */
export function setConfig(data) {
  if ( !getSetting(constants.SETTING.ENABLE.KEY) ) return;
  data ??= getSetting(constants.SETTING.CONFIG.KEY);

  const properties = ["conditionTypes", "statusEffects"];

  if ( checkEmpty(data) ) {
    properties.forEach(property => {
      const configType = (property === "conditionTypes") ? CONFIG.DND5E : CONFIG;
      if ( checkEmpty(configType[property]) ) {
        resetDnd5eConfig(property);
      }
    });
    return;
  }

  data = mergeConfig(data);

  // Initialise the config object
  const config = {
    conditionTypes: {},
    statusEffects: []
  };

  // Populate config
  Object.entries(data)
    .filter(([_, value]) => value.visible || value.visible === undefined)
    .forEach(([key, value]) => {
      const localisedName = game.i18n.localize(value?.name ?? value?.label ?? value);

      // Merge with default config in case their are any new properties
      value = foundry.utils.mergeObject(foundry.utils.deepClone(getSettingDefault(key)) ?? {}, value);

      if ( value.sheet || value.pseudo ) {
        config.conditionTypes[key] = {
          img: value?.img ?? value?.icon ?? "icons/svg/hazard.svg",
          name: localisedName,
          ...(value.conditions !== undefined && { conditions: value.conditions }),
          ...(value.levels && { levels: value.levels }),
          ...(value.neverBlockMovement && { neverBlockMovement: value.neverBlockMovement }),
          ...(value.pseudo && { pseudo: value.pseudo }),
          ...(value.reduction !== undefined && { reduction: value.reduction }),
          ...(value.reference !== undefined && { reference: value.reference }),
          ...(value.riders !== undefined && { riders: value.riders }),
          ...(value.special !== undefined && { special: value.special }),
          ...(value.statuses !== undefined && { statuses: value.statuses })
        };
      }

      config.statusEffects.push({
        ...(value.hud === false && { hud: value.hud }),
        _id: dnd5e.utils.staticID(`dnd5e${key}`),
        ...(value.coverBonus !== undefined && { coverBonus: value.coverBonus }),
        ...(value.exclusiveGroup !== undefined && { exclusiveGroup: value.exclusiveGroup }),
        id: key,
        img: value?.img ?? value?.icon ?? "icons/svg/hazard.svg",
        ...(value.levels !== undefined && { levels: value.levels }),
        name: localisedName,
        ...(value.order !== undefined && { order: value.order }),
        ...(value.pseudo && { pseudo: value.pseudo }),
        ...(value.reference !== undefined && { reference: value.reference }),
        ...(value.overlay && { overlay: value.overlay }),
        ...(value.riders !== undefined && { riders: value.riders }),
        ...(value.statuses !== undefined && { statuses: value.statuses })
      });

      if ( CONFIG.DND5E.neverBlockStatuses ) {
        if ( value.neverBlockMovement ) CONFIG.DND5E.neverBlockStatuses.add(key);
        else CONFIG.DND5E.neverBlockStatuses.delete(key);
      }
    });

  // Apply the config to CONFIG.DND5E
  properties.forEach(property => {
    const hookLabel = property.charAt(0).toUpperCase() + property.slice(1);
    Hooks.callAll(`customDnd5e.set${hookLabel}Config`, config[property]);

    if ( Object.keys(config[property]).length ) {
      const configType = (property === "conditionTypes") ? CONFIG.DND5E : CONFIG;
      configType[property] = config[property];
    }
  });

  Hooks.callAll("customDnd5e.conditionsConfigApplied", config);
}
