import { CONSTANTS } from "../constants.js";
import { addHelpButton, executeMacro } from "../utils.js";
import { getTargetedTokensFromMessage } from "./activities.js";

const constants = CONSTANTS.ACTIVITIES;

/* -------------------------------------------- */
/*  Data Model                                  */
/* -------------------------------------------- */

/**
 * Data model for a macro activity.
 */
class BaseMacroActivityData extends dnd5e.dataModels.activity.BaseActivityData {
  /** @inheritDoc */
  static defineSchema() {
    const { BooleanField, SchemaField, StringField } = foundry.data.fields;
    return {
      ...super.defineSchema(),
      macro: new SchemaField({
        uuid: new StringField(),
        autoExecute: new BooleanField({ initial: true })
      })
    };
  }
}

/* -------------------------------------------- */
/*  Activity Sheet                              */
/* -------------------------------------------- */

/**
 * Sheet for the macro activity.
 */
class MacroActivitySheet extends dnd5e.applications.activity.ActivitySheet {
  /** @inheritDoc */
  static DEFAULT_OPTIONS = {
    classes: ["custom-dnd5e-macro-activity"],
    actions: {
      clearMacro: MacroActivitySheet.clearMacro
    }
  };

  /* -------------------------------------------- */

  /** @inheritDoc */
  static PARTS = {
    ...super.PARTS,
    effect: {
      template: constants.TEMPLATE.MACRO_EFFECT,
      templates: super.PARTS.effect.templates
    }
  };

  /* -------------------------------------------- */
  /*  Rendering                                   */
  /* -------------------------------------------- */

  /** @inheritDoc */
  async _prepareEffectContext(context, options) {
    context = await super._prepareEffectContext(context, options);
    if ( context.source.macro.uuid ) {
      const macro = await fromUuid(context.source.macro.uuid);
      context.macroName = macro?.name ?? "";
    }
    return context;
  }

  /* -------------------------------------------- */

  /** @inheritDoc */
  _onRender(context, options) {
    super._onRender(context, options);
    addHelpButton(this.element, constants.PAGE_UUID.MACRO);
    const macroDrop = this.element.querySelector(".custom-dnd5e-macro-drop");
    if ( macroDrop ) {
      macroDrop.addEventListener("drop", event => this.#onDropMacro(event));
    }
  }

  /* -------------------------------------------- */

  /**
   * Handle dropping a Macro onto the sheet.
   * @param {DragEvent} event Drag event
   */
  async #onDropMacro(event) {
    event.preventDefault();
    event.stopPropagation();
    const data = foundry.applications.ux.TextEditor.implementation.getDragEventData(event);
    if ( data?.type !== "Macro" ) return;
    const macro = await Macro.implementation.fromDropData(data);
    if ( !macro ) return;
    await this.activity.update({ "macro.uuid": macro.uuid });
  }

  /* -------------------------------------------- */

  /**
   * Clear the macro selection.
   * @param {Event} event Event
   * @param {HTMLElement} target Target HTML element
   */
  static clearMacro(event, target) {
    this.activity.update({ "macro.uuid": "" });
  }
}

/* -------------------------------------------- */
/*  Activity                                    */
/* -------------------------------------------- */

/**
 * Activity that executes a macro.
 */
export class MacroActivity extends dnd5e.documents.activity.ActivityMixin(BaseMacroActivityData) {
  /* -------------------------------------------- */
  /*  Model Configuration                         */
  /* -------------------------------------------- */

  /** @inheritDoc */
  static LOCALIZATION_PREFIXES = [...super.LOCALIZATION_PREFIXES, "CUSTOM_DND5E.activities.macro"];

  /* -------------------------------------------- */

  /** @inheritDoc */
  static metadata = Object.freeze(
    foundry.utils.mergeObject(super.metadata, {
      type: "custom-dnd5e-macro",
      img: "modules/custom-dnd5e/media/icons/activity/macro.svg",
      title: "CUSTOM_DND5E.activities.macro.title",
      hint: "CUSTOM_DND5E.activities.macro.hint",
      sheetClass: MacroActivitySheet,
      usage: {
        actions: {
          executeMacro: MacroActivity.#executeMacro
        }
      }
    }, { inplace: false })
  );

  /* -------------------------------------------- */
  /*  Activation                                  */
  /* -------------------------------------------- */

  /** @override */
  _usageChatButtons(message) {
    if ( !this.macro.autoExecute && this.macro.uuid ) {
      const macro = fromUuidSync(this.macro.uuid);
      return [{
        label: macro?.name ?? game.i18n.localize("CUSTOM_DND5E.activities.macro.runMacro"),
        icon: '<i class="fa-solid fa-terminal" inert></i>',
        dataset: { action: "executeMacro" }
      }, ...super._usageChatButtons(message)];
    }
    return super._usageChatButtons(message);
  }

  /* -------------------------------------------- */

  /** @override */
  async _triggerSubsequentActions(config, results) {
    if ( this.macro.autoExecute ) await this.executeActivityMacro({ config, results });
  }

  /* -------------------------------------------- */
  /*  Macro Execution                             */
  /* -------------------------------------------- */

  /**
   * Execute the activity's macro.
   * @param {object} [options={}] Options
   * @param {object} [options.config] Activity usage config
   * @param {object} [options.results] Activity usage results
   * @param {ChatMessage5e} [options.message] Chat message
   * @returns {Promise<void>}
   */
  async executeActivityMacro({ config, results, message } = {}) {
    const actor = this.item?.parent;
    const chatMessage = message ?? results?.message;
    let targets = await getTargetedTokensFromMessage(chatMessage);
    if ( !targets.length ) targets = Array.from(game.user?.targets ?? []);
    executeMacro(this.macro.uuid, { actor, item: this.item, activity: this, targets, config, message: chatMessage });
  }

  /* -------------------------------------------- */
  /*  Event Listeners and Handlers                */
  /* -------------------------------------------- */

  /**
   * Handle executing the macro from a chat card button.
   * @this {MacroActivity}
   * @param {PointerEvent} event Pointer event
   * @param {HTMLElement} target Target HTML element
   * @param {ChatMessage5e} message Chat message
   */
  static #executeMacro(event, target, message) {
    this.executeActivityMacro({ message });
  }
}
