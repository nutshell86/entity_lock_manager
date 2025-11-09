"""Config flow for Entity Lock Manager - Simplified."""
from __future__ import annotations

import hashlib
import logging
from typing import Any

import voluptuous as vol

from homeassistant import config_entries
from homeassistant.core import callback
from homeassistant.data_entry_flow import FlowResult
from homeassistant.helpers import selector

from .const import (
    CONF_LOCKED_ENTITIES,
    CONF_MASTER_PIN,
    DEFAULT_NAME,
    DOMAIN,
)

_LOGGER = logging.getLogger(__name__)


def _hash_pin(pin: str) -> str:
    """Hash a PIN code."""
    return hashlib.sha256(pin.encode()).hexdigest()


class EntityLockManagerConfigFlow(config_entries.ConfigFlow, domain=DOMAIN):
    """Handle a config flow for Entity Lock Manager."""

    VERSION = 1

    async def async_step_user(
        self, user_input: dict[str, Any] | None = None
    ) -> FlowResult:
        """Handle the initial step - only PIN + Entities."""
        errors = {}

        if user_input is not None:
            # Validate PIN
            master_pin = user_input.get(CONF_MASTER_PIN, "")
            if len(master_pin) < 4:
                errors[CONF_MASTER_PIN] = "pin_too_short"
            elif not master_pin.isdigit():
                errors[CONF_MASTER_PIN] = "pin_not_numeric"
            
            if not errors:
                # Hash the PIN before storing
                hashed_pin = _hash_pin(master_pin)
                
                # Set unique ID
                await self.async_set_unique_id(DOMAIN)
                self._abort_if_unique_id_configured()

                # Create entry with entities in options
                return self.async_create_entry(
                    title=DEFAULT_NAME,
                    data={CONF_MASTER_PIN: hashed_pin},
                    options={CONF_LOCKED_ENTITIES: user_input.get(CONF_LOCKED_ENTITIES, [])},
                )

        # Show simplified form - only PIN + Entities
        data_schema = vol.Schema({
            vol.Required(CONF_MASTER_PIN): selector.TextSelector(
                selector.TextSelectorConfig(
                    type=selector.TextSelectorType.PASSWORD,
                )
            ),
            vol.Optional(CONF_LOCKED_ENTITIES, default=[]): selector.EntitySelector(
                selector.EntitySelectorConfig(multiple=True)
            ),
        })

        return self.async_show_form(
            step_id="user",
            data_schema=data_schema,
            errors=errors,
            description_placeholders={
                "info": "Set a master PIN (min 4 digits) and select entities to protect"
            },
        )

    @staticmethod
    @callback
    def async_get_options_flow(
        config_entry: config_entries.ConfigEntry,
    ) -> EntityLockManagerOptionsFlow:
        """Get the options flow for this handler."""
        return EntityLockManagerOptionsFlow(config_entry)


class EntityLockManagerOptionsFlow(config_entries.OptionsFlow):
    """Handle options flow for Entity Lock Manager - Simplified."""

    def __init__(self, config_entry: config_entries.ConfigEntry) -> None:
        """Initialize options flow."""
        self._config_entry = config_entry

    async def async_step_init(
        self, user_input: dict[str, Any] | None = None
    ) -> FlowResult:
        """Manage the options - simplified menu."""
        return self.async_show_menu(
            step_id="init",
            menu_options=[
                "manage_entities",
                "change_pin",
            ],
        )

    async def async_step_manage_entities(
        self, user_input: dict[str, Any] | None = None
    ) -> FlowResult:
        """Manage which entities can be locked."""
        if user_input is not None:
            # Update entities list
            return self.async_create_entry(
                title="",
                data={
                    **self._config_entry.options,
                    CONF_LOCKED_ENTITIES: user_input.get(CONF_LOCKED_ENTITIES, []),
                }
            )

        current_locked = self._config_entry.options.get(CONF_LOCKED_ENTITIES, [])

        data_schema = vol.Schema({
            vol.Optional(
                CONF_LOCKED_ENTITIES,
                default=current_locked,
            ): selector.EntitySelector(
                selector.EntitySelectorConfig(multiple=True)
            ),
        })

        return self.async_show_form(
            step_id="manage_entities",
            data_schema=data_schema,
            description_placeholders={
                "info": "Select entities that can be protected with PIN locks"
            },
        )

    async def async_step_change_pin(
        self, user_input: dict[str, Any] | None = None
    ) -> FlowResult:
        """Change the master PIN."""
        errors = {}

        if user_input is not None:
            new_pin = user_input.get(CONF_MASTER_PIN, "")
            if len(new_pin) < 4:
                errors[CONF_MASTER_PIN] = "pin_too_short"
            elif not new_pin.isdigit():
                errors[CONF_MASTER_PIN] = "pin_not_numeric"
            
            if not errors:
                # Hash the new PIN and update config entry data
                hashed_pin = _hash_pin(new_pin)
                self.hass.config_entries.async_update_entry(
                    self._config_entry,
                    data={**self._config_entry.data, CONF_MASTER_PIN: hashed_pin}
                )
                return self.async_create_entry(title="", data=self._config_entry.options)

        data_schema = vol.Schema({
            vol.Required(CONF_MASTER_PIN): selector.TextSelector(
                selector.TextSelectorConfig(
                    type=selector.TextSelectorType.PASSWORD,
                )
            ),
        })

        return self.async_show_form(
            step_id="change_pin",
            data_schema=data_schema,
            errors=errors,
            description_placeholders={
                "info": "Enter a new master PIN (minimum 4 digits)"
            },
        )
