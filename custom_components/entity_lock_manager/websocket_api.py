"""WebSocket API for Entity Lock Manager."""
from __future__ import annotations

import logging
from typing import Any

from homeassistant.components import websocket_api
from homeassistant.core import HomeAssistant, callback
import voluptuous as vol

from .const import DOMAIN

_LOGGER = logging.getLogger(__name__)


@websocket_api.websocket_command(
    {
        vol.Required("type"): "entity_lock_manager/check_lock_status",
        vol.Required("entity_id"): str,
    }
)
@callback
def websocket_check_lock_status(
    hass: HomeAssistant,
    connection: websocket_api.ActiveConnection,
    msg: dict[str, Any],
) -> None:
    """Check if an entity is locked.
    
    This is called from the frontend when rendering cards.
    We can track which entities are being displayed.
    """
    entity_id = msg["entity_id"]
    
    # Find the entry_id for this entity
    locked = False
    for entry_id, data in hass.data.get(DOMAIN, {}).items():
        if isinstance(data, dict):
            if entity_id in data.get("active_locks", {}):
                locked = True
                lock_info = data["active_locks"][entity_id]
                
                connection.send_result(
                    msg["id"],
                    {
                        "locked": True,
                        "locked_by": lock_info.get("locked_by"),
                        "locked_at": lock_info.get("locked_at"),
                    },
                )
                return
    
    connection.send_result(
        msg["id"],
        {
            "locked": False,
        },
    )


@websocket_api.websocket_command(
    {
        vol.Required("type"): "entity_lock_manager/unlock_with_pin",
        vol.Required("entity_id"): str,
        vol.Required("pin_code"): str,
    }
)
@callback
def websocket_unlock_with_pin(
    hass: HomeAssistant,
    connection: websocket_api.ActiveConnection,
    msg: dict[str, Any],
) -> None:
    """Unlock an entity with PIN (creates bypass token).
    
    This allows the frontend to unlock entities directly.
    """
    entity_id = msg["entity_id"]
    pin_code = msg["pin_code"]
    
    # Call verify_pin service
    hass.async_create_task(
        hass.services.async_call(
            DOMAIN,
            "verify_pin",
            {
                "entity_id": entity_id,
                "pin_code": pin_code,
            },
        )
    )
    
    connection.send_result(msg["id"], {"success": True})


@websocket_api.websocket_command(
    {
        vol.Required("type"): "entity_lock_manager/register_card_view",
        vol.Required("entity_id"): str,
        vol.Required("view_path"): str,
        vol.Required("card_type"): str,
    }
)
@callback
def websocket_register_card_view(
    hass: HomeAssistant,
    connection: websocket_api.ActiveConnection,
    msg: dict[str, Any],
) -> None:
    """Register where an entity is being displayed.
    
    This is called from custom card JavaScript when it renders.
    We can track which cards show which entities.
    """
    entity_id = msg["entity_id"]
    view_path = msg["view_path"]  # e.g., "/lovelace/default_view"
    card_type = msg["card_type"]  # e.g., "entities", "glance", "custom:entity-lock-card"
    
    # Store view information
    if DOMAIN not in hass.data:
        return
    
    for entry_id, data in hass.data[DOMAIN].items():
        if isinstance(data, dict):
            if "entity_views" not in data:
                data["entity_views"] = {}
            
            if entity_id not in data["entity_views"]:
                data["entity_views"][entity_id] = []
            
            view_info = {
                "view_path": view_path,
                "card_type": card_type,
            }
            
            # Add if not already registered
            if view_info not in data["entity_views"][entity_id]:
                data["entity_views"][entity_id].append(view_info)
                _LOGGER.debug(
                    "Registered entity %s in view %s (card type: %s)",
                    entity_id,
                    view_path,
                    card_type,
                )
    
    connection.send_result(msg["id"], {"success": True})


@websocket_api.websocket_command(
    {
        vol.Required("type"): "entity_lock_manager/get_entity_views",
        vol.Required("entity_id"): str,
    }
)
@callback
def websocket_get_entity_views(
    hass: HomeAssistant,
    connection: websocket_api.ActiveConnection,
    msg: dict[str, Any],
) -> None:
    """Get all views where an entity is displayed.
    
    Returns list of views/cards that show this entity.
    """
    entity_id = msg["entity_id"]
    views = []
    
    for entry_id, data in hass.data.get(DOMAIN, {}).items():
        if isinstance(data, dict):
            entity_views = data.get("entity_views", {})
            if entity_id in entity_views:
                views.extend(entity_views[entity_id])
    
    connection.send_result(
        msg["id"],
        {
            "entity_id": entity_id,
            "views": views,
        },
    )


def async_register_websocket_handlers(hass: HomeAssistant) -> None:
    """Register WebSocket handlers."""
    websocket_api.async_register_command(hass, websocket_check_lock_status)
    websocket_api.async_register_command(hass, websocket_unlock_with_pin)
    websocket_api.async_register_command(hass, websocket_register_card_view)
    websocket_api.async_register_command(hass, websocket_get_entity_views)
    
    _LOGGER.info("Registered Entity Lock Manager WebSocket handlers")
