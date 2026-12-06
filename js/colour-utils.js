// js/colour-utils.js
// Shared colour system for Mount Kiwi orders
// Ensures consistent order colour coding across all pages

/**
 * Ensures colour styles are loaded on any page that needs them
 * Auto-loads when this module is imported
 */
export function ensureOrderColourStyles() {
  if (document.getElementById('mk-order-colours')) return;
  
  const style = document.createElement('style');
  style.id = 'mk-order-colours';
  style.textContent = `
    /* ========================================
       MOUNT KIWI ORDER COLOUR SYSTEM
       20 highly distinguishable colours with gradient backgrounds
       ======================================== */

    /* Red theme */
    .mk-left-red { 
      border-left: 5px solid #e03131 !important; 
      background: linear-gradient(90deg, rgba(224, 49, 49, 0.08), rgba(224, 49, 49, 0.02)) !important;
    }

    /* Blue theme */
    .mk-left-blue { 
      border-left: 5px solid #1c7ed6 !important; 
      background: linear-gradient(90deg, rgba(28, 126, 214, 0.08), rgba(28, 126, 214, 0.02)) !important;
    }

    /* Green theme */
    .mk-left-green { 
      border-left: 5px solid #2b8a3e !important; 
      background: linear-gradient(90deg, rgba(43, 138, 62, 0.08), rgba(43, 138, 62, 0.02)) !important;
    }

    /* Yellow theme */
    .mk-left-yellow { 
      border-left: 5px solid #e0a800 !important; 
      background: linear-gradient(90deg, rgba(224, 168, 0, 0.08), rgba(224, 168, 0, 0.02)) !important;
    }

    /* Orange theme */
    .mk-left-orange { 
      border-left: 5px solid #f76707 !important; 
      background: linear-gradient(90deg, rgba(247, 103, 7, 0.08), rgba(247, 103, 7, 0.02)) !important;
    }

    /* Purple theme */
    .mk-left-purple { 
      border-left: 5px solid #7048e8 !important; 
      background: linear-gradient(90deg, rgba(112, 72, 232, 0.08), rgba(112, 72, 232, 0.02)) !important;
    }

    /* Teal theme */
    .mk-left-teal { 
      border-left: 5px solid #0ca678 !important; 
      background: linear-gradient(90deg, rgba(12, 166, 120, 0.08), rgba(12, 166, 120, 0.02)) !important;
    }

    /* Pink theme */
    .mk-left-pink { 
      border-left: 5px solid #d6336c !important; 
      background: linear-gradient(90deg, rgba(214, 51, 108, 0.08), rgba(214, 51, 108, 0.02)) !important;
    }

    /* Brown theme */
    .mk-left-brown { 
      border-left: 5px solid #795548 !important; 
      background: linear-gradient(90deg, rgba(121, 85, 72, 0.08), rgba(121, 85, 72, 0.02)) !important;
    }

    /* Cyan theme */
    .mk-left-cyan { 
      border-left: 5px solid #1098ad !important; 
      background: linear-gradient(90deg, rgba(16, 152, 173, 0.08), rgba(16, 152, 173, 0.02)) !important;
    }

    /* Lime theme */
    .mk-left-lime { 
      border-left: 5px solid #82c91e !important; 
      background: linear-gradient(90deg, rgba(130, 201, 30, 0.08), rgba(130, 201, 30, 0.02)) !important;
    }

    /* Indigo theme */
    .mk-left-indigo { 
      border-left: 5px solid #4c6ef5 !important; 
      background: linear-gradient(90deg, rgba(76, 110, 245, 0.08), rgba(76, 110, 245, 0.02)) !important;
    }

    /* Coral theme */
    .mk-left-coral { 
      border-left: 5px solid #ff6b6b !important; 
      background: linear-gradient(90deg, rgba(255, 107, 107, 0.10), rgba(255, 107, 107, 0.02)) !important;
    }

    /* Violet theme */
    .mk-left-violet { 
      border-left: 5px solid #9775fa !important; 
      background: linear-gradient(90deg, rgba(151, 117, 250, 0.08), rgba(151, 117, 250, 0.02)) !important;
    }

    /* Mint theme */
    .mk-left-mint { 
      border-left: 5px solid #20c997 !important; 
      background: linear-gradient(90deg, rgba(32, 201, 151, 0.08), rgba(32, 201, 151, 0.02)) !important;
    }

    /* ========================================
       NEW: 5 ADDITIONAL HIGHLY DISTINGUISHABLE COLOURS
       ======================================== */

    /* Mustard/Gold theme - distinct from yellow */
    .mk-left-mustard { 
      border-left: 5px solid #d4a017 !important; 
      background: linear-gradient(90deg, rgba(212, 160, 23, 0.08), rgba(212, 160, 23, 0.02)) !important;
    }

    /* Burgundy/Wine theme - distinct from red/pink */
    .mk-left-burgundy { 
      border-left: 5px solid #800020 !important; 
      background: linear-gradient(90deg, rgba(128, 0, 32, 0.08), rgba(128, 0, 32, 0.02)) !important;
    }

    /* Navy theme - distinct from blue/indigo */
    .mk-left-navy { 
      border-left: 5px solid #000080 !important; 
      background: linear-gradient(90deg, rgba(0, 0, 128, 0.08), rgba(0, 0, 128, 0.02)) !important;
    }

    /* Sage theme - distinct from green/mint/teal */
    .mk-left-sage { 
      border-left: 5px solid #87ae73 !important; 
      background: linear-gradient(90deg, rgba(135, 174, 115, 0.08), rgba(135, 174, 115, 0.02)) !important;
    }

    /* Slate grey theme - neutral anchor */
    .mk-left-slate { 
      border-left: 5px solid #708090 !important; 
      background: linear-gradient(90deg, rgba(112, 128, 144, 0.08), rgba(112, 128, 144, 0.02)) !important;
    }

    /* ========================================
       STATUS BADGE COLOURS (complement border colours)
       ======================================== */
    
    .mk-left-red .mk-badge-draft { background: rgba(224, 49, 49, 0.1) !important; border-colour: #e03131 !important; }
    .mk-left-blue .mk-badge-draft { background: rgba(28, 126, 214, 0.1) !important; border-colour: #1c7ed6 !important; }
    .mk-left-green .mk-badge-draft { background: rgba(43, 138, 62, 0.1) !important; border-colour: #2b8a3e !important; }
    .mk-left-yellow .mk-badge-draft { background: rgba(224, 168, 0, 0.1) !important; border-colour: #e0a800 !important; }
    .mk-left-orange .mk-badge-draft { background: rgba(247, 103, 7, 0.1) !important; border-colour: #f76707 !important; }
    .mk-left-purple .mk-badge-draft { background: rgba(112, 72, 232, 0.1) !important; border-colour: #7048e8 !important; }
    .mk-left-teal .mk-badge-draft { background: rgba(12, 166, 120, 0.1) !important; border-colour: #0ca678 !important; }
    .mk-left-pink .mk-badge-draft { background: rgba(214, 51, 108, 0.1) !important; border-colour: #d6336c !important; }
    .mk-left-brown .mk-badge-draft { background: rgba(121, 85, 72, 0.1) !important; border-colour: #795548 !important; }
    .mk-left-cyan .mk-badge-draft { background: rgba(16, 152, 173, 0.1) !important; border-colour: #1098ad !important; }
    .mk-left-lime .mk-badge-draft { background: rgba(130, 201, 30, 0.1) !important; border-colour: #82c91e !important; }
    .mk-left-indigo .mk-badge-draft { background: rgba(76, 110, 245, 0.1) !important; border-colour: #4c6ef5 !important; }
    .mk-left-coral .mk-badge-draft { background: rgba(255, 107, 107, 0.1) !important; border-colour: #ff6b6b !important; }
    .mk-left-violet .mk-badge-draft { background: rgba(151, 117, 250, 0.1) !important; border-colour: #9775fa !important; }
    .mk-left-mint .mk-badge-draft { background: rgba(32, 201, 151, 0.1) !important; border-colour: #20c997 !important; }
    .mk-left-mustard .mk-badge-draft { background: rgba(212, 160, 23, 0.1) !important; border-colour: #d4a017 !important; }
    .mk-left-burgundy .mk-badge-draft { background: rgba(128, 0, 32, 0.1) !important; border-colour: #800020 !important; }
    .mk-left-navy .mk-badge-draft { background: rgba(0, 0, 128, 0.1) !important; border-colour: #000080 !important; }
    .mk-left-sage .mk-badge-draft { background: rgba(135, 174, 115, 0.1) !important; border-colour: #87ae73 !important; }
    .mk-left-slate .mk-badge-draft { background: rgba(112, 128, 144, 0.1) !important; border-colour: #708090 !important; }

    /* ========================================
       BADGE STYLES
       ======================================== */

    .mk-badge-wrap { 
      margin-left: 8px; 
      white-space: nowrap; 
      display: inline-flex;
      align-items: center;
      gap: 6px;
    }

    .mk-badge {
      display: inline-block;
      font-size: 11px;
      line-height: 1;
      padding: 4px 6px;
      border-radius: 6px;
      vertical-align: middle;
    }

    .mk-badge-draft {
      background: #fff5d6;
      colour: #7a5f00;
      border: 1px dashed #e3c45c;
    }

    .mk-badge-submitted {
      background: #e6fbff;
      colour: #0b7285;
      border: 1px solid #9be1ec;
    }

    .mk-badge-locked {
      background: #eef0f2;
      colour: #495057;
      border: 1px solid #c9ced3;
    }

    .mk-badge-accepting {
      background: #fff3cd;
      colour: #856404;
      border: 1px solid #ffeaa7;
      animation: pulse 2s infinite;
    }

    /* ========================================
       TIMESTAMP STYLING
       ======================================== */

    .mk-stamp { 
      font-size: 11px; 
      colour: #666; 
      margin-left: 6px; 
    }

    /* ========================================
       ELEMENT-SPECIFIC STYLES
       ======================================== */

    /* Table rows */
    tr.mk-left-red, tr.mk-left-blue, tr.mk-left-green, tr.mk-left-yellow,
    tr.mk-left-orange, tr.mk-left-purple, tr.mk-left-teal, tr.mk-left-pink,
    tr.mk-left-brown, tr.mk-left-cyan, tr.mk-left-lime, tr.mk-left-indigo, 
    tr.mk-left-coral, tr.mk-left-violet, tr.mk-left-mint,
    tr.mk-left-mustard, tr.mk-left-burgundy, tr.mk-left-navy, 
    tr.mk-left-sage, tr.mk-left-slate {
      border-left-width: 4px !important;
      border-left-style: solid !important;
    }

    /* Divs and cards */
    div.mk-left-red, div.mk-left-blue, div.mk-left-green, div.mk-left-yellow,
    div.mk-left-orange, div.mk-left-purple, div.mk-left-teal, div.mk-left-pink,
    div.mk-left-brown, div.mk-left-cyan, div.mk-left-lime, div.mk-left-indigo,
    div.mk-left-coral, div.mk-left-violet, div.mk-left-mint,
    div.mk-left-mustard, div.mk-left-burgundy, div.mk-left-navy,
    div.mk-left-sage, div.mk-left-slate {
      border-left-width: 5px !important;
      border-left-style: solid !important;
    }

    /* ========================================
       ANIMATIONS
       ======================================== */

    @keyframes pulse {
      0%, 100% { 
        opacity: 1; 
      }
      50% { 
        opacity: 0.7; 
      }
    }

    /* ========================================
       ACCESSIBILITY & HOVER STATES
       ======================================== */

    /* Enhance visibility on hover for interactive elements */
    .osu-pending-item:hover {
      box-shadow: 0 4px 12px rgba(0, 0, 0, 0.12);
      transform: translateY(-1px);
      transition: all 0.2s ease;
    }

    /* Ensure text contrast for accessibility */
    .mk-left-navy,
    .mk-left-burgundy {
      colour: #212529; /* Ensure dark text on dark border backgrounds */
    }

    /* ========================================
       RESPONSIVE ADJUSTMENTS
       ======================================== */

    @media (max-width: 768px) {
      /* Reduce border width on mobile for more space */
      div.mk-left-red, div.mk-left-blue, div.mk-left-green, div.mk-left-yellow,
      div.mk-left-orange, div.mk-left-purple, div.mk-left-teal, div.mk-left-pink,
      div.mk-left-brown, div.mk-left-cyan, div.mk-left-lime, div.mk-left-indigo,
      div.mk-left-coral, div.mk-left-violet, div.mk-left-mint,
      div.mk-left-mustard, div.mk-left-burgundy, div.mk-left-navy,
      div.mk-left-sage, div.mk-left-slate {
        border-left-width: 4px !important;
      }

      .mk-badge {
        font-size: 10px;
        padding: 3px 5px;
      }
    }

    /* ========================================
       PRINT STYLES
       ======================================== */

    @media print {
      /* Convert gradient backgrounds to solid borders for better print visibility */
      .mk-left-red, .mk-left-blue, .mk-left-green, .mk-left-yellow,
      .mk-left-orange, .mk-left-purple, .mk-left-teal, .mk-left-pink,
      .mk-left-brown, .mk-left-cyan, .mk-left-lime, .mk-left-indigo,
      .mk-left-coral, .mk-left-violet, .mk-left-mint,
      .mk-left-mustard, .mk-left-burgundy, .mk-left-navy,
      .mk-left-sage, .mk-left-slate {
        background: white !important;
        border-left-width: 3px !important;
      }
    }
  `;
  
  document.head.appendChild(style);
  console.log('✅ Mount Kiwi order colour system loaded (20 colours)');
}

// Auto-load styles when this module is imported
ensureOrderColourStyles();