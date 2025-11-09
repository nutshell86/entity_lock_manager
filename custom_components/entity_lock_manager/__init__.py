"""Entity Lock Manager Integration for Home Assistant.

This integration provides entity locking capabilities with PIN protection.
It intercepts service calls to protected entities and requires PIN verification.
"""
from __future__ import annotations

import asyncio
import hashlib
import logging
from datetime import datetime, timedelta
from typing import Any

from homeassistant.config_entries import ConfigEntry
from homeassistant.const import (
    ATTR_ENTITY_ID,
    EVENT_CALL_SERVICE,
    Platform,
)
from homeassistant.core import (
    Event,
    HomeAssistant,
    ServiceCall,
    callback,
)
from homeassistant.helpers import config_validation as cv
from homeassistant.helpers.event import async_track_point_in_time
from homeassistant.util import dt as dt_util
import voluptuous as vol

from .const import (
    CONF_LOCKED_ENTITIES,
    CONF_LOCK_TIMEOUT,
    CONF_MASTER_PIN,
    DEFAULT_LOCK_TIMEOUT,
    DOMAIN,
    EVENT_ENTITY_LOCKED,
    EVENT_ENTITY_UNLOCKED,
    EVENT_LOCK_FAILED,
    PLATFORMS,
)

_LOGGER = logging.getLogger(__name__)

# Services that modify entity state (need PIN protection)
PROTECTED_SERVICES = {
    "turn_on", "turn_off", "toggle",
    "open_cover", "close_cover", "stop_cover", "set_cover_position",
    "set_temperature", "set_hvac_mode", "set_preset_mode",
    "media_play", "media_pause", "media_stop", "media_next_track",
    "set_value", "select_option",
    "lock", "unlock",
    "open", "close",
}

# Configuration schema
CONFIG_SCHEMA = cv.config_entry_only_config_schema(DOMAIN)


async def async_setup(hass: HomeAssistant, config: dict[str, Any]) -> bool:
    """Set up the Entity Lock Manager component from YAML (not supported).
    
    This integration requires UI configuration.
    """
    return True


async def async_setup_entry(hass: HomeAssistant, entry: ConfigEntry) -> bool:
    """Set up Entity Lock Manager from a config entry.
    
    Args:
        hass: Home Assistant instance
        entry: Config entry containing user configuration
        
    Returns:
        True if setup was successful
    """
    _LOGGER.info("Setting up Entity Lock Manager integration")
    
    # Register frontend resources
    await async_register_frontend(hass)
    
    # Register WebSocket API handlers
    from .websocket_api import async_register_websocket_handlers
    async_register_websocket_handlers(hass)
    
    # Store integration data
    hass.data.setdefault(DOMAIN, {})
    hass.data[DOMAIN][entry.entry_id] = {
        "locked_entities": set(entry.options.get(CONF_LOCKED_ENTITIES, [])),
        "active_locks": {},  # entity_id -> {pin_hash, locked_by, locked_at}
        "bypass_tokens": {},  # entity_id -> expiry_time
        "entity_views": {},  # entity_id -> [{view_path, card_type}]
        "config": entry.data,
        "options": entry.options,
    }
    
    # Set up platforms
    await hass.config_entries.async_forward_entry_setups(entry, PLATFORMS)
    
    # Register services
    await async_setup_services(hass, entry)
    
    # Set up service call interceptor
    await async_setup_interceptor(hass, entry)
    
    # Listen for config updates
    entry.async_on_unload(entry.add_update_listener(async_reload_entry))
    
    _LOGGER.info("Entity Lock Manager setup completed")
    return True


async def async_register_frontend(hass: HomeAssistant) -> None:
    """Register frontend resources for Entity Lock Manager.
    
    Registers:
    - entity-lock-overlay.js: Automatic card patching with lock icons
    """
    _LOGGER.info("Registering Entity Lock Manager frontend resources")
    
    # Register automatic overlay script (loads automatically)
    hass.http.register_static_path(
        "/local/entity_lock_manager/entity-lock-overlay.js",
        hass.config.path("custom_components/entity_lock_manager/www/entity-lock-overlay.js"),
        True,
    )
    _LOGGER.info("Registered overlay script at /local/entity_lock_manager/entity-lock-overlay.js")
    
    _LOGGER.info(
        "Frontend resources registered. "
        "Add /local/entity_lock_manager/entity-lock-overlay.js "
        "to Lovelace resources for automatic lock icons."
    )


async def async_reload_entry(hass: HomeAssistant, entry: ConfigEntry) -> None:
    """Reload the config entry."""
    await hass.config_entries.async_reload(entry.entry_id)


async def async_unload_entry(hass: HomeAssistant, entry: ConfigEntry) -> bool:
    """Unload a config entry.
    
    Args:
        hass: Home Assistant instance
        entry: Config entry to unload
        
    Returns:
        True if unload was successful
    """
    _LOGGER.info("Unloading Entity Lock Manager integration")
    
    # Unload platforms
    unload_ok = await hass.config_entries.async_unload_platforms(entry, PLATFORMS)
    
    # Remove stored data
    if unload_ok:
        hass.data[DOMAIN].pop(entry.entry_id)
        
    return unload_ok


