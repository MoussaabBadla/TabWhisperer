const elements = {
  timeThreshold: document.getElementById('timeThreshold'),
  timeValue: document.getElementById('timeValue'),
  visitThreshold: document.getElementById('visitThreshold'),
  visitValue: document.getElementById('visitValue'),
  enableAI: document.getElementById('enableAI'),
  enableTypeDetection: document.getElementById('enableTypeDetection'),
  categoryCheckboxes: document.querySelectorAll('.category-checkbox'),
  domainInput: document.getElementById('domainInput'),
  addDomainBtn: document.getElementById('addDomainBtn'),
  domainList: document.getElementById('domainList'),
  saveBtn: document.getElementById('saveBtn'),
  resetBtn: document.getElementById('resetBtn'),
  toast: document.getElementById('toast'),
  statTrackedTabs: document.getElementById('statTrackedTabs'),
  statAvgViews: document.getElementById('statAvgViews'),
  statOldestTab: document.getElementById('statOldestTab'),
  bgEnabled: document.getElementById('bgEnabled'),
  bgBatchDelay: document.getElementById('bgBatchDelay'),
  bgBatchDelayValue: document.getElementById('bgBatchDelayValue'),
  bgMinBatch: document.getElementById('bgMinBatch'),
  bgMinBatchValue: document.getElementById('bgMinBatchValue'),
  bgMaxBatch: document.getElementById('bgMaxBatch'),
  bgMaxBatchValue: document.getElementById('bgMaxBatchValue'),
  bgShowNotifications: document.getElementById('bgShowNotifications'),
  bgMinTabsNotify: document.getElementById('bgMinTabsNotify'),
  bgMinTabsNotifyValue: document.getElementById('bgMinTabsNotifyValue'),
  bgSkipChrome: document.getElementById('bgSkipChrome'),
  bgSkipIncognito: document.getElementById('bgSkipIncognito'),
  bgCategorizeOnCreate: document.getElementById('bgCategorizeOnCreate'),
  bgCategorizeOnUpdate: document.getElementById('bgCategorizeOnUpdate'),
  autoCleanupEnabled: document.getElementById('autoCleanupEnabled'),
  autoCloseHours: document.getElementById('autoCloseHours'),
  autoCloseHoursValue: document.getElementById('autoCloseHoursValue'),
  autoSuspendMinutes: document.getElementById('autoSuspendMinutes'),
  autoSuspendMinutesValue: document.getElementById('autoSuspendMinutesValue'),
  typeSearchEnabled: document.getElementById('typeSearchEnabled'),
  typeSearchAction: document.getElementById('typeSearchAction'),
  typeSearchMinutes: document.getElementById('typeSearchMinutes'),
  typeTranslatorEnabled: document.getElementById('typeTranslatorEnabled'),
  typeTranslatorAction: document.getElementById('typeTranslatorAction'),
  typeTranslatorMinutes: document.getElementById('typeTranslatorMinutes'),
  typeSocialEnabled: document.getElementById('typeSocialEnabled'),
  typeSocialAction: document.getElementById('typeSocialAction'),
  typeSocialMinutes: document.getElementById('typeSocialMinutes'),
  typeVideoEnabled: document.getElementById('typeVideoEnabled'),
  typeVideoAction: document.getElementById('typeVideoAction'),
  typeVideoMinutes: document.getElementById('typeVideoMinutes'),
  scheduledCleanupEnabled: document.getElementById('scheduledCleanupEnabled'),
  scheduledCleanupFrequency: document.getElementById('scheduledCleanupFrequency'),
  scheduledCleanupTime: document.getElementById('scheduledCleanupTime'),
  autoCleanupNotifications: document.getElementById('autoCleanupNotifications'),
  autoCleanupExemptPinned: document.getElementById('autoCleanupExemptPinned'),
  autoCleanupExemptAudible: document.getElementById('autoCleanupExemptAudible'),
  aiAggressiveness: document.getElementById('aiAggressiveness'),
  aiAggressivenessLabel: document.getElementById('aiAggressivenessLabel'),
  aiAggressivenessDesc: document.getElementById('aiAggressivenessDesc'),
  confidenceThreshold: document.getElementById('confidenceThreshold'),
  confidenceThresholdValue: document.getElementById('confidenceThresholdValue'),
  categoryPrefWork: document.getElementById('categoryPrefWork'),
  categoryPrefStudy: document.getElementById('categoryPrefStudy'),
  categoryPrefEntertainment: document.getElementById('categoryPrefEntertainment'),
  categoryPrefSocial: document.getElementById('categoryPrefSocial'),
  categoryPrefShopping: document.getElementById('categoryPrefShopping'),
  categoryPrefNews: document.getElementById('categoryPrefNews'),
  categoryPrefResearch: document.getElementById('categoryPrefResearch'),
  categoryPrefPersonal: document.getElementById('categoryPrefPersonal'),
  categoryPrefOther: document.getElementById('categoryPrefOther')
};
const defaultSettings = {
  timeThreshold: 2,
  visitThreshold: 1,
  enableAI: true,
  enableTypeDetection: true,
  exemptCategories: ['Work', 'Study'],
  exemptDomains: [],
  backgroundCategorization: {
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
  autoCleanup: {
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
  aiBehavior: {
    aggressiveness: 2,
    confidenceThreshold: 0.6,
    categoryPreferences: {
      Work: 'ai',
      Study: 'ai',
      Entertainment: 'ai',
      Social: 'ai',
      Shopping: 'ai',
      News: 'ai',
      Research: 'ai',
      Personal: 'ai',
      Other: 'ai'
    }
  }
};
let currentSettings = { ...defaultSettings };
document.addEventListener('DOMContentLoaded', () => {
  console.log('📋 TabWhisperer Settings Page Loading...');
  try {
    loadSettings();
    setupEventListeners();
    loadStatistics();
    console.log('✅ Settings page loaded successfully');
  } catch (error) {
    console.error('❌ Error loading settings page:', error);
    alert('Error loading settings: ' + error.message + '\n\nCheck the console for details.');
  }
});
async function loadSettings() {
  try {
    const data = await chrome.storage.local.get([
      'cleanupSettings',
      'backgroundCategorizationSettings',
      'autoCleanupSettings',
      'aiBehaviorSettings'
    ]);
    if (data.cleanupSettings) {
      currentSettings = { ...defaultSettings, ...data.cleanupSettings };
    }
    if (data.backgroundCategorizationSettings) {
      currentSettings.backgroundCategorization = {
        ...defaultSettings.backgroundCategorization,
        ...data.backgroundCategorizationSettings
      };
    }
    if (data.autoCleanupSettings) {
      currentSettings.autoCleanup = {
        ...defaultSettings.autoCleanup,
        ...data.autoCleanupSettings,
        tabTypeRules: {
          ...defaultSettings.autoCleanup.tabTypeRules,
          ...(data.autoCleanupSettings.tabTypeRules || {})
        },
        scheduledCleanup: {
          ...defaultSettings.autoCleanup.scheduledCleanup,
          ...(data.autoCleanupSettings.scheduledCleanup || {})
        }
      };
    }
    if (data.aiBehaviorSettings) {
      currentSettings.aiBehavior = {
        ...defaultSettings.aiBehavior,
        ...data.aiBehaviorSettings,
        categoryPreferences: {
          ...defaultSettings.aiBehavior.categoryPreferences,
          ...(data.aiBehaviorSettings.categoryPreferences || {})
        }
      };
    }
    applySettingsToUI();
  } catch (error) {
    console.error('Error loading settings:', error);
  }
}
function applySettingsToUI() {
  elements.timeThreshold.value = currentSettings.timeThreshold;
  elements.timeValue.textContent = currentSettings.timeThreshold;
  elements.visitThreshold.value = currentSettings.visitThreshold;
  elements.visitValue.textContent = currentSettings.visitThreshold;
  elements.enableAI.checked = currentSettings.enableAI;
  elements.enableTypeDetection.checked = currentSettings.enableTypeDetection;
  elements.categoryCheckboxes.forEach(checkbox => {
    const category = checkbox.dataset.category;
    checkbox.checked = currentSettings.exemptCategories.includes(category);
  });
  renderDomainList();
  const bgSettings = currentSettings.backgroundCategorization;
  if (bgSettings) {
    elements.bgEnabled.checked = bgSettings.enabled;
    const delaySeconds = Math.round(bgSettings.batchDelay / 1000);
    elements.bgBatchDelay.value = delaySeconds;
    elements.bgBatchDelayValue.textContent = delaySeconds;
    elements.bgMinBatch.value = bgSettings.minBatchSize;
    elements.bgMinBatchValue.textContent = bgSettings.minBatchSize;
    elements.bgMaxBatch.value = bgSettings.maxBatchSize;
    elements.bgMaxBatchValue.textContent = bgSettings.maxBatchSize;
    elements.bgShowNotifications.checked = bgSettings.showNotifications;
    elements.bgSkipChrome.checked = bgSettings.skipChromePages;
    elements.bgSkipIncognito.checked = bgSettings.skipIncognito;
    elements.bgCategorizeOnCreate.checked = bgSettings.categorizeOnCreate;
    elements.bgCategorizeOnUpdate.checked = bgSettings.categorizeOnUpdate;
    elements.bgMinTabsNotify.value = bgSettings.minTabsForNotification;
    elements.bgMinTabsNotifyValue.textContent = bgSettings.minTabsForNotification;
  }
  const autoCleanup = currentSettings.autoCleanup;
  if (autoCleanup) {
    elements.autoCleanupEnabled.checked = autoCleanup.enabled;
    elements.autoCloseHours.value = autoCleanup.autoCloseHours;
    elements.autoCloseHoursValue.textContent = autoCleanup.autoCloseHours;
    elements.autoSuspendMinutes.value = autoCleanup.autoSuspendMinutes;
    elements.autoSuspendMinutesValue.textContent = autoCleanup.autoSuspendMinutes;
    const typeRules = autoCleanup.tabTypeRules;
    if (typeRules.searchResult) {
      elements.typeSearchEnabled.checked = typeRules.searchResult.enabled;
      elements.typeSearchAction.value = typeRules.searchResult.action;
      elements.typeSearchMinutes.value = typeRules.searchResult.afterMinutes;
    }
    if (typeRules.translator) {
      elements.typeTranslatorEnabled.checked = typeRules.translator.enabled;
      elements.typeTranslatorAction.value = typeRules.translator.action;
      elements.typeTranslatorMinutes.value = typeRules.translator.afterMinutes;
    }
    if (typeRules.socialMedia) {
      elements.typeSocialEnabled.checked = typeRules.socialMedia.enabled;
      elements.typeSocialAction.value = typeRules.socialMedia.action;
      elements.typeSocialMinutes.value = typeRules.socialMedia.afterMinutes;
    }
    if (typeRules.videoEntertainment) {
      elements.typeVideoEnabled.checked = typeRules.videoEntertainment.enabled;
      elements.typeVideoAction.value = typeRules.videoEntertainment.action;
      elements.typeVideoMinutes.value = typeRules.videoEntertainment.afterMinutes;
    }
    if (autoCleanup.scheduledCleanup) {
      elements.scheduledCleanupEnabled.checked = autoCleanup.scheduledCleanup.enabled;
      elements.scheduledCleanupFrequency.value = autoCleanup.scheduledCleanup.schedule;
      elements.scheduledCleanupTime.value = autoCleanup.scheduledCleanup.time;
    }
    elements.autoCleanupNotifications.checked = autoCleanup.showNotifications;
    elements.autoCleanupExemptPinned.checked = autoCleanup.exemptPinned;
    elements.autoCleanupExemptAudible.checked = autoCleanup.exemptAudible;
  }
  const aiSettings = currentSettings.aiBehavior;
  if (aiSettings) {
    elements.aiAggressiveness.value = aiSettings.aggressiveness;
    updateAggressivenessLabel(aiSettings.aggressiveness);
    const thresholdPercent = Math.round(aiSettings.confidenceThreshold * 100);
    elements.confidenceThreshold.value = thresholdPercent;
    elements.confidenceThresholdValue.textContent = thresholdPercent;
    const prefs = aiSettings.categoryPreferences || {};
    if (prefs.Work) elements.categoryPrefWork.value = prefs.Work;
    if (prefs.Study) elements.categoryPrefStudy.value = prefs.Study;
    if (prefs.Entertainment) elements.categoryPrefEntertainment.value = prefs.Entertainment;
    if (prefs.Social) elements.categoryPrefSocial.value = prefs.Social;
    if (prefs.Shopping) elements.categoryPrefShopping.value = prefs.Shopping;
    if (prefs.News) elements.categoryPrefNews.value = prefs.News;
    if (prefs.Research) elements.categoryPrefResearch.value = prefs.Research;
    if (prefs.Personal) elements.categoryPrefPersonal.value = prefs.Personal;
    if (prefs.Other) elements.categoryPrefOther.value = prefs.Other;
  }
}
function updateAggressivenessLabel(value) {
  const labels = ['Conservative', 'Balanced', 'Aggressive'];
  const descriptions = [
    'Conservative: Always keep important categories, rarely close tabs automatically',
    'Balanced approach: Trust AI with safety checks for high-engagement tabs',
    'Aggressive: Trust AI decisions more, close unused tabs more readily'
  ];
  elements.aiAggressivenessLabel.textContent = labels[value - 1];
  elements.aiAggressivenessDesc.textContent = descriptions[value - 1];
}
function setupEventListeners() {
  elements.timeThreshold.addEventListener('input', (e) => {
    elements.timeValue.textContent = e.target.value;
    currentSettings.timeThreshold = parseInt(e.target.value);
    autoSave();
  });
  elements.visitThreshold.addEventListener('input', (e) => {
    elements.visitValue.textContent = e.target.value;
    currentSettings.visitThreshold = parseInt(e.target.value);
    autoSave();
  });
  elements.enableAI.addEventListener('change', (e) => {
    currentSettings.enableAI = e.target.checked;
    autoSave();
  });
  elements.enableTypeDetection.addEventListener('change', (e) => {
    currentSettings.enableTypeDetection = e.target.checked;
    autoSave();
  });
  elements.categoryCheckboxes.forEach(checkbox => {
    checkbox.addEventListener('change', (e) => {
      const category = e.target.dataset.category;
      if (e.target.checked) {
        if (!currentSettings.exemptCategories.includes(category)) {
          currentSettings.exemptCategories.push(category);
        }
      } else {
        currentSettings.exemptCategories = currentSettings.exemptCategories.filter(c => c !== category);
      }
      autoSave();
    });
  });
  elements.bgEnabled.addEventListener('change', (e) => {
    currentSettings.backgroundCategorization.enabled = e.target.checked;
    autoSave();
    updateBackgroundSettings();
  });
  elements.bgBatchDelay.addEventListener('input', (e) => {
    const seconds = parseInt(e.target.value);
    elements.bgBatchDelayValue.textContent = seconds;
    currentSettings.backgroundCategorization.batchDelay = seconds * 1000;
    autoSave();
    updateBackgroundSettings();
  });
  elements.bgMinBatch.addEventListener('input', (e) => {
    const value = parseInt(e.target.value);
    elements.bgMinBatchValue.textContent = value;
    currentSettings.backgroundCategorization.minBatchSize = value;
    autoSave();
    updateBackgroundSettings();
  });
  elements.bgMaxBatch.addEventListener('input', (e) => {
    const value = parseInt(e.target.value);
    elements.bgMaxBatchValue.textContent = value;
    currentSettings.backgroundCategorization.maxBatchSize = value;
    autoSave();
    updateBackgroundSettings();
  });
  elements.bgShowNotifications.addEventListener('change', (e) => {
    currentSettings.backgroundCategorization.showNotifications = e.target.checked;
    autoSave();
    updateBackgroundSettings();
  });
  elements.bgMinTabsNotify.addEventListener('input', (e) => {
    const value = parseInt(e.target.value);
    elements.bgMinTabsNotifyValue.textContent = value;
    currentSettings.backgroundCategorization.minTabsForNotification = value;
    autoSave();
    updateBackgroundSettings();
  });
  elements.bgSkipChrome.addEventListener('change', (e) => {
    currentSettings.backgroundCategorization.skipChromePages = e.target.checked;
    autoSave();
    updateBackgroundSettings();
  });
  elements.bgSkipIncognito.addEventListener('change', (e) => {
    currentSettings.backgroundCategorization.skipIncognito = e.target.checked;
    autoSave();
    updateBackgroundSettings();
  });
  elements.bgCategorizeOnCreate.addEventListener('change', (e) => {
    currentSettings.backgroundCategorization.categorizeOnCreate = e.target.checked;
    autoSave();
    updateBackgroundSettings();
  });
  elements.bgCategorizeOnUpdate.addEventListener('change', (e) => {
    currentSettings.backgroundCategorization.categorizeOnUpdate = e.target.checked;
    autoSave();
    updateBackgroundSettings();
  });
  elements.autoCleanupEnabled.addEventListener('change', (e) => {
    currentSettings.autoCleanup.enabled = e.target.checked;
    autoSave();
    updateAutoCleanupSettings();
  });
  elements.autoCloseHours.addEventListener('input', (e) => {
    const hours = parseInt(e.target.value);
    elements.autoCloseHoursValue.textContent = hours;
    currentSettings.autoCleanup.autoCloseHours = hours;
    autoSave();
    updateAutoCleanupSettings();
  });
  elements.autoSuspendMinutes.addEventListener('input', (e) => {
    const minutes = parseInt(e.target.value);
    elements.autoSuspendMinutesValue.textContent = minutes;
    currentSettings.autoCleanup.autoSuspendMinutes = minutes;
    autoSave();
    updateAutoCleanupSettings();
  });
  elements.typeSearchEnabled.addEventListener('change', (e) => {
    currentSettings.autoCleanup.tabTypeRules.searchResult.enabled = e.target.checked;
    autoSave();
    updateAutoCleanupSettings();
  });
  elements.typeSearchAction.addEventListener('change', (e) => {
    currentSettings.autoCleanup.tabTypeRules.searchResult.action = e.target.value;
    autoSave();
    updateAutoCleanupSettings();
  });
  elements.typeSearchMinutes.addEventListener('input', (e) => {
    currentSettings.autoCleanup.tabTypeRules.searchResult.afterMinutes = parseInt(e.target.value);
    autoSave();
    updateAutoCleanupSettings();
  });
  elements.typeTranslatorEnabled.addEventListener('change', (e) => {
    currentSettings.autoCleanup.tabTypeRules.translator.enabled = e.target.checked;
    autoSave();
    updateAutoCleanupSettings();
  });
  elements.typeTranslatorAction.addEventListener('change', (e) => {
    currentSettings.autoCleanup.tabTypeRules.translator.action = e.target.value;
    autoSave();
    updateAutoCleanupSettings();
  });
  elements.typeTranslatorMinutes.addEventListener('input', (e) => {
    currentSettings.autoCleanup.tabTypeRules.translator.afterMinutes = parseInt(e.target.value);
    autoSave();
    updateAutoCleanupSettings();
  });
  elements.typeSocialEnabled.addEventListener('change', (e) => {
    currentSettings.autoCleanup.tabTypeRules.socialMedia.enabled = e.target.checked;
    autoSave();
    updateAutoCleanupSettings();
  });
  elements.typeSocialAction.addEventListener('change', (e) => {
    currentSettings.autoCleanup.tabTypeRules.socialMedia.action = e.target.value;
    autoSave();
    updateAutoCleanupSettings();
  });
  elements.typeSocialMinutes.addEventListener('input', (e) => {
    currentSettings.autoCleanup.tabTypeRules.socialMedia.afterMinutes = parseInt(e.target.value);
    autoSave();
    updateAutoCleanupSettings();
  });
  elements.typeVideoEnabled.addEventListener('change', (e) => {
    currentSettings.autoCleanup.tabTypeRules.videoEntertainment.enabled = e.target.checked;
    autoSave();
    updateAutoCleanupSettings();
  });
  elements.typeVideoAction.addEventListener('change', (e) => {
    currentSettings.autoCleanup.tabTypeRules.videoEntertainment.action = e.target.value;
    autoSave();
    updateAutoCleanupSettings();
  });
  elements.typeVideoMinutes.addEventListener('input', (e) => {
    currentSettings.autoCleanup.tabTypeRules.videoEntertainment.afterMinutes = parseInt(e.target.value);
    autoSave();
    updateAutoCleanupSettings();
  });
  elements.scheduledCleanupEnabled.addEventListener('change', (e) => {
    currentSettings.autoCleanup.scheduledCleanup.enabled = e.target.checked;
    autoSave();
    updateAutoCleanupSettings();
  });
  elements.scheduledCleanupFrequency.addEventListener('change', (e) => {
    currentSettings.autoCleanup.scheduledCleanup.schedule = e.target.value;
    autoSave();
    updateAutoCleanupSettings();
  });
  elements.scheduledCleanupTime.addEventListener('change', (e) => {
    currentSettings.autoCleanup.scheduledCleanup.time = e.target.value;
    autoSave();
    updateAutoCleanupSettings();
  });
  elements.autoCleanupNotifications.addEventListener('change', (e) => {
    currentSettings.autoCleanup.showNotifications = e.target.checked;
    autoSave();
    updateAutoCleanupSettings();
  });
  elements.autoCleanupExemptPinned.addEventListener('change', (e) => {
    currentSettings.autoCleanup.exemptPinned = e.target.checked;
    autoSave();
    updateAutoCleanupSettings();
  });
  elements.autoCleanupExemptAudible.addEventListener('change', (e) => {
    currentSettings.autoCleanup.exemptAudible = e.target.checked;
    autoSave();
    updateAutoCleanupSettings();
  });
  elements.aiAggressiveness.addEventListener('input', (e) => {
    const value = parseInt(e.target.value);
    currentSettings.aiBehavior.aggressiveness = value;
    updateAggressivenessLabel(value);
    autoSave();
    updateAIBehaviorSettings();
  });
  elements.confidenceThreshold.addEventListener('input', (e) => {
    const percent = parseInt(e.target.value);
    elements.confidenceThresholdValue.textContent = percent;
    currentSettings.aiBehavior.confidenceThreshold = percent / 100;
    autoSave();
    updateAIBehaviorSettings();
  });
  const categoryPreferenceElements = [
    { element: elements.categoryPrefWork, key: 'Work' },
    { element: elements.categoryPrefStudy, key: 'Study' },
    { element: elements.categoryPrefEntertainment, key: 'Entertainment' },
    { element: elements.categoryPrefSocial, key: 'Social' },
    { element: elements.categoryPrefShopping, key: 'Shopping' },
    { element: elements.categoryPrefNews, key: 'News' },
    { element: elements.categoryPrefResearch, key: 'Research' },
    { element: elements.categoryPrefPersonal, key: 'Personal' },
    { element: elements.categoryPrefOther, key: 'Other' }
  ];
  categoryPreferenceElements.forEach(({ element, key }) => {
    element.addEventListener('change', (e) => {
      currentSettings.aiBehavior.categoryPreferences[key] = e.target.value;
      autoSave();
      updateAIBehaviorSettings();
    });
  });
  elements.addDomainBtn.addEventListener('click', addDomain);
  elements.domainInput.addEventListener('keypress', (e) => {
    if (e.key === 'Enter') {
      addDomain();
    }
  });
  elements.saveBtn.addEventListener('click', () => {
    saveSettings(true);
  });
  elements.resetBtn.addEventListener('click', resetToDefaults);
}
function addDomain() {
  const domain = elements.domainInput.value.trim().toLowerCase();
  if (!domain) return;
  if (!domain.includes('.') || domain.includes(' ')) {
    alert('Please enter a valid domain (e.g., example.com)');
    return;
  }
  const cleanDomain = domain.replace(/^https?:\/\//, '').replace(/^www\./, '');
  if (currentSettings.exemptDomains.includes(cleanDomain)) {
    alert('Domain already in list');
    return;
  }
  currentSettings.exemptDomains.push(cleanDomain);
  elements.domainInput.value = '';
  renderDomainList();
  autoSave();
}
function removeDomain(domain) {
  currentSettings.exemptDomains = currentSettings.exemptDomains.filter(d => d !== domain);
  renderDomainList();
  autoSave();
}
function renderDomainList() {
  if (currentSettings.exemptDomains.length === 0) {
    elements.domainList.innerHTML = '<p class="text-sm text-gray-500 italic">No protected domains yet</p>';
    return;
  }
  elements.domainList.innerHTML = currentSettings.exemptDomains.map(domain => `
    <div class="flex items-center justify-between p-3 bg-purple-50 rounded-lg">
      <span class="text-sm font-medium text-gray-700">${escapeHtml(domain)}</span>
      <button class="text-red-500 hover:text-red-700" onclick="removeDomain('${escapeHtml(domain)}')">
        <svg class="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
          <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M6 18L18 6M6 6l12 12"></path>
        </svg>
      </button>
    </div>
  `).join('');
}
window.removeDomain = removeDomain;
let saveTimeout;
function autoSave() {
  clearTimeout(saveTimeout);
  saveTimeout = setTimeout(() => {
    saveSettings(false);
  }, 500);
}
async function saveSettings(showToast = false) {
  try {
    await chrome.storage.local.set({
      cleanupSettings: currentSettings,
      backgroundCategorizationSettings: currentSettings.backgroundCategorization,
      autoCleanupSettings: currentSettings.autoCleanup,
      aiBehaviorSettings: currentSettings.aiBehavior
    });
    if (showToast) {
      showSuccessToast();
    }
    console.log('Settings saved:', currentSettings);
  } catch (error) {
    console.error('Error saving settings:', error);
    alert('Failed to save settings');
  }
}
async function updateBackgroundSettings() {
  try {
    await chrome.runtime.sendMessage({
      action: 'updateBackgroundSettings',
      settings: currentSettings.backgroundCategorization
    });
    console.log('Background settings updated:', currentSettings.backgroundCategorization);
  } catch (error) {
    console.error('Error updating background settings:', error);
  }
}
async function updateAutoCleanupSettings() {
  try {
    await chrome.runtime.sendMessage({
      action: 'updateAutoCleanupSettings',
      settings: currentSettings.autoCleanup
    });
    console.log('Auto cleanup settings updated:', currentSettings.autoCleanup);
  } catch (error) {
    console.error('Error updating auto cleanup settings:', error);
  }
}
async function updateAIBehaviorSettings() {
  try {
    await chrome.runtime.sendMessage({
      action: 'updateAIBehaviorSettings',
      settings: currentSettings.aiBehavior
    });
    console.log('AI behavior settings updated:', currentSettings.aiBehavior);
  } catch (error) {
    console.error('Error updating AI behavior settings:', error);
  }
}
async function resetToDefaults() {
  if (!confirm('Reset all settings to defaults?')) {
    return;
  }
  currentSettings = { ...defaultSettings };
  applySettingsToUI();
  await saveSettings(true);
}
function showSuccessToast() {
  elements.toast.classList.remove('hidden');
  setTimeout(() => {
    elements.toast.classList.add('hidden');
  }, 3000);
}
async function loadStatistics() {
  try {
    const response = await chrome.runtime.sendMessage({
      action: 'getTrackingData'
    });
    if (response.success && response.stats) {
      const stats = response.stats;
      elements.statTrackedTabs.textContent = stats.totalTracked || 0;
      elements.statAvgViews.textContent = Math.round(stats.averageViewCount || 0);
      if (stats.oldestTab) {
        const ageHours = Math.floor((Date.now() - stats.oldestTab.createdTime) / (1000 * 60 * 60));
        if (ageHours < 24) {
          elements.statOldestTab.textContent = `${ageHours}h`;
        } else {
          const ageDays = Math.floor(ageHours / 24);
          elements.statOldestTab.textContent = `${ageDays}d`;
        }
      }
    }
  } catch (error) {
    console.error('Error loading statistics:', error);
  }
}
function escapeHtml(text) {
  const div = document.createElement('div');
  div.textContent = text;
  return div.innerHTML;
}
setInterval(loadStatistics, 30000);