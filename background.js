const TabTypeDetector = {
  patterns: {
    searchResults: [
      'google.com/search', 'google.*/search', 'bing.com/search',
      'duckduckgo.com/?q=', 'yahoo.com/search', 'baidu.com/s?',
      'yandex.com/search', 'ecosia.org/search', 'startpage.com/search', 'qwant.com/?q='
    ],
    translators: [
      'translate.google.com', 'translate.google.*', 'deepl.com/translator',
      'reverso.net/translation', 'bing.com/translator', 'yandex.com/translate'
    ],
    socialMedia: [
      'facebook.com', 'fb.com', 'twitter.com', 'x.com', 'instagram.com',
      'reddit.com', 'linkedin.com', 'tiktok.com', 'snapchat.com',
      'pinterest.com', 'tumblr.com', 'whatsapp.com/web'
    ],
    videoEntertainment: [
      'youtube.com', 'youtu.be', 'netflix.com', 'twitch.tv', 'vimeo.com',
      'hulu.com', 'spotify.com', 'soundcloud.com', 'music.youtube.com'
    ]
  },
  detectType(url) {
    if (!url) return { type: 'regular', confidence: 0 };
    const urlLower = url.toLowerCase();
    for (const pattern of this.patterns.searchResults) {
      if (this.matchPattern(urlLower, pattern)) {
        return {
          type: 'searchResult',
          confidence: 0.95,
          recommendedAction: 'close',
          defaultTimeout: 60
        };
      }
    }
    for (const pattern of this.patterns.translators) {
      if (this.matchPattern(urlLower, pattern)) {
        return {
          type: 'translator',
          confidence: 0.95,
          recommendedAction: 'close',
          defaultTimeout: 30
        };
      }
    }
    for (const pattern of this.patterns.socialMedia) {
      if (this.matchPattern(urlLower, pattern)) {
        return {
          type: 'socialMedia',
          confidence: 0.9,
          recommendedAction: 'suspend',
          defaultTimeout: 15
        };
      }
    }
    for (const pattern of this.patterns.videoEntertainment) {
      if (this.matchPattern(urlLower, pattern)) {
        return {
          type: 'videoEntertainment',
          confidence: 0.9,
          recommendedAction: 'suspend',
          defaultTimeout: 60
        };
      }
    }
    return { type: 'regular', confidence: 0, recommendedAction: 'keep', defaultTimeout: null };
  },
  matchPattern(url, pattern) {
    const regexPattern = pattern.replace(/\./g, '\\.').replace(/\*/g, '[^/]*').replace(/\?/g, '\\?');
    const regex = new RegExp(regexPattern, 'i');
    return regex.test(url);
  },
  shouldAutoClean(tab, tabAge, settings = {}) {
    const detection = this.detectType(tab.url);
    if (detection.type === 'regular') {
      return { shouldClean: false, reason: null, action: null };
    }
    const typeSettings = settings.tabTypeRules?.[detection.type];
    if (!typeSettings || !typeSettings.enabled) {
      return { shouldClean: false, reason: null, action: null };
    }
    const timeout = typeSettings.afterMinutes || detection.defaultTimeout;
    if (tabAge >= timeout) {
      return {
        shouldClean: true,
        reason: `${detection.type} - inactive for ${tabAge} minutes`,
        action: typeSettings.action || detection.recommendedAction,
        detectedType: detection
      };
    }
    return { shouldClean: false, reason: null, action: null };
  }
};
const SummarizationManager = {
  summaryCache: new Map(),
  apiType: null,
  async isAvailable() {
    if ('Summarizer' in self) {
      try {
        const availability = await self.Summarizer.availability();
        console.log('📊 Summarizer API availability:', availability);
        if (availability === 'readily' || availability === 'after-download') {
          console.log('✅ Summarizer API available (Chrome 138+)');
          this.apiType = 'summarizer';
          return true;
        }
      } catch (error) {
        console.warn('⚠️ Summarizer API check failed:', error);
      }
    }
    const LM = self.LanguageModel || globalThis.LanguageModel;
    if (LM && typeof LM.create === 'function') {
      console.log('✅ LanguageModel (Prompt API) available');
      this.apiType = 'languagemodel';
      return true;
    }
    console.warn('❌ No AI API available');
    return false;
  },
  async createSummarizer() {
    try {
      console.log(`🔧 Creating summarizer using ${this.apiType || 'auto-detected'} API...`);
      if ('Summarizer' in self && (!this.apiType || this.apiType === 'summarizer')) {
        try {
          const summarizer = await self.Summarizer.create({
            type: 'tldr',
            format: 'plain-text',
            length: 'short',
            monitor(m) {
              m.addEventListener('downloadprogress', (e) => {
                console.log(`📥 Model download: ${Math.round(e.loaded * 100)}%`);
              });
            }
          });
          console.log('✅ Summarizer API session created');
          this.apiType = 'summarizer';
          return { api: 'summarizer', session: summarizer };
        } catch (error) {
          console.warn('⚠️ Summarizer API failed, trying LanguageModel:', error.message);
        }
      }
      const LM = self.LanguageModel || globalThis.LanguageModel;
      if (!LM) {
        throw new Error('No AI API available (neither Summarizer nor LanguageModel)');
      }
      const session = await LM.create({
        temperature: 0.5,
        topK: 5,
      });
      console.log('✅ LanguageModel session created (fallback)');
      this.apiType = 'languagemodel';
      return { api: 'languagemodel', session };
    } catch (error) {
      console.error('❌ Failed to create summarizer:', error);
      throw error;
    }
  },
  async summarize(content, title = '', tabId = null) {
    try {
      console.log(`📄 Summarizing content for tab ${tabId}...`);
      if (tabId && this.summaryCache.has(tabId)) {
        const cached = this.summaryCache.get(tabId);
        if (Date.now() - cached.timestamp < 3600000) {
          console.log(`💾 Using cached summary for tab ${tabId}`);
          return cached.summary;
        }
      }
      if (!content || typeof content !== 'string') {
        console.warn('❌ Invalid content for summarization');
        throw new Error('Invalid content for summarization');
      }
      const trimmedContent = content.substring(0, 400).trim();
      console.log(`📝 Content length: ${trimmedContent.length} chars`);
      if (trimmedContent.length < 50) {
        console.log('⚠️ Content too short to summarize, using title');
        return title || trimmedContent;
      }
      const { api, session } = await this.createSummarizer();
      console.log(`⏳ Generating summary with ${api} API...`);
      let summary;
      if (api === 'summarizer') {
        summary = await session.summarize(trimmedContent, {
          context: title ? `Title: ${title}` : undefined
        });
      } else {
        const prompt = `Summarize this web page in 1-2 short sentences. Be concise and informative.
Title: ${title}
Content: ${trimmedContent}
Summary:`;
        summary = await session.prompt(prompt);
      }
      console.log(`✅ Summary generated: "${summary.substring(0, 50)}..."`);
      session.destroy();
      const finalSummary = summary && summary.trim().length > 0
        ? summary.trim()
        : (title || trimmedContent.substring(0, 100));
      if (tabId) {
        this.summaryCache.set(tabId, {
          summary: finalSummary,
          timestamp: Date.now()
        });
        console.log(`💾 Cached summary for tab ${tabId}`);
      }
      return finalSummary;
    } catch (error) {
      console.error('❌ Summarization failed:', error);
      console.error('Error details:', {
        name: error.name,
        message: error.message,
        content: content?.substring(0, 100)
      });
      return title || content.substring(0, 100) + '...';
    }
  },
  async *summarizeStreaming(content, title = '', tabId = null) {
    try {
      console.log(`📺 Starting streaming summarization for tab ${tabId}...`);
      if (!content || typeof content !== 'string') {
        throw new Error('Invalid content for summarization');
      }
      const trimmedContent = content.substring(0, 400).trim();
      if (trimmedContent.length < 50) {
        yield title || trimmedContent;
        return;
      }
      const { api, session } = await this.createSummarizer();
      console.log(`🌊 Streaming with ${api} API...`);
      if (api === 'summarizer') {
        const stream = session.summarizeStreaming(trimmedContent, {
          context: title ? `Title: ${title}` : undefined
        });
        for await (const chunk of stream) {
          yield chunk;
        }
      } else {
        const prompt = `Summarize this web page in 1-2 short sentences. Be concise and informative.
Title: ${title}
Content: ${trimmedContent}
Summary:`;
        const stream = session.promptStreaming(prompt);
        for await (const chunk of stream) {
          yield chunk;
        }
      }
      session.destroy();
      console.log('✅ Streaming completed');
    } catch (error) {
      console.error('❌ Streaming failed:', error);
      yield title || content.substring(0, 100) + '...';
    }
  },
  getCached(tabId) {
    if (this.summaryCache.has(tabId)) {
      const cached = this.summaryCache.get(tabId);
      if (Date.now() - cached.timestamp < 3600000) {
        return cached.summary;
      }
    }
    return null;
  },
  clearCache(tabId) {
    this.summaryCache.delete(tabId);
  },
  clearAllCache() {
    this.summaryCache.clear();
  }
};
const AutoCleanupEngine = {
  defaultSettings: {
    enabled: false,
    autoCloseHours: 24,
    autoSuspendMinutes: 30,
    scheduledCleanup: { enabled: false, schedule: 'daily', time: '17:00' },
    tabTypeRules: {
      searchResult: { enabled: true, action: 'close', afterMinutes: 60 },
      translator: { enabled: true, action: 'close', afterMinutes: 30 },
      socialMedia: { enabled: true, action: 'suspend', afterMinutes: 15 },
      videoEntertainment: { enabled: true, action: 'suspend', afterMinutes: 60 }
    },
    categoryRules: {
      'Work': 'never', 'Study': 'never', 'Entertainment': 'close_2h',
      'Shopping': 'close_6h', 'Social': 'suspend_30m', 'News': 'close_4h',
      'Research': 'never', 'Personal': 'never', 'Other': 'close_24h'
    },
    showNotifications: true,
    exemptPinned: true,
    exemptAudible: true
  },
  settings: null,
  pendingCleanup: { toClose: [], toSuspend: [] },
  async initialize(savedSettings = {}) {
    this.settings = { ...this.defaultSettings, ...savedSettings };
    if (!this.settings.enabled) {
      console.log('❌ Auto cleanup is disabled');
      return;
    }
    chrome.alarms.create('autoCleanupCheck', { periodInMinutes: 5 });
    if (this.settings.scheduledCleanup?.enabled) {
      this.setupScheduledCleanup();
    }
    console.log('✅ Auto Cleanup Engine initialized');
  },
  async updateSettings(newSettings) {
    this.settings = { ...this.defaultSettings, ...newSettings };
    chrome.alarms.clear('autoCleanupCheck');
    chrome.alarms.clear('scheduledCleanup');
    if (this.settings.enabled) {
      await this.initialize(newSettings);
    }
  },
  setupScheduledCleanup() {
    const { time } = this.settings.scheduledCleanup;
    const [hours, minutes] = time.split(':').map(Number);
    const scheduledTime = new Date();
    scheduledTime.setHours(hours, minutes, 0, 0);
    if (scheduledTime <= new Date()) {
      scheduledTime.setDate(scheduledTime.getDate() + 1);
    }
    chrome.alarms.create('scheduledCleanup', {
      when: scheduledTime.getTime(),
      periodInMinutes: 1440
    });
  },
  async checkTabs() {
    if (!this.settings?.enabled) return { toClose: [], toSuspend: [] };
    try {
      const tabs = await chrome.tabs.query({});
      const candidates = { toClose: [], toSuspend: [] };
      for (const tab of tabs) {
        if (tab.url.startsWith('chrome://') || tab.url.startsWith('chrome-extension://')) continue;
        if (this.settings.exemptPinned && tab.pinned) continue;
        if (this.settings.exemptAudible && tab.audible) continue;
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
              inactiveMinutes
            });
          }
        }
      }
      this.pendingCleanup = candidates;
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
      if (!tabTracker) return null;
      const data = tabTracker.getTabData(tabId);
      if (data) {
        const now = Date.now();
        return {
          ageMinutes: Math.floor((now - data.createdTime) / (1000 * 60)),
          inactiveMinutes: Math.floor((now - data.lastActiveTime) / (1000 * 60)),
          viewCount: data.viewCount
        };
      }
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
      buttons: [{ title: 'Review' }, { title: 'Dismiss' }],
      requireInteraction: true,
      priority: 1
    });
  },
  clearPending() {
    this.pendingCleanup = { toClose: [], toSuspend: [] };
  }
};
const AICache = {
  memoryCache: {},
  TTL: 24 * 60 * 60 * 1000,
  MAX_ENTRIES: 1000,
  STORAGE_KEY: 'aiCategoryCache',
  isWarmed: false,
  makeKey(url, title) {
    const normalizedURL = normalizeURL(url);
    const titlePreview = (title || '').substring(0, 50).trim();
    return `${normalizedURL}:${titlePreview}`;
  },
  async get(url, title) {
    const key = this.makeKey(url, title);
    const memoryCached = this.memoryCache[key];
    if (memoryCached && (Date.now() - memoryCached.timestamp < this.TTL)) {
      return memoryCached.result;
    }
    try {
      const data = await chrome.storage.local.get([this.STORAGE_KEY]);
      const storageCache = data[this.STORAGE_KEY] || {};
      const storageCached = storageCache[key];
      if (storageCached && (Date.now() - storageCached.timestamp < this.TTL)) {
        this.memoryCache[key] = storageCached;
        return storageCached.result;
      }
      if (storageCached) {
        delete storageCache[key];
        await chrome.storage.local.set({ [this.STORAGE_KEY]: storageCache });
      }
    } catch (error) {
      console.warn('Cache storage read error:', error);
    }
    return null;
  },
  async set(url, title, result) {
    const key = this.makeKey(url, title);
    const entry = {
      result: {
        category: result.category,
        action: result.action
      },
      timestamp: Date.now()
    };
    this.memoryCache[key] = entry;
    try {
      const data = await chrome.storage.local.get([this.STORAGE_KEY]);
      const storageCache = data[this.STORAGE_KEY] || {};
      storageCache[key] = entry;
      const cacheSize = Object.keys(storageCache).length;
      if (cacheSize > this.MAX_ENTRIES) {
        const entries = Object.entries(storageCache);
        entries.sort((a, b) => a[1].timestamp - b[1].timestamp);
        const toRemove = Math.floor(this.MAX_ENTRIES * 0.2);
        for (let i = 0; i < toRemove; i++) {
          delete storageCache[entries[i][0]];
          delete this.memoryCache[entries[i][0]];
        }
        console.log(`🗑️ LRU evicted ${toRemove} old cache entries`);
      }
      await chrome.storage.local.set({ [this.STORAGE_KEY]: storageCache });
    } catch (error) {
      console.warn('Cache storage write error:', error);
    }
  },
  async warm() {
    if (this.isWarmed) return;
    try {
      const data = await chrome.storage.local.get([this.STORAGE_KEY]);
      const storageCache = data[this.STORAGE_KEY] || {};
      const now = Date.now();
      let loadedCount = 0;
      Object.entries(storageCache).forEach(([key, entry]) => {
        if (now - entry.timestamp < this.TTL) {
          this.memoryCache[key] = entry;
          loadedCount++;
        }
      });
      this.isWarmed = true;
      console.log(`🔥 Cache warmed: ${loadedCount} entries loaded into memory`);
    } catch (error) {
      console.warn('Cache warming error:', error);
    }
  },
  async clear() {
    this.memoryCache = {};
    try {
      await chrome.storage.local.remove([this.STORAGE_KEY]);
    } catch (error) {
      console.warn('Cache clear error:', error);
    }
  },
  async cleanup() {
    const now = Date.now();
    Object.keys(this.memoryCache).forEach(key => {
      if (now - this.memoryCache[key].timestamp > this.TTL) {
        delete this.memoryCache[key];
      }
    });
    try {
      const data = await chrome.storage.local.get([this.STORAGE_KEY]);
      const storageCache = data[this.STORAGE_KEY] || {};
      let cleanedCount = 0;
      Object.keys(storageCache).forEach(key => {
        if (now - storageCache[key].timestamp > this.TTL) {
          delete storageCache[key];
          cleanedCount++;
        }
      });
      if (cleanedCount > 0) {
        await chrome.storage.local.set({ [this.STORAGE_KEY]: storageCache });
        console.log(`🧹 Cleaned ${cleanedCount} expired cache entries`);
      }
    } catch (error) {
      console.warn('Cache cleanup error:', error);
    }
  }
};
AICache.warm();
setInterval(() => AICache.cleanup(), 60 * 60 * 1000);
class TabTracker {
  constructor() {
    this.STORAGE_KEY = 'tabUsageData';
    this.tabData = {};
    this.saveTimeout = null;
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
    if (this.saveTimeout) {
      clearTimeout(this.saveTimeout);
    }
    this.saveTimeout = setTimeout(async () => {
      try {
        await chrome.storage.local.set({
          [this.STORAGE_KEY]: this.tabData
        });
      } catch (e) {
        console.error('Error saving tab tracking data:', e);
      }
    }, 500);
  }
  async saveNow() {
    if (this.saveTimeout) {
      clearTimeout(this.saveTimeout);
      this.saveTimeout = null;
    }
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
class BackgroundCategorizer {
  constructor() {
    this.queue = [];
    this.processing = false;
    this.batchTimer = null;
    this.settings = {
      enabled: true,
      batchDelay: 2000,
      maxBatchSize: 10,
      minBatchSize: 3,
      showNotifications: true,
      skipChromePages: true,
      skipIncognito: true,
      categorizeOnCreate: true,
      categorizeOnUpdate: true,
      minTabsForNotification: 3
    };
  }
  async init() {
    const data = await chrome.storage.local.get(['backgroundCategorizationSettings']);
    if (data.backgroundCategorizationSettings) {
      this.settings = { ...this.settings, ...data.backgroundCategorizationSettings };
    }
    console.log('🔄 BackgroundCategorizer initialized with settings:', this.settings);
  }
  shouldSkipTab(tab) {
    if (!this.settings.enabled) return true;
    if (tab.url.startsWith('chrome://') ||
        tab.url.startsWith('chrome-extension://') ||
        tab.url.startsWith('about:') ||
        tab.url === 'chrome://newtab/' ||
        tab.title === 'New Tab') {
      return true;
    }
    if (this.settings.skipIncognito && tab.incognito) {
      return true;
    }
    if (this.queue.find(t => t.id === tab.id)) {
      return true;
    }
    return false;
  }
  async addToQueue(tab) {
    if (this.shouldSkipTab(tab)) return;
    const cached = await AICache.get(tab.url, tab.title || 'Untitled');
    if (cached) {
      console.log(`⚡ Tab already categorized: ${tab.title.substring(0, 40)}...`);
      return;
    }
    this.queue.push({
      tabId: tab.id,
      url: tab.url,
      title: tab.title || 'Untitled',
      addedTime: Date.now()
    });
    console.log(`📝 Added to queue: ${tab.title.substring(0, 40)}... (Queue size: ${this.queue.length})`);
    this.scheduleBatchProcessing();
  }
  removeFromQueue(tabId) {
    const before = this.queue.length;
    this.queue = this.queue.filter(t => t.tabId !== tabId);
    if (this.queue.length < before) {
      console.log(`🗑️ Removed tab ${tabId} from queue`);
    }
  }
  scheduleBatchProcessing() {
    clearTimeout(this.batchTimer);
    this.batchTimer = setTimeout(() => {
      if (this.queue.length >= this.settings.minBatchSize) {
        this.processBatch();
      } else if (this.queue.length > 0) {
        console.log(`⏰ Processing small batch of ${this.queue.length} tabs (below minimum)`);
        this.processBatch();
      }
    }, this.settings.batchDelay);
  }
  async processBatch() {
    if (this.processing || this.queue.length === 0) return;
    this.processing = true;
    const batch = this.queue.splice(0, this.settings.maxBatchSize);
    console.log(`\n🔄 Background processing ${batch.length} tabs...`);
    try {
      const tabPromises = batch.map(item =>
        chrome.tabs.get(item.tabId).catch(() => null)
      );
      const tabs = (await Promise.all(tabPromises)).filter(t => t !== null);
      if (tabs.length === 0) {
        console.log('⚠️ No valid tabs to process');
        return;
      }
      const tabsWithContent = await this.extractContent(tabs);
      const categorized = await this.categorizeWithAI(tabsWithContent);
      await this.storeBackgroundResults(categorized);
      if (this.settings.showNotifications && categorized.length >= this.settings.minTabsForNotification) {
        await this.showNotification(categorized);
      }
      console.log(`✅ Background categorized ${categorized.length} tabs`);
    } catch (error) {
      console.error('❌ Background processing error:', error);
    } finally {
      this.processing = false;
      if (this.queue.length >= this.settings.minBatchSize) {
        setTimeout(() => this.processBatch(), 1000);
      }
    }
  }
  async extractContent(tabs) {
    const contentPromises = tabs.map(async (tab) => {
      try {
        const tabInfo = {
          id: tab.id,
          title: tab.title || 'Untitled',
          url: tab.url,
          favIconUrl: tab.favIconUrl,
          active: tab.active,
          pinned: tab.pinned
        };
        if (tab.url && !tab.url.startsWith('chrome://') && !tab.url.startsWith('chrome-extension://')) {
          try {
            const results = await chrome.scripting.executeScript({
              target: { tabId: tab.id },
              func: extractPageContent
            });
            if (results && results[0]) {
              tabInfo.content = results[0].result;
            } else {
              tabInfo.content = tab.title;
            }
          } catch (e) {
            tabInfo.content = tab.title;
          }
        } else {
          tabInfo.content = tab.title;
        }
        return tabInfo;
      } catch (error) {
        return {
          id: tab.id,
          title: tab.title || 'Untitled',
          url: tab.url,
          favIconUrl: tab.favIconUrl,
          active: tab.active,
          pinned: tab.pinned,
          content: tab.title || 'Untitled'
        };
      }
    });
    return await Promise.all(contentPromises);
  }
  async categorizeWithAI(tabs) {
    const grouped = await analyzeTabsWithAI(tabs);
    const flatResults = [];
    for (const [category, tabList] of Object.entries(grouped)) {
      tabList.forEach(tab => flatResults.push({
        ...tab,
        timestamp: Date.now(),
        source: 'background'
      }));
    }
    return flatResults;
  }
  async storeBackgroundResults(categorizedTabs) {
    const data = await chrome.storage.local.get(['backgroundCategories']);
    const existing = data.backgroundCategories || {};
    categorizedTabs.forEach(tab => {
      const category = tab.category || 'Other';
      if (!existing[category]) existing[category] = [];
      const index = existing[category].findIndex(t => t.id === tab.id);
      if (index >= 0) {
        existing[category][index] = tab;
      } else {
        existing[category].push(tab);
      }
    });
    await chrome.storage.local.set({ backgroundCategories: existing });
    console.log('💾 Stored background categorization results');
  }
  async showNotification(categorizedTabs) {
    const count = categorizedTabs.length;
    const breakdown = {};
    categorizedTabs.forEach(tab => {
      const cat = tab.category || 'Other';
      breakdown[cat] = (breakdown[cat] || 0) + 1;
    });
    const topCategories = Object.entries(breakdown)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 3)
      .map(([cat, num]) => `${num} ${cat}`)
      .join(', ');
    const notificationId = `categorized_${Date.now()}`;
    await chrome.notifications.create(notificationId, {
      type: 'basic',
      iconUrl: 'icons/icon128.png',
      title: 'TabWhisperer',
      message: `Categorized ${count} new tab${count !== 1 ? 's' : ''}`,
      contextMessage: topCategories,
      priority: 0,
      requireInteraction: false,
      silent: true
    });
    setTimeout(() => {
      chrome.notifications.clear(notificationId);
    }, 5000);
  }
  async updateSettings(newSettings) {
    this.settings = { ...this.settings, ...newSettings };
    await chrome.storage.local.set({ backgroundCategorizationSettings: this.settings });
    console.log('⚙️ Background categorizer settings updated');
  }
}
class CleanupEngine {
  constructor(tabTracker) {
    this.tabTracker = tabTracker;
  }
  async detectUnnecessaryTabs(tabs, settings = {}) {
    const defaultSettings = {
      timeThreshold: 2,
      visitThreshold: 1,
      enableAI: true,
      enableTypeDetection: true,
      exemptCategories: ['Work', 'Study'],
      exemptDomains: []
    };
    const config = { ...defaultSettings, ...settings };
    const results = {
      unused: [],
      temporary: [],
      neverViewed: [],
      exempt: []
    };
    for (const tab of tabs) {
      if (config.exemptCategories.includes(tab.category)) {
        results.exempt.push(tab);
        continue;
      }
      if (this.isExemptDomain(tab.url, config.exemptDomains)) {
        results.exempt.push(tab);
        continue;
      }
      const trackingData = this.tabTracker.getTabData(tab.id);
      const detections = {
        timeInactive: this.detectByTime(tab, trackingData, config.timeThreshold),
        neverViewed: this.detectByVisits(tab, trackingData, config.visitThreshold),
        temporaryType: config.enableTypeDetection ? this.detectByType(tab) : null,
        aiAnalysis: config.enableAI ? await this.detectByAI(tab) : null
      };
      if (detections.neverViewed) {
        results.neverViewed.push({
          ...tab,
          reason: 'Never viewed',
          trackingData,
          detections
        });
      } else if (detections.temporaryType) {
        results.temporary.push({
          ...tab,
          reason: detections.temporaryType,
          trackingData,
          detections
        });
      } else if (detections.timeInactive) {
        results.unused.push({
          ...tab,
          reason: `Inactive for ${detections.timeInactive}`,
          trackingData,
          detections
        });
      }
    }
    return results;
  }
  detectByTime(tab, trackingData, thresholdHours) {
    if (!trackingData) return null;
    const inactiveMs = this.tabTracker.getInactiveTime(tab.id);
    if (inactiveMs === null) return null;
    const inactiveHours = inactiveMs / (1000 * 60 * 60);
    if (inactiveHours >= thresholdHours) {
      return this.tabTracker.getFormattedInactiveTime(tab.id);
    }
    return null;
  }
  detectByVisits(tab, trackingData, thresholdVisits) {
    if (!trackingData) return false;
    const ageMinutes = (Date.now() - trackingData.createdTime) / (1000 * 60);
    return (
      trackingData.viewCount <= thresholdVisits &&
      ageMinutes >= 5
    );
  }
  detectByType(tab) {
    const url = tab.url.toLowerCase();
    const title = (tab.title || '').toLowerCase();
    if (this.isSearchPage(url, title)) {
      return 'Search results page';
    }
    if (this.isErrorPage(url, title)) {
      return 'Error page';
    }
    if (this.isBlankPage(url, title)) {
      return 'Blank page';
    }
    if (this.isRedirectPage(url, title)) {
      return 'Redirect page';
    }
    if (this.isAboutPage(url, title)) {
      return 'About/Help page';
    }
    if (this.isPromotionalPage(url, title)) {
      return 'Promotional content';
    }
    return null;
  }
  async detectByAI(tab) {
    try {
      const LM = self.LanguageModel || globalThis.LanguageModel;
      if (!LM) {
        return null;
      }
      const session = await LM.create();
      const prompt = `Analyze this webpage and determine if it's likely temporary or unnecessary content that users might want to clean up.
Title: ${tab.title}
URL: ${tab.url}
Summary: ${tab.summary || 'N/A'}
Answer with ONLY one word: "temporary", "important", or "neutral"
temporary = search results, ads, promotional content, error pages, one-time use
important = work documents, saved articles, reference material, active projects
neutral = regular web content
Answer:`;
      const response = await session.prompt(prompt);
      const result = response.toLowerCase().trim();
      session.destroy();
      if (result.includes('temporary')) {
        return 'AI detected temporary content';
      }
      return null;
    } catch (error) {
      console.error('AI detection error:', error);
      return null;
    }
  }
  // Helper: Check if URL is a search page
  isSearchPage(url, title) {
    const searchIndicators = [
      'google.com/search',
      'bing.com/search',
      'duckduckgo.com/?q=',
      'yahoo.com/search',
      'search?q=',
      'search?query='
    ];
    return searchIndicators.some(indicator => url.includes(indicator)) ||
           title.includes('search results');
  }
  // Helper: Check if it's an error page
  isErrorPage(url, title) {
    const errorIndicators = [
      '404',
      '500',
      '503',
      'not found',
      'page not found',
      'error',
      'access denied',
      'forbidden'
    ];
    return errorIndicators.some(indicator =>
      title.includes(indicator) || url.includes(indicator)
    );
  }
  isBlankPage(url, title) {
    return (
      url === 'about:blank' ||
      url === 'chrome://newtab/' ||
      title === '' ||
      title === 'Untitled' ||
      title === 'New Tab'
    );
  }
  isRedirectPage(url, title) {
    const redirectIndicators = [
      'redirect',
      'redirecting',
      'please wait',
      'loading...',
      'forwarding'
    ];
    return redirectIndicators.some(indicator => title.includes(indicator));
  }
  isAboutPage(url, title) {
    const aboutIndicators = [
      '/about',
      '/help',
      '/faq',
      '/contact',
      '/privacy-policy',
      '/terms',
      'about us',
      'contact us'
    ];
    return aboutIndicators.some(indicator => url.includes(indicator));
  }
  isPromotionalPage(url, title) {
    const promoIndicators = [
      'landing',
      'signup',
      'sign-up',
      'subscribe',
      'newsletter',
      'promo',
      'offer',
      'deal',
      'discount'
    ];
    return promoIndicators.some(indicator =>
      url.includes(indicator) || title.includes(indicator)
    );
  }
  isExemptDomain(url, exemptDomains) {
    try {
      const hostname = new URL(url).hostname;
      return exemptDomains.some(domain => hostname.includes(domain));
    } catch (e) {
      return false;
    }
  }
  generateSummary(results) {
    const total = results.unused.length + results.temporary.length + results.neverViewed.length;
    return {
      total,
      breakdown: {
        unused: results.unused.length,
        temporary: results.temporary.length,
        neverViewed: results.neverViewed.length,
        exempt: results.exempt.length
      },
      estimatedMemorySavings: this.estimateMemorySavings(total),
      recommendations: this.generateRecommendations(results)
    };
  }
  estimateMemorySavings(tabCount) {
    const avgMemoryPerTab = 75;
    const totalMB = tabCount * avgMemoryPerTab;
    if (totalMB >= 1000) {
      return `~${(totalMB / 1000).toFixed(1)} GB`;
    }
    return `~${totalMB} MB`;
  }
  generateRecommendations(results) {
    const recommendations = [];
    if (results.temporary.length > 0) {
      recommendations.push({
        action: 'close',
        tabs: results.temporary,
        priority: 'high',
        reason: 'Temporary content (search results, errors, ads)'
      });
    }
    if (results.neverViewed.length > 0) {
      recommendations.push({
        action: 'close',
        tabs: results.neverViewed,
        priority: 'medium',
        reason: 'Never viewed since opening'
      });
    }
    if (results.unused.length > 0) {
      recommendations.push({
        action: 'suspend',
        tabs: results.unused,
        priority: 'low',
        reason: 'Inactive for extended period'
      });
    }
    return recommendations;
  }
}
let storage, aiProcessor, tabProcessor;
let tabTracker, cleanupEngine, backgroundCategorizer, autoCleanupEngine;
async function initializeTracking() {
  try {
    console.log('Initializing tab tracking, cleanup engine, background categorizer, and auto cleanup...');
    tabTracker = new TabTracker();
    await tabTracker.init();
    cleanupEngine = new CleanupEngine(tabTracker);
    backgroundCategorizer = new BackgroundCategorizer();
    await backgroundCategorizer.init();
    const autoCleanupSettings = await chrome.storage.local.get(['autoCleanupSettings']);
    autoCleanupEngine = AutoCleanupEngine;
    await autoCleanupEngine.initialize(autoCleanupSettings.autoCleanupSettings || {});
    setupTabListeners();
    console.log('✓ Tab tracking, cleanup engine, background categorizer, and auto cleanup initialized successfully');
  } catch (error) {
    console.error('Error initializing tracking:', error);
  }
}
function setupTabListeners() {
  chrome.tabs.onCreated.addListener(async (tab) => {
    if (tabTracker) {
      await tabTracker.trackTabCreated(tab.id, tab.url || '', tab.title || '');
    }
    if (backgroundCategorizer && backgroundCategorizer.settings.categorizeOnCreate) {
      await backgroundCategorizer.addToQueue(tab);
    }
  });
  chrome.tabs.onActivated.addListener((activeInfo) => {
    if (tabTracker) {
      tabTracker.trackTabActivated(activeInfo.tabId);
    }
  });
  chrome.tabs.onUpdated.addListener(async (tabId, changeInfo, tab) => {
    if (changeInfo.status !== 'complete') return;
    if (tabTracker) {
      await tabTracker.trackTabUpdated(tabId, tab.url, tab.title);
    }
    if (backgroundCategorizer && backgroundCategorizer.settings.categorizeOnUpdate && changeInfo.url) {
      backgroundCategorizer.removeFromQueue(tabId);
      await backgroundCategorizer.addToQueue(tab);
    }
  });
  chrome.tabs.onRemoved.addListener((tabId) => {
    if (tabTracker) {
      tabTracker.trackTabRemoved(tabId);
    }
    if (backgroundCategorizer) {
      backgroundCategorizer.removeFromQueue(tabId);
    }
  });
}
chrome.notifications.onClicked.addListener((notificationId) => {
  if (notificationId.startsWith('categorized_')) {
    chrome.action.openPopup().catch(() => {
      console.log('Notification clicked - popup would open here');
    });
  }
});
chrome.runtime.onInstalled.addListener(() => {
  console.log('TabWhisperer installed');
  chrome.storage.local.set({
    autoSummarize: false,
    autoCloseDuplicates: false,
    lastAnalysis: null,
    cleanupSettings: {
      timeThreshold: 2,
      visitThreshold: 1,
      enableAI: true,
      enableTypeDetection: true,
      exemptCategories: ['Work', 'Study'],
      exemptDomains: []
    },
    backgroundCategorizationSettings: {
      enabled: true,
      batchDelay: 2000,
      maxBatchSize: 10,
      minBatchSize: 3,
      showNotifications: true,
      skipChromePages: true,
      skipIncognito: true,
      categorizeOnCreate: true,
      categorizeOnUpdate: true,
      minTabsForNotification: 3
    },
    autoCleanupSettings: {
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
      showNotifications: true,
      exemptPinned: true,
      exemptAudible: true
    },
    aiBehaviorSettings: {
      aggressiveness: 2,
      confidenceThreshold: 0.6,
      categoryPreferences: {
        Work: 'keep',
        Study: 'keep',
        Entertainment: 'ai',
        Social: 'ai',
        Shopping: 'ai',
        News: 'ai',
        Research: 'keep',
        Personal: 'keep',
        Other: 'ai'
      }
    },
    backgroundCategories: {}
  });
  initializeTracking();
  checkAIAvailability();
  createContextMenus();
});
chrome.runtime.onStartup.addListener(() => {
  initializeTracking();
});
chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
  if (request.action === 'whisperTabs') {
    handleWhisperTabs().then(sendResponse);
    return true;
  } else if (request.action === 'closeTabs') {
    handleCloseTabs(request.tabIds).then(sendResponse);
    return true;
  } else if (request.action === 'smartClean') {
    handleSmartClean(request.analysisData).then(sendResponse);
    return true;
  } else if (request.action === 'suspendTabs') {
    handleSuspendTabs(request.tabIds).then(sendResponse);
    return true;
  } else if (request.action === 'getTrackingData') {
    handleGetTrackingData(request.tabId).then(sendResponse);
    return true;
  } else if (request.action === 'groupTabs') {
    handleGroupTabs().then(sendResponse);
    return true;
  } else if (request.action === 'ungroupTabs') {
    handleUngroupTabs().then(sendResponse);
    return true;
  } else if (request.action === 'extractContent') {
    sendResponse({ success: true });
  } else if (request.action === 'updateBackgroundSettings') {
    if (backgroundCategorizer && request.settings) {
      backgroundCategorizer.updateSettings(request.settings).then(() => {
        sendResponse({ success: true });
      }).catch((error) => {
        console.error('Error updating background settings:', error);
        sendResponse({ success: false, error: error.message });
      });
      return true;
    } else {
      sendResponse({ success: false, error: 'Background categorizer not available' });
    }
  } else if (request.action === 'summarizeTab') {
    handleSummarizeTab(request.tabId, request.content, request.title).then(sendResponse);
    return true;
  } else if (request.action === 'summarizeTabStreaming') {
    sendResponse({ success: false, error: 'Use Port for streaming' });
    return false;
  } else if (request.action === 'checkSummarizationAvailable') {
    SummarizationManager.isAvailable().then(available => {
      sendResponse({ available });
    });
    return true;
  } else if (request.action === 'updateAutoCleanupSettings') {
    if (autoCleanupEngine && request.settings) {
      autoCleanupEngine.updateSettings(request.settings).then(() => {
        sendResponse({ success: true });
      }).catch((error) => {
        console.error('Error updating auto cleanup settings:', error);
        sendResponse({ success: false, error: error.message });
      });
      return true;
    } else {
      sendResponse({ success: false, error: 'Auto cleanup engine not available' });
    }
  } else if (request.action === 'updateAIBehaviorSettings') {
    if (request.settings) {
      chrome.storage.local.set({ aiBehaviorSettings: request.settings }).then(() => {
        console.log('✨ AI behavior settings updated:', request.settings);
        sendResponse({ success: true });
      }).catch((error) => {
        console.error('Error updating AI behavior settings:', error);
        sendResponse({ success: false, error: error.message });
      });
      return true;
    } else {
      sendResponse({ success: false, error: 'No AI behavior settings provided' });
    }
  } else if (request.action === 'getAutoCleanupCandidates') {
    if (autoCleanupEngine) {
      sendResponse({
        success: true,
        candidates: autoCleanupEngine.pendingCleanup
      });
    } else {
      sendResponse({ success: false, error: 'Auto cleanup engine not available' });
    }
  } else if (request.action === 'runAutoCleanupCheck') {
    if (autoCleanupEngine) {
      autoCleanupEngine.checkTabs().then(candidates => {
        sendResponse({ success: true, candidates });
      }).catch(error => {
        sendResponse({ success: false, error: error.message });
      });
      return true;
    } else {
      sendResponse({ success: false, error: 'Auto cleanup engine not available' });
    }
  } else if (request.action === 'generateResearchReport') {
    handleGenerateResearchReport(request.tabs).then(sendResponse);
    return true;
  } else if (request.action === 'askAboutTabs') {
    handleAskAboutTabs(request.question, request.tabs).then(sendResponse);
    return true;
  } else if (request.action === 'destroyChatSession') {
    SessionPool.destroyAll();
    IntentCache.clear();
    sendResponse({ success: true });
    return false;
  } else if (request.action === 'clearCache') {
    SessionPool.destroyAll();
    IntentCache.clear();
    console.log('✨ All caches cleared manually');
    sendResponse({ success: true, message: 'Caches cleared' });
    return false;
  } else if (request.action === 'closeCategoryTabs') {
    handleCloseCategoryTabs(request.category, request.tabIds).then(sendResponse);
    return true;
  }
});
async function handleCloseCategoryTabs(category, tabIds) {
  try {
    console.log(`🗑️ Closing ${tabIds.length} tabs in category: ${category}`);
    if (!tabIds || !Array.isArray(tabIds) || tabIds.length === 0) {
      return { success: false, error: 'No valid tab IDs provided' };
    }
    const CHUNK_SIZE = 10;
    const chunks = [];
    for (let i = 0; i < tabIds.length; i += CHUNK_SIZE) {
      chunks.push(tabIds.slice(i, i + CHUNK_SIZE));
    }
    let closedCount = 0;
    const errors = [];
    for (const chunk of chunks) {
      try {
        await chrome.tabs.remove(chunk);
        closedCount += chunk.length;
      } catch (error) {
        console.error(`Error closing chunk of tabs:`, error);
        errors.push(error.message);
      }
    }
    try {
      const data = await chrome.storage.local.get(['lastAnalysis', 'backgroundCategories']);
      if (data.lastAnalysis && data.lastAnalysis.tabs) {
        delete data.lastAnalysis.tabs[category];
        await chrome.storage.local.set({ lastAnalysis: data.lastAnalysis });
      }
      if (data.backgroundCategories) {
        delete data.backgroundCategories[category];
        await chrome.storage.local.set({ backgroundCategories: data.backgroundCategories });
      }
    } catch (error) {
      console.error('Error updating stored analysis:', error);
    }
    if (closedCount === tabIds.length) {
      console.log(`✅ Successfully closed all ${closedCount} tabs in ${category}`);
      return { success: true, closedCount };
    } else if (closedCount > 0) {
      console.warn(`⚠️ Partially closed ${closedCount}/${tabIds.length} tabs`);
      return { success: true, closedCount, partial: true, errors };
    } else {
      return { success: false, error: 'Failed to close any tabs', errors };
    }
  } catch (error) {
    console.error('Error in handleCloseCategoryTabs:', error);
    return { success: false, error: error.message };
  }
}
function reportProgress(stage, current, total, message) {
  try {
    chrome.runtime.sendMessage({
      type: 'progress',
      stage: stage,
      current: current,
      total: total,
      message: message,
      percentage: total > 0 ? Math.round((current / total) * 100) : 0
    }).catch(() => {
    });
  } catch (e) {
  }
}
function executeScriptWithTimeout(scriptConfig, timeoutMs = 5000) {
  return Promise.race([
    chrome.scripting.executeScript(scriptConfig),
    new Promise((_, reject) =>
      setTimeout(() => reject(new Error('Script execution timeout')), timeoutMs)
    )
  ]);
}
async function handleWhisperTabs() {
  try {
    console.log('Starting tab analysis...');
    const tabs = await chrome.tabs.query({});
    console.log(`Found ${tabs.length} tabs`);
    reportProgress('init', 0, tabs.length, 'Initializing analysis...');
    console.log('🔍 Checking cache for previously analyzed tabs...');
    const cacheCheckStartTime = Date.now();
    const cachePromises = tabs.map(async (tab) => {
      const cached = await AICache.get(tab.url, tab.title || 'Untitled');
      return {
        tab,
        cached,
        needsExtraction: !cached
      };
    });
    const cacheResults = await Promise.all(cachePromises);
    const cachedTabs = cacheResults.filter(r => r.cached);
    const needsExtractionTabs = cacheResults.filter(r => r.needsExtraction);
    console.log(`💾 ${cachedTabs.length} tabs from cache, ${needsExtractionTabs.length} need extraction`);
    console.log(`✅ Cache check completed in ${Date.now() - cacheCheckStartTime}ms`);
    const cachedTabData = cachedTabs.map(({ tab, cached }) => ({
      id: tab.id,
      title: tab.title || 'Untitled',
      url: tab.url,
      favIconUrl: tab.favIconUrl,
      active: tab.active,
      pinned: tab.pinned,
      content: tab.title,
      summary: tab.title,
      category: cached.category,
      action: cached.action,
      fromCache: true
    }));
    console.log(`⚡ Extracting content from ${needsExtractionTabs.length} uncached tabs...`);
    const extractionStartTime = Date.now();
    const contentPromises = needsExtractionTabs.map(async ({ tab }, index) => {
      try {
        const tabInfo = {
          id: tab.id,
          title: tab.title || 'Untitled',
          url: tab.url,
          favIconUrl: tab.favIconUrl,
          active: tab.active,
          pinned: tab.pinned
        };
        const isProtectedPage = !tab.url ||
                                tab.url.startsWith('chrome://') ||
                                tab.url.startsWith('chrome-extension://') ||
                                tab.url.startsWith('edge://') ||
                                tab.url.startsWith('about:') ||
                                tab.url.startsWith('view-source:') ||
                                tab.url.startsWith('file://') ||
                                tab.url.startsWith('data:');
        const isDiscardedOrLoading = tab.discarded || tab.status === 'loading';
        if (isProtectedPage || isDiscardedOrLoading) {
          tabInfo.content = tab.title;
          if (isDiscardedOrLoading) {
            console.log(`   ⏭️  Skipping tab ${index + 1}/${needsExtractionTabs.length}: ${tab.title.substring(0, 40)} (${tab.discarded ? 'discarded' : 'loading'})`);
          }
          return tabInfo;
        }
        try {
          console.log(`   📄 Extracting ${index + 1}/${needsExtractionTabs.length}: ${tab.title.substring(0, 40)}...`);
          const results = await executeScriptWithTimeout({
            target: { tabId: tab.id },
            func: extractPageContent
          }, 5000);
          if (results && results[0]) {
            tabInfo.content = results[0].result;
            console.log(`   ✓ Done (${results[0].result.length} chars)`);
          } else {
            tabInfo.content = tab.title;
          }
        } catch (e) {
          if (e.message === 'Script execution timeout') {
            console.log(`   ⏱️  Timeout on tab ${index + 1}: ${tab.title.substring(0, 40)}`);
          }
          tabInfo.content = tab.title;
        }
        return tabInfo;
      } catch (error) {
        console.error(`Error processing tab ${tab.id}:`, error);
        return {
          id: tab.id,
          title: tab.title || 'Untitled',
          url: tab.url,
          favIconUrl: tab.favIconUrl,
          active: tab.active,
          pinned: tab.pinned,
          content: tab.title || 'Untitled'
        };
      }
    });
    const uncachedTabData = await Promise.all(contentPromises);
    const extractionDuration = Date.now() - extractionStartTime;
    const fullContentCount = uncachedTabData.filter(tab =>
      tab.content && tab.content !== tab.title && tab.content.length > tab.title.length
    ).length;
    const titleOnlyCount = uncachedTabData.length - fullContentCount;
    console.log(`✅ Content extraction completed in ${extractionDuration}ms`);
    console.log(`   📄 ${fullContentCount} tabs with full content`);
    console.log(`   📌 ${titleOnlyCount} tabs using title only (protected pages or permission restricted)`);
    reportProgress('extraction', tabs.length, tabs.length, 'Content extracted. Starting AI analysis...');
    const tabData = [...cachedTabData, ...uncachedTabData];
    const analysis = await analyzeTabsWithAI(tabData);
    await chrome.storage.local.set({
      lastAnalysis: {
        timestamp: Date.now(),
        tabs: analysis,
        totalTabs: tabs.length
      }
    });
    return {
      success: true,
      analysis: analysis,
      totalTabs: tabs.length
    };
  } catch (error) {
    console.error('Error in handleWhisperTabs:', error);
    return {
      success: false,
      error: error.message
    };
  }
}
function extractPageContent() {
  try {
    const body = document.body;
    if (!body) return '';
    const main = document.querySelector('main, article, .content, #content');
    const targetElement = main || body;
    let text = targetElement.innerText || targetElement.textContent || '';
    text = text.replace(/\s+/g, ' ').trim();
    return text.substring(0, 300);
  } catch (e) {
    return document.title || '';
  }
}
async function analyzeTabsWithAI(tabData) {
  const totalStartTime = Date.now();
  console.log(`\n🚀 Processing ${tabData.length} tabs...`);
  let cleanupSettings = { exemptCategories: [], exemptDomains: [] };
  let aiBehaviorSettings = null;
  try {
    const data = await chrome.storage.local.get(['cleanupSettings', 'aiBehaviorSettings']);
    if (data.cleanupSettings) {
      cleanupSettings = data.cleanupSettings;
    }
    if (data.aiBehaviorSettings) {
      aiBehaviorSettings = data.aiBehaviorSettings;
      console.log('✨ Loaded AI behavior settings:', aiBehaviorSettings);
    }
  } catch (e) {
    console.warn('Could not load settings, using defaults');
  }
  if (aiBehaviorSettings) {
    cleanupSettings.aiBehavior = aiBehaviorSettings;
  }
  const needsAI = [];
  const skipAI = [];
  for (const tab of tabData) {
    if (tab.fromCache) {
      skipAI.push({
        ...tab,
        duplicate: false
      });
      continue;
    }
    const obviousCategory = getObviousCategory(tab.url);
    if (obviousCategory) {
      const result = {
        ...tab,
        category: obviousCategory,
        summary: tab.title,
        action: 'keep',
        duplicate: false
      };
      skipAI.push(result);
      await AICache.set(tab.url, tab.title, result);
      continue;
    }
    needsAI.push(tab);
  }
  console.log(`📊 ${skipAI.length} cached/pattern-matched, ${needsAI.length} need AI`);
  const totalTabs = tabData.length;
  reportProgress('ai', skipAI.length, totalTabs, `Analyzing with AI... (${skipAI.length}/${totalTabs})`);
  let sharedSession = null;
  if (needsAI.length > 0) {
    try {
      const LM = self.LanguageModel || globalThis.LanguageModel;
      if (LM) {
        sharedSession = await LM.create({
          temperature: 0.3,
          topK: 3,
        });
        console.log('🔧 Created shared AI session for batch processing');
      }
    } catch (error) {
      console.warn('⚠️ Could not create shared session, will use individual sessions:', error.message);
    }
  }
  let completedCount = skipAI.length;
  const progressInterval = Math.max(1, Math.floor(totalTabs / 10));
  const processingPromises = needsAI.map(async (tab, index) => {
    try {
      const result = await processTabWithAI(tab, sharedSession, cleanupSettings);
      completedCount++;
      if (completedCount % progressInterval === 0 || completedCount === totalTabs) {
        reportProgress('ai', completedCount, totalTabs, `Analyzing with AI... (${completedCount}/${totalTabs})`);
      }
      return result;
    } catch (error) {
      console.error(`❌ Error processing tab ${index + 1}/${needsAI.length}:`, error.message);
      completedCount++;
      if (completedCount % progressInterval === 0 || completedCount === totalTabs) {
        reportProgress('ai', completedCount, totalTabs, `Analyzing with AI... (${completedCount}/${totalTabs})`);
      }
      return await fallbackProcessing(tab);
    }
  });
  const results = await Promise.allSettled(processingPromises);
  if (sharedSession) {
    try {
      sharedSession.destroy();
      console.log('✅ Destroyed shared AI session');
    } catch (error) {
      console.warn('⚠️ Error destroying session:', error.message);
    }
  }
  const aiProcessedTabs = await Promise.all(results.map(async (result, index) => {
    if (result.status === 'fulfilled') {
      return result.value;
    } else {
      console.error(`❌ Failed tab ${index + 1}:`, result.reason.message);
      return await fallbackProcessing(needsAI[index]);
    }
  }));
  const allProcessedTabs = [...skipAI, ...aiProcessedTabs];
  const totalDuration = Date.now() - totalStartTime;
  const avgDuration = allProcessedTabs.length > 0 ? Math.round(totalDuration / allProcessedTabs.length) : 0;
  console.log(`\n✅ Processed ${allProcessedTabs.length} tabs in ${totalDuration}ms (avg ${avgDuration}ms/tab)`);
  console.log(`   💾 ${skipAI.length} from cache/patterns, 🤖 ${aiProcessedTabs.length} with AI`);
  reportProgress('duplicates', totalTabs, totalTabs, 'Detecting duplicates...');
  const withDuplicates = detectDuplicates(allProcessedTabs);
  const duplicateCount = withDuplicates.filter(t => t.duplicate).length;
  if (duplicateCount > 0) {
    console.log(`📋 Found ${duplicateCount} duplicate tabs`);
  }
  reportProgress('grouping', totalTabs, totalTabs, 'Organizing results...');
  const grouped = groupByCategory(withDuplicates);
  reportProgress('complete', totalTabs, totalTabs, 'Analysis complete!');
  return grouped;
}
function getObviousCategory(url) {
  const urlLower = url.toLowerCase();
  if (urlLower.includes('github.com') || urlLower.includes('stackoverflow.com') ||
      urlLower.includes('gitlab.com') || urlLower.includes('bitbucket.org') ||
      urlLower.includes('jira') || urlLower.includes('slack.com') ||
      urlLower.includes('linear.app') || urlLower.includes('notion.so') ||
      urlLower.includes('figma.com') || urlLower.includes('vercel.app') ||
      urlLower.includes('monday.com') || urlLower.includes('asana.com') ||
      urlLower.includes('trello.com') || urlLower.includes('airtable.com') ||
      urlLower.includes('clickup.com') || urlLower.includes('basecamp.com') ||
      urlLower.includes('atlassian.com') || urlLower.includes('salesforce.com') ||
      urlLower.includes('hubspot.com') || urlLower.includes('zoom.us') ||
      urlLower.includes('teams.microsoft.com') || urlLower.includes('meet.google.com') ||
      urlLower.includes('miro.com') || urlLower.includes('canva.com') ||
      urlLower.includes('codepen.io') || urlLower.includes('codesandbox.io') ||
      urlLower.includes('replit.com') || urlLower.includes('heroku.com') ||
      urlLower.includes('netlify.com') || urlLower.includes('railway.app') ||
      urlLower.includes('aws.amazon.com') || urlLower.includes('cloud.google.com') ||
      urlLower.includes('azure.microsoft.com') || urlLower.includes('digitalocean.com') ||
      urlLower.includes('postman.com') || urlLower.includes('swagger.io') ||
      urlLower.includes('readthedocs.io') || urlLower.includes('docs.') &&
      (urlLower.includes('.dev') || urlLower.includes('.io'))) {
    return 'Work';
  }
  if (urlLower.includes('netflix.com') || urlLower.includes('twitch.tv') ||
      urlLower.includes('spotify.com') || urlLower.includes('9gag.com') ||
      urlLower.includes('disneyplus.com') || urlLower.includes('hulu.com') ||
      urlLower.includes('primevideo.com') || urlLower.includes('hbomax.com') ||
      urlLower.includes('peacocktv.com') || urlLower.includes('paramountplus.com') ||
      urlLower.includes('crunchyroll.com') || urlLower.includes('funimation.com') ||
      urlLower.includes('soundcloud.com') || urlLower.includes('bandcamp.com') ||
      urlLower.includes('last.fm') || urlLower.includes('apple.com/music') ||
      urlLower.includes('pandora.com') || urlLower.includes('tidal.com') ||
      urlLower.includes('steampowered.com') || urlLower.includes('epicgames.com') ||
      urlLower.includes('playstation.com') || urlLower.includes('xbox.com') ||
      urlLower.includes('nintendo.com') || urlLower.includes('itch.io')) {
    return 'Entertainment';
  }
  if (urlLower.includes('amazon.com') || urlLower.includes('ebay.com') ||
      urlLower.includes('aliexpress.com') || urlLower.includes('etsy.com') ||
      urlLower.includes('walmart.com') || urlLower.includes('target.com') ||
      urlLower.includes('shopify.com/checkout') ||
      urlLower.includes('bestbuy.com') || urlLower.includes('newegg.com') ||
      urlLower.includes('wayfair.com') || urlLower.includes('ikea.com') ||
      urlLower.includes('costco.com') || urlLower.includes('homedepot.com') ||
      urlLower.includes('lowes.com') || urlLower.includes('macys.com') ||
      urlLower.includes('zappos.com') || urlLower.includes('nordstrom.com') ||
      urlLower.includes('sephora.com') || urlLower.includes('ulta.com') ||
      urlLower.includes('shein.com') || urlLower.includes('zara.com') ||
      urlLower.includes('hm.com') || urlLower.includes('gap.com') ||
      urlLower.includes('nike.com') || urlLower.includes('adidas.com') ||
      urlLower.includes('/cart') || urlLower.includes('/checkout') ||
      urlLower.includes('/product/') || urlLower.includes('/shop')) {
    return 'Shopping';
  }
  if (urlLower.includes('facebook.com') || urlLower.includes('twitter.com') ||
      urlLower.includes('instagram.com') || urlLower.includes('x.com') ||
      urlLower.includes('tiktok.com') || urlLower.includes('snapchat.com') ||
      urlLower.includes('linkedin.com/feed') ||
      urlLower.includes('reddit.com/r/') && !urlLower.includes('programming') ||
      urlLower.includes('mastodon') || urlLower.includes('threads.net') ||
      urlLower.includes('pinterest.com') || urlLower.includes('tumblr.com') ||
      urlLower.includes('discord.com/channels/') ||
      urlLower.includes('whatsapp.com') || urlLower.includes('telegram.org')) {
    return 'Social';
  }
  if (urlLower.includes('news.') || urlLower.includes('cnn.com') ||
      urlLower.includes('bbc.com') || urlLower.includes('nytimes.com') ||
      urlLower.includes('theguardian.com') || urlLower.includes('reuters.com') ||
      urlLower.includes('/news/') || urlLower.includes('apnews.com') ||
      urlLower.includes('wsj.com') || urlLower.includes('bloomberg.com') ||
      urlLower.includes('forbes.com') || urlLower.includes('techcrunch.com') ||
      urlLower.includes('arstechnica.com') || urlLower.includes('theverge.com') ||
      urlLower.includes('wired.com') || urlLower.includes('npr.org') ||
      urlLower.includes('aljazeera.com') || urlLower.includes('politico.com') ||
      urlLower.includes('medium.com') || urlLower.includes('substack.com') ||
      urlLower.includes('hackernoon.com') || urlLower.includes('dev.to')) {
    return 'News';
  }
  if (urlLower.includes('wikipedia.org') || urlLower.includes('scholar.google') ||
      urlLower.includes('coursera.org') || urlLower.includes('udemy.com') ||
      urlLower.includes('edx.org') || urlLower.includes('khanacademy.org') ||
      urlLower.includes('mit.edu') || urlLower.includes('arxiv.org') ||
      urlLower.includes('pluralsight.com') || urlLower.includes('skillshare.com') ||
      urlLower.includes('udacity.com') || urlLower.includes('codecademy.com') ||
      urlLower.includes('freecodecamp.org') || urlLower.includes('w3schools.com') ||
      urlLower.includes('mdn.mozilla.org') || urlLower.includes('developer.mozilla.org') ||
      urlLower.includes('leetcode.com') || urlLower.includes('hackerrank.com') ||
      urlLower.includes('codewars.com') || urlLower.includes('exercism.org') ||
      urlLower.includes('duolingo.com') || urlLower.includes('babbel.com') ||
      urlLower.includes('memrise.com') || urlLower.includes('busuu.com') ||
      urlLower.includes('quizlet.com') || urlLower.includes('anki.com') ||
      urlLower.includes('notion.site') ||
      urlLower.includes('.edu') || urlLower.includes('university') ||
      urlLower.includes('college') || urlLower.includes('academic')) {
    return 'Study';
  }
  if (urlLower.includes('mail.google.com') || urlLower.includes('outlook.office.com') ||
      urlLower.includes('calendar.google.com') || urlLower.includes('drive.google.com') ||
      urlLower.includes('dropbox.com') || urlLower.includes('onedrive.live.com') ||
      urlLower.includes('icloud.com') || urlLower.includes('photos.google.com')) {
    return 'Personal';
  }
  return null;
}
function parseAIResponse(response) {
  try {
    const lines = response.split('\n').map(l => l.trim()).filter(l => l);
    const result = {
      category: 'Other',
      action: 'keep',
      confidence: 0.5
    };
    for (const line of lines) {
      if (line.startsWith('CATEGORY:')) {
        result.category = line.split(':')[1].trim();
      } else if (line.startsWith('ACTION:')) {
        result.action = line.split(':')[1].trim().toLowerCase();
      } else if (line.startsWith('CONFIDENCE:')) {
        const confidenceStr = line.split(':')[1].trim();
        const confidence = parseFloat(confidenceStr);
        if (!isNaN(confidence) && confidence >= 0 && confidence <= 1) {
          result.confidence = confidence;
        }
      }
    }
    return result;
  } catch (e) {
    return { category: 'Other', action: 'keep', confidence: 0.5 };
  }
}
async function gatherTabContext(tab, settings = null) {
  const context = {
    url: tab.url,
    title: tab.title,
    content: (tab.content || tab.title).substring(0, 500),
    state: {
      pinned: tab.pinned || false,
      active: tab.active || false,
      audible: tab.audible || false,
      discarded: tab.discarded || false,
      grouped: tab.groupId && tab.groupId !== -1
    },
    usage: null,
    type: null,
    userPrefs: settings || {}
  };
  try {
    const trackerData = tabTracker.tabData[tab.id];
    if (trackerData) {
      const now = Date.now();
      const ageHours = ((now - trackerData.createdTime) / (1000 * 60 * 60)).toFixed(1);
      const inactiveMinutes = ((now - trackerData.lastActiveTime) / (1000 * 60)).toFixed(0);
      const activeMinutes = (trackerData.totalTimeActive / (1000 * 60)).toFixed(0);
      context.usage = {
        viewCount: trackerData.viewCount || 0,
        ageHours: parseFloat(ageHours),
        inactiveMinutes: parseInt(inactiveMinutes),
        activeMinutes: parseInt(activeMinutes),
        createdTime: trackerData.createdTime,
        lastActiveTime: trackerData.lastActiveTime
      };
    }
  } catch (error) {
    console.warn('Could not get usage stats:', error.message);
  }
  try {
    const typeDetection = TabTypeDetector.detectType(tab.url);
    if (typeDetection && typeDetection.type !== 'regular') {
      context.type = {
        type: typeDetection.type,
        subType: typeDetection.subType || null,
        confidence: typeDetection.confidence,
        recommendedAction: typeDetection.recommendedAction,
        defaultTimeout: typeDetection.defaultTimeout
      };
    }
  } catch (error) {
    console.warn('Could not detect tab type:', error.message);
  }
  return context;
}
async function processTabWithAI(tab, sharedSession = null, cleanupSettings = null) {
  const startTime = Date.now();
  const context = await gatherTabContext(tab, cleanupSettings);
  console.log(`🔄 Processing: ${tab.title.substring(0, 40)}...`);
  try {
    let session = sharedSession;
    let shouldDestroySession = false;
    if (!session) {
      const LM = self.LanguageModel || globalThis.LanguageModel;
      if (!LM) {
        console.log(`  ⚠️ LanguageModel not available, using fallback`);
        return await fallbackProcessing(tab);
      }
      session = await LM.create({
        temperature: 0.3,
        topK: 3,
      });
      shouldDestroySession = true;
    }
    let prompt = `Analyze this tab and provide categorization with confidence. Reply ONLY in this format:
CATEGORY: [Work|Study|Research|Entertainment|Shopping|Social|Personal|News|Other]
ACTION: [keep|close|suspend]
CONFIDENCE: [0.0-1.0]
Tab Information:
Title: ${context.title}
URL: ${context.url}
Content: ${context.content}
`;
    if (context.state.pinned) prompt += `State: PINNED (high priority)\n`;
    if (context.state.audible) prompt += `State: Playing audio/video\n`;
    if (context.state.grouped) prompt += `State: Part of a tab group\n`;
    if (context.state.discarded) prompt += `State: Suspended to save memory\n`;
    if (context.usage) {
      prompt += `\nUsage Statistics:
- Tab age: ${context.usage.ageHours} hours
- Times viewed: ${context.usage.viewCount}
- Inactive for: ${context.usage.inactiveMinutes} minutes
- Active time: ${context.usage.activeMinutes} minutes
`;
    }
    if (context.type) {
      prompt += `\nTab Type Detection:
- Type: ${context.type.type} (${context.type.subType || 'generic'})
- Confidence: ${context.type.confidence}
- Recommended: ${context.type.recommendedAction}
`;
    }
    prompt += `\nReply:`;
    const response = await session.prompt(prompt);
    if (shouldDestroySession) {
      session.destroy();
    }
    const parsed = parseAIResponse(response);
    const smartAction = determineSmartAction(tab, parsed.action, parsed.category, cleanupSettings, parsed.confidence, context);
    const duration = Date.now() - startTime;
    const confidenceIndicator = parsed.confidence >= 0.8 ? '🎯' : parsed.confidence >= 0.5 ? '👍' : '🤔';
    console.log(`  ✅ ${parsed.category} | AI: ${parsed.action} (${confidenceIndicator} ${(parsed.confidence * 100).toFixed(0)}%) → Smart: ${smartAction} | ${duration}ms`);
    const result = {
      ...tab,
      summary: context.content !== tab.title ? context.content.substring(0, 200) : tab.title,
      category: parsed.category,
      action: smartAction,
      aiRecommendation: parsed.action,
      confidence: parsed.confidence,
      context: context,
      content: tab.content || context.content,  // Preserve content for AI queries
      duplicate: false
    };
    await AICache.set(tab.url, tab.title, result);
    return result;
  } catch (error) {
    console.error(`  ❌ AI error for "${tab.title}":`, error.message);
    return await fallbackProcessing(tab);
  }
}
function determineSmartAction(tab, aiRecommendedAction, category, settings = null, confidence = 0.5, context = null) {
  if (!settings) {
    settings = { exemptCategories: [], exemptDomains: [], aiBehavior: {} };
  }
  const aiBehavior = settings.aiBehavior || {};
  const aggressiveness = aiBehavior.aggressiveness || 2;
  const userConfidenceThreshold = aiBehavior.confidenceThreshold || 0.6;
  const categoryPreferences = aiBehavior.categoryPreferences || {};
  if (tab.pinned) {
    return 'keep';
  }
  if (tab.active) {
    return 'keep';
  }
  const protectedCategories = settings.exemptCategories || [];
  if (protectedCategories.includes(category)) {
    return 'keep';
  }
  const protectedDomains = settings.exemptDomains || [];
  try {
    const hostname = new URL(tab.url).hostname.replace('www.', '');
    if (protectedDomains.some(domain => hostname.includes(domain))) {
      return 'keep';
    }
  } catch (e) {
  }
  const categoryPref = categoryPreferences[category];
  if (categoryPref === 'keep') {
    return 'keep';
  }
  if (confidence >= userConfidenceThreshold) {
    if (aggressiveness === 3) {
      if (categoryPref === 'close' && aiRecommendedAction === 'suspend') {
        return 'close';
      }
      if (categoryPref === 'suspend' && aiRecommendedAction === 'close') {
        return 'suspend';
      }
      if (context?.state?.audible && aiRecommendedAction === 'close') {
        return 'keep';
      }
      return normalizeAction(aiRecommendedAction);
    } else if (aggressiveness === 2) {
      if (context?.usage?.viewCount >= 5 && aiRecommendedAction === 'close') {
        return 'suspend';
      }
      if (context?.usage?.inactiveMinutes < 60 && aiRecommendedAction === 'close') {
        return 'keep';
      }
      if (context?.state?.audible && aiRecommendedAction === 'close') {
        return 'keep';
      }
      if (categoryPref === 'suspend' && aiRecommendedAction === 'close') {
        return 'suspend';
      }
      if (categoryPref === 'close' && aiRecommendedAction === 'suspend') {
        return 'close';
      }
      return normalizeAction(aiRecommendedAction);
    } else {
      const importantCategories = ['Work', 'Study', 'Research', 'Personal'];
      if (importantCategories.includes(category) && !categoryPref) {
        return 'keep';
      }
      if (categoryPref === 'ai') {
        if (context?.state?.audible && aiRecommendedAction === 'close') {
          return 'keep';
        }
        return normalizeAction(aiRecommendedAction);
      }
      if (context?.usage?.viewCount >= 3) {
        return 'keep';
      }
      if (context?.usage?.inactiveMinutes < 120) {
        return 'keep';
      }
      if (aiRecommendedAction === 'close') {
        if (categoryPref === 'close') {
          return 'suspend';
        }
        return 'suspend';
      }
      if (aiRecommendedAction === 'suspend') {
        if (context?.usage?.viewCount >= 2) {
          return 'keep';
        }
        return 'suspend';
      }
      return 'keep';
    }
  }
  if (context?.type) {
    if (context.type.confidence >= 0.7) {
      if (context.type.recommendedAction === 'close' && aiRecommendedAction === 'close') {
        if (aggressiveness === 3) {
          return 'close';
        }
        return 'suspend';
      }
      if (context.type.recommendedAction === 'suspend' || aiRecommendedAction === 'suspend') {
        return 'suspend';
      }
    }
  }
  if (context?.usage) {
    const { viewCount, inactiveMinutes, ageHours } = context.usage;
    if (viewCount >= 5) {
      return 'keep';
    }
    if (inactiveMinutes < 60) {
      return 'keep';
    }
    if (ageHours > 24 && viewCount <= 1) {
      if (aggressiveness === 3 && aiRecommendedAction === 'close') {
        return 'close';
      }
      return 'suspend';
    }
  }
  if (categoryPref === 'ai') {
    if (aiRecommendedAction === 'close') {
      return 'suspend';
    }
    return normalizeAction(aiRecommendedAction);
  }
  if (categoryPref === 'suspend') {
    return 'suspend';
  }
  if (categoryPref === 'close') {
    if (aggressiveness === 3) {
      return 'close';
    }
    return 'suspend';
  }
  const importantCategories = ['Work', 'Study', 'Research', 'Personal'];
  if (importantCategories.includes(category) && !categoryPref) {
    return 'keep';
  }
  if (aiRecommendedAction === 'close') {
    return 'suspend';
  }
  return normalizeAction(aiRecommendedAction);
}
function normalizeAction(action) {
  if (action === 'save') return 'suspend';
  if (action === 'close' || action === 'suspend' || action === 'keep') return action;
  return 'keep';
}
async function fallbackProcessing(tab) {
  const category = categorizeFallback(tab.url, tab.title);
  const smartAction = determineSmartAction(tab, 'keep', category, null, 0.5, null);
  return {
    ...tab,
    summary: tab.title,
    category: category,
    action: smartAction,
    duplicate: false
  };
}
function categorizeFallback(url, title) {
  const urlLower = url.toLowerCase();
  const titleLower = title.toLowerCase();
  const workPatterns = [
    'github.com', 'gitlab.com', 'bitbucket.org', 'stackoverflow.com', 'stackexchange.com',
    'jira.atlassian.com', 'asana.com', 'trello.com', 'monday.com', 'notion.so',
    'slack.com', 'teams.microsoft.com', 'zoom.us', 'meet.google.com',
    'linear.app', 'figma.com', 'miro.com', 'lucidchart.com',
    'vercel.app', 'netlify.app', 'heroku.com', 'aws.amazon.com', 'console.cloud.google',
    'jenkins', 'circleci', 'travis-ci', 'gitlab-ci'
  ];
  const workKeywords = ['code', 'api', 'deploy', 'repository', 'commit', 'pull request', 'issue tracker'];
  if (workPatterns.some(p => urlLower.includes(p)) ||
      workKeywords.some(k => titleLower.includes(k))) {
    return 'Work';
  }
  const studyPatterns = [
    'docs.', 'developer.', 'documentation', 'wiki', 'learn',
    'coursera.org', 'udemy.com', 'khanacademy.org', 'edx.org', 'skillshare.com',
    'pluralsight.com', 'codecademy.com', 'freecodecamp.org', 'w3schools.com',
    'mdn.mozilla.org', 'devdocs.io', 'readthedocs.io',
    'arxiv.org', 'scholar.google', 'researchgate.net', 'pubmed.ncbi'
  ];
  const studyKeywords = ['tutorial', 'course', 'lesson', 'guide', 'documentation', 'reference', 'manual'];
  if (studyPatterns.some(p => urlLower.includes(p)) ||
      studyKeywords.some(k => titleLower.includes(k))) {
    return 'Study';
  }
  const researchPatterns = [
    'medium.com', 'dev.to', 'hashnode.com', 'substack.com',
    'nature.com', 'sciencedirect.com', 'jstor.org', 'ieee.org',
    'blog.', 'article', 'post/', 'research'
  ];
  const researchKeywords = ['research', 'analysis', 'study', 'paper', 'article', 'blog post'];
  if (researchPatterns.some(p => urlLower.includes(p)) ||
      researchKeywords.some(k => titleLower.includes(k))) {
    return 'Research';
  }
  const entertainmentPatterns = [
    'youtube.com', 'youtu.be', 'netflix.com', 'disneyplus.com', 'hulu.com',
    'twitch.tv', 'vimeo.com', 'tiktok.com', 'spotify.com', 'soundcloud.com',
    'apple.com/music', 'music.youtube', 'pandora.com',
    'steam', 'epicgames.com', 'playstation.com', 'xbox.com', 'nintendo.com',
    'reddit.com/r/gaming', 'ign.com', 'gamespot.com'
  ];
  const entertainmentKeywords = ['watch', 'stream', 'video', 'movie', 'tv show', 'game', 'music', 'playlist'];
  if (entertainmentPatterns.some(p => urlLower.includes(p)) ||
      entertainmentKeywords.some(k => titleLower.includes(k))) {
    return 'Entertainment';
  }
  const shoppingPatterns = [
    'amazon.com', 'amazon.', 'ebay.com', 'etsy.com', 'walmart.com', 'target.com',
    'bestbuy.com', 'newegg.com', 'aliexpress.com', 'alibaba.com',
    'shopify.com', '/shop', '/cart', '/checkout', '/product/',
    'store.', 'shop.'
  ];
  const shoppingKeywords = ['buy', 'purchase', 'cart', 'checkout', 'price', 'deal', 'sale', 'product'];
  if (shoppingPatterns.some(p => urlLower.includes(p)) ||
      shoppingKeywords.some(k => titleLower.includes(k))) {
    return 'Shopping';
  }
  const socialPatterns = [
    'twitter.com', 'x.com', 'facebook.com', 'instagram.com', 'linkedin.com',
    'reddit.com', 'discord.com', 'telegram.org', 'whatsapp.com',
    'mastodon.', 'threads.net', 'bluesky.social', 'snapchat.com',
    'messenger.com', 'chat.'
  ];
  const socialKeywords = ['social', 'community', 'forum', 'discussion', 'chat', 'message'];
  if (socialPatterns.some(p => urlLower.includes(p)) ||
      socialKeywords.some(k => titleLower.includes(k))) {
    return 'Social';
  }
  const newsPatterns = [
    'news', 'cnn.com', 'bbc.com', 'bbc.co.uk', 'nytimes.com', 'theguardian.com',
    'washingtonpost.com', 'reuters.com', 'ap.org', 'bloomberg.com',
    'techcrunch.com', 'theverge.com', 'wired.com', 'arstechnica.com',
    'hackernews', 'news.ycombinator'
  ];
  const newsKeywords = ['breaking', 'latest news', 'headlines', 'updates'];
  if (newsPatterns.some(p => urlLower.includes(p)) ||
      newsKeywords.some(k => titleLower.includes(k))) {
    return 'News';
  }
  const personalPatterns = [
    'gmail.com', 'outlook.', 'mail.', 'calendar.', 'drive.google',
    'dropbox.com', 'icloud.com', 'onedrive.',
    'todoist.com', 'any.do', 'evernote.com', 'onenote.',
    'bank', 'paypal', 'venmo', 'healthcare', 'doctor'
  ];
  const personalKeywords = ['inbox', 'email', 'calendar', 'appointment', 'personal'];
  if (personalPatterns.some(p => urlLower.includes(p)) ||
      personalKeywords.some(k => titleLower.includes(k))) {
    return 'Personal';
  }
  return 'Other';
}
function normalizeURL(url) {
  try {
    const urlObj = new URL(url);
    let hostname = urlObj.hostname.toLowerCase();
    hostname = hostname.replace(/^www\./, '');
    let pathname = urlObj.pathname.toLowerCase();
    pathname = pathname.replace(/\/$/, '') || '/';
    const trackingParams = [
      'utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'utm_term', 'utm_id',
      'fbclid', 'fb_action_ids', 'fb_action_types', 'fb_source', 'fb_ref',
      'gclid', 'gclsrc', 'dclid',
      'msclkid', 'mc_cid', 'mc_eid',
      'ref', 'source', 'campaign', 'medium', 'referer', 'referrer',
      'share', 'via', '_hsenc', '_hsmi',
      'mkt_tok', 'trk', 'trkCampaign', 'sc_campaign', 'sc_channel',
      'igshid', 'zanpid', 'kclickid'
    ];
    const searchParams = new URLSearchParams(urlObj.search);
    trackingParams.forEach(param => searchParams.delete(param));
    const sortedParams = new URLSearchParams(
      Array.from(searchParams.entries()).sort(([keyA], [keyB]) => keyA.localeCompare(keyB))
    );
    const search = sortedParams.toString();
    const hash = smartHashNormalization(urlObj.hash, hostname, pathname);
    return `${urlObj.protocol}//${hostname}${pathname}${search ? '?' + search : ''}${hash}`;
  } catch (e) {
    return url.toLowerCase();
  }
}
function smartHashNormalization(hash, hostname, pathname) {
  if (!hash || hash === '#') {
    return '';
  }
  const fragment = hash.substring(1);
  if (hostname.includes('github.com')) {
    return hash;
  }
  if (hostname.includes('youtube.com') || hostname.includes('youtu.be')) {
    if (fragment.startsWith('t=')) {
      return hash;
    }
    return '';
  }
  if (hostname.includes('medium.com') || hostname.includes('dev.to') ||
      hostname.includes('hashnode.') || hostname.includes('substack.com')) {
    return hash;
  }
  if (hostname.includes('twitter.com') || hostname.includes('x.com')) {
    return '';
  }
  if (hostname.includes('reddit.com')) {
    return hash;
  }
  if (hostname.includes('stackoverflow.com') || hostname.includes('stackexchange.com')) {
    if (fragment.match(/^answer-\d+$/)) {
      return hash;
    }
    return '';
  }
  if (hostname.match(/docs?\.|developer\.|documentation/i) ||
      pathname.includes('/docs/') || pathname.includes('/documentation/')) {
    return hash;
  }
  const stateHashPatterns = [
    /^modal/, /^dialog/, /^popup/, /^overlay/,
    /^tab[-_]/, /^pane[-_]/,
    /^open/, /^close/, /^toggle/,
    /^view[-_]/, /^page[-_]/,
    /^\//, /^section[-_]/, /^content[-_]/,
    /^filter/, /^sort/, /^order/,
    /^slide/, /^carousel/,
    /^panel/, /^menu/, /^nav/,
    /^breadcrumb/, /^tooltip/, /^dropdown/
  ];
  for (const pattern of stateHashPatterns) {
    if (pattern.test(fragment.toLowerCase())) {
      return '';
    }
  }
  const meaningfulHashPattern = /^[a-zA-Z][\w-]{2,}$/;
  if (meaningfulHashPattern.test(fragment)) {
    return hash;
  }
  if (fragment.match(/^[0-9a-f]{6,}$/i) || fragment.match(/^\d+$/)) {
    return '';
  }
  return hash;
}
function levenshteinDistance(str1, str2) {
  const len1 = str1.length;
  const len2 = str2.length;
  const matrix = Array(len1 + 1).fill(null).map(() => Array(len2 + 1).fill(0));
  for (let i = 0; i <= len1; i++) matrix[i][0] = i;
  for (let j = 0; j <= len2; j++) matrix[0][j] = j;
  for (let i = 1; i <= len1; i++) {
    for (let j = 1; j <= len2; j++) {
      const cost = str1[i - 1] === str2[j - 1] ? 0 : 1;
      matrix[i][j] = Math.min(
        matrix[i - 1][j] + 1,
        matrix[i][j - 1] + 1,
        matrix[i - 1][j - 1] + cost
      );
    }
  }
  return matrix[len1][len2];
}
function areTitlesSimilar(title1, title2, threshold = 0.8) {
  const t1 = title1.toLowerCase().trim();
  const t2 = title2.toLowerCase().trim();
  if (t1 === t2) return true;
  const maxLen = Math.max(t1.length, t2.length);
  if (maxLen === 0) return true;
  const distance = levenshteinDistance(t1, t2);
  const similarity = 1 - (distance / maxLen);
  return similarity >= threshold;
}
function detectDuplicates(tabs) {
  const urlMap = {};
  const normalizedUrlMap = {};
  const tabsByDomain = {};
  tabs.forEach((tab, index) => {
    tab._originalIndex = index;
    const normalizedUrl = normalizeURL(tab.url);
    if (!tabsByDomain[normalizedUrl]) {
      tabsByDomain[normalizedUrl] = [];
    }
    tabsByDomain[normalizedUrl].push(tab);
  });
  return tabs.map(tab => {
    const normalizedUrl = normalizeURL(tab.url);
    let isDuplicate = false;
    if (normalizedUrlMap[normalizedUrl]) {
      isDuplicate = true;
    } else {
      normalizedUrlMap[normalizedUrl] = tab;
    }
    if (!isDuplicate && tabsByDomain[normalizedUrl].length > 1) {
      const duplicatesForUrl = tabsByDomain[normalizedUrl];
      const bestTab = duplicatesForUrl.reduce((best, current) => {
        if (current.pinned && !best.pinned) return current;
        if (best.pinned && !current.pinned) return best;
        if (current.active && !best.active) return current;
        if (best.active && !current.active) return best;
        if (tabTracker) {
          const currentData = tabTracker.getTabData(current.id);
          const bestData = tabTracker.getTabData(best.id);
          if (currentData && bestData) {
            if (currentData.viewCount > bestData.viewCount) return current;
            if (bestData.viewCount > currentData.viewCount) return best;
            if (currentData.lastActiveTime > bestData.lastActiveTime) return current;
            if (bestData.lastActiveTime > currentData.lastActiveTime) return best;
          }
        }
        return best._originalIndex < current._originalIndex ? best : current;
      });
      if (tab._originalIndex !== bestTab._originalIndex) {
        isDuplicate = true;
      }
    }
    if (!isDuplicate) {
      for (const [existingUrl, existingTab] of Object.entries(normalizedUrlMap)) {
        if (existingUrl !== normalizedUrl && areTitlesSimilar(tab.title, existingTab.title)) {
          const summaryKey1 = (tab.summary || tab.title).substring(0, 100).toLowerCase().trim();
          const summaryKey2 = (existingTab.summary || existingTab.title).substring(0, 100).toLowerCase().trim();
          if (areTitlesSimilar(summaryKey1, summaryKey2, 0.85)) {
            isDuplicate = true;
            break;
          }
        }
      }
    }
    delete tab._originalIndex;
    let finalAction = tab.action || 'keep';
    if (isDuplicate) {
      if (!tab.action || tab.action === 'keep') {
        if (tab.pinned || tab.active) {
          finalAction = 'keep';
        } else {
          finalAction = 'close';
        }
      }
    }
    return {
      ...tab,
      duplicate: isDuplicate,
      action: finalAction
    };
  });
}
function groupByCategory(tabs) {
  const grouped = {};
  tabs.forEach(tab => {
    const category = tab.category || 'Other';
    if (!grouped[category]) {
      grouped[category] = [];
    }
    grouped[category].push(tab);
  });
  return grouped;
}
async function handleCloseTabs(tabIds) {
  try {
    await chrome.tabs.remove(tabIds);
    return { success: true };
  } catch (error) {
    console.error('Error closing tabs:', error);
    return { success: false, error: error.message };
  }
}
async function handleSmartClean(analysisData) {
  try {
    console.log('Starting smart cleanup analysis...');
    let analysisToUse;
    if (analysisData && Object.keys(analysisData).length > 0) {
      console.log('Using provided analysis data from popup');
      analysisToUse = analysisData;
    } else {
      console.log('No analysis data provided, fetching from storage');
      const data = await chrome.storage.local.get(['lastAnalysis']);
      const lastAnalysis = data.lastAnalysis;
      if (!lastAnalysis || !lastAnalysis.tabs) {
        return {
          success: false,
          error: 'Please run "Whisper My Tabs" first'
        };
      }
      analysisToUse = lastAnalysis.tabs;
    }
    const settingsData = await chrome.storage.local.get(['cleanupSettings']);
    const settings = settingsData.cleanupSettings || {};
    const allTabs = [];
    Object.values(analysisToUse).forEach(categoryTabs => {
      if (Array.isArray(categoryTabs)) {
        allTabs.push(...categoryTabs);
      }
    });
    const results = {
      close: [],
      suspend: [],
      keep: []
    };
    allTabs.forEach(tab => {
      const action = tab.action || 'keep';
      if (action === 'close') {
        results.close.push({
          ...tab,
          reason: getActionReason(tab, 'close')
        });
      } else if (action === 'suspend') {
        results.suspend.push({
          ...tab,
          reason: getActionReason(tab, 'suspend')
        });
      } else {
        results.keep.push(tab);
      }
    });
    const totalToClose = results.close.length;
    const totalToSuspend = results.suspend.length;
    const totalActions = totalToClose + totalToSuspend;
    const closeSavings = calculateMemorySavings(results.close, 'close');
    const suspendSavings = calculateMemorySavings(results.suspend, 'suspend');
    const totalSavings = closeSavings + suspendSavings;
    const summary = {
      total: totalActions,
      breakdown: {
        close: totalToClose,
        suspend: totalToSuspend,
        keep: results.keep.length
      },
      estimatedMemorySavings: formatMemorySize(totalSavings)
    };
    console.log(`📊 Smart Cleanup: ${totalToClose} to close, ${totalToSuspend} to suspend`);
    return {
      success: true,
      results,
      summary
    };
  } catch (error) {
    console.error('Error in smart cleanup:', error);
    return {
      success: false,
      error: error.message
    };
  }
}
function getActionReason(tab, action) {
  if (tab.duplicate) {
    return 'Duplicate tab';
  }
  if (tabTracker) {
    const trackingData = tabTracker.getTabData(tab.id);
    if (trackingData && action === 'close') {
      const inactiveTime = tabTracker.getInactiveTime(tab.id);
      if (inactiveTime !== null && inactiveTime > 24 * 60 * 60 * 1000) {
        const hours = Math.floor(inactiveTime / (1000 * 60 * 60));
        return `Inactive for ${hours} hour${hours !== 1 ? 's' : ''}`;
      }
      if (trackingData.viewCount <= 1) {
        return 'Never or rarely viewed';
      }
    }
  }
  const category = tab.category || 'Other';
  if (action === 'close') {
    if (category === 'Shopping') {
      return 'Shopping page (low priority)';
    }
    if (category === 'Other') {
      return 'Low priority content';
    }
    return `AI recommended: close`;
  } else if (action === 'suspend') {
    if (['Entertainment', 'Social', 'News'].includes(category)) {
      return `${category} content (can resume later)`;
    }
    return 'Can be suspended to save memory';
  }
  return tab.aiRecommendation ? `AI suggested: ${action}` : `Recommended: ${action}`;
}
function calculateMemorySavings(tabs, action) {
  let totalMB = 0;
  tabs.forEach(tab => {
    const url = (tab.url || '').toLowerCase();
    const category = tab.category || 'Other';
    let memoryMB = 50;
    if (url.includes('youtube.com') || url.includes('netflix.com') ||
        url.includes('twitch.tv') || url.includes('vimeo.com')) {
      memoryMB = 150;
    }
    else if (url.includes('facebook.com') || url.includes('twitter.com') ||
             url.includes('instagram.com') || url.includes('tiktok.com')) {
      memoryMB = 100;
    }
    else if (category === 'News' || url.includes('news')) {
      memoryMB = 80;
    }
    else if (category === 'Shopping' || url.includes('amazon') ||
             url.includes('shop') || url.includes('store')) {
      memoryMB = 70;
    }
    else if (url.includes('docs.google') || url.includes('notion.so') ||
             url.includes('github.com') || url.includes('figma.com')) {
      memoryMB = 90;
    }
    else if (category === 'Other' || url.includes('wikipedia')) {
      memoryMB = 40;
    }
    if (action === 'close') {
      totalMB += memoryMB;
    } else if (action === 'suspend') {
      totalMB += Math.round(memoryMB * 0.7);
    }
  });
  return totalMB;
}
function formatMemorySize(totalMB) {
  if (totalMB >= 1000) {
    return `~${(totalMB / 1000).toFixed(1)} GB`;
  }
  return `~${Math.round(totalMB)} MB`;
}
async function handleSuspendTabs(tabIds) {
  try {
    const results = [];
    for (const tabId of tabIds) {
      try {
        await chrome.tabs.discard(tabId);
        results.push({ tabId, success: true });
      } catch (error) {
        results.push({ tabId, success: false, error: error.message });
      }
    }
    return {
      success: true,
      results,
      suspended: results.filter(r => r.success).length
    };
  } catch (error) {
    console.error('Error suspending tabs:', error);
    return {
      success: false,
      error: error.message
    };
  }
}
async function handleSummarizeTab(tabId, content, title) {
  try {
    console.log(`📝 Summarizing tab ${tabId}...`);
    const hasAI = await SummarizationManager.isAvailable();
    if (!hasAI) {
      const hasSummarizer = 'Summarizer' in self;
      const hasLM = !!(self.LanguageModel || globalThis.LanguageModel);
      let errorMsg = 'Chrome AI not available. ';
      if (!hasSummarizer && !hasLM) {
        errorMsg += 'Enable chrome://flags/#prompt-api-for-gemini-nano (or upgrade to Chrome 138+ for Summarizer API) and restart Chrome.';
      } else if (hasSummarizer) {
        errorMsg += 'Summarizer API detected but not ready. Check chrome://components for model download.';
      } else {
        errorMsg += 'LanguageModel detected but not ready. Check chrome://components for model download.';
      }
      return {
        success: false,
        error: errorMsg
      };
    }
    let tabContent = content;
    if (!tabContent) {
      try {
        const tab = await chrome.tabs.get(tabId);
        const isProtectedPage = !tab.url ||
                                tab.url.startsWith('chrome://') ||
                                tab.url.startsWith('chrome-extension://') ||
                                tab.url.startsWith('edge://') ||
                                tab.url.startsWith('about:') ||
                                tab.url.startsWith('view-source:') ||
                                tab.url.startsWith('file://') ||
                                tab.url.startsWith('data:');
        const isDiscardedOrLoading = tab.discarded || tab.status === 'loading';
        if (isProtectedPage || isDiscardedOrLoading) {
          console.log('⏭️ Cannot extract from protected/loading tab, using title');
          tabContent = title;
        } else {
          const results = await chrome.scripting.executeScript({
            target: { tabId: tabId },
            function: () => {
              const text = document.body.innerText || document.body.textContent;
              return text.substring(0, 500);
            }
          });
          tabContent = results[0]?.result || title;
        }
      } catch (error) {
        console.warn('Could not extract content, using title:', error);
        tabContent = title;
      }
    }
    const summary = await SummarizationManager.summarize(tabContent, title, tabId);
    console.log(`✅ Summary generated for tab ${tabId}`);
    return {
      success: true,
      tabId,
      summary
    };
  } catch (error) {
    console.error('Error summarizing tab:', error);
    return {
      success: false,
      error: error.message,
      tabId
    };
  }
}
async function handleGetTrackingData(tabId) {
  try {
    if (!tabTracker) {
      return {
        success: false,
        error: 'Tracking temporarily disabled'
      };
    }
    if (tabId) {
      const data = tabTracker.getTabData(tabId);
      return {
        success: true,
        data
      };
    } else {
      const allData = tabTracker.getAllTabData();
      const stats = tabTracker.getStats();
      return {
        success: true,
        data: allData,
        stats
      };
    }
  } catch (error) {
    console.error('Error getting tracking data:', error);
    return {
      success: false,
      error: error.message
    };
  }
}
const CATEGORY_COLORS = {
  'Work': 'cyan',
  'Study': 'green',
  'Research': 'blue',
  'Entertainment': 'pink',
  'Shopping': 'orange',
  'Social': 'purple',
  'Personal': 'grey',
  'News': 'red',
  'Other': 'grey'
};
async function handleGroupTabs() {
  try {
    console.log('Starting tab grouping...');
    const data = await chrome.storage.local.get(['lastAnalysis']);
    const lastAnalysis = data.lastAnalysis;
    if (!lastAnalysis || !lastAnalysis.tabs) {
      return {
        success: false,
        error: 'Please run "Whisper My Tabs" first to analyze your tabs'
      };
    }
    const groupedTabs = lastAnalysis.tabs;
    const results = {
      created: [],
      errors: []
    };
    for (const [category, tabs] of Object.entries(groupedTabs)) {
      try {
        if (!tabs || tabs.length === 0) continue;
        const tabIds = tabs.map(t => t.id).filter(id => id);
        if (tabIds.length === 0) continue;
        const existingTabs = await chrome.tabs.query({});
        const existingTabIds = new Set(existingTabs.map(t => t.id));
        const validTabIds = tabIds.filter(id => existingTabIds.has(id));
        if (validTabIds.length === 0) {
          console.log(`No valid tabs for category: ${category}`);
          continue;
        }
        const firstTab = await chrome.tabs.get(validTabIds[0]);
        if (firstTab.groupId && firstTab.groupId !== -1) {
          await chrome.tabs.ungroup(validTabIds);
        }
        const groupId = await chrome.tabs.group({ tabIds: validTabIds });
        const color = CATEGORY_COLORS[category] || 'grey';
        await chrome.tabGroups.update(groupId, {
          title: category,
          color: color,
          collapsed: false
        });
        results.created.push({
          category,
          groupId,
          tabCount: validTabIds.length,
          color
        });
        console.log(`✓ Created group "${category}" with ${validTabIds.length} tabs (${color})`);
      } catch (error) {
        console.error(`Error creating group for ${category}:`, error);
        results.errors.push({
          category,
          error: error.message
        });
      }
    }
    await chrome.storage.local.set({
      tabsGrouped: true,
      lastGroupTimestamp: Date.now()
    });
    return {
      success: true,
      results,
      message: `Created ${results.created.length} tab groups`
    };
  } catch (error) {
    console.error('Error in tab grouping:', error);
    return {
      success: false,
      error: error.message
    };
  }
}
async function handleUngroupTabs() {
  try {
    console.log('Ungrouping all tabs...');
    const tabs = await chrome.tabs.query({});
    const groupedTabs = tabs.filter(tab => tab.groupId && tab.groupId !== -1);
    if (groupedTabs.length === 0) {
      return {
        success: true,
        message: 'No grouped tabs found',
        ungrouped: 0
      };
    }
    const tabIds = groupedTabs.map(tab => tab.id);
    await chrome.tabs.ungroup(tabIds);
    await chrome.storage.local.set({
      tabsGrouped: false,
      lastGroupTimestamp: null
    });
    console.log(`✓ Ungrouped ${tabIds.length} tabs`);
    return {
      success: true,
      message: `Ungrouped ${tabIds.length} tabs`,
      ungrouped: tabIds.length
    };
  } catch (error) {
    console.error('Error ungrouping tabs:', error);
    return {
      success: false,
      error: error.message
    };
  }
}
async function checkAIAvailability() {
  console.log('🔍 Checking for Chrome Built-in AI...');
  console.log('ℹ️  Note: As of Chrome 138+, the API changed from window.ai to direct globals (LanguageModel, Summarizer, etc.)');
  let hasAI = false;
  const newAPIs = [
    { name: 'LanguageModel', accessor: () => self.LanguageModel || globalThis.LanguageModel },
    { name: 'Summarizer', accessor: () => self.Summarizer || globalThis.Summarizer },
    { name: 'Writer', accessor: () => self.Writer || globalThis.Writer },
    { name: 'Rewriter', accessor: () => self.Rewriter || globalThis.Rewriter },
  ];
  console.log('\n📋 Checking NEW API format (Chrome 138+):');
  for (const api of newAPIs) {
    try {
      const apiObject = api.accessor();
      if (apiObject) {
        console.log(`✅ ${api.name} is available`);
        hasAI = true;
      } else {
        console.log(`❌ ${api.name} is undefined`);
      }
    } catch (e) {
      console.log(`❌ ${api.name} error: ${e.message}`);
    }
  }
  const oldAPIs = [
    { name: 'self.ai', accessor: () => self?.ai },
    { name: 'globalThis.ai', accessor: () => globalThis?.ai },
  ];
  console.log('\n📋 Checking OLD API format (window.ai - deprecated):');
  for (const api of oldAPIs) {
    try {
      const apiObject = api.accessor();
      if (apiObject) {
        console.log(`✅ ${api.name} is available (deprecated format)`);
        hasAI = true;
      } else {
        console.log(`❌ ${api.name} is undefined`);
      }
    } catch (e) {
      console.log(`❌ ${api.name} error: ${e.message}`);
    }
  }
  if (!hasAI) {
    console.warn('\n⚠️ Chrome Built-in AI APIs are NOT available\n');
    console.warn('📋 Troubleshooting Checklist:');
    console.warn('  1. Chrome Version: You need Chrome 138+ (you have Chrome Canary 143 ✓)');
    console.warn('\n  2. Enable Required Flags:');
    console.warn('     → chrome://flags/#prompt-api-for-gemini-nano-multimodal-input = Enabled');
    console.warn('     → chrome://flags/#optimization-guide-on-device-model = Enabled BypassPerfRequirement');
    console.warn('\n  3. RESTART Chrome after enabling flags (important!)');
    console.warn('\n  4. Check Model Status:');
    console.warn('     → Visit chrome://on-device-internals');
    console.warn('     → Foundational model state should show "Ready"');
    console.warn('\n  5. Try in DevTools Console:');
    console.warn('     → Type: await LanguageModel.availability()');
    console.warn('     → Should return "readily" or "available"\n');
    return;
  }
  console.log(`\n✅ Chrome Built-in AI APIs are available!\n`);
  try {
    console.log('🔍 Checking individual AI feature availability...\n');
    if (self.LanguageModel || globalThis.LanguageModel) {
      const LM = self.LanguageModel || globalThis.LanguageModel;
      try {
        const availability = await LM.availability();
        console.log(`🤖 LanguageModel (Prompt API): ${availability}`);
        switch(availability) {
          case 'readily':
            console.log('   ✓ LanguageModel is READY to use immediately!');
            break;
          case 'available':
            console.log('   ✓ LanguageModel is available!');
            break;
          case 'after-download':
            console.log('   ⬇️ LanguageModel will download on first use');
            break;
          case 'downloadable':
            console.log('   ⬇️ LanguageModel needs to be downloaded');
            break;
          case 'downloading':
            console.log('   ⏳ LanguageModel is downloading... Check chrome://on-device-internals');
            break;
          default:
            console.log(`   → Status: ${availability}`);
        }
      } catch (e) {
        console.warn('   ❌ Error checking LanguageModel:', e.message);
      }
    } else {
      console.warn('❌ LanguageModel API not available');
    }
    if (self.Summarizer || globalThis.Summarizer) {
      const Sum = self.Summarizer || globalThis.Summarizer;
      try {
        const availability = await Sum.availability();
        console.log(`\n📝 Summarizer API: ${availability}`);
        switch(availability) {
          case 'readily':
            console.log('   ✓ Summarizer is READY to use immediately!');
            break;
          case 'available':
            console.log('   ✓ Summarizer is available!');
            break;
          case 'after-download':
            console.log('   ⬇️ Summarizer will download on first use');
            break;
          case 'downloadable':
            console.log('   ⬇️ Summarizer needs to be downloaded');
            break;
          case 'downloading':
            console.log('   ⏳ Summarizer is downloading...');
            break;
          default:
            console.log(`   → Status: ${availability}`);
        }
      } catch (e) {
        console.warn('   ❌ Error checking Summarizer:', e.message);
      }
    } else {
      console.warn('❌ Summarizer API not available');
    }
    if (self.Writer || globalThis.Writer) {
      try {
        const Writer = self.Writer || globalThis.Writer;
        const availability = await Writer.availability();
        console.log(`\n✍️  Writer API: ${availability}`);
      } catch (e) {
        console.warn('\n   ❌ Error checking Writer:', e.message);
      }
    }
    if (self.Rewriter || globalThis.Rewriter) {
      try {
        const Rewriter = self.Rewriter || globalThis.Rewriter;
        const availability = await Rewriter.availability();
        console.log(`\n🔄 Rewriter API: ${availability}`);
      } catch (e) {
        console.warn('\n   ❌ Error checking Rewriter:', e.message);
      }
    }
    console.log('\n✅ AI availability check complete!');
    console.log('→ Visit chrome://on-device-internals for detailed model status\n');
  } catch (e) {
    console.error('Error checking AI feature availability:', e);
    console.warn('→ Visit chrome://on-device-internals to check detailed model status');
  }
}
chrome.runtime.onStartup.addListener(() => {
  checkAIAvailability();
});
chrome.alarms.onAlarm.addListener(async (alarm) => {
  console.log('⏰ Alarm triggered:', alarm.name);
  if (alarm.name === 'autoCleanupCheck') {
    if (autoCleanupEngine && autoCleanupEngine.settings?.enabled) {
      await autoCleanupEngine.checkTabs();
    }
  } else if (alarm.name === 'scheduledCleanup') {
    if (autoCleanupEngine && autoCleanupEngine.settings?.enabled) {
      console.log('📅 Running scheduled cleanup...');
      await autoCleanupEngine.checkTabs();
    }
  }
});
chrome.notifications.onButtonClicked.addListener(async (notificationId, buttonIndex) => {
  if (notificationId === 'autoCleanupNotification') {
    if (buttonIndex === 0) {
      console.log('📋 User clicked Review - opening Smart Cleanup modal');
      chrome.notifications.clear(notificationId);
      chrome.storage.local.set({
        openSmartCleanup: true,
        autoCleanupCandidates: autoCleanupEngine.pendingCleanup
      });
      chrome.action.openPopup();
    } else if (buttonIndex === 1) {
      console.log('❌ User dismissed auto cleanup notification');
      autoCleanupEngine.clearPending();
      chrome.notifications.clear(notificationId);
    }
  }
});
chrome.notifications.onClicked.addListener(async (notificationId) => {
  if (notificationId === 'autoCleanupNotification') {
    console.log('📋 Notification clicked - opening Smart Cleanup');
    chrome.notifications.clear(notificationId);
    chrome.storage.local.set({
      openSmartCleanup: true,
      autoCleanupCandidates: autoCleanupEngine.pendingCleanup
    });
    chrome.action.openPopup();
  }
});
chrome.runtime.onConnect.addListener((port) => {
  if (port.name === 'summarizeStreaming') {
    console.log('🔌 Streaming port connected');
    port.onMessage.addListener(async (msg) => {
      if (msg.action === 'start') {
        const { tabId, title } = msg;
        try {
          let content = msg.content;
          if (!content) {
            try {
              const tab = await chrome.tabs.get(tabId);
              const url = tab.url;
              if (!url.startsWith('chrome://') &&
                  !url.startsWith('chrome-extension://') &&
                  !url.startsWith('edge://') &&
                  !url.startsWith('about:')) {
                try {
                  const results = await chrome.scripting.executeScript({
                    target: { tabId: tabId },
                    function: () => {
                      return document.body.innerText?.substring(0, 500) ||
                             document.body.textContent?.substring(0, 500) ||
                             document.title;
                    }
                  });
                  content = results[0]?.result || title;
                  console.log('📄 Extracted content from page');
                } catch (scriptError) {
                  console.warn('⚠️ Cannot access page content (permission denied), using title only');
                  content = title;
                }
              } else {
                console.log('⚠️ Protected page (chrome://), using title only');
                content = title;
              }
            } catch (error) {
              console.warn('⚠️ Could not get tab info, using title:', error.message);
              content = title;
            }
          }
          console.log(`📝 Content length: ${content?.length || 0} chars`);
          const stream = SummarizationManager.summarizeStreaming(content, title, tabId);
          for await (const chunk of stream) {
            port.postMessage({ type: 'chunk', data: chunk });
          }
          port.postMessage({ type: 'done' });
        } catch (error) {
          console.error('❌ Streaming error:', error);
          port.postMessage({
            type: 'error',
            error: error.message || 'Failed to generate summary'
          });
        }
      }
    });
    port.onDisconnect.addListener(() => {
      console.log('🔌 Streaming port disconnected');
    });
  }
});
function createContextMenus() {
  chrome.contextMenus.removeAll(() => {
    chrome.contextMenus.create({
      id: 'summarizeTab',
      title: '✨ Summarize This Tab',
      contexts: ['page']
    });
    chrome.contextMenus.create({
      id: 'translatePage',
      title: '🌐 Translate This Page',
      contexts: ['page', 'selection']
    });
    chrome.contextMenus.create({
      id: 'findSimilar',
      title: '🔍 Find Similar Tabs',
      contexts: ['page']
    });
    chrome.contextMenus.create({
      id: 'extractInfo',
      title: '💾 Extract & Save Info',
      contexts: ['page', 'selection']
    });
    console.log('📋 Context menus created');
  });
}
chrome.contextMenus.onClicked.addListener(async (info, tab) => {
  console.log('📋 Context menu clicked:', info.menuItemId);
  switch (info.menuItemId) {
    case 'summarizeTab':
      try {
        const summary = await SummarizationManager.summarizeTab(tab);
        chrome.notifications.create({
          type: 'basic',
          iconUrl: 'icons/icon128.png',
          title: 'Tab Summarized',
          message: summary.substring(0, 200) + '...'
        });
      } catch (error) {
        console.error('Summarization failed:', error);
      }
      break;
    case 'translatePage':
      chrome.runtime.sendMessage({
        action: 'openTranslation',
        tabId: tab.id,
        text: info.selectionText || null
      });
      break;
    case 'findSimilar':
      try {
        const tabs = await chrome.tabs.query({});
        const similar = await findSimilarTabs(tab, tabs);
        if (similar.length > 0) {
          chrome.notifications.create({
            type: 'basic',
            iconUrl: 'icons/icon128.png',
            title: 'Similar Tabs Found',
            message: `Found ${similar.length} similar tabs`
          });
        }
      } catch (error) {
        console.error('Find similar failed:', error);
      }
      break;
    case 'extractInfo':
      try {
        await extractAndSaveInfo(tab, info.selectionText);
        chrome.notifications.create({
          type: 'basic',
          iconUrl: 'icons/icon128.png',
          title: 'Information Extracted',
          message: 'Saved to Knowledge Base'
        });
      } catch (error) {
        console.error('Extract info failed:', error);
        chrome.notifications.create({
          type: 'basic',
          iconUrl: 'icons/icon128.png',
          title: 'Extraction Failed',
          message: 'Could not access page content. Title saved instead.'
        });
      }
      break;
  }
});
class TranslationManager {
  static translator = null;
  static languageDetector = null;
  static async initialize() {
    try {
      if (!('translation' in self && 'createTranslator' in self.translation)) {
        console.warn('Translation API not available');
        return false;
      }
      console.log('✅ Translation API available');
      return true;
    } catch (error) {
      console.error('Translation initialization failed:', error);
      return false;
    }
  }
  static async translateText(text, sourceLanguage, targetLanguage) {
    try {
      const translator = await self.translation.createTranslator({
        sourceLanguage: sourceLanguage,
        targetLanguage: targetLanguage
      });
      const result = await translator.translate(text);
      return result;
    } catch (error) {
      console.error('Translation failed:', error);
      throw error;
    }
  }
  static async detectLanguage(text) {
    try {
      if (!('translation' in self && 'createLanguageDetector' in self.translation)) {
        return null;
      }
      const detector = await self.translation.createLanguageDetector();
      const results = await detector.detect(text.substring(0, 1000));
      return results[0]?.detectedLanguage || null;
    } catch (error) {
      console.error('Language detection failed:', error);
      return null;
    }
  }
  static async getSupportedLanguages() {
    try {
      const capabilities = await self.translation.canTranslate({
        sourceLanguage: 'en',
        targetLanguage: 'es'
      });
      return ['en', 'es', 'fr', 'de', 'it', 'pt', 'ru', 'ja', 'ko', 'zh'];
    } catch (error) {
      console.error('Failed to get supported languages:', error);
      return [];
    }
  }
}
class WriterManager {
  static writer = null;
  static async initialize() {
    try {
      if (!('ai' in self && 'writer' in self.ai)) {
        console.warn('Writer API not available');
        return false;
      }
      console.log('✅ Writer API available');
      return true;
    } catch (error) {
      console.error('Writer initialization failed:', error);
      return false;
    }
  }
  static async generateReport(context, format = 'markdown') {
    try {
      const LM = self.LanguageModel || globalThis.LanguageModel;
      if (!LM) {
        throw new Error('LanguageModel API not available');
      }
      const session = await LM.create({
        systemPrompt: `You are a research assistant. Generate a comprehensive research report in ${format} format based on the provided tab information. Include:
1. Executive Summary (2-3 sentences)
2. Key Topics (bullet list)
3. Tab Breakdown by Category
4. Insights & Connections between topics
5. Recommended Next Steps
Be concise but informative.`
      });
      const prompt = `Generate a research report from these browser tabs:\n\n${context}`;
      const result = await session.prompt(prompt);
      session.destroy();
      return result;
    } catch (error) {
      console.error('Report generation failed:', error);
      throw error;
    }
  }
  static async generateRecommendations(topics) {
    try {
      const LM = self.LanguageModel || globalThis.LanguageModel;
      if (!LM) {
        throw new Error('LanguageModel API not available');
      }
      const session = await LM.create({
        systemPrompt: 'You are a productivity assistant. Provide actionable next steps based on the research topics provided.'
      });
      const prompt = `Based on these research topics: ${topics.join(', ')}\n\nProvide 3-5 recommended next steps.`;
      const result = await session.prompt(prompt);
      session.destroy();
      return result;
    } catch (error) {
      console.error('Recommendations generation failed:', error);
      throw error;
    }
  }
  static async improveText(text, purpose) {
    try {
      const LM = self.LanguageModel || globalThis.LanguageModel;
      if (!LM) {
        throw new Error('LanguageModel API not available');
      }
      const session = await LM.create({
        systemPrompt: `You are a writing assistant. Improve the following text for ${purpose}.`
      });
      const result = await session.prompt(text);
      session.destroy();
      return result;
    } catch (error) {
      console.error('Text improvement failed:', error);
      throw error;
    }
  }
}
class RewriterManager {
  static rewriter = null;
  static async initialize() {
    try {
      if (!('ai' in self && 'rewriter' in self.ai)) {
        console.warn('Rewriter API not available');
        return false;
      }
      console.log('✅ Rewriter API available');
      return true;
    } catch (error) {
      console.error('Rewriter initialization failed:', error);
      return false;
    }
  }
  static async improveText(text, tone = 'professional') {
    try {
      const rewriter = await self.ai.rewriter.create({
        tone: tone,
        length: 'as-is'
      });
      const result = await rewriter.rewrite(text);
      return result;
    } catch (error) {
      console.error('Text rewriting failed:', error);
      throw error;
    }
  }
  static async summarizeForReport(longText) {
    try {
      const rewriter = await self.ai.rewriter.create({
        length: 'shorter',
        tone: 'neutral'
      });
      const result = await rewriter.rewrite(longText);
      return result;
    } catch (error) {
      console.error('Summarization failed:', error);
      throw error;
    }
  }
  static async makeMoreCasual(text) {
    try {
      const rewriter = await self.ai.rewriter.create({
        tone: 'casual',
        length: 'as-is'
      });
      const result = await rewriter.rewrite(text);
      return result;
    } catch (error) {
      console.error('Casualization failed:', error);
      throw error;
    }
  }
}
class IntentCache {
  static cache = new Map();
  static TTL = 5 * 60 * 1000;
  static get(question) {
    const normalized = question.toLowerCase().trim();
    const entry = this.cache.get(normalized);
    if (entry && (Date.now() - entry.timestamp < this.TTL)) {
      console.log('🎯 Intent cache hit:', entry.intent);
      return entry.intent;
    }
    if (Math.random() < 0.1) {
      this.cleanup();
    }
    return null;
  }
  static set(question, intent) {
    const normalized = question.toLowerCase().trim();
    this.cache.set(normalized, {
      intent: intent || 'unified',
      timestamp: Date.now()
    });
    console.log('💾 Cached:', intent || 'unified');
  }
  static cleanup() {
    const now = Date.now();
    let cleaned = 0;
    for (const [key, value] of this.cache.entries()) {
      if (now - value.timestamp > this.TTL) {
        this.cache.delete(key);
        cleaned++;
      }
    }
    if (cleaned > 0) {
      console.log(`🧹 Cleaned ${cleaned} expired intent cache entries`);
    }
  }
  static clear() {
    this.cache.clear();
    console.log('🗑️ Intent cache cleared');
  }
}
class IntentDetector {
  static INTENTS = {
    SEARCH: 'search',
    SUMMARIZE: 'summarize',
    COUNT: 'count',
    COMPARE: 'compare',
    TRANSLATE: 'translate',
    EXTRACT: 'extract',
    LIST: 'list',
    CATEGORIZE: 'categorize',
    RECOMMEND: 'recommend'
  };
  static KEYWORDS = {
    count: {
      primary: ['how many', 'count', 'number', 'total', 'amount', 'quantity'],
      secondary: ['tabs'],
      score: 10
    },
    search: {
      primary: ['which', 'where', 'find', 'search', 'looking', 'locate'],
      secondary: ['tab', 'about', 'related', 'contain'],
      score: 9
    },
    summarize: {
      primary: ['summarize', 'summary', 'overview', 'brief', 'recap', 'outline'],
      secondary: ['about', 'tabs'],
      score: 8
    },
    list: {
      primary: ['list', 'show all', 'all tabs', 'display all'],
      secondary: ['tabs'],
      score: 7
    },
    categorize: {
      primary: ['categories', 'groups', 'organize', 'types'],
      secondary: ['tabs', 'category'],
      score: 6
    },
    recommend: {
      primary: ['recommend', 'suggest', 'should', 'cleanup', 'clean', 'advice', 'optimize'],
      secondary: ['close', 'remove', 'tabs'],
      score: 5
    },
    extract: {
      primary: ['extract', 'get', 'pull', 'urls', 'links'],
      secondary: ['from', 'tabs'],
      score: 4
    },
    compare: {
      primary: ['compare', 'versus', 'vs', 'difference', 'contrast'],
      secondary: ['between', 'tabs'],
      score: 3
    },
    translate: {
      primary: ['translate', 'translation'],
      secondary: ['spanish', 'french', 'german', 'chinese', 'english'],
      score: 2
    }
  };
  static async detectIntent(question) {
    const cachedIntent = IntentCache.get(question);
    if (cachedIntent) {
      return cachedIntent === 'unified' ? null : cachedIntent;
    }
    const detectedIntent = this.keywordMatch(question);
    if (detectedIntent) {
      console.log(`🎯 Intent: ${detectedIntent} (instant)`);
      IntentCache.set(question, detectedIntent);
      return detectedIntent;
    }
    console.log('❓ Ambiguous query - using unified AI');
    IntentCache.set(question, null);
    return null;
  }
  static keywordMatch(question) {
    const q = question.toLowerCase();
    const scores = new Map();
    for (const [intent, config] of Object.entries(this.KEYWORDS)) {
      let score = 0;
      for (const keyword of config.primary) {
        if (q.includes(keyword)) {
          score += config.score * 2;
          break;
        }
      }
      for (const keyword of config.secondary) {
        if (q.includes(keyword)) {
          score += config.score;
          break;
        }
      }
      if (score > 0) {
        scores.set(intent, score);
      }
    }
    if (scores.size === 0) {
      return null;
    }
    let bestIntent = null;
    let bestScore = 0;
    for (const [intent, score] of scores) {
      if (score > bestScore) {
        bestScore = score;
        bestIntent = intent;
      }
    }
    if (bestScore >= 5) {
      return this.INTENTS[bestIntent];
    }
    return null;
  }
  static async aiClassify(question) {
    return null;
  }
}
class TabContextBuilder {
  static buildSearchContext(tabs, question) {
    let context = 'BROWSER TABS:\n\n';
    tabs.forEach((tab, idx) => {
      context += `[${idx + 1}] ${tab.title}\n`;
      context += `    URL: ${tab.url}\n`;
      if (tab.category) {
        context += `    Category: ${tab.category}\n`;
      }
      if (tab.summary) {
        context += `    Summary: ${tab.summary.substring(0, 100)}...\n`;
      }
      context += '\n';
    });
    return context;
  }
  static buildSummaryContext(tabs) {
    const byCategory = {};
    tabs.forEach(tab => {
      const cat = tab.category || 'Other';
      if (!byCategory[cat]) byCategory[cat] = [];
      byCategory[cat].push(tab);
    });
    let context = 'BROWSER TABS BY CATEGORY:\n\n';
    for (const [category, categoryTabs] of Object.entries(byCategory)) {
      context += `${category.toUpperCase()} (${categoryTabs.length} tabs):\n`;
      categoryTabs.forEach(tab => {
        context += `  • ${tab.title}\n`;
        if (tab.summary) {
          context += `    ${tab.summary.substring(0, 80)}...\n`;
        }
      });
      context += '\n';
    }
    return context;
  }
  static buildCountContext(tabs) {
    const byCategory = {};
    tabs.forEach(tab => {
      const cat = tab.category || 'Other';
      byCategory[cat] = (byCategory[cat] || 0) + 1;
    });
    let context = `TOTAL TABS: ${tabs.length}\n\nBY CATEGORY:\n`;
    for (const [category, count] of Object.entries(byCategory)) {
      context += `  ${category}: ${count}\n`;
    }
    return context;
  }
  static buildComparisonContext(tabs) {
    let context = 'TABS TO COMPARE:\n\n';
    tabs.forEach((tab, idx) => {
      context += `TAB ${idx + 1}:\n`;
      context += `  Title: ${tab.title}\n`;
      context += `  URL: ${tab.url}\n`;
      if (tab.summary) {
        context += `  Summary: ${tab.summary}\n`;
      }
      context += '\n';
    });
    return context;
  }
  static buildListContext(tabs) {
    const byCategory = {};
    tabs.forEach(tab => {
      const cat = tab.category || 'Other';
      if (!byCategory[cat]) byCategory[cat] = [];
      byCategory[cat].push(tab);
    });
    let context = 'ALL TABS:\n\n';
    for (const [category, categoryTabs] of Object.entries(byCategory)) {
      context += `${category}:\n`;
      categoryTabs.forEach((tab, idx) => {
        context += `  ${idx + 1}. ${tab.title}\n`;
      });
      context += '\n';
    }
    return context;
  }
  static buildMinimalContext(tabs) {
    let context = 'TABS:\n';
    tabs.forEach((tab, idx) => {
      context += `${idx + 1}. ${tab.title}\n`;
    });
    return context;
  }
}
class SessionPool {
  static sessions = new Map();
  static SESSION_TIMEOUT = 5 * 60 * 1000;
  static hashPrompt(prompt) {
    let hash = 0;
    for (let i = 0; i < prompt.length; i++) {
      const char = prompt.charCodeAt(i);
      hash = ((hash << 5) - hash) + char;
      hash = hash & hash;
    }
    return hash;
  }
  static async getSession(intent, systemPrompt) {
    const now = Date.now();
    const promptHash = this.hashPrompt(systemPrompt);
    const sessionKey = intent || 'default';
    const existingSession = this.sessions.get(sessionKey);
    if (existingSession) {
      const { session, timestamp, prevPromptHash } = existingSession;
      if ((now - timestamp) < this.SESSION_TIMEOUT && prevPromptHash === promptHash) {
        console.log(`♻️ Reusing ${sessionKey} session (age: ${Math.floor((now - timestamp) / 1000)}s)`);
        return session;
      }
      try {
        session.destroy();
        console.log(`🗑️ Destroyed expired/changed ${sessionKey} session`);
      } catch (e) {
      }
      this.sessions.delete(sessionKey);
    }
    console.log(`✨ Creating new ${sessionKey} session`);
    console.log(`📝 System prompt preview (first 500 chars):`, systemPrompt.substring(0, 500));
    const LM = self.LanguageModel || globalThis.LanguageModel;
    if (!LM) {
      throw new Error('LanguageModel API not available');
    }
    const newSession = await LM.create({ systemPrompt });
    this.sessions.set(sessionKey, {
      session: newSession,
      timestamp: now,
      prevPromptHash: promptHash
    });
    if (Math.random() < 0.1) {
      this.cleanup();
    }
    return newSession;
  }
  static cleanup() {
    const now = Date.now();
    let cleaned = 0;
    for (const [key, value] of this.sessions.entries()) {
      if ((now - value.timestamp) > this.SESSION_TIMEOUT) {
        try {
          value.session.destroy();
        } catch (e) {
        }
        this.sessions.delete(key);
        cleaned++;
      }
    }
    if (cleaned > 0) {
      console.log(`🧹 Cleaned ${cleaned} expired sessions from pool`);
    }
  }
  static destroyAll() {
    for (const [key, value] of this.sessions.entries()) {
      try {
        value.session.destroy();
      } catch (e) {
      }
    }
    this.sessions.clear();
    console.log('💥 Destroyed all pooled sessions');
  }
}
class TabQueryDispatcher {
  static chatSession = null;
  static sessionCreatedAt = 0;
  static lastPromptHash = null;
  static SESSION_TIMEOUT = 5 * 60 * 1000;
  static async getSession(systemPrompt, intent = null) {
    return await SessionPool.getSession(intent, systemPrompt);
  }
  static async getSessionLegacy(systemPrompt) {
    const now = Date.now();
    const promptHash = SessionPool.hashPrompt(systemPrompt);
    if (this.chatSession && this.lastPromptHash !== null && this.lastPromptHash !== promptHash) {
      try {
        this.chatSession.destroy();
        console.log('🔄 Prompt changed, destroying old session');
      } catch (e) {
      }
      this.chatSession = null;
    }
    if (!this.chatSession) {
      const LM = self.LanguageModel || globalThis.LanguageModel;
      if (!LM) {
        throw new Error('LanguageModel API not available');
      }
      this.chatSession = await LM.create({ systemPrompt });
      this.sessionCreatedAt = now;
      this.lastPromptHash = promptHash;
      console.log('✨ Created new chat session');
    }
    return this.chatSession;
  }
  static destroySession() {
    SessionPool.destroyAll();
    IntentCache.clear();
    if (this.chatSession) {
      try {
        this.chatSession.destroy();
      } catch (e) {
      }
      this.chatSession = null;
    }
  }
  static async dispatch(question, tabs) {
    const startTime = performance.now();
    try {
      console.log('💬 Processing question:', question);
      console.log('📊 Total tabs available:', tabs.length);
      if (tabs.length <= 10) {
        console.log('📑 All tabs:', tabs.map(t => t.title));
      } else {
        console.log(`📑 First 10 of ${tabs.length} tabs:`, tabs.slice(0, 10).map(t => t.title));
      }

      // For simple "which tabs" questions, ALWAYS use unified handler
      const q = question.toLowerCase();
      const isSimpleQuery =
        (q.includes('which') && q.includes('tab')) ||
        (q.includes('what') && q.includes('tab')) ||
        q.includes('show me') ||
        q.includes('find tabs') ||
        q.includes('tabs about') ||
        q.includes('tabs related');

      if (isSimpleQuery) {
        console.log('🧠 Simple tab query detected - using unified AI with ALL tabs');
        const result = await this.handleUnified(question, tabs);
        const totalTime = performance.now() - startTime;
        console.log(`⏱️ Total response time: ${totalTime.toFixed(0)}ms`);
        return result;
      }

      // Only use intent detection for specific actions
      const intentStart = performance.now();
      const intent = await IntentDetector.detectIntent(question);
      const intentTime = performance.now() - intentStart;
      console.log(`⏱️ Intent detection: ${intentTime.toFixed(1)}ms`);

      if (!intent) {
        console.log('🧠 No specific intent - using unified AI with full context');
        const result = await this.handleUnified(question, tabs);
        const totalTime = performance.now() - startTime;
        console.log(`⏱️ Total response time: ${totalTime.toFixed(0)}ms`);
        return result;
      }

      console.log('🎯 Intent:', intent);
      const relevantTabs = this.preFilterTabs(question, tabs);
      console.log('📊 Using', relevantTabs.length, 'tabs');
      let result;
      switch (intent) {
        case IntentDetector.INTENTS.SEARCH:
          // Only use search handler for complex searches, not simple "which tabs" queries
          result = await this.handleUnified(question, tabs);
          break;
        case IntentDetector.INTENTS.SUMMARIZE:
          result = await this.handleSummarize(question, relevantTabs);
          break;
        case IntentDetector.INTENTS.COUNT:
          result = await this.handleCount(question, tabs);
          break;
        case IntentDetector.INTENTS.COMPARE:
          result = await this.handleCompare(question, relevantTabs);
          break;
        case IntentDetector.INTENTS.TRANSLATE:
          result = await this.handleTranslate(question, relevantTabs);
          break;
        case IntentDetector.INTENTS.EXTRACT:
          result = await this.handleExtract(question, relevantTabs);
          break;
        case IntentDetector.INTENTS.LIST:
          result = await this.handleList(question, tabs);
          break;
        case IntentDetector.INTENTS.CATEGORIZE:
          result = await this.handleCategorize(question, tabs);
          break;
        case IntentDetector.INTENTS.RECOMMEND:
          result = await this.handleRecommend(question, tabs);
          break;
        default:
          result = await this.handleSearch(question, relevantTabs);
      }
      const totalTime = performance.now() - startTime;
      console.log(`⏱️ Total response time: ${totalTime.toFixed(0)}ms`);
      return result;
    } catch (error) {
      console.error('❌ Query dispatch failed:', error);
      return {
        success: false,
        error: error.message
      };
    }
  }
  static async handleUnified(question, tabs) {
    try {
      let relevantTabs = this.preFilterTabs(question, tabs).slice(0, 30);
      console.log(`🔍 Unified handler processing ${relevantTabs.length} tabs (filtered from ${tabs.length} total)`);
      console.log('📌 Actual tabs being sent to AI:', relevantTabs.map(t => t.title));

      // IMPORTANT: If no tabs pass filter, use ALL tabs
      if (relevantTabs.length === 0) {
        console.warn('⚠️ No tabs passed filter, using ALL tabs');
        relevantTabs = tabs;
      }
      // Build a comprehensive tab context with REAL content
      const tabsInfo = relevantTabs.map((tab, idx) => {
        const info = {
          number: idx + 1,
          title: tab.title,
          url: tab.url,
          category: tab.category || 'Uncategorized',
          // Use actual content if available, or context if available, or title as fallback
          content: tab.content || (tab.context && tab.context.content) || tab.summary || tab.title
        };

        // Create a proper summary if content is available and different from title
        let contentSummary = '';
        if (info.content && info.content !== tab.title) {
          // Truncate content to first 200 chars for context
          contentSummary = info.content.substring(0, 200).trim();
          if (contentSummary.length >= 200) contentSummary += '...';
        }

        return `Tab ${info.number}: "${info.title}"
   URL: ${info.url}
   Category: ${info.category}${contentSummary ? `\n   Content: ${contentSummary}` : ''}`;
      }).join('\n\n');

      const systemPrompt = `You are a browser tab search assistant. Your ONLY job is to search through the user's ACTUAL open tabs and find relevant ones.

USER'S CURRENTLY OPEN TABS (${relevantTabs.length} tabs):
=====================================
${tabsInfo}
=====================================

CRITICAL INSTRUCTIONS:
1. The list above shows ALL ${relevantTabs.length} of the user's currently open browser tabs
2. You MUST search through these specific tabs when answering questions
3. Look for matches in: titles, URLs, categories, and content snippets
4. BE INCLUSIVE - if a tab might be related, include it

MATCHING EXAMPLES:
- If asked "Which tabs are about JavaScript?" and you see "javascript fundamentals - Google Search" → YES, include it!
- If asked "Which tabs are about Medx?" and you see "MedX - Learning Platform" → YES, include it!
- If asked about programming and you see GitHub, Stack Overflow, React → YES, include them!

RESPONSE FORMAT:
✅ When you find matching tabs:
   "I found [N] tab(s) about [topic]: Tab [X]: '[title]', Tab [Y]: '[title]'..."

❌ When NO tabs match:
   "None of your ${relevantTabs.length} open tabs appear to be about [topic]"

ABSOLUTELY FORBIDDEN:
- DO NOT say "I cannot tell you" or "I don't have access" - the tabs are listed above!
- DO NOT suggest external websites not in the list above
- DO NOT give general advice about topics
- DO NOT ignore tabs that clearly match the query

Remember: You are searching through the ${relevantTabs.length} specific tabs listed above, NOT the general internet.`;

      // Debug: Log what we're sending to AI
      console.log('🔍 Tab context being sent to AI:');
      console.log(`  - Total tabs: ${relevantTabs.length}`);
      console.log(`  - Question: "${question}"`);
      console.log(`  - System prompt length: ${systemPrompt.length} chars`);
      console.log(`  - Tabs info included: ${tabsInfo.split('\n').length} lines`);

      // Log first few tabs to verify they're included
      relevantTabs.slice(0, 5).forEach((tab, idx) => {
        console.log(`  Tab ${idx + 1}: "${tab.title}"`);
        if (tab.url) console.log(`    URL: ${tab.url}`);
        if (tab.category) console.log(`    Category: ${tab.category}`);
      });
      if (relevantTabs.length > 5) {
        console.log(`  ... and ${relevantTabs.length - 5} more tabs`);
      }

      // Verify the tabs are actually in the prompt
      const tabCheck = tabsInfo.includes(relevantTabs[0]?.title);
      console.log(`  ✅ Tabs data verified in prompt: ${tabCheck}`);

      // Log if specific keywords are in tabs
      const q = question.toLowerCase();
      if (q.includes('javascript') || q.includes('js')) {
        const jsTabs = relevantTabs.filter(t =>
          t.title.toLowerCase().includes('javascript') ||
          t.title.toLowerCase().includes('js') ||
          t.url.toLowerCase().includes('javascript')
        );
        console.log(`  🎯 JavaScript-related tabs found: ${jsTabs.length}`);
        if (jsTabs.length > 0) {
          console.log(`    - Examples:`, jsTabs.slice(0, 3).map(t => t.title));
        }
      }

      // Try creating a fresh session without systemPrompt
      const LM = self.LanguageModel || globalThis.LanguageModel;
      if (!LM) {
        throw new Error('LanguageModel API not available');
      }

      console.log('🆕 Creating fresh session without systemPrompt - will pass everything in user prompt');
      const session = await LM.create({
        temperature: 0.3,
        topK: 3
      });

      // Send the question WITH the tabs included in the prompt itself
      const promptToAI = `I have ${relevantTabs.length} browser tabs open. Here they are:

${tabsInfo}

USER QUESTION: ${question}

Please search through these ${relevantTabs.length} specific tabs above and tell me which ones are about the topic in the question. Do NOT ask for the tabs - they are listed above. Do NOT give general advice. ONLY talk about the tabs shown above.`;

      console.log('📨 Sending prompt to AI with tabs included directly');
      const answer = await session.prompt(promptToAI);

      console.log('🤖 AI Response:', answer.substring(0, 200) + (answer.length > 200 ? '...' : ''));
      const citations = [];
      const answerLower = answer.toLowerCase();
      const answerWords = new Set(answerLower.match(/\b\w{4,}\b/g) || []);
      const scoredTabs = [];
      for (const tab of relevantTabs.slice(0, 10)) {
        let score = 0;
        const titleWords = tab.title.toLowerCase().match(/\b\w{4,}\b/g) || [];
        for (const word of titleWords) {
          if (answerWords.has(word)) {
            score++;
          }
        }
        if (score > 0) {
          scoredTabs.push({ tab, score });
        }
      }
      scoredTabs
        .sort((a, b) => b.score - a.score)
        .slice(0, 3)
        .forEach(item => citations.push(item.tab));
      return {
        success: true,
        answer: answer,
        citations: citations,
        intent: 'unified'
      };
    } catch (error) {
      console.error('Unified handler failed:', error);
      return {
        success: false,
        error: 'Failed to process your question'
      };
    }
  }
  static preFilterTabs(question, tabs) {
    // For AI queries, send ALL tabs up to 50 tabs
    // Let the AI do the filtering based on the actual content
    if (tabs.length <= 50) {
      console.log(`📊 Sending all ${tabs.length} tabs to AI (no pre-filtering)`);
      return tabs;
    }

    // Only for 50+ tabs, do minimal filtering based on keywords
    const q = question.toLowerCase();
    const words = q.match(/\b\w{3,}\b/g) || [];

    // Remove common words that shouldn't be used for filtering
    const stopWords = ['which', 'what', 'tabs', 'about', 'that', 'have', 'with', 'from', 'this', 'these', 'those', 'where', 'when', 'show', 'find', 'tell'];
    const meaningfulWords = words.filter(word => !stopWords.includes(word));

    if (meaningfulWords.length === 0) {
      console.log(`📊 No meaningful keywords, sending all ${tabs.length} tabs`);
      return tabs;
    }

    // Do loose keyword matching - include tab if ANY keyword matches
    const filtered = tabs.filter(tab => {
      const text = `${tab.title} ${tab.url} ${tab.category || ''} ${tab.summary || ''}`.toLowerCase();
      return meaningfulWords.some(word => text.includes(word));
    });

    // If filtering removed too many tabs, return all tabs
    if (filtered.length === 0 || filtered.length < 5) {
      console.log(`⚠️ Pre-filter too aggressive (${filtered.length} matches), sending all ${tabs.length} tabs instead`);
      return tabs;
    }

    console.log(`📊 Pre-filtered to ${filtered.length} tabs from ${tabs.length} (keywords: ${meaningfulWords.join(', ')})`);
    return filtered;
  }
  static async handleSearch(question, tabs) {
    try {
      if (!tabs || tabs.length === 0) {
        return {
          success: true,
          answer: "No open tabs found to search through.",
          citations: []
        };
      }
      const context = TabContextBuilder.buildSearchContext(tabs, question);
      const systemPrompt = `You are a tab searcher. You can ONLY see these specific browser tabs:
${context}
ABSOLUTE RULES:
1. ONLY talk about the tabs listed above - these are the user's actual open tabs
2. NEVER suggest general websites (Mayo Clinic, WebMD, etc.) - only the tabs above
3. If no tabs match, say "No tabs found about [topic]" or "None of your open tabs contain [topic]"
4. NEVER give advice about where to find information on the internet
5. Be extremely literal - if they ask about "pediatry", search for that exact word
FORBIDDEN PHRASES:
❌ "You might find..."
❌ "Try looking at [website]..."
❌ "Here are some popular websites..."
❌ "I recommend checking..."
❌ "You could visit..."
REQUIRED RESPONSES:
✅ "I found tab [3]: pediatry - Google Search"
✅ "No tabs about pediatrics found in your open tabs"
✅ "Your MedX tab [1] might contain medical information"
ANSWER BRIEFLY. ONLY REFERENCE THE TABS LISTED ABOVE.`;
      const session = await this.getSession(systemPrompt, 'search');
      let answer = await session.prompt(question);
      // Safety check - if AI still asks for tabs, replace the response
      const badPhrases = ['please share', 'i need access', 'provide me', 'paste the url', 'send me'];
      const answerLowerCheck = answer.toLowerCase();
      if (badPhrases.some(phrase => answerLowerCheck.includes(phrase))) {
        console.warn('⚠️ AI asked for tabs in search despite instructions. Replacing response.');
        if (tabs.length > 0) {
          answer = `Based on your open tabs, I found: ${tabs.slice(0, 3).map((t, i) => `[${i+1}] ${t.title}`).join(', ')}`;
        } else {
          answer = "No tabs found matching your search.";
        }
      }
      return {
        success: true,
        answer: answer,
        citations: tabs.slice(0, 5) // Top 5 relevant tabs
      };
    } catch (error) {
      console.error('Search handler failed:', error);
      throw error;
    }
  }
  static async handleSummarize(question, tabs) {
    try {
      // Debug log to see what tabs we're working with
      console.log(`📝 Summarizing ${tabs.length} tabs`);
      console.log('Sample tabs for summarization:', tabs.slice(0, 3).map(t => t.title));
      let relevantTabs = tabs;
      const q = question.toLowerCase();
      if (q.includes('shopping')) {
        relevantTabs = tabs.filter(t =>
          t.category?.toLowerCase() === 'shopping' ||
          t.title?.toLowerCase().includes('shop') ||
          t.title?.toLowerCase().includes('cart') ||
          t.title?.toLowerCase().includes('amazon') ||
          t.title?.toLowerCase().includes('ebay')
        );
        if (relevantTabs.length === 0) {
          return {
            success: true,
            answer: "You don't have any shopping tabs open right now.",
            citations: []
          };
        }
      }
      const summaryContext = TabContextBuilder.buildSummaryContext(relevantTabs);
      const systemPrompt = `CRITICAL: You ALREADY HAVE ACCESS to these tabs. DO NOT ask for them.
HERE ARE THE TABS TO SUMMARIZE:
${summaryContext}
YOUR TASK: Summarize the tabs listed above.
ABSOLUTE REQUIREMENTS:
1. START your response with what you see (e.g., "Looking at your X shopping tabs...")
2. NEVER use these phrases:
   - "Please share"
   - "I need access"
   - "provide me"
   - "paste the URLs"
   - "send me the links"
3. ONLY summarize the tabs shown above
4. If no tabs match the category, say "You don't have any [category] tabs open"
Example good response:
"Looking at your 3 shopping tabs, I can see you're browsing Amazon for laptops, checking eBay for electronics, and have a cart open at Best Buy. You appear to be comparing prices for tech products."
NOW SUMMARIZE THE TABS ABOVE. Be specific and mention actual tab titles.`;
      const session = await this.getSession(systemPrompt, 'summarize');
      let answer = await session.prompt(question);
      const badPhrases = ['please share', 'i need access', 'provide me', 'paste the url', 'send me', 'can you share'];
      const answerLowerCheck = answer.toLowerCase();
      if (badPhrases.some(phrase => answerLowerCheck.includes(phrase))) {
        console.warn('⚠️ AI asked for tabs in summarize despite instructions. Replacing response.');
        if (relevantTabs.length > 0) {
          const categories = [...new Set(relevantTabs.map(t => t.category || 'Other'))];
          answer = `Looking at your ${relevantTabs.length} ${q.includes('shopping') ? 'shopping' : ''} tabs, you have tabs in these categories: ${categories.join(', ')}. `;
          answer += `Specific tabs include: ${relevantTabs.slice(0, 3).map(t => t.title).join(', ')}.`;
        } else {
          answer = `You don't have any ${q.includes('shopping') ? 'shopping' : ''} tabs open right now.`;
        }
      }
      return {
        success: true,
        answer: answer,
        citations: relevantTabs.slice(0, 5)
      };
    } catch (error) {
      console.error('Summarize handler failed:', error);
      throw error;
    }
  }
  static async handleCount(question, tabs) {
    try {
      const context = TabContextBuilder.buildCountContext(tabs);
      const systemPrompt = `You are a browser tab counter. The user has given you COMPLETE ACCESS to all their tabs.
${context}
CRITICAL RULES:
1. ALL tab counts are ALREADY PROVIDED ABOVE
2. NEVER ask for more information - you have everything
3. Answer with specific numbers from the data above
4. Include category breakdowns when relevant
WRONG: ❌ "I need access to count your tabs"
CORRECT: ✅ "You have 15 total tabs: Work (5), Shopping (3), Entertainment (7)"
ANSWER NOW using the data above.`;
      const session = await this.getSession(systemPrompt, 'count');
      const answer = await session.prompt(question);
      return {
        success: true,
        answer: answer,
        citations: []
      };
    } catch (error) {
      console.error('Count handler failed:', error);
      throw error;
    }
  }
  static async handleCompare(question, tabs) {
    try {
      // Limit to reasonable number for comparison
      const tabsToCompare = tabs.slice(0, 5);
      const context = TabContextBuilder.buildComparisonContext(tabsToCompare);
      const systemPrompt = `You are comparing browser tabs for the user.
${context}
Compare the tabs based on the user's question. Highlight:
- Key similarities and differences
- Pros and cons if applicable
- Which might be more relevant for specific purposes`;
      const session = await this.getSession(systemPrompt, 'compare');
      const answer = await session.prompt(question);
      return {
        success: true,
        answer: answer,
        citations: tabsToCompare
      };
    } catch (error) {
      console.error('Compare handler failed:', error);
      throw error;
    }
  }
  static async handleTranslate(question, tabs) {
    try {
      const langMatch = question.match(/in (english|spanish|french|german|arabic|chinese|japanese)/i);
      const targetLang = langMatch ? langMatch[1] : 'English';
      const context = TabContextBuilder.buildMinimalContext(tabs);
      const systemPrompt = `You are translating information about the user's browser tabs to ${targetLang}.
${context}
Translate the requested information to ${targetLang}.`;
      const session = await this.getSession(systemPrompt, 'translate');
      const answer = await session.prompt(question);
      return {
        success: true,
        answer: answer,
        citations: tabs.slice(0, 3)
      };
    } catch (error) {
      console.error('Translate handler failed:', error);
      throw error;
    }
  }
  static async handleExtract(question, tabs) {
    try {
      const context = TabContextBuilder.buildSearchContext(tabs, question);
      const systemPrompt = `You are extracting specific information from the user's browser tabs.
${context}
Extract the requested information and present it clearly. Format as a list if extracting multiple items.`;
      const session = await this.getSession(systemPrompt, 'extract');
      const answer = await session.prompt(question);
      return {
        success: true,
        answer: answer,
        citations: tabs
      };
    } catch (error) {
      console.error('Extract handler failed:', error);
      throw error;
    }
  }
  static async handleList(question, tabs) {
    try {
      const context = TabContextBuilder.buildListContext(tabs);
      const systemPrompt = `You are a tab lister. These are ALL the user's open tabs:
${context}
STRICT RULES:
1. ONLY list the tabs shown above - do NOT suggest other websites
2. If asked about a topic not in the tabs, say "No tabs found about [topic]"
3. NEVER give general internet advice or website recommendations
4. Be literal and exact in your response
ANSWER BRIEFLY. LIST ONLY THE TABS SHOWN ABOVE.`;
      const session = await this.getSession(systemPrompt, 'list');
      const answer = await session.prompt(question);
      return {
        success: true,
        answer: answer,
        citations: tabs.slice(0, 10)
      };
    } catch (error) {
      console.error('List handler failed:', error);
      throw error;
    }
  }
  static async handleCategorize(question, tabs) {
    try {
      const byCategory = {};
      tabs.forEach(tab => {
        const cat = tab.category || 'Other';
        if (!byCategory[cat]) {
          byCategory[cat] = { count: 0, tabs: [] };
        }
        byCategory[cat].count++;
        byCategory[cat].tabs.push(tab);
      });
      let context = 'TAB CATEGORIES:\n\n';
      for (const [category, data] of Object.entries(byCategory)) {
        context += `${category} (${data.count} tabs):\n`;
        data.tabs.slice(0, 3).forEach(tab => {
          context += `  • ${tab.title}\n`;
        });
        if (data.count > 3) {
          context += `  ... and ${data.count - 3} more\n`;
        }
        context += '\n';
      }
      const systemPrompt = `You are a browser tab categorization assistant. You have COMPLETE ACCESS to all tab categories.
${context}
CRITICAL RULES:
1. ALL categories and tab counts are ALREADY PROVIDED ABOVE
2. NEVER ask for more information - you have complete category data
3. Describe the categories using the information above
4. Be specific about what tabs are in each category
WRONG: ❌ "I need access to see your categories"
CORRECT: ✅ "Your tabs are organized into 5 categories: Work (8 tabs), Shopping (3 tabs)..."
DESCRIBE THE CATEGORIES NOW using the data above.`;
      const session = await this.getSession(systemPrompt, 'categorize');
      const answer = await session.prompt(question);
      return {
        success: true,
        answer: answer,
        citations: []
      };
    } catch (error) {
      console.error('Categorize handler failed:', error);
      throw error;
    }
  }
  static async handleRecommend(question, tabs) {
    try {
      // Use WriterManager to generate recommendations
      const context = {
        tabs: tabs.map(tab => ({
          title: tab.title,
          url: tab.url,
          category: tab.category,
          actionType: tab.actionType || 'keep'
        })),
        totalTabs: tabs.length
      };
      const summaryContext = TabContextBuilder.buildSummaryContext(tabs);
      const systemPrompt = `You are helping the user manage their browser tabs by providing recommendations.
${summaryContext}
Based on the tabs, provide helpful recommendations for:
- Which tabs to close (duplicates, inactive, completed tasks)
- Which tabs to keep (active work, important references)
- How to better organize their tabs
- Any cleanup suggestions`;
      const session = await this.getSession(systemPrompt, 'recommend');
      const answer = await session.prompt(question);
      return {
        success: true,
        answer: answer,
        citations: tabs.slice(0, 5)
      };
    } catch (error) {
      console.error('Recommend handler failed:', error);
      throw error;
    }
  }
}
// ==================== MESSAGE HANDLERS FOR RESEARCH FEATURES ====================
// Generate Research Report Handler
async function handleGenerateResearchReport(tabs) {
  try {
    console.log('📊 Generating research report for', tabs.length, 'tabs');
    // Organize tabs by category
    const categorizedTabs = {};
    const topics = new Set();
    tabs.forEach(tab => {
      // Try to detect category (reuse existing categorization if available)
      const category = tab.category || 'Other';
      if (!categorizedTabs[category]) {
        categorizedTabs[category] = [];
      }
      categorizedTabs[category].push(tab);
      // Extract potential topics from title
      const titleWords = tab.title.split(/\s+/).filter(w => w.length > 4);
      titleWords.slice(0, 3).forEach(w => topics.add(w));
    });
    // Build context for AI
    const context = `
Total Tabs: ${tabs.length}
Categories: ${Object.keys(categorizedTabs).join(', ')}
Breakdown:
${Object.entries(categorizedTabs).map(([cat, tabList]) => {
  return `${cat} (${tabList.length} tabs):\n${tabList.slice(0, 5).map(t => `- ${t.title}`).join('\n')}`;
}).join('\n\n')}
Key Topics: ${Array.from(topics).slice(0, 10).join(', ')}
    `.trim();
    // Generate report using Writer API
    const report = await WriterManager.generateReport(context);
    return {
      success: true,
      report: report
    };
  } catch (error) {
    console.error('❌ Report generation failed:', error);
    return {
      success: false,
      error: error.message
    };
  }
}
// Ask About Tabs Handler (RAG-like Q&A)
async function handleAskAboutTabs(question, tabs) {
  try {
    // Ensure ALL tabs have proper data for AI to search through
    console.log(`📋 Processing ${tabs.length} tabs for AI query: "${question}"`);

    // Try to enrich with stored analysis, but don't rely on it
    let tabsWithContext = tabs;
    try {
      const data = await chrome.storage.local.get(['lastAnalysis', 'backgroundCategories']);
      const analyzedMap = new Map();

      // Collect any available analyzed data
      if (data.lastAnalysis?.tabs && typeof data.lastAnalysis.tabs === 'object') {
        for (const [category, categoryTabs] of Object.entries(data.lastAnalysis.tabs)) {
          if (Array.isArray(categoryTabs)) {
            categoryTabs.forEach(tab => {
              if (tab?.url) {
                analyzedMap.set(tab.url, { ...tab, category });
              }
            });
          }
        }
      }

      // Enrich tabs with available data, but ensure ALL tabs are included
      tabsWithContext = tabs.map((tab, index) => {
        const analyzed = analyzedMap.get(tab.url);

        // Always include the tab with at least basic info
        const enrichedTab = {
          ...tab,
          // Use analyzed data if available, otherwise use defaults
          category: analyzed?.category || getObviousCategory(tab.url) || 'Other',
          summary: analyzed?.summary || tab.title,
          content: analyzed?.content || tab.title,
          // Ensure critical fields are present
          id: tab.id,
          title: tab.title,
          url: tab.url,
          index: index + 1  // Add index for easy reference
        };

        return enrichedTab;
      });

      console.log(`✅ Enriched ${tabs.length} tabs - ALL tabs included`);

      // Debug: Show what we're sending
      console.log('🔍 Sample tabs being sent to AI:');
      tabsWithContext.slice(0, 3).forEach(tab => {
        console.log(`  - Tab ${tab.index}: "${tab.title}" [${tab.category}]`);
      });

    } catch (e) {
      console.warn('Could not enrich tabs, using raw data:', e);
      // Even if enrichment fails, ensure all tabs have basic structure
      tabsWithContext = tabs.map((tab, index) => ({
        ...tab,
        category: getObviousCategory(tab.url) || 'Other',
        summary: tab.title,
        content: tab.title,
        index: index + 1
      }));
    }
    if (!tabsWithContext || tabsWithContext.length === 0) {
      console.warn('⚠️ No tabs provided to AI - using fallback');
      return {
        success: true,
        answer: "I don't have access to any open tabs right now. Please try refreshing the extension.",
        citations: []
      };
    }

    console.log(`📋 Dispatching ${tabsWithContext.length} tabs to AI for question: "${question}"`);
    const result = await TabQueryDispatcher.dispatch(question, tabsWithContext);
    if (result.success && result.citations) {
      result.citations = result.citations.map(tab => ({
        id: tab.id,
        title: tab.title,
        url: tab.url,
        favIconUrl: tab.favIconUrl,
        category: tab.category
      }));
    }
    return result;
  } catch (error) {
    console.error('❌ Q&A failed:', error);
    return {
      success: false,
      error: error.message
    };
  }
}
async function findSimilarTabs(targetTab, allTabs) {
  try {
    const targetUrl = new URL(targetTab.url);
    const targetDomain = targetUrl.hostname;
    const targetTitle = targetTab.title.toLowerCase();
    const similar = allTabs.filter(tab => {
      if (tab.id === targetTab.id) return false;
      try {
        const tabUrl = new URL(tab.url);
        const tabDomain = tabUrl.hostname;
        const tabTitle = tab.title.toLowerCase();
        if (tabDomain === targetDomain) return true;
        const targetWords = targetTitle.split(/\s+/).filter(w => w.length > 4);
        const tabWords = tabTitle.split(/\s+/).filter(w => w.length > 4);
        const commonWords = targetWords.filter(w => tabWords.includes(w));
        return commonWords.length >= 2;
      } catch (e) {
        return false;
      }
    });
    return similar.slice(0, 5);
  } catch (error) {
    console.error('Find similar tabs failed:', error);
    return [];
  }
}
async function extractAndSaveInfo(tab, selectionText = null) {
  try {
    let infoToSave = {
      timestamp: Date.now(),
      tabTitle: tab.title,
      tabUrl: tab.url,
      type: selectionText ? 'selection' : 'page'
    };
    if (selectionText) {
      infoToSave.content = selectionText;
    } else {
      const url = tab.url || '';
      const isProtectedPage = url.startsWith('chrome://') ||
                              url.startsWith('chrome-extension://') ||
                              url.startsWith('edge://') ||
                              url.startsWith('about:') ||
                              url.startsWith('view-source:') ||
                              url.startsWith('data:') ||
                              url === '';
      if (isProtectedPage) {
        console.log('⚠️ Protected page, using title only:', url);
        infoToSave.content = tab.title;
        infoToSave.note = 'Content extraction not available for this page type';
      } else {
        try {
          const results = await chrome.scripting.executeScript({
            target: { tabId: tab.id },
            function: () => {
              const codeBlocks = Array.from(document.querySelectorAll('code, pre')).map(el => el.textContent);
              const headings = Array.from(document.querySelectorAll('h1, h2, h3')).map(el => el.textContent);
              return {
                codeBlocks: codeBlocks.slice(0, 5),
                headings: headings.slice(0, 10),
                summary: document.body.innerText?.substring(0, 500)
              };
            }
          });
          infoToSave.extracted = results[0]?.result;
        } catch (scriptError) {
          console.warn('⚠️ Could not extract page content (permission denied), using title only');
          console.warn('Error:', scriptError.message);
          infoToSave.content = tab.title;
          infoToSave.note = 'Content extraction blocked - page may require additional permissions';
        }
      }
    }
    const data = await chrome.storage.local.get(['knowledgeBase']);
    const knowledgeBase = data.knowledgeBase || [];
    knowledgeBase.push(infoToSave);
    const trimmedKB = knowledgeBase.slice(-100);
    await chrome.storage.local.set({ knowledgeBase: trimmedKB });
    console.log('💾 Saved to Knowledge Base:', infoToSave);
    return true;
  } catch (error) {
    console.error('Extract and save failed:', error);
    throw error;
  }
}
chrome.runtime.onStartup.addListener(async () => {
  await TranslationManager.initialize();
  await WriterManager.initialize();
  await RewriterManager.initialize();
});