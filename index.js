class YouTubeVideoFilter {
    constructor() {
        this.filters = [];
        this.enabled = true;
        this.observer = null;
        this.debugMode = false; // Disable debug mode for production
        this.stats = { shown: 0, hidden: 0, total: 0 };
        this.log('🎬 YouTube Filter initializing...');
        this.init();
    }

    log(message, data = null) {
        if (this.debugMode) {
            console.log(`[YouTube Filter] ${message}`, data || '');
        }
    }

    error(message, error = null) {
        console.error(`[YouTube Filter ERROR] ${message}`, error || '');
    }

    async init() {
        this.log('📋 Starting initialization...');
        try {
            await this.waitForYouTube();
            await this.loadSettings();
            this.setupMessageListener();
            this.startObserving();
            // Add delay to ensure YouTube is fully loaded
            setTimeout(() => {
                this.applyFilters();
                this.log('✅ Initialization complete');
            }, 2000);
        } catch (error) {
            this.error('Failed to initialize', error);
        }
    }

    async waitForYouTube() {
        return new Promise((resolve) => {
            const checkYouTube = () => {
                if (document.querySelector('ytd-app') || document.querySelector('#page-manager')) {
                    this.log('🎯 YouTube app detected');
                    resolve();
                } else {
                    this.log('⏳ Waiting for YouTube app...');
                    setTimeout(checkYouTube, 500);
                }
            };
            checkYouTube();
        });
    }

    async loadSettings() {
        return new Promise((resolve) => {
            chrome.storage.sync.get(['filters', 'enabled'], (result) => {
                if (chrome.runtime.lastError) {
                    this.error('Storage access failed', chrome.runtime.lastError);
                    this.filters = [];
                    this.enabled = true;
                } else {
                    this.filters = result.filters || [];
                    this.enabled = result.enabled !== false;
                    this.log('⚙️ Settings loaded:', { filters: this.filters, enabled: this.enabled });
                }
                resolve();
            });
        });
    }

    setupMessageListener() {
        chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
            this.log('📨 Message received:', message);
            if (message.action === 'updateFilters') {
                this.loadSettings().then(() => {
                    this.log('🔄 Applying filters due to message...');
                    this.applyFilters();
                    sendResponse({ success: true });
                });
                return true; // Keep message channel open for async response
            } else if (message.action === 'getStats') {
                sendResponse({ stats: this.stats });
            }
        });
    }

    startObserving() {
        if (this.observer) {
            this.observer.disconnect();
        }

        let filterTimeout;
        this.log('👀 Starting DOM observation...');

        this.observer = new MutationObserver((mutations) => {
            let shouldApplyFilters = false;
            let relevantChanges = 0;
            
            mutations.forEach((mutation) => {
                if (mutation.type === 'childList' && mutation.addedNodes.length > 0) {
                    for (let node of mutation.addedNodes) {
                        if (node.nodeType === 1) { // Element node
                            // Check if it's a video container or contains video containers
                            if (this.isVideoContainer(node) || 
                                node.querySelector?.call(node, 'ytd-rich-item-renderer, ytd-video-renderer, ytd-compact-video-renderer')) {
                                shouldApplyFilters = true;
                                relevantChanges++;
                                this.log('🔄 Relevant DOM change detected:', node);
                                break;
                            }
                        }
                    }
                }
            });

            // Also watch for attribute changes that might affect video visibility
            mutations.forEach((mutation) => {
                if (mutation.type === 'attributes' && 
                    (mutation.attributeName === 'style' || mutation.attributeName === 'class') &&
                    mutation.target.matches?.call(mutation.target, 'ytd-rich-item-renderer, ytd-video-renderer, ytd-compact-video-renderer')) {
                    shouldApplyFilters = true;
                    relevantChanges++;
                }
            });

            if (shouldApplyFilters) {
                this.log(`🔄 DOM changes detected (${relevantChanges} relevant), scheduling filter application...`);
                
                // Debounce multiple rapid changes to prevent glittering
                clearTimeout(filterTimeout);
                filterTimeout = setTimeout(() => {
                    this.applyFilters();
                }, 1000); // Longer delay to reduce glittering
            }
        });

        // Enhanced observation options
        this.observer.observe(document.body, {
            childList: true,
            subtree: true,
            attributes: true,
            attributeFilter: ['style', 'class', 'hidden']
        });

        // Also observe URL changes for YouTube's SPA navigation
        this.setupUrlChangeDetection();
    }

    setupUrlChangeDetection() {
        let currentUrl = window.location.href;
        const checkUrlChange = () => {
            if (window.location.href !== currentUrl) {
                currentUrl = window.location.href;
                this.log('🌐 URL changed, reapplying filters:', currentUrl);
                setTimeout(() => this.applyFilters(), 1000); // Longer delay for page transition
            }
        };

        // Check URL changes periodically
        setInterval(checkUrlChange, 1000);
        
        // Also listen to popstate events
        window.addEventListener('popstate', () => {
            this.log('🔙 Popstate event detected');
            setTimeout(() => this.applyFilters(), 500);
        });
    }

    isVideoContainer(element) {
        const videoSelectors = [
            'ytd-rich-item-renderer',
            'ytd-video-renderer',
            'ytd-compact-video-renderer',
            'ytd-grid-video-renderer',
            'ytd-movie-renderer',
            'ytd-playlist-renderer'
        ];
        
        return videoSelectors.some(selector => 
            element.matches && element.matches(selector) ||
            element.querySelector && element.querySelector(selector)
        );
    }

    getVideoElements() {
        // Modern YouTube selectors - updated for current DOM structure
        const selectors = [
            // Main video containers
            'ytd-rich-item-renderer',           // Home page videos
            'ytd-video-renderer',               // Search results, subscriptions
            'ytd-compact-video-renderer',       // Sidebar recommendations
            'ytd-grid-video-renderer',          // Channel videos, playlists
            'ytd-movie-renderer',               // Movies
            'ytd-playlist-renderer',            // Playlists
            'ytd-reel-item-renderer',           // YouTube Shorts
            
            // Additional modern selectors
            'ytd-rich-grid-media',              // New grid layout
            'ytd-video-meta-block',             // Video metadata containers
            'div[data-context-item-id]',        // Dynamic video items
            '[data-ytd="ytd-rich-item-renderer"]', // Data attribute selectors
            
            // Shorts and new formats
            'ytd-reel-video-renderer',
            'ytd-shorts-lockup-view-model',
            'ytm-compact-video-renderer',       // Mobile YouTube
            
            // Fallback selectors
            'a[href*="/watch?v="]',             // Direct video links
            '[role="listitem"]'                 // Generic list items
        ];

        const elements = [];
        let totalFound = 0;
        
        selectors.forEach(selector => {
            const found = document.querySelectorAll(selector);
            if (found.length > 0) {
                this.log(`🎯 Found ${found.length} elements with selector: ${selector}`);
                totalFound += found.length;
                elements.push(...Array.from(found));
            }
        });

        // Remove duplicates
        const uniqueElements = [...new Set(elements)];
        this.log(`📊 Total unique video elements found: ${uniqueElements.length} (from ${totalFound} total matches)`);
        
        return uniqueElements;
    }

    extractVideoTitle(element) {
        // Comprehensive title selectors for all YouTube layouts
        const titleSelectors = [
            // Primary title selectors
            '#video-title',                                    // Main video title
            'h3 #video-title',                                // Title in h3 wrapper
            'yt-formatted-string#video-title',                // Formatted string title
            '.ytd-video-meta-block #video-title',            // Video meta block
            '.ytd-rich-grid-media #video-title',             // Rich grid media
            '.ytd-compact-video-renderer #video-title',      // Compact renderer
            
            // Alternative title selectors
            'a#video-title',                                  // Direct anchor title
            '[id="video-title"]',                             // ID attribute
            '.ytd-video-renderer #video-title',              // Video renderer
            'h3 a[href*="/watch"]',                          // H3 wrapped links
            
            // Fallback selectors
            'a[href*="/watch?v="]',                          // Any watch link
            '.video-title',                                   // Class-based
            '[aria-label*="title"]',                         // Aria label
            '[title]',                                        // Title attribute
            
            // Shorts specific
            '.ytd-reel-item-renderer [aria-label]',          // Shorts aria labels
            '.shorts-video-title',                            // Shorts title
            
            // Generic fallbacks
            'span[role="text"]',                             // Text roles
            '.title'                                          // Generic title class
        ];

        this.log(`🔍 Extracting title from element:`, element);

        // Try each selector method
        for (let selector of titleSelectors) {
            try {
                const titleElement = element.querySelector(selector);
                if (titleElement) {
                    // Try multiple extraction methods
                    const extractionMethods = [
                        () => titleElement.textContent?.trim(),
                        () => titleElement.innerText?.trim(),
                        () => titleElement.getAttribute('title')?.trim(),
                        () => titleElement.getAttribute('aria-label')?.trim(),
                        () => titleElement.getAttribute('data-title')?.trim()
                    ];

                    for (let method of extractionMethods) {
                        const title = method();
                        if (title && title.length > 0 && title !== '...' && !title.includes('undefined')) {
                            this.log(`✅ Title found with selector "${selector}":`, title);
                            return title;
                        }
                    }
                }
            } catch (error) {
                this.log(`⚠️ Error with selector "${selector}":`, error.message);
            }
        }

        // Final fallback - look for any text content
        try {
            const textContent = element.textContent?.trim();
            if (textContent && textContent.length > 10 && textContent.length < 200) {
                // Extract what looks like a title (first meaningful line)
                const lines = textContent.split('\n').filter(line => line.trim().length > 5);
                if (lines.length > 0) {
                    const potentialTitle = lines[0].trim();
                    this.log(`🔧 Fallback title extracted:`, potentialTitle);
                    return potentialTitle;
                }
            }
        } catch (error) {
            this.log(`⚠️ Fallback extraction error:`, error.message);
        }

        this.log(`❌ No title found for element`, element);
        return null;
    }

    shouldShowVideo(title) {
        if (!this.enabled || this.filters.length === 0) {
            return true;
        }

        if (!title) {
            return true;
        }

        const lowercaseTitle = title.toLowerCase();
        return this.filters.some(filter => 
            lowercaseTitle.includes(filter.toLowerCase())
        );
    }

    applyFilters() {
        this.log('🎯 Starting filter application...');
        
        if (!this.enabled) {
            this.log('🔄 Filtering disabled, showing all videos');
            this.showAllVideos();
            return;
        }

        if (this.filters.length === 0) {
            this.log('📝 No filters set, showing all videos');
            this.showAllVideos();
            return;
        }

        const videoElements = this.getVideoElements();
        let hiddenCount = 0;
        let shownCount = 0;
        let processedCount = 0;

        this.log(`🔄 Processing ${videoElements.length} video elements...`);

        videoElements.forEach((element, index) => {
            if (!element.isConnected) {
                this.log(`⚠️ Element ${index} not connected, skipping`);
                return;
            }

            processedCount++;
            const title = this.extractVideoTitle(element);
            const shouldShow = this.shouldShowVideo(title);

            if (shouldShow) {
                this.showElement(element);
                shownCount++;
                this.log(`✅ Showing video: "${title}"`);
            } else {
                this.hideElement(element);
                hiddenCount++;
                this.log(`❌ Hiding video: "${title}"`);
            }

            // Visual debugging removed - no more borders
        });

        this.stats = { shown: shownCount, hidden: hiddenCount, total: processedCount };
        this.log(`📊 Filter Results: ${shownCount} shown, ${hiddenCount} hidden, ${processedCount} processed`);
        this.updateStatusOverlay();
    }

    showAllVideos() {
        const videoElements = this.getVideoElements();
        videoElements.forEach(element => {
            this.showElement(element);
        });
        console.log('YouTube Filter: All videos shown (filtering disabled)');
    }

    updateStatusOverlay() {
        // Only show overlay in debug mode
        if (!this.debugMode) return;
        
        // Create or update status overlay
        let overlay = document.getElementById('yt-filter-overlay');
        if (!overlay) {
            overlay = document.createElement('div');
            overlay.id = 'yt-filter-overlay';
            overlay.style.cssText = `
                position: fixed;
                top: 80px;
                right: 20px;
                background: rgba(0, 0, 0, 0.8);
                color: white;
                padding: 10px 15px;
                border-radius: 8px;
                font-family: 'YouTube Sans', sans-serif;
                font-size: 12px;
                z-index: 9999;
                max-width: 200px;
                transition: opacity 0.3s;
            `;
            document.body.appendChild(overlay);
        }

        overlay.innerHTML = `
            <div>🎬 YouTube Filter</div>
            <div>Status: ${this.enabled ? 'Active' : 'Disabled'}</div>
            <div>Filters: ${this.filters.length}</div>
            <div>Shown: ${this.stats.shown}</div>
            <div>Hidden: ${this.stats.hidden}</div>
            <div>Total: ${this.stats.total}</div>
        `;

        // Auto-hide after 5 seconds
        setTimeout(() => {
            if (overlay) overlay.style.opacity = '0.5';
        }, 5000);
    }

    hideElement(element) {
        if (element && element.style && !element.hasAttribute('data-yt-filter-hidden')) {
            element.style.display = 'none';
            element.setAttribute('data-yt-filter-hidden', 'true');
        }
    }

    showElement(element) {
        if (element && element.style && element.hasAttribute('data-yt-filter-hidden')) {
            element.style.display = '';
            element.removeAttribute('data-yt-filter-hidden');
        }
    }
}

// Mark that the content script is loaded
window.YouTubeFilterLoaded = true;

if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => {
        window.YouTubeFilterInstance = new YouTubeVideoFilter();
    });
} else {
    window.YouTubeFilterInstance = new YouTubeVideoFilter();
}