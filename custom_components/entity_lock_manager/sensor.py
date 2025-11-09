"""Sensor platform for Entity Lock Manager."""
from __future__ import annotations

import logging

from homeassistant.components.sensor import SensorEntity
from homeassistant.config_entries import ConfigEntry
from homeassistant.core import HomeAssistant
from homeassistant.helpers.entity_platform import AddEntitiesCallback

from .const import DOMAIN

_LOGGER = logging.getLogger(__name__)


async def async_setup_entry(
    hass: HomeAssistant,
    entry: ConfigEntry,
    async_add_entities: AddEntitiesCallback,
) -> None:
    """Set up Entity Lock Manager sensors."""
    _LOGGER.debug("Setting up Entity Lock Manager sensors")
    
    # Add lock status sensor
    async_add_entities([EntityLockStatusSensor(hass, entry)])


class EntityLockStatusSensor(SensorEntity):
    """Sensor showing number of locked entities."""

    def __init__(self, hass: HomeAssistant, entry: ConfigEntry) -> None:
        """Initialize the sensor."""
        self._hass = hass
        self._entry = entry
        self._attr_name = "Locked Entities Count"
        self._attr_unique_id = f"{DOMAIN}_{entry.entry_id}_locked_count"
        self._attr_icon = "mdi:lock"

    @property
    def native_value(self) -> int:
        """Return the number of actively locked entities."""
        data = self._hass.data.get(DOMAIN, {}).get(self._entry.entry_id, {})
        # Count active locks
        active_locks = data.get("active_locks", {})
        return len(active_locks)

    @property
    def extra_state_attributes(self) -> dict[str, any]:
        """Return additional attributes."""
        data = self._hass.data.get(DOMAIN, {}).get(self._entry.entry_id, {})
        
        # Get active locks
        active_locks = data.get("active_locks", {})
        
        # Get protected entities (can be locked)
        locked_entities = data.get("locked_entities", set())
        
        return {
            "locked_entity_ids": list(active_locks.keys()),
            "protected_entities": list(locked_entities),
        }
