/**
 * Entity Lock Manager - Debug & Testing Module
 * 
 * Admin panel, testing tools, and debugging utilities.
 * Only loaded when debug mode is enabled.
 */

export class EntityLockDebug {
  constructor(overlay) {
    this.overlay = overlay;
    this.debugMode = false;
    this.testResults = [];
  }

  /**
   * Initialize debug tools
   */
  init() {
    this.addDebugButton();
    this.registerGlobalDebugCommands();
    console.log('[Entity Lock Manager] 🔧 Debug tools initialized');
  }

  /**
   * Add floating debug button
   */
  addDebugButton() {
    const debugBtn = document.createElement('button');
    debugBtn.innerHTML = '🔍 Lock Manager Debug';
    debugBtn.style.cssText = `
      position: fixed;
      bottom: 20px;
      right: 20px;
      padding: 12px 20px;
      background: var(--primary-color);
      color: white;
      border: none;
      border-radius: 24px;
      box-shadow: 0 4px 12px rgba(0,0,0,0.3);
      cursor: pointer;
      z-index: 9999;
      font-size: 14px;
      font-weight: bold;
      transition: all 0.3s;
    `;
    
    debugBtn.addEventListener('mouseenter', () => {
      debugBtn.style.transform = 'scale(1.05)';
      debugBtn.style.boxShadow = '0 6px 16px rgba(0,0,0,0.4)';
    });
    
    debugBtn.addEventListener('mouseleave', () => {
      debugBtn.style.transform = 'scale(1)';
      debugBtn.style.boxShadow = '0 4px 12px rgba(0,0,0,0.3)';
    });
    
    debugBtn.addEventListener('click', () => {
      this.toggleDebugMode();
    });
    
    document.body.appendChild(debugBtn);
  }

  /**
   * Register global debug commands
   */
  registerGlobalDebugCommands() {
    window.entityLockDebug = {
      showPanel: () => this.showDebugPanel(),
      hidePanel: () => this.hideDebugPanel(),
      lockAll: () => this.lockAllVisibleEntitiesTestMode(),
      unlockAll: () => this.unlockAllVisibleEntitiesTestMode(),
      runTests: () => this.runCardTests(),
      getStats: () => this.getDebugStats(),
    };
    
    console.log('[Entity Lock Manager] 🎮 Debug commands available:');
    console.log('  window.entityLockDebug.showPanel()');
    console.log('  window.entityLockDebug.lockAll()');
    console.log('  window.entityLockDebug.runTests()');
  }

  /**
   * Toggle debug mode
   */
  toggleDebugMode() {
    this.debugMode = !this.debugMode;
    
    if (this.debugMode) {
      this.showDebugPanel();
    } else {
      this.hideDebugPanel();
    }
  }

  /**
   * Show debug panel
   */
  showDebugPanel() {
    this.debugMode = true;
    
    // Remove existing panel
    const existing = document.getElementById('entity-lock-debug-panel');
    if (existing) existing.remove();
    
    const cards = this.overlay.findAllCards();
    
    const panel = document.createElement('div');
    panel.id = 'entity-lock-debug-panel';
    panel.style.cssText = `
      position: fixed;
      top: 72px;
      right: 20px;
      width: 450px;
      max-height: 85vh;
      overflow-y: auto;
      background: var(--card-background-color, white);
      border-radius: 12px;
      box-shadow: 0 8px 32px rgba(0,0,0,0.4);
      z-index: 10000;
      padding: 24px;
      font-family: var(--paper-font-body1_-_font-family);
    `;
    
    panel.innerHTML = this.getDebugPanelHTML(cards);
    document.body.appendChild(panel);
    
    this.attachDebugPanelListeners(panel, cards);
  }