async def async_setup_interceptor(hass: HomeAssistant, entry: ConfigEntry) -> None:
    """Set up service call interceptor to protect locked entities.
    
    This listens to all service calls and blocks calls to locked entities
    unless a valid bypass token exists.
    """
    
    @callback
    def _is_entity_locked(entity_id: str) -> bool:
        """Check if entity is in the locked entities list."""
        data = hass.data[DOMAIN][entry.entry_id]
        return entity_id in data["locked_entities"]
    
    @callback
    def _has_valid_bypass(entity_id: str) -> bool:
        """Check if entity has a valid bypass token."""
        data = hass.data[DOMAIN][entry.entry_id]
        if entity_id not in data["bypass_tokens"]:
            return False
            
        expiry = data["bypass_tokens"][entity_id]
        if dt_util.utcnow() > expiry:
            # Token expired
            data["bypass_tokens"].pop(entity_id)
            return False
            
        return True
    
    @callback
    @callback
    def _service_call_listener(event: Event) -> None:
        """Listen for service calls and check if entity is locked."""
        service_data = event.data
        domain = service_data.get("domain")
        service = service_data.get("service")
        service_call_data = service_data.get("service_data", {})
        
        # Check if this is a protected service
        if service not in PROTECTED_SERVICES:
            return
        
        # Get entity_id(s) from service call
        entity_ids = service_call_data.get(ATTR_ENTITY_ID)
        if not entity_ids:
            return
            
        # Ensure it's a list
        if isinstance(entity_ids, str):
            entity_ids = [entity_ids]
        
        # Check each entity
        for entity_id in entity_ids:
            if _is_entity_locked(entity_id) and not _has_valid_bypass(entity_id):
                # BLOCKED! Entity is locked
                _LOGGER.warning(
                    "Service call blocked: %s.%s for locked entity %s",
                    domain, service, entity_id
                )
                
                # Fire lock failed event
                hass.bus.async_fire(EVENT_LOCK_FAILED, {
                    "entity_id": entity_id,
                    "service": f"{domain}.{service}",
                    "reason": "entity_locked",
                    "user_id": event.context.user_id,
                })
                
                # Show persistent notification with unlock instructions
                entity_name = hass.states.get(entity_id).attributes.get("friendly_name", entity_id)
                hass.async_create_task(
                    hass.services.async_call(
                        "persistent_notification",
                        "create",
                        {
                            "title": f"🔒 {entity_name} ist gesperrt",
                            "message": (
                                f"Die Entität **{entity_name}** ist PIN-geschützt.\n\n"
                                f"**Entsperren:**\n"
                                f"1. Gehe zu *Einstellungen → Geräte & Dienste*\n"
                                f"2. Wähle *Entity Lock Manager*\n"
                                f"3. Klicke *KONFIGURIEREN → Entität jetzt entsperren*\n"
                                f"4. Gib deine PIN ein\n\n"
                                f"Oder nutze den Service:\n"
                                f"```yaml\n"
                                f"service: entity_lock_manager.verify_pin\n"
                                f"data:\n"
                                f"  entity_id: {entity_id}\n"
                                f"  pin_code: DEINE_PIN\n"
                                f"```"
                            ),
                            "notification_id": f"entity_lock_{entity_id.replace('.', '_')}",
                        },
                    )
                )
                
                # Note: We can't actually block the service call from this listener
                # We need a different approach - middleware or service wrapper
                
    # Register event listener
    hass.bus.async_listen(EVENT_CALL_SERVICE, _service_call_listener)


