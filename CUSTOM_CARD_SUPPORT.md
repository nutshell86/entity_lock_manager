# Custom Card Support Strategy

## Current Status

**✅ Supported: All Standard HA Cards (hui-* cards)**
- entities-card, glance-card, button-card, tile-card, etc.
- Works via shadow DOM navigation to `hui-generic-entity-row`
- Lock icon injection into `.info` div
- Click interception on entity rows

**❌ Not Yet Supported: Custom HACS Cards**
- mushroom-card, button-card (custom), mini-graph-card, etc.
- Different shadow DOM structures
- Custom rendering patterns
- Need card-specific handlers

---

## Architecture for Custom Card Support

### 1. Plugin-Based Card Handler System

**Design Pattern:**
```javascript
class EntityLockManager {
  constructor() {
    this.cardHandlers = new Map();
    this.registerDefaultHandlers();
  }
  
  registerCardHandler(cardType, handler) {
    this.cardHandlers.set(cardType, handler);
  }
  
  getHandlerForCard(card) {
    const tagName = card.tagName.toLowerCase();
    
    // Try exact match
    if (this.cardHandlers.has(tagName)) {
      return this.cardHandlers.get(tagName);
    }
    
    // Try generic custom-card handler
    if (tagName.includes('-card') && !tagName.startsWith('hui-')) {
      return this.cardHandlers.get('custom-card-generic');
    }
    
    // Fallback to default
    return this.cardHandlers.get('default');
  }
}
```

### 2. Card Handler Interface

Each handler implements:
```javascript
const CardHandler = {
  // Detect if this handler supports the card
  canHandle(card) {
    return card.tagName === 'MUSHROOM-ENTITY-CARD';
  },
  
  // Extract entity IDs from card config
  extractEntities(card) {
    return [card._config?.entity];
  },
  
  // Find entity element for lock icon placement
  findEntityElement(card, entityId) {
    // Card-specific DOM navigation
    return card.shadowRoot?.querySelector('.entity-container');
  },
  
  // Show lock icon (card-specific positioning)
  showLockIcon(card, entityId, iconElement) {
    const container = this.findEntityElement(card, entityId);
    container?.appendChild(iconElement);
  },
  
  // Attach click listener (card-specific)
  attachClickListener(card, entityId, handler) {
    const element = this.findEntityElement(card, entityId);
    element?.addEventListener('click', handler, { capture: true });
  }
};
```

---

## Popular Custom Cards to Support

### Priority 1: Most Used (Core Support)

#### 1. **Mushroom Cards** (most popular HACS cards)
```yaml
Tag: mushroom-entity-card, mushroom-light-card, etc.
Shadow DOM: mushroom-entity-card > shadowRoot > div.container
Entity Element: .entity or .primary
Icon Placement: Append to .container with position: absolute
```

**Handler Implementation:**
```javascript
const mushroomHandler = {
  canHandle(card) {
    return card.tagName.startsWith('MUSHROOM-');
  },
  
  findEntityElement(card, entityId) {
    // Mushroom cards have clean structure
    return card.shadowRoot?.querySelector('.container .entity') ||
           card.shadowRoot?.querySelector('.container');
  },
  
  showLockIcon(card, entityId, lockIcon) {
    const container = card.shadowRoot?.querySelector('.container');
    if (!container) return false;
    
    lockIcon.style.cssText = `
      position: absolute;
      right: 12px;
      top: 50%;
      transform: translateY(-50%);
      z-index: 10;
    `;
    container.style.position = 'relative';
    container.appendChild(lockIcon);
    return true;
  }
};
```

#### 2. **Button Card (custom)** - thomasloven/lovelace-button-card
```yaml
Tag: custom:button-card
Shadow DOM: Custom rendering, no shadow root!
Entity Element: The card itself
Icon Placement: Overlay div on top of card
```

**Handler Implementation:**
```javascript
const customButtonCardHandler = {
  canHandle(card) {
    return card.tagName === 'BUTTON-CARD';
  },
  
  findEntityElement(card, entityId) {
    // No shadow root, work with card directly
    return card;
  },
  
  showLockIcon(card, entityId, lockIcon) {
    // Create overlay on card
    card.style.position = 'relative';
    
    const overlay = document.createElement('div');
    overlay.classList.add('entity-lock-overlay');
    overlay.style.cssText = `
      position: absolute;
      top: 8px;
      right: 8px;
      z-index: 999;
    `;
    overlay.appendChild(lockIcon);
    card.appendChild(overlay);
    return true;
  },
  
  attachClickListener(card, entityId, handler) {
    // Intercept at card level (no shadow root)
    card.addEventListener('click', handler, { capture: true });
  }
};
```

