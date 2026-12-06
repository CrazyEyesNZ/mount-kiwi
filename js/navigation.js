// js/navigation.js
import { resolveAssetUrl } from './data-service.js';

/**
 * Build navigation icons dynamically from products array
 * @param {Array} products - Products from Firestore with id, name, iconPath
 */
export function buildNavigation(products, selectProduct = scrollToProduct) {
  const nav = document.getElementById('productNavigation');
  if (!nav) {
    console.warn('productNavigation element not found');
    return;
  }

  // Clear existing navigation
  nav.innerHTML = '';

  if (!Array.isArray(products) || products.length === 0) {
    return;
  }

  // Create navigation icon for each product
  products.forEach((product) => {
    const navItem = createNavIcon(product, selectProduct);
    nav.appendChild(navItem);
  });

  console.log(`Built navigation with ${products.length} icons`);
}

/**
 * Create a single navigation icon
 * @param {Object} product - Product with id, name, iconPath
 */
function createNavIcon(product, selectProduct) {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'nav-icon-btn';
  button.dataset.productId = product.id;
  button.setAttribute('aria-label', product.name || product.id);
  
  // Create icon image
  const icon = document.createElement('img');
  icon.className = 'nav-icon';
  icon.alt = '';
  
  // Use iconPath from Firestore, or fallback to generated filename
  if (product.iconPath) {
    icon.src = resolveAssetUrl(`assets/icons/${product.iconPath}`);
  } else {
    // Generate filename from product name/type, preserving spaces
    // Convert to Title Case: HOUSE SOCKS → House Socks → House Socks.png
    const productName = product.name || product.type || product.id;
    const titleCase = productName
      .toLowerCase()
      .split(' ')
      .map(word => word.charAt(0).toUpperCase() + word.slice(1))
      .join(' ');
    icon.src = resolveAssetUrl(`assets/icons/${titleCase}.png`);
  }
  
  // Fallback for missing icons
  icon.onerror = function() {
    console.warn(`Navigation icon failed to load: ${this.src}`);
    
    // Try plural version if iconPath was singular
    if (product.iconPath && !this.dataset.triedPlural) {
      this.dataset.triedPlural = 'true';
      const pluralPath = product.iconPath.replace(/\.png$/, 's.png');
      this.src = resolveAssetUrl(`assets/icons/${pluralPath}`);
      return;
    }
    
    // Try generated filename without iconPath (with spaces preserved)
    if (product.iconPath && !this.dataset.triedGenerated) {
      this.dataset.triedGenerated = 'true';
      const productName = product.name || product.type || product.id;
      const titleCase = productName
        .toLowerCase()
        .split(' ')
        .map(word => word.charAt(0).toUpperCase() + word.slice(1))
        .join(' ');
      this.src = resolveAssetUrl(`assets/icons/${titleCase}.png`);
      return;
    }
    
    // Use placeholder as last resort
    this.src = resolveAssetUrl('assets/icons/placeholder.png');
    this.onerror = function() {
      // If even placeholder fails, use data URI
      this.src = 'data:image/svg+xml,%3Csvg xmlns="http://www.w3.org/2000/svg" width="50" height="50"%3E%3Crect fill="%23666" width="50" height="50"/%3E%3Ctext x="50%25" y="50%25" text-anchor="middle" dy=".3em" fill="%23fff" font-size="20"%3E' + (product.name?.[0] || '?') + '%3C/text%3E%3C/svg%3E';
    };
  };
  
  button.appendChild(icon);
  
  // Add click handler to scroll to product section
  button.addEventListener('click', () => {
    selectProduct(product.id);
  });
  
  return button;
}

/**
 * Scroll to a product section
 * @param {string} productId - Product ID to scroll to
 */
function scrollToProduct(productId) {
  const productPanel = document.getElementById('productPanel');
  const targetEl = document.getElementById(productId);
  if (!productPanel || !targetEl) {
    console.warn('productPanel or target section not found:', { productPanel, productId });
    return;
  }

  // Optional: account for any sticky header inside the panel
  const stickyOffset =
    (document.querySelector('#productPanel .sticky, #productPanel .sticky-header')?.offsetHeight || 0);

  // Compute position of target relative to the panel’s scrollTop, not the document
  const panelRect  = productPanel.getBoundingClientRect();
  const targetRect = targetEl.getBoundingClientRect();
  const top = productPanel.scrollTop + (targetRect.top - panelRect.top) - stickyOffset - 10; // 10px breathing room

  // Guard so scroll spy doesn't fight the programmatic scroll
  if (typeof isProgrammaticScroll !== 'undefined') {
    isProgrammaticScroll = true;
    clearTimeout(programmaticTimer);
    programmaticTimer = setTimeout(() => { isProgrammaticScroll = false; }, 700);
  }

  productPanel.scrollTo({ top, behavior: 'smooth' });

  // Update active state immediately
  updateActiveNavIcon(productId);
}


/**
 * Update active state of navigation icons
 * @param {string} activeProductId - ID of the active product
 */
function updateActiveNavIcon(activeProductId) {
  // Remove active class from all icons
  document.querySelectorAll('.nav-icon-btn').forEach(btn => {
    btn.classList.remove('active');
  });
  
  // Add active class to clicked icon
  const activeBtn = document.querySelector(`.nav-icon-btn[data-product-id="${activeProductId}"]`);
  if (activeBtn) {
    activeBtn.classList.add('active');
  }
}

/**
 * Initialize scroll tracking to highlight active section
 */
export function initScrollTracking() {
  const productPanel = document.getElementById('productPanel');
  if (!productPanel) return;
  
  // Debounce scroll events for performance
  let scrollTimeout;
  
  productPanel.addEventListener('scroll', () => {
    clearTimeout(scrollTimeout);
    scrollTimeout = setTimeout(() => {
      updateActiveIconOnScroll();
    }, 100);
  });
  
  // Initial update
  updateActiveIconOnScroll();
}

/**
 * Update active icon based on scroll position
 */
function updateActiveIconOnScroll() {
  const productPanel = document.getElementById('productPanel');
  if (!productPanel) return;
  
  const sections = productPanel.querySelectorAll('.product-section');
  if (sections.length === 0) return;
  
  // Find which section is currently in view
  const scrollTop = productPanel.scrollTop;
  const panelHeight = productPanel.clientHeight;
  const scrollMiddle = scrollTop + (panelHeight / 3); // Use top third as trigger point
  
  let activeSection = null;
  
  sections.forEach(section => {
    const sectionTop = section.offsetTop;
    const sectionBottom = sectionTop + section.offsetHeight;
    
    if (scrollMiddle >= sectionTop && scrollMiddle < sectionBottom) {
      activeSection = section;
    }
  });
  
  // If no section in middle, use the first visible section
  if (!activeSection) {
    sections.forEach(section => {
      const sectionTop = section.offsetTop;
      const sectionBottom = sectionTop + section.offsetHeight;
      
      if (scrollTop >= sectionTop && scrollTop < sectionBottom) {
        activeSection = section;
      }
    });
  }
  
  if (activeSection) {
    const productId = activeSection.id || activeSection.dataset.productId;
    if (productId) {
      updateActiveNavIcon(productId);
    }
  }
}