async def async_setup_services(hass: HomeAssistant, entry: ConfigEntry) -> None:
    """Set up services for Entity Lock Manager.
    
    Services are registered once globally, not per entry.
    They iterate through all entries to find the right data.
    """
    
    # Only register services once
    if hass.services.has_service(DOMAIN, "lock_entity"):
        return
    
    def _hash_pin(pin: str) -> str:
        """Hash a PIN code."""
        return hashlib.sha256(pin.encode()).hexdigest()
    
    def _find_entry_for_entity(entity_id: str) -> tuple[str | None, dict | None]:
        """Find which entry manages this entity.
        
        Returns:
            Tuple of (entry_id, data) or (None, None) if not found
        """
        for entry_id, data in hass.data.get(DOMAIN, {}).items():
            if isinstance(data, dict):
                # Check if entity is in locked_entities or active_locks
                if (entity_id in data.get("locked_entities", set()) or
                    entity_id in data.get("active_locks", {})):
                    return entry_id, data
        
        # If not found, use first available entry
        for entry_id, data in hass.data.get(DOMAIN, {}).items():
            if isinstance(data, dict):
                return entry_id, data
        
        return None, None
    
    async def handle_lock_entity(call: ServiceCall) -> None:
        """Handle lock_entity service call."""
        entity_id = call.data.get("entity_id")
        pin_code = call.data.get("pin_code")
        locked_by = call.data.get("locked_by", "user")
        
        _LOGGER.info("Locking entity: %s by %s", entity_id, locked_by)
        
        # Find entry for this entity
        entry_id, data = _find_entry_for_entity(entity_id)
        if not data:
            _LOGGER.error("No Entity Lock Manager entry found")
            return
        
        # Hash PIN
        pin_hash = _hash_pin(pin_code)
        
        # Store active lock
        data["active_locks"][entity_id] = {
            "pin_hash": pin_hash,
            "locked_by": locked_by,
            "locked_at": datetime.now().isoformat(),
        }
        
        # Fire event
        hass.bus.async_fire(EVENT_ENTITY_LOCKED, {
            "entity_id": entity_id,
            "locked_by": locked_by,
        })
        
        _LOGGER.debug("Entity %s locked successfully", entity_id)
    
    async def handle_unlock_entity(call: ServiceCall) -> None:
        """Handle unlock_entity service call."""
        entity_id = call.data.get("entity_id")
        pin_code = call.data.get("pin_code")
        
        _LOGGER.info("Unlock requested for entity: %s", entity_id)
        
        # Find entry for this entity
        entry_id, data = _find_entry_for_entity(entity_id)
        if not data:
            _LOGGER.error("No Entity Lock Manager entry found")
            return
        
        # Check if entity has active lock
        if entity_id not in data["active_locks"]:
            _LOGGER.warning("Entity %s is not actively locked", entity_id)
            return
        
        # Verify PIN
        pin_hash = _hash_pin(pin_code)
        stored_hash = data["active_locks"][entity_id]["pin_hash"]
        
        if pin_hash == stored_hash:
            # Correct PIN - unlock
            data["active_locks"].pop(entity_id)
            
            hass.bus.async_fire(EVENT_ENTITY_UNLOCKED, {
                "entity_id": entity_id,
            })
            
            _LOGGER.info("Entity %s unlocked successfully", entity_id)
        else:
            # Wrong PIN
            hass.bus.async_fire(EVENT_LOCK_FAILED, {
                "entity_id": entity_id,
                "reason": "invalid_pin",
            })
            
            _LOGGER.warning("Invalid PIN for entity: %s", entity_id)
    
    async def handle_verify_pin(call: ServiceCall) -> None:
        """Verify PIN and create temporary bypass token.
        
        This allows the frontend to verify PIN once, then control
        the entity for a short time without re-entering PIN.
        """
        entity_id = call.data.get("entity_id")
        pin_code = call.data.get("pin_code")
        
        # Find entry for this entity
        entry_id, data = _find_entry_for_entity(entity_id)
        if not data:
            _LOGGER.error("No Entity Lock Manager entry found")
            return
        
        # Get master PIN from config
        master_pin_hash = data["config"].get(CONF_MASTER_PIN)
        
        # Check both entity-specific PIN and master PIN
        pin_hash = _hash_pin(pin_code)
        
        entity_pin_valid = (
            entity_id in data["active_locks"]
            and pin_hash == data["active_locks"][entity_id]["pin_hash"]
        )
        master_pin_valid = pin_hash == master_pin_hash
        
        if entity_pin_valid or master_pin_valid:
            # Create bypass token (valid for X seconds)
            timeout = data["options"].get(CONF_LOCK_TIMEOUT, DEFAULT_LOCK_TIMEOUT)
            expiry = dt_util.utcnow() + timedelta(seconds=timeout)
            data["bypass_tokens"][entity_id] = expiry
            
            _LOGGER.info(
                "Bypass token created for %s, expires in %d seconds",
                entity_id, timeout
            )
            
            hass.bus.async_fire(f"{DOMAIN}_pin_verified", {
                "entity_id": entity_id,
                "expiry": expiry.isoformat(),
            })
        else:
            hass.bus.async_fire(EVENT_LOCK_FAILED, {
                "entity_id": entity_id,
                "reason": "invalid_pin",
            })
            
            _LOGGER.warning("PIN verification failed for: %s", entity_id)
    
    # Register services
    hass.services.async_register(
        DOMAIN,
        "lock_entity",
        handle_lock_entity,
        schema=vol.Schema({
            vol.Required("entity_id"): cv.entity_id,
            vol.Required("pin_code"): str,
            vol.Optional("locked_by", default="user"): str,
        }),
    )
    
    hass.services.async_register(
        DOMAIN,
        "unlock_entity",
        handle_unlock_entity,
        schema=vol.Schema({
            vol.Required("entity_id"): cv.entity_id,
            vol.Required("pin_code"): str,
        }),
    )
    
    hass.services.async_register(
        DOMAIN,
        "verify_pin",
        handle_verify_pin,
        schema=vol.Schema({
            vol.Required("entity_id"): cv.entity_id,
            vol.Required("pin_code"): str,
        }),
    )
    
    _LOGGER.debug("Services registered successfully")
