/**
 * Entity Lock Manager - Automatic Card Overlay
 * 
 * This script automatically patches all Home Assistant Lovelace cards
 * to show lock icons on locked entities and handle PIN dialogs.
 * 
 * No custom cards needed - works with ALL standard cards!
 */

console.info(
  `%c 🔒 Entity Lock Manager %c 0.3.7`,
  "background-color: #555;color: #fff;padding: 3px 2px 3px 3px;border-radius: 14px 0 0 14px;font-family: DejaVu Sans,Verdana,Geneva,sans-serif;text-shadow: 0 1px 0 rgba(1, 1, 1, 0.3)",
  "background-color: #506eac;color: #fff;padding: 3px 8px 3px 2px;border-radius: 0 14px 14px 0;font-family: DejaVu Sans,Verdana,Geneva,sans-serif;text-shadow: 0 1px 0 rgba(1, 1, 1, 0.3)"
);

class EntityLockOverlay {
  constructor() {
    this.hass = null;
    this.lockedEntities = new Set();
    this.checkInterval = null;
    this.patchedCards = [];
    this.cardHandlers = this.initializeCardHandlers();
    this.debugModule = null; // Will be set if debug module is loaded
  }

  /**
   * Initialize card handlers for different card types
   */
  initializeCardHandlers() {
    return {
      // Standard HA Cards
      'hui-entities-card': {
        getVisualElement: (card) => card.shadowRoot?.querySelector('ha-card') || card,
        findEntityElement: (card, entityId) => {
          if (!card._config?.entities) return null;
          const entityIndex = card._config.entities.findIndex(e => {
            const entity = typeof e === 'string' ? e : e.entity;
            return entity === entityId;
          });
          if (entityIndex < 0) return null;
          const allRows = card.shadowRoot?.querySelectorAll('#states > div');
          if (!allRows || !allRows[entityIndex]) return null;
          const rowDiv = allRows[entityIndex];
          const rowElement = rowDiv.querySelector('[class*="entity-row"], hui-toggle-entity-row, hui-sensor-entity-row, hui-generic-entity-row') || rowDiv;
          
          // For toggle-entity-row (switches/toggles), we need to target the element inside shadowRoot
          if (rowElement?.tagName === 'HUI-TOGGLE-ENTITY-ROW' && rowElement.shadowRoot) {
            // The content is inside hui-generic-entity-row within the shadowRoot
            return rowElement.shadowRoot.querySelector('hui-generic-entity-row') || rowElement;
          }
          
          return rowElement;
        }
      },
      
      'hui-glance-card': {
        getVisualElement: (card) => card.shadowRoot?.querySelector('ha-card') || card,
        findEntityElement: (card, entityId) => {
          // Find individual entity element in glance card
          if (!card._config?.entities) return null;
          const entityIndex = card._config.entities.findIndex(e => {
            const entity = typeof e === 'string' ? e : e.entity;
            return entity === entityId;
          });
          if (entityIndex < 0) return null;
          
          // Try to find the specific entity element
          const allEntities = card.shadowRoot?.querySelectorAll('.entity');
          if (allEntities && allEntities[entityIndex]) {
            return allEntities[entityIndex];
          }
          
          // If we can't find individual entities, return null to avoid locking the whole card
          return null;
        }
      },
      
      'hui-button-card': {
        getVisualElement: (card) => card.shadowRoot?.querySelector('ha-card') || card,
        findEntityElement: (card, entityId) => {
          // For button card, badge needs to go INSIDE the ha-card in shadowRoot
          // But border goes on the card element itself
          return card.shadowRoot?.querySelector('ha-card') || card;
        }
      },
      
      'hui-entity-button-card': {
        getVisualElement: (card) => card.shadowRoot?.querySelector('ha-card') || card,
        findEntityElement: (card, entityId) => {
          // Same as button card - ha-card inside shadowRoot
          return card.shadowRoot?.querySelector('ha-card') || card;
        }
      },
      
      'hui-tile-card': {
        getVisualElement: (card) => card.shadowRoot?.querySelector('ha-card') || card,
        findEntityElement: (card, entityId) => {
          // Tile card - ha-card inside shadowRoot
          return card.shadowRoot?.querySelector('ha-card') || card;
        }
      },
      
      'hui-switch-card': {
        getVisualElement: (card) => card.shadowRoot?.querySelector('ha-card') || card,
        findEntityElement: (card, entityId) => {
          // Switch card - ha-card inside shadowRoot (same structure as button/tile cards)
          return card.shadowRoot?.querySelector('ha-card') || card;
        }
      },
      
      // Mushroom Cards (HACS)
      'mushroom-entity-card': {
        getVisualElement: (card) => card.shadowRoot?.querySelector('ha-card') || card,
        findEntityElement: (card, entityId) => {
          return card.shadowRoot?.querySelector('.container') || 
                 card.shadowRoot?.querySelector('mushroom-shape-icon')?.parentElement ||
                 card;
        }
      },
      
      'mushroom-light-card': {
        getVisualElement: (card) => card.shadowRoot?.querySelector('ha-card') || card,
        findEntityElement: (card, entityId) => {
          return card.shadowRoot?.querySelector('.container') || card;
        }
      },
      
      // Custom Button Card (HACS)
      'button-card': {
        getVisualElement: (card) => card.shadowRoot?.querySelector('ha-card') || card,
        findEntityElement: (card, entityId) => card // No shadow root
      },
      
      // Generic fallback
      '_generic': {
        getVisualElement: (card) => card.shadowRoot?.querySelector('ha-card') || card,
        findEntityElement: (card, entityId) => {
          // Try heuristics
          let element = card.shadowRoot?.querySelector(`[data-entity="${entityId}"]`) ||
                        card.querySelector(`[data-entity="${entityId}"]`);
          if (element) return element;
          
          element = card.shadowRoot?.querySelector('.entity, .card-content, .container') ||
                    card.querySelector('.entity, .card-content, .container');
          if (element) return element;
          
          return card; // Fallback to card itself
        }
      }
    };
  }

  /**
   * Get handler for card type
   */
  getCardHandler(card) {
    const tagName = card.tagName.toLowerCase();
    
    // Try exact match
    if (this.cardHandlers[tagName]) {
      return this.cardHandlers[tagName];
    }
    
    // Try Mushroom cards pattern
    if (tagName.startsWith('mushroom-')) {
      return this.cardHandlers['mushroom-entity-card'];
    }
    
    // Generic fallback
    return this.cardHandlers['_generic'];
  }

  /**
   * Get handler type name for debugging
   */
  getHandlerType(card) {
    const tagName = card.tagName.toLowerCase();
    
    if (this.cardHandlers[tagName]) {
      return `Standard (${tagName})`;
    }
    
    if (tagName.startsWith('mushroom-')) {
      return '🍄 Mushroom Card';
    }
    
    if (tagName === 'button-card') {
      return '🎨 Custom Button Card';
    }
    
    return '🔧 Generic Handler';
  }

  /**
   * Find container element for entity (with visual boundaries)
   */
  findContainerElement(entityElement) {
    // Special case for ALL HUI cards with shadowRoot:
    // entityElement is ha-card (or child) inside shadowRoot,
    // but border should go on the hui-XXX-card host element
    if (entityElement.getRootNode().host) {
      const host = entityElement.getRootNode().host;
      const hostTag = host.tagName.toLowerCase();
      
      // All HUI cards follow pattern: hui-XXX-card with ha-card in shadowRoot
      if (hostTag.startsWith('hui-') && hostTag.endsWith('-card')) {
        return host; // Return the hui-XXX-card element for border
      }
    }
    
    let current = entityElement;
    let depth = 0;
    const maxDepth = 10;
    
    while (current && depth < maxDepth) {
      // Check if element has visual container properties
      const styles = window.getComputedStyle(current);
      const hasBackground = styles.backgroundColor !== 'rgba(0, 0, 0, 0)' && styles.backgroundColor !== 'transparent';
      const hasBorder = styles.borderWidth !== '0px';
      const hasShadow = styles.boxShadow !== 'none';
      const hasPadding = parseFloat(styles.padding) > 0;
      
      // Common card container classes/tags
      const isCard = current.tagName.toLowerCase().includes('card') || 
                     current.className.includes('card') ||
                     current.className.includes('entity');
      
      if ((hasBackground || hasBorder || hasShadow || hasPadding) && isCard) {
        return current;
      }
      
      current = current.parentElement;
      depth++;
    }
    
    // Fallback to entity element itself
    return entityElement;
  }

  /**
    }
    
    if (!tagName.startsWith('hui-')) {
      return '🔧 Custom Card (Generic Handler)';
    }
    
    return '📦 Generic Fallback';
  }

  /**
   * Initialize the overlay system
   */
  async init(hass) {
    this.hass = hass;
    
    await this.waitForCards();
    this.patchCards();
    this.startLockStatusCheck();
    
    // HARDCODED DEBUG MODE FOR TESTING
    this.debugEnabled = true;
    
    // Wait for document.body to be ready before adding debug button
    if (document.body) {
      this.createDebugButton();
      console.log('[Entity Lock Manager] � Debug button created');
    } else {
      setTimeout(() => {
        this.createDebugButton();
      }, 1000);
    }
    
    // Initialize debug module if it exists
    if (typeof EntityLockDebug !== 'undefined') {
      this.debugModule = new EntityLockDebug(this);
      this.debugModule.init();
    }
  }

  /**
   * Add debug button to test overlay
   */
  findAllCards() {
    const cards = [];
    const foundCards = new Set(); // Prevent duplicates
    
    /**
     * Recursively search for cards in element and its shadow DOM
     */
    const searchInElement = (element, depth = 0) => {
      if (!element || depth > 10) return; // Prevent infinite recursion
      
      // Check if this element itself is a card
      const tagName = element.tagName?.toLowerCase();
      if (tagName && this.isCardElement(tagName)) {
        if (!foundCards.has(element)) {
          foundCards.add(element);
          cards.push(element);
        }
      }
      
      // Search in shadowRoot if available
      if (element.shadowRoot) {
        const shadowChildren = element.shadowRoot.querySelectorAll('*');
        shadowChildren.forEach(child => searchInElement(child, depth + 1));
      }
      
      // Search in regular children
      if (element.children) {
        Array.from(element.children).forEach(child => {
          searchInElement(child, depth + 1);
        });
      }
    };
    
    try {
      // Start from the main panel
      const homeAssistant = document.querySelector('home-assistant');
      const main = homeAssistant?.shadowRoot?.querySelector('home-assistant-main');
      const partialPanel = main?.shadowRoot?.querySelector('partial-panel-resolver');
      const lovelacePanel = partialPanel?.querySelector('ha-panel-lovelace');
      const huiRoot = lovelacePanel?.shadowRoot?.querySelector('hui-root');
      
      if (huiRoot) {
        // Search in hui-root and all its descendants
        searchInElement(huiRoot, 0);
      } else {
        // Fallback: search from document root
        console.warn('[Entity Lock Manager] Could not find hui-root, searching from document');
        searchInElement(document.body, 0);
      }
      
    } catch (error) {
      console.error('[Entity Lock Manager] Error finding cards:', error);
    }
    
    console.log(`[Entity Lock Manager] Found ${cards.length} cards in view`);
    return cards;
  }

  /**
   * Check if element tagName is a card type
   */
  isCardElement(tagName) {
    // EXCLUDE hui-card wrapper - it's just a container!
    if (tagName === 'hui-card') {
      return false;
    }
    
    // Standard Home Assistant cards
    if (tagName.startsWith('hui-') && tagName.endsWith('-card')) {
      return true;
    }
    
    // Custom cards (common patterns)
    const customCardPatterns = [
      'mushroom-',      // Mushroom cards
      'button-card',    // Custom button card
      'mini-graph-card', // Mini graph card
      'custom-',        // Generic custom card prefix
      'lovelace-',      // Lovelace custom cards
      'card-mod',       // Card-mod
      'stack-in-card',  // Stack-in-card
      'vertical-stack-in-card',
      'horizontal-stack',
      'vertical-stack',
      'grid-card',
      'swipe-card',
      'layout-card',
      'auto-entities',
    ];
    
    for (const pattern of customCardPatterns) {
      if (tagName.includes(pattern)) {
        return true;
      }
    }
    
    // Check if element has card-like properties
    // (has config property or _config property)
    return false;
  }

  /**
   * Highlight a card
   */
  highlightCard(card, isPatched) {
    const highlight = document.createElement('div');
    highlight.classList.add('entity-lock-highlight');
    highlight.style.cssText = `
      position: absolute;
      top: 0;
      left: 0;
      right: 0;
      bottom: 0;
      border: 3px solid ${isPatched ? 'var(--success-color, green)' : 'var(--error-color, red)'};
      pointer-events: none;
      z-index: 9998;
      border-radius: 8px;
      background: ${isPatched ? 'rgba(0, 255, 0, 0.1)' : 'rgba(255, 0, 0, 0.1)'};
    `;
    
    card.style.position = 'relative';
    card.appendChild(highlight);
  }

  /**
   * Remove highlight from card
   */
  unhighlightCard(card) {
    const highlights = card.querySelectorAll('.entity-lock-highlight');
    highlights.forEach(h => h.remove());
  }

  /**
   * Flash a card to draw attention
   */
  flashCard(card) {
    let count = 0;
    const interval = setInterval(() => {
      if (count % 2 === 0) {
        this.highlightCard(card, true);
      } else {
        this.unhighlightCard(card);
      }
      count++;
      if (count > 6) {
        clearInterval(interval);
        this.unhighlightCard(card);
      }
    }, 200);
  }

  /**
   * Wait for standard cards to be defined
   */
  async waitForCards() {
    const cardTypes = [
      'hui-entities-card',
      'hui-glance-card',
      'hui-button-card',
      'hui-entity-button-card',
      'hui-light-card',
      'hui-thermostat-card',
      'hui-sensor-card',
      'hui-gauge-card',
      'hui-history-graph-card',
      'hui-picture-entity-card',
      'hui-picture-glance-card',
      'hui-tile-card',
      'hui-switch-card',
    ];

    
    // Add timeout to prevent infinite wait
    const timeout = new Promise(resolve => setTimeout(() => {
      resolve('timeout');
    }, 5000));
    
    const checkCards = async () => {
      for (const cardType of cardTypes) {
        try {
          await customElements.whenDefined(cardType);
        } catch (e) {
          console.warn('[Entity Lock Manager] waitForCards:', cardType, '- not available');
        }
      }
      return 'done';
    };
    
    const result = await Promise.race([checkCards(), timeout]);
  }

  /**
   * Patch all standard cards to add lock overlay
   */
  patchCards() {
    
    // Patch entities card
    this.patchEntitiesCard();
    
    // Patch glance card
    this.patchGlanceCard();
    
    // Patch button/tile cards
    this.patchButtonCard();
    
    // Patch entity cards
    this.patchEntityCard();
    
    
    // Also watch for dynamically added cards
    this.observeCards();
  }
  