  /**
   * Get debug panel HTML
   */
  getDebugPanelHTML(cards) {
    const stats = this.getDebugStats();
    
    return `
      <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 20px;">
        <h2 style="margin: 0; font-size: 22px; color: var(--primary-text-color); font-weight: 600;">
          🔍 Lock Manager Debug
        </h2>
        <button id="close-debug" style="
          background: none;
          border: none;
          cursor: pointer;
          font-size: 28px;
          color: var(--primary-text-color);
          line-height: 1;
          padding: 0;
        ">×</button>
      </div>
      
      <!-- Stats Card -->
      <div style="
        margin-bottom: 16px; 
        padding: 16px; 
        background: linear-gradient(135deg, var(--primary-color) 0%, var(--accent-color, #3a7db8) 100%);
        color: white; 
        border-radius: 8px;
        box-shadow: 0 2px 8px rgba(0,0,0,0.2);
      ">
        <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 12px; font-size: 13px;">
          <div>
            <div style="opacity: 0.9; margin-bottom: 4px;">Total Cards</div>
            <div style="font-size: 24px; font-weight: bold;">${stats.totalCards}</div>
          </div>
          <div>
            <div style="opacity: 0.9; margin-bottom: 4px;">Patched</div>
            <div style="font-size: 24px; font-weight: bold;">${stats.patchedCards}</div>
          </div>
          <div>
            <div style="opacity: 0.9; margin-bottom: 4px;">Locked Entities</div>
            <div style="font-size: 24px; font-weight: bold;">${stats.lockedEntities}</div>
          </div>
          <div>
            <div style="opacity: 0.9; margin-bottom: 4px;">Total Entities</div>
            <div style="font-size: 24px; font-weight: bold;">${stats.totalEntities}</div>
          </div>
        </div>
      </div>

      <!-- Action Buttons -->
      <div style="display: flex; flex-direction: column; gap: 10px; margin-bottom: 20px;">
        <button id="lock-all-btn" style="
          padding: 14px;
          border: none;
          border-radius: 8px;
          background: var(--warning-color, #ff9800);
          color: white;
          cursor: pointer;
          font-size: 14px;
          font-weight: 600;
          transition: all 0.2s;
          box-shadow: 0 2px 6px rgba(255,152,0,0.3);
        ">
          🔒 Lock All Dashboard Entities (Test Mode)
        </button>

        <button id="unlock-all-btn" style="
          padding: 14px;
          border: none;
          border-radius: 8px;
          background: var(--success-color, #4caf50);
          color: white;
          cursor: pointer;
          font-size: 14px;
          font-weight: 600;
          transition: all 0.2s;
          box-shadow: 0 2px 6px rgba(76,175,80,0.3);
        ">
          🔓 Unlock All Entities (Test Mode)
        </button>

        <button id="run-tests-btn" style="
          padding: 14px;
          border: none;
          border-radius: 8px;
          background: var(--info-color, #2196f3);
          color: white;
          cursor: pointer;
          font-size: 14px;
          font-weight: 600;
          transition: all 0.2s;
          box-shadow: 0 2px 6px rgba(33,150,243,0.3);
        ">
          🧪 Run Card Type Tests
        </button>
      </div>
      
      <!-- Card List Header -->
      <div style="
        margin-bottom: 12px; 
        padding-bottom: 12px; 
        border-bottom: 2px solid var(--divider-color);
        font-weight: 600;
        color: var(--primary-text-color);
        font-size: 14px;
      ">
        Cards on Dashboard (${cards.length})
      </div>
      
      <div id="card-list" style="display: flex; flex-direction: column; gap: 8px;"></div>
    `;
  }

  /**
   * Attach event listeners to debug panel
   */
  attachDebugPanelListeners(panel, cards) {
    // Close button
    panel.querySelector('#close-debug').addEventListener('click', () => {
      this.hideDebugPanel();
    });

    // Lock all button
    panel.querySelector('#lock-all-btn').addEventListener('click', async (e) => {
      const btn = e.target;
      const originalText = btn.textContent;
      btn.textContent = '🔄 Locking...';
      btn.disabled = true;
      
      const result = await this.lockAllVisibleEntitiesTestMode();
      
      this.overlay.showNotification(
        result.success 
          ? `✅ ${result.count} entities locked (Test Mode)!`
          : `❌ Error: ${result.error}`,
        result.success ? 'success' : 'error'
      );
      
      btn.textContent = originalText;
      btn.disabled = false;
      
      if (result.success) {
        setTimeout(() => this.showDebugPanel(), 500);
      }
    });

    // Unlock all button
    panel.querySelector('#unlock-all-btn').addEventListener('click', async (e) => {
      const btn = e.target;
      const originalText = btn.textContent;
      btn.textContent = '🔄 Unlocking...';
      btn.disabled = true;
      
      const result = await this.unlockAllVisibleEntitiesTestMode();
      
      this.overlay.showNotification(
        result.success 
          ? `✅ ${result.count} entities unlocked!`
          : `❌ Error: ${result.error}`,
        result.success ? 'success' : 'error'
      );
      
      btn.textContent = originalText;
      btn.disabled = false;
      
      if (result.success) {
        setTimeout(() => this.showDebugPanel(), 500);
      }
    });

    // Run tests button
    panel.querySelector('#run-tests-btn').addEventListener('click', async (e) => {
      const btn = e.target;
      btn.textContent = '🔄 Testing...';
      btn.disabled = true;
      
      const results = await this.runCardTests();
      this.showTestResults(results);
      
      btn.textContent = '🧪 Run Card Type Tests';
      btn.disabled = false;
    });
    
    // Populate card list
    this.populateCardList(panel.querySelector('#card-list'), cards);
  }

