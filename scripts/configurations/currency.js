import { registerConfig } from "./config-engine.js";
import { MODULE, SHEET_TYPE } from "../constants.js";
import { Logger, getSetting, registerSetting, resetSetting, setSetting } from "../utils.js";
import { ConfigForm } from "../forms/config-form.js";
import { ConfigEditForm } from "../forms/config-edit-form.js";
import { configs } from "./registry.js";

/* -------------------------------------------- */
/*  CONSTANTS                                   */
/* -------------------------------------------- */

const constants = {
  DEFAULT_CURRENCY: {
    SETTING: {
      KEY: "default-currency"
    }
  },
  ID: "currency",
  MENU: {
    KEY: "currency-menu",
    HINT: "CUSTOM_DND5E.menu.currency.hint",
    ICON: "fas fa-coin",
    LABEL: "CUSTOM_DND5E.menu.currency.label",
    NAME: "CUSTOM_DND5E.menu.currency.name"
  },
  SETTING: {
    ENABLE: {
      KEY: "enable-currency"
    },
    CONFIG: {
      KEY: "currency"
    }
  },
  UUID: "Compendium.custom-dnd5e.custom-dnd5e-journals.JournalEntry.B48iqFBddUikMMer.JournalEntryPage.dmzCGf2LPoBlfu9m"
};

/* -------------------------------------------- */
/*  FORM CLASSES                                */
/* -------------------------------------------- */

class CurrencyEditForm extends ConfigEditForm {
  /**
   * @param {object} args
   */
  constructor(args) {
    super(args);
    this.config = configs.currency;
    this.requiresReload = true;
  }

  /* -------------------------------------------- */

  /**
   * @type {object}
   */
  static DEFAULT_OPTIONS = {
    id: `${MODULE.ID}-currency-edit-form`,
    window: {
      title: `CUSTOM_DND5E.form.${constants.ID}.edit.title`
    }
  };

  /* -------------------------------------------- */

  /**
   * @type {object[]}
   */
  static FIELDS = [
    { name: "label", type: "text", label: "CUSTOM_DND5E.label", localizeValue: true },
    { name: "abbreviation", type: "text", label: "CUSTOM_DND5E.abbreviation", localizeValue: true },
    { name: "conversion", type: "number", label: "CUSTOM_DND5E.conversion", step: "any",
      hint: "CUSTOM_DND5E.form.currency.conversion.hint" },
    { name: "icon", type: "filePicker", label: "CUSTOM_DND5E.icon" }
  ];
}

/* -------------------------------------------- */

class CurrencyForm extends ConfigForm {
  constructor() {
    super();
    this.editForm = CurrencyEditForm;
    this.listTitle = `CUSTOM_DND5E.form.${constants.ID}.listTitle`;
    this.requiresReload = true;
    this.config = configs.currency;
  }

  /* -------------------------------------------- */

  /**
   * @type {object}
   */
  static DEFAULT_OPTIONS = {
    form: {
      handler: CurrencyForm.submit
    },
    id: `${MODULE.ID}-currency-form`,
    window: {
      title: `CUSTOM_DND5E.form.${constants.ID}.title`
    }
  };

  /* -------------------------------------------- */

  /**
   * Add the default currency dropdown to the list form's context.
   * @returns {Promise<object>} Context data
   */
  async _prepareContext() {
    const context = await super._prepareContext();
    const currencies = Object.entries(context.items);

    context.fields = [{
      type: "select",
      id: "custom-dnd5e-default-currency",
      inputName: "defaultCurrency",
      label: "CUSTOM_DND5E.form.currency.defaultCurrency.label",
      labelClass: "custom-dnd5e-enable-label",
      hint: "CUSTOM_DND5E.form.currency.defaultCurrency.hint",
      choices: Object.fromEntries(currencies.map(([key, data]) => [key, data.label ?? key])),
      localizeChoices: true,
      value: findDefaultCurrency(Object.fromEntries(currencies.filter(([, data]) => data.visible !== false)))
    }];

    return context;
  }

  /* -------------------------------------------- */

  /**
   * Only show available currencies in the default currency dropdown.
   * @param {object} context
   * @param {object} options
   */
  _onRender(context, options) {
    super._onRender(context, options);

    const select = this.element.querySelector("#custom-dnd5e-default-currency");
    const list = this.element.querySelector(`.${MODULE.ID}-list`);
    if ( !select || !list ) return;

    const updateChoices = () => {
      for ( const option of select.options ) {
        option.hidden = option.disabled = !list.querySelector(`[name="${option.value}.visible"]`)?.checked;
      }
      if ( select.selectedOptions[0]?.disabled ) select.value = "";
    };

    list.addEventListener("change", updateChoices);
    updateChoices();
  }

