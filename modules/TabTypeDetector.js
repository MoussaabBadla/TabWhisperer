const TabTypeDetector = {
  patterns: {
    searchResults: [
      'google.com/search',
      'google.*/search',
      'bing.com/search',
      'duckduckgo.com/?q=',
      'yahoo.com/search',
      'baidu.com/s?',
      'yandex.com/search',
      'ecosia.org/search',
      'startpage.com/search',
      'qwant.com/?q='
    ],
    translators: [
      'translate.google.com',
      'translate.google.*',
      'deepl.com/translator',
      'reverso.net/translation',
      'bing.com/translator',
      'yandex.com/translate',
      'translate.yandex.com'
    ],
    socialMedia: [
      'facebook.com',
      'fb.com',
      'twitter.com',
      'x.com',
      'instagram.com',
      'reddit.com',
      'linkedin.com',
      'tiktok.com',
      'snapchat.com',
      'pinterest.com',
      'tumblr.com',
      'vk.com',
      'weibo.com',
      'whatsapp.com/web'
    ],
    videoEntertainment: [
      'youtube.com',
      'youtu.be',
      'netflix.com',
      'twitch.tv',
      'vimeo.com',
      'dailymotion.com',
      'hulu.com',
      'disneyplus.com',
      'primevideo.com',
      'crunchyroll.com',
      'spotify.com',
      'soundcloud.com',
      'music.youtube.com',
      'music.apple.com',
      'pandora.com'
    ]
  },
  detectType(url) {
    if (!url || typeof url !== 'string') {
      return { type: 'unknown', confidence: 0, subType: null };
    }
    const urlLower = url.toLowerCase();
    for (const pattern of this.patterns.searchResults) {
      if (this.matchPattern(urlLower, pattern)) {
        return {
          type: 'searchResult',
          confidence: 0.95,
          subType: this.getSearchEngine(urlLower),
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
          subType: this.getTranslatorService(urlLower),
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
          subType: this.getSocialPlatform(urlLower),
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
          subType: this.getEntertainmentPlatform(urlLower),
          recommendedAction: 'suspend',
          defaultTimeout: 60
        };
      }
    }
    return {
      type: 'regular',
      confidence: 0,
      subType: null,
      recommendedAction: 'keep',
      defaultTimeout: null
    };
  },
  matchPattern(url, pattern) {
    const regexPattern = pattern
      .replace(/\./g, '\\.')
      .replace(/\*/g, '[^/]*')
      .replace(/\?/g, '\\?');
    const regex = new RegExp(regexPattern, 'i');
    return regex.test(url);
  },
  getSearchEngine(url) {
    if (url.includes('google')) return 'Google';
    if (url.includes('bing')) return 'Bing';
    if (url.includes('duckduckgo')) return 'DuckDuckGo';
    if (url.includes('yahoo')) return 'Yahoo';
    if (url.includes('baidu')) return 'Baidu';
    if (url.includes('yandex')) return 'Yandex';
    if (url.includes('ecosia')) return 'Ecosia';
    if (url.includes('startpage')) return 'Startpage';
    if (url.includes('qwant')) return 'Qwant';
    return 'Unknown';
  },
  getTranslatorService(url) {
    if (url.includes('google')) return 'Google Translate';
    if (url.includes('deepl')) return 'DeepL';
    if (url.includes('reverso')) return 'Reverso';
    if (url.includes('bing')) return 'Bing Translator';
    if (url.includes('yandex')) return 'Yandex Translate';
    return 'Unknown';
  },
  getSocialPlatform(url) {
    if (url.includes('facebook') || url.includes('fb.com')) return 'Facebook';
    if (url.includes('twitter') || url.includes('x.com')) return 'Twitter/X';
    if (url.includes('instagram')) return 'Instagram';
    if (url.includes('reddit')) return 'Reddit';
    if (url.includes('linkedin')) return 'LinkedIn';
    if (url.includes('tiktok')) return 'TikTok';
    if (url.includes('snapchat')) return 'Snapchat';
    if (url.includes('pinterest')) return 'Pinterest';
    if (url.includes('tumblr')) return 'Tumblr';
    if (url.includes('vk.com')) return 'VK';
    if (url.includes('weibo')) return 'Weibo';
    if (url.includes('whatsapp')) return 'WhatsApp Web';
    return 'Unknown';
  },
  getEntertainmentPlatform(url) {
    if (url.includes('youtube') || url.includes('youtu.be')) return 'YouTube';
    if (url.includes('netflix')) return 'Netflix';
    if (url.includes('twitch')) return 'Twitch';
    if (url.includes('vimeo')) return 'Vimeo';
    if (url.includes('dailymotion')) return 'Dailymotion';
    if (url.includes('hulu')) return 'Hulu';
    if (url.includes('disneyplus')) return 'Disney+';
    if (url.includes('primevideo')) return 'Prime Video';
    if (url.includes('crunchyroll')) return 'Crunchyroll';
    if (url.includes('spotify')) return 'Spotify';
    if (url.includes('soundcloud')) return 'SoundCloud';
    if (url.includes('music.youtube')) return 'YouTube Music';
    if (url.includes('music.apple')) return 'Apple Music';
    if (url.includes('pandora')) return 'Pandora';
    return 'Unknown';
  },
  detectBatch(tabs) {
    return tabs.map(tab => ({
      ...tab,
      detectedType: this.detectType(tab.url)
    }));
  },
  getTypeDescription(type) {
    const descriptions = {
      searchResult: 'Search Result - Often temporary after finding what you need',
      translator: 'Translator - Usually one-time use',
      socialMedia: 'Social Media - Can be time-consuming',
      videoEntertainment: 'Video/Entertainment - Uses significant memory',
      regular: 'Regular Tab',
      unknown: 'Unknown Type'
    };
    return descriptions[type] || 'Unknown Type';
  },
  getTypeIcon(type) {
    const icons = {
      searchResult: '🔍',
      translator: '🌐',
      socialMedia: '💬',
      videoEntertainment: '🎬',
      regular: '📄',
      unknown: '❓'
    };
    return icons[type] || '📄';
  },
  shouldAutoClean(tab, tabAge, settings = {}) {
    const detection = this.detectType(tab.url);
    if (detection.type === 'regular' || detection.type === 'unknown') {
      return { shouldClean: false, reason: null, action: null };
    }
    const typeSettings = settings.tabTypeRules?.[detection.type];
    if (!typeSettings || !typeSettings.enabled) {
      return { shouldClean: false, reason: 'Auto-cleanup disabled for this type', action: null };
    }
    const timeout = typeSettings.afterMinutes || detection.defaultTimeout;
    if (tabAge >= timeout) {
      return {
        shouldClean: true,
        reason: `${this.getTypeDescription(detection.type)} - inactive for ${tabAge} minutes`,
        action: typeSettings.action || detection.recommendedAction,
        detectedType: detection
      };
    }
    return { shouldClean: false, reason: null, action: null };
  },
  addCustomPattern(type, pattern) {
    if (this.patterns[type] && !this.patterns[type].includes(pattern)) {
      this.patterns[type].push(pattern);
      return true;
    }
    return false;
  },
  getTypeStatistics(tabs) {
    const stats = {
      searchResult: 0,
      translator: 0,
      socialMedia: 0,
      videoEntertainment: 0,
      regular: 0,
      unknown: 0
    };
    tabs.forEach(tab => {
      const detection = this.detectType(tab.url);
      stats[detection.type] = (stats[detection.type] || 0) + 1;
    });
    return stats;
  }
};
if (typeof module !== 'undefined' && module.exports) {
  module.exports = TabTypeDetector;
}