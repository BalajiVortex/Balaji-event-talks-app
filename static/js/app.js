// Application State
const state = {
    allReleases: [],      // Raw entries from the backend
    parsedUpdates: [],    // Granular updates parsed from entries
    filteredUpdates: [],  // Updates after search and category filters
    selectedUpdateIds: new Set(), // Set of selected update IDs for tweet compilation
    currentTemplate: 'tech-alert', // Current tweet template: 'tech-alert', 'minimal', 'detailed'
    activeTypeFilter: 'all',       // Current type filter: 'all', 'Feature', 'Changed', etc.
    searchQuery: '',              // Search query string
    lastFetched: null             // Timestamp of last successful fetch
};

// DOM Elements
const elements = {
    timelineContainer: document.getElementById('timeline-container'),
    loader: document.getElementById('loader'),
    errorView: document.getElementById('error-view'),
    errorMessage: document.getElementById('error-message'),
    emptyView: document.getElementById('empty-view'),
    refreshBtn: document.getElementById('refresh-btn'),
    refreshIcon: document.getElementById('refresh-icon'),
    retryBtn: document.getElementById('retry-btn'),
    resetFiltersBtn: document.getElementById('reset-filters-btn'),
    feedStatusText: document.getElementById('feed-status-text'),
    
    // Sidebar stats
    statTotal: document.getElementById('stat-total'),
    statFeatures: document.getElementById('stat-features'),
    statChanged: document.getElementById('stat-changed'),
    statIssues: document.getElementById('stat-issues'),
    
    // Controls
    searchInput: document.getElementById('search-input'),
    clearSearchBtn: document.getElementById('clear-search'),
    typeFiltersContainer: document.getElementById('type-filters'),
    
    // Composer
    composerSidebar: document.getElementById('composer-sidebar'),
    composerPlaceholder: document.getElementById('composer-placeholder'),
    composerActive: document.getElementById('composer-active'),
    selectedCount: document.getElementById('selected-count'),
    clearSelectionBtn: document.getElementById('clear-selection-btn'),
    tweetTextarea: document.getElementById('tweet-textarea'),
    charCountNumber: document.getElementById('char-count-number'),
    progressRingCircle: document.querySelector('.progress-ring__circle'),
    tweetBtn: document.getElementById('tweet-btn'),
    templateButtons: document.querySelectorAll('.template-btn')
};

// SVG Progress Ring Parameters
const RING_RADIUS = 14;
const RING_CIRCUMFERENCE = 2 * Math.PI * RING_RADIUS;

// Initialize SVG Progress Ring
if (elements.progressRingCircle) {
    elements.progressRingCircle.style.strokeDasharray = `${RING_CIRCUMFERENCE} ${RING_CIRCUMFERENCE}`;
    elements.progressRingCircle.style.strokeDashoffset = RING_CIRCUMFERENCE;
}

// Initialize App
document.addEventListener('DOMContentLoaded', () => {
    setupEventListeners();
    fetchReleaseNotes();
});

// Event Listeners Setup
function setupEventListeners() {
    // Refresh button
    elements.refreshBtn.addEventListener('click', fetchReleaseNotes);
    elements.retryBtn.addEventListener('click', fetchReleaseNotes);
    
    // Search input
    elements.searchInput.addEventListener('input', handleSearchInput);
    elements.clearSearchBtn.addEventListener('click', () => {
        elements.searchInput.value = '';
        state.searchQuery = '';
        elements.clearSearchBtn.style.display = 'none';
        applyFilters();
    });
    
    // Type Filters
    elements.typeFiltersContainer.addEventListener('click', (e) => {
        const filterButton = e.target.closest('.filter-tag');
        if (!filterButton) return;
        
        // Remove active class from all filters
        document.querySelectorAll('.filter-tag').forEach(btn => btn.classList.remove('active'));
        
        // Add active class to clicked filter
        filterButton.classList.add('active');
        
        state.activeTypeFilter = filterButton.dataset.type;
        applyFilters();
    });
    
    // Reset filters button (in empty state)
    elements.resetFiltersBtn.addEventListener('click', () => {
        elements.searchInput.value = '';
        state.searchQuery = '';
        elements.clearSearchBtn.style.display = 'none';
        state.activeTypeFilter = 'all';
        
        document.querySelectorAll('.filter-tag').forEach(btn => {
            btn.classList.toggle('active', btn.dataset.type === 'all');
        });
        
        applyFilters();
    });
    
    // Clear Selection in Composer
    elements.clearSelectionBtn.addEventListener('click', clearAllSelection);
    
    // Tweet Textarea Input (live character counting)
    elements.tweetTextarea.addEventListener('input', () => {
        updateCharacterCount(elements.tweetTextarea.value.length);
    });
    
    // Tweet Button click
    elements.tweetBtn.addEventListener('click', shareOnTwitter);
    
    // Template Selector Buttons
    elements.templateButtons.forEach(btn => {
        btn.addEventListener('click', (e) => {
            elements.templateButtons.forEach(b => b.classList.remove('active'));
            btn.classList.add('active');
            state.currentTemplate = btn.dataset.template;
            generateTweetDraft();
        });
    });
}