  /* -------------------------------------------- */

  /**
   * Reset the default currency.
   * @returns {Promise<void>}
   */
  async resetConfigSetting() {
    await super.resetConfigSetting();
    await resetSetting(constants.DEFAULT_CURRENCY.SETTING.KEY);
    CONFIG.DND5E.defaultCurrency = getSetting(constants.DEFAULT_CURRENCY.SETTING.KEY);
  }

  /* -------------------------------------------- */

  /**
   * Validate default currency.
   * @param {Event} event
   * @param {HTMLFormElement} form
   * @param {object} formData
   */
  static async submit(event, form, formData) {
    const { defaultCurrency, enableConfig } = formData.object;
    const availableKeys = Array.from(form.elements.defaultCurrency.options, option => option.value).filter(key =>
      formData.object[`${key}.visible`] && formData.object[`${key}.delete`] !== "true");

    if ( enableConfig && availableKeys.length && !availableKeys.includes(defaultCurrency) ) {
      Logger.error(game.i18n.localize("CUSTOM_DND5E.form.currency.defaultCurrency.unavailable"), true);
      return;
    }

    await setSetting(constants.DEFAULT_CURRENCY.SETTING.KEY, defaultCurrency);
    delete formData.object.defaultCurrency;

    await super.submit(event, form, formData);
  }
}

/* -------------------------------------------- */
/*  REGISTRATION                                */
/* -------------------------------------------- */

/**
 * Register settings and hooks.
 */
export function register() {
  registerConfig(DEFINITION);
  registerSetting(
    constants.DEFAULT_CURRENCY.SETTING.KEY,
    {
      scope: "world",
      config: false,
      type: String,
      default: CONFIG.DND5E.defaultCurrency
    }
  );
  registerHooks();
}

/* -------------------------------------------- */

/**
 * Register hooks.
 */
function registerHooks() {
  if ( !getSetting(DEFINITION.constants.SETTING.ENABLE.KEY) ) return;

  Hooks.on(DEFINITION.hookName, currencies => {
    CONFIG.DND5E.defaultCurrency = findDefaultCurrency(currencies) ?? CONFIG.DND5E.defaultCurrency;
  });

  Hooks.on("renderCurrencyManager", (app, html, data) => {
    const setting = getSetting(DEFINITION.constants.SETTING.CONFIG.KEY);

    Object.entries(setting).forEach(([key, value]) => {
      if ( value.visible === false ) {
        html.querySelector(`input[name="amount.${key}"]`)?.closest("label")?.remove();
      }
    });
  });

  Hooks.on("renderActorSheetV2", (app, html, data) => {
    const sheetType = SHEET_TYPE[app.constructor.name];

    if ( !sheetType ) return;

    const setting = getSetting(DEFINITION.constants.SETTING.CONFIG.KEY);

    if ( !sheetType.legacy ) {
      Object.entries(setting).forEach(([key, value]) => {
        if ( value.visible === false ) {
          html.querySelector(`.${key}`)?.closest("label")?.remove();
        }
      });
    }
  });
}

/* -------------------------------------------- */

/**
 * Find the currency to use as the default.
 * @param {object} currencies Available currencies
 * @returns {string|undefined} Currency key
 */
function findDefaultCurrency(currencies) {
  const chosen = getSetting(constants.DEFAULT_CURRENCY.SETTING.KEY);
  if ( chosen in currencies ) return chosen;

  const keys = Object.keys(currencies);
  const [closest] = keys
    .filter(key => currencies[key].conversion >= 1)
    .sort((a, b) => currencies[a].conversion - currencies[b].conversion);
  return closest ?? keys[0];
}

/* -------------------------------------------- */
/*  DEFINITION                                  */
/* -------------------------------------------- */

const DEFINITION = {
  configKey: "currencies",
  hookName: "customDnd5e.setCurrencyConfig",
  constants,
  form: CurrencyForm,
  entryType: "object",
  entry: [
    { key: "abbreviation", localize: true },
    { key: "conversion" },
    { key: "icon" },
    { key: "label", localize: true }
  ]
};
export default DEFINITION;