  /**
   * Observe DOM for dynamically added cards
   */
  observeCards() {
    // Wait a bit for DOM to be ready
    setTimeout(() => {
      const panel = document.querySelector('home-assistant')
        ?.shadowRoot?.querySelector('home-assistant-main')
        ?.shadowRoot?.querySelector('partial-panel-resolver ha-panel-lovelace');
      
      if (!panel?.shadowRoot) {
        console.warn('[Entity Lock Manager] observeCards: Panel not ready, retrying...');
        setTimeout(() => this.observeCards(), 2000);
        return;
      }
      
      const huiRoot = panel.shadowRoot.querySelector('hui-root');
      if (!huiRoot?.shadowRoot) {
        console.warn('[Entity Lock Manager] observeCards: hui-root not ready, retrying...');
        setTimeout(() => this.observeCards(), 2000);
        return;
      }
      
      
      // Process existing cards immediately
      this.processExistingCards();
      
      // Watch for new cards
      const observer = new MutationObserver(() => {
        this.processExistingCards();
      });
      
      observer.observe(huiRoot.shadowRoot, {
        childList: true,
        subtree: true
      });
      
    }, 1000);
  }
  
  /**
   * Process all existing cards
   */
  processExistingCards() {
    const cards = this.findAllCards();
    
    let newCards = 0;
    cards.forEach(card => {
      if (!this.patchedCards.includes(card)) {
        this.processCard(card, card.tagName.replace('hui-', '').replace('-card', ''));
        newCards++;
      }
    });
  }

  /**
   * Patch entities card
   */
  patchEntitiesCard() {
    try {
      const EntitiesCard = customElements.get('hui-entities-card');
      if (!EntitiesCard) return;

      const originalConnectedCallback = EntitiesCard.prototype.connectedCallback;
      const self = this;

      EntitiesCard.prototype.connectedCallback = function() {
        if (originalConnectedCallback) {
          originalConnectedCallback.call(this);
        }
        self.processCard(this, 'entities');
      };
    } catch (e) {
      console.warn('[Entity Lock Manager] Could not patch entities card:', e);
    }
  }

  /**
   * Patch glance card
   */
  patchGlanceCard() {
    try {
      const GlanceCard = customElements.get('hui-glance-card');
      if (!GlanceCard) return;

      const originalConnectedCallback = GlanceCard.prototype.connectedCallback;
      const self = this;

      GlanceCard.prototype.connectedCallback = function() {
        if (originalConnectedCallback) {
          originalConnectedCallback.call(this);
        }
        self.processCard(this, 'glance');
      };
    } catch (e) {
      console.warn('[Entity Lock Manager] Could not patch glance card:', e);
    }
  }

  /**
   * Patch button cards
   */
  patchButtonCard() {
    try {
      const ButtonCard = customElements.get('hui-button-card');
      if (!ButtonCard) return;

      const originalConnectedCallback = ButtonCard.prototype.connectedCallback;
      const self = this;

      ButtonCard.prototype.connectedCallback = function() {
        if (originalConnectedCallback) {
          originalConnectedCallback.call(this);
        }
        self.processCard(this, 'button');
      };
    } catch (e) {
      console.warn('[Entity Lock Manager] Could not patch button card:', e);
    }
  }

  /**
   * Patch entity cards (light, thermostat, etc.)
   */
  patchEntityCard() {
    const cardTypes = [
      'hui-light-card',
      'hui-thermostat-card',
      'hui-sensor-card',
      'hui-tile-card',
    ];

    cardTypes.forEach(cardType => {
      try {
        const Card = customElements.get(cardType);
        if (!Card) return;

        const originalConnectedCallback = Card.prototype.connectedCallback;
        const self = this;

        Card.prototype.connectedCallback = function() {
          if (originalConnectedCallback) {
            originalConnectedCallback.call(this);
          }
          self.processCard(this, cardType.replace('hui-', '').replace('-card', ''));
        };
      } catch (e) {
        console.warn(`[Entity Lock Manager] Could not patch ${cardType}:`, e);
      }
    });
  }

  /**
   * Process a card and add lock overlays
   */
  async processCard(card, cardType) {
    if (!card._config) return;
    
    // Prevent double processing
    if (card._lockManagerProcessed) return;
    card._lockManagerProcessed = true;

    // Track patched cards for debug mode
    this.patchedCards.push(card);
    

    // Extract entities from config
    const entities = this.extractEntities(card._config);
    
    if (entities.length === 0) return;

    // Register this card view
    this.registerCardView(entities, cardType);

    // Add lock overlays
    this.addLockOverlays(card, entities);

    // Intercept clicks
    this.interceptClicks(card, entities);
  }

  /**
   * Extract entity IDs from card config
   */
  extractEntities(config) {
    const entities = [];

    // Single entity
    if (config.entity) {
      entities.push(config.entity);
    }

    // Multiple entities
    if (config.entities) {
      config.entities.forEach(entity => {
        if (typeof entity === 'string') {
          entities.push(entity);
        } else if (entity.entity) {
          entities.push(entity.entity);
        }
      });
    }

    return entities;
  }

  /**
   * Register card view with backend
   */
  async registerCardView(entities, cardType) {
    const viewPath = window.location.pathname;

    for (const entityId of entities) {
      try {
        await this.hass.connection.sendMessage({
          type: 'entity_lock_manager/register_card_view',
          entity_id: entityId,
          view_path: viewPath,
          card_type: cardType,
        });
      } catch (e) {
        // Backend might not have WebSocket API yet
      }
    }
  }

  /**
   * Add lock overlays to card
   */
  async addLockOverlays(card, entities) {
    // Wait a bit for card to render
    await new Promise(resolve => setTimeout(resolve, 100));

    for (const entityId of entities) {
      // Trust our local set first (avoids race condition with backend)
      let isLocked = this.lockedEntities.has(entityId);
      
      // Only query backend if we don't have it in our set
      if (!isLocked) {
        isLocked = await this.checkLockStatus(entityId);
      }
      
      if (isLocked) {
        this.showLockIcon(card, entityId);
      }
    }
  }

  /**
   * Check if entity is locked
   */
  async checkLockStatus(entityId) {
    try {
      const response = await this.hass.connection.sendMessagePromise({
        type: 'entity_lock_manager/check_lock_status',
        entity_id: entityId,
      });

      if (response.locked) {
        this.lockedEntities.add(entityId);
        return true;
      } else {
        this.lockedEntities.delete(entityId);
        return false;
      }
    } catch (e) {
      // WebSocket command not available yet
      return false;
    }
  }

  /**
   * Show lock icon on entity (top-right corner of entity container)
   */
  showLockIcon(card, entityId) {
    // Find the element showing this entity
    const entityElement = this.findEntityElement(card, entityId);
    
    if (!entityElement) {
      console.warn(`[Entity Lock Manager] ⚠️ Could not find element for ${entityId} in card ${card.tagName}`);
      return;
    }

    // Check if overlay already exists
    const existingOverlay = entityElement.querySelector('.entity-lock-overlay');
    if (existingOverlay) {
      return;
    }

    // Debug log for toggle-entity-row specifically
    if (entityElement.tagName === 'HUI-TOGGLE-ENTITY-ROW') {
      console.log(`[Entity Lock Manager] � Toggle row for ${entityId}:`, entityElement);
      console.log(`[Entity Lock Manager] � Has shadowRoot:`, !!entityElement.shadowRoot);
      console.log(`[Entity Lock Manager] 🔍 Container inside shadowRoot:`, entityElement.shadowRoot?.querySelector('.container'));
    }

    // Make entity element relative for positioning overlay
    const currentPosition = window.getComputedStyle(entityElement).position;
    if (currentPosition === 'static') {
      entityElement.style.position = 'relative';
    }

    // Create overlay element that covers the entire entity with a border
    const overlay = document.createElement('div');
    overlay.classList.add('entity-lock-overlay');
    overlay.dataset.entityId = entityId;
    overlay.style.cssText = `
      position: absolute;
      top: 0;
      left: 0;
      right: 0;
      bottom: 0;
      border: 2px solid #ff0000;
      border-radius: 8px;
      background: rgba(255, 0, 0, 0.6);
      pointer-events: auto;
      z-index: 9999;
      box-sizing: border-box;
      cursor: not-allowed;
    `;

    // Add click blocker to overlay - capture ALL pointer events
    const blockEvent = (e) => {
      e.stopPropagation();
      e.stopImmediatePropagation();
      e.preventDefault();
      
      // Show PIN dialog only on click
      if (e.type === 'click') {
        this.showPinDialog(entityId);
      }
    };
    
    // Block all interaction events
    overlay.addEventListener('click', blockEvent, { capture: true });
    overlay.addEventListener('mousedown', blockEvent, { capture: true });
    overlay.addEventListener('mouseup', blockEvent, { capture: true });
    overlay.addEventListener('touchstart', blockEvent, { capture: true });
    overlay.addEventListener('touchend', blockEvent, { capture: true });
    overlay.addEventListener('pointerdown', blockEvent, { capture: true });
    overlay.addEventListener('pointerup', blockEvent, { capture: true });

    // Add overlay to entity element
    entityElement.appendChild(overlay);
    entityElement.dataset.lockedElement = 'true';

    // Create lock badge - small badge in top-left corner, slightly outside
    const badge = document.createElement('div');
    badge.classList.add('entity-lock-icon', 'entity-lock-badge');
    badge.dataset.entityId = entityId;
    
    // Style badge as small badge in top-left corner
    badge.innerHTML = '<ha-icon icon="mdi:lock" style="--mdc-icon-size: 14px; color: white;"></ha-icon>';
    badge.style.cssText = `
      position: absolute;
      top: -8px;
      left: -8px;
      background: #ff5252;
      color: white;
      border-radius: 50%;
      width: 24px;
      height: 24px;
      display: flex;
      align-items: center;
      justify-content: center;
      font-size: 12px;
      font-weight: 700;
      z-index: 10001;
      pointer-events: none;
      box-shadow: 0 2px 8px rgba(0, 0, 0, 0.5);
      border: 2px solid white;
      animation: lock-badge-appear 0.3s cubic-bezier(0.34, 1.56, 0.64, 1);
    `;

    // Add badge to entity element (on top of overlay)
    entityElement.appendChild(badge);

    // Add animation styles if not already added
    if (!document.getElementById('lock-badge-styles')) {
      const style = document.createElement('style');
      style.id = 'lock-badge-styles';
      style.textContent = `
        @keyframes lock-badge-appear {
          from {
            opacity: 0;
            transform: scale(0.3);
          }
          to {
            opacity: 1;
            transform: scale(1);
          }
        }
        
        @keyframes lock-badge-disappear {
          from {
            opacity: 1;
            transform: scale(1);
          }
          to {
            opacity: 0;
            transform: scale(0.3);
          }
        }
        
        .entity-lock-badge:hover {
          transform: scale(1.15);
          transition: transform 0.15s ease-out;
        }
      `;
      document.head.appendChild(style);
    }
  }

  /**
   * Remove lock icon from entity
   */
  removeLockIcon(card, entityId) {
    const entityElement = this.findEntityElement(card, entityId);
    if (!entityElement) {
      return;
    }

    // Remove lock badge
    const badge = entityElement.querySelector('.entity-lock-badge');
    if (badge) {
      badge.remove();
    }

    // Remove overlay with red border
    const overlay = entityElement.querySelector('.entity-lock-overlay');
    if (overlay) {
      overlay.remove();
    }

    // Remove locked element marker
    if (entityElement.dataset.lockedElement === 'true') {
      delete entityElement.dataset.lockedElement;
    }
  }

  /**
   * Find element displaying entity
   */
  findEntityElement(card, entityId) {
    const handler = this.getCardHandler(card);
    return handler.findEntityElement(card, entityId);
  }

  /**
   * Intercept clicks on locked entities
   */
  interceptClicks(card, entities) {
    card.addEventListener('click', (e) => {
      // Find which entity was clicked
      const clickedEntity = this.findClickedEntity(e.target, entities);
      
      if (!clickedEntity) return;
      
      const isLocked = this.lockedEntities.has(clickedEntity);
      
      if (!isLocked) return;

      // IMMEDIATELY stop the event before anything else
      e.stopPropagation();
      e.stopImmediatePropagation();
      e.preventDefault();
      

      // Show PIN dialog (async, but event already blocked)
      this.showPinDialog(clickedEntity);
    }, { capture: true }); // Use capture phase with options object
  }

  /**
   * Find which entity was clicked
   */
  findClickedEntity(target, entities) {
    // Traverse up to find entity row
    let element = target;
    let depth = 0;
    
    while (element && depth < 20) {
      const tagName = element.tagName;
      
      // Found an entity row?
      if (tagName && (
        tagName === 'HUI-SENSOR-ENTITY-ROW' ||
        tagName === 'HUI-TOGGLE-ENTITY-ROW' ||
        tagName === 'HUI-GENERIC-ENTITY-ROW' ||
        tagName === 'HUI-BUTTON-CARD'
      )) {
        // Get the parent card to find config
        let card = element;
        while (card && (!card.tagName?.startsWith('HUI-') || !card.tagName?.endsWith('-CARD'))) {
          card = card.parentElement || card.getRootNode()?.host;
          if (!card) break;
        }
        
        if (card && card._config) {
          // For entities-card: match by row index
          if (card.tagName === 'HUI-ENTITIES-CARD' && card._config.entities) {
            // Find all row divs
            const allRows = card.shadowRoot?.querySelectorAll('#states > div');
            if (allRows) {
              // Find which row was clicked
              for (let i = 0; i < allRows.length; i++) {
                const rowDiv = allRows[i];
                const rowElement = rowDiv.querySelector('[class*="entity-row"], hui-toggle-entity-row, hui-sensor-entity-row, hui-generic-entity-row');
                
                // Check if clicked element is this row or inside it
                if (rowElement === element || rowElement?.contains(element)) {
                  // Match row index to entity in config
                  const entityConfig = card._config.entities[i];
                  const entityId = typeof entityConfig === 'string' ? entityConfig : entityConfig?.entity;
                  
                  return entityId;
                }
              }
            }
          }
          
          // For button-card: use the entity directly
          if (card.tagName === 'HUI-BUTTON-CARD' && card._config?.entity) {
            return card._config.entity;
          }
        }
      }
      
      element = element.parentElement || element.getRootNode()?.host;
      depth++;
    }

    return null;
  }