#### 3. **Mini Graph Card** - kalkih/mini-graph-card
```yaml
Tag: mini-graph-card
Shadow DOM: Has shadow root
Entity Element: .header or .graph
Icon Placement: In header area
```

### Priority 2: Advanced Features

#### 4. **Auto-entities** - thomasloven/lovelace-auto-entities
```yaml
Challenge: Dynamically generates entity rows
Solution: Watch for DOM mutations, re-patch when entities added
```

#### 5. **Card Mod** - thomasloven/lovelace-card-mod
```yaml
Challenge: Users add custom CSS
Solution: Use !important on lock icon styles
```

---

## Implementation Plan

### Phase 1: Infrastructure (Current Sprint)
- [x] Core lock system working on hui-* cards
- [ ] Extract card handler logic into separate class
- [ ] Create CardHandler interface
- [ ] Add handler registration system

### Phase 2: Most Popular Cards (Next Sprint)
- [ ] Mushroom cards handler
- [ ] Button-card (custom) handler
- [ ] Mini-graph-card handler
- [ ] Test dashboard with custom cards

### Phase 3: Auto-Detection (Future)
- [ ] Generic custom card handler (fallback)
- [ ] Auto-detect entity elements via heuristics
- [ ] Debug mode shows detected card structures

### Phase 4: Community Handlers (Future)
- [ ] Plugin system for users to add handlers
- [ ] Handler configuration via YAML/UI
- [ ] Share handlers via GitHub/HACS

---

## Technical Challenges

### Challenge 1: No Shadow Root
**Problem:** Some custom cards don't use shadow DOM
**Solution:** 
- Check for `card.shadowRoot` existence
- If missing, work with card element directly
- Use `.entity-lock-overlay` wrapper div

### Challenge 2: Dynamic Rendering
**Problem:** Cards using virtual scrolling, lazy loading
**Solution:**
- MutationObserver to watch DOM changes
- Re-patch cards when entities appear
- Debounce to avoid performance issues

### Challenge 3: Custom Styles
**Problem:** Card-mod and custom themes override our styles
**Solution:**
- Use `!important` on critical styles
- Inject styles into shadow root's adopted stylesheets
- Provide CSS variables for customization

### Challenge 4: Click Interception
**Problem:** Some cards use event.stopPropagation() internally
**Solution:**
- Try capture phase first (current approach)
- If fails, wrap card in transparent overlay
- Use pointer-events: none on all children except lock icon

---

## Generic Custom Card Handler (Fallback)

For unknown custom cards, use heuristic detection:

```javascript
const genericCustomCardHandler = {
  canHandle(card) {
    // Any custom card we don't have specific handler for
    return card.tagName.includes('-') && 
           !card.tagName.startsWith('HUI-');
  },
  
  findEntityElement(card, entityId) {
    // Try multiple heuristics
    
    // 1. Look for entity class/id
    let element = card.shadowRoot?.querySelector(`[data-entity="${entityId}"]`) ||
                  card.querySelector(`[data-entity="${entityId}"]`);
    
    if (element) return element;
    
    // 2. Look for common class names
    element = card.shadowRoot?.querySelector('.entity, .card-content, .container') ||
              card.querySelector('.entity, .card-content, .container');
    
    if (element) return element;
    
    // 3. Use card itself as fallback
    return card;
  },
  
  showLockIcon(card, entityId, lockIcon) {
    const element = this.findEntityElement(card, entityId);
    
    // Try shadow root first
    if (element.shadowRoot) {
      const container = element.shadowRoot.querySelector('*');
      if (container) {
        container.style.position = 'relative';
        container.appendChild(lockIcon);
        return true;
      }
    }
    
    // Fallback: append to element
    element.style.position = 'relative';
    element.appendChild(lockIcon);
    return true;
  }
};
```

---

## Testing Strategy

### 1. Custom Card Test Dashboard

