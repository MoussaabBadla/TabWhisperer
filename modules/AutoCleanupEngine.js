const AutoCleanupEngine = {
  defaultSettings: {
    enabled: false,
    autoCloseHours: 24,
    autoSuspendMinutes: 30,
    scheduledCleanup: {
      enabled: false,
      schedule: 'daily',
      time: '17:00'
    },
    tabTypeRules: {
      searchResult: { enabled: true, action: 'close', afterMinutes: 60 },
      translator: { enabled: true, action: 'close', afterMinutes: 30 },
      socialMedia: { enabled: true, action: 'suspend', afterMinutes: 15 },
      videoEntertainment: { enabled: true, action: 'suspend', afterMinutes: 60 }
    },
    categoryRules: {
      'Work': 'never',
      'Study': 'never',
      'Entertainment': 'close_2h',
      'Shopping': 'close_6h',
      'Social': 'suspend_30m',
      'News': 'close_4h',
      'Research': 'never',
      'Personal': 'never',
      'Other': 'close_24h'
    },
    showNotifications: true,
    exemptPinned: true,
    exemptAudible: true
  },
  settings: null,
  lastCheckTime: 0,
  pendingCleanup: {
    toClose: [],
    toSuspend: []
  },
  async initialize(savedSettings = {}) {
    console.log('🤖 Initializing Auto Cleanup Engine...');
    this.settings = {
      ...this.defaultSettings,
      ...savedSettings
    };
    if (!this.settings.enabled) {
      console.log('❌ Auto cleanup is disabled');
      return;
    }
    chrome.alarms.create('autoCleanupCheck', {
      periodInMinutes: 5
    });
    if (this.settings.scheduledCleanup?.enabled) {
      this.setupScheduledCleanup();
    }
    console.log('✅ Auto Cleanup Engine initialized');
  },
  async updateSettings(newSettings) {
    this.settings = {
      ...this.defaultSettings,
      ...newSettings
    };
    chrome.alarms.clear('autoCleanupCheck');
    chrome.alarms.clear('scheduledCleanup');
    if (this.settings.enabled) {
      await this.initialize(newSettings);
    }
    console.log('⚙️ Auto cleanup settings updated:', this.settings);
  },
  setupScheduledCleanup() {
    const { schedule, time } = this.settings.scheduledCleanup;
    const [hours, minutes] = time.split(':').map(Number);
    const now = new Date();
    const scheduledTime = new Date();
    scheduledTime.setHours(hours, minutes, 0, 0);
    if (scheduledTime <= now) {
      scheduledTime.setDate(scheduledTime.getDate() + 1);
    }
    chrome.alarms.create('scheduledCleanup', {
      when: scheduledTime.getTime(),
      periodInMinutes: schedule === 'daily' ? 1440 : 10080
    });
    console.log(`📅 Scheduled cleanup set for: ${scheduledTime.toLocaleString()}`);
  },
  async checkTabs() {
    if (!this.settings || !this.settings.enabled) {
      return { toClose: [], toSuspend: [] };
    }
    console.log('🔍 Auto cleanup check started...');
    try {
      const tabs = await chrome.tabs.query({});
      const now = Date.now();
      const candidates = {
        toClose: [],
        toSuspend: []
      };
      for (const tab of tabs) {
        if (tab.url.startsWith('chrome://') || tab.url.startsWith('chrome-extension://')) {
          continue;
        }
        if (this.settings.exemptPinned && tab.pinned) {
          continue;
        }
        if (this.settings.exemptAudible && tab.audible) {
          continue;
        }
        const trackingData = await this.getTabTrackingData(tab.id);
        const tabAgeMinutes = trackingData?.ageMinutes || 0;
        const inactiveMinutes = trackingData?.inactiveMinutes || 0;
        const typeCheck = TabTypeDetector.shouldAutoClean(tab, tabAgeMinutes, this.settings);
        if (typeCheck.shouldClean) {
          const candidate = {
            tab,
            reason: typeCheck.reason,
            detectedType: typeCheck.detectedType,
            ruleType: 'tabType',
            ageMinutes: tabAgeMinutes
          };
          if (typeCheck.action === 'close') {
            candidates.toClose.push(candidate);
          } else if (typeCheck.action === 'suspend') {
            candidates.toSuspend.push(candidate);
          }
          continue;
        }
        if (this.settings.autoCloseHours > 0) {
          const closeThresholdMinutes = this.settings.autoCloseHours * 60;
          if (tabAgeMinutes >= closeThresholdMinutes) {
            candidates.toClose.push({
              tab,
              reason: `Tab open for ${Math.round(tabAgeMinutes / 60)} hours`,
              ruleType: 'timeBasedClose',
              ageMinutes: tabAgeMinutes
            });
            continue;
          }
        }
        if (this.settings.autoSuspendMinutes > 0 && !tab.discarded) {
          if (inactiveMinutes >= this.settings.autoSuspendMinutes) {
            candidates.toSuspend.push({
              tab,
              reason: `Inactive for ${inactiveMinutes} minutes`,
              ruleType: 'inactivitySuspend',
              ageMinutes: tabAgeMinutes,
              inactiveMinutes
            });
            continue;
          }
        }
        const categoryRule = await this.checkCategoryRule(tab, tabAgeMinutes);
        if (categoryRule) {
          if (categoryRule.action === 'close') {
            candidates.toClose.push({
              tab,
              reason: categoryRule.reason,
              ruleType: 'categoryRule',
              category: categoryRule.category,
              ageMinutes: tabAgeMinutes
            });
          } else if (categoryRule.action === 'suspend') {
            candidates.toSuspend.push({
              tab,
              reason: categoryRule.reason,
              ruleType: 'categoryRule',
              category: categoryRule.category,
              ageMinutes: tabAgeMinutes
            });
          }
        }
      }
      this.lastCheckTime = now;
      this.pendingCleanup = candidates;
      console.log(`✅ Auto cleanup check complete: ${candidates.toClose.length} to close, ${candidates.toSuspend.length} to suspend`);
      if (this.settings.showNotifications && (candidates.toClose.length > 0 || candidates.toSuspend.length > 0)) {
        await this.showCleanupNotification(candidates);
      }
      return candidates;
    } catch (error) {
      console.error('❌ Auto cleanup check failed:', error);
      return { toClose: [], toSuspend: [] };
    }
  },
  async getTabTrackingData(tabId) {
    try {
      const response = await chrome.runtime.sendMessage({
        action: 'getTrackingData',
        tabId
      });
      if (response.success && response.data) {
        const data = response.data;
        const now = Date.now();
        const ageMinutes = Math.floor((now - data.createdTime) / (1000 * 60));
        const inactiveMinutes = Math.floor((now - data.lastActiveTime) / (1000 * 60));
        return {
          ageMinutes,
          inactiveMinutes,
          viewCount: data.viewCount,
          createdTime: data.createdTime,
          lastActiveTime: data.lastActiveTime
        };
      }
      return null;
    } catch (error) {
      console.warn(`Could not get tracking data for tab ${tabId}:`, error);
      return null;
    }
  },
  async checkCategoryRule(tab, tabAgeMinutes) {
    const category = await this.getTabCategory(tab);
    if (!category) return null;
    const rule = this.settings.categoryRules[category];
    if (!rule || rule === 'never') return null;
    const match = rule.match(/^(close|suspend)_(\d+)(h|m)$/);
    if (!match) return null;
    const [, action, amount, unit] = match;
    const thresholdMinutes = unit === 'h' ? parseInt(amount) * 60 : parseInt(amount);
    if (tabAgeMinutes >= thresholdMinutes) {
      return {
        action,
        reason: `${category} tab - ${rule.replace('_', ' ')} rule`,
        category
      };
    }
    return null;
  },
  async getTabCategory(tab) {
    try {
      return null;
    } catch (error) {
      return null;
    }
  },
  async showCleanupNotification(candidates) {
    const totalCount = candidates.toClose.length + candidates.toSuspend.length;
    await chrome.notifications.create('autoCleanupNotification', {
      type: 'basic',
      iconUrl: 'icons/icon128.png',
      title: 'TabWhisperer: Cleanup Ready',
      message: `Found ${totalCount} tab${totalCount !== 1 ? 's' : ''} for cleanup`,
      contextMessage: `${candidates.toClose.length} to close • ${candidates.toSuspend.length} to suspend`,
      buttons: [
        { title: 'Review' },
        { title: 'Dismiss' }
      ],
      requireInteraction: true,
      priority: 1
    });
    console.log('📬 Cleanup notification sent');
  },
  async executeCleanup(tabIds, action) {
    if (action === 'close') {
      return await chrome.runtime.sendMessage({
        action: 'closeTabs',
        tabIds
      });
    } else if (action === 'suspend') {
      return await chrome.runtime.sendMessage({
        action: 'suspendTabs',
        tabIds
      });
    }
  },
  clearPending() {
    this.pendingCleanup = {
      toClose: [],
      toSuspend: []
    };
  }
};
if (typeof module !== 'undefined' && module.exports) {
  module.exports = AutoCleanupEngine;
}