  /**
   * Show PIN entry dialog (BubbleCard style with dots and keypad)
   */
  async showPinDialog(entityId) {
    
    const state = this.hass.states[entityId];
    const friendlyName = state?.attributes?.friendly_name || entityId;
    
    // Create backdrop
    const backdrop = document.createElement('div');
    backdrop.className = 'entity-lock-backdrop';
    backdrop.style.cssText = `
      position: fixed;
      top: 0;
      left: 0;
      right: 0;
      bottom: 0;
      background: rgba(0,0,0,0.6);
      z-index: 10000;
      backdrop-filter: blur(2px);
    `;

    // Create popover
    const popover = document.createElement('div');
    popover.className = 'entity-lock-popover';
    popover.style.cssText = `
      position: fixed;
      top: 50%;
      left: 50%;
      transform: translate(-50%, -50%);
      background: var(--card-background-color, #fff);
      border-radius: 16px;
      padding: 28px;
      box-shadow: 0 8px 32px rgba(0,0,0,0.3);
      z-index: 10001;
      min-width: 300px;
      max-width: 90vw;
    `;

    popover.innerHTML = `
      <div style="text-align: center; margin-bottom: 24px;">
        <ha-icon icon="mdi:lock" style="--mdc-icon-size: 42px; color: var(--primary-color); margin-bottom: 12px;"></ha-icon>
        <h3 style="margin: 0 0 8px 0; color: var(--primary-text-color); font-size: 20px;">${friendlyName}</h3>
        <p style="margin: 0; color: var(--secondary-text-color); font-size: 14px;">Enter 4-digit PIN to unlock</p>
      </div>
      <div class="pin-display" style="
        display: flex;
        justify-content: center;
        gap: 14px;
        margin-bottom: 24px;
      ">
        <div class="pin-dot" style="width: 18px; height: 18px; border-radius: 50%; border: 2px solid var(--secondary-text-color); background: transparent; transition: all 0.2s;"></div>
        <div class="pin-dot" style="width: 18px; height: 18px; border-radius: 50%; border: 2px solid var(--secondary-text-color); background: transparent; transition: all 0.2s;"></div>
        <div class="pin-dot" style="width: 18px; height: 18px; border-radius: 50%; border: 2px solid var(--secondary-text-color); background: transparent; transition: all 0.2s;"></div>
        <div class="pin-dot" style="width: 18px; height: 18px; border-radius: 50%; border: 2px solid var(--secondary-text-color); background: transparent; transition: all 0.2s;"></div>
      </div>
      <div class="pin-keypad" style="
        display: grid;
        grid-template-columns: repeat(3, 1fr);
        gap: 10px;
        margin-bottom: 16px;
      ">
        ${[1,2,3,4,5,6,7,8,9,'',0,'⌫'].map(key => `
          <button class="pin-key" data-key="${key}" style="
            padding: 18px;
            background: var(--secondary-background-color, #f0f0f0);
            border: none;
            border-radius: 10px;
            font-size: 20px;
            font-weight: 600;
            color: var(--primary-text-color);
            cursor: ${key === '' ? 'default' : 'pointer'};
            transition: all 0.2s;
            ${key === '' ? 'visibility: hidden;' : ''}
            user-select: none;
          ">${key}</button>
        `).join('')}
      </div>
      <button class="pin-cancel" style="
        width: 100%;
        padding: 14px;
        background: transparent;
        border: 1px solid var(--divider-color);
        border-radius: 10px;
        color: var(--secondary-text-color);
        cursor: pointer;
        font-size: 15px;
        transition: all 0.2s;
      ">Cancel</button>
    `;

    document.body.appendChild(backdrop);
    document.body.appendChild(popover);

    const pinDots = popover.querySelectorAll('.pin-dot');
    let enteredPin = '';

    const updatePinDisplay = () => {
      pinDots.forEach((dot, index) => {
        dot.style.background = index < enteredPin.length ? 'var(--primary-color)' : 'transparent';
        dot.style.borderColor = index < enteredPin.length ? 'var(--primary-color)' : 'var(--secondary-text-color)';
      });
    };

    const showWrongPinAnimation = () => {
      // Shake animation
      popover.style.animation = 'shake 0.4s';
      
      // Turn dots red
      pinDots.forEach(dot => {
        dot.style.background = 'var(--error-color, #ff5252)';
        dot.style.borderColor = 'var(--error-color, #ff5252)';
      });
      
      setTimeout(() => {
        popover.style.animation = '';
        enteredPin = '';
        updatePinDisplay();
      }, 500);
    };

    const closePopover = () => {
      backdrop.remove();
      popover.remove();
    };

    // Handle key clicks
    popover.querySelectorAll('.pin-key').forEach(key => {
      if (key.dataset.key === '') return;
      
      const value = key.dataset.key;

      // Hover effects
      key.addEventListener('mouseenter', () => {
        if (value !== '') {
          key.style.background = 'var(--primary-color)';
          key.style.color = 'white';
        }
      });
      
      key.addEventListener('mouseleave', () => {
        key.style.background = 'var(--secondary-background-color, #f0f0f0)';
        key.style.color = 'var(--primary-text-color)';
      });

      const handleKeyClick = async (e) => {
        e.stopPropagation();
        e.preventDefault();

        if (value === '⌫') {
          enteredPin = enteredPin.slice(0, -1);
          updatePinDisplay();
        } else if (enteredPin.length < 4) {
          enteredPin += value;
          updatePinDisplay();

          if (enteredPin.length === 4) {
            // Verify PIN
            setTimeout(async () => {
              try {
                await this.hass.connection.sendMessagePromise({
                  type: 'entity_lock_manager/unlock_with_pin',
                  entity_id: entityId,
                  pin_code: enteredPin,
                });

                // Success - remove lock icon and red border
                this.lockedEntities.delete(entityId);
                const lockIcons = document.querySelectorAll(`.entity-lock-icon[data-entity-id="${entityId}"]`);
                lockIcons.forEach(icon => {
                  icon.remove();
                });

                // Remove red border from containers
                document.querySelectorAll('[data-locked-container="true"]').forEach(container => {
                  container.style.border = '';
                  delete container.dataset.lockedContainer;
                });

                closePopover();
                
              } catch (error) {
                console.error('[Entity Lock Manager] Unlock failed:', error);
                showWrongPinAnimation();
              }
            }, 200);
          }
        }
      };
      
      key.addEventListener('click', handleKeyClick);
      key.addEventListener('touchend', handleKeyClick, { passive: false });
    });

    // Cancel button
    const handleCancelClick = (e) => {
      e.stopPropagation();
      e.preventDefault();
      closePopover();
    };
    popover.querySelector('.pin-cancel').addEventListener('click', handleCancelClick);
    popover.querySelector('.pin-cancel').addEventListener('touchend', handleCancelClick, { passive: false });

    // Backdrop click
    backdrop.addEventListener('click', closePopover);
    backdrop.addEventListener('touchend', closePopover, { passive: false });

    // Add shake animation CSS if not exists
    if (!document.getElementById('entity-lock-shake-styles')) {
      const style = document.createElement('style');
      style.id = 'entity-lock-shake-styles';
      style.textContent = `
        @keyframes shake {
          0%, 100% { transform: translate(-50%, -50%) translateX(0); }
          10%, 30%, 50%, 70%, 90% { transform: translate(-50%, -50%) translateX(-10px); }
          20%, 40%, 60%, 80% { transform: translate(-50%, -50%) translateX(10px); }
        }
      `;
      document.head.appendChild(style);
    }
  }

  /**
   * Handle dialog close cleanup
   */
  handleDialogClose(entityId) {
    // Remove lock icons for this entity
    const lockIcons = document.querySelectorAll(`.entity-lock-icon[data-entity-id="${entityId}"]`);
    lockIcons.forEach(icon => icon.remove());

    // Remove red borders
    document.querySelectorAll('[data-locked-container="true"]').forEach(container => {
      container.style.border = '';
      delete container.dataset.lockedContainer;
    });
  }

  /**
   * Show notification
   */
  showNotification(title, message) {
    const notification = document.createElement('div');
    notification.style.cssText = `
      position: fixed;
      top: 72px;
      right: 16px;
      background: var(--primary-color);
      color: white;
      padding: 16px 24px;
      border-radius: 8px;
      box-shadow: 0 4px 8px rgba(0,0,0,0.3);
      z-index: 10001;
      animation: slideIn 0.3s ease;
    `;
    
    notification.innerHTML = `
      <strong>${title}</strong><br>
      ${message}
    `;

    document.body.appendChild(notification);

    setTimeout(() => {
      notification.style.animation = 'slideOut 0.3s ease';
      setTimeout(() => notification.remove(), 300);
    }, 3000);
  }

  /**
   * Start periodic lock status check
   */
  startLockStatusCheck() {
    // Check every 30 seconds
    this.checkInterval = setInterval(() => {
      this.refreshLockStatus();
    }, 30000);
  }

  /**
   * Create debug button for testing
   */
  createDebugButton() {
    if (!document.body) {
      console.error('[Entity Lock Manager] ❌ document.body not ready!');
      return;
    }
    
    const button = document.createElement('button');
    button.textContent = '🔍 Debug';
    button.id = 'entity-lock-debug-button';
    button.style.cssText = `
      position: fixed;
      bottom: 20px;
      right: 20px;
      z-index: 10000;
      padding: 12px 20px;
      background: linear-gradient(135deg, #667eea 0%, #764ba2 100%);
      color: white;
      border: none;
      border-radius: 25px;
      cursor: pointer;
      font-weight: bold;
      box-shadow: 0 4px 15px rgba(102, 126, 234, 0.4);
      transition: all 0.3s ease;
    `;
    
    button.addEventListener('mouseenter', () => {
      button.style.transform = 'scale(1.05)';
      button.style.boxShadow = '0 6px 20px rgba(102, 126, 234, 0.6)';
    });
    
    button.addEventListener('mouseleave', () => {
      button.style.transform = 'scale(1)';
      button.style.boxShadow = '0 4px 15px rgba(102, 126, 234, 0.4)';
    });
    
    button.addEventListener('click', () => {
      this.showDebugInfo();
    });
    
    document.body.appendChild(button);
  }

  /**
   * Show debug panel with testing tools (Original Version)
   */
  showDebugInfo() {
    // Remove existing panel
    const existing = document.getElementById('entity-lock-debug-panel');
    if (existing) existing.remove();
    
    // Ensure cards are patched before getting stats
    this.patchCards();
    
    const cards = this.findAllCards();
    const stats = this.getDebugStats();
    
    const panel = document.createElement('div');
    panel.id = 'entity-lock-debug-panel';
    panel.style.cssText = `
      position: fixed;
      top: 50%;
      left: 50%;
      transform: translate(-50%, -50%);
      width: 450px;
      max-height: 85vh;
      background: #1a1a1a;
      border-radius: 16px;
      box-shadow: 0 12px 48px rgba(0,0,0,0.8);
      z-index: 10000;
      font-family: var(--paper-font-body1_-_font-family);
      color: #ffffff;
      display: flex;
      flex-direction: column;
      overflow: hidden;
    `;
    
    // Add custom scrollbar styles
    const style = document.createElement('style');
    style.textContent = `
      #entity-lock-debug-panel::-webkit-scrollbar,
      #entity-lock-debug-panel *::-webkit-scrollbar {
        width: 8px;
        height: 8px;
      }
      #entity-lock-debug-panel::-webkit-scrollbar-track,
      #entity-lock-debug-panel *::-webkit-scrollbar-track {
        background: rgba(255,255,255,0.05);
        border-radius: 4px;
      }
      #entity-lock-debug-panel::-webkit-scrollbar-thumb,
      #entity-lock-debug-panel *::-webkit-scrollbar-thumb {
        background: rgba(255,255,255,0.2);
        border-radius: 4px;
      }
      #entity-lock-debug-panel::-webkit-scrollbar-thumb:hover,
      #entity-lock-debug-panel *::-webkit-scrollbar-thumb:hover {
        background: rgba(255,255,255,0.3);
      }
    `;
    document.head.appendChild(style);
    
    panel.innerHTML = `
      <div id="dialog-header" style="
        display: flex; 
        justify-content: space-between; 
        align-items: center; 
        padding: 10px 16px 8px 16px;
        border-bottom: 1px solid rgba(255,255,255,0.1);
        cursor: move;
        user-select: none;
      ">
        <div>
          <h2 style="margin: 0 0 2px 0; font-size: 16px; font-weight: 700; background: linear-gradient(135deg, #ff5252 0%, #ff9800 100%); -webkit-background-clip: text; -webkit-text-fill-color: transparent; pointer-events: none;">
            🔐 Entity Lock Manager
          </h2>
          <div style="font-size: 9px; color: rgba(255,255,255,0.6); pointer-events: none;">Debug Panel & Card Inspector • Drag to move</div>
        </div>
        <div style="display: flex; gap: 6px;">
          <button id="minimize-button" style="
            padding: 4px 8px;
            border: none;
            border-radius: 6px;
            background: rgba(156, 39, 176, 0.2);
            color: #ab47bc;
            cursor: pointer;
            font-size: 13px;
            font-weight: 600;
            border: 1px solid rgba(156, 39, 176, 0.3);
            transition: all 0.2s;
            line-height: 1;
          " onmouseover="this.style.background='rgba(156, 39, 176, 0.3)'" onmouseout="this.style.background='rgba(156, 39, 176, 0.2)'">−</button>
          <button id="help-button" style="
            padding: 4px 8px;
            border: none;
            border-radius: 6px;
            background: rgba(66, 165, 245, 0.2);
            color: #42a5f5;
            cursor: pointer;
            font-size: 13px;
            font-weight: 600;
            border: 1px solid rgba(66, 165, 245, 0.3);
            transition: all 0.2s;
            line-height: 1;
          " onmouseover="this.style.background='rgba(66, 165, 245, 0.3)'" onmouseout="this.style.background='rgba(66, 165, 245, 0.2)'">?</button>
          <button id="close-debug" style="
            padding: 4px 10px;
            border: none;
            border-radius: 6px;
            background: rgba(244, 67, 54, 0.2);
            color: #ff5252;
            cursor: pointer;
            font-size: 11px;
            font-weight: 600;
            border: 1px solid rgba(244, 67, 54, 0.3);
            transition: all 0.2s;
            line-height: 1;
          " onmouseover="this.style.background='rgba(244, 67, 54, 0.3)'" onmouseout="this.style.background='rgba(244, 67, 54, 0.2)'">✕ Close</button>
        </div>
      </div>
      <div id="dialog-content" style="
        padding: 20px 24px 24px 24px;
        overflow-y: auto;
        flex: 1;
        transition: max-height 0.3s cubic-bezier(0.4, 0, 0.2, 1), opacity 0.3s ease;
      ">
      
      <!-- Stats Card -->
      <div style="margin-bottom: 16px;">
        <div style="display: grid; grid-template-columns: repeat(4, 1fr); gap: 8px;">
          <div style="padding: 10px; background: rgba(33, 150, 243, 0.15); border-radius: 8px; border: 1px solid rgba(33, 150, 243, 0.3); text-align: center;">
            <div style="font-size: 18px; font-weight: 700; color: #42a5f5;">${stats.totalCards}</div>
            <div style="font-size: 9px; color: rgba(255,255,255,0.7); margin-top: 2px;">Cards</div>
          </div>
          <div style="padding: 10px; background: rgba(76, 175, 80, 0.15); border-radius: 8px; border: 1px solid rgba(76, 175, 80, 0.3); text-align: center;">
            <div style="font-size: 18px; font-weight: 700; color: #66bb6a;">${stats.patchedCards}</div>
            <div style="font-size: 9px; color: rgba(255,255,255,0.7); margin-top: 2px;">Patched</div>
          </div>
          <div style="padding: 10px; background: rgba(244, 67, 54, 0.15); border-radius: 8px; border: 1px solid rgba(244, 67, 54, 0.3); text-align: center;">
            <div style="font-size: 18px; font-weight: 700; color: #ef5350;">${stats.lockedEntities}</div>
            <div style="font-size: 9px; color: rgba(255,255,255,0.7); margin-top: 2px;">Locked</div>
          </div>
          <div style="padding: 10px; background: rgba(255, 152, 0, 0.15); border-radius: 8px; border: 1px solid rgba(255, 152, 0, 0.3); text-align: center;">
            <div style="font-size: 18px; font-weight: 700; color: #ffa726;">${stats.mixedLockCards}</div>
            <div style="font-size: 9px; color: rgba(255,255,255,0.7); margin-top: 2px;">Mixed</div>
          </div>
        </div>
      </div>

      <!-- Action Buttons -->
      <div style="display: flex; gap: 8px; margin-bottom: 18px;">
        <button id="lock-all-btn" style="
          flex: 1;
          padding: 12px;
          border: none;
          border-radius: 8px;
          background: rgba(255, 152, 0, 0.2);
          color: #ffa726;
          cursor: pointer;
          font-size: 12px;
          font-weight: 600;
          border: 1px solid rgba(255, 152, 0, 0.3);
          transition: all 0.2s;
        " onmouseover="this.style.background='rgba(255, 152, 0, 0.3)'" onmouseout="this.style.background='rgba(255, 152, 0, 0.2)'">
          🔒 Lock All
        </button>

        <button id="unlock-all-btn" style="
          flex: 1;
          padding: 12px;
          border: none;
          border-radius: 8px;
          background: rgba(76, 175, 80, 0.2);
          color: #66bb6a;
          cursor: pointer;
          font-size: 12px;
          font-weight: 600;
          border: 1px solid rgba(76, 175, 80, 0.3);
          transition: all 0.2s;
        " onmouseover="this.style.background='rgba(76, 175, 80, 0.3)'" onmouseout="this.style.background='rgba(76, 175, 80, 0.2)'">
          🔓 Unlock All
        </button>

        <button id="scan-cards-btn" style="
          flex: 1;
          padding: 12px;
          border: none;
          border-radius: 8px;
          background: rgba(33, 150, 243, 0.2);
          color: #42a5f5;
          cursor: pointer;
          font-size: 12px;
          font-weight: 600;
          border: 1px solid rgba(33, 150, 243, 0.3);
          transition: all 0.2s;
        " onmouseover="this.style.background='rgba(33, 150, 243, 0.3)'" onmouseout="this.style.background='rgba(33, 150, 243, 0.2)'">
          🔍 Scan Cards
        </button>
      </div>
      
      <!-- Tab Navigation -->
      <div style="display: flex; gap: 8px; margin-bottom: 16px; border-bottom: 2px solid rgba(255,255,255,0.1);">
        <button id="tab-cards" class="debug-tab active" style="
          flex: 1;
          padding: 12px;
          border: none;
          background: none;
          cursor: pointer;
          font-size: 13px;
          font-weight: 700;
          color: #42a5f5;
          border-bottom: 3px solid #42a5f5;
          transition: all 0.2s;
        ">
          🃏 Cards (${cards.length})
        </button>
        <button id="tab-entities" class="debug-tab" style="
          flex: 1;
          padding: 12px;
          border: none;
          background: none;
          cursor: pointer;
          font-size: 13px;
          font-weight: 700;
          color: rgba(255,255,255,0.5);
          border-bottom: 3px solid transparent;
          transition: all 0.2s;
        ">
          🏷️ Entities (${stats.totalEntities})
        </button>
        <button id="tab-scanner" class="debug-tab" style="
          flex: 1;
          padding: 12px;
          border: none;
          background: none;
          cursor: pointer;
          font-size: 13px;
          font-weight: 700;
          color: rgba(255,255,255,0.5);
          border-bottom: 3px solid transparent;
          transition: all 0.2s;
        ">
          🔍 Scanner
        </button>
      </div>
      
      <!-- Search Field for Cards -->
      <div id="search-cards-container" class="search-container" style="margin-bottom: 12px;">
        <input 
          type="text" 
          id="search-cards" 
          placeholder="🔍 Search cards by name, type, or entity..." 
          style="
            width: 100%;
            padding: 10px 12px;
            background: rgba(255,255,255,0.05);
            border: 1px solid rgba(255,255,255,0.2);
            border-radius: 8px;
            color: #ffffff;
            font-size: 12px;
            outline: none;
            transition: all 0.2s;
            box-sizing: border-box;
          "
          onfocus="this.style.borderColor='#42a5f5'; this.style.background='rgba(66,165,245,0.1)'"
          onblur="this.style.borderColor='rgba(255,255,255,0.2)'; this.style.background='rgba(255,255,255,0.05)'"
        />
      </div>

      <!-- Search Field for Entities -->
      <div id="search-entities-container" class="search-container" style="display: none; margin-bottom: 12px;">
        <input 
          type="text" 
          id="search-entities" 
          placeholder="🔍 Search entities by name, ID, domain, or card..." 
          style="
            width: 100%;
            padding: 10px 12px;
            background: rgba(255,255,255,0.05);
            border: 1px solid rgba(255,255,255,0.2);
            border-radius: 8px;
            color: #ffffff;
            font-size: 12px;
            outline: none;
            transition: all 0.2s;
            box-sizing: border-box;
          "
          onfocus="this.style.borderColor='#42a5f5'; this.style.background='rgba(66,165,245,0.1)'"
          onblur="this.style.borderColor='rgba(255,255,255,0.2)'; this.style.background='rgba(255,255,255,0.05)'"
        />
      </div>
      
      <!-- Tab Content -->
      <div id="tab-content-cards" class="tab-content" style="display: flex; flex-direction: column; gap: 12px;"></div>
      <div id="tab-content-entities" class="tab-content" style="display: none; flex-direction: column; gap: 12px;"></div>
      <div id="tab-content-scanner" class="tab-content" style="display: none; flex-direction: column; gap: 12px;">
        <div style="text-align: center; padding: 40px 20px; color: rgba(255,255,255,0.5);">
          <div style="font-size: 48px; margin-bottom: 16px;">🔍</div>
          <div style="font-size: 14px; font-weight: 600; margin-bottom: 8px;">Card Scanner</div>
          <div style="font-size: 11px;">Click "Scan Cards" to analyze all cards in the current view</div>
        </div>
      </div>
      </div>
    `;
    
    document.body.appendChild(panel);
    
    // Make dialog draggable
    const header = panel.querySelector('#dialog-header');
    let isDragging = false;
    let currentX = 0;
    let currentY = 0;
    let initialX = 0;
    let initialY = 0;
    let xOffset = 0;
    let yOffset = 0;
    
    if (header) {
      header.addEventListener('mousedown', dragStart);
      document.addEventListener('mousemove', drag);
      document.addEventListener('mouseup', dragEnd);
    }
    
    function dragStart(e) {
      // Only drag if clicking on the header itself, not buttons
      if (e.target.closest('button')) return;
      
      initialX = e.clientX - xOffset;
      initialY = e.clientY - yOffset;
      isDragging = true;
      panel.style.transition = 'none';
    }
    
    function drag(e) {
      if (isDragging) {
        e.preventDefault();
        
        currentX = e.clientX - initialX;
        currentY = e.clientY - initialY;
        
        xOffset = currentX;
        yOffset = currentY;
        
        panel.style.transform = `translate(calc(-50% + ${currentX}px), calc(-50% + ${currentY}px))`;
      }
    }
    
    function dragEnd(e) {
      isDragging = false;
    }
    
    // Tab switching
    const tabs = panel.querySelectorAll('.debug-tab');
    const tabContents = panel.querySelectorAll('.tab-content');
    
    tabs.forEach(tab => {
      tab.addEventListener('click', () => {
        // Remove active class from all tabs
        tabs.forEach(t => {
          t.style.color = 'rgba(255,255,255,0.5)';
          t.style.borderBottom = '3px solid transparent';
          t.classList.remove('active');
        });
        
        // Add active class to clicked tab
        tab.style.color = '#42a5f5';
        tab.style.borderBottom = '3px solid #42a5f5';
        tab.classList.add('active');
        
        // Hide all tab contents
        tabContents.forEach(tc => tc.style.display = 'none');
        
        // Hide all search containers
        panel.querySelector('#search-cards-container').style.display = 'none';
        panel.querySelector('#search-entities-container').style.display = 'none';
        
        // Show corresponding content and search field
        if (tab.id === 'tab-cards') {
          panel.querySelector('#tab-content-cards').style.display = 'flex';
          panel.querySelector('#search-cards-container').style.display = 'block';
        } else if (tab.id === 'tab-entities') {
          panel.querySelector('#tab-content-entities').style.display = 'flex';
          panel.querySelector('#search-entities-container').style.display = 'block';
        } else if (tab.id === 'tab-scanner') {
          panel.querySelector('#tab-content-scanner').style.display = 'flex';
        }
      });
    });
    
    // Attach event listeners
    let urlCheckInterval = null; // Will be set later
    
    panel.querySelector('#close-debug').addEventListener('click', () => {
      // Remove scanner borders before closing
      this.removeScannerBorders();
      
      // Clean up URL change listeners
      if (urlCheckInterval) {
        clearInterval(urlCheckInterval);
      }
      window.removeEventListener('popstate', this._urlChangeHandler);
      
      panel.remove();
    });
    
    // Help button
    panel.querySelector('#help-button').addEventListener('click', (e) => {
      e.stopPropagation();
      
      // Create help popover
      const helpPopover = document.createElement('div');
      helpPopover.style.cssText = `
        position: fixed;
        top: 50%;
        left: 50%;
        transform: translate(-50%, -50%);
        background: #1a1a1a;
        border: 2px solid rgba(66, 165, 245, 0.5);
        border-radius: 12px;
        padding: 24px;
        max-width: 600px;
        max-height: 80vh;
        overflow-y: auto;
        z-index: 10002;
        box-shadow: 0 8px 32px rgba(0,0,0,0.5);
      `;
      
      helpPopover.innerHTML = `
        <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 20px;">
          <h3 style="margin: 0; color: #42a5f5; font-size: 18px; font-weight: 700;">📚 Supported Card Types</h3>
          <button class="close-help" style="
            padding: 4px 8px;
            border: none;
            border-radius: 4px;
            background: rgba(244, 67, 54, 0.2);
            color: #ff5252;
            cursor: pointer;
            font-size: 11px;
            font-weight: 600;
            border: 1px solid rgba(244, 67, 54, 0.3);
          ">✕</button>
        </div>
        
        <div style="margin-bottom: 20px;">
          <h4 style="color: #66bb6a; font-size: 14px; margin: 0 0 12px 0;">✅ Standard Home Assistant Cards</h4>
          <ul style="margin: 0; padding-left: 20px; color: rgba(255,255,255,0.8); font-size: 12px; line-height: 1.8;">
            <li><strong>hui-entities-card</strong> - Entities Card (individual entity locking)</li>
            <li><strong>hui-glance-card</strong> - Glance Card (individual entity locking)</li>
            <li><strong>hui-button-card</strong> - Button Card</li>
            <li><strong>hui-entity-button-card</strong> - Entity Button Card</li>
            <li><strong>hui-tile-card</strong> - Tile Card</li>
            <li><strong>hui-switch-card</strong> - Switch Card</li>
            <li><strong>hui-light-card</strong> - Light Card</li>
            <li><strong>hui-thermostat-card</strong> - Thermostat Card</li>
            <li><strong>hui-sensor-card</strong> - Sensor Card</li>
            <li><strong>hui-gauge-card</strong> - Gauge Card</li>
            <li><strong>hui-history-graph-card</strong> - History Graph Card</li>
            <li><strong>hui-picture-entity-card</strong> - Picture Entity Card</li>
            <li><strong>hui-picture-glance-card</strong> - Picture Glance Card</li>
          </ul>
        </div>
        
        <div style="margin-bottom: 20px;">
          <h4 style="color: #ffa726; font-size: 14px; margin: 0 0 12px 0;">🍄 Mushroom Cards (HACS)</h4>
          <ul style="margin: 0; padding-left: 20px; color: rgba(255,255,255,0.8); font-size: 12px; line-height: 1.8;">
            <li><strong>mushroom-entity-card</strong> - Mushroom Entity Card</li>
            <li><strong>mushroom-light-card</strong> - Mushroom Light Card</li>
            <li><em>Pattern support for all mushroom-* cards</em></li>
          </ul>
        </div>
        
        <div style="margin-bottom: 20px;">
          <h4 style="color: #ab47bc; font-size: 14px; margin: 0 0 12px 0;">🎨 Custom Cards (HACS)</h4>
          <ul style="margin: 0; padding-left: 20px; color: rgba(255,255,255,0.8); font-size: 12px; line-height: 1.8;">
            <li><strong>button-card</strong> - Custom Button Card (thomasloven/lovelace-button-card)</li>
          </ul>
        </div>
        
        <div style="padding: 12px; background: rgba(66, 165, 245, 0.1); border-radius: 8px; border-left: 3px solid #42a5f5;">
          <div style="color: #42a5f5; font-weight: 600; font-size: 12px; margin-bottom: 4px;">🔧 Generic Handler</div>
          <div style="color: rgba(255,255,255,0.7); font-size: 11px; line-height: 1.6;">
            Cards not in the list above will use the Generic Handler with heuristic-based element detection. 
            This provides basic support for unknown custom cards.
          </div>
        </div>
        
        <div style="margin-top: 16px; padding: 12px; background: rgba(255, 152, 0, 0.1); border-radius: 8px; border-left: 3px solid #ffa726;">
          <div style="color: #ffa726; font-weight: 600; font-size: 12px; margin-bottom: 4px;">💡 Feature Support</div>
          <div style="color: rgba(255,255,255,0.7); font-size: 11px; line-height: 1.6;">
            • <strong>Individual Entity Locking:</strong> Entities and Glance cards<br>
            • <strong>Whole Card Locking:</strong> All other supported cards<br>
            • <strong>Click Interception:</strong> All cards with entity_id in config<br>
            • <strong>Lock Badge:</strong> Visual indicator on all locked elements
          </div>
        </div>
      `;
      
      document.body.appendChild(helpPopover);
      
      helpPopover.querySelector('.close-help').addEventListener('click', () => {
        helpPopover.remove();
      });
      
      // Close on backdrop click
      helpPopover.addEventListener('click', (e) => {
        if (e.target === helpPopover) helpPopover.remove();
      });
    });

    // Minimize dialog button
    const minimizeBtn = panel.querySelector('#minimize-button');
    const dialogContent = panel.querySelector('#dialog-content');
    const dialogHeader = panel.querySelector('#dialog-header');
    let isMinimized = false;
    let originalPosition = { top: '50%', left: '50%', transform: 'translate(-50%, -50%)' };
    
    minimizeBtn.addEventListener('click', () => {
      isMinimized = !isMinimized;
      
      if (isMinimized) {
        // Store original position
        originalPosition = {
          top: panel.style.top || '50%',
          left: panel.style.left || '50%',
          transform: panel.style.transform || 'translate(-50%, -50%)'
        };
        
        // Minimize: Hide content and move to top-right corner
        dialogContent.style.transition = 'max-height 0.3s cubic-bezier(0.4, 0, 0.2, 1), opacity 0.3s ease';
        dialogContent.style.maxHeight = dialogContent.scrollHeight + 'px';
        
        setTimeout(() => {
          dialogContent.style.maxHeight = '0';
          dialogContent.style.opacity = '0';
          dialogContent.style.overflow = 'hidden';
          dialogContent.style.display = 'none'; // Completely hide
        }, 10);
        
        // Move to top-right corner with animation
        panel.style.transition = 'all 0.4s cubic-bezier(0.4, 0, 0.2, 1)';
        setTimeout(() => {
          panel.style.top = '20px';
          panel.style.left = 'auto';
          panel.style.right = '20px';
          panel.style.transform = 'none';
          panel.style.width = '320px';
        }, 100);
        
        minimizeBtn.textContent = '⬜';
        minimizeBtn.title = 'Restore';
        
        // Hide other header buttons
        panel.querySelector('#help-button').style.display = 'none';
        panel.querySelector('#close-debug').style.display = 'none';
        
      } else {
        // Restore: Move back to center and show content
        panel.style.transition = 'all 0.4s cubic-bezier(0.4, 0, 0.2, 1)';
        panel.style.top = originalPosition.top;
        panel.style.left = originalPosition.left;
        panel.style.right = 'auto';
        panel.style.transform = originalPosition.transform;
        panel.style.width = '450px';
        
        // Show header buttons
        panel.querySelector('#help-button').style.display = 'block';
        panel.querySelector('#close-debug').style.display = 'block';
        
        // Show content with animation
        setTimeout(() => {
          dialogContent.style.display = 'block'; // Show again
          dialogContent.style.transition = 'max-height 0.4s cubic-bezier(0.4, 0, 0.2, 1), opacity 0.4s ease';
          
          // FIX: Use 'none' instead of scrollHeight to allow dynamic content to expand properly
          dialogContent.style.maxHeight = 'none';
          dialogContent.style.opacity = '1';
          dialogContent.style.overflow = 'auto'; // CRITICAL: 'auto' allows scrolling, 'visible' breaks it!
          
          minimizeBtn.textContent = '−';
          minimizeBtn.title = 'Minimize';
          
          // Clean up transitions after animation
          setTimeout(() => {
            dialogContent.style.transition = '';
            panel.style.transition = '';
          }, 400);
        }, 400);
      }
    });

    // Lock all button
    panel.querySelector('#lock-all-btn').addEventListener('click', async (e) => {
      const btn = e.target;
      const originalText = btn.textContent;
      btn.textContent = '🔄 Locking...';
      btn.disabled = true;
      
      // Remove scanner borders
      this.removeScannerBorders();
      
      const result = await this.lockAllTestMode();
      
      this.showNotification(
        result.success 
          ? `✅ ${result.count} entities locked (Test Mode)!`
          : `❌ Error: ${result.error}`,
        result.success ? 'success' : 'error'
      );
      
      btn.textContent = originalText;
      btn.disabled = false;
      
      if (result.success) {
        // Update lists without recreating dialog
        setTimeout(() => this.refreshDebugLists(panel), 500);
      }
    });

    // Unlock all button
    panel.querySelector('#unlock-all-btn').addEventListener('click', async (e) => {
      const btn = e.target;
      const originalText = btn.textContent;
      btn.textContent = '🔄 Unlocking...';
      btn.disabled = true;
      
      // Remove scanner borders
      this.removeScannerBorders();
      
      const result = await this.unlockAllTestMode();
      
      this.showNotification(
        result.success 
          ? `✅ ${result.count} entities unlocked!`
          : `❌ Error: ${result.error}`,
        result.success ? 'success' : 'error'
      );
      
      btn.textContent = originalText;
      btn.disabled = false;
      
      if (result.success) {
        // Update lists without recreating dialog
        setTimeout(() => this.refreshDebugLists(panel), 500);
      }
    });

    // Scan cards button
    panel.querySelector('#scan-cards-btn').addEventListener('click', async (e) => {
      const btn = e.target;
      const originalText = btn.textContent;
      btn.textContent = '🔄 Scanning...';
      btn.disabled = true;
      
      // First unlock all
      await this.unlockAllTestMode();
      
      // Switch to scanner tab
      panel.querySelector('#tab-scanner').click();
      
      // Scan all cards
      const scanResults = await this.scanAllCards();
      
      // Populate scanner tab with results
      this.populateScannerResults(panel.querySelector('#tab-content-scanner'), scanResults);
      
      // Add click handlers for scanner items (jump to card)
      this.attachScannerClickHandlers(panel, scanResults);
      
      btn.textContent = originalText;
      btn.disabled = false;
    });
    
    // Populate both tabs
    this.populateCardList(panel.querySelector('#tab-content-cards'), cards);
    this.populateEntityList(panel.querySelector('#tab-content-entities'));
    
    // Add search functionality for cards
    const searchCardsInput = panel.querySelector('#search-cards');
    searchCardsInput.addEventListener('input', (e) => {
      const searchTerm = e.target.value.toLowerCase();
      const cardItems = panel.querySelectorAll('#tab-content-cards > div');
      
      cardItems.forEach(item => {
        const text = item.textContent.toLowerCase();
        if (text.includes(searchTerm)) {
          item.style.display = 'block';
        } else {
          item.style.display = 'none';
        }
      });
    });
    
    // Add search functionality for entities
    const searchEntitiesInput = panel.querySelector('#search-entities');
    searchEntitiesInput.addEventListener('input', (e) => {
      const searchTerm = e.target.value.toLowerCase();
      const entityItems = panel.querySelectorAll('#tab-content-entities > div');
      
      entityItems.forEach(item => {
        const text = item.textContent.toLowerCase();
        if (text.includes(searchTerm)) {
          item.style.display = 'block';
        } else {
          item.style.display = 'none';
        }
      });
    });
    
    // Listen for URL changes (dashboard switching)
    let lastUrl = window.location.href;
    const urlChangeHandler = () => {
      const currentUrl = window.location.href;
      if (currentUrl !== lastUrl) {
        console.log('[Debug Panel] URL changed - reloading data and switching to Cards tab');
        lastUrl = currentUrl;
        
        // Switch to Cards tab
        panel.querySelector('#tab-cards').click();
        
        // Reload data after a short delay (let new dashboard load)
        setTimeout(() => {
          this.refreshDebugLists(panel);
        }, 500);
      }
    };
    
    // Store handler for cleanup
    this._urlChangeHandler = urlChangeHandler;
    
    // Use popstate for back/forward navigation
    window.addEventListener('popstate', urlChangeHandler);
    
    // Use setInterval to detect URL changes via clicks (no native event for this)
    urlCheckInterval = setInterval(() => {
      urlChangeHandler();
    }, 1000);
  }
  
  /**
   * Get debug statistics
   */
  getDebugStats() {
    const allCards = this.findAllCards();
    const allEntities = new Set();
    const mixedLockCards = [];
    
    // Filter out containers - only count relevant cards
    const cards = allCards.filter(card => {
      const cardType = card.tagName.toLowerCase();
      const config = card._config || {};
      const isContainer = (config.cards && Array.isArray(config.cards) && config.cards.length > 0) ||
                         cardType.includes('stack') || 
                         cardType.includes('grid') || 
                         cardType.includes('layout');
      return !isContainer;
    });
    
    cards.forEach(card => {
      const entities = this.extractEntities(card._config || {});
      entities.forEach(e => allEntities.add(e));
      
      // Check for mixed lock states (some entities locked, some not)
      if (entities.length > 1) {
        const lockedCount = entities.filter(e => this.lockedEntities.has(e)).length;
        if (lockedCount > 0 && lockedCount < entities.length) {
          mixedLockCards.push({
            card: card,
            cardType: card.tagName.toLowerCase(),
            totalEntities: entities.length,
            lockedCount: lockedCount,
            entities: entities,
            lockedEntities: entities.filter(e => this.lockedEntities.has(e)),
            unlockedEntities: entities.filter(e => !this.lockedEntities.has(e))
          });
        }
      }
    });
    
    // Log warnings for mixed lock states
    if (mixedLockCards.length > 0) {
      console.warn(`⚠️ Found ${mixedLockCards.length} card(s) with mixed lock states:`);
      mixedLockCards.forEach(info => {
        console.warn(`  - ${info.cardType}: ${info.lockedCount}/${info.totalEntities} locked`);
        console.warn(`    Locked: ${info.lockedEntities.join(', ')}`);
        console.warn(`    Unlocked: ${info.unlockedEntities.join(', ')}`);
      });
    }
    
    // Also filter patched cards to exclude containers
    const patchedNonContainers = this.patchedCards.filter(card => {
      const cardType = card.tagName.toLowerCase();
      const config = card._config || {};
      const isContainer = (config.cards && Array.isArray(config.cards) && config.cards.length > 0) ||
                         cardType.includes('stack') || 
                         cardType.includes('grid') || 
                         cardType.includes('layout');
      return !isContainer;
    });
    
    return {
      totalCards: cards.length,
      patchedCards: patchedNonContainers.length,
      lockedEntities: this.lockedEntities.size,
      totalEntities: allEntities.size,
      mixedLockCards: mixedLockCards.length
    };
  }
  
  /**
   * Refresh debug lists without recreating the entire dialog
   */
  refreshDebugLists(panel) {
    if (!panel) {
      console.warn('[Debug] Panel not found, cannot refresh lists');
      return;
    }
    
    console.log('[Debug] Refreshing lists without recreating dialog');
    
    // Get all cards
    const cards = this.findAllCards();
    
    // Update statistics
    const stats = this.getDebugStats();
    const statsBoxes = panel.querySelectorAll('#dialog-content > div:first-child > div > div');
    if (statsBoxes.length >= 4) {
      statsBoxes[0].querySelector('div:first-child').textContent = stats.totalCards;
      statsBoxes[1].querySelector('div:first-child').textContent = stats.patchedCards;
      statsBoxes[2].querySelector('div:first-child').textContent = stats.lockedEntities;
      statsBoxes[3].querySelector('div:first-child').textContent = stats.mixedLockCards;
    }
    
    // Update card list
    const cardListContainer = panel.querySelector('#tab-content-cards');
    if (cardListContainer) {
      // Clear old entries first
      cardListContainer.innerHTML = '';
      this.populateCardList(cardListContainer, cards);
    }
    
    // Update entity list
    const entityListContainer = panel.querySelector('#tab-content-entities');
    if (entityListContainer) {
      // Clear old entries first
      entityListContainer.innerHTML = '';
      this.populateEntityList(entityListContainer);
    }
    
    console.log('[Debug] ✅ Lists and statistics refreshed');
  }
  
  /**
   * Get friendly card name from config
   */
  getCardFriendlyName(card) {
    const config = card._config || {};
    
    // Try to get title from various card configs
    if (config.title) return config.title;
    if (config.name) return config.name;
    
    // For entity cards, try to get entity name
    if (config.entity) {
      const entityId = config.entity;
      const stateObj = this._hass?.states?.[entityId];
      if (stateObj?.attributes?.friendly_name) {
        return stateObj.attributes.friendly_name;
      }
      // Fallback to entity ID
      return entityId.split('.')[1]?.replace(/_/g, ' ') || entityId;
    }
    
    // For cards with entities array, show first entity name
    if (config.entities && config.entities.length > 0) {
      const firstEntity = typeof config.entities[0] === 'string' ? config.entities[0] : config.entities[0]?.entity;
      if (firstEntity) {
        const stateObj = this._hass?.states?.[firstEntity];
        if (stateObj?.attributes?.friendly_name) {
          return stateObj.attributes.friendly_name + (config.entities.length > 1 ? ` (+${config.entities.length - 1})` : '');
        }
        return firstEntity.split('.')[1]?.replace(/_/g, ' ') || firstEntity;
      }
    }
    
    // Fallback to card type
    return card.tagName.toLowerCase().replace('hui-', '').replace('-card', '').replace(/-/g, ' ');
  }

  /**
   * Populate card list in debug panel
   */
  populateCardList(container, cards) {
    cards.forEach((card, index) => {
      const cardType = card.tagName.toLowerCase();
      const friendlyName = this.getCardFriendlyName(card);
      const entities = this.extractEntities(card._config || {});
      const isPatched = this.patchedCards.includes(card);
      const handlerType = this.getHandlerType(card);
      
      // Check if card is a container
      const config = card._config || {};
      const isContainer = (config.cards && Array.isArray(config.cards) && config.cards.length > 0) ||
                         cardType.includes('stack') || 
                         cardType.includes('grid') || 
                         cardType.includes('layout');
      
      // Skip containers - they're not relevant for locking
      if (isContainer) {
        return;
      }
      
      // Check if card has any locked entities
      const lockedEntitiesInCard = entities.filter(e => this.lockedEntities.has(e));
      const hasLocks = lockedEntitiesInCard.length > 0;
      const hasMixedLocks = entities.length > 1 && hasLocks && lockedEntitiesInCard.length < entities.length;
      
      const cardItem = document.createElement('div');
      cardItem.style.cssText = `
        padding: 12px;
        border: 1px solid ${hasMixedLocks ? 'rgba(255, 152, 0, 0.4)' : (hasLocks ? 'rgba(255, 82, 82, 0.4)' : 'rgba(255,255,255,0.1)')};
        border-radius: 10px;
        cursor: pointer;
        transition: all 0.2s;
        background: ${hasMixedLocks ? 'rgba(255, 152, 0, 0.1)' : (hasLocks ? 'rgba(255, 82, 82, 0.1)' : 'rgba(255,255,255,0.03)')};
      `;
      
      cardItem.innerHTML = `
        <div style="display: flex; justify-content: space-between; align-items: flex-start; margin-bottom: 8px;">
          <div style="flex: 1;">
            <div style="font-weight: 700; color: #ffffff; font-size: 13px; margin-bottom: 3px;">
              ${isPatched ? '✅' : '❌'} ${friendlyName} ${hasMixedLocks ? '⚠️' : (hasLocks ? '🔒' : '')}
            </div>
            <div style="font-size: 10px; color: rgba(255,255,255,0.5);">
              ${cardType.replace('hui-', '')}
            </div>
          </div>
          <div style="display: flex; gap: 5px;">
            <button class="lock-card-btn" data-index="${index}" style="
              padding: 6px 10px;
              border: none;
              border-radius: 6px;
              background: rgba(255, 152, 0, 0.2);
              color: #ffa726;
              cursor: pointer;
              font-size: 11px;
              font-weight: 600;
              border: 1px solid rgba(255, 152, 0, 0.3);
              transition: all 0.2s;
            " onmouseover="this.style.background='rgba(255, 152, 0, 0.3)'" onmouseout="this.style.background='rgba(255, 152, 0, 0.2)'">🔒</button>
            <button class="unlock-card-btn" data-index="${index}" style="
              padding: 6px 10px;
              border: none;
              border-radius: 6px;
              background: rgba(76, 175, 80, 0.2);
              color: #66bb6a;
              cursor: pointer;
              font-size: 11px;
              font-weight: 600;
              border: 1px solid rgba(76, 175, 80, 0.3);
              transition: all 0.2s;
            " onmouseover="this.style.background='rgba(76, 175, 80, 0.3)'" onmouseout="this.style.background='rgba(76, 175, 80, 0.2)'">🔓</button>
          </div>
        </div>
        ${hasMixedLocks ? `<div style="
          font-size: 10px; 
          color: #ffa726; 
          margin-bottom: 6px; 
          font-weight: 600;
          padding: 5px 8px;
          background: rgba(255, 152, 0, 0.15);
          border-radius: 5px;
          border-left: 2px solid #ffa726;
        ">
          ⚠️ Mixed: ${lockedEntitiesInCard.length}/${entities.length} locked
        </div>` : ''}
        <div style="font-size: 10px; color: rgba(255,255,255,0.6); margin-bottom: 3px; display: flex; align-items: center; gap: 6px;">
          <span><strong>Handler:</strong> ${handlerType}</span>
          <button class="handler-info-btn" style="
            padding: 2px 6px;
            border: none;
            border-radius: 4px;
            background: rgba(66, 165, 245, 0.2);
            color: #42a5f5;
            cursor: pointer;
            font-size: 9px;
            font-weight: 600;
            border: 1px solid rgba(66, 165, 245, 0.3);
            transition: all 0.2s;
          " onmouseover="this.style.background='rgba(66, 165, 245, 0.3)'" onmouseout="this.style.background='rgba(66, 165, 245, 0.2)'">ℹ️ Info</button>
        </div>
        ${entities.length > 0 ? `
        <div class="entities-collapsible" style="margin-top: 6px;">
          <button class="entities-toggle" style="
            width: 100%;
            padding: 5px 8px;
            background: rgba(255,255,255,0.05);
            border: 1px solid rgba(255,255,255,0.1);
            border-radius: 5px;
            color: rgba(255,255,255,0.7);
            cursor: pointer;
            font-size: 10px;
            text-align: left;
            display: flex;
            justify-content: space-between;
            align-items: center;
            transition: all 0.2s;
          " onmouseover="this.style.background='rgba(255,255,255,0.08)'" onmouseout="this.style.background='rgba(255,255,255,0.05)'">
            <span><strong>Entities:</strong> ${entities.length} total</span>
            <span class="toggle-icon">▼</span>
          </button>
          <div class="entities-list" style="
            display: none;
            margin-top: 5px;
            padding: 8px;
            background: rgba(0,0,0,0.2);
            border-radius: 5px;
            max-height: 150px;
            overflow-y: auto;
          ">
            ${entities.map(entityId => {
              const stateObj = this._hass?.states?.[entityId];
              const friendlyName = stateObj?.attributes?.friendly_name || entityId.split('.')[1]?.replace(/_/g, ' ') || entityId;
              const isLocked = this.lockedEntities.has(entityId);
              return `<div style="
                font-size: 10px;
                padding: 3px 5px;
                margin: 2px 0;
                color: ${isLocked ? '#ef5350' : 'rgba(255,255,255,0.7)'};
                background: ${isLocked ? 'rgba(255,82,82,0.1)' : 'transparent'};
                border-radius: 3px;
              ">
                ${isLocked ? '🔒 ' : ''}${friendlyName}
                <span style="opacity: 0.5; font-size: 9px;"> (${entityId.split('.')[0]})</span>
              </div>`;
            }).join('')}
          </div>
        </div>
        ` : ''}
        ${hasLocks ? `
          <div style="font-size: 10px; color: #ef5350; font-weight: 600; margin-top: 6px; padding: 5px 8px; background: rgba(255,82,82,0.15); border-radius: 5px;">
            🔒 ${lockedEntitiesInCard.length} locked
          </div>
        ` : ''}
      `;
      
      // Hover effects
      cardItem.addEventListener('mouseenter', () => {
        cardItem.style.background = hasMixedLocks ? 'rgba(255, 152, 0, 0.15)' : (hasLocks ? 'rgba(255, 82, 82, 0.15)' : 'rgba(255,255,255,0.06)');
        cardItem.style.transform = 'translateX(3px)';
      });
      
      cardItem.addEventListener('mouseleave', () => {
        cardItem.style.background = hasMixedLocks ? 'rgba(255, 152, 0, 0.1)' : (hasLocks ? 'rgba(255, 82, 82, 0.1)' : 'rgba(255,255,255,0.03)');
        cardItem.style.transform = 'translateX(0)';
      });
      
      // Click to scroll to card
      cardItem.addEventListener('click', (e) => {
        // Don't trigger if clicking buttons or toggle
        if (e.target.closest('button')) return;
        card.scrollIntoView({ behavior: 'smooth', block: 'center' });
      });
      
      // Add toggle functionality for entities list
      const toggleBtn = cardItem.querySelector('.entities-toggle');
      const entitiesList = cardItem.querySelector('.entities-list');
      const toggleIcon = cardItem.querySelector('.toggle-icon');
      
      if (toggleBtn && entitiesList && toggleIcon) {
        toggleBtn.addEventListener('click', (e) => {
          e.stopPropagation();
          const isOpen = entitiesList.style.display === 'block';
          entitiesList.style.display = isOpen ? 'none' : 'block';
          toggleIcon.textContent = isOpen ? '▼' : '▲';
        });
      }
      
      // Lock button
      cardItem.querySelector('.lock-card-btn').addEventListener('click', async (e) => {
        e.stopPropagation();
        const btn = e.target;
        btn.disabled = true;
        btn.textContent = '⏳';
        
        await this.lockCardTestMode(card);
        
        btn.disabled = false;
        btn.textContent = '🔒';
        setTimeout(() => this.showDebugInfo(), 300);
      });
      
      // Unlock button
      cardItem.querySelector('.unlock-card-btn').addEventListener('click', async (e) => {
        e.stopPropagation();
        const btn = e.target;
        btn.disabled = true;
        btn.textContent = '⏳';
        
        await this.unlockCardTestMode(card);
        
        btn.disabled = false;
        btn.textContent = '🔓';
        setTimeout(() => this.showDebugInfo(), 300);
      });
      
      // Handler info button
      const handlerInfoBtn = cardItem.querySelector('.handler-info-btn');
      if (handlerInfoBtn) {
        handlerInfoBtn.addEventListener('click', (e) => {
          e.stopPropagation();
          
          // Get handler instance using the getCardHandler method
          const handler = this.getCardHandler(card);
          const tagName = card.tagName.toLowerCase();
          
          // Determine handler name
          let handlerName = 'Generic Handler';
          if (this.cardHandlers[tagName]) {
            handlerName = `Standard Handler (${tagName})`;
          } else if (tagName.startsWith('mushroom-')) {
            handlerName = 'Mushroom Card Handler';
          } else if (tagName === 'button-card') {
            handlerName = 'Custom Button Card Handler';
          }
          
          // Get the handler function source code
          const handlerFunctionSource = handler?.findEntityElement ? 
            handler.findEntityElement.toString() : 'No findEntityElement function';
          
          // Create popup with handler data
          const handlerData = {
            'Handler Type': handlerType,
            'Handler Name': handlerName,
            'Card Tag': tagName,
            'Has Shadow Root': !!card.shadowRoot ? 'Yes' : 'No',
            'Entities Found': entities.length,
            'Entity IDs': entities.join(', '),
            'Handler Function': handlerFunctionSource,
            'Card Config (JSON)': JSON.stringify(card._config || {}, null, 2)
          };
          
          const popup = document.createElement('div');
          popup.style.cssText = `
            position: fixed;
            top: 50%;
            left: 50%;
            transform: translate(-50%, -50%);
            background: #1a1a1a;
            border: 2px solid rgba(66, 165, 245, 0.5);
            border-radius: 12px;
            padding: 20px;
            max-width: 600px;
            max-height: 80vh;
            overflow-y: auto;
            z-index: 10001;
            box-shadow: 0 8px 32px rgba(0,0,0,0.5);
          `;
          
          popup.innerHTML = `
            <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 16px;">
              <h3 style="margin: 0; color: #42a5f5; font-size: 16px;">🔍 Handler Information</h3>
              <button class="close-popup" style="
                padding: 4px 8px;
                border: none;
                border-radius: 4px;
                background: rgba(244, 67, 54, 0.2);
                color: #ff5252;
                cursor: pointer;
                font-size: 11px;
                font-weight: 600;
                border: 1px solid rgba(244, 67, 54, 0.3);
              ">✕</button>
            </div>
            ${Object.entries(handlerData).map(([key, value]) => `
              <div style="margin-bottom: 12px;">
                <div style="font-size: 11px; color: #42a5f5; font-weight: 600; margin-bottom: 4px;">${key}:</div>
                <div style="
                  font-size: 10px;
                  color: rgba(255,255,255,0.8);
                  background: rgba(0,0,0,0.3);
                  padding: 8px;
                  border-radius: 6px;
                  border-left: 2px solid #42a5f5;
                  font-family: 'Courier New', monospace;
                  white-space: pre-wrap;
                  word-break: break-all;
                  max-height: 200px;
                  overflow-y: auto;
                ">${value}</div>
              </div>
            `).join('')}
          `;
          
          document.body.appendChild(popup);
          
          popup.querySelector('.close-popup').addEventListener('click', () => {
            popup.remove();
          });
          
          // Close on backdrop click
          popup.addEventListener('click', (e) => {
            if (e.target === popup) popup.remove();
          });
        });
      }
      
      container.appendChild(cardItem);
    });
  }
  
  /**
   * Populate entity list in debug panel
   */
  populateEntityList(container) {
    const cards = this.findAllCards();
    const allEntities = new Map(); // entity_id -> {cards: [], locked: boolean}
    
    // Collect all entities and their cards
    cards.forEach(card => {
      const entities = this.extractEntities(card._config || {});
      entities.forEach(entityId => {
        if (!allEntities.has(entityId)) {
          allEntities.set(entityId, {
            id: entityId,
            cards: [],
            locked: this.lockedEntities.has(entityId)
          });
        }
        allEntities.get(entityId).cards.push(card);
      });
    });
    
    // Sort: locked first, then alphabetically
    const sortedEntities = Array.from(allEntities.values()).sort((a, b) => {
      if (a.locked && !b.locked) return -1;
      if (!a.locked && b.locked) return 1;
      return a.id.localeCompare(b.id);
    });
    
    // Create entity items
    sortedEntities.forEach(entity => {
      const stateObj = this._hass?.states?.[entity.id];
      const friendlyName = stateObj?.attributes?.friendly_name || entity.id.split('.')[1]?.replace(/_/g, ' ') || entity.id;
      const domain = entity.id.split('.')[0];
      
      const entityItem = document.createElement('div');
      entityItem.style.cssText = `
        padding: 12px;
        border: 1px solid ${entity.locked ? 'rgba(255, 82, 82, 0.4)' : 'rgba(255,255,255,0.1)'};
        border-radius: 10px;
        background: ${entity.locked ? 'rgba(255, 82, 82, 0.1)' : 'rgba(255,255,255,0.03)'};
        transition: all 0.2s;
        cursor: pointer;
      `;
      
      // Get detailed card information with full friendly names and types
      const cardDetails = entity.cards.map((card, index) => {
        const cardType = card.tagName.toLowerCase().replace('hui-', ''); // Keep full type like "entities-card"
        const cardFriendlyName = this.getCardFriendlyName(card); // Get full friendly name like in card list
        return { type: cardType, friendlyName: cardFriendlyName, card: card, index: index };
      });

      entityItem.innerHTML = `
        <div style="display: flex; justify-content: space-between; align-items: flex-start; margin-bottom: 6px;">
          <div style="flex: 1;">
            <div style="font-weight: 700; color: #ffffff; font-size: 13px; margin-bottom: 2px;">
              ${entity.locked ? '🔒' : '🔓'} ${friendlyName} <span style="color: rgba(255,255,255,0.5); font-weight: 400;">(${domain})</span>
            </div>
            <div style="font-size: 9px; color: rgba(255,255,255,0.4); margin-bottom: 3px;">
              ${entity.id}
            </div>
          </div>
          <div style="display: flex; gap: 5px;">
            <button class="lock-entity-btn" data-entity="${entity.id}" style="
              padding: 6px 10px;
              border: none;
              border-radius: 6px;
              background: rgba(255, 152, 0, 0.2);
              color: #ffa726;
              cursor: pointer;
              font-size: 11px;
              font-weight: 600;
              border: 1px solid rgba(255, 152, 0, 0.3);
              transition: all 0.2s;
            " onmouseover="this.style.background='rgba(255, 152, 0, 0.3)'" onmouseout="this.style.background='rgba(255, 152, 0, 0.2)'">🔒</button>
            <button class="unlock-entity-btn" data-entity="${entity.id}" style="
              padding: 6px 10px;
              border: none;
              border-radius: 6px;
              background: rgba(76, 175, 80, 0.2);
              color: #66bb6a;
              cursor: pointer;
              font-size: 11px;
              font-weight: 600;
              border: 1px solid rgba(76, 175, 80, 0.3);
              transition: all 0.2s;
            " onmouseover="this.style.background='rgba(76, 175, 80, 0.3)'" onmouseout="this.style.background='rgba(76, 175, 80, 0.2)'">🔓</button>
          </div>
        </div>
        <div class="card-links-container" style="font-size: 10px; color: rgba(255,255,255,0.55); line-height: 1.4;">
          <strong>📍 Found in ${entity.cards.length} card${entity.cards.length > 1 ? 's' : ''}:</strong><br>
          ${cardDetails.slice(0, 3).map((c, idx) => `  • <span class="card-link" data-card-index="${idx}" style="color: #42a5f5; font-weight: 600; cursor: pointer; text-decoration: underline;" onmouseover="this.style.color='#64b5f6'" onmouseout="this.style.color='#42a5f5'">${c.friendlyName}</span> <span style="color: rgba(255,255,255,0.5);">(${c.type})</span>`).join('<br>')}
          ${entity.cards.length > 3 ? `<br>  ... and ${entity.cards.length - 3} more` : ''}
        </div>
      `;
      
      // Store card references on the item for later access
      entityItem._cardReferences = entity.cards;
      
      // Hover effects
      entityItem.addEventListener('mouseenter', () => {
        entityItem.style.background = entity.locked ? 'rgba(255, 82, 82, 0.15)' : 'rgba(255,255,255,0.06)';
        entityItem.style.transform = 'translateX(3px)';
      });
      
      entityItem.addEventListener('mouseleave', () => {
        entityItem.style.background = entity.locked ? 'rgba(255, 82, 82, 0.1)' : 'rgba(255,255,255,0.03)';
        entityItem.style.transform = 'translateX(0)';
      });
      
      // Lock button
      entityItem.querySelector('.lock-entity-btn').addEventListener('click', async (e) => {
        e.stopPropagation();
        const btn = e.target;
        btn.disabled = true;
        btn.textContent = '⏳';
        
        try {
          await this.hass.callService('entity_lock_manager', 'lock_entity', {
            entity_id: entity.id,
            pin_code: '0000'
          });
          this.lockedEntities.add(entity.id);
          
          // Update lock icons on all cards
          entity.cards.forEach(card => this.showLockIcon(card, entity.id));
          
          btn.disabled = false;
          btn.textContent = '🔒';
          setTimeout(() => this.showDebugInfo(), 300);
        } catch (error) {
          console.error(`Failed to lock ${entity.id}:`, error);
          btn.disabled = false;
          btn.textContent = '🔒';
        }
      });
      
      // Unlock button
      entityItem.querySelector('.unlock-entity-btn').addEventListener('click', async (e) => {
        e.stopPropagation();
        const btn = e.target;
        btn.disabled = true;
        btn.textContent = '⏳';
        
        try {
          await this.hass.callService('entity_lock_manager', 'unlock_entity', {
            entity_id: entity.id,
            pin_code: '0000'
          });
          this.lockedEntities.delete(entity.id);
          
          // Remove lock icons from all cards
          entity.cards.forEach(card => this.removeLockIcon(card, entity.id));
          
          btn.disabled = false;
          btn.textContent = '🔓';
          setTimeout(() => this.showDebugInfo(), 300);
        } catch (error) {
          console.error(`Failed to unlock ${entity.id}:`, error);
          btn.disabled = false;
          btn.textContent = '🔓';
        }
      });
      
      // Card link click handlers - jump to cards tab and scroll to card
      const cardLinks = entityItem.querySelectorAll('.card-link');
      cardLinks.forEach((link) => {
        link.addEventListener('click', (e) => {
          e.stopPropagation();
          const cardIndex = parseInt(link.getAttribute('data-card-index'));
          const targetCard = entityItem._cardReferences[cardIndex];
          
          if (targetCard) {
            // Get the panel
            const panel = document.getElementById('entity-lock-debug-panel');
            if (!panel) return;
            
            // Switch to cards tab
            const cardsTab = panel.querySelector('#tab-cards');
            const entitiesTab = panel.querySelector('#tab-entities');
            const cardsContent = panel.querySelector('#tab-content-cards');
            const entitiesContent = panel.querySelector('#tab-content-entities');
            const searchCardsContainer = panel.querySelector('#search-cards-container');
            const searchEntitiesContainer = panel.querySelector('#search-entities-container');
            
            // Update tab styles
            cardsTab.style.color = '#42a5f5';
            cardsTab.style.borderBottom = '3px solid #42a5f5';
            entitiesTab.style.color = 'rgba(255,255,255,0.5)';
            entitiesTab.style.borderBottom = '3px solid transparent';
            
            // Show/hide content
            cardsContent.style.display = 'flex';
            entitiesContent.style.display = 'none';
            searchCardsContainer.style.display = 'block';
            searchEntitiesContainer.style.display = 'none';
            
            // Find the card item in the cards list and scroll to it
            setTimeout(() => {
              const allCards = this.findAllCards();
              const cardItemIndex = allCards.indexOf(targetCard);
              
              if (cardItemIndex !== -1) {
                const cardItems = cardsContent.querySelectorAll(':scope > div');
                if (cardItems[cardItemIndex]) {
                  cardItems[cardItemIndex].scrollIntoView({ behavior: 'smooth', block: 'center' });
                  
                  // Highlight the card briefly
                  const originalBorder = cardItems[cardItemIndex].style.border;
                  cardItems[cardItemIndex].style.border = '2px solid #42a5f5';
                  cardItems[cardItemIndex].style.boxShadow = '0 0 20px rgba(66, 165, 245, 0.5)';
                  
                  setTimeout(() => {
                    cardItems[cardItemIndex].style.border = originalBorder;
                    cardItems[cardItemIndex].style.boxShadow = 'none';
                  }, 2000);
                }
              }
            }, 100);
          }
        });
      });
      
      // Click to scroll to first card
      entityItem.addEventListener('click', (e) => {
        if (e.target.tagName === 'BUTTON') return;
        if (e.target.classList.contains('card-link')) return; // Don't interfere with card links
        if (entity.cards.length > 0) {
          entity.cards[0].scrollIntoView({ behavior: 'smooth', block: 'center' });
        }
      });
      
      container.appendChild(entityItem);
    });
  }
  
  /**
   * Lock all visible entities (TEST MODE - no PIN required)
   */
  async lockAllTestMode() {
    try {
      const cards = this.findAllCards();
      const allEntities = new Set();
      
      cards.forEach(card => {
        const entities = this.extractEntities(card._config || {});
        entities.forEach(entityId => {
          // Skip sensor.locked_entities and already locked entities
          if (!entityId.startsWith('sensor.locked_entities') &&
              !this.lockedEntities.has(entityId)) {
            allEntities.add(entityId);
          }
        });
      });

      if (allEntities.size === 0) {
        return { success: false, error: 'No lockable entities found', count: 0 };
      }

      let lockedCount = 0;
      for (const entityId of allEntities) {
        try {
          await this.hass.callService('entity_lock_manager', 'lock_entity', {
            entity_id: entityId,
            pin_code: '0000'
          });
          this.lockedEntities.add(entityId);
          lockedCount++;
        } catch (error) {
          console.error(`[Entity Lock Manager] ❌ Failed to lock ${entityId}:`, error);
        }
      }

      // Clear processed flags to force re-processing of all cards
      cards.forEach(card => {
        delete card._lockManagerProcessed;
        // Remove from patchedCards array
        const index = this.patchedCards.indexOf(card);
        if (index > -1) {
          this.patchedCards.splice(index, 1);
        }
      });

      setTimeout(() => this.patchCards(), 300);
      return { success: true, count: lockedCount };
    } catch (error) {
      console.error('[Entity Lock Manager] Error locking all entities:', error);
      return { success: false, error: error.message, count: 0 };
    }
  }
  
  /**
   * Unlock all entities (TEST MODE)
   */
  async unlockAllTestMode() {
    try {
      const locked = Array.from(this.lockedEntities);
      
      if (locked.length === 0) {
        return { success: false, error: 'No locked entities found', count: 0 };
      }

      // Find all cards to remove icons from
      const cards = this.findAllCards();

      let unlockedCount = 0;
      for (const entityId of locked) {
        try {
          await this.hass.callService('entity_lock_manager', 'unlock_entity', {
            entity_id: entityId,
            pin_code: '0000'
          });
          this.lockedEntities.delete(entityId);
          
          // Remove lock icons from all cards showing this entity
          cards.forEach(card => {
            const entities = this.extractEntities(card._config || {});
            if (entities.includes(entityId)) {
              this.removeLockIcon(card, entityId);
            }
          });
          
          unlockedCount++;
        } catch (error) {
          console.error(`[Entity Lock Manager] ❌ Failed to unlock ${entityId}:`, error);
        }
      }

      // Clear processed flags to force re-processing of all cards
      cards.forEach(card => {
        delete card._lockManagerProcessed;
        // Remove from patchedCards array
        const index = this.patchedCards.indexOf(card);
        if (index > -1) {
          this.patchedCards.splice(index, 1);
        }
      });

      setTimeout(() => this.patchCards(), 300);
      return { success: true, count: unlockedCount };
    } catch (error) {
      console.error('[Entity Lock Manager] Error unlocking entities:', error);
      return { success: false, error: error.message, count: 0 };
    }
  }
  
  /**
   * Lock all entities in specific card (TEST MODE)
   */
  async lockCardTestMode(card) {
    const entities = this.extractEntities(card._config || {});
    
    for (const entityId of entities) {
      // Skip only the locked_entities sensor
      if (entityId.startsWith('sensor.locked_entities')) {
        continue;
      }
      
      try {
        await this.hass.callService('entity_lock_manager', 'lock_entity', {
          entity_id: entityId,
          pin_code: '0000'
        });
        this.lockedEntities.add(entityId);
        this.showLockIcon(card, entityId);
      } catch (error) {
        console.warn(`[Entity Lock Manager] Failed to lock ${entityId}:`, error);
      }
    }
  }
  
  /**
   * Unlock all entities in specific card (TEST MODE)
   */
  async unlockCardTestMode(card) {
    const entities = this.extractEntities(card._config || {});
    
    for (const entityId of entities) {
      if (!this.lockedEntities.has(entityId)) continue;
      
      try {
        await this.hass.callService('entity_lock_manager', 'unlock_entity', {
          entity_id: entityId,
          pin_code: '0000'
        });
        this.lockedEntities.delete(entityId);
        this.removeLockIcon(card, entityId);
      } catch (error) {
        console.warn(`[Entity Lock Manager] Failed to unlock ${entityId}:`, error);
      }
    }
  }

  /**
   * Refresh lock status for all entities
   */
  async refreshLockStatus() {
    const entities = Array.from(this.lockedEntities);
    
    for (const entityId of entities) {
      await this.checkLockStatus(entityId);
    }
  }

  /**
   * Remove all scanner borders from cards
   */
  removeScannerBorders() {
    console.log('[Scanner] Removing all scanner borders');
    
    // Find all elements with scanner borders
    const borderedElements = document.querySelectorAll('[data-scanner-border]');
    
    borderedElements.forEach(element => {
      element.style.outline = '';
      element.style.outlineOffset = '';
      element.style.transition = '';
      delete element.dataset.scannerBorder;
    });
    
    // Also search in shadow roots (cards with ha-card inside)
    const allCards = this.findAllCards();
    allCards.forEach(card => {
      if (card.dataset.scannerBorder) {
        card.style.outline = '';
        card.style.outlineOffset = '';
        card.style.transition = '';
        delete card.dataset.scannerBorder;
      }
      
      // Check ha-card in shadowRoot
      if (card.shadowRoot) {
        const haCard = card.shadowRoot.querySelector('ha-card[data-scanner-border]');
        if (haCard) {
          haCard.style.outline = '';
          haCard.style.outlineOffset = '';
          haCard.style.transition = '';
          delete haCard.dataset.scannerBorder;
        }
      }
    });
    
    console.log('[Scanner] ✅ All borders removed');
  }

  /**
   * Scan all cards in the current view
   * Returns array of card info with support status
   */
  async scanAllCards() {
    const cards = this.findAllCards();
    const results = [];

    for (const card of cards) {
      const cardType = card.tagName;
      const cardTypeLower = cardType.toLowerCase();
      const config = card.config || card._config || {};
      const isSupported = !!this.cardHandlers[cardTypeLower];
      
      console.log(`[Scanner] Card: ${cardType} (${cardTypeLower}) - Supported: ${isSupported}`);
      
      // Extract comprehensive card information
      const cardInfo = this.extractCardInfo(card, config);
      
      // Check if this is a container
      const isContainer = (config.cards && Array.isArray(config.cards) && config.cards.length > 0) ||
                         cardTypeLower.includes('stack') || 
                         cardTypeLower.includes('grid') || 
                         cardTypeLower.includes('layout');
      
      // Extract entities from config
      const entities = this.extractEntities(config);
      
      // Extract nested cards if this is a container
      const nestedCards = [];
      if (config.cards && Array.isArray(config.cards)) {
        config.cards.forEach(nestedCard => {
          nestedCards.push({
            type: nestedCard.type || 'unknown',
            title: nestedCard.title || nestedCard.name || '',
            entities: this.extractEntities(nestedCard)
          });
        });
      }
      
      // USING HANDLER LOGIC:
      // Get the visual element from the handler (reuse existing knowledge!)
      const handler = this.cardHandlers[cardTypeLower] || this.cardHandlers['_generic'];
      let targetElement = card;
      
      // Use handler's getVisualElement if available
      if (handler.getVisualElement) {
        targetElement = handler.getVisualElement(card);
        console.log(`[Scanner] Handler provided visual element for ${cardType}`);
      } else {
        // Fallback to manual shadowRoot search
        if (card.shadowRoot) {
          const haCard = card.shadowRoot.querySelector('ha-card');
          if (haCard) {
            targetElement = haCard;
            console.log(`[Scanner] Found ha-card in shadowRoot for ${cardType}`);
          }
        }
      }
      
      // Apply border to the visual element (same technique as lock overlay)
      if (isContainer) {
        // Containers: Yellow border
        targetElement.style.outline = '3px solid #ffc107';
        targetElement.style.outlineOffset = '2px';
        targetElement.style.transition = 'outline 0.3s ease';
        targetElement.dataset.scannerBorder = 'container';
        console.log(`[Scanner] 📦 YELLOW border applied to ${cardType} (Container)`);
      } else if (isSupported) {
        // Supported: Green border
        targetElement.style.outline = '3px solid #66bb6a';
        targetElement.style.outlineOffset = '2px';
        targetElement.style.transition = 'outline 0.3s ease';
        targetElement.dataset.scannerBorder = 'supported';
        console.log(`[Scanner] ✅ GREEN border applied to ${cardType}`);
      } else {
        // Unsupported: Red border
        targetElement.style.outline = '3px solid #ef5350';
        targetElement.style.outlineOffset = '2px';
        targetElement.style.transition = 'outline 0.3s ease';
        targetElement.dataset.scannerBorder = 'unsupported';
        console.log(`[Scanner] ❌ RED border applied to ${cardType}`);
      }
      
      results.push({
        cardType: cardType,
        title: cardInfo.title,
        isSupported: isSupported,
        entityCount: entities.length,
        entities: entities,
        config: config,
        // Additional metadata
        cardClass: cardInfo.cardClass,
        hasConfig: !!config && Object.keys(config).length > 0,
        element: card,
        // Visual info
        width: card.offsetWidth,
        height: card.offsetHeight,
        visible: card.offsetParent !== null,
        // Card-specific info
        cardMod: cardInfo.cardMod,
        customStyles: cardInfo.customStyles,
        icon: cardInfo.icon,
        image: cardInfo.image,
        badges: cardInfo.badges,
        // Container info
        nestedCards: nestedCards,
        isContainer: nestedCards.length > 0
      });
    }

    console.log(`[Entity Lock Manager Scanner] Scanned ${results.length} cards:`, results);
    return results;
  }

  /**
   * Extract detailed information from a card
   */
  extractCardInfo(card, config) {
    const info = {
      title: 'Untitled',
      cardClass: 'unknown',
      cardMod: false,
      customStyles: false,
      icon: null,
      image: null,
      badges: []
    };

    // Extract title from various sources
    info.title = config.title || 
                 config.name || 
                 config.entity_id || 
                 config.entity ||
                 card.getAttribute('title') ||
                 card.getAttribute('name') ||
                 this.getTitleFromCard(card) ||
                 'Untitled';

    // Determine card class (Standard HA / Custom / Container)
    const tagName = card.tagName.toLowerCase();
    
    // Check if it's a container first (has nested cards in config)
    if (config.cards && Array.isArray(config.cards) && config.cards.length > 0) {
      info.cardClass = 'Container';
    } else if (tagName.startsWith('hui-')) {
      info.cardClass = 'Home Assistant';
    } else if (tagName.includes('stack') || tagName.includes('grid') || tagName.includes('layout')) {
      info.cardClass = 'Container';
    } else {
      info.cardClass = 'Custom';
    }

    // Check for card-mod
    info.cardMod = card.hasAttribute('card-mod') || 
                   card.querySelector('[card-mod]') !== null ||
                   !!config.card_mod;

    // Check for custom styles
    info.customStyles = !!config.style || !!card.style.cssText;

    // Extract icon
    info.icon = config.icon || 
                config.entity_icon ||
                this.getIconFromCard(card);

    // Extract image
    info.image = config.image || 
                 config.entity_picture ||
                 config.camera_image;

    // Extract badges (if any)
    if (config.badges && Array.isArray(config.badges)) {
      info.badges = config.badges;
    } else if (card.querySelectorAll) {
      const badgeElements = card.querySelectorAll('[class*="badge"]');
      info.badges = Array.from(badgeElements).map(b => b.textContent || 'badge');
    }

    return info;
  }

  /**
   * Try to extract title from card DOM
   */
  getTitleFromCard(card) {
    try {
      // Try shadowRoot
      if (card.shadowRoot) {
        const titleEl = card.shadowRoot.querySelector('.card-header, [class*="title"], h1, h2, h3');
        if (titleEl) return titleEl.textContent.trim();
      }
      
      // Try regular DOM
      const titleEl = card.querySelector('.card-header, [class*="title"], h1, h2, h3');
      if (titleEl) return titleEl.textContent.trim();
      
    } catch (e) {
      // Ignore
    }
    return null;
  }

  /**
   * Try to extract icon from card DOM
   */
  getIconFromCard(card) {
    try {
      // Try shadowRoot
      if (card.shadowRoot) {
        const iconEl = card.shadowRoot.querySelector('ha-icon, ha-state-icon, [icon]');
        if (iconEl) {
          return iconEl.getAttribute('icon') || iconEl.icon || null;
        }
      }
      
      // Try regular DOM
      const iconEl = card.querySelector('ha-icon, ha-state-icon, [icon]');
      if (iconEl) {
        return iconEl.getAttribute('icon') || iconEl.icon || null;
      }
      
    } catch (e) {
      // Ignore
    }
    return null;
  }

  /**
   * Populate scanner tab with scan results
   */
  populateScannerResults(container, results) {
    if (!container || !results) return;

    const supportedCount = results.filter(r => r.isSupported && r.cardClass !== 'Container').length;
    const containerCount = results.filter(r => r.cardClass === 'Container').length;
    const unsupportedCount = results.filter(r => !r.isSupported && r.cardClass !== 'Container').length;
    const visibleCount = results.filter(r => r.visible).length;
    const customCards = results.filter(r => r.cardClass === 'Custom').length;
    const standardCards = results.filter(r => r.cardClass === 'Home Assistant').length;

    container.innerHTML = `
      <div style="padding: 16px;">
        <!-- Statistics Grid -->
        <div style="display: grid; grid-template-columns: 1fr 1fr 1fr; gap: 8px; margin-bottom: 12px;">
          <div style="
            background: rgba(102, 187, 106, 0.1);
            border: 1px solid rgba(102, 187, 106, 0.3);
            border-radius: 8px;
            padding: 12px;
            text-align: center;
          ">
            <div style="font-size: 24px; color: #66bb6a; font-weight: bold;">${supportedCount}</div>
            <div style="font-size: 11px; color: rgba(255,255,255,0.7); margin-top: 2px;">Supported</div>
          </div>
          <div style="
            background: rgba(255, 193, 7, 0.1);
            border: 1px solid rgba(255, 193, 7, 0.3);
            border-radius: 8px;
            padding: 12px;
            text-align: center;
          ">
            <div style="font-size: 24px; color: #ffc107; font-weight: bold;">${containerCount}</div>
            <div style="font-size: 11px; color: rgba(255,255,255,0.7); margin-top: 2px;">Containers</div>
          </div>
          <div style="
            background: rgba(239, 83, 80, 0.1);
            border: 1px solid rgba(239, 83, 80, 0.3);
            border-radius: 8px;
            padding: 12px;
            text-align: center;
          ">
            <div style="font-size: 24px; color: #ef5350; font-weight: bold;">${unsupportedCount}</div>
            <div style="font-size: 11px; color: rgba(255,255,255,0.7); margin-top: 2px;">Unsupported</div>
          </div>
        </div>

        <!-- Additional Stats -->
        <div style="
          display: grid;
          grid-template-columns: repeat(4, 1fr);
          gap: 8px;
          margin-bottom: 20px;
          font-size: 11px;
        ">
          <div style="background: rgba(255,255,255,0.05); padding: 8px; border-radius: 6px; text-align: center;">
            <div style="color: #42a5f5; font-weight: bold; font-size: 18px;">${standardCards}</div>
            <div style="color: rgba(255,255,255,0.6); margin-top: 2px;">Standard</div>
          </div>
          <div style="background: rgba(255,255,255,0.05); padding: 8px; border-radius: 6px; text-align: center;">
            <div style="color: #ab47bc; font-weight: bold; font-size: 18px;">${customCards}</div>
            <div style="color: rgba(255,255,255,0.6); margin-top: 2px;">Custom</div>
          </div>
          <div style="background: rgba(255,255,255,0.05); padding: 8px; border-radius: 6px; text-align: center;">
            <div style="color: #ffa726; font-weight: bold; font-size: 18px;">${results.length}</div>
            <div style="color: rgba(255,255,255,0.6); margin-top: 2px;">Total</div>
          </div>
          <div style="background: rgba(255,255,255,0.05); padding: 8px; border-radius: 6px; text-align: center;">
            <div style="color: #26a69a; font-weight: bold; font-size: 18px;">${visibleCount}</div>
            <div style="color: rgba(255,255,255,0.6); margin-top: 2px;">Visible</div>
          </div>
        </div>

        <!-- Card List Header -->
        <div style="
          display: flex;
          justify-content: space-between;
          align-items: center;
          font-size: 12px;
          font-weight: 600;
          color: rgba(255,255,255,0.7);
          margin-bottom: 12px;
          padding: 0 4px;
        ">
          <span>Card Details (${results.length} total)</span>
          <span style="font-size: 10px; opacity: 0.6;">Scroll for more ↓</span>
        </div>

        <!-- Card List -->
        <div style="
          display: flex;
          flex-direction: column;
          gap: 8px;
          max-height: 500px;
          overflow-y: auto;
          padding-right: 4px;
        ">
          ${results.map((card, index) => {
            // Determine card category: supported (green), container (yellow), or unsupported (red)
            const isContainer = card.isContainer && !card.isSupported;
            const bgColor = card.isSupported ? 'rgba(102, 187, 106, 0.1)' : 
                           isContainer ? 'rgba(255, 193, 7, 0.1)' : 'rgba(239, 83, 80, 0.1)';
            const borderColor = card.isSupported ? 'rgba(102, 187, 106, 0.3)' : 
                               isContainer ? 'rgba(255, 193, 7, 0.3)' : 'rgba(239, 83, 80, 0.3)';
            const icon = card.isSupported ? '✅' : isContainer ? '📦' : '❌';
            const textColor = card.isSupported ? '#66bb6a' : isContainer ? '#ffc107' : '#ef5350';
            
            return `
            <div 
              class="scanner-card-item" 
              data-card-index="${index}"
              style="
              background: ${bgColor};
              border: 1px solid ${borderColor};
              border-radius: 6px;
              padding: 12px;
              ${!card.visible ? 'opacity: 0.6;' : ''}
              cursor: pointer;
              transition: all 0.2s ease;
            ">
              <!-- Card Header -->
              <div style="display: flex; align-items: center; gap: 8px; margin-bottom: 8px;">
                <span style="font-size: 18px;">${icon}</span>
                ${card.icon ? `<ha-icon icon="${card.icon}" style="--mdc-icon-size: 20px; color: rgba(255,255,255,0.7);"></ha-icon>` : ''}
                <span style="
                  flex: 1;
                  font-weight: 600;
                  font-size: 13px;
                  color: ${textColor};
                ">${card.title}</span>
                <span style="
                  font-size: 9px;
                  padding: 2px 6px;
                  border-radius: 4px;
                  background: ${
                    card.cardClass === 'Home Assistant' ? 'rgba(66, 165, 245, 0.2)' :
                    card.cardClass === 'Custom' ? 'rgba(171, 71, 188, 0.2)' :
                    'rgba(255, 167, 38, 0.2)'
                  };
                  color: ${
                    card.cardClass === 'Home Assistant' ? '#42a5f5' :
                    card.cardClass === 'Custom' ? '#ab47bc' :
                    '#ffa726'
                  };
                ">${card.cardClass}</span>
              </div>

              <!-- Card Details Grid -->
              <div style="
                display: grid;
                grid-template-columns: auto 1fr;
                gap: 6px 12px;
                font-size: 11px;
                color: rgba(255,255,255,0.6);
              ">
                <span style="opacity: 0.7;">Type:</span>
                <span style="font-family: monospace; color: rgba(255,255,255,0.8); font-size: 10px;">${card.cardType}</span>
                
                <span style="opacity: 0.7;">Card-Mod:</span>
                <span style="color: ${card.cardMod ? '#ab47bc' : 'rgba(255,255,255,0.4)'};">${card.cardMod ? '✅ Yes' : '❌ No'}</span>
                
                ${!card.visible ? `
                  <span style="opacity: 0.7; color: #ef5350;">Visibility:</span>
                  <span style="color: #ef5350;">⚠️ Hidden (not in viewport)</span>
                ` : ''}
                
                ${card.badges && card.badges.length > 0 ? `
                  <span style="opacity: 0.7;">Badges:</span>
                  <span>${card.badges.length} badge${card.badges.length > 1 ? 's' : ''}</span>
                ` : ''}
                
                ${card.nestedCards && card.nestedCards.length > 0 ? `
                  <span style="opacity: 0.7; grid-column: 1 / -1; margin-top: 6px; color: #ffa726;">📦 Nested Cards (${card.nestedCards.length}):</span>
                  <div style="
                    grid-column: 1 / -1;
                    background: rgba(255, 167, 38, 0.1);
                    border: 1px solid rgba(255, 167, 38, 0.3);
                    padding: 8px;
                    border-radius: 4px;
                    font-size: 10px;
                    max-height: 100px;
                    overflow-y: auto;
                  ">
                    ${card.nestedCards.map((nested, idx) => `
                      <div style="
                        padding: 4px 0;
                        border-bottom: ${idx < card.nestedCards.length - 1 ? '1px solid rgba(255,255,255,0.1)' : 'none'};
                      ">
                        <span style="color: #ffa726; font-weight: 600;">${idx + 1}.</span>
                        <span style="font-family: monospace; color: rgba(255,255,255,0.7);">${nested.type}</span>
                        ${nested.title ? `<span style="color: rgba(255,255,255,0.5);"> - ${nested.title}</span>` : ''}
                        ${nested.entities && nested.entities.length > 0 ? `<span style="color: rgba(255,255,255,0.4);"> (${nested.entities.length} entities)</span>` : ''}
                      </div>
                    `).join('')}
                  </div>
                ` : ''}
              </div>
            </div>
          `;
          }).join('')}
        </div>
      </div>
    `;
  }

  /**
   * Attach click handlers to scanner card items for jump-to functionality
   */
  attachScannerClickHandlers(panel, scanResults) {
    const allScannerItems = panel.querySelectorAll('.scanner-card-item');
    const allCards = this.findAllCards();
    
    allScannerItems.forEach((item) => {
      const cardIndex = parseInt(item.dataset.cardIndex);
      const cardData = scanResults[cardIndex];
      const cardElement = allCards[cardIndex];
      
      if (!cardElement || !cardData) return;
      
      const isSupported = cardData.isSupported;
      const isContainer = cardData.cardClass === 'Container';
      
      // Add hover effect (ALL items, not just supported)
      item.addEventListener('mouseenter', () => {
        // Different colors based on type
        if (isSupported) {
          item.style.background = 'rgba(102, 187, 106, 0.15)';
        } else if (isContainer) {
          item.style.background = 'rgba(255, 193, 7, 0.15)';
        } else {
          item.style.background = 'rgba(239, 83, 80, 0.15)';
        }
        item.style.transform = 'translateX(3px)';
      });
      
      item.addEventListener('mouseleave', () => {
        // Reset to original colors
        if (isSupported) {
          item.style.background = 'rgba(102, 187, 106, 0.1)';
        } else if (isContainer) {
          item.style.background = 'rgba(255, 193, 7, 0.1)';
        } else {
          item.style.background = 'rgba(239, 83, 80, 0.1)';
        }
        item.style.transform = 'translateX(0)';
      });
      
      // Add click handler to jump to card (ALL items can jump)
      item.addEventListener('click', () => {
        console.log('[Scanner] Jumping to card:', cardData.cardType);
        
        // Scroll to card
        cardElement.scrollIntoView({ 
          behavior: 'smooth', 
          block: 'center' 
        });
        
        // Highlight card temporarily
        const handler = this.cardHandlers[cardData.cardType.toLowerCase()] || this.cardHandlers['_generic'];
        let targetElement = cardElement;
        
        if (handler.getVisualElement) {
          targetElement = handler.getVisualElement(cardElement);
        }
        
        // Flash animation
        const originalOutline = targetElement.style.outline;
        const originalOffset = targetElement.style.outlineOffset;
        
        targetElement.style.outline = '3px solid #42a5f5';
        targetElement.style.outlineOffset = '4px';
        targetElement.style.transition = 'outline 0.3s ease';
        
        setTimeout(() => {
          targetElement.style.outline = originalOutline;
          targetElement.style.outlineOffset = originalOffset;
        }, 2000);
      });
    });
  }
}

// Start when DOM is ready

// Try multiple times to find hass object
let attempts = 0;
const maxAttempts = 15;

const findHassAndInit = async () => {
  attempts++;

  // Get hass from panel
  const homeAssistant = document.querySelector('home-assistant');
  
  if (!homeAssistant?.shadowRoot) {
    console.warn('[Entity Lock Manager] home-assistant shadowRoot not ready, retrying in 1s...');
    if (attempts < maxAttempts) {
      setTimeout(findHassAndInit, 1000);
    } else {
      console.error('[Entity Lock Manager] ❌ Failed to find Home Assistant after', maxAttempts, 'attempts');
    }
    return;
  }
  
  const main = homeAssistant.shadowRoot.querySelector('home-assistant-main');
  
  if (!main?.shadowRoot) {
    console.warn('[Entity Lock Manager] home-assistant-main shadowRoot not ready, retrying in 1s...');
    if (attempts < maxAttempts) {
      setTimeout(findHassAndInit, 1000);
    } else {
      console.error('[Entity Lock Manager] ❌ Failed to find home-assistant-main after', maxAttempts, 'attempts');
    }
    return;
  }
  
  const panel = main.shadowRoot.querySelector('partial-panel-resolver ha-panel-lovelace');
  
  if (!panel?.hass) {
    console.warn('[Entity Lock Manager] hass object not ready, retrying in 1s...');
    if (attempts < maxAttempts) {
      setTimeout(findHassAndInit, 1000);
    } else {
      console.error('[Entity Lock Manager] ❌ Failed to find hass object after', maxAttempts, 'attempts');
    }
    return;
  }

  
  // Initialize overlay system
  try {
    const overlay = new EntityLockOverlay();
    await overlay.init(panel.hass);
  } catch (error) {
    console.error('[Entity Lock Manager] ❌ Error during initialization:', error);
  }
};

// Start immediately with small delay to let script load
setTimeout(() => {
  findHassAndInit();
}, 100);
