document.addEventListener('DOMContentLoaded', function() {
    const filterInput = document.getElementById('filterInput');
    const addFilterBtn = document.getElementById('addFilter');
    const clearAllBtn = document.getElementById('clearAll');
    const filtersList = document.getElementById('filtersList');
    const enableFilterToggle = document.getElementById('enableFilter');
    const status = document.getElementById('status');

    loadFilters();
    loadToggleState();
    loadStats();

    addFilterBtn.addEventListener('click', addFilter);
    clearAllBtn.addEventListener('click', clearAllFilters);
    enableFilterToggle.addEventListener('change', toggleFiltering);
    filterInput.addEventListener('keypress', function(e) {
        if (e.key === 'Enter') {
            addFilter();
        }
    });

    function addFilter() {
        const keyword = filterInput.value.trim();
        if (!keyword) {
            showStatus('Please enter a keyword', 'error');
            return;
        }

        chrome.storage.sync.get(['filters'], function(result) {
            const filters = result.filters || [];
            
            if (filters.includes(keyword.toLowerCase())) {
                showStatus('Filter already exists', 'error');
                return;
            }

            filters.push(keyword.toLowerCase());
            chrome.storage.sync.set({ filters: filters }, function() {
                filterInput.value = '';
                loadFilters();
                updateContentScript();
                showStatus('Filter added successfully');
            });
        });
    }

    function removeFilter(keyword) {
        chrome.storage.sync.get(['filters'], function(result) {
            const filters = result.filters || [];
            const updatedFilters = filters.filter(f => f !== keyword);
            
            chrome.storage.sync.set({ filters: updatedFilters }, function() {
                loadFilters();
                updateContentScript();
                showStatus('Filter removed');
            });
        });
    }

    function clearAllFilters() {
        chrome.storage.sync.set({ filters: [] }, function() {
            loadFilters();
            updateContentScript();
            showStatus('All filters cleared');
        });
    }

    function loadFilters() {
        chrome.storage.sync.get(['filters'], function(result) {
            const filters = result.filters || [];
            displayFilters(filters);
        });
    }

    function displayFilters(filters) {
        if (filters.length === 0) {
            filtersList.innerHTML = '<div class="status">No filters added yet</div>';
            return;
        }

        filtersList.innerHTML = filters.map(filter => `
            <div class="filter-item">
                <span>${filter}</span>
                <button class="remove-btn" data-filter="${filter}">×</button>
            </div>
        `).join('');

        document.querySelectorAll('.remove-btn').forEach(btn => {
            btn.addEventListener('click', function() {
                removeFilter(this.dataset.filter);
            });
        });
    }

    function toggleFiltering() {
        const enabled = enableFilterToggle.checked;
        chrome.storage.sync.set({ enabled: enabled }, function() {
            updateContentScript();
            showStatus(enabled ? 'Filtering enabled' : 'Filtering disabled');
        });
    }

    function loadToggleState() {
        chrome.storage.sync.get(['enabled'], function(result) {
            enableFilterToggle.checked = result.enabled !== false;
        });
    }

    function updateContentScript() {
        chrome.tabs.query({ active: true, currentWindow: true }, function(tabs) {
            if (tabs[0] && tabs[0].url && tabs[0].url.includes('youtube.com')) {
                // First check if content script is loaded by trying to inject it
                chrome.scripting.executeScript({
                    target: { tabId: tabs[0].id },
                    func: () => window.YouTubeFilterLoaded || false
                }, function(results) {
                    if (chrome.runtime.lastError) {
                        console.log('Script execution check failed:', chrome.runtime.lastError.message);
                        showStatus('Extension needs refresh. Please reload YouTube page.', 'error');
                        return;
                    }

                    const isLoaded = results && results[0] && results[0].result;
                    
                    if (isLoaded) {
                        // Content script is loaded, send message
                        chrome.tabs.sendMessage(tabs[0].id, { action: 'updateFilters' }, function(response) {
                            if (chrome.runtime.lastError) {
                                console.log('Message sending failed:', chrome.runtime.lastError.message);
                                showStatus('Connection failed. Please refresh YouTube page.', 'error');
                            } else {
                                console.log('Filter update message sent successfully');
                            }
                        });
                    } else {
                        // Content script not loaded, inject it manually
                        chrome.scripting.executeScript({
                            target: { tabId: tabs[0].id },
                            files: ['index.js']
                        }, function() {
                            if (chrome.runtime.lastError) {
                                console.log('Script injection failed:', chrome.runtime.lastError.message);
                                showStatus('Could not load extension. Check permissions.', 'error');
                            } else {
                                console.log('Content script injected successfully');
                                showStatus('Extension loaded successfully');
                                // Wait a moment for initialization, then send message
                                setTimeout(() => {
                                    chrome.tabs.sendMessage(tabs[0].id, { action: 'updateFilters' });
                                }, 1000);
                            }
                        });
                    }
                });
            } else {
                showStatus('Please open a YouTube page', 'error');
            }
        });
    }

    function loadStats() {
        chrome.tabs.query({ active: true, currentWindow: true }, function(tabs) {
            if (tabs[0] && tabs[0].url && tabs[0].url.includes('youtube.com')) {
                chrome.tabs.sendMessage(tabs[0].id, { action: 'getStats' }, function(response) {
                    if (chrome.runtime.lastError) {
                        console.log('Stats request failed:', chrome.runtime.lastError.message);
                        // Don't show error for stats, it's optional
                    } else if (response && response.stats) {
                        updateStatsDisplay(response.stats);
                    }
                });
            }
        });
    }

    function updateStatsDisplay(stats) {
        const existingStats = document.getElementById('stats-display');
        if (existingStats) existingStats.remove();

        const statsDiv = document.createElement('div');
        statsDiv.id = 'stats-display';
        statsDiv.style.cssText = `
            margin-top: 10px;
            padding: 8px;
            background: #f0f0f0;
            border-radius: 4px;
            font-size: 11px;
            text-align: center;
        `;
        statsDiv.innerHTML = `
            <strong>Current Page:</strong><br>
            Shown: ${stats.shown} | Hidden: ${stats.hidden} | Total: ${stats.total}
        `;
        document.body.appendChild(statsDiv);
    }

    function showStatus(message, type = 'success') {
        status.textContent = message;
        status.style.color = type === 'error' ? '#f44336' : '#4CAF50';
        setTimeout(() => {
            status.textContent = 'Extension ready';
            status.style.color = '#666';
            loadStats(); // Refresh stats after status message
        }, 2000);
    }
});