class TabTracker {
  constructor() {
    this.STORAGE_KEY = 'tabUsageData';
    this.tabData = {};
    this.init();
  }
  async init() {
    const data = await chrome.storage.local.get([this.STORAGE_KEY]);
    this.tabData = data[this.STORAGE_KEY] || {};
    await this.cleanupOldData();
  }
  async trackTabCreated(tabId, url, title) {
    this.tabData[tabId] = {
      id: tabId,
      url: url,
      title: title,
      createdTime: Date.now(),
      lastActiveTime: Date.now(),
      viewCount: 0,
      totalTimeActive: 0,
      lastSaveTime: Date.now()
    };
    await this.save();
  }
  async trackTabActivated(tabId) {
    if (!this.tabData[tabId]) {
      try {
        const tab = await chrome.tabs.get(tabId);
        await this.trackTabCreated(tabId, tab.url, tab.title);
      } catch (e) {
        console.error('Error tracking tab:', e);
        return;
      }
    }
    const now = Date.now();
    this.tabData[tabId].lastActiveTime = now;
    this.tabData[tabId].viewCount = (this.tabData[tabId].viewCount || 0) + 1;
    await this.save();
  }
  async trackTabUpdated(tabId, url, title) {
    if (!this.tabData[tabId]) {
      await this.trackTabCreated(tabId, url, title);
      return;
    }
    if (this.tabData[tabId].url !== url) {
      this.tabData[tabId].url = url;
      this.tabData[tabId].title = title;
      this.tabData[tabId].lastActiveTime = Date.now();
    } else {
      this.tabData[tabId].title = title;
    }
    await this.save();
  }
  async trackTabRemoved(tabId) {
    delete this.tabData[tabId];
    await this.save();
  }
  getTabData(tabId) {
    return this.tabData[tabId] || null;
  }
  getAllTabData() {
    return this.tabData;
  }
  getInactiveTime(tabId) {
    const data = this.tabData[tabId];
    if (!data) return null;
    return Date.now() - data.lastActiveTime;
  }
  getFormattedInactiveTime(tabId) {
    const ms = this.getInactiveTime(tabId);
    if (ms === null) return 'Unknown';
    const seconds = Math.floor(ms / 1000);
    const minutes = Math.floor(seconds / 60);
    const hours = Math.floor(minutes / 60);
    const days = Math.floor(hours / 24);
    if (days > 0) return `${days}d ago`;
    if (hours > 0) return `${hours}h ago`;
    if (minutes > 0) return `${minutes}m ago`;
    return 'Just now';
  }
  isTabUnused(tabId, criteria = {}) {
    const data = this.tabData[tabId];
    if (!data) return false;
    const {
      maxInactiveHours = 2,
      maxViewCount = 1,
      minAgeMinutes = 5
    } = criteria;
    const inactiveMs = this.getInactiveTime(tabId);
    const inactiveHours = inactiveMs / (1000 * 60 * 60);
    const ageMinutes = (Date.now() - data.createdTime) / (1000 * 60);
    if (ageMinutes < minAgeMinutes) return false;
    return (
      inactiveHours >= maxInactiveHours ||
      data.viewCount <= maxViewCount
    );
  }
  getUnusedTabs(criteria) {
    const unusedTabs = [];
    for (const [tabId, data] of Object.entries(this.tabData)) {
      if (this.isTabUnused(parseInt(tabId), criteria)) {
        unusedTabs.push({
          ...data,
          inactiveTime: this.getInactiveTime(parseInt(tabId)),
          formattedInactiveTime: this.getFormattedInactiveTime(parseInt(tabId))
        });
      }
    }
    return unusedTabs;
  }
  async cleanupOldData() {
    try {
      const allTabs = await chrome.tabs.query({});
      const existingTabIds = new Set(allTabs.map(t => t.id));
      for (const tabId of Object.keys(this.tabData)) {
        if (!existingTabIds.has(parseInt(tabId))) {
          delete this.tabData[tabId];
        }
      }
      await this.save();
    } catch (e) {
      console.error('Error cleaning up old data:', e);
    }
  }
  async save() {
    try {
      await chrome.storage.local.set({
        [this.STORAGE_KEY]: this.tabData
      });
    } catch (e) {
      console.error('Error saving tab tracking data:', e);
    }
  }
  getStats() {
    const allData = Object.values(this.tabData);
    return {
      totalTracked: allData.length,
      averageViewCount: allData.reduce((sum, d) => sum + (d.viewCount || 0), 0) / allData.length || 0,
      oldestTab: allData.reduce((oldest, d) => {
        return !oldest || d.createdTime < oldest.createdTime ? d : oldest;
      }, null),
      mostViewedTab: allData.reduce((most, d) => {
        return !most || d.viewCount > most.viewCount ? d : most;
      }, null)
    };
  }
  exportData() {
    return JSON.stringify(this.tabData, null, 2);
  }
}
if (typeof module !== 'undefined' && module.exports) {
  module.exports = TabTracker;
}