// Fetch Release Notes from backend API
async function fetchReleaseNotes() {
    // Show loading state
    showSection('loader');
    elements.refreshIcon.classList.add('spin-anim');
    elements.refreshBtn.disabled = true;
    
    try {
        const response = await fetch('/api/releases');
        if (!response.ok) {
            throw new Error(`Server returned status: ${response.status}`);
        }
        
        const data = await response.json();
        if (!data.success) {
            throw new Error(data.error || 'Failed to fetch release data.');
        }
        
        state.allReleases = data.releases;
        parseAndProcessFeed();
        
        state.lastFetched = new Date();
        updateFeedStatusTime();
        
        // Clear selections when data is refreshed
        clearAllSelection();
        
    } catch (error) {
        console.error('Error fetching release notes:', error);
        elements.errorMessage.textContent = error.message || 'Check your internet connection or backend server status.';
        showSection('error');
    } finally {
        elements.refreshIcon.classList.remove('spin-anim');
        elements.refreshBtn.disabled = false;
    }
}

// Parse Raw Atom feed entries into granular, individual updates
function parseAndProcessFeed() {
    const allUpdates = [];
    
    state.allReleases.forEach(entry => {
        const entryUpdates = parseEntryContent(entry);
        allUpdates.push(...entryUpdates);
    });
    
    state.parsedUpdates = allUpdates;
    
    // Update Stats in Sidebar
    calculateStats();
    
    // Apply filters and render
    applyFilters();
}

// Parses the HTML content of a feed entry and splits it by type heading (<h3>)
function parseEntryContent(entry) {
    const parser = new DOMParser();
    const doc = parser.parseFromString(entry.content, 'text/html');
    const children = Array.from(doc.body.children);
    
    const updates = [];
    let currentType = '';
    let currentContent = [];
    
    if (children.length === 0) {
        return [{
            id: entry.id,
            date: entry.title,
            link: entry.link,
            type: 'Update',
            html: entry.content,
            text: doc.body.textContent.trim()
        }];
    }
    
    children.forEach(child => {
        if (child.tagName === 'H3') {
            // Save the previous section
            if (currentContent.length > 0) {
                const type = currentType || 'Update';
                updates.push({
                    id: `${entry.id}_${type.replace(/\s+/g, '')}_${updates.length}`,
                    date: entry.title,
                    link: entry.link,
                    type: type,
                    html: currentContent.map(el => el.outerHTML).join(''),
                    text: currentContent.map(el => el.textContent).join('\n').trim()
                });
            }
            currentType = child.textContent.trim();
            currentContent = [];
        } else {
            currentContent.push(child);
        }
    });
    
    // Save the last section
    if (currentContent.length > 0) {
        const type = currentType || 'Update';
        updates.push({
            id: `${entry.id}_${type.replace(/\s+/g, '')}_${updates.length}`,
            date: entry.title,
            link: entry.link,
            type: type,
            html: currentContent.map(el => el.outerHTML).join(''),
            text: currentContent.map(el => el.textContent).join('\n').trim()
        });
    }
    
    // Fallback if no <h3> titles were parsed
    if (updates.length === 0 && children.length > 0) {
        updates.push({
            id: entry.id,
            date: entry.title,
            link: entry.link,
            type: 'Update',
            html: entry.content,
            text: doc.body.textContent.trim()
        });
    }
    
    return updates;
}