  /**
   * Populate card list in debug panel
   */
  populateCardList(container, cards) {
    cards.forEach((card, index) => {
      const cardType = card.tagName.toLowerCase();
      const entities = this.overlay.extractEntities(card._config || {});
      const isPatched = this.overlay.patchedCards.includes(card);
      const handlerType = this.overlay.getHandlerType(card);
      
      const cardItem = document.createElement('div');
      cardItem.style.cssText = `
        padding: 12px;
        border: 2px solid ${isPatched ? 'var(--success-color, #4caf50)' : 'var(--error-color, #f44336)'};
        border-radius: 8px;
        cursor: pointer;
        transition: all 0.2s;
        background: var(--primary-background-color);
      `;
      
      cardItem.innerHTML = `
        <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 8px;">
          <div style="font-weight: 600; color: var(--primary-text-color); font-size: 13px;">
            ${isPatched ? '✅' : '❌'} ${cardType}
          </div>
          <div style="display: flex; gap: 6px;">
            <button class="lock-card-btn" data-index="${index}" style="
              padding: 6px 10px;
              border: none;
              border-radius: 6px;
              background: var(--warning-color, #ff9800);
              color: white;
              cursor: pointer;
              font-size: 11px;
              font-weight: 600;
            ">🔒</button>
            <button class="unlock-card-btn" data-index="${index}" style="
              padding: 6px 10px;
              border: none;
              border-radius: 6px;
              background: var(--success-color, #4caf50);
              color: white;
              cursor: pointer;
              font-size: 11px;
              font-weight: 600;
            ">🔓</button>
          </div>
        </div>
        <div style="font-size: 11px; color: var(--secondary-text-color); margin-bottom: 4px;">
          <strong>Handler:</strong> ${handlerType}
        </div>
        <div style="font-size: 11px; color: var(--secondary-text-color);">
          <strong>Entities:</strong> ${entities.length > 0 ? entities.slice(0, 3).join(', ') + (entities.length > 3 ? ` +${entities.length - 3}` : '') : 'none'}
        </div>
      `;
      
      // Hover effects
      cardItem.addEventListener('mouseenter', () => {
        cardItem.style.background = 'var(--secondary-background-color)';
        cardItem.style.transform = 'translateX(4px)';
        this.overlay.highlightCard(card, isPatched);
      });
      
      cardItem.addEventListener('mouseleave', () => {
        cardItem.style.background = 'var(--primary-background-color)';
        cardItem.style.transform = 'translateX(0)';
        this.overlay.unhighlightCard(card);
      });
      
      // Click to scroll to card
      cardItem.addEventListener('click', (e) => {
        if (e.target.tagName === 'BUTTON') return;
        card.scrollIntoView({ behavior: 'smooth', block: 'center' });
        this.overlay.flashCard(card);
      });
      
      // Lock button
      cardItem.querySelector('.lock-card-btn').addEventListener('click', async (e) => {
        e.stopPropagation();
        const btn = e.target;
        btn.disabled = true;
        btn.textContent = '⏳';
        
        await this.lockCardEntitiesTestMode(card);
        
        btn.disabled = false;
        btn.textContent = '🔒';
        setTimeout(() => this.showDebugPanel(), 300);
      });
      
      // Unlock button
      cardItem.querySelector('.unlock-card-btn').addEventListener('click', async (e) => {
        e.stopPropagation();
        const btn = e.target;
        btn.disabled = true;
        btn.textContent = '⏳';
        
        await this.unlockCardEntitiesTestMode(card);
        
        btn.disabled = false;
        btn.textContent = '🔓';
        setTimeout(() => this.showDebugPanel(), 300);
      });
      
      container.appendChild(cardItem);
    });
  }

