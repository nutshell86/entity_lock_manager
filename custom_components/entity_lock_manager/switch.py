"""Switch platform for Entity Lock Manager."""
from __future__ import annotations

import logging
from datetime import datetime

from homeassistant.components.switch import SwitchEntity
from homeassistant.config_entries import ConfigEntry
from homeassistant.core import HomeAssistant
from homeassistant.helpers.entity import EntityCategory
from homeassistant.helpers.entity_platform import AddEntitiesCallback

from .const import DOMAIN

_LOGGER = logging.getLogger(__name__)


async def async_setup_entry(
    hass: HomeAssistant,
    entry: ConfigEntry,
    async_add_entities: AddEntitiesCallback,
) -> None:
    """Set up Entity Lock Manager switches."""
    _LOGGER.debug("Setting up Entity Lock Manager switches")
    
    # Add master lock switch and test lock-all switch
    async_add_entities([
        MasterLockSwitch(hass, entry),
        TestLockAllSwitch(hass, entry),
    ])


class MasterLockSwitch(SwitchEntity):
    """Switch to enable/disable all locks."""

    def __init__(self, hass: HomeAssistant, entry: ConfigEntry) -> None:
        """Initialize the switch."""
        self._hass = hass
        self._entry = entry
        self._attr_name = "Master Lock"
        self._attr_unique_id = f"{DOMAIN}_{entry.entry_id}_master_lock"
        self._attr_icon = "mdi:lock-alert"
        self._is_on = True

    @property
    def is_on(self) -> bool:
        """Return true if locks are enabled."""
        return self._is_on

    async def async_turn_on(self, **kwargs) -> None:
        """Turn on (enable locks)."""
        self._is_on = True
        self.async_write_ha_state()
        _LOGGER.info("Master lock enabled")

    async def async_turn_off(self, **kwargs) -> None:
        """Turn off (disable locks)."""
        self._is_on = False
        self.async_write_ha_state()
        
        _LOGGER.info("Master lock disabled")


class TestLockAllSwitch(SwitchEntity):
    """Switch to lock ALL protected entities at once (for testing)."""

    def __init__(self, hass: HomeAssistant, entry: ConfigEntry) -> None:
        """Initialize the test switch."""
        self._hass = hass
        self._entry = entry
        self._attr_name = "Test: Lock All Entities"
        self._attr_unique_id = f"{DOMAIN}_{entry.entry_id}_test_lock_all"
        self._attr_icon = "mdi:lock-alert"
        self._attr_entity_category = EntityCategory.CONFIG

    @property
    def is_on(self) -> bool:
        """Return true if all protected entities are locked."""
        data = self._hass.data.get(DOMAIN, {}).get(self._entry.entry_id, {})
        protected = data.get("locked_entities", set())
        active_locks = data.get("active_locks", {})
        
        if not protected:
            return False
        
        # All protected entities must be locked
        return all(entity in active_locks for entity in protected)

    async def async_turn_on(self, **kwargs) -> None:
        """Lock ALL protected entities with master PIN."""
        _LOGGER.info("TEST: Locking all protected entities")
        
        data = self._hass.data[DOMAIN][self._entry.entry_id]
        protected_entities = data.get("locked_entities", set())
        master_pin_hash = data["config"].get("master_pin")
        
        if not protected_entities:
            _LOGGER.warning("No protected entities configured")
            return
        
        # Lock all protected entities
        for entity_id in protected_entities:
            data["active_locks"][entity_id] = {
                "pin_hash": master_pin_hash,
                "locked_by": "TEST_LOCK_ALL",
                "locked_at": datetime.now().isoformat(),
            }
            
            # Fire event
            self._hass.bus.async_fire("entity_lock_manager_entity_locked", {
                "entity_id": entity_id,
                "locked_by": "TEST_LOCK_ALL",
            })
        
        self.async_write_ha_state()
        
        _LOGGER.info("TEST: Locked %d entities", len(protected_entities))

    async def async_turn_off(self, **kwargs) -> None:
        """Unlock ALL locked entities."""
        _LOGGER.info("TEST: Unlocking all entities")
        
        data = self._hass.data[DOMAIN][self._entry.entry_id]
        active_locks = data.get("active_locks", {})
        
        locked_count = len(active_locks)
        
        # Unlock all
        for entity_id in list(active_locks.keys()):
            active_locks.pop(entity_id)
            
            # Fire event
            self._hass.bus.async_fire("entity_lock_manager_entity_unlocked", {
                "entity_id": entity_id,
            })
        
        self.async_write_ha_state()
        
        _LOGGER.info("TEST: Unlocked %d entities", locked_count)