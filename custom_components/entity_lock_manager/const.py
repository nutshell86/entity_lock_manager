"""Constants for Entity Lock Manager."""
from homeassistant.const import Platform

DOMAIN = "entity_lock_manager"

# Platforms
PLATFORMS = [Platform.SENSOR, Platform.SWITCH]

# Configuration keys
CONF_NAME = "name"
CONF_DESCRIPTION = "description"
CONF_MASTER_PIN = "master_pin"
CONF_PIN_CODE = "pin_code"
CONF_LOCKED_ENTITIES = "locked_entities"
CONF_ALLOWED_USERS = "allowed_users"
CONF_LOCK_TIMEOUT = "lock_timeout"
CONF_ENABLE_NOTIFICATIONS = "enable_notifications"
CONF_AUTO_LOCK = "auto_lock"
CONF_REQUIRE_PIN_LENGTH = "require_pin_length"

# Defaults
DEFAULT_NAME = "Entity Lock Manager"
DEFAULT_LOCK_TIMEOUT = 300  # 5 minutes
DEFAULT_PIN_LENGTH = 4
DEFAULT_ENABLE_NOTIFICATIONS = True
DEFAULT_AUTO_LOCK = False
DEFAULT_REQUIRE_PIN_LENGTH = 4

# Events
EVENT_ENTITY_LOCKED = f"{DOMAIN}_entity_locked"
EVENT_ENTITY_UNLOCKED = f"{DOMAIN}_entity_unlocked"
EVENT_LOCK_FAILED = f"{DOMAIN}_lock_failed"

# Attributes
ATTR_LOCKED_BY = "locked_by"
ATTR_LOCKED_AT = "locked_at"
ATTR_UNLOCK_TIMEOUT = "unlock_timeout"

# Storage
STORAGE_KEY = f"{DOMAIN}_storage"
STORAGE_VERSION = 1
