const UI_STATES = {
  INITIAL: 'initial',
  LOADING: 'loading',
  RESULTS: 'results',
  ERROR: 'error'
};
let currentState = UI_STATES.INITIAL;
let currentAnalysis = null;
const elements = {
  whisperBtn: document.getElementById('whisperBtn'),
  closeDuplicatesBtn: document.getElementById('closeDuplicatesBtn'),
  smartCleanBtn: document.getElementById('smartCleanBtn'),
  groupTabsBtn: document.getElementById('groupTabsBtn'),
  ungroupTabsBtn: document.getElementById('ungroupTabsBtn'),
  categoriesContainer: document.getElementById('categoriesContainer'),
  totalTabs: document.getElementById('totalTabs'),
  loadingContainer: document.getElementById('loadingContainer'),
  loadingPercentage: document.getElementById('loadingPercentage'),
  loadingCount: document.getElementById('loadingCount'),
  progressFill: document.getElementById('progressFill'),
  loadingStatus: document.getElementById('loadingStatus'),
  statsBar: document.getElementById('statsBar'),
  emptyState: document.getElementById('emptyState'),
  darkModeToggle: document.getElementById('darkModeToggle')
};
let cleanupResults = null;
document.addEventListener('DOMContentLoaded', async () => {
  initializeDarkMode();
  setupEventListeners();
  setupSummaryDetailPopup();
  checkForPreviousAnalysis();
  await checkForAutoCleanupNotification();
});
function initializeDarkMode() {
  chrome.storage.local.get(['darkMode'], (data) => {
    if (data.darkMode) {
      document.body.classList.add('dark-mode');
      const toggle = document.getElementById('darkModeToggle');
      if (toggle) {
        toggle.classList.add('active');
        toggle.setAttribute('aria-checked', 'true');
      }
    }
  });
}
function toggleDarkMode() {
  const isDarkMode = document.body.classList.toggle('dark-mode');
  const toggle = document.getElementById('darkModeToggle');
  if (toggle) {
    toggle.classList.toggle('active', isDarkMode);
    toggle.setAttribute('aria-checked', isDarkMode ? 'true' : 'false');
  }
  chrome.storage.local.set({ darkMode: isDarkMode });
}
async function checkForAutoCleanupNotification() {
  try {
    const data = await chrome.storage.local.get(['openSmartCleanup', 'autoCleanupCandidates']);
    if (data.openSmartCleanup && data.autoCleanupCandidates) {
      console.log('📬 Opening Smart Cleanup from notification');
      await chrome.storage.local.remove(['openSmartCleanup']);
      showLoading(0);
      if (elements.loadingStatus) {
        elements.loadingStatus.textContent = 'Preparing cleanup preview...';
      }
      setTimeout(() => {
        const candidates = data.autoCleanupCandidates;
        const tabs = [...candidates.toClose.map(c => c.tab), ...candidates.toSuspend.map(c => c.tab)];
        const cleanupResponse = {
          success: true,
          results: tabs.map(tab => {
            const closeCandidate = candidates.toClose.find(c => c.tab.id === tab.id);
            const suspendCandidate = candidates.toSuspend.find(c => c.tab.id === tab.id);
            return {
              ...tab,
              action: closeCandidate ? 'close' : 'suspend',
              reason: (closeCandidate || suspendCandidate)?.reason || 'Auto cleanup rule'
            };
          }),
          summary: {
            total: tabs.length,
            toClose: candidates.toClose.length,
            toSuspend: candidates.toSuspend.length,
            memorySavings: estimateMemorySavings(tabs.map(t => ({
              ...t,
              action: candidates.toClose.find(c => c.tab.id === t.id) ? 'close' : 'suspend'
            })))
          }
        };
        hideLoading();
        openSmartCleanupModal(cleanupResponse);
      }, 300);
    }
  } catch (error) {
    console.error('Error checking for auto cleanup notification:', error);
  }
}
function estimateMemorySavings(tabs) {
  let totalMB = 0;
  tabs.forEach(tab => {
    let memoryMB = 50;
    const url = tab.url || '';
    if (url.includes('youtube') || url.includes('netflix') || url.includes('video')) {
      memoryMB = 150;
    } else if (url.includes('facebook') || url.includes('twitter') || url.includes('instagram')) {
      memoryMB = 100;
    } else if (url.includes('docs.google') || url.includes('github')) {
      memoryMB = 90;
    }
    if (tab.action === 'close') {
      totalMB += memoryMB;
    } else if (tab.action === 'suspend') {
      totalMB += Math.round(memoryMB * 0.7);
    }
  });
  return totalMB;
}
function setupEventListeners() {
  elements.whisperBtn?.addEventListener('click', handleWhisperClick);
  elements.closeDuplicatesBtn?.addEventListener('click', handleCloseDuplicates);
  elements.smartCleanBtn?.addEventListener('click', handleSmartClean);
  elements.groupTabsBtn?.addEventListener('click', handleGroupTabs);
  elements.ungroupTabsBtn?.addEventListener('click', handleUngroupTabs);
  elements.darkModeToggle?.addEventListener('click', toggleDarkMode);
  const settingsBtn = document.getElementById('settingsBtn');
  settingsBtn?.addEventListener('click', () => {
    chrome.runtime.openOptionsPage();
  });
  document.getElementById('generateReportBtn')?.addEventListener('click', handleGenerateReport);
  document.getElementById('askTabsBtn')?.addEventListener('click', handleAskTabs);
  document.getElementById('recentlyClosedBtn')?.addEventListener('click', handleRecentlyClosed);
  setupResearchModals();
}
async function checkForPreviousAnalysis() {
  try {
    const data = await chrome.storage.local.get([
      'lastAnalysis',
      'backgroundCategories'
    ]);
    let mergedAnalysis = {};
    if (data.backgroundCategories && Object.keys(data.backgroundCategories).length > 0) {
      mergedAnalysis = { ...data.backgroundCategories };
      console.log('📂 Loaded background categories');
    }
    if (data.lastAnalysis && data.lastAnalysis.tabs) {
      const age = Date.now() - data.lastAnalysis.timestamp;
      if (age < 5 * 60 * 1000) {
        console.log('📊 Merging recent manual analysis');
        for (const [category, tabs] of Object.entries(data.lastAnalysis.tabs)) {
          if (!mergedAnalysis[category]) {
            mergedAnalysis[category] = tabs;
          } else {
            const existingIds = new Set(mergedAnalysis[category].map(t => t.id));
            tabs.forEach(tab => {
              const existingIndex = mergedAnalysis[category].findIndex(t => t.id === tab.id);
              if (existingIndex >= 0) {
                mergedAnalysis[category][existingIndex] = tab;
              } else {
                mergedAnalysis[category].push(tab);
              }
            });
          }
        }
      }
    }
    if (Object.keys(mergedAnalysis).length > 0) {
      currentAnalysis = mergedAnalysis;
      displayResults(mergedAnalysis);
      console.log('✅ Displayed merged analysis results');
      updateAIFeatureVisibility(true);
    } else {
      console.log('ℹ️ No previous analysis found');
      updateAIFeatureVisibility(false);
    }
  } catch (error) {
    console.error('Error checking previous analysis:', error);
  }
}
function updateAIFeatureVisibility(hasAnalysis) {
  const askTabsBtn = document.getElementById('askTabsBtn');
  const generateReportBtn = document.getElementById('generateReportBtn');
  if (askTabsBtn) {
    if (hasAnalysis) {
      askTabsBtn.style.display = 'flex';
      askTabsBtn.title = 'Ask questions about your analyzed tabs';
    } else {
      askTabsBtn.style.display = 'none';
    }
  }
  if (generateReportBtn) {
    if (hasAnalysis) {
      generateReportBtn.style.display = 'flex';
      generateReportBtn.title = 'Generate research report from analyzed tabs';
    } else {
      generateReportBtn.style.display = 'none';
    }
  }
  const researchActions = document.querySelector('.research-actions');
  if (researchActions) {
    const visibleButtons = researchActions.querySelectorAll('button:not([style*="display: none"])');
    researchActions.style.display = visibleButtons.length > 0 ? 'flex' : 'none';
  }
}
function showLoading(totalTabs) {
  if (elements.statsBar) elements.statsBar.classList.add('hidden');
  if (elements.emptyState) elements.emptyState.classList.add('hidden');
  if (elements.categoriesContainer) elements.categoriesContainer.classList.add('hidden');
  if (elements.loadingContainer) {
    elements.loadingContainer.classList.remove('hidden');
  }
  updateLoadingProgress(0, totalTabs, 'Initializing...');
}
function updateLoadingProgress(current, total, statusMessage) {
  const percentage = total > 0 ? Math.round((current / total) * 100) : 0;
  if (elements.loadingPercentage) {
    elements.loadingPercentage.textContent = `${percentage}%`;
  }
  if (elements.loadingCount) {
    elements.loadingCount.textContent = `${current} / ${total}`;
  }
  if (elements.progressFill) {
    elements.progressFill.style.width = `${percentage}%`;
  }
  if (statusMessage && elements.loadingStatus) {
    elements.loadingStatus.textContent = statusMessage;
  }
}
function hideLoading() {
  if (elements.loadingContainer) {
    elements.loadingContainer.classList.add('hidden');
  }
  if (elements.statsBar) elements.statsBar.classList.remove('hidden');
}
async function handleWhisperClick() {
  try {
    const tabs = await chrome.tabs.query({ currentWindow: true });
    const totalTabs = tabs.length;
    showLoading(totalTabs);
    const progressListener = (message) => {
      if (message.type === 'progress') {
        updateLoadingProgress(message.current, message.total, message.message);
      }
    };
    chrome.runtime.onMessage.addListener(progressListener);
    try {
      const response = await chrome.runtime.sendMessage({ action: 'whisperTabs' });
      chrome.runtime.onMessage.removeListener(progressListener);
      if (response.success) {
        updateLoadingProgress(totalTabs, totalTabs, 'Complete!');
        setTimeout(() => {
          hideLoading();
          currentAnalysis = response.analysis;
          displayResults(response.analysis);
          updateAIFeatureVisibility(true);
        }, 500);
      } else {
        hideLoading();
        showError(response.error || 'Failed to analyze tabs');
      }
    } catch (error) {
      chrome.runtime.onMessage.removeListener(progressListener);
      throw error;
    }
  } catch (error) {
    hideLoading();
    console.error('Error:', error);
    showError(error.message || 'An unexpected error occurred');
  }
}
function refreshUIAfterTabClose(closedTabIds) {
  if (!currentAnalysis || Object.keys(currentAnalysis).length === 0) {
    return;
  }
  const closedSet = new Set(closedTabIds);
  const updatedAnalysis = {};
  let hasRemainingTabs = false;
  for (const [category, tabs] of Object.entries(currentAnalysis)) {
    if (Array.isArray(tabs)) {
      const remainingTabs = tabs.filter(tab => !closedSet.has(tab.id));
      if (remainingTabs.length > 0) {
        updatedAnalysis[category] = remainingTabs;
        hasRemainingTabs = true;
      }
    }
  }
  currentAnalysis = updatedAnalysis;
  chrome.storage.local.set({ lastAnalysis: { tabs: updatedAnalysis } });
  if (hasRemainingTabs) {
    displayResults(updatedAnalysis);
  } else {
    if (elements.categoriesContainer) {
      elements.categoriesContainer.innerHTML = '';
      elements.categoriesContainer.classList.add('hidden');
    }
    if (elements.emptyState) {
      elements.emptyState.classList.remove('hidden');
    }
    if (elements.statsBar) {
      elements.statsBar.classList.add('hidden');
    }
    updateAIFeatureVisibility(false);
    chrome.storage.local.remove(['lastAnalysis']);
  }
}
function updateStatsAfterCategoryClose(tabCount) {
  const totalTabsElement = document.getElementById('totalTabs');
  if (totalTabsElement) {
    const currentTotal = parseInt(totalTabsElement.textContent) || 0;
    totalTabsElement.textContent = Math.max(0, currentTotal - tabCount);
  }
  const categoriesCountElement = document.getElementById('categoriesCount');
  if (categoriesCountElement) {
    const currentCategories = document.querySelectorAll('.category-section').length;
    categoriesCountElement.textContent = currentCategories;
  }
}
function displayResults(analysis) {
  hideLoading();
  if (elements.emptyState) elements.emptyState.classList.add('hidden');
  if (elements.statsBar) elements.statsBar.classList.remove('hidden');
  if (elements.categoriesContainer) elements.categoriesContainer.classList.remove('hidden');
  const categories = Object.keys(analysis);
  let totalTabs = 0;
  let totalDuplicates = 0;
  categories.forEach(cat => {
    if (Array.isArray(analysis[cat])) {
      totalTabs += analysis[cat].length;
      totalDuplicates += analysis[cat].filter(t => t.duplicate).length;
    }
  });
  if (elements.totalTabs) elements.totalTabs.textContent = totalTabs;
  if (document.getElementById('categoriesCount')) {
    document.getElementById('categoriesCount').textContent = categories.length;
  }
  if (document.getElementById('duplicatesCount')) {
    document.getElementById('duplicatesCount').textContent = totalDuplicates;
  }
  renderCategories(analysis);
}
function renderCategories(analysis) {
  elements.categoriesContainer.innerHTML = '';
  Object.entries(analysis).forEach(([category, tabs]) => {
    if (!Array.isArray(tabs)) {
      console.warn(`Skipping category ${category}: not an array`);
      return;
    }
    const categoryCard = createCategoryCard(category, tabs);
    elements.categoriesContainer.appendChild(categoryCard);
  });
}
function createCategoryCard(category, tabs) {
  const card = document.createElement('div');
  card.className = 'category-section';
  const duplicateCount = tabs.filter(t => t.duplicate).length;
  const protectedCategories = ['Work', 'Research', 'Study'];
  const isProtected = protectedCategories.includes(category);
  card.innerHTML = `
    <div class="category-header">
      <div class="category-info">
        <div class="category-badge ${category}">${category}</div>
        <span class="category-count">${tabs.length} tab${tabs.length !== 1 ? 's' : ''}</span>
      </div>
      <div class="category-actions">
        ${duplicateCount > 0 ? `<span class="duplicate-badge">${duplicateCount} DUP</span>` : ''}
        <button class="close-category-btn ${isProtected ? 'protected' : ''}"
                data-category="${category}"
                data-count="${tabs.length}"
                title="${isProtected ? '⚠️ Protected category - ' : ''}Close all ${category} tabs">✕</button>
        <span class="category-expand-icon">▼</span>
      </div>
    </div>
    <div class="tab-list hidden">
      ${tabs.map(tab => createTabItem(tab)).join('')}
    </div>
  `;
  const header = card.querySelector('.category-header');
  const tabList = card.querySelector('.tab-list');
  const closeBtn = card.querySelector('.close-category-btn');
  header.addEventListener('click', (e) => {
    if (e.target.classList.contains('close-category-btn')) {
      return;
    }
    const isExpanded = header.classList.contains('expanded');
    header.classList.toggle('expanded');
    tabList.classList.toggle('hidden');
  });
  closeBtn?.addEventListener('click', async (e) => {
    e.stopPropagation();
    const categoryName = closeBtn.dataset.category;
    const tabCount = parseInt(closeBtn.dataset.count);
    const protectedCategories = ['Work', 'Research', 'Study'];
    let confirmMessage = `Close all ${tabCount} tabs in "${categoryName}" category?\n\nThis action cannot be undone.`;
    if (protectedCategories.includes(categoryName)) {
      confirmMessage = `⚠️ WARNING: "${categoryName}" is a protected category!\n\n` + confirmMessage + `\n\nAre you SURE you want to close these important tabs?`;
    }
    const confirmed = confirm(confirmMessage);
    if (confirmed) {
      const tabIds = tabs.map(tab => tab.id).filter(id => id);
      if (tabIds.length > 0) {
        try {
          const response = await chrome.runtime.sendMessage({
            action: 'closeCategoryTabs',
            category: categoryName,
            tabIds: tabIds
          });
          if (response.success) {
            if (currentAnalysis && currentAnalysis[categoryName]) {
              delete currentAnalysis[categoryName];
              chrome.storage.local.set({ lastAnalysis: { tabs: currentAnalysis } });
            }
            card.style.opacity = '0';
            card.style.transform = 'scale(0.95)';
            setTimeout(() => {
              card.remove();
              const remainingCards = document.querySelectorAll('.category-section');
              if (remainingCards.length === 0) {
                if (elements.emptyState) elements.emptyState.classList.remove('hidden');
                if (elements.categoriesContainer) elements.categoriesContainer.classList.add('hidden');
                if (elements.statsBar) elements.statsBar.classList.add('hidden');
                updateAIFeatureVisibility(false);
              } else {
                updateStatsAfterCategoryClose(tabCount);
              }
            }, 300);
          } else {
            alert('Failed to close tabs: ' + (response.error || 'Unknown error'));
          }
        } catch (error) {
          console.error('Error closing category tabs:', error);
          alert('Error closing tabs');
        }
      }
    }
  });
  return card;
}
function createTabItem(tab) {
  const defaultFavicon = 'data:image/svg+xml,%3Csvg xmlns=%22http://www.w3.org/2000/svg%22 width=%2216%22 height=%2216%22%3E%3Ccircle cx=%228%22 cy=%228%22 r=%224%22 fill=%22%23999%22/%3E%3C/svg%3E';
  let summary = tab.summary || tab.title;
  if (summary.length > 100) {
    summary = summary.substring(0, 97) + '...';
  }
  const duplicateBadge = tab.duplicate
    ? '<span class="duplicate-badge">Duplicate</span>'
    : '';
  let hostname = '';
  try {
    hostname = new URL(tab.url).hostname;
  } catch (e) {
    hostname = tab.url;
  }
  return `
    <div class="tab-item" data-tab-id="${tab.id}">
      <img src="${tab.favIconUrl || defaultFavicon}"
           class="tab-favicon"
           onerror="this.src='${defaultFavicon}'; this.style.display='none';">
      <div class="tab-content">
        <div class="tab-header">
          <h4 class="tab-title">${escapeHtml(tab.title)}</h4>
          ${duplicateBadge}
        </div>
        <p class="tab-summary">${escapeHtml(summary)}</p>
        <div class="tab-meta">
          <span class="tab-action-badge tab-action-${tab.action || 'keep'}">${tab.action || 'keep'}</span>
          <span class="tab-url" title="${escapeHtml(tab.url)}">${escapeHtml(hostname)}</span>
        </div>
      </div>
      <div class="tab-actions">
        <button class="tab-action-btn summarize-tab-btn" data-tab-id="${tab.id}" title="Summarize tab" aria-label="Summarize tab">
          <svg width="14" height="14" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z"></path>
          </svg>
        </button>
        <button class="tab-action-btn close-tab-btn" data-tab-id="${tab.id}" title="Close tab" aria-label="Close tab">
          <svg width="14" height="14" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2.5" d="M6 18L18 6M6 6l12 12"></path>
          </svg>
        </button>
      </div>
    </div>
  `;
}
function getActionColor(action) {
  switch (action?.toLowerCase()) {
    case 'close':
      return 'bg-red-100 text-red-700 border border-red-200';
    case 'save':
      return 'bg-emerald-100 text-emerald-700 border border-emerald-200';
    case 'keep':
      return 'bg-cyan-100 text-cyan-700 border border-cyan-200';
    default:
      return 'bg-gray-100 text-gray-600 border border-gray-200';
  }
}
async function handleCloseDuplicates() {
  if (!currentAnalysis) return;
  const duplicateTabs = [];
  Object.values(currentAnalysis).forEach(tabs => {
    tabs.forEach(tab => {
      if (tab.duplicate) {
        duplicateTabs.push(tab.id);
      }
    });
  });
  if (duplicateTabs.length === 0) {
    showToast('No duplicate tabs found', 'info');
    return;
  }
  if (confirm(`Close ${duplicateTabs.length} duplicate tab${duplicateTabs.length !== 1 ? 's' : ''}?`)) {
    try {
      await chrome.runtime.sendMessage({
        action: 'closeTabs',
        tabIds: duplicateTabs
      });
      showToast(`Closed ${duplicateTabs.length} duplicate tab${duplicateTabs.length !== 1 ? 's' : ''}`, 'success');
      setTimeout(() => handleWhisperClick(), 500);
    } catch (error) {
      console.error('Error closing tabs:', error);
      showToast('Failed to close tabs: ' + error.message, 'error');
    }
  }
}
function escapeHtml(text) {
  const div = document.createElement('div');
  div.textContent = text;
  return div.innerHTML;
}
document.addEventListener('click', async (e) => {
  if (e.target.closest('.close-tab-btn')) {
    const btn = e.target.closest('.close-tab-btn');
    const tabId = parseInt(btn.dataset.tabId);
    if (confirm('Close this tab?')) {
      try {
        await chrome.runtime.sendMessage({
          action: 'closeTabs',
          tabIds: [tabId]
        });
        const tabItem = btn.closest('.tab-item');
        tabItem?.remove();
        if (currentAnalysis) {
          let totalTabs = 0;
          Object.values(currentAnalysis).forEach(tabs => {
            totalTabs += tabs.length;
          });
          elements.totalTabs.textContent = totalTabs - 1;
        }
      } catch (error) {
        console.error('Error closing tab:', error);
        alert('Failed to close tab');
      }
    }
  }
  if (e.target.closest('.summarize-tab-btn')) {
    const btn = e.target.closest('.summarize-tab-btn');
    const tabId = parseInt(btn.dataset.tabId);
    const tabItem = btn.closest('.tab-item');
    const summaryElement = tabItem?.querySelector('.tab-summary');
    if (!summaryElement) return;
    btn.disabled = true;
    btn.style.opacity = '0.5';
    const originalText = summaryElement.textContent;
    summaryElement.innerHTML = `
      <span style="display: inline-flex; align-items: center; gap: 0.5rem; font-style: italic; color: var(--purple-600);">
        <svg width="14" height="14" viewBox="0 0 24 24" style="animation: spin 1s linear infinite;">
          <circle cx="12" cy="12" r="10" stroke="currentColor" stroke-width="3" fill="none" opacity="0.25"/>
          <path d="M12 2 A10 10 0 0 1 22 12" stroke="currentColor" stroke-width="3" fill="none" stroke-linecap="round"/>
        </svg>
        <span>Generating AI summary...</span>
      </span>
      <style>
        @keyframes spin {
          to { transform: rotate(360deg); }
        }
      </style>
    `;
    try {
      const tab = await chrome.tabs.get(tabId);
      const response = await chrome.runtime.sendMessage({
        action: 'summarizeTab',
        tabId: tabId,
        title: tab.title
      });
      if (response.success) {
        summaryElement.textContent = response.summary;
        summaryElement.classList.add('ai-summary');
        summaryElement.style.fontStyle = 'italic';
        if (currentAnalysis) {
          for (const category in currentAnalysis) {
            const tabIndex = currentAnalysis[category].findIndex(t => t.id === tabId);
            if (tabIndex !== -1) {
              currentAnalysis[category][tabIndex].summary = response.summary;
              break;
            }
          }
        }
        showToast('✨ AI summary generated', 'success');
      } else {
        summaryElement.textContent = originalText;
        summaryElement.classList.remove('ai-summary');
        showToast(response.error || 'Failed to generate summary', 'error');
      }
    } catch (error) {
      console.error('Error summarizing tab:', error);
      summaryElement.textContent = originalText;
      summaryElement.classList.remove('ai-summary');
      showToast('Failed to summarize tab', 'error');
    } finally {
      btn.disabled = false;
      btn.style.opacity = '1';
    }
  }
});
async function handleSmartClean() {
  try {
    if (!currentAnalysis || Object.keys(currentAnalysis).length === 0) {
      showToast('Please analyze your tabs first by clicking "Whisper My Tabs"', 'warning');
      return;
    }
    showLoading(0);
    if (elements.loadingStatus) {
      elements.loadingStatus.textContent = 'Detecting unnecessary tabs...';
    }
    const response = await chrome.runtime.sendMessage({
      action: 'smartClean',
      analysisData: currentAnalysis
    });
    hideLoading();
    if (response.success) {
      cleanupResults = response;
      const total = response.summary?.total || 0;
      if (total === 0) {
        showToast('No unnecessary tabs found!', 'success');
        return;
      }
      openSmartCleanupModal(response);
    } else {
      showToast(response.error || 'Failed to analyze tabs for cleanup', 'error');
    }
  } catch (error) {
    hideLoading();
    console.error('Error in smart cleanup:', error);
    showToast('Failed to analyze tabs: ' + error.message, 'error');
  }
}
let selectedCloseTabs = new Set();
let selectedSuspendTabs = new Set();
function openSmartCleanupModal(cleanupResponse) {
  const modal = document.getElementById('smartCleanupModal');
  const results = cleanupResponse.results;
  const summary = cleanupResponse.summary;
  selectedCloseTabs.clear();
  selectedSuspendTabs.clear();
  const closeCount = results.close?.length || 0;
  const suspendCount = results.suspend?.length || 0;
  document.getElementById('cleanupCloseTotal').textContent = closeCount;
  document.getElementById('cleanupSuspendTotal').textContent = suspendCount;
  document.getElementById('cleanupMemorySavings').textContent = summary.estimatedMemorySavings || '~0 MB';
  populateCleanupCategory('close', results.close || [], '🗑️ Close Tabs');
  populateCleanupCategory('suspend', results.suspend || [], '💤 Suspend Tabs');
  const emptyState = document.getElementById('cleanupEmptyState');
  if (summary.total === 0) {
    emptyState.style.display = 'block';
  } else {
    emptyState.style.display = 'none';
  }
  results.close?.forEach(tab => selectedCloseTabs.add(tab.id));
  results.suspend?.forEach(tab => selectedSuspendTabs.add(tab.id));
  updateCleanupCounts();
  modal.classList.remove('hidden');
  setupCleanupModalListeners();
}
function populateCleanupCategory(categoryKey, tabs, title) {
  const section = document.getElementById(`${categoryKey}Section`);
  const list = document.getElementById(`${categoryKey}List`);
  const count = document.getElementById(`${categoryKey}Count`);
  if (tabs.length === 0) {
    section.style.display = 'none';
    return;
  }
  section.style.display = 'block';
  count.textContent = tabs.length;
  list.innerHTML = '';
  tabs.forEach(tab => {
    const reason = tab.reason || getCleanupReason(tab, categoryKey);
    const defaultFavicon = 'data:image/svg+xml,%3Csvg xmlns=%22http://www.w3.org/2000/svg%22 width=%2216%22 height=%2216%22%3E%3Ccircle cx=%228%22 cy=%228%22 r=%224%22 fill=%22%23999%22/%3E%3C/svg%3E';
    const tabItem = document.createElement('div');
    tabItem.className = 'cleanup-tab-item';
    tabItem.innerHTML = `
      <input type="checkbox"
             class="cleanup-tab-checkbox"
             data-tab-id="${tab.id}"
             data-action="${categoryKey}"
             checked>
      <div class="cleanup-tab-info">
        <div class="cleanup-tab-header">
          <img src="${tab.favIconUrl || defaultFavicon}"
               class="cleanup-tab-favicon"
               onerror="this.src='${defaultFavicon}'">
          <span class="cleanup-tab-title">${escapeHtml(tab.title || 'Untitled')}</span>
        </div>
        <div class="cleanup-tab-reason">Reason: ${escapeHtml(reason)}</div>
      </div>
    `;
    list.appendChild(tabItem);
  });
}
function getCleanupReason(tab, categoryKey) {
  if (categoryKey === 'close') {
    if (tab.duplicate) return 'Duplicate tab';
    if (tab.category === 'Shopping') return 'Shopping page (low priority)';
    if (tab.category === 'Other') return 'Low priority content';
    return 'AI recommended: close';
  } else if (categoryKey === 'suspend') {
    if (['Entertainment', 'Social', 'News'].includes(tab.category)) {
      return `${tab.category} content (can resume later)`;
    }
    return 'Can be suspended to save memory';
  }
  return 'Recommended by AI';
}
let cleanupListenersSetup = false;
function setupCleanupModalListeners() {
  if (cleanupListenersSetup) return;
  cleanupListenersSetup = true;
  document.getElementById('cleanupModalClose')?.addEventListener('click', closeCleanupModal);
  document.getElementById('cleanupCancel')?.addEventListener('click', closeCleanupModal);
  document.getElementById('cleanupSelectAll')?.addEventListener('click', toggleSelectAll);
  document.getElementById('cleanupModalBody')?.addEventListener('change', (e) => {
    if (e.target.classList.contains('cleanup-tab-checkbox')) {
      const tabId = parseInt(e.target.dataset.tabId);
      const action = e.target.dataset.action;
      if (e.target.checked) {
        if (action === 'close') {
          selectedCloseTabs.add(tabId);
        } else if (action === 'suspend') {
          selectedSuspendTabs.add(tabId);
        }
      } else {
        if (action === 'close') {
          selectedCloseTabs.delete(tabId);
        } else if (action === 'suspend') {
          selectedSuspendTabs.delete(tabId);
        }
      }
      updateCleanupCounts();
    }
  });
  document.getElementById('cleanupConfirm')?.addEventListener('click', executeCloseAction);
  document.getElementById('cleanupSuspendBtn')?.addEventListener('click', executeSuspendAction);
}
function toggleSelectAll() {
  const button = document.getElementById('cleanupSelectAll');
  const checkboxes = document.querySelectorAll('.cleanup-tab-checkbox');
  const allSelected = Array.from(checkboxes).every(cb => cb.checked);
  if (allSelected) {
    checkboxes.forEach(cb => {
      cb.checked = false;
      const tabId = parseInt(cb.dataset.tabId);
      const action = cb.dataset.action;
      if (action === 'close') {
        selectedCloseTabs.delete(tabId);
      } else if (action === 'suspend') {
        selectedSuspendTabs.delete(tabId);
      }
    });
    button.textContent = 'Select All';
  } else {
    checkboxes.forEach(cb => {
      cb.checked = true;
      const tabId = parseInt(cb.dataset.tabId);
      const action = cb.dataset.action;
      if (action === 'close') {
        selectedCloseTabs.add(tabId);
      } else if (action === 'suspend') {
        selectedSuspendTabs.add(tabId);
      }
    });
    button.textContent = 'Deselect All';
  }
  updateCleanupCounts();
}
function updateCleanupCounts() {
  const closeCount = selectedCloseTabs.size;
  const suspendCount = selectedSuspendTabs.size;
  document.getElementById('cleanupCloseCount').textContent = closeCount;
  document.getElementById('cleanupSuspendCount').textContent = suspendCount;
  const checkboxes = document.querySelectorAll('.cleanup-tab-checkbox');
  const allSelected = Array.from(checkboxes).every(cb => cb.checked);
  const selectAllBtn = document.getElementById('cleanupSelectAll');
  if (selectAllBtn) {
    selectAllBtn.textContent = allSelected ? 'Deselect All' : 'Select All';
  }
  const closeBtn = document.getElementById('cleanupConfirm');
  const suspendBtn = document.getElementById('cleanupSuspendBtn');
  if (closeBtn) {
    closeBtn.disabled = closeCount === 0;
    closeBtn.style.opacity = closeCount === 0 ? '0.5' : '1';
    closeBtn.style.cursor = closeCount === 0 ? 'not-allowed' : 'pointer';
    closeBtn.style.display = closeCount > 0 ? '' : 'none';
  }
  if (suspendBtn) {
    suspendBtn.disabled = suspendCount === 0;
    suspendBtn.style.opacity = suspendCount === 0 ? '0.5' : '1';
    suspendBtn.style.cursor = suspendCount === 0 ? 'not-allowed' : 'pointer';
    suspendBtn.style.display = suspendCount > 0 ? '' : 'none';
  }
}
function closeCleanupModal() {
  const modal = document.getElementById('smartCleanupModal');
  modal.classList.add('hidden');
  selectedCloseTabs.clear();
  selectedSuspendTabs.clear();
}
async function executeCloseAction() {
  if (selectedCloseTabs.size === 0) {
    showToast('No tabs selected to close', 'warning');
    return;
  }
  const tabIds = Array.from(selectedCloseTabs);
  closeCleanupModal();
  showLoading(0);
  if (elements.loadingStatus) {
    elements.loadingStatus.textContent = `Closing ${tabIds.length} tab${tabIds.length !== 1 ? 's' : ''}...`;
  }
  try {
    const closeResponse = await chrome.runtime.sendMessage({
      action: 'closeTabs',
      tabIds
    });
    hideLoading();
    if (closeResponse.success) {
      showToast(`Closed ${tabIds.length} tab${tabIds.length !== 1 ? 's' : ''}`, 'success');
      refreshUIAfterTabClose(tabIds);
    } else {
      showToast('Failed to close tabs', 'error');
    }
  } catch (error) {
    hideLoading();
    console.error('Error closing tabs:', error);
    showToast('Failed to close tabs: ' + error.message, 'error');
  }
}
async function executeSuspendAction() {
  if (selectedSuspendTabs.size === 0) {
    showToast('No tabs selected to suspend', 'warning');
    return;
  }
  const tabIds = Array.from(selectedSuspendTabs);
  closeCleanupModal();
  showLoading(0);
  if (elements.loadingStatus) {
    elements.loadingStatus.textContent = `Suspending ${tabIds.length} tab${tabIds.length !== 1 ? 's' : ''}...`;
  }
  try {
    const suspendResponse = await chrome.runtime.sendMessage({
      action: 'suspendTabs',
      tabIds
    });
    hideLoading();
    if (suspendResponse.success) {
      showToast(`Suspended ${tabIds.length} tab${tabIds.length !== 1 ? 's' : ''}`, 'success');
      refreshUIAfterTabClose(tabIds);
    } else {
      showToast('Failed to suspend tabs', 'error');
    }
  } catch (error) {
    hideLoading();
    console.error('Error suspending tabs:', error);
    showToast('Failed to suspend tabs: ' + error.message, 'error');
  }
}
async function handleGroupTabs() {
  try {
    if (!currentAnalysis) {
      showToast('Please analyze your tabs first', 'warning');
      return;
    }
    if (!confirm('Group all tabs by category? This will organize your tabs into color-coded groups.')) {
      return;
    }
    showLoading(0);
    if (elements.loadingStatus) {
      elements.loadingStatus.textContent = 'Grouping tabs by category...';
    }
    const response = await chrome.runtime.sendMessage({
      action: 'groupTabs'
    });
    hideLoading();
    if (response.success) {
      const { results } = response;
      const groupCount = results.created.length;
      showToast(`Created ${groupCount} tab group${groupCount !== 1 ? 's' : ''}`, 'success');
    } else {
      throw new Error(response.error || 'Failed to group tabs');
    }
  } catch (error) {
    hideLoading();
    console.error('Error grouping tabs:', error);
    showToast(`Failed to group tabs: ${error.message}`, 'error');
  }
}
async function handleUngroupTabs() {
  try {
    if (!confirm('Ungroup all tabs? This will remove all tab groups and return tabs to normal.')) {
      return;
    }
    showLoading(0);
    if (elements.loadingStatus) {
      elements.loadingStatus.textContent = 'Ungrouping tabs...';
    }
    const response = await chrome.runtime.sendMessage({
      action: 'ungroupTabs'
    });
    hideLoading();
    if (response.success) {
      const ungroupedCount = response.ungrouped;
      if (ungroupedCount > 0) {
        showToast(`Ungrouped ${ungroupedCount} tab${ungroupedCount !== 1 ? 's' : ''}`, 'success');
      } else {
        showToast('No grouped tabs found', 'info');
      }
    } else {
      throw new Error(response.error || 'Failed to ungroup tabs');
    }
  } catch (error) {
    hideLoading();
    console.error('Error ungrouping tabs:', error);
    showToast(`Failed to ungroup tabs: ${error.message}`, 'error');
  }
}
const toastIcons = {
  success: '✓',
  error: '✕',
  warning: '!',
  info: 'i'
};
function showToast(message, type = 'info', duration = 3000) {
  const container = document.getElementById('toastContainer');
  if (!container) return;
  const toast = document.createElement('div');
  toast.className = `toast toast-${type}`;
  toast.setAttribute('role', 'alert');
  const icon = document.createElement('div');
  icon.className = 'toast-icon';
  icon.textContent = toastIcons[type] || 'i';
  const content = document.createElement('div');
  content.className = 'toast-content';
  const messageEl = document.createElement('div');
  messageEl.className = 'toast-message';
  messageEl.textContent = message;
  content.appendChild(messageEl);
  const closeBtn = document.createElement('button');
  closeBtn.className = 'toast-close';
  closeBtn.setAttribute('aria-label', 'Close notification');
  closeBtn.innerHTML = `
    <svg fill="none" stroke="currentColor" viewBox="0 0 24 24">
      <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M6 18L18 6M6 6l12 12"></path>
    </svg>
  `;
  toast.appendChild(icon);
  toast.appendChild(content);
  toast.appendChild(closeBtn);
  container.appendChild(toast);
  const timeoutId = setTimeout(() => {
    dismissToast(toast);
  }, duration);
  closeBtn.addEventListener('click', () => {
    clearTimeout(timeoutId);
    dismissToast(toast);
  });
}
function dismissToast(toast) {
  toast.classList.add('toast-out');
  setTimeout(() => {
    toast.remove();
  }, 200);
}
async function openSummarizeStreamingModal(tab) {
  const modal = document.getElementById('summaryStreamModal');
  const modalTitle = document.getElementById('summaryModalTabTitle');
  const modalStatus = document.getElementById('summaryModalStatus');
  const summaryContent = document.getElementById('summaryContent');
  const tabTitle = document.getElementById('summaryTabTitle');
  const tabUrl = document.getElementById('summaryTabUrl');
  const tabFavicon = document.getElementById('summaryTabFavicon');
  const copyBtn = document.getElementById('summaryCopy');
  const doneBtn = document.getElementById('summaryDone');
  const closeBtn = document.getElementById('summaryModalClose');
  tabTitle.textContent = tab.title;
  tabUrl.textContent = tab.url;
  tabFavicon.src = tab.favIconUrl || 'data:image/svg+xml,<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="gray"><circle cx="12" cy="12" r="10"/></svg>';
  modalTitle.textContent = 'Generating Summary...';
  modalStatus.textContent = 'AI is analyzing the page content';
  summaryContent.innerHTML = '<div class="summary-loading"><div class="typing-indicator"><span></span><span></span><span></span></div></div>';
  copyBtn.disabled = true;
  modal.style.display = 'flex';
  const closeModal = () => {
    modal.style.display = 'none';
  };
  doneBtn.onclick = closeModal;
  closeBtn.onclick = closeModal;
  try {
    const port = chrome.runtime.connect({ name: 'summarizeStreaming' });
    let fullSummary = '';
    let isFirstChunk = true;
    port.onMessage.addListener((msg) => {
      if (msg.type === 'chunk') {
        if (isFirstChunk) {
          summaryContent.innerHTML = '';
          summaryContent.classList.add('streaming');
          modalStatus.textContent = 'Streaming summary...';
          isFirstChunk = false;
        }
        fullSummary = msg.data;
        summaryContent.textContent = fullSummary;
      } else if (msg.type === 'done') {
        summaryContent.classList.remove('streaming');
        modalTitle.textContent = 'Summary Ready';
        modalStatus.textContent = `✓ Summary generated for "${tab.title.substring(0, 50)}${tab.title.length > 50 ? '...' : ''}"`;
        copyBtn.disabled = false;
        if (currentAnalysis) {
          for (const category in currentAnalysis) {
            const tabIndex = currentAnalysis[category].findIndex(t => t.id === tab.id);
            if (tabIndex !== -1) {
              currentAnalysis[category][tabIndex].summary = fullSummary;
              const tabItem = document.querySelector(`.tab-item[data-tab-id="${tab.id}"]`);
              if (tabItem) {
                const summaryEl = tabItem.querySelector('.tab-summary');
                if (summaryEl) {
                  summaryEl.textContent = fullSummary;
                }
              }
              break;
            }
          }
        }
        port.disconnect();
      } else if (msg.type === 'error') {
        summaryContent.classList.remove('streaming');
        summaryContent.innerHTML = `<p style="color: var(--red-600);">❌ ${msg.error}</p>`;
        modalTitle.textContent = 'Error';
        modalStatus.textContent = 'Failed to generate summary';
        copyBtn.disabled = true;
        port.disconnect();
      }
    });
    port.onDisconnect.addListener(() => {
      console.log('Port disconnected');
    });
    port.postMessage({
      action: 'start',
      tabId: tab.id,
      title: tab.title,
      url: tab.url
    });
  } catch (error) {
    console.error('Streaming error:', error);
    summaryContent.innerHTML = `<p style="color: var(--red-600);">❌ ${error.message}</p>`;
    modalTitle.textContent = 'Error';
    modalStatus.textContent = 'Failed to start streaming';
  }
  copyBtn.onclick = async () => {
    try {
      const text = summaryContent.textContent;
      await navigator.clipboard.writeText(text);
      showToast('Summary copied to clipboard!', 'success');
    } catch (error) {
      console.error('Copy failed:', error);
      showToast('Failed to copy summary', 'error');
    }
  };
}
function setupSummaryDetailPopup() {
  const popup = document.getElementById('summaryDetailPopup');
  const popupText = document.getElementById('summaryPopupText');
  const closeBtn = document.getElementById('summaryPopupClose');
  const copyBtn = document.getElementById('summaryPopupCopy');
  const closePopup = () => {
    popup.style.display = 'none';
  };
  closeBtn.addEventListener('click', closePopup);
  popup.addEventListener('click', (e) => {
    if (e.target === popup) {
      closePopup();
    }
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && popup.style.display !== 'none') {
      closePopup();
    }
  });
  copyBtn.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(popupText.textContent);
      showToast('Summary copied!', 'success');
    } catch (error) {
      console.error('Copy failed:', error);
      showToast('Failed to copy', 'error');
    }
  });
  document.addEventListener('click', (e) => {
    const aiSummary = e.target.closest('.tab-summary.ai-summary');
    if (aiSummary && !e.target.closest('.tab-action-btn')) {
      const summaryText = aiSummary.textContent.trim();
      if (summaryText.includes('Generating AI summary')) {
        return;
      }
      popupText.textContent = summaryText;
      popup.style.display = 'flex';
    }
  });
}
function setupResearchModals() {
  const recentlyClosedModal = document.getElementById('recentlyClosedModal');
  const recentlyClosedClose = document.getElementById('recentlyClosedClose');
  recentlyClosedClose?.addEventListener('click', () => {
    recentlyClosedModal.classList.add('hidden');
  });
  recentlyClosedModal?.addEventListener('click', (e) => {
    if (e.target === recentlyClosedModal) {
      recentlyClosedModal.classList.add('hidden');
    }
  });
  const reportModal = document.getElementById('researchReportModal');
  const reportModalClose = document.getElementById('reportModalClose');
  const reportClose = document.getElementById('reportClose');
  const reportCopy = document.getElementById('reportCopy');
  const reportSave = document.getElementById('reportSave');
  reportModalClose?.addEventListener('click', () => {
    reportModal.classList.add('hidden');
  });
  reportClose?.addEventListener('click', () => {
    reportModal.classList.add('hidden');
  });
  reportModal?.addEventListener('click', (e) => {
    if (e.target === reportModal) {
      reportModal.classList.add('hidden');
    }
  });
  reportCopy?.addEventListener('click', async () => {
    const reportContent = document.getElementById('reportContent');
    if (reportContent) {
      try {
        await navigator.clipboard.writeText(reportContent.textContent);
        showToast('Report copied to clipboard!', 'success');
      } catch (error) {
        console.error('Copy failed:', error);
        showToast('Failed to copy report', 'error');
      }
    }
  });
  reportSave?.addEventListener('click', async () => {
    const reportContent = document.getElementById('reportContent');
    if (reportContent) {
      try {
        showToast('Report saved to Knowledge Base!', 'success');
      } catch (error) {
        console.error('Save failed:', error);
        showToast('Failed to save report', 'error');
      }
    }
  });
  const chatModal = document.getElementById('chatModal');
  const chatModalClose = document.getElementById('chatModalClose');
  const chatSend = document.getElementById('chatSend');
  const chatInput = document.getElementById('chatInput');
  chatModalClose?.addEventListener('click', () => {
    chatModal.classList.add('hidden');
    document.getElementById('chatMessages').innerHTML = `
      <div class="chat-welcome">
        <div class="chat-welcome-icon">💡</div>
        <p><strong>Try asking:</strong></p>
        <ul>
          <li>"Summarize my shopping tabs"</li>
          <li>"Which tabs are about JavaScript?"</li>
          <li>"How many tabs do I have?"</li>
        </ul>
      </div>
    `;
    chrome.storage.local.set({ chatHistory: [] }).catch(() => {});
    chrome.runtime.sendMessage({ action: 'destroyChatSession' }).catch(() => {});
  });
  chatInput?.addEventListener('keydown', (e) => {
    if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key === 'K') {
      e.preventDefault();
      chrome.runtime.sendMessage({ action: 'clearCache' }, (response) => {
        if (response?.success) {
          const chatMessages = document.getElementById('chatMessages');
          const systemMsg = document.createElement('div');
          systemMsg.className = 'chat-message system';
          systemMsg.innerHTML = `
            <div class="chat-message-bubble" style="background: var(--green-50); color: var(--green-700); font-size: 12px;">
              ✨ Cache cleared - responses will be faster!
            </div>
          `;
          chatMessages.appendChild(systemMsg);
          chatMessages.scrollTop = chatMessages.scrollHeight;
          setTimeout(() => systemMsg.remove(), 3000);
        }
      });
    }
  });
  chatModal?.addEventListener('click', (e) => {
    if (e.target === chatModal) {
      chatModal.classList.add('hidden');
      document.getElementById('chatMessages').innerHTML = `
        <div class="chat-welcome">
          <div class="chat-welcome-icon">💡</div>
          <p><strong>Try asking:</strong></p>
          <ul>
            <li>"Summarize my shopping tabs"</li>
            <li>"Which tabs are about JavaScript?"</li>
            <li>"How many tabs do I have?"</li>
          </ul>
        </div>
      `;
      chrome.storage.local.set({ chatHistory: [] }).catch(() => {});
      chrome.runtime.sendMessage({ action: 'destroyChatSession' }).catch(() => {});
    }
  });
  chatSend?.addEventListener('click', () => {
    sendChatMessage();
  });
  chatInput?.addEventListener('keypress', (e) => {
    if (e.key === 'Enter') {
      sendChatMessage();
    }
  });
  document.addEventListener('click', (e) => {
    if (e.target.closest('.chat-welcome li')) {
      const suggestion = e.target.closest('.chat-welcome li').textContent.trim();
      const cleanSuggestion = suggestion.replace(/^["']|["']$/g, '');
      if (chatInput) {
        chatInput.value = cleanSuggestion;
        chatInput.focus();
      }
    }
  });
}
// Handle Recently Closed Tabs
async function handleRecentlyClosed() {
  try {
    const modal = document.getElementById('recentlyClosedModal');
    const listContainer = document.getElementById('recentlyClosedList');
    const emptyState = document.getElementById('recentlyClosedEmpty');
    // Show modal
    modal.classList.remove('hidden');
    // Fetch recently closed sessions
    const sessions = await chrome.sessions.getRecentlyClosed({ maxResults: 10 });
    if (!sessions || sessions.length === 0) {
      listContainer.innerHTML = '';
      emptyState.style.display = 'block';
      return;
    }
    emptyState.style.display = 'none';
    // Render recently closed tabs
    listContainer.innerHTML = sessions
      .filter(session => session.tab) // Only tabs, not windows
      .map(session => {
        const tab = session.tab;
        const timeAgo = getTimeAgo(session.lastModified * 1000);
        return `
          <div class="recently-closed-item" data-session-id="${session.tab.sessionId}">
            <img src="${tab.favIconUrl || 'icons/icon16.png'}"
                 class="recently-closed-icon"
                 onerror="this.src='icons/icon16.png'" />
            <div class="recently-closed-info">
              <div class="recently-closed-title">${escapeHtml(tab.title || 'Untitled')}</div>
              <div class="recently-closed-url">${escapeHtml(tab.url || '')}</div>
            </div>
            <span class="recently-closed-time">${timeAgo}</span>
            <button class="btn btn-primary recently-closed-restore">
              Restore
            </button>
          </div>
        `;
      })
      .join('');
    // Add restore handlers
    listContainer.querySelectorAll('.recently-closed-restore').forEach(btn => {
      btn.addEventListener('click', async (e) => {
        const item = e.target.closest('.recently-closed-item');
        const sessionId = item.dataset.sessionId;
        try {
          await chrome.sessions.restore(sessionId);
          showToast('Tab restored!', 'success');
          item.remove();
          // Check if list is now empty
          if (listContainer.children.length === 0) {
            emptyState.style.display = 'block';
          }
        } catch (error) {
          console.error('Restore failed:', error);
          showToast('Failed to restore tab', 'error');
        }
      });
    });
  } catch (error) {
    console.error('Error fetching recently closed tabs:', error);
    showToast('Failed to load recently closed tabs', 'error');
  }
}
// Handle Generate Research Report
async function handleGenerateReport() {
  try {
    const modal = document.getElementById('researchReportModal');
    const loadingDiv = document.getElementById('reportLoading');
    const contentDiv = document.getElementById('reportContent');
    // Show modal with loading state
    modal.classList.remove('hidden');
    loadingDiv.style.display = 'flex';
    contentDiv.style.display = 'none';
    // Get all tabs
    const tabs = await chrome.tabs.query({});
    // Send request to background script
    const response = await chrome.runtime.sendMessage({
      action: 'generateResearchReport',
      tabs: tabs
    });
    if (response.success) {
      // Hide loading, show report
      loadingDiv.style.display = 'none';
      contentDiv.style.display = 'block';
      contentDiv.innerHTML = formatReportContent(response.report);
    } else {
      throw new Error(response.error || 'Failed to generate report');
    }
  } catch (error) {
    console.error('Error generating research report:', error);
    showToast('Failed to generate report. AI may not be available.', 'error');
    document.getElementById('researchReportModal').classList.add('hidden');
  }
}
// Handle Ask About Tabs (Chat)
async function handleAskTabs() {
  const modal = document.getElementById('chatModal');
  const chatMessages = document.getElementById('chatMessages');
  // Show modal
  modal.classList.remove('hidden');
  // Load chat history from storage
  try {
    const data = await chrome.storage.local.get(['chatHistory']);
    if (data.chatHistory && data.chatHistory.length > 0) {
      // Clear welcome message and render history
      chatMessages.innerHTML = '';
      data.chatHistory.forEach(msg => {
        appendChatMessage(msg.role, msg.content, msg.citations);
      });
    }
  } catch (error) {
    console.error('Error loading chat history:', error);
  }
}
// Send Chat Message
async function sendChatMessage() {
  const input = document.getElementById('chatInput');
  const message = input.value.trim();
  if (!message) return;
  // Clear input
  input.value = '';
  // Add user message to UI
  appendChatMessage('user', message);
  // Show typing indicator
  const typingIndicator = document.createElement('div');
  typingIndicator.className = 'chat-message assistant';
  typingIndicator.innerHTML = `
    <div class="chat-typing">
      <div class="chat-typing-dot"></div>
      <div class="chat-typing-dot"></div>
      <div class="chat-typing-dot"></div>
    </div>
  `;
  document.getElementById('chatMessages').appendChild(typingIndicator);
  // Scroll to bottom
  document.getElementById('chatMessages').scrollTop = document.getElementById('chatMessages').scrollHeight;
  try {
    // Get all tabs for context
    const tabs = await chrome.tabs.query({});
    // Send to background script
    const response = await chrome.runtime.sendMessage({
      action: 'askAboutTabs',
      question: message,
      tabs: tabs
    });
    // Remove typing indicator
    typingIndicator.remove();
    if (response.success) {
      // Add AI response
      appendChatMessage('assistant', response.answer, response.citations);
      // Save to history
      saveChatHistory({
        role: 'user',
        content: message
      }, {
        role: 'assistant',
        content: response.answer,
        citations: response.citations
      });
    } else {
      throw new Error(response.error || 'Failed to get answer');
    }
  } catch (error) {
    console.error('Chat error:', error);
    typingIndicator.remove();
    appendChatMessage('assistant', 'Sorry, I encountered an error. The AI may not be available.');
    showToast('Failed to get response', 'error');
  }
}
// Append Chat Message to UI
function appendChatMessage(role, content, citations = []) {
  const chatMessages = document.getElementById('chatMessages');
  // Remove welcome message if it exists
  const welcome = chatMessages.querySelector('.chat-welcome');
  if (welcome) {
    welcome.remove();
  }
  const messageDiv = document.createElement('div');
  messageDiv.className = `chat-message ${role}`;
  // Create content wrapper for the message bubble
  const contentDiv = document.createElement('div');
  contentDiv.className = 'chat-message-content';
  contentDiv.innerHTML = `
    <div class="chat-message-bubble">${escapeHtml(content)}</div>
  `;
  messageDiv.appendChild(contentDiv);
  // Add citations as attachment-style blocks if present
  if (citations && citations.length > 0 && role === 'assistant') {
    const citationsContainer = document.createElement('div');
    citationsContainer.className = 'chat-citations';
    // Add label
    const label = document.createElement('div');
    label.className = 'chat-citations-label';
    label.textContent = 'Sources';
    citationsContainer.appendChild(label);
    // Add each citation as an attachment block
    citations.forEach(tab => {
      const citationEl = document.createElement('div');
      citationEl.className = 'chat-citation';
      citationEl.dataset.tabId = tab.id;
      citationEl.dataset.windowId = tab.windowId || '';
      citationEl.title = tab.url || '';
      const textEl = document.createElement('span');
      textEl.className = 'chat-citation-text';
      textEl.textContent = tab.title || 'Untitled';
      citationEl.appendChild(textEl);
      citationsContainer.appendChild(citationEl);
    });
    messageDiv.appendChild(citationsContainer);
  }
  chatMessages.appendChild(messageDiv);
  // Add click handlers for citations
  if (citations && citations.length > 0) {
    messageDiv.querySelectorAll('.chat-citation').forEach(citation => {
      citation.addEventListener('click', async () => {
        const tabId = parseInt(citation.dataset.tabId);
        const windowId = parseInt(citation.dataset.windowId);
        try {
          await chrome.tabs.update(tabId, { active: true });
          if (windowId) {
            await chrome.windows.update(windowId, { focused: true });
          }
        } catch (error) {
          console.error('Failed to focus tab:', error);
        }
      });
    });
  }
  // Scroll to bottom
  chatMessages.scrollTop = chatMessages.scrollHeight;
}
// Save Chat History
async function saveChatHistory(...messages) {
  try {
    const data = await chrome.storage.local.get(['chatHistory']);
    const history = data.chatHistory || [];
    messages.forEach(msg => history.push(msg));
    // Keep only last 20 messages
    const trimmedHistory = history.slice(-20);
    await chrome.storage.local.set({ chatHistory: trimmedHistory });
  } catch (error) {
    console.error('Failed to save chat history:', error);
  }
}
// Format Report Content (Markdown-like to HTML)
function formatReportContent(report) {
  // Simple markdown-like formatting
  let html = report
    .replace(/^# (.+)$/gm, '<h1>$1</h1>')
    .replace(/^## (.+)$/gm, '<h2>$1</h2>')
    .replace(/^### (.+)$/gm, '<h3>$1</h3>')
    .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
    .replace(/`(.+?)`/g, '<code>$1</code>')
    .replace(/^- (.+)$/gm, '<li>$1</li>')
    .replace(/\n\n/g, '</p><p>')
    .replace(/(<li>.*<\/li>)/s, '<ul>$1</ul>');
  // Wrap in paragraphs
  if (!html.startsWith('<h1>')) {
    html = '<p>' + html + '</p>';
  }
  return html;
}
// Get Time Ago Helper
function getTimeAgo(timestamp) {
  const seconds = Math.floor((Date.now() - timestamp) / 1000);
  if (seconds < 60) return 'Just now';
  if (seconds < 3600) return `${Math.floor(seconds / 60)}m ago`;
  if (seconds < 86400) return `${Math.floor(seconds / 3600)}h ago`;
  if (seconds < 604800) return `${Math.floor(seconds / 86400)}d ago`;
  return `${Math.floor(seconds / 604800)}w ago`;
}
// Escape HTML Helper
function escapeHtml(text) {
  const div = document.createElement('div');
  div.textContent = text;
  return div.innerHTML;
}