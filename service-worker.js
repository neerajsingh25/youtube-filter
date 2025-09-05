chrome.runtime.onInstalled.addListener(() => {
  chrome.storage.sync.set({
    filters: [],
    enabled: true
  });
});

chrome.tabs.onUpdated.addListener((tabId, changeInfo, tab) => {
  if (changeInfo.status === 'complete' && tab.url && tab.url.includes('youtube.com')) {
    chrome.tabs.sendMessage(tabId, { action: 'updateFilters' }).catch(() => {
    });
  }
});