// Calculate Feed Statistics for the Sidebar
function calculateStats() {
    const total = state.parsedUpdates.length;
    let features = 0;
    let changed = 0;
    let issues = 0;
    
    state.parsedUpdates.forEach(update => {
        const type = update.type.toLowerCase();
        if (type === 'feature') features++;
        else if (type === 'changed') changed++;
        else if (type === 'issue' || type === 'bug' || type === 'security') issues++;
    });
    
    elements.statTotal.textContent = total;
    elements.statFeatures.textContent = features;
    elements.statChanged.textContent = changed;
    elements.statIssues.textContent = issues;
}

// Handle Search Query Inputs
function handleSearchInput(e) {
    state.searchQuery = e.target.value.trim().toLowerCase();
    
    // Show/hide clear search button
    elements.clearSearchBtn.style.display = state.searchQuery ? 'block' : 'none';
    
    applyFilters();
}

// Apply Category & Search Filters and Render Timeline
function applyFilters() {
    state.filteredUpdates = state.parsedUpdates.filter(update => {
        // 1. Apply Type filter
        if (state.activeTypeFilter !== 'all') {
            if (update.type.toLowerCase() !== state.activeTypeFilter.toLowerCase()) {
                return false;
            }
        }
        
        // 2. Apply Search filter
        if (state.searchQuery) {
            const matchesText = update.text.toLowerCase().includes(state.searchQuery);
            const matchesType = update.type.toLowerCase().includes(state.searchQuery);
            const matchesDate = update.date.toLowerCase().includes(state.searchQuery);
            
            if (!matchesText && !matchesType && !matchesDate) {
                return false;
            }
        }
        
        return true;
    });
    
    renderTimeline();
}

// Render the parsed and filtered updates inside the timeline container
function renderTimeline() {
    elements.timelineContainer.innerHTML = '';
    
    if (state.filteredUpdates.length === 0) {
        showSection('empty');
        return;
    }
    
    showSection('timeline');
    
    // Group updates by date
    const groupsByDate = {};
    state.filteredUpdates.forEach(update => {
        if (!groupsByDate[update.date]) {
            groupsByDate[update.date] = [];
        }
        groupsByDate[update.date].push(update);
    });
    
    // Render each date group
    Object.keys(groupsByDate).forEach(date => {
        const groupEl = document.createElement('div');
        groupEl.className = 'timeline-group';
        
        // Date Marker
        const markerEl = document.createElement('div');
        markerEl.className = 'timeline-date-marker';
        markerEl.innerHTML = `
            <div class="timeline-dot"></div>
            <div class="timeline-date-label">${date}</div>
        `;
        groupEl.appendChild(markerEl);
        
        // Timeline Cards Container
        const cardsEl = document.createElement('div');
        cardsEl.className = 'timeline-cards';
        
        groupsByDate[date].forEach(update => {
            const cardEl = renderCard(update);
            cardsEl.appendChild(cardEl);
        });
        
        groupEl.appendChild(cardsEl);
        elements.timelineContainer.appendChild(groupEl);
    });
}