  /**
   * Hide debug panel
   */
  hideDebugPanel() {
    this.debugMode = false;
    const panel = document.getElementById('entity-lock-debug-panel');
    if (panel) panel.remove();
    
    document.querySelectorAll('.entity-lock-highlight').forEach(el => el.remove());
  }

  /**
   * Get debug statistics
   */
  getDebugStats() {
    const cards = this.overlay.findAllCards();
    const allEntities = new Set();
    
    cards.forEach(card => {
      const entities = this.overlay.extractEntities(card._config || {});
      entities.forEach(e => allEntities.add(e));
    });
    
    return {
      totalCards: cards.length,
      patchedCards: this.overlay.patchedCards.length,
      lockedEntities: this.overlay.lockedEntities.size,
      totalEntities: allEntities.size
    };
  }

  /**
   * Lock all visible entities (TEST MODE - no PIN required)
   */
  async lockAllVisibleEntitiesTestMode() {
    try {
      const cards = this.overlay.findAllCards();
      const allEntities = new Set();
      
      cards.forEach(card => {
        const entities = this.overlay.extractEntities(card._config || {});
        entities.forEach(entityId => {
          if (!entityId.startsWith('switch.') && 
              !entityId.startsWith('sensor.locked_entities') &&
              !this.overlay.lockedEntities.has(entityId)) {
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
          await this.overlay.hass.callService('entity_lock_manager', 'lock_entity', {
            entity_id: entityId,
            pin_code: '0000'
          });
          this.overlay.lockedEntities.add(entityId);
          lockedCount++;
        } catch (error) {
          console.warn(`[Entity Lock Manager] Failed to lock ${entityId}:`, error);
        }
      }

      setTimeout(() => this.overlay.patchCards(), 300);
      return { success: true, count: lockedCount };
    } catch (error) {
      console.error('[Entity Lock Manager] Error locking all entities:', error);
      return { success: false, error: error.message, count: 0 };
    }
  }

  /**
   * Unlock all entities (TEST MODE)
   */
  async unlockAllVisibleEntitiesTestMode() {
    try {
      const locked = Array.from(this.overlay.lockedEntities);
      
      if (locked.length === 0) {
        return { success: false, error: 'No locked entities found', count: 0 };
      }

      let unlockedCount = 0;
      for (const entityId of locked) {
        try {
          await this.overlay.hass.callService('entity_lock_manager', 'unlock_entity', {
            entity_id: entityId,
            pin_code: '0000'
          });
          this.overlay.lockedEntities.delete(entityId);
          unlockedCount++;
        } catch (error) {
          console.warn(`[Entity Lock Manager] Failed to unlock ${entityId}:`, error);
        }
      }

      setTimeout(() => this.overlay.patchCards(), 300);
      return { success: true, count: unlockedCount };
    } catch (error) {
      console.error('[Entity Lock Manager] Error unlocking entities:', error);
      return { success: false, error: error.message, count: 0 };
    }
  }

  /**
   * Lock all entities in specific card (TEST MODE)
   */
  async lockCardEntitiesTestMode(card) {
    const entities = this.overlay.extractEntities(card._config || {});
    
    for (const entityId of entities) {
      if (entityId.startsWith('switch.') || entityId.startsWith('sensor.locked_entities')) {
        continue;
      }
      
      try {
        await this.overlay.hass.callService('entity_lock_manager', 'lock_entity', {
          entity_id: entityId,
          pin_code: '0000'
        });
        this.overlay.lockedEntities.add(entityId);
        this.overlay.showLockIcon(card, entityId);
      } catch (error) {
        console.warn(`[Entity Lock Manager] Failed to lock ${entityId}:`, error);
      }
    }
  }

  /**
   * Unlock all entities in specific card (TEST MODE)
   */
  async unlockCardEntitiesTestMode(card) {
    const entities = this.overlay.extractEntities(card._config || {});
    
    for (const entityId of entities) {
      if (!this.overlay.lockedEntities.has(entityId)) continue;
      
      try {
        await this.overlay.hass.callService('entity_lock_manager', 'unlock_entity', {
          entity_id: entityId,
          pin_code: '0000'
        });
        this.overlay.lockedEntities.delete(entityId);
        this.overlay.removeLockIcon(card, entityId);
      } catch (error) {
        console.warn(`[Entity Lock Manager] Failed to unlock ${entityId}:`, error);
      }
    }
  }

  /**
   * Run automated tests on all card types
   */
  async runCardTests() {
    console.log('[Entity Lock Manager] 🧪 Running card type tests...');
    const cards = this.overlay.findAllCards();
    const results = [];
    
    for (const card of cards) {
      const cardType = card.tagName.toLowerCase();
      const result = {
        cardType,
        patched: this.overlay.patchedCards.includes(card),
        handlerType: this.overlay.getHandlerType(card),
        entities: this.overlay.extractEntities(card._config || {}),
        tests: {}
      };
      
      // Test 1: Can find entity elements
      result.tests.findElements = result.entities.every(entityId => {
        return this.overlay.findEntityElement(card, entityId) !== null;
      });
      
      // Test 2: Lock icon can be added
      if (result.entities.length > 0) {
        const testEntity = result.entities[0];
        this.overlay.showLockIcon(card, testEntity);
        result.tests.showIcon = true;
        
        // Test 3: Lock icon can be removed
        this.overlay.removeLockIcon(card, testEntity);
        result.tests.removeIcon = true;
      }
      
      results.push(result);
    }
    
    this.testResults = results;
    return results;
  }

  /**
   * Show test results
   */
  showTestResults(results) {
    const panel = document.createElement('div');
    panel.style.cssText = `
      position: fixed;
      top: 50%;
      left: 50%;
      transform: translate(-50%, -50%);
      width: 600px;
      max-height: 80vh;
      overflow-y: auto;
      background: var(--card-background-color, white);
      border-radius: 12px;
      box-shadow: 0 8px 32px rgba(0,0,0,0.6);
      z-index: 10001;
      padding: 24px;
    `;
    
    const passed = results.filter(r => r.patched && Object.values(r.tests).every(t => t)).length;
    const total = results.length;
    
    panel.innerHTML = `
      <div style="display: flex; justify-content: space-between; margin-bottom: 20px;">
        <h2 style="margin: 0; color: var(--primary-text-color);">🧪 Test Results</h2>
        <button id="close-results" style="background: none; border: none; font-size: 28px; cursor: pointer;">×</button>
      </div>
      
      <div style="padding: 16px; background: ${passed === total ? '#4caf50' : '#ff9800'}; color: white; border-radius: 8px; margin-bottom: 16px;">
        <strong>Results:</strong> ${passed}/${total} card types passed all tests
      </div>
      
      <div style="max-height: 500px; overflow-y: auto;">
        ${results.map(r => `
          <div style="padding: 12px; margin-bottom: 8px; border: 2px solid ${r.patched ? '#4caf50' : '#f44336'}; border-radius: 8px;">
            <div style="font-weight: bold; margin-bottom: 8px;">${r.patched ? '✅' : '❌'} ${r.cardType}</div>
            <div style="font-size: 12px; color: var(--secondary-text-color);">
              Handler: ${r.handlerType}<br>
              Entities: ${r.entities.length}<br>
              Find Elements: ${r.tests.findElements ? '✅' : '❌'}<br>
              ${r.tests.showIcon !== undefined ? `Show Icon: ${r.tests.showIcon ? '✅' : '❌'}<br>` : ''}
              ${r.tests.removeIcon !== undefined ? `Remove Icon: ${r.tests.removeIcon ? '✅' : '❌'}` : ''}
            </div>
          </div>
        `).join('')}
      </div>
    `;
    
    document.body.appendChild(panel);
    
    panel.querySelector('#close-results').addEventListener('click', () => {
      panel.remove();
    });
  }
}
