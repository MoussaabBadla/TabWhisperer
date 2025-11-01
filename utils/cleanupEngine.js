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
      if (typeof ai === 'undefined' || !ai.languageModel) {
        return null;
      }
      const session = await ai.languageModel.create();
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
if (typeof module !== 'undefined' && module.exports) {
  module.exports = CleanupEngine;
}