// Render an individual update card
function renderCard(update) {
    const cardEl = document.createElement('div');
    const typeClass = update.type.toLowerCase();
    
    cardEl.className = `release-card type-${typeClass}`;
    cardEl.dataset.id = update.id;
    
    // Normalize type for badges
    let badgeClass = 'badge-feature';
    if (typeClass === 'changed') badgeClass = 'badge-changed';
    else if (typeClass === 'deprecated') badgeClass = 'badge-deprecated';
    else if (typeClass === 'issue' || typeClass === 'bug') badgeClass = 'badge-issue';
    else if (typeClass !== 'feature') badgeClass = 'badge-feature'; // fallback
    
    const isChecked = state.selectedUpdateIds.has(update.id);
    
    cardEl.innerHTML = `
        <div class="card-select-wrapper">
            <label class="custom-checkbox">
                <input type="checkbox" class="update-checkbox" data-id="${update.id}" ${isChecked ? 'checked' : ''}>
                <div class="checkbox-display">
                    <i class="fa-solid fa-check"></i>
                </div>
            </label>
        </div>
        <div class="card-main">
            <div class="card-header">
                <div class="badge-wrapper">
                    <span class="type-badge ${badgeClass}">${update.type}</span>
                </div>
                <div class="card-actions">
                    <button class="btn-card-action btn-tweet-card" title="Quick Tweet this update">
                        <i class="fa-brands fa-x-twitter"></i>
                    </button>
                    <a href="${update.link}" target="_blank" rel="noopener" class="btn-card-action" title="View Source Docs">
                        <i class="fa-solid fa-arrow-up-right-from-square"></i>
                    </a>
                </div>
            </div>
            <div class="card-body">
                ${update.html}
            </div>
        </div>
    `;
    
    // Add Click listener for card selections
    const checkbox = cardEl.querySelector('.update-checkbox');
    checkbox.addEventListener('change', (e) => {
        handleCheckboxChange(update.id, e.target.checked);
    });
    
    // Add Quick Tweet button listener
    const quickTweetBtn = cardEl.querySelector('.btn-tweet-card');
    quickTweetBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        quickTweetSingle(update);
    });
    
    return cardEl;
}

// Handle checkbox changes
function handleCheckboxChange(updateId, isChecked) {
    if (isChecked) {
        state.selectedUpdateIds.add(updateId);
    } else {
        state.selectedUpdateIds.delete(updateId);
    }
    
    // Synchronize checkboxes in UI (in case of re-renders)
    document.querySelectorAll(`.update-checkbox[data-id="${updateId}"]`).forEach(cb => {
        cb.checked = isChecked;
    });
    
    updateComposerUI();
}

// Clear all selected updates
function clearAllSelection() {
    state.selectedUpdateIds.clear();
    
    // Uncheck all checkboxes in UI
    document.querySelectorAll('.update-checkbox').forEach(cb => {
        cb.checked = false;
    });
    
    updateComposerUI();
}

// Show/Hide page views (timeline, loader, error, empty)
function showSection(section) {
    elements.loader.style.display = section === 'loader' ? 'flex' : 'none';
    elements.timelineContainer.style.display = section === 'timeline' ? 'flex' : 'none';
    elements.errorView.style.display = section === 'error' ? 'flex' : 'none';
    elements.emptyView.style.display = section === 'empty' ? 'flex' : 'none';
}

// Update the feed status timestamp
function updateFeedStatusTime() {
    if (!state.lastFetched) return;
    const timeString = state.lastFetched.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    elements.feedStatusText.textContent = `Last synced: ${timeString}`;
}

// Update the Tweet Composer Sidebar UI
function updateComposerUI() {
    const selectedCount = state.selectedUpdateIds.size;
    
    if (selectedCount === 0) {
        elements.composerPlaceholder.style.display = 'flex';
        elements.composerActive.style.display = 'none';
    } else {
        elements.composerPlaceholder.style.display = 'none';
        elements.composerActive.style.display = 'flex';
        
        elements.selectedCount.textContent = `${selectedCount} update${selectedCount > 1 ? 's' : ''} selected`;
        generateTweetDraft();
    }
}

// Helper to sanitize texts for tweets (e.g. clean whitespaces, summarize lists)
function cleanTextForTweet(text) {
    let clean = text
        .replace(/\r?\n|\r/g, ' ')      // Replace newlines with spaces
        .replace(/\s+/g, ' ')           // Collapse multiple spaces
        .trim();
    
    // Truncate cleanly if text is very long
    if (clean.length > 150) {
        clean = clean.substring(0, 147) + '...';
    }
    return clean;
}

