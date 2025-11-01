const SummarizationManager = {
  async isAvailable() {
    if (!('ai' in self)) {
      return false;
    }
    if (!('summarizer' in self.ai)) {
      return false;
    }
    try {
      const availability = await self.ai.summarizer.capabilities();
      return availability && availability.available === 'readily';
    } catch (error) {
      console.warn('Summarization API check failed:', error);
      return false;
    }
  },
  async createSummarizer() {
    try {
      if (!(await this.isAvailable())) {
        throw new Error('Summarization API not available');
      }
      const summarizer = await self.ai.summarizer.create({
        type: 'tl;dr',
        format: 'plain-text',
        length: 'short'
      });
      return summarizer;
    } catch (error) {
      console.error('Failed to create summarizer:', error);
      throw error;
    }
  },
  async summarize(content, options = {}) {
    const {
      maxLength = 500,
      fallbackToTitle = true,
      title = ''
    } = options;
    try {
      if (!content || typeof content !== 'string') {
        throw new Error('Invalid content for summarization');
      }
      const trimmedContent = content.substring(0, maxLength).trim();
      if (trimmedContent.length < 50) {
        return fallbackToTitle && title ? title : trimmedContent;
      }
      const summarizer = await this.createSummarizer();
      const summary = await summarizer.summarize(trimmedContent);
      summarizer.destroy();
      if (!summary || summary.trim().length === 0) {
        return fallbackToTitle && title ? title : trimmedContent.substring(0, 100);
      }
      return summary.trim();
    } catch (error) {
      console.error('Summarization failed:', error);
      if (fallbackToTitle && title) {
        return title;
      }
      return content.substring(0, 100) + '...';
    }
  },
  async summarizeBatch(tabs, onProgress = null) {
    const results = [];
    let completed = 0;
    for (const tab of tabs) {
      try {
        const summary = await this.summarize(tab.content || tab.title, {
          maxLength: 500,
          fallbackToTitle: true,
          title: tab.title
        });
        results.push({
          tabId: tab.id,
          success: true,
          summary: summary
        });
      } catch (error) {
        console.error(`Failed to summarize tab ${tab.id}:`, error);
        results.push({
          tabId: tab.id,
          success: false,
          error: error.message,
          summary: tab.title
        });
      }
      completed++;
      if (onProgress) {
        onProgress(completed, tabs.length);
      }
    }
    return results;
  },
  async getStatusMessage() {
    const available = await this.isAvailable();
    if (!available) {
      return {
        available: false,
        message: 'Summarization API is not available. Make sure you\'re using Chrome 129+ with AI features enabled.',
        instructions: 'Visit chrome://flags and enable "Summarization API for Gemini Nano"'
      };
    }
    return {
      available: true,
      message: 'Summarization API is ready',
      instructions: null
    };
  }
};
if (typeof module !== 'undefined' && module.exports) {
  module.exports = SummarizationManager;
}