Create `test_dashboard_custom_cards.yaml`:
```yaml
title: Custom Card Tests
views:
  - title: Custom Cards
    cards:
      # Mushroom Entity Card
      - type: custom:mushroom-entity-card
        entity: sensor.sun_next_dusk
        name: Mushroom Test
      
      # Button Card
      - type: custom:button-card
        entity: sensor.sun_next_dusk
        name: Button Card Test
      
      # Mini Graph Card
      - type: custom:mini-graph-card
        entities:
          - sensor.sun_next_dusk
```

### 2. Debug Mode Enhancements

Add to debug panel:
- **Card Type Detection**: Show detected card type + handler used
- **Shadow DOM Inspector**: Visualize shadow root structure
- **Handler Test**: Test each handler individually
- **Fallback Mode**: Force generic handler for testing

### 3. User-Reported Issues

Add "Report Card Issue" button in debug panel:
- Logs card tagName, config, shadow DOM structure
- Exports to clipboard for GitHub issue
- Helps community contribute handlers

---

## Configuration (Future)

Allow users to configure custom handlers via UI:

```yaml
# In integration options
entity_lock_manager:
  custom_card_handlers:
    mushroom-entity-card:
      selector: '.container .entity'
      icon_position: 'top-right'
      overlay: false
    
    button-card:
      selector: null  # Use card itself
      icon_position: 'top-right'
      overlay: true
```

---

## Performance Considerations

### 1. Card Detection Optimization
```javascript
// Cache card handlers
this.handlerCache = new WeakMap();

getHandlerForCard(card) {
  if (this.handlerCache.has(card)) {
    return this.handlerCache.get(card);
  }
  
  const handler = this.detectHandler(card);
  this.handlerCache.set(card, handler);
  return handler;
}
```

### 2. Lazy Handler Loading
```javascript
// Only load handlers for cards actually used
async loadHandler(cardType) {
  if (!this.handlers.has(cardType)) {
    const module = await import(`./handlers/${cardType}.js`);
    this.handlers.set(cardType, module.default);
  }
  return this.handlers.get(cardType);
}
```

### 3. DOM Observation Throttling
```javascript
// Debounce DOM mutations
const observer = new MutationObserver(
  debounce(() => this.processAllCards(), 500)
);
```

---

## Next Steps

### Immediate (This Week)
1. ✅ Current hui-* cards fully working
2. ✅ Test dashboard with helpers created
3. ✅ Debug panel with lock/unlock buttons

### Short Term (Next 2 Weeks)
1. Extract handler logic into separate class
2. Implement mushroom-card handler
3. Create custom card test dashboard
4. Add handler detection to debug panel

### Long Term (1-2 Months)
1. Support top 5 custom cards
2. Generic fallback handler
3. Community handler system
4. Documentation for custom handlers

---

## Community Contribution Guide

### How to Add a Custom Card Handler

1. **Create Handler File**: `handlers/your-card-handler.js`
```javascript
export default {
  cardType: 'your-custom-card',
  
  canHandle(card) {
    return card.tagName === 'YOUR-CUSTOM-CARD';
  },
  
  extractEntities(card) {
    return [card._config?.entity];
  },
  
  findEntityElement(card, entityId) {
    // Your card-specific logic
    return card.shadowRoot?.querySelector('.your-selector');
  },
  
  showLockIcon(card, entityId, lockIcon) {
    // Icon placement logic
    return true;
  }
};
```

2. **Test Handler**: Use debug panel to verify
3. **Submit PR**: Include test dashboard config
4. **Documentation**: Add to CUSTOM_CARD_SUPPORT.md

---

## Resources

- [Home Assistant Card Development](https://developers.home-assistant.io/docs/frontend/custom-ui/custom-card)
- [Popular HACS Cards](https://hacs.xyz/docs/categories/plugin)
- [Shadow DOM API](https://developer.mozilla.org/en-US/docs/Web/Web_Components/Using_shadow_DOM)

---

## FAQ

**Q: Will this work with all custom cards?**
A: Not automatically. We need specific handlers for each card type, but we'll provide a generic fallback that works with most cards.

**Q: Can users add their own handlers?**
A: Future feature! We plan to support handler plugins via YAML config or custom JavaScript.

**Q: What if a card updates and breaks the handler?**
A: Debug panel will help detect issues. We'll version handlers and maintain compatibility.

**Q: Performance impact?**
A: Minimal. Handlers are cached, and we use efficient DOM queries. Custom cards are lazy-loaded only when present.