// Automatically compiles the Tweet text draft based on template selection
function generateTweetDraft() {
    if (state.selectedUpdateIds.size === 0) return;
    
    const selectedUpdates = state.parsedUpdates.filter(up => state.selectedUpdateIds.has(up.id));
    let tweetText = '';
    
    const lastUpdate = selectedUpdates[selectedUpdates.length - 1];
    const sourceLink = lastUpdate.link || 'https://cloud.google.com/bigquery/docs/release-notes';
    
    if (state.currentTemplate === 'tech-alert') {
        tweetText = `⚡ BigQuery Update Alert!\n\n`;
        selectedUpdates.forEach(up => {
            const cleanText = cleanTextForTweet(up.text);
            tweetText += `• [${up.type}] ${cleanText}\n`;
        });
        tweetText += `\nRead details: ${sourceLink}\n#GoogleCloud #BigQuery`;
        
    } else if (state.currentTemplate === 'minimal') {
        if (selectedUpdates.length === 1) {
            const up = selectedUpdates[0];
            tweetText = `New #BigQuery ${up.type} (${up.date}): ${cleanTextForTweet(up.text)}\n\nDocs: ${sourceLink}`;
        } else {
            tweetText = `Latest #BigQuery Updates (${selectedUpdates[0].date}):\n`;
            selectedUpdates.forEach(up => {
                tweetText += `- ${up.type}: ${cleanTextForTweet(up.text)}\n`;
            });
            tweetText += `\nRead more: ${sourceLink}`;
        }
        
    } else if (state.currentTemplate === 'detailed') {
        tweetText = `🔍 Google Cloud BigQuery Release Update (${selectedUpdates[0].date})\n\n`;
        selectedUpdates.forEach(up => {
            tweetText += `📌 ${up.type.toUpperCase()}: ${cleanTextForTweet(up.text)}\n\n`;
        });
        tweetText += `🔗 Full Release Notes: ${sourceLink}\n#DataEngineering #CloudComputing`;
    }
    
    // Set textarea value and update counter
    elements.tweetTextarea.value = tweetText;
    updateCharacterCount(tweetText.length);
}

// Update the live character count ring & styling
function updateCharacterCount(length) {
    const maxLength = 280;
    const remaining = maxLength - length;
    
    elements.charCountNumber.textContent = remaining;
    
    // Highlight character count color if close to limit or exceeded
    elements.charCountNumber.classList.toggle('warning', remaining <= 20 && remaining >= 0);
    elements.charCountNumber.classList.toggle('error', remaining < 0);
    
    // Update SVG circle stroke dash offset
    if (elements.progressRingCircle) {
        const percentage = Math.min(length / maxLength, 1);
        const offset = RING_CIRCUMFERENCE - (percentage * RING_CIRCUMFERENCE);
        elements.progressRingCircle.style.strokeDashoffset = offset;
        
        // Progress ring colors
        if (remaining < 0) {
            elements.progressRingCircle.style.stroke = 'var(--color-issue)';
        } else if (remaining <= 20) {
            elements.progressRingCircle.style.stroke = 'var(--color-changed)';
        } else {
            elements.progressRingCircle.style.stroke = 'var(--color-primary)';
        }
    }
    
    // Disable tweet button if empty or exceeded limit
    elements.tweetBtn.disabled = length === 0 || remaining < 0;
}

// Add click helper to insert hashtags in the tweet
window.addHashtag = function(tag) {
    const currentText = elements.tweetTextarea.value;
    if (currentText.includes(tag)) return;
    
    // Append tag to tweet
    const separator = currentText.endsWith('\n') || currentText.endsWith(' ') ? '' : ' ';
    const newText = currentText + separator + tag;
    
    if (newText.length <= 280) {
        elements.tweetTextarea.value = newText;
        updateCharacterCount(newText.length);
    }
};

// Compile and launch X/Twitter sharing intent
function shareOnTwitter() {
    const text = elements.tweetTextarea.value;
    if (!text || text.length > 280) return;
    
    const twitterIntentUrl = `https://twitter.com/intent/tweet?text=${encodeURIComponent(text)}`;
    window.open(twitterIntentUrl, '_blank', 'noopener,noreferrer');
}

// Quick Tweet single update directly from its card
function quickTweetSingle(update) {
    const cleanText = cleanTextForTweet(update.text);
    const sourceLink = update.link || 'https://cloud.google.com/bigquery/docs/release-notes';
    const text = `⚡ BigQuery Update (${update.date})\n\n[${update.type}] ${cleanText}\n\nDocs: ${sourceLink}\n#GoogleCloud #BigQuery`;
    
    const twitterIntentUrl = `https://twitter.com/intent/tweet?text=${encodeURIComponent(text)}`;
    window.open(twitterIntentUrl, '_blank', 'noopener,noreferrer